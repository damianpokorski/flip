import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { dataEvents } from "./events";
import {
  startTelemetry,
  stopTelemetry,
  type TelemetrySources,
  telemetrySnapshot,
  trackSseClient,
} from "./telemetry";

function sources(overrides: Partial<TelemetrySources> = {}): TelemetrySources {
  return {
    health: { running: false, lastTickAt: null, inFlightCount: 0 },
    caddy: { isAlive: true },
    healthTickStaleMs: 60_000,
    ...overrides,
  };
}

// This suite runs before any startTelemetry() call in this file, which is the only
// window in which the module's `sources` is still undefined — once registered it is
// never cleared, and `bun test --isolate` resets module state per file, not per test.
describe("telemetrySnapshot before any sources are registered", () => {
  test("reports ok and treats caddy as not alive", () => {
    // Arrange
    // No startTelemetry() has run yet, so the module holds no sources.

    // Act
    const snapshot = telemetrySnapshot();

    // Assert
    expect(snapshot.status).toBe("ok");
    expect(snapshot.problems).toEqual([]);
    expect(snapshot.caddyAlive).toBe(false);
    expect(snapshot.lastHealthTickAt).toBeNull();
    expect(snapshot.inFlightChecks).toBe(0);
  });
});

describe("trackSseClient", () => {
  test("counts a connection and uncounts it when released", () => {
    // Arrange
    const before = telemetrySnapshot().sseClients;

    // Act
    const release = trackSseClient();
    const during = telemetrySnapshot().sseClients;
    release();
    const after = telemetrySnapshot().sseClients;

    // Assert
    expect(during).toBe(before + 1);
    expect(after).toBe(before);
  });

  test("releasing twice does not double-decrement the count", () => {
    // Arrange
    const before = telemetrySnapshot().sseClients;
    const release = trackSseClient();

    // Act
    release();
    release();

    // Assert
    expect(telemetrySnapshot().sseClients).toBe(before);
  });
});

describe("telemetrySnapshot problems", () => {
  afterEach(() => {
    stopTelemetry();
  });

  test("flags a dead caddy as degraded", () => {
    // Arrange
    startTelemetry(sources({ caddy: { isAlive: false } }));

    // Act
    const snapshot = telemetrySnapshot();

    // Assert
    expect(snapshot.status).toBe("degraded");
    expect(snapshot.problems).toContain("caddy is not running");
    expect(snapshot.caddyAlive).toBe(false);
  });

  test("flags a health scheduler that has not ticked within the stale window", () => {
    // Arrange
    const lastTickAt = Date.now();
    startTelemetry(
      sources({
        health: { running: true, lastTickAt, inFlightCount: 2 },
        healthTickStaleMs: 1_000,
      }),
    );

    // Act
    const snapshot = telemetrySnapshot(lastTickAt + 31_000);

    // Assert
    expect(snapshot.status).toBe("degraded");
    expect(snapshot.problems).toEqual([
      "health-check scheduler has not completed a tick in 31s",
    ]);
    expect(snapshot.inFlightChecks).toBe(2);
  });

  test("stays ok while the scheduler is inside the stale window", () => {
    // Arrange
    const lastTickAt = Date.now();
    startTelemetry(
      sources({
        health: { running: true, lastTickAt, inFlightCount: 0 },
        healthTickStaleMs: 60_000,
      }),
    );

    // Act
    const snapshot = telemetrySnapshot(lastTickAt + 5_000);

    // Assert
    expect(snapshot.status).toBe("ok");
    expect(snapshot.problems).toEqual([]);
    expect(snapshot.lastHealthTickAt).toBe(new Date(lastTickAt).toISOString());
  });

  test("measures a never-ticked scheduler from when telemetry started", () => {
    // Arrange
    startTelemetry(
      sources({
        health: { running: true, lastTickAt: null, inFlightCount: 0 },
        healthTickStaleMs: 1_000,
      }),
    );

    // Act
    const snapshot = telemetrySnapshot(Date.now() + 10_000);

    // Assert
    expect(snapshot.status).toBe("degraded");
    expect(snapshot.problems[0]).toMatch(/has not completed a tick in 10s$/);
    expect(snapshot.lastHealthTickAt).toBeNull();
  });

  test("counts both change and health listeners as event listeners", () => {
    // Arrange
    const noop = () => undefined;
    const before = telemetrySnapshot().eventListeners;
    dataEvents.on("change", noop);
    dataEvents.on("health", noop);

    // Act
    const snapshot = telemetrySnapshot();

    // Assert
    expect(snapshot.eventListeners).toBe(before + 2);
    dataEvents.off("change", noop);
    dataEvents.off("health", noop);
  });

  test("reports process figures as numbers", () => {
    // Arrange
    startTelemetry(sources());

    // Act
    const snapshot = telemetrySnapshot();

    // Assert
    expect(snapshot.version).toBe(process.env.FLIP_VERSION ?? "dev");
    expect(snapshot.uptimeS).toBeGreaterThanOrEqual(0);
    expect(snapshot.rssMb).toBeGreaterThan(0);
    expect(snapshot.heapMb).toBeGreaterThan(0);
    // /proc only exists on Linux, so this is a number there and null elsewhere.
    expect(
      snapshot.openFds === null || typeof snapshot.openFds === "number",
    ).toBe(true);
  });
});

// The two interval bodies are only reachable once their timer fires — 1s for the lag
// sampler and 5 minutes for the stats line. Capturing the callbacks instead of waiting
// keeps the suite fast and makes the stats line testable at all.
describe("telemetry intervals", () => {
  let callbacks: Array<() => void>;
  let setIntervalSpy: ReturnType<
    typeof spyOn<typeof globalThis, "setInterval">
  >;

  beforeEach(() => {
    callbacks = [];
    let nextTimerId = 1;
    setIntervalSpy = spyOn(globalThis, "setInterval").mockImplementation(((
      fn: () => void,
    ) => {
      callbacks.push(fn);
      return nextTimerId++;
    }) as unknown as typeof setInterval);
  });

  afterEach(() => {
    stopTelemetry();
    setIntervalSpy.mockRestore();
  });

  test("registers a lag sampler and a stats logger", () => {
    // Arrange
    startTelemetry(sources());

    // Act
    const registered = callbacks.length;

    // Assert
    expect(registered).toBe(2);
  });

  test("startTelemetry is idempotent — a second call registers no further timers", () => {
    // Arrange
    startTelemetry(sources());

    // Act
    startTelemetry(sources({ caddy: { isAlive: false } }));

    // Assert
    expect(callbacks).toHaveLength(2);
    // The second call returned before reassigning sources, so caddy is still alive.
    expect(telemetrySnapshot().caddyAlive).toBe(true);
  });

  test("the lag sampler clamps to zero when the interval fires early", () => {
    // Arrange
    startTelemetry(sources());
    const sampleLag = callbacks[0];

    // Act
    sampleLag?.();

    // Assert
    expect(telemetrySnapshot().eventLoopLagMs).toBe(0);
    expect(telemetrySnapshot().eventLoopLagMaxMs).toBe(0);
  });

  test("the stats logger writes one [stats] line and resets the max lag", () => {
    // Arrange
    startTelemetry(sources());
    const logStats = callbacks[1];
    const logSpy = spyOn(console, "log").mockImplementation(() => undefined);

    // Act
    logStats?.();

    // Assert
    expect(logSpy).toHaveBeenCalledTimes(1);
    const [tag, payload] = logSpy.mock.calls[0] as [string, string];
    expect(tag).toBe("[stats]");
    expect(JSON.parse(payload)).toMatchObject({ status: "ok" });
    // The line carries status but never the problems array — that is /api/health's job.
    expect(JSON.parse(payload)).not.toHaveProperty("problems");
    expect(telemetrySnapshot().eventLoopLagMaxMs).toBe(0);
    logSpy.mockRestore();
  });

  test("the stats logger additionally warns when the snapshot is degraded", () => {
    // Arrange
    startTelemetry(sources({ caddy: { isAlive: false } }));
    const logStats = callbacks[1];
    const logSpy = spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = spyOn(console, "error").mockImplementation(
      () => undefined,
    );

    // Act
    logStats?.();

    // Assert
    expect(errorSpy).toHaveBeenCalledWith("[stats] degraded:", [
      "caddy is not running",
    ]);
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  test("stopTelemetry lets a later startTelemetry register fresh timers", () => {
    // Arrange
    startTelemetry(sources());

    // Act
    stopTelemetry();
    startTelemetry(sources());

    // Assert
    expect(callbacks).toHaveLength(4);
  });
});

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { bucketFor, parseCodes, parseEvery } from "@flip/store";

// Static imports are hoisted above mock.module(), so these resolve against the real,
// unmocked @flip/store — only the dynamically-imported HealthCheckService below sees the
// mocked configStore.
const configGetMock = mock();
mock.module("@flip/store", () => ({
  bucketFor,
  parseCodes,
  parseEvery,
  configStore: { get: configGetMock },
}));

const { HealthCheckService } = await import("./HealthCheckService");

const originalFetch = global.fetch;

function service(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "1",
    name: "Example",
    url: "https://example.com",
    healthCheckUrl: null,
    codes: "200",
    every: "30s",
    ...overrides,
  };
}

describe("HealthCheckService", () => {
  beforeEach(() => {
    configGetMock.mockReset();
    configGetMock.mockResolvedValue({ healthCheckTimeoutMs: 5000 });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test("a response whose status is in `codes` is up, bucketed by latency", async () => {
    // Arrange
    global.fetch = (async () =>
      new Response("", { status: 200 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();
    const status = health.getStatus("1");

    // Assert
    expect(status.ms).not.toBeNull();
    expect(status.bucket).toBe(bucketFor(status.ms));
  });

  test("a response whose status is NOT in `codes` counts as down", async () => {
    // Arrange — service only accepts 200, but the server returns 500
    global.fetch = (async () =>
      new Response("", { status: 500 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [service({ codes: "200" })] };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();
    const status = health.getStatus("1");

    // Assert
    expect(status.ms).toBeNull();
    expect(status.bucket).toBe("down");
  });

  test("a response matching a non-default `codes` entry is up", async () => {
    // Arrange — service explicitly accepts 401 (e.g. an auth-gated dashboard)
    global.fetch = (async () =>
      new Response("", { status: 401 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [service({ codes: "200, 401" })] };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();
    const status = health.getStatus("1");

    // Assert
    expect(status.ms).not.toBeNull();
  });

  test("a network error/timeout counts as down", async () => {
    // Arrange
    global.fetch = (async () => {
      throw new Error("network error");
    }) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();
    const status = health.getStatus("1");

    // Assert
    expect(status.ms).toBeNull();
    expect(status.bucket).toBe("down");
  });

  test("checks healthCheckUrl instead of url when set", async () => {
    // Arrange
    let requestedUrl: string | undefined;
    global.fetch = (async (url: string) => {
      requestedUrl = url;
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const repo = {
      findAll: async () => [
        service({
          url: "https://main.home.lan",
          healthCheckUrl: "https://main.home.lan/health",
        }),
      ],
    };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();

    // Assert
    expect(requestedUrl).toBe("https://main.home.lan/health");
  });

  test("resolves a local-source service's relative url against this process's own loopback port", async () => {
    // Arrange
    let requestedUrl: string | undefined;
    global.fetch = (async (url: string) => {
      requestedUrl = url;
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const repo = {
      findAll: async () => [
        service({ source: "local", url: "/api/sites/demo/" }),
      ],
    };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();

    // Assert
    expect(requestedUrl).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/api\/sites\/demo\/$/,
    );
  });

  test("an unchecked service reports down/unknown-shaped status", () => {
    // Arrange
    const repo = { findAll: async () => [] };
    const health = new HealthCheckService(repo as never);

    // Act
    const status = health.getStatus("never-checked");

    // Assert
    expect(status).toEqual({ ms: null, lastCheckedAt: null, bucket: "down" });
  });

  test("start() immediately kicks off a tick instead of waiting a full interval", async () => {
    // Arrange
    global.fetch = (async () =>
      new Response("", { status: 200 })) as unknown as typeof fetch;
    const findAll = mock(async () => [service()]);
    const health = new HealthCheckService({ findAll } as never);

    // Act
    health.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    health.stop();

    // Assert
    expect(findAll).toHaveBeenCalled();
  });

  test("start() is idempotent — calling it twice doesn't start a second interval", async () => {
    // Arrange
    global.fetch = (async () =>
      new Response("", { status: 200 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);
    const setIntervalSpy = spyOn(global, "setInterval");

    // Act
    health.start();
    health.start();
    health.stop();

    // Assert
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    setIntervalSpy.mockRestore();
  });

  test("start()'s immediate tick logs (but doesn't throw) when the repo rejects", async () => {
    // Arrange
    const repo = {
      findAll: mock(async () => {
        throw new Error("disk error");
      }),
    };
    const health = new HealthCheckService(repo as never);
    const consoleError = spyOn(console, "error").mockImplementation(() => {});

    // Act
    health.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    health.stop();

    // Assert
    expect(consoleError).toHaveBeenCalledWith(
      "[HealthCheckService] tick failed",
      expect.any(Error),
    );
    consoleError.mockRestore();
  });

  test("stop() clears the interval so no further ticks are scheduled", async () => {
    // Arrange
    global.fetch = (async () =>
      new Response("", { status: 200 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);
    const clearIntervalSpy = spyOn(global, "clearInterval");

    // Act
    health.start();
    health.stop();

    // Assert
    expect(clearIntervalSpy).toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });

  test("does not re-check a service before its own `every` interval has elapsed", async () => {
    // Arrange
    let callCount = 0;
    global.fetch = (async () => {
      callCount += 1;
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const repo = { findAll: async () => [service({ every: "1h" })] };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();
    await (health as unknown as { tick: () => Promise<void> }).tick();

    // Assert
    expect(callCount).toBe(1);
  });

  test("skips a service whose previous check is still in flight instead of fetching it again", async () => {
    // Arrange — a target that never answers, so the first tick's fetch stays pending
    let callCount = 0;
    global.fetch = (() => {
      callCount += 1;
      return new Promise(() => {});
    }) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);
    const tick = () =>
      (health as unknown as { tick: () => Promise<void> }).tick();

    // Act — the pending first tick is deliberately never awaited
    void tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();

    // Assert
    expect(callCount).toBe(1);
    expect(health.inFlightCount).toBe(1);
  });

  test("cancels the unread response body once the status has been read", async () => {
    // Arrange
    const response = new Response("<html>a large body</html>", { status: 200 });
    // biome-ignore lint/style/noNonNullAssertion: a string body always yields a stream
    const cancelSpy = spyOn(response.body!, "cancel");
    global.fetch = (async () => response) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();

    // Assert
    expect(cancelSpy).toHaveBeenCalled();
    expect(health.inFlightCount).toBe(0);
  });

  test("records when the last tick completed", async () => {
    // Arrange
    global.fetch = (async () =>
      new Response("", { status: 200 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [service()] };
    const health = new HealthCheckService(repo as never);
    const before = Date.now();

    // Act
    await (health as unknown as { tick: () => Promise<void> }).tick();

    // Assert
    expect(health.lastTickAt).toBeGreaterThanOrEqual(before);
  });

  test("running reflects whether the scheduler is started", () => {
    // Arrange
    global.fetch = (async () =>
      new Response("", { status: 200 })) as unknown as typeof fetch;
    const repo = { findAll: async () => [] };
    const health = new HealthCheckService(repo as never);

    // Act
    const beforeStart = health.running;
    health.start();
    const afterStart = health.running;
    health.stop();
    const afterStop = health.running;

    // Assert
    expect(beforeStart).toBe(false);
    expect(afterStart).toBe(true);
    expect(afterStop).toBe(false);
  });

  test("an interval-driven tick logs (but doesn't throw) when the repo rejects", async () => {
    // Arrange — capture the interval body rather than waiting TICK_MS for it to fire.
    const repo = {
      findAll: mock(async () => {
        throw new Error("disk error");
      }),
    };
    const health = new HealthCheckService(repo as never);
    let intervalBody: (() => void) | undefined;
    const setIntervalSpy = spyOn(global, "setInterval").mockImplementation(((
      fn: () => void,
    ) => {
      intervalBody = fn;
      return 1;
    }) as unknown as typeof setInterval);
    const consoleError = spyOn(console, "error").mockImplementation(() => {});
    health.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    consoleError.mockClear();

    // Act
    intervalBody?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Assert
    expect(consoleError).toHaveBeenCalledWith(
      "[HealthCheckService] tick failed",
      expect.any(Error),
    );
    health.stop();
    consoleError.mockRestore();
    setIntervalSpy.mockRestore();
  });
});

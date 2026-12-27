import { beforeEach, describe, expect, mock, test } from "bun:test";

const envState: { PROXY_DOMAIN?: string; NODE_ENV: string } = {
  PROXY_DOMAIN: undefined,
  NODE_ENV: "development",
};
mock.module("@flip/env/server", () => ({ env: envState }));

const { ConfigService } = await import("./ConfigService");

function fakeRepo(config: Record<string, unknown>) {
  return {
    get: mock(async () => config),
    update: mock(async (patch: Record<string, unknown>) => ({
      ...config,
      ...patch,
    })),
    readRaw: mock(async () => ({
      content: "healthCheckTimeoutMs: 5000\n",
      updatedAt: "2026-01-01T00:00:00.000Z",
    })),
  };
}

describe("ConfigService.get", () => {
  beforeEach(() => {
    envState.PROXY_DOMAIN = undefined;
    envState.NODE_ENV = "development";
  });

  test("merges the stored config with proxyDomain: null when PROXY_DOMAIN is unset", async () => {
    // Arrange
    const repo = fakeRepo({ healthCheckTimeoutMs: 5000 });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.get();

    // Assert
    expect(result.proxyDomain).toBeNull();
  });

  test("surfaces PROXY_DOMAIN when set", async () => {
    // Arrange
    envState.PROXY_DOMAIN = "flip.home.lan";
    const repo = fakeRepo({ healthCheckTimeoutMs: 5000 });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.get();

    // Assert
    expect(result.proxyDomain).toBe("flip.home.lan");
  });

  test("resolves proxyPort to the dev port outside production", async () => {
    // Arrange
    envState.NODE_ENV = "development";
    const repo = fakeRepo({});
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.get();

    // Assert
    expect(result.proxyPort).toBe(8080);
  });

  test("resolves proxyPort to the prod port in production", async () => {
    // Arrange
    envState.NODE_ENV = "production";
    const repo = fakeRepo({});
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.get();

    // Assert
    expect(result.proxyPort).toBe(80);
  });

  test("passes through the stored config's own fields", async () => {
    // Arrange
    const repo = fakeRepo({
      healthCheckTimeoutMs: 1234,
      maxParallelFrameLoads: 7,
      uiScale: 1.5,
    });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.get();

    // Assert
    expect(result).toMatchObject({
      healthCheckTimeoutMs: 1234,
      maxParallelFrameLoads: 7,
      uiScale: 1.5,
    });
  });

  test("never surfaces proxySecret to the client", async () => {
    // Arrange
    const repo = fakeRepo({ proxySecret: "super-secret-hmac-key" });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.get();

    // Assert
    expect(result).not.toHaveProperty("proxySecret");
  });
});

describe("ConfigService.update", () => {
  beforeEach(() => {
    envState.PROXY_DOMAIN = undefined;
    envState.NODE_ENV = "development";
  });

  test("passes the patch to the repository and re-enriches the result", async () => {
    // Arrange
    envState.PROXY_DOMAIN = "flip.home.lan";
    const repo = fakeRepo({ theme: "catppuccin-mocha", uiScale: 1 });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.update({ theme: "nord" });

    // Assert
    expect(repo.update).toHaveBeenCalledWith({ theme: "nord" });
    expect(result).toMatchObject({
      theme: "nord",
      proxyDomain: "flip.home.lan",
    });
  });

  test("never surfaces proxySecret to the client", async () => {
    // Arrange
    const repo = fakeRepo({ proxySecret: "super-secret-hmac-key" });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.update({ theme: "nord" });

    // Assert
    expect(result).not.toHaveProperty("proxySecret");
  });

  test("accepts a patch covering more than just theme", async () => {
    // Arrange
    const repo = fakeRepo({
      healthCheckTimeoutMs: 5000,
      maxParallelFrameLoads: 3,
      uiScale: 1,
    });
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);
    const patch = {
      healthCheckTimeoutMs: 10_000,
      maxParallelFrameLoads: 5,
      uiScale: 1.25,
    };

    // Act
    const result = await service.update(patch);

    // Assert
    expect(repo.update).toHaveBeenCalledWith(patch);
    expect(result).toMatchObject(patch);
  });
});

describe("ConfigService.readRaw", () => {
  test("delegates to the repository", async () => {
    // Arrange
    const repo = fakeRepo({});
    // biome-ignore lint/suspicious/noExplicitAny: fake intentionally implements a subset
    const service = new ConfigService(repo as any);

    // Act
    const result = await service.readRaw();

    // Assert
    expect(result.content).toContain("healthCheckTimeoutMs");
    expect(repo.readRaw).toHaveBeenCalled();
  });
});

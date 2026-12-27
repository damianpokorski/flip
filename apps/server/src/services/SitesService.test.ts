import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NotFoundError } from "../errors";
import { SitesService } from "./SitesService";

// Real temp-dir fixtures (rather than a path-string fake) for the nested-index-fallback tests
// below, since they need SitesService.getFile's real Bun.file(...).exists() checks to actually
// exercise the fallback branch — mirrors packages/store/src/fs-yaml.test.ts's pattern.
const tmpDir = mkdtempSync(path.join(os.tmpdir(), "flip-sites-service-test-"));
afterAll(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});
// Mimics resolveSiteFile's own path-joining closely enough for these tests, which exercise
// SitesService's fallback logic, not resolveSiteFile itself (covered separately in
// packages/store/src/sites.test.ts).
function fakeResolveFile(base: string) {
  return (_slug: string, subpath: string) =>
    path.join(base, subpath || "index.html");
}

function fakeSitesRepo(
  slugs: string[],
  resolveFile: (slug: string, subpath: string) => string | null = () => null,
) {
  return { listSlugs: async () => slugs, resolveFile };
}

function fakeServicesRepo(
  services: { source: string; localSlug: string | null }[],
) {
  return { findAll: async () => services };
}

describe("SitesService.listAvailable", () => {
  test("flags slugs already claimed by a local-source service", async () => {
    // Arrange
    const sitesRepo = fakeSitesRepo(["demo", "blog"]);
    const servicesRepo = fakeServicesRepo([
      { source: "local", localSlug: "demo" },
      { source: "external", localSlug: null },
    ]);
    // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
    const service = new SitesService(sitesRepo as any, servicesRepo as any);

    // Act
    const result = await service.listAvailable();

    // Assert
    expect(result).toEqual([
      { slug: "demo", inUse: true },
      { slug: "blog", inUse: false },
    ]);
  });
});

describe("SitesService.getFile", () => {
  test("throws NotFoundError when the repository can't resolve the path", async () => {
    // Arrange
    const sitesRepo = fakeSitesRepo([], () => null);
    const service = new SitesService(
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      sitesRepo as any,
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      fakeServicesRepo([]) as any,
    );

    // Act & Assert
    await expect(service.getFile("demo", "index.html")).rejects.toThrow(
      NotFoundError,
    );
  });

  test("throws NotFoundError when the resolved file doesn't exist on disk", async () => {
    // Arrange — resolves to a path, but nothing is actually there
    const sitesRepo = fakeSitesRepo([], () => "/nonexistent/path/index.html");
    const service = new SitesService(
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      sitesRepo as any,
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      fakeServicesRepo([]) as any,
    );

    // Act & Assert
    await expect(service.getFile("demo", "index.html")).rejects.toThrow(
      NotFoundError,
    );
  });

  test("falls back to a nested index.html for a multi-page site / SPA sub-route", async () => {
    // Arrange
    await mkdir(path.join(tmpDir, "about"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "about", "index.html"),
      "<html>about</html>",
    );
    const sitesRepo = fakeSitesRepo([], fakeResolveFile(tmpDir));
    const service = new SitesService(
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      sitesRepo as any,
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      fakeServicesRepo([]) as any,
    );

    // Act
    const resolved = await service.getFile("demo", "about");

    // Assert
    expect(resolved).toBe(path.join(tmpDir, "about", "index.html"));
  });

  test("prefers a direct subpath match over the nested-index fallback", async () => {
    // Arrange
    await writeFile(path.join(tmpDir, "direct.css"), "body {}");
    const sitesRepo = fakeSitesRepo([], fakeResolveFile(tmpDir));
    const service = new SitesService(
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      sitesRepo as any,
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      fakeServicesRepo([]) as any,
    );

    // Act
    const resolved = await service.getFile("demo", "direct.css");

    // Assert
    expect(resolved).toBe(path.join(tmpDir, "direct.css"));
  });

  test("still throws NotFoundError when neither the direct subpath nor a nested index.html exist", async () => {
    // Arrange
    const sitesRepo = fakeSitesRepo([], fakeResolveFile(tmpDir));
    const service = new SitesService(
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      sitesRepo as any,
      // biome-ignore lint/suspicious/noExplicitAny: fakes intentionally implement a subset
      fakeServicesRepo([]) as any,
    );

    // Act & Assert
    await expect(service.getFile("demo", "missing")).rejects.toThrow(
      NotFoundError,
    );
  });
});

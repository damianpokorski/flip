import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// Records the homepage hero's raw footage: a short, silent tour of the real app (HUD
// search-and-jump, then a Settings workspace drag-reorder), captured once per theme variant
// via Playwright's own video recording. Picked up by `bun run docs:screenshots`, same config
// (and same live server) as screenshots.spec.ts — each variant's own seed step fully resets
// services/workspaces first, so it doesn't matter which spec file's tests run first in the
// shared run.
//
// This produces RAW footage only. Turning it into the committed `apps/docs/public/hero/*`
// files is a manual ffmpeg pass — see the recipe in the comment at the bottom of this file
// and `.articles/README.md`'s "Hero video" section.
const API_BASE = "http://localhost:8080/api";
const RAW_DIR = fileURLToPath(new URL("./.hero-raw/", import.meta.url));
// Must match playwright.showcase.config.ts's SHOWCASE_DATA_DIR — shared with screenshots.spec.ts
// since both files resolve the same path relative to this directory.
const SHOWCASE_DATA_DIR = fileURLToPath(
  new URL("./.showcase-data/", import.meta.url),
);
const FIXTURES_DIR = fileURLToPath(new URL("./fixtures/", import.meta.url));

// Same reasoning as screenshots.spec.ts: generic, non-trademarked mockups of the kind of tool
// FLIP actually embeds, instead of the real example.com/.org/.net IANA placeholder pages.
const LOCAL_SITE_SLUGS = ["nas", "pihole", "home-assistant"];

// Jellyfin is never interacted with in this tour, but is still created for visual consistency
// with the dashboard screenshot's demo fleet — see screenshots.spec.ts for why it stays a real
// "external" service (served over loopback HTTP) rather than a local site.
let jellyfinFixtureServer: Server;
let jellyfinFixtureUrl: string;

test.beforeAll(async () => {
  const html = readFileSync(`${FIXTURES_DIR}jellyfin/index.html`, "utf-8");
  jellyfinFixtureServer = createServer((_req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(html);
  });
  await new Promise<void>((resolve) => {
    jellyfinFixtureServer.listen(0, "127.0.0.1", resolve);
  });
  const { port } = jellyfinFixtureServer.address() as AddressInfo;
  jellyfinFixtureUrl = `http://127.0.0.1:${port}/`;
});

test.afterAll(async () => {
  await new Promise((resolve) => jellyfinFixtureServer.close(resolve));
});

// Same pairing as screenshots.spec.ts: catppuccin-mocha (dark, "night") <-> rose-pine-dawn
// (light, "day") — apps/docs/src/styles/flip.css maps the docs site's own light palette to
// rose-pine-dawn, so the hero video should match it rather than a different light theme.
const VARIANTS = [
  {
    theme: "catppuccin-mocha" as const,
    name: "night",
    colorScheme: "dark" as const,
  },
  {
    theme: "rose-pine-dawn" as const,
    name: "day",
    colorScheme: "light" as const,
  },
];

// Top-level, not inside a describe: Playwright forces a new worker for a context-option
// override and refuses to do that from within a describe group. Scoped to this file only
// (not the config/project as a whole), so screenshots.spec.ts's tests don't also pay for
// video recording they don't need.
test.use({ video: "on" });

for (const variant of VARIANTS) {
  test.describe(`hero tour: ${variant.name}`, () => {
    // Video.saveAs() waits for the page to close OR the test to finish before it can save.
    // Calling it from inside the still-running test deadlocks on the second condition (the
    // test can't finish until saveAs returns). Calling it from the last afterEach hook hits
    // the exact same deadlock one level up — "test finished" still can't become true until
    // this very hook returns. Closing the page explicitly first satisfies the *first*
    // condition instead, sidestepping both.
    test.afterEach(async ({ page }) => {
      const video = page.video();
      await page.close();
      await video?.saveAs(`${RAW_DIR}raw-${variant.name}.webm`);
    });

    // Same fix as screenshots.spec.ts: without this, the embedded iframes stay stuck on
    // whichever color scheme the browser defaults to, regardless of this pass's theme.
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: variant.colorScheme });
    });

    test(`record (${variant.name})`, async ({ page, request }) => {
      // A deliberately slow, cinematic recording (seed + two navigations + two full drag
      // gestures + explicit pacing waits) comfortably exceeds the default 30s test timeout
      // without anything actually being stuck.
      test.setTimeout(90_000);

      // Arrange: fresh fleet, same shape as screenshots.spec.ts's, for visual consistency
      // between the static dashboard screenshot and this video (same services, same names).
      mkdirSync(RAW_DIR, { recursive: true });
      await request.patch(`${API_BASE}/config`, {
        data: { theme: variant.theme },
      });

      const existingServices = await request.get(`${API_BASE}/services`);
      for (const service of await existingServices.json()) {
        await request.delete(`${API_BASE}/services/${service.id}`);
      }
      const existingWorkspaces = await request.get(`${API_BASE}/workspaces`);
      for (const ws of await existingWorkspaces.json()) {
        if (ws.id !== "default") {
          await request.delete(`${API_BASE}/workspaces/${ws.id}`);
        }
      }

      const home = await request.post(`${API_BASE}/workspaces`, {
        data: { name: "Home", label: "HM" },
      });
      expect(home.ok()).toBeTruthy();
      const homeWs = (await home.json()).id;

      // Local sites are volume-mounted, not uploaded — seed each folder directly on disk
      // before creating the service that references it, same as an operator would.
      for (const slug of LOCAL_SITE_SLUGS) {
        mkdirSync(`${SHOWCASE_DATA_DIR}sites/${slug}`, { recursive: true });
        cpSync(
          `${FIXTURES_DIR}${slug}/`,
          `${SHOWCASE_DATA_DIR}sites/${slug}/`,
          {
            recursive: true,
          },
        );
      }

      const demoServices = [
        {
          name: "NAS",
          mark: "NA",
          hue: "sapphire",
          host: "nas",
          url: "",
          source: "local",
          localSlug: "nas",
          ws: "default",
        },
        {
          name: "Jellyfin",
          mark: "JF",
          hue: "peach",
          host: "jellyfin.home.lan",
          url: jellyfinFixtureUrl,
          ws: "default",
        },
        {
          name: "Pi-hole",
          mark: "PH",
          hue: "green",
          host: "pihole",
          url: "",
          source: "local",
          localSlug: "pihole",
          ws: homeWs,
        },
        {
          name: "Home Assistant",
          mark: "HA",
          hue: "teal",
          host: "home-assistant",
          url: "",
          source: "local",
          localSlug: "home-assistant",
          ws: homeWs,
        },
      ];
      for (const service of demoServices) {
        const created = await request.post(`${API_BASE}/services`, {
          data: service,
        });
        expect(created.ok()).toBeTruthy();
      }

      // Beat 0 (the loop seam — the tour ends back here, so the raw footage can be trimmed
      // into a seamless loop with no crossfade): Home workspace, Pi-hole active.
      await page.goto("/");
      await page
        .locator(
          `[data-testid=spine-workspace-pill][data-workspace-id="${homeWs}"]`,
        )
        .click();
      const piRow = page
        .getByTestId("sidebar-service-row")
        .filter({ hasText: "Pi-hole" });
      await expect(piRow).toBeVisible();
      await piRow.click();
      await expect(
        page.locator('[data-testid="service-iframe"].active'),
      ).toHaveAttribute("data-service-id", /.+/);
      await page.waitForTimeout(500);

      // Beat 1: raise the HUD, filter to "Home Assistant", jump straight to it — the
      // "instant switching, nothing reloads" pitch, directly on camera.
      await page.keyboard.press("`");
      await expect(page.getByTestId("hud")).toBeVisible();
      await page.waitForTimeout(300);
      await page.keyboard.type("home", { delay: 90 });
      await expect(page.getByTestId("hud-tile").first()).toBeVisible();
      await page.waitForTimeout(400);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("hud")).toHaveCount(0);
      await page.waitForTimeout(600);

      // Beat 2: Settings -> Workspaces, drag "Home Assistant" into the default column, then
      // drag it straight back — undone live, not via a silent API reset, same reasoning as
      // revolveroo's own closing beat (it reads as "the demo finished", not "state reset").
      await page.goto("/settings/workspaces");
      const card = page
        .getByTestId("workspace-card")
        .filter({ hasText: "Home Assistant" });
      await expect(card).toBeVisible();
      const defaultColumn = page.locator(
        '[data-testid="workspace-column"][data-workspace-id="default"]',
      );
      const homeColumn = page.locator(
        `[data-testid="workspace-column"][data-workspace-id="${homeWs}"]`,
      );

      const dragTo = async (targetBox: {
        x: number;
        y: number;
        width: number;
        height: number;
      }) => {
        const sourceBox = await card.boundingBox();
        if (!sourceBox) throw new Error("missing card bounding box");
        await page.mouse.move(
          sourceBox.x + sourceBox.width / 2,
          sourceBox.y + sourceBox.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(
          targetBox.x + targetBox.width / 2,
          targetBox.y + 80,
          { steps: 15 },
        );
        await page.waitForTimeout(150);
        await page.mouse.move(
          targetBox.x + targetBox.width / 2,
          targetBox.y + 90,
          { steps: 4 },
        );
        await page.waitForTimeout(250);
        await page.mouse.up();
      };

      const defaultBox = await defaultColumn.boundingBox();
      if (!defaultBox) throw new Error("missing default column bounding box");
      await dragTo(defaultBox);
      await page.waitForTimeout(500);

      const homeBox = await homeColumn.boundingBox();
      if (!homeBox) throw new Error("missing home column bounding box");
      await dragTo(homeBox);
      await page.waitForTimeout(500);

      // Beat 3: back to the dashboard via the same Spine pill used to switch workspaces
      // (the Spine stays visible on every route, so this is the real desktop navigation
      // path — there's no separate "back" button on desktop), then re-select Pi-hole to
      // land on the exact frame the tour started on.
      await page
        .locator(
          `[data-testid=spine-workspace-pill][data-workspace-id="${homeWs}"]`,
        )
        .click();
      await piRow.click();
      await page.waitForTimeout(700);
    });
  });
}

// ---------------------------------------------------------------------------------------------
// ffmpeg post-processing (manual — see .articles/README.md's "Hero video" section):
//
//   ffmpeg -ss <start> -to <end> -i apps/web/e2e/showcase/.hero-raw/raw-night.webm \
//     -vf "setpts=PTS/<speed>,scale=640:400:flags=lanczos" -an \
//     -c:v libvpx-vp9 -crf 34 -b:v 0 -row-mt 1 \
//     apps/docs/public/hero/dashboard-tour.webm
//
//   ffmpeg -ss <start> -to <end> -i apps/web/e2e/showcase/.hero-raw/raw-night.webm \
//     -vf "setpts=PTS/<speed>,scale=640:400:flags=lanczos" -an \
//     -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -movflags +faststart \
//     apps/docs/public/hero/dashboard-tour.mp4
//
//   # Repeat for raw-day.webm -> dashboard-tour-day.{webm,mp4}.
//
// <start>/<end> bound the tour's real start/end frames (trim the loading-flash at the very
// start); <speed> speeds the clip up to land near 7-8s. Both formats are needed per variant —
// Safari doesn't reliably autoplay .webm.
// ---------------------------------------------------------------------------------------------

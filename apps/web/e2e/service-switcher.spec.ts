import { expect, test } from "@playwright/test";

// Through Caddy (see playwright.config.ts), not straight to Bun's own port.
const API_BASE = "http://localhost:8080/api";

test.describe("Service switcher — instant, no-reload toggling", () => {
  test("switching services within a workspace toggles visibility without unmounting either iframe", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    // page.goto() only waits for the load event, not client-side hydration — wait for the
    // initial data fetch to render before snapshotting a baseline count, or rowsBefore can
    // race to 0 instead of the true pre-hydration baseline (see hud.spec.ts for the same guard).
    await expect(page.getByTestId("sidebar-service-row").first()).toBeVisible();
    const rowsBefore = await page.getByTestId("sidebar-service-row").count();
    const iframesBefore = await page.getByTestId("service-iframe").count();

    // Arrange: seed a second service in the default workspace.
    const created = await request.post(`${API_BASE}/services`, {
      data: {
        name: "Second Service",
        mark: "SC",
        hue: "green",
        host: "example.org",
        url: "https://example.org",
        ws: "default",
      },
    });
    expect(created.ok()).toBeTruthy();
    const body = await created.json();

    try {
      await page.reload();
      await expect(page.getByTestId("sidebar-service-row")).toHaveCount(
        rowsBefore + 1,
      );

      const iframes = page.getByTestId("service-iframe");
      await expect(iframes).toHaveCount(iframesBefore + 1);

      const secondRow = page
        .getByTestId("sidebar-service-row")
        .filter({ hasText: "Second Service" });

      // Act
      await secondRow.click();

      // Assert: both iframes remain mounted; only the active one is visually on top.
      const activeFrame = page.locator(
        `[data-testid="service-iframe"][data-service-id="${body.id}"]`,
      );
      await expect(activeFrame).toHaveClass(/active/);
      await expect(iframes).toHaveCount(iframesBefore + 1);
    } finally {
      await request.delete(`${API_BASE}/services/${body.id}`);
    }
  });

  test("switching workspaces via the spine never unmounts another workspace's iframe", async ({
    page,
    request,
  }) => {
    // Arrange: a second workspace with its own service.
    const workspace = await request.post(`${API_BASE}/workspaces`, {
      data: { name: "Ops", label: "OP" },
    });
    expect(workspace.ok()).toBeTruthy();
    const workspaceBody = await workspace.json();

    const service = await request.post(`${API_BASE}/services`, {
      data: {
        name: "Ops Service",
        mark: "OP",
        hue: "peach",
        host: "example.net",
        url: "https://example.net",
        ws: workspaceBody.id,
      },
    });
    expect(service.ok()).toBeTruthy();
    const serviceBody = await service.json();

    try {
      await page.goto("/");
      // Every non-hidden, embeddable service is mounted up front regardless of which
      // workspace is active — the Ops Service's iframe already exists before we ever
      // switch to its workspace.
      const opsFrame = page.locator(
        `[data-testid="service-iframe"][data-service-id="${serviceBody.id}"]`,
      );
      await expect(opsFrame).toHaveCount(1);
      const iframeCountBefore = await page
        .getByTestId("service-iframe")
        .count();

      // Act: switch to the new workspace via its spine pill.
      await page
        .locator(
          `[data-testid="spine-workspace-pill"][data-workspace-id="${workspaceBody.id}"]`,
        )
        .click();

      // Assert: switching workspaces never mounts/unmounts any iframe — the Ops Service's
      // iframe was already there and simply becomes the active one.
      await expect(page.getByTestId("service-iframe")).toHaveCount(
        iframeCountBefore,
      );
      await expect(opsFrame).toHaveClass(/active/);
      await expect(
        page
          .getByTestId("sidebar-service-row")
          .filter({ hasText: "Ops Service" }),
      ).toBeVisible();
    } finally {
      await request.delete(`${API_BASE}/services/${serviceBody.id}`);
      await request.delete(`${API_BASE}/workspaces/${workspaceBody.id}`);
    }
  });

  test("Shift+ArrowRight/Left cycles to the next/previous workspace", async ({
    page,
    request,
  }) => {
    // Arrange: a second workspace, appended after "default" in display order, to cycle to.
    const workspace = await request.post(`${API_BASE}/workspaces`, {
      data: { name: "Cycle", label: "CY" },
    });
    expect(workspace.ok()).toBeTruthy();
    const workspaceBody = await workspace.json();

    try {
      await page.goto("/");
      await expect(
        page.getByTestId("sidebar-service-row").first(),
      ).toBeVisible();

      // Start from a known workspace rather than assuming which one loaded active.
      await page
        .locator(
          '[data-testid="spine-workspace-pill"][data-workspace-id="default"] .pill',
        )
        .click();
      const cyclePill = page.locator(
        `[data-testid="spine-workspace-pill"][data-workspace-id="${workspaceBody.id}"] .pill`,
      );
      await expect(cyclePill).not.toHaveClass(/active/);

      // Act: Shift+ArrowRight cycles forward to the next workspace.
      await page.keyboard.press("Shift+ArrowRight");

      // Assert
      await expect(cyclePill).toHaveClass(/active/);

      // Act: Shift+ArrowLeft cycles back to the previous one.
      await page.keyboard.press("Shift+ArrowLeft");

      // Assert — back on "default".
      await expect(
        page.locator(
          '[data-testid="spine-workspace-pill"][data-workspace-id="default"] .pill',
        ),
      ).toHaveClass(/active/);
    } finally {
      await request.delete(`${API_BASE}/workspaces/${workspaceBody.id}`);
    }
  });

  test("Shift+ArrowRight is ignored while typing in a form field", async ({
    page,
    request,
  }) => {
    // Arrange: a second workspace, so a failed guard would be observable as an actual cycle.
    const workspace = await request.post(`${API_BASE}/workspaces`, {
      data: { name: "Typing Guard", label: "TG" },
    });
    expect(workspace.ok()).toBeTruthy();
    const workspaceBody = await workspace.json();

    try {
      await page.goto("/settings/services/add");
      // Spine's visual "active" pill class is gated on the shell route (`onShellRoute`),
      // so it's never set on a settings page regardless of appState.activeWs — use the
      // wrapper's own data-active attribute instead, which reflects activeWs directly.
      const defaultWrapper = page.locator(
        '[data-testid="spine-workspace-pill"][data-workspace-id="default"]',
      );
      await expect(defaultWrapper).toHaveAttribute("data-active", "true");

      // Act
      await page.getByTestId("service-url-input").click();
      await page.keyboard.press("Shift+ArrowRight");

      // Assert — still on "default"; the shortcut was suppressed while a form field was
      // focused, same as the backtick shortcut already is.
      await expect(defaultWrapper).toHaveAttribute("data-active", "true");
    } finally {
      await request.delete(`${API_BASE}/workspaces/${workspaceBody.id}`);
    }
  });

  test("opening a service updates the URL, and reloading with that URL reopens it", async ({
    page,
    request,
  }) => {
    // Arrange: seed a second service in the default workspace.
    const created = await request.post(`${API_BASE}/services`, {
      data: {
        name: "Bookmarkable Service",
        mark: "BM",
        hue: "teal",
        host: "example.com",
        url: "https://example.com",
        ws: "default",
      },
    });
    expect(created.ok()).toBeTruthy();
    const body = await created.json();

    try {
      await page.goto("/");
      await page.reload();

      // Act: open it via the sidebar.
      await page
        .getByTestId("sidebar-service-row")
        .filter({ hasText: "Bookmarkable Service" })
        .click();

      // Assert: the address bar reflects the open service without a navigation/reload.
      await expect(page).toHaveURL(/service=Bookmarkable(\+|%20)Service/);
      const bookmarkedUrl = page.url();

      // Act: simulate opening the bookmarked URL in a fresh load.
      await page.goto(bookmarkedUrl);

      // Assert: the same service is active again.
      const activeFrame = page.locator(
        `[data-testid="service-iframe"][data-service-id="${body.id}"]`,
      );
      await expect(activeFrame).toHaveClass(/active/);
    } finally {
      await request.delete(`${API_BASE}/services/${body.id}`);
    }
  });
});

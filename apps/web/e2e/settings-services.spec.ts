import { expect, test } from "@playwright/test";

// Through Caddy (see playwright.config.ts), not straight to Bun's own port.
const API_BASE = "http://localhost:8080/api";

test.describe("Settings — service CRUD", () => {
  test("create, edit, and delete a service", async ({ page }) => {
    await page.goto("/settings/services");

    // Create
    await page.getByTestId("add-service-btn").click();
    await page.getByTestId("service-url-input").fill("https://example.com/e2e");
    await page.getByTestId("service-name-input").fill("E2E Test Service");
    // A workspace is required — the save button stays disabled until one is picked.
    await page.getByTestId("service-workspace-toggle").first().click();
    await page.getByTestId("service-save-btn").click();

    await page.waitForURL("**/settings/services");
    const row = page
      .getByTestId("service-row")
      .filter({ hasText: "E2E Test Service" });
    await expect(row).toBeVisible();

    // Edit — verify persistence after reload, not just in-memory state
    await row.click();
    await page.waitForURL(/\/settings\/services\/[^/]+$/);
    await page
      .getByTestId("service-name-input")
      .fill("E2E Test Service (edited)");
    await page.getByTestId("service-save-btn").click();

    await page.waitForURL("**/settings/services");
    await page.reload();
    const editedRow = page
      .getByTestId("service-row")
      .filter({ hasText: "E2E Test Service (edited)" });
    await expect(editedRow).toBeVisible();

    // Delete
    page.once("dialog", (dialog) => dialog.accept());
    await editedRow.getByTestId("service-menu-toggle").click();
    await editedRow.getByTestId("delete-service-btn").click();
    await expect(
      page.getByTestId("service-row").filter({ hasText: "E2E Test Service" }),
    ).toHaveCount(0);
  });

  test("the workspace picker supports Space activation and arrow-key roving tabindex", async ({
    page,
    request,
  }) => {
    // Arrange: a second workspace to arrow-navigate to.
    const workspace = await request.post(`${API_BASE}/workspaces`, {
      data: { name: "Keyboard Test", label: "KB" },
    });
    expect(workspace.ok()).toBeTruthy();
    const workspaceBody = await workspace.json();

    try {
      await page.goto("/settings/services/add");

      const firstToggle = page.getByTestId("service-workspace-toggle").first();
      const secondToggle = page.locator(
        `[data-testid="service-workspace-toggle"][data-workspace-id="${workspaceBody.id}"]`,
      );

      // Roving tabindex: only one option is tabbable at a time — nothing is checked yet,
      // so it defaults to the first.
      await expect(firstToggle).toHaveAttribute("tabindex", "0");
      await expect(secondToggle).toHaveAttribute("tabindex", "-1");

      // Space activates the focused option, same as a native button/radio would.
      await firstToggle.focus();
      await page.keyboard.press(" ");
      await expect(firstToggle).toHaveAttribute("aria-checked", "true");

      // ArrowRight moves both focus and selection to the next option in the group.
      await page.keyboard.press("ArrowRight");
      await expect(secondToggle).toHaveAttribute("aria-checked", "true");
      await expect(secondToggle).toHaveAttribute("tabindex", "0");
      await expect(firstToggle).toHaveAttribute("tabindex", "-1");
      await expect(secondToggle).toBeFocused();
    } finally {
      await request.delete(`${API_BASE}/workspaces/${workspaceBody.id}`);
    }
  });
});

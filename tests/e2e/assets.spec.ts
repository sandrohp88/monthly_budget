import { randomUUID } from "node:crypto";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { ensureAuth } from "./auth";

const assetName = `Vintage Guitar Asset E2E ${randomUUID()}`;

/** The dialog's Category select is named by, and focusable from, its visible label. */
async function expectCategoryLabelled(page: Page, dialog: Locator) {
  const combobox = dialog.getByRole("combobox", { name: "Category", exact: true });
  await expect(combobox).toHaveCount(1);
  await expect(combobox).toBeVisible();

  const label = dialog.locator("label").filter({ hasText: /^Category$/ });
  await expect(label).toBeVisible();
  const id = await combobox.getAttribute("id");
  expect(id).toBeTruthy();
  await expect(label).toHaveAttribute("for", id!);
  expect(
    await combobox.evaluate((el) =>
      Array.from((el as HTMLButtonElement).labels ?? [], (l) => l.textContent),
    ),
  ).toEqual(["Category"]);

  await expect(combobox).not.toBeFocused();
  // Look up by id: the dialog is aria-hidden while the list is open.
  const trigger = page.locator(`[id="${id}"]`);
  // An open list takes focus at once, so record the trigger's focus as it happens.
  await trigger.evaluate((el) => {
    el.removeAttribute("data-e2e-focused");
    el.addEventListener("focus", () => el.setAttribute("data-e2e-focused", "true"), {
      once: true,
    });
  });
  await label.click();
  await expect(trigger).toHaveAttribute("data-e2e-focused", "true");
  // A label click can also open the list. Close it, so focus returns to the trigger.
  if ((await trigger.getAttribute("aria-expanded")) === "true") {
    await expect(page.getByRole("option", { name: "Other", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
  }
  await expect(combobox).toBeFocused();
}

test.afterEach(async ({ page }) => {
  // Keep the total-assets assertions valid when this test reuses a DB.
  const response = await page.request.get("/api/assets");
  expect(response.ok()).toBe(true);
  const { assets } = (await response.json()) as { assets: { id: string; name: string }[] };
  for (const asset of assets.filter((asset) => asset.name === assetName)) {
    const removed = await page.request.delete(`/api/assets/${asset.id}`);
    expect(removed.ok()).toBe(true);
  }
});

test("asset: add via UI, appears with its value, edit updates value and the net-worth tile", async ({
  page,
}) => {
  await ensureAuth(page);

  await page.goto("/assets");
  await page.getByRole("button", { name: /add asset/i }).first().click();

  const createDialog = page.getByRole("dialog");
  await expect(createDialog.getByRole("heading", { name: /add asset/i })).toBeVisible();
  await expectCategoryLabelled(page, createDialog);
  await createDialog.locator("#name").fill(assetName);
  await createDialog.locator("input[inputmode='decimal']").fill("812.34");
  await createDialog.getByRole("button", { name: /^save$/i }).click();
  await expect(createDialog).toBeHidden();

  const assetRow = page.locator("tr").filter({ hasText: assetName });
  await expect(assetRow).toHaveCount(1);
  await expect(assetRow).toContainText("$812.34");

  // "Total assets" tile — this spec is the only one in the suite that ever
  // creates an asset, so the tile's total is exactly this asset's value.
  const totalTile = page.locator("div.rounded-lg").filter({ hasText: "Total assets" });
  await expect(totalTile).toContainText("$812.34");

  // Edit the asset and confirm both the row and the net-worth tile update.
  await assetRow.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog");
  await expect(editDialog.getByRole("heading", { name: /edit asset/i })).toBeVisible();
  await expectCategoryLabelled(page, editDialog);
  await editDialog.locator("input[inputmode='decimal']").fill("999.99");
  await editDialog.getByRole("button", { name: /^save$/i }).click();
  await expect(editDialog).toBeHidden();

  await expect(assetRow).toContainText("$999.99");
  await expect(assetRow).not.toContainText("$812.34");
  await expect(totalTile).toContainText("$999.99");
});

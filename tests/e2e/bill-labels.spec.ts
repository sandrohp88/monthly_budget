import { test, expect, type Locator, type Page } from "@playwright/test";
import { ensureAuth } from "./auth";

/**
 * Opens a select by keyboard, moves from the first (selected) option to the
 * second one and commits it with Enter.
 */
async function selectSecondOptionByKeyboard(page: Page, combobox: Locator) {
  await combobox.focus();
  await expect(combobox).toBeFocused();
  await combobox.press("Enter");

  const options = page.getByRole("option");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toBeFocused();
  const picked = (await options.nth(1).innerText()).trim();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(combobox).toHaveText(picked);
  await expect(combobox).toBeFocused();

  // Escape dismisses the list only: the value and the dialog stay.
  await combobox.press("Enter");
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(combobox).toHaveText(picked);
  await expect(combobox).toBeFocused();
}

test("bill dialogs: every select keeps its visible label as accessible name", async ({ page }) => {
  await ensureAuth(page);

  // Each select needs a second option. Both kinds of fixture are removed at the
  // end because the suite shares one DB and some specs expect a lone card.
  const stamp = Date.now();
  const categoryIds: string[] = [];
  let cardId: string | undefined;

  try {
    for (const suffix of ["A", "B"]) {
      const res = await page.request.post("/api/categories", {
        data: { name: `Label Test ${suffix} ${stamp}`, color: "#4ade80", kind: "expense" },
      });
      expect(res.ok()).toBe(true);
      categoryIds.push(((await res.json()) as { category: { id: string } }).category.id);
    }
    const cardRes = await page.request.post("/api/credit-cards", {
      data: {
        name: `Label Test Card ${stamp}`,
        statementDay: 5,
        statementCycleMode: "calendar_day",
        statementCycleIntervalDays: 31,
        dueDay: 20,
        autoPay: false,
      },
    });
    expect(cardRes.ok()).toBe(true);
    cardId = ((await cardRes.json()) as { card: { id: string } }).card.id;

    await page.goto("/bills");

    // ── Add bill ──────────────────────────────────────────────────────────
    await page.getByRole("button", { name: /^add bill$/i }).click();
    const billDialog = page.getByRole("dialog", { name: /^add bill$/i });
    await expect(billDialog).toBeVisible();

    const category = billDialog.getByRole("combobox", { name: /^category$/i });
    const frequency = billDialog.getByRole("combobox", { name: /^frequency$/i });
    const paidVia = billDialog.getByRole("combobox", { name: /^paid via$/i });
    for (const combobox of [category, frequency, paidVia]) {
      await expect(combobox).toBeVisible();
    }

    for (const combobox of [category, frequency, paidVia]) {
      await selectSecondOptionByKeyboard(page, combobox);
      // The same name must still resolve after the value changes.
      await expect(combobox).toBeVisible();
    }

    // "Add new" is its own button, just before the Category select in tab order.
    const addNew = billDialog.getByRole("button", { name: /^add new$/i });
    await category.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(addNew).toBeFocused();
    await page.keyboard.press("Enter");

    const categoryDialog = page.getByRole("dialog", { name: /^add category$/i });
    await expect(categoryDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(categoryDialog).toBeHidden();
    await expect(category).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(billDialog).toBeHidden();

    // ── Add variable bill ─────────────────────────────────────────────────
    await page
      .getByRole("button", { name: /^add variable$/i })
      .first()
      .click();
    const variableDialog = page.getByRole("dialog", { name: /^add variable bill$/i });
    await expect(variableDialog).toBeVisible();

    const variableCategory = variableDialog.getByRole("combobox", { name: /^category$/i });
    await expect(variableCategory).toBeVisible();
    await selectSecondOptionByKeyboard(page, variableCategory);
    await expect(variableCategory).toBeVisible();
  } finally {
    if (cardId) {
      expect((await page.request.delete(`/api/credit-cards/${cardId}`)).ok()).toBe(true);
    }
    for (const id of categoryIds) {
      expect((await page.request.delete(`/api/categories/${id}`)).ok()).toBe(true);
    }
  }
});

import type { Locator, Page } from "@playwright/test";
import { DEMO_APPLICATION } from "./env";
import { asRole, expect, test } from "./fixtures";

/**
 * Read only. Each dialog is opened from the keyboard and closed with Escape. Nothing is ever confirmed, so no
 * data changes. A test is skipped, with the reason, when its button is not on the page for the current demo data.
 */

/**
 * True when the element is on the page within 5 seconds. Pages stream in after the load event, so a button can
 * arrive a moment later. Only an element still absent after that counts as missing.
 */
async function appears(locator: Locator): Promise<boolean> {
  return locator
    .first()
    .waitFor({ state: "attached", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
}

async function checkDialog(page: Page, opener: Locator, what: string) {
  if (!(await appears(opener))) {
    test.skip(true, `${what}: the button is not on the page with the current demo data, so there is no dialog to check.`);
  }
  const button = opener.first();
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");

  const dialog = page.locator("dialog[open]");
  await expect(dialog, `${what}: the dialog opens`).toHaveCount(1);
  await expect(dialog).toBeVisible();
  // Focus moves inside the dialog.
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement)), { message: `${what}: focus is inside the dialog` }).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]"), `${what}: Escape closes the dialog`).toHaveCount(0);
  await expect(button, `${what}: focus returns to the button`).toBeFocused();
}

test.describe("student dialogs", () => {
  asRole("student");

  test(`Withdraw on ${DEMO_APPLICATION} opens by keyboard and closes with Escape (not confirmed)`, async ({ page }) => {
    await page.goto(`/student/applications/${DEMO_APPLICATION}`);
    await checkDialog(page, page.getByRole("button", { name: "Withdraw application" }), "Withdraw");
  });

  test(`Pay on ${DEMO_APPLICATION} opens by keyboard and closes with Escape (not confirmed)`, async ({ page }) => {
    await page.goto(`/student/pay/${DEMO_APPLICATION}`);
    const card = page.locator("#pm-card");
    if (!(await appears(card))) {
      test.skip(true, `Pay: ${DEMO_APPLICATION} has no deposit to pay with the current demo data, so there is no dialog to check.`);
    }
    // Choosing a method only changes the form on the page.
    await card.check();
    await checkDialog(page, page.getByRole("button", { name: /^Pay K/ }), "Pay");
  });
});

test.describe("owner dialogs", () => {
  asRole("owner");

  test("Assign on a repair request opens by keyboard and closes with Escape (not confirmed)", async ({ page }) => {
    await page.goto("/owner/tickets");
    await checkDialog(page, page.getByRole("button", { name: /^(Assign|Reassign) / }), "Assign");
  });
});

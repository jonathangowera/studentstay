import type { Locator, Page } from "@playwright/test";
import { expectNoSeriousAxeViolations, expectNoSidewaysScrollOnMobile } from "./axe";
import { ACCOUNTS, DEMO_APPLICATION } from "./env";
import { asRole, expect, openPage, test } from "./fixtures";

/**
 * Read only. Each dialog is opened from the keyboard and closed with Escape or Cancel. Nothing is ever confirmed, so
 * no data changes. A test is skipped, with the reason, when its button is not on the page for the current demo data.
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

/** Focus the button, press Enter, and check the dialog opened with focus inside it. Returns the open dialog. */
async function openByKeyboard(page: Page, button: Locator, what: string): Promise<Locator> {
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");

  const dialog = page.locator("dialog[open]");
  await expect(dialog, `${what}: the dialog opens`).toHaveCount(1);
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement)), { message: `${what}: focus is inside the dialog` }).toBe(true);
  return dialog;
}

async function expectClosedWithFocusOn(page: Page, button: Locator, what: string) {
  await expect(page.locator("dialog[open]"), `${what}: the dialog closes`).toHaveCount(0);
  await expect(button, `${what}: focus returns to the button`).toBeFocused();
}

async function checkDialog(page: Page, opener: Locator, what: string) {
  if (!(await appears(opener))) {
    test.skip(true, `${what}: the button is not on the page with the current demo data, so there is no dialog to check.`);
  }
  const button = opener.first();
  await openByKeyboard(page, button, what);
  await page.keyboard.press("Escape");
  await expectClosedWithFocusOn(page, button, `${what}: Escape`);
}

test.describe("student dialogs", () => {
  asRole("student");

  test(`Withdraw on ${DEMO_APPLICATION} opens by keyboard and closes with Escape (not confirmed)`, async ({ page }) => {
    await page.goto(`/student/applications/${DEMO_APPLICATION}`);
    await checkDialog(page, page.getByRole("button", { name: "Withdraw application" }), "Withdraw");
  });

  // Skipped on purpose until after the presentation: see docs/testing.md, "Pay dialog". Do not approve
  // APP-2026-0412 to make it run.
  test(`Pay on ${DEMO_APPLICATION} opens by keyboard and closes with Escape (not confirmed)`, async ({ page }) => {
    await page.goto(`/student/pay/${DEMO_APPLICATION}`);
    const card = page.locator("#pm-card");
    if (!(await appears(card))) {
      const said = ((await page.locator("main").getByRole("status").first().textContent({ timeout: 2_000 }).catch(() => null)) ?? "").trim();
      test.skip(
        true,
        `Pay: ${DEMO_APPLICATION} has no deposit to pay${said ? ` (the page says "${said}")` : ""}, so there is no Pay dialog to check. ` +
          `${DEMO_APPLICATION} is kept waiting for approval on purpose, because approving it is the live demonstration. ` +
          `Turn this check on after the presentation: see docs/testing.md, "Pay dialog".`,
      );
    }
    // Choosing a method only changes the form on the page.
    await card.check();
    await checkDialog(page, page.getByRole("button", { name: /^Pay K/ }), "Pay");
  });
});

const ASSIGN_BUTTON = /^(Assign|Reassign) /;
const ASSIGNABLE_STATUS = { pending: "Waiting to be assigned", reopened: "Reopened" } as const;

const NO_ASSIGNABLE_REPAIR =
  `Assign: no repair request on ${ACCOUNTS.owner.email}'s properties is "${ASSIGNABLE_STATUS.pending}" or "${ASSIGNABLE_STATUS.reopened}", ` +
  `so there is no Assign dialog to check. Create it once by hand, as in docs/testing.md, "Data for the Assign dialog test": ` +
  `${ACCOUNTS.student.email} applies to one of ${ACCOUNTS.owner.email}'s properties, ${ACCOUNTS.owner.email} accepts, ` +
  `${ACCOUNTS.student.email} pays the simulated deposit, then reports a repair that nobody assigns.`;

/** Columns of the repairs table: the reference is the row header, then Issue, Priority, Status, Assigned to, Due. */
const statusCell = (row: Locator) => row.locator("td:nth-of-type(3)");
const assignedCell = (row: Locator) => row.locator("td:nth-of-type(4)");

/**
 * The first repair that can be assigned, with its status label: waiting to be assigned first, else reopened. Null
 * when there is none.
 */
async function assignableRepair(page: Page): Promise<{ row: Locator; status: string } | null> {
  const rows = page.locator("table tbody tr").filter({ has: page.getByRole("button", { name: ASSIGN_BUTTON }) });
  for (const status of [ASSIGNABLE_STATUS.pending, ASSIGNABLE_STATUS.reopened]) {
    const match = rows.filter({ has: page.locator("td:nth-of-type(3)", { hasText: status }) });
    if (await match.count()) return { row: match.first(), status };
  }
  return null;
}

const rowByReference = (page: Page, reference: string) =>
  page.locator("table tbody tr").filter({ has: page.locator("th .ref").getByText(reference, { exact: true }) });

test.describe("owner dialogs", () => {
  asRole("owner");

  test("Assign on a repair waiting to be assigned: keyboard, focus, axe, Escape and Cancel (nothing saved)", async ({ page }) => {
    // Any POST except the session activity ping would be a form or server action, which this test must never send.
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname !== "/session/activity") posts.push(r.url());
    });

    await openPage(page, "/owner/tickets");
    // The board is on the page once its card heading is. A load error shows a notice instead and fails above.
    await expect(page.getByRole("heading", { name: "Tickets on my properties", level: 2 })).toBeVisible();

    const found = await assignableRepair(page);
    if (!found) {
      test.skip(true, NO_ASSIGNABLE_REPAIR);
      return;
    }
    const { row, status } = found;
    const reference = ((await row.locator("th .ref").textContent()) ?? "").trim();
    expect(reference, "the repair has a reference").not.toBe("");
    const assignedBefore = ((await assignedCell(row).textContent()) ?? "").trim();
    if (status === ASSIGNABLE_STATUS.pending) expect(assignedBefore, `${reference} is waiting, so nobody is assigned`).toBe("Not assigned");

    const what = `Assign ${reference}`;
    const button = row.getByRole("button", { name: ASSIGN_BUTTON });
    const dialog = await openByKeyboard(page, button, what);
    await expect(dialog.getByRole("heading", { name: /Assign a technician/ })).toBeVisible();
    await expect(dialog, `${what}: the dialog names the repair`).toContainText(reference);
    // Nothing is chosen. The test never picks a technician or presses "Assign and notify".
    const technician = dialog.getByLabel("Technician", { exact: true });
    if (await technician.count()) await expect(technician).toHaveValue("");

    await expectNoSeriousAxeViolations(page, `${what} dialog`);
    await expectNoSidewaysScrollOnMobile(page, `${what} dialog`);
    const box = await dialog.boundingBox();
    const width = page.viewportSize()?.width ?? 0;
    expect(box, `${what}: the dialog has a size`).not.toBeNull();
    expect(box!.x, `${what}: the dialog starts inside the window`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${what}: the dialog fits in ${width}px`).toBeLessThanOrEqual(width);

    await page.keyboard.press("Escape");
    await expectClosedWithFocusOn(page, button, `${what}: Escape`);

    const again = await openByKeyboard(page, button, `${what} (again)`);
    await again.getByRole("button", { name: "Cancel", exact: true }).click();
    await expectClosedWithFocusOn(page, button, `${what}: Cancel`);

    expect(posts, `${what}: nothing was sent to the server`).toEqual([]);

    // Still as it was, read fresh from the server.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Tickets on my properties", level: 2 })).toBeVisible();
    const after = rowByReference(page, reference);
    await expect(after, `${reference} is still on the board`).toHaveCount(1);
    // Only the status pill is compared: the Due soon or Overdue pill next to it depends on the clock.
    await expect(statusCell(after), `${reference} is still "${status}"`).toContainText(status);
    await expect(assignedCell(after), `${reference} keeps who is assigned`).toHaveText(assignedBefore);
  });
});

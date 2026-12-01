import { ACCOUNTS, DEMO_APPLICATION, WRITES_ALLOWED } from "./env";
import { expect, pageAs, test } from "./fixtures";

/**
 * CHANGES LIVE DEMO DATA. Runs only in the "writes" project (npm run e2e:writes) and only when E2E_ALLOW_WRITES=1.
 * It cannot be undone from the app: putting APP-2026-0412 back needs SQL by the project owner.
 */
test.describe.configure({ mode: "serial" });

test(`CHANGES LIVE DATA: ${ACCOUNTS.admin.email} approves ${DEMO_APPLICATION}, ${ACCOUNTS.student.email} pays the simulated deposit by Card, and a second Pay shows already paid`, async ({ browser }) => {
  test.skip(!WRITES_ALLOWED, "E2E_ALLOW_WRITES is not 1, so this test that changes live data does not run.");
  test.setTimeout(120_000);

  // 1. The administrator approves the recommendation, but only if the application is still waiting for approval.
  const admin = await pageAs(browser, "admin");
  await admin.goto(`/admin/allocation/${DEMO_APPLICATION}`);
  const approve = admin.getByRole("button", { name: "Approve recommendation 1" });
  if ((await approve.count()) === 0) {
    await admin.context().close();
    test.skip(true, `${DEMO_APPLICATION} is no longer waiting for approval, so nothing was changed. Reset it with SQL to run this flow again.`);
  }
  await expect(admin.getByText("Waiting for administrator approval").first()).toBeVisible();
  await approve.click();
  const decide = admin.locator("dialog[open]");
  await expect(decide.getByRole("heading", { name: "Approve the recommended room?" })).toBeVisible();
  await decide.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(admin.locator("dialog[open]")).toHaveCount(0);
  await expect(admin.getByText("Approved").first()).toBeVisible();
  await admin.context().close();

  // 2. The student pays the demonstration deposit by Card.
  const student = await pageAs(browser, "student");
  await student.goto(`/student/pay/${DEMO_APPLICATION}`);
  await expect(student.getByText("Demonstration payment. No real money moves.").first()).toBeVisible();
  await student.locator("#pm-card").check();
  await student.getByRole("button", { name: /^Pay K/ }).click();
  const confirm = student.locator("dialog[open]");
  await confirm.getByRole("button", { name: "Confirm payment" }).click();

  // 3. The receipt shows.
  await student.waitForURL(/\/student\/payments\/SIM-\d+\?paid=1$/, { timeout: 30_000 });
  await expect(student.getByText("Demonstration payment. No real money moves.").first()).toBeVisible();
  await expect(student.getByText("Card (simulated)").first()).toBeVisible();

  // 4. A second attempt is refused with the already paid message, and no Pay button is offered.
  await student.goto(`/student/pay/${DEMO_APPLICATION}`);
  await expect(student.getByText("This deposit is already paid. Your receipt is in Payments.")).toBeVisible();
  await expect(student.getByRole("button", { name: /^Pay K/ })).toHaveCount(0);
  await student.context().close();
});

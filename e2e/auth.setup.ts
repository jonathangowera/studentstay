import { mkdirSync } from "node:fs";
import { test as setup, expect } from "@playwright/test";
import { ACCOUNTS, NO_PASSWORD_MESSAGE, PASSWORD, ROLES, authFile } from "./env";

/**
 * Signs in each demo role once through the real sign-in form and saves the session in e2e/.auth/<role>.json.
 * Reads nothing else and changes no data.
 *
 * /sign-in also shows the create-account form, which has its own Email and Password fields, so every field is
 * looked up inside the "Sign in" region only. Each step is named, so a failure says which field or step broke.
 */
mkdirSync("e2e/.auth", { recursive: true });

for (const role of ROLES) {
  setup(`sign in as ${role}`, async ({ page }) => {
    setup.skip(!PASSWORD, NO_PASSWORD_MESSAGE);
    const account = ACCOUNTS[role];
    const form = page.getByRole("region", { name: "Sign in" });

    await setup.step("open /sign-in", async () => {
      await page.goto("/sign-in");
      await expect(form, "the Sign in form is on the page").toBeVisible();
    });
    await setup.step("fill Email", async () => {
      await form.getByLabel("Email", { exact: true }).fill(account.email);
    });
    await setup.step("fill Password", async () => {
      await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
    });
    await setup.step("press Sign in", async () => {
      await form.getByRole("button", { name: "Sign in", exact: true }).click();
    });
    await setup.step(`land on ${account.home}`, async () => {
      await page
        .waitForURL((url) => url.pathname === account.home || url.pathname.startsWith(`${account.home}/`), { timeout: 30_000 })
        .catch(async (err) => {
          // Say where the browser is, and any message the form shows (never the password).
          const alert = (await form.getByRole("alert").allTextContents().catch(() => [])).join(" ").trim();
          throw new Error(`Sign in as ${role} (${account.email}) did not reach ${account.home}. Now on ${new URL(page.url()).pathname}.${alert ? ` The form says: "${alert}".` : ""}`, { cause: err });
        });
    });
    await setup.step("check the role in the header", async () => {
      await expect(page.getByText(account.label, { exact: true }).first(), `the header shows "${account.label}"`).toBeVisible();
    });
    await setup.step(`save ${authFile(role)}`, async () => {
      await page.context().storageState({ path: authFile(role) });
    });
  });
}

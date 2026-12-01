import { mkdirSync } from "node:fs";
import { test as setup, expect } from "@playwright/test";
import { ACCOUNTS, NO_PASSWORD_MESSAGE, PASSWORD, ROLES, authFile } from "./env";

/**
 * Signs in each demo role once through the real sign-in form and saves the session in e2e/.auth/<role>.json.
 * Reads nothing else and changes no data.
 */
mkdirSync("e2e/.auth", { recursive: true });

for (const role of ROLES) {
  setup(`sign in as ${role}`, async ({ page }) => {
    setup.skip(!PASSWORD, NO_PASSWORD_MESSAGE);
    const account = ACCOUNTS[role];
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((url) => url.pathname === account.home || url.pathname.startsWith(`${account.home}/`), { timeout: 30_000 });
    await expect(page.getByText(account.label, { exact: true }).first()).toBeVisible();
    await page.context().storageState({ path: authFile(role) });
  });
}

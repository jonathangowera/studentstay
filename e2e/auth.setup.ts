import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
    await setup.step(`see "${account.label}" and Sign out in the header`, async () => {
      // The signed-in header is the sign that it worked. The address bar is not: with the dev server compiling the
      // role's home page, the redirect after sign-in can render the page before the URL changes.
      const signOut = page.getByRole("banner").getByRole("button", { name: "Sign out" });
      await expect(signOut)
        .toBeVisible()
        .catch(async (err) => {
          // Say where the browser is, and any message the form shows (never the password).
          const alert = (await form.getByRole("alert").allTextContents().catch(() => [])).join(" ").trim();
          throw new Error(`Sign in as ${role} (${account.email}) did not finish. Now on ${new URL(page.url()).pathname}.${alert ? ` The form says: "${alert}".` : ""}`, { cause: err });
        });
      await expect(page.getByRole("banner").getByText(account.label, { exact: true }), `the header shows "${account.label}"`).toBeVisible();
    });
    await setup.step(`open ${account.home} without being sent away`, async () => {
      await page.goto(account.home);
      await expect(page, `${account.home} kept the ${role} session`).toHaveURL((url) => url.pathname === account.home);
    });
    await setup.step(`save ${authFile(role)}`, async () => {
      await page.context().storageState({ path: authFile(role) });
      // Leave out the session-limit cookie (ss_activity). Each test then starts a fresh idle clock, as the app does
      // for a valid session without one. A saved one would reach the 30-minute idle limit during a long run, and the
      // sign-out that follows would end the shared saved session for every later test.
      const state = JSON.parse(readFileSync(authFile(role), "utf8")) as { cookies: { name: string }[] };
      state.cookies = state.cookies.filter((c) => c.name !== "ss_activity");
      writeFileSync(authFile(role), JSON.stringify(state, null, 2));
    });
  });
}

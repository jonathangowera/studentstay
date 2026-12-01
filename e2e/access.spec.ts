import { ACCOUNTS, ROLES } from "./env";
import { NAVIGATION_TIMEOUT, asRole, expect, signedOut, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: only opens pages and checks where the browser lands. */

const ALL_PROTECTED = ROLES.flatMap((r) => ROLE_PAGES[r]);

test.describe("signed out", () => {
  signedOut();
  for (const path of ALL_PROTECTED) {
    test(`${path} redirects to sign in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL((url) => url.pathname === "/sign-in", { timeout: NAVIGATION_TIMEOUT });
      // The sign-in page remembers where the visitor was going.
      expect(new URL(page.url()).searchParams.get("next")).toBe(path);
    });
  }
});

for (const role of ROLES) {
  test.describe(`${role} is refused other roles' main pages`, () => {
    asRole(role);
    for (const other of ROLES.filter((r) => r !== role)) {
      const path = ACCOUNTS[other].home;
      test(`${role} cannot open ${path}`, async ({ page }) => {
        await page.goto(path);
        await expect(page).toHaveURL((url) => url.pathname === "/no-access" || url.pathname === "/sign-in", { timeout: NAVIGATION_TIMEOUT });
      });
    }
  });
}

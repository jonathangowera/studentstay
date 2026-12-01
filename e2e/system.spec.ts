import { asRole, openPage, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: opens each page as platform.admin and checks it loaded. */
asRole("system");

test.describe("system pages", () => {
  for (const path of ROLE_PAGES.system) {
    test(`${path} loads with no error page`, async ({ page }) => {
      await openPage(page, path);
    });
  }
});

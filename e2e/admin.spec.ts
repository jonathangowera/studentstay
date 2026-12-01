import { asRole, openPage, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: opens each page as johnson.kawemba and checks it loaded. */
asRole("admin");

test.describe("admin pages", () => {
  for (const path of ROLE_PAGES.admin) {
    test(`${path} loads with no error page`, async ({ page }) => {
      await openPage(page, path);
    });
  }
});

import { asRole, openPage, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: opens each page as natasha.mwale and checks it loaded. */
asRole("student");

test.describe("student pages", () => {
  for (const path of ROLE_PAGES.student) {
    test(`${path} loads with no error page`, async ({ page }) => {
      await openPage(page, path);
    });
  }
});

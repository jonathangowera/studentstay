import { asRole, openPage, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: opens each page as joseph.sakala and checks it loaded. */
asRole("technician");

test.describe("technician pages", () => {
  for (const path of ROLE_PAGES.technician) {
    test(`${path} loads with no error page`, async ({ page }) => {
      await openPage(page, path);
    });
  }
});

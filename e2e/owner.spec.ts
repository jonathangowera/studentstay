import { asRole, openPage, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: opens each page as rachael.musongo and checks it loaded. */
asRole("owner");

test.describe("owner pages", () => {
  for (const path of ROLE_PAGES.owner) {
    test(`${path} loads with no error page`, async ({ page }) => {
      await openPage(page, path);
    });
  }
});

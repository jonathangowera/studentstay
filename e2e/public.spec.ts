import type { Page } from "@playwright/test";
import { NAVIGATION_TIMEOUT, expect, firstListingPath, openPage, signedOut, test } from "./fixtures";
import { PUBLIC_PAGES } from "./pages";
import { TERM_MONTHS } from "../src/lib/allocation/constants";

/** Read only. Signed out, as a visitor. */
signedOut();

/** Show the filter panel on narrow screens, where it starts hidden. */
async function showFilters(page: Page) {
  const toggle = page.getByRole("button", { name: "Show filters" });
  if (await toggle.isVisible()) await toggle.click();
}

const card = (page: Page, name: string) => page.locator("article.lcard").filter({ has: page.getByRole("link", { name, exact: true }) });

test.describe("public pages", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path} loads`, async ({ page }) => {
      await openPage(page, path);
    });
  }

  test("a listing page loads", async ({ page }) => {
    const path = await firstListingPath(page);
    await openPage(page, path);
  });

  test("the type filter narrows the results", async ({ page }) => {
    await openPage(page, "/listings");
    await showFilters(page);
    await page.getByRole("checkbox", { name: "University hostel" }).check();
    // Ticking a box updates the results by itself once the page's JavaScript has loaded. Apply filters also works
    // before then, so the tick is never lost.
    const apply = page.getByRole("button", { name: "Apply filters" });
    if (await apply.count()) await apply.click();
    await expect(page).toHaveURL(/[?&]type=university_hostel/, { timeout: NAVIGATION_TIMEOUT });
    const badges = page.locator("article.lcard .lc-badge");
    await expect(badges.first()).toBeVisible();
    for (const text of await badges.allTextContents()) expect(text).toBe("University hostel");
  });

  test("the budget filter goes into the address", async ({ page }) => {
    await openPage(page, "/listings");
    await showFilters(page);
    await page.getByLabel("Max", { exact: true }).fill("1500");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/[?&]max=1500/, { timeout: NAVIGATION_TIMEOUT });
    await expect(page.getByRole("list", { name: "Filters on" })).toBeVisible();
  });

  test("Riverside Hall appears under a monthly budget that covers a fifth of its cheapest term price", async ({ page }) => {
    await page.goto("/listings?type=university_hostel");
    const riverside = card(page, "Riverside Hall");
    await expect(riverside, "Riverside Hall is listed").toHaveCount(1);
    await expect(riverside.locator(".lc-price small")).toContainText("per term");
    const priceText = (await riverside.locator(".lc-price b").textContent()) ?? "";
    const termPrice = Number(priceText.replace(/[^\d.]/g, ""));
    expect(termPrice, `Riverside Hall price "${priceText}"`).toBeGreaterThan(0);

    const enough = Math.ceil(termPrice / TERM_MONTHS);
    await openPage(page, `/listings?type=university_hostel&max=${enough}`);
    await expect(card(page, "Riverside Hall"), `listed with a monthly budget of K${enough}`).toHaveCount(1);
    // The card still shows the stored term price, not a monthly figure.
    await expect(card(page, "Riverside Hall").locator(".lc-price b")).toHaveText(priceText);

    const tooLow = enough - 1;
    await page.goto(`/listings?type=university_hostel&max=${tooLow}`);
    await expect(card(page, "Riverside Hall"), `not listed with a monthly budget of K${tooLow}`).toHaveCount(0);
  });
});

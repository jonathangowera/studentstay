import type { Page } from "@playwright/test";
import { expectNoSeriousAxeViolations, expectNoSidewaysScrollOnMobile } from "./axe";
import { ROLES, type E2ERole } from "./env";
import { asRole, expect, firstListingPath, signedOut, test } from "./fixtures";
import { PUBLIC_PAGES, ROLE_PAGES } from "./pages";

/**
 * Read only. Runs in both the desktop (1440px) and mobile (360px) projects, so every page is checked at both widths.
 * Fails on serious or critical axe violations (WCAG 2.0 and 2.1, levels A and AA), on more or fewer than one h1,
 * and at 360px on a page that scrolls sideways.
 */

async function checkPage(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `HTTP status of ${path}`).toBeLessThan(400);
  await page.waitForLoadState("load");
  await checkCurrent(page, path);
}

/** The checks on the page as it is now, for example after opening a closed section. */
async function checkCurrent(page: Page, path: string) {
  await expectNoSeriousAxeViolations(page, path);
  await expect(page.locator("h1"), `${path} has exactly one h1`).toHaveCount(1);
  await expectNoSidewaysScrollOnMobile(page, path);
}

/** How many listings with a cover photo the gallery test opens, at most, looking for one with two or more photos. */
const GALLERY_TRIES = 5;
const GALLERY_SKIP =
  "Photo gallery: no listing with two or more photos was found, so there are no Previous and Next buttons to check. " +
  'This test does not upload photos. To run it, upload two photos to a published property, as in docs/testing.md, "Property photos (manual)", steps 1 and 2.';

test.describe("public pages", () => {
  signedOut();
  for (const path of PUBLIC_PAGES) {
    test(`${path} passes axe, has one h1, no sideways scroll`, async ({ page }) => {
      await checkPage(page, path);
    });
  }
  test("a listing page passes axe, has one h1, no sideways scroll", async ({ page }) => {
    await checkPage(page, await firstListingPath(page));
  });
  // Read only. Needs a published listing with two or more photos; the test never uploads one. Previous and Next
  // appear only with two or more photos, so it opens the listings on the first page of /listings whose card shows a
  // cover photo (at most GALLERY_TRIES of them) and uses the first with a Next photo button.
  test("a listing page's photo gallery works by keyboard", async ({ page }) => {
    await page.goto("/listings");
    await expect(page.locator("h1")).toBeVisible();
    const withCover = page.locator("article.lcard").filter({ has: page.locator("img.photo") });
    const hrefs = (await withCover.locator("h2 a, h3 a").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? "")))
      .filter((h) => /^\/listings\/[0-9a-f-]{36}$/.test(h))
      .slice(0, GALLERY_TRIES);
    test.skip(hrefs.length === 0, `${GALLERY_SKIP} No listing on the first page of /listings has a cover photo.`);

    const next = page.getByRole("button", { name: "Next photo" });
    let found = false;
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.locator("h1")).toBeVisible();
      if (await next.count()) {
        found = true;
        break;
      }
    }
    test.skip(!found, `${GALLERY_SKIP} ${hrefs.length} listing(s) on the first page of /listings have a cover photo, but none has a second photo.`);
    const counter = page.getByText(/^Photo \d+ of \d+$/);
    await expect(counter).toHaveText(/^Photo 1 of /);
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(counter).toHaveText(/^Photo 2 of /);
    await page.getByRole("button", { name: "Previous photo" }).focus();
    await page.keyboard.press("Space");
    await expect(counter).toHaveText(/^Photo 1 of /);
    await checkCurrent(page, "listing page after moving through the photos");
  });
});

for (const role of ROLES as readonly E2ERole[]) {
  test.describe(`${role} pages`, () => {
    asRole(role);
    for (const path of ROLE_PAGES[role]) {
      test(`${path} passes axe, has one h1, no sideways scroll`, async ({ page }) => {
        await checkPage(page, path);
      });
    }
  });
}

// Read only: the owner's first property, with its Add a room form, and again with Edit details open. Nothing is saved.
test.describe("owner property page", () => {
  asRole("owner");
  test("passes axe, has one h1, no sideways scroll, also with Edit details open", async ({ page }) => {
    await page.goto("/owner/listings");
    const link = page.locator('a[href^="/owner/listings/"]:not([href="/owner/listings/new"])').first();
    await link.waitFor({ state: "attached", timeout: 5_000 }).catch(() => {});
    test.skip((await link.count()) === 0, "rachael has no property to open with the current demo data.");
    const path = (await link.getAttribute("href")) ?? "";
    await checkPage(page, path);
    // The Photos section: the upload form, or the note that the property already has 10 photos. Nothing is uploaded.
    await expect(page.getByRole("heading", { name: "Photos", level: 2 })).toBeVisible();
    const upload = page.getByLabel("Photo", { exact: true });
    if (await upload.count()) {
      await expect(upload).toHaveAttribute("type", "file");
      await expect(page.getByLabel("Caption (optional)")).toBeVisible();
      await expect(page.getByRole("button", { name: "Upload photo" })).toBeVisible();
    } else {
      await expect(page.getByText("the most allowed. Delete one to add another.")).toBeVisible();
    }
    await page.getByText("Edit details", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Save details" })).toBeVisible();
    await checkCurrent(page, `${path} with Edit details open`);
  });
});

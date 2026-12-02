import { ACCOUNTS, ROLES } from "./env";
import { asRole, expect, signedOut, test } from "./fixtures";
import { ROLE_PAGES } from "./pages";

/** Read only: only opens pages and checks where the browser lands. */

const ALL_PROTECTED = ROLES.flatMap((r) => ROLE_PAGES[r]);

test.describe("signed out", () => {
  signedOut();
  for (const path of ALL_PROTECTED) {
    test(`${path} redirects to sign in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL((url) => url.pathname === "/sign-in");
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
        await expect(page).toHaveURL((url) => url.pathname === "/no-access" || url.pathname === "/sign-in");
      });
    }
  });
}

// The new-property form is for owners only. Opening it changes no data.
test.describe("only an owner can open /owner/listings/new", () => {
  for (const role of ROLES.filter((r) => r !== "owner")) {
    test.describe(role, () => {
      asRole(role);
      test(`${role} cannot open /owner/listings/new`, async ({ page }) => {
        await page.goto("/owner/listings/new");
        await expect(page).toHaveURL((url) => url.pathname === "/no-access" || url.pathname === "/sign-in");
      });
    });
  }
});

// Pages for one role only. Read only.
const ONE_ROLE_PAGES = [
  { path: "/owner/bookings", allowed: "owner" },
  { path: "/admin/bookings", allowed: "admin" },
  // Documents: only students open /student/documents and only university administrators open /admin/documents.
  { path: "/student/documents", allowed: "student" },
  { path: "/admin/documents", allowed: "admin" },
  // Announcements, notifications and reports. None of these tests sends or downloads anything.
  { path: "/owner/announcements", allowed: "owner" },
  { path: "/admin/announcements", allowed: "admin" },
  { path: "/system/announcements", allowed: "system" },
  { path: "/owner/notifications", allowed: "owner" },
  { path: "/admin/notifications", allowed: "admin" },
  { path: "/technician/notifications", allowed: "technician" },
  { path: "/system/notifications", allowed: "system" },
  { path: "/owner/reports", allowed: "owner" },
  { path: "/admin/reports", allowed: "admin" },
  { path: "/owner/reports/export", allowed: "owner" },
  { path: "/admin/reports/export", allowed: "admin" },
  // Rule versions. None of these tests saves or activates a rule.
  { path: "/admin/rules", allowed: "admin" },
  { path: "/admin/rules/new", allowed: "admin" },
] as const;

for (const { path, allowed } of ONE_ROLE_PAGES) {
  test.describe(`only ${allowed} can open ${path}`, () => {
    for (const role of ROLES.filter((r) => r !== allowed)) {
      test.describe(role, () => {
        asRole(role);
        test(`${role} cannot open ${path}`, async ({ page }) => {
          await page.goto(path);
          await expect(page).toHaveURL((url) => url.pathname === "/no-access" || url.pathname === "/sign-in");
        });
      });
    }
  });
}

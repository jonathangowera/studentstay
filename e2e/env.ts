/**
 * The five demo accounts. Emails come from environment variables with the invented demo defaults; the one shared
 * password comes only from E2E_PASSWORD. Never write a password in this folder.
 */
export type E2ERole = "student" | "owner" | "admin" | "technician" | "system";

export const ROLES: readonly E2ERole[] = ["student", "owner", "admin", "technician", "system"];

const env = (name: string, fallback: string) => process.env[name]?.trim() || fallback;

export const ACCOUNTS: Record<E2ERole, { email: string; home: string; label: string }> = {
  student: { email: env("E2E_STUDENT_EMAIL", "natasha.mwale@example.com"), home: "/student", label: "Student" },
  owner: { email: env("E2E_OWNER_EMAIL", "rachael.musongo@example.com"), home: "/owner", label: "Property owner" },
  admin: { email: env("E2E_ADMIN_EMAIL", "johnson.kawemba@example.com"), home: "/admin", label: "University administrator" },
  technician: { email: env("E2E_TECHNICIAN_EMAIL", "joseph.sakala@example.com"), home: "/technician", label: "Technician" },
  system: { email: env("E2E_SYSTEM_EMAIL", "platform.admin@example.com"), home: "/system", label: "System administrator" },
};

export const PASSWORD = process.env.E2E_PASSWORD ?? "";

export const NO_PASSWORD_MESSAGE = "E2E_PASSWORD is not set, so the end-to-end tests are skipped. See docs/testing.md.";

export const WRITES_ALLOWED = process.env.E2E_ALLOW_WRITES === "1";

/** Where the saved session for a role lives. The folder is git-ignored. */
export const authFile = (role: E2ERole) => `e2e/.auth/${role}.json`;

/** The demo application used by the tracker, the allocation page and the dialogs. */
export const DEMO_APPLICATION = "APP-2026-0412";

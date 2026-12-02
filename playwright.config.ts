import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running StudentStay. See docs/testing.md.
 *
 * Settings come from environment variables only. A local .env.e2e (git-ignored, never committed) is loaded when it
 * exists; values already set in the shell win.
 */
if (existsSync(".env.e2e")) process.loadEnvFile(".env.e2e");

const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(baseURL);
// A local run tests a production build: it is much faster than the dev server, which compiles each page on first
// use and was too slow under several workers. E2E_DEV=1 goes back to npm run dev.
const useDevServer = process.env.E2E_DEV === "1";

if (!process.env.E2E_PASSWORD) {
  console.warn("E2E_PASSWORD is not set, so every end-to-end test will be skipped. See docs/testing.md.");
}

const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  timeout: 30_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    timezoneId: "Africa/Lusaka",
    locale: "en-ZM",
  },
  projects: [
    // Signs in each demo role once and saves the session in e2e/.auth/<role>.json. One role at a time (the five
    // sign-ins share one file, and fullyParallel: false keeps a file in one worker), with one retry: parallel
    // sign-ins while the dev server compiled sometimes failed inside the app, although Supabase logged them as
    // successful. A retry only signs in again; it changes no data.
    { name: "setup", testMatch: /auth\.setup\.ts/, fullyParallel: false, retries: 1, use: desktop },
    // Read-only tests at 1440px and at 360px.
    { name: "desktop", testMatch: /\.spec\.ts$/, testIgnore: [/\.writes\.spec\.ts$/, /session\.spec\.ts$/], dependencies: ["setup"], use: desktop },
    {
      name: "mobile",
      testMatch: /\.spec\.ts$/,
      testIgnore: [/\.writes\.spec\.ts$/, /session\.spec\.ts$/],
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 800 } },
    },
    // Session limits (npm run e2e:session). Its own project so the normal suite is not slowed down. Each test signs in
    // itself and ends only its own session, so it does not need or touch the saved sessions. Changes no data.
    { name: "session", testMatch: /session\.spec\.ts$/, fullyParallel: false, use: desktop },
    // CHANGES LIVE DEMO DATA. Its tests skip themselves unless E2E_ALLOW_WRITES=1. Run only with npm run e2e:writes.
    { name: "writes", testMatch: /\.writes\.spec\.ts$/, dependencies: ["setup"], fullyParallel: false, use: desktop },
  ],
  // Start a server only when testing a local address, and reuse one that is already running. The timeout covers
  // npm run build.
  webServer: isLocal
    ? {
        command: useDevServer ? "npm run dev" : "npm run build && npm run start",
        url: baseURL,
        reuseExistingServer: true,
        timeout: 360_000,
        stdout: "pipe",
        stderr: "pipe",
      }
    : undefined,
});

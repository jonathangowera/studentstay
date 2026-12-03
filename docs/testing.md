# Testing StudentStay

There are two kinds of tests.

| Kind | Tool | Where | Command |
|---|---|---|---|
| Unit and page tests, no browser, no database | Vitest | `src/**/*.test.ts` | `npm test` |
| End-to-end tests in a real browser against a running app and the live Supabase data | Playwright and axe | `e2e/` | `npm run e2e` |

On this Windows machine, run `npm test` from PowerShell after `Set-Location "C:\Users\ACER\Documents\studentstay"` (upper-case C). From a lower-case `c:\` path every Vitest suite fails with "Cannot read properties of undefined (reading 'config')".

## End-to-end tests

### 1. Set the environment variables
Copy `.env.e2e.example` to `.env.e2e` and fill it in. `.env.e2e` is git-ignored. Never commit it, never paste the password into a file that is committed, a chat or a pull request. You can also set the variables in your shell; a shell value wins over the file.

| Variable | Needed | Meaning |
|---|---|---|
| `E2E_PASSWORD` | Yes | The one password shared by the five demo accounts. The project owner sets it in Supabase. Without it every end-to-end test is skipped with the message "E2E_PASSWORD is not set". |
| `E2E_BASE_URL` | No | Where the app runs. Default `http://localhost:3000`. For a localhost address, Playwright builds the app and starts it with `npm run build && npm run start`, or reuses a server that is already running on that address. |
| `E2E_DEV` | No | Leave empty. `1` makes Playwright start `npm run dev` instead of a production build. The dev server is much slower, so expect time-outs on busy pages. |
| `E2E_ALLOW_WRITES` | No | Leave empty. `1` lets the writes project change data (see below). |
| `SESSION_SECRET` | For a local build, and for one session test | The same value as in `.env.local`. A local e2e run uses a production build, which rejects every signed-in session without it (every test then lands on `/sign-in?reason=invalid`). The session tests also use it to sign a test cookie; without it that test is skipped. Never print it. |
| `E2E_STUDENT_EMAIL`, `E2E_OWNER_EMAIL`, `E2E_ADMIN_EMAIL`, `E2E_TECHNICIAN_EMAIL`, `E2E_SYSTEM_EMAIL` | No | Defaults: `natasha.mwale@example.com`, `rachael.musongo@example.com`, `johnson.kawemba@example.com`, `joseph.sakala@example.com`, `platform.admin@example.com`. |

PowerShell, for this window only, without the password showing on screen or in the command history:
```powershell
$env:E2E_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'Demo password')).Password
```

The first time, install the browser: `npx playwright install chromium`.

### 2. Run
| Script | What it runs | Changes data? |
|---|---|---|
| `npm run e2e` | The `setup` step, then every read-only test in the `desktop` (1440px) and `mobile` (360px) projects, on 2 workers | No |
| `npm run e2e:ui` | The same tests in Playwright's interactive window | No |
| `npm run e2e:session` | The `session` project: session limits and the warning dialog (`e2e/session.spec.ts`). Each test signs in as the student through the form, in its own browser, and ends only that session | No |
| `npm run e2e:writes` | The `setup` step, then the `writes` project, one test at a time. Its tests skip themselves unless `E2E_ALLOW_WRITES=1` | **Yes, when `E2E_ALLOW_WRITES=1`** |

The first run builds the app, which takes a few minutes (Playwright waits up to 6 minutes for the server). The server is reused only when it is already running: if `npm run dev` is running on port 3000, the tests use it, so stop it first to test the production build. After you change the code, stop any running server so the next run builds again.

Each test has 30 seconds, and each check waits up to 15 seconds. If a page needs longer, find out why the page is slow rather than raising these limits.

Results: the list in the terminal, and an HTML report in `playwright-report/` (`npx playwright show-report`). Traces and screenshots of failed tests go to `test-results/`. Both folders are git-ignored.

### 3. What the projects do
- `setup` (`e2e/auth.setup.ts`): signs in each of the five roles once through the real sign-in form and saves the session in `e2e/.auth/<role>.json` (git-ignored). Those files hold live session cookies: do not share them. The session-limit cookie `ss_activity` is left out of the saved files, so each test starts a fresh idle clock (the app does this for a valid session with no cookie). A long run therefore never reaches the 30-minute idle limit; the 12 hours count from each run's sign-in.
- `desktop` and `mobile` run the same read-only tests at two widths. They only open pages, tick filters, and open and close dialogs. They never confirm anything.
  - Smoke (`public.spec.ts`, `student.spec.ts`, `owner.spec.ts`, `admin.spec.ts`, `technician.spec.ts`, `system.spec.ts`): each page loads with no error page, no "We could not load" notice, no not-found page and a visible h1. The public tests also check the type and budget filters, and that Riverside Hall is listed under a monthly budget of one fifth of its cheapest term price (and not under K1 less).
  - Access (`access.spec.ts`): signed out, every protected page goes to sign in with the page in `next`. Each role lands on `/no-access` or sign in for the other roles' home pages.
  - Accessibility (`a11y.spec.ts`): axe with the WCAG 2.0 and 2.1 A and AA tags on every smoke-test page, at both widths. It fails on a serious or critical violation and lists the rule and the elements. Each page must have exactly one h1. At 360px the page must not scroll sideways.
  - Dialogs (`dialogs.spec.ts`): Withdraw (tracker for APP-2026-0412), Pay (`/student/pay/APP-2026-0412`) and Assign (`/owner/tickets`). Each opens with Enter on its focused button, focus moves inside, Escape closes it and focus returns to the button. When a button is not on the page for the current data, the test is skipped and says why.
    - Pay is skipped on purpose for now: see "Pay dialog" below.
    - Assign uses one repair on rachael's properties that is Waiting to be assigned (or, failing that, Reopened). With the dialog open it also runs axe and, at 360px, checks that nothing scrolls sideways and the dialog fits the window. It closes the dialog once with Escape and once with Cancel. It never chooses a technician or presses "Assign and notify", fails if any form is sent, and after a reload checks that the repair still has the same status and the same "Assigned to". Without such a repair it is skipped; see "Data for the Assign dialog test" below.
  - Photo gallery (`a11y.spec.ts`): opens up to 5 listings from the first page of `/listings` whose card shows a cover photo, and uses the first with two or more photos to check Next photo (Enter) and Previous photo (Space). It never uploads a photo. With no such listing it is skipped and says which case it found (no cover photos, or covers but no second photo).
- `session` (`session.spec.ts`, only with `npm run e2e:session`), at 1440px, plus the warning at 360px:
  - Sign-in sets `ss_activity`: HTTP-only, Lax, Secure (except with `E2E_DEV=1` on http), lasting 12 hours, not readable from page scripts.
  - With `SESSION_SECRET`: a correctly signed cookie with the last activity 31 minutes ago sends the next request to `/sign-in?reason=idle&next=%2Fstudent%2Fapplications`, and the session has really ended.
  - A forged cookie gives `/sign-in?reason=invalid` and "Please sign in again.". A deleted cookie gets a fresh one, with no sign-out.
  - The warning, with Playwright's fake clock in the browser only (the server keeps 30 minutes): it opens 2 minutes before the limit with focus on "Stay signed in", the countdown moves, axe passes and nothing scrolls sideways at 360px, Escape does not close it, "Stay signed in" closes it and returns focus, and at zero the browser goes to `/sign-in?reason=idle`. It never presses "Sign out now", which would end the student's sessions everywhere, including the saved one.
- `writes` (`*.writes.spec.ts`), only with `E2E_ALLOW_WRITES=1`. Every test title starts with "CHANGES LIVE DATA" and says what it changes.
  - `flow.writes.spec.ts`: Johnson approves APP-2026-0412, Natasha pays the simulated deposit by Card, the receipt shows, and a second attempt shows "This deposit is already paid". It first checks that APP-2026-0412 is still waiting for approval, and skips with a message if not.

### Data for the Assign dialog test (one time, by hand)
The Assign dialog test needs a repair on one of rachael's properties that nobody has assigned. The demo data has none, and no test creates one. The project owner sets it up once, by hand, in the app. Use invented text only.
1. Sign in as `natasha.mwale@example.com`. Apply privately to one of rachael's properties (Olympia Park or Northmead), and submit the application.
2. Sign in as `rachael.musongo@example.com`. Open Applications, open natasha's application and Accept it, choosing a free bed. The bed is held for 48 hours.
3. Sign in as natasha again, within those 48 hours. Open the application and pay the demonstration deposit (Mobile money or Card). No real money moves. The booking is now reserved.
4. Still as natasha, open Repairs and report a repair for that place, for example "Dripping kitchen tap". Do not assign it.
5. Run `npm run e2e`. The Assign test now runs instead of being skipped.

What this leaves in the shared demo data, which the app cannot undo: one private application (accepted), one simulated deposit payment (successful), one booking (reserved) on a bed at that property, and one repair request (Waiting to be assigned), with their timeline entries, notifications and audit log rows. Owner reports and the tenants of that property now count natasha. Tell the team.

Keep the repair waiting. If someone assigns it, the test looks for a Reopened repair instead, and otherwise is skipped again. Reporting a second repair as natasha (step 4) brings it back.

### Pay dialog (skipped until after the presentation)
The Pay test needs APP-2026-0412 to have a deposit to pay, which happens only after it is approved. Approving it is the live demonstration, so it stays waiting for approval and the test is skipped with a message that says so. Nobody approves it to make this test run, and `flow.writes.spec.ts` is unchanged. After the presentation, once APP-2026-0412 has been approved (by the demonstration itself or by `npm run e2e:writes`, agreed with the team) and before its deposit is paid, the test runs by itself; it never pays. Once the deposit is paid there is again nothing to pay and it is skipped. Turning it on for good then means pointing it at another approved, unpaid application.

### Owner: add a property (manual)
There is no automatic test that creates a property, because it would change the live data. The e2e suite only checks that `/owner/listings/new` and the owner's property page load, refuse other roles, pass axe and do not scroll sideways. To try the whole flow by hand, agree it with the team first, because it leaves a new property in the shared demo data:
1. Sign in as `rachael.musongo@example.com`. Open My properties and press Add a property.
2. Fill in the details. Choose Private rental or Recognised boarding house and a price unit. Save draft. The property page opens with Draft and "Draft saved".
3. Add a room: number, type, price. The dialog says how many beds it creates. Confirm. The room appears with its beds. Adding the same room number again shows "This property already has a room with that number".
4. Open Edit details, change the description and save. The price unit shows but cannot be changed.
5. Press Submit for review and confirm. The pill changes to Awaiting moderation.
6. Sign in as `platform.admin@example.com`, open `/system/listings` and Publish the property.
7. Sign out. The property is on `/listings` with no distance (distances are added by the platform team). A student can apply to it as a private application.

There is no way to delete a property or room from the app. Removing one needs SQL by the project owner.

### Documents: upload and review (manual)
There is no automatic upload test, because files cannot be deleted from the app. Use only invented demo files (for example a blank page saved as PDF), never a real ID. Agree it with the team first: every upload stays in the private bucket.
1. Sign in as `natasha.mwale@example.com`. Open Documents, or an open application, and upload a small PDF as National ID or passport. It shows Verification pending.
2. Try a `.docx` file, a `.png` renamed to `.pdf`, and a file over 4 MB. Each is refused with "Use a PDF, JPEG or PNG, up to 4 MB." and nothing is uploaded.
3. Press View. The file opens in a new tab. Copy the address and open it again after 60 seconds: it no longer works.
4. Sign in as `johnson.kawemba@example.com`. Open Documents, find the file under Verification pending, press Review, View it, choose Ask to upload again without a note (refused), then with a note. Save.
5. Back as natasha: the document shows Resubmission required, the note and Upload again. Upload a new file: it becomes current and the old one moves to Earlier uploads.
6. Sign in as `rachael.musongo@example.com`, open a property and upload a Proof of ownership under Owner documents. As johnson, open Property ownership: it is there only if the property is partnered with UNZA. Verifying it changes the property's public badge.

### Announcements (manual)
There is no automatic test that sends an announcement, because sent announcements and their notifications cannot be removed from the app. Agree it with the team first, and use invented text only.
1. Sign in as `rachael.musongo@example.com`. Announcements offers only Tenants of a property, with her own properties. Write a title and a message with two lines, press Review and send. The dialog shows "To: Tenants of <property>" and the text. Send. The list shows Sent and "Sent to N people" (N can be 0 if nobody has a reserved or occupied booking there).
2. Sign in as `johnson.kawemba@example.com`. Announcements offers Everyone at UNZA (students and staff), Everyone with a role (Students or University administrators at UNZA) and Tenants of a property. Send one to All students at UNZA.
3. Sign in as `natasha.mwale@example.com`. Notifications shows both announcements (if she is a tenant of rachael's property), as plain text with the line break kept and no Open button. The count next to Notifications goes down after Mark as read.
4. Sign in as `platform.admin@example.com`. Announcements also offers Everyone on StudentStay. Notifications works the same.
5. Reports: as rachael open Reports, switch the period and download the CSV; as johnson the same. Open the CSV: only counts and amounts, no names.

### Allocation rule versions (manual)
There is no automatic test that saves or activates a rule, because a saved version cannot be deleted and an activated one changes the next matching run. Agree it with the team first. There is no preview step: trying a draft on an application is not built (it would need the service role).
1. Sign in as `johnson.kawemba@example.com` and open Allocation rules. Each version shows Active, Draft or Used by N runs. The active version and used versions offer View and Copy to new version, not Edit.
2. Press New version. The form is filled from the active version. Change two weights so the total is 95: the total reads "Total: 95 of 100. Add 5." and Save as a draft stays disabled. Fix it to 100 and turn off Budget ceiling: a warning appears. Save. The page shows "Saved as version N, a draft."
3. Back on Allocation rules, the new version shows Draft with Edit and Activate. Open it, change the name, Save changes.
4. Press Activate. The dialog says it replaces the current version for new matching runs, that existing recommendations keep their rule, and lists the weights. Go back closes it with nothing changed. Activate again and confirm. The new version is Active and the old one is no longer active. Open the new version: it is read only now.
5. Put things back: Activate the previous version from its row. Your draft stays as a version (it cannot be deleted).
6. Sign in as `natasha.mwale@example.com` and open `/admin/rules` and `/admin/rules/new`: both go to the no-access page.

### Property photos (manual)
There is no automatic upload test, because it would change the live data. The e2e suite only checks that the owner's property page shows the Photos section with its upload field, that the listings page and a property page pass axe and do not scroll sideways at 360px, and (only when a listing already has two or more photos) that Previous photo and Next photo work from the keyboard. Agree a manual test with the team first: photos on a published property are public at once.

Use only invented pictures: a drawing of a building, a plain coloured square, or a photo of an empty room you made for the test. Never a photo of a real person, a real ID, or someone else's property. Make three small files: `front.jpg`, `kitchen.png` and `yard.webp`, each under 4 MB.
1. Sign in as `rachael.musongo@example.com`. Open My properties and one of her properties (a draft works too). The Photos section says "No photos yet" and "0 of 10 photos".
2. Upload `front.jpg` with the caption Front of the building. It shows "Photo added. It is the cover photo." and Photo 1 of 1 with the Cover photo pill. Upload `kitchen.png` with no caption and `yard.webp` with the caption Back yard.
3. Try these. Each is refused with a plain message and nothing is added: a `.gif`; a text file renamed to `notes.jpg` (wrong first bytes); a `.png` renamed to `.jpg`; a picture over 4 MB. The caption box stops at 140 characters.
4. Press Move up on Photo 3, then Make cover on it. It becomes Photo 1 with the Cover photo pill. Press Move down on the cover. The numbers stay 1, 2, 3 with one cover.
5. Open Edit caption on the photo with no caption, type Shared kitchen and Save caption. Then clear it and save again: it shows "No caption".
6. Press Delete on the cover. The dialog says it is the cover photo and the next photo becomes the cover. Press Cancel: nothing changes and focus returns to the Delete button. Press Delete again and Delete photo. It shows "Photo deleted." and the next photo is now the cover.
7. Delete really removes the file (only after the migration with the managers' read rule is applied): before step 6, open the cover photo in a new tab (right-click the preview, Open image in new tab) and copy its address, which looks like `.../storage/v1/object/public/listing-photos/<listing id>/<random id>.jpg`. After the delete, open that address again in a private window. It must answer "Object not found" (or an error page), not the picture. If the page instead said "The photo was removed from the property. Its file will be cleaned up later.", the file was not removed: note the reference and tell the project owner.
8. Upload until the property has 10 photos. The upload form is replaced by "This property has 10 photos, the most allowed. Delete one to add another."
9. Sign out (anonymous visitor). If the property is published: on `/listings` its card shows the cover photo; other cards keep the illustration. Open the property page: the gallery shows the cover first, with the caption as a label. Press Tab to Next photo and press Enter, then Previous photo and Space: "Photo 2 of N" changes and is read out by a screen reader. Narrow the window to 360px: nothing scrolls sideways and the page does not jump when a photo loads. A draft property is not on `/listings` at all.
10. Sign in as `platform.admin@example.com` and open `/system/listings`. Each listing shows its photo count and a small cover preview; published ones have View public page.
11. Clean up: delete the test photos as rachael, so the demo data is as before.

### Session limits (manual)
Needs `SESSION_SECRET` in `.env.local` (and the same kind of value in Vercel for a deployed check). Nothing here changes data.
1. Sign in as `natasha.mwale@example.com`. In the browser's developer tools (Application, Cookies) `ss_activity` is there, HTTP-only, with an expiry about 12 hours away. Close the browser completely and open the site again: you are still signed in, and the cookie is still there.
2. Leave the tab alone. To avoid waiting 28 minutes, set `SESSION_IDLE_MINUTES=5` in `.env.local` and restart `npm run dev` (put it back afterwards). About 3 minutes after the page loaded (2 minutes before the limit, counted from a minute before the load) the dialog "You will be signed out soon" opens with focus on "Stay signed in" and a countdown. A screen reader hears the time left every 30 seconds, then every 10.
3. Press Escape: the dialog stays and focus stays on "Stay signed in". Press "Stay signed in": the dialog closes and focus returns to where it was.
4. Wait for the warning again and let it reach zero: you land on `/sign-in` with "You were signed out because you were inactive." Sign in: you go back to the page you were on.
5. Sign in again and leave the tab in the background (or close the laptop lid) for longer than the limit. Come back and click a link: you go to `/sign-in?reason=idle` with the page in `next`.
6. Open two tabs. Keep working in one; the other must not warn while you do.
7. In developer tools, change one digit of the `ss_activity` value and reload: `/sign-in?reason=invalid`, "Please sign in again.". Sign in, then delete the cookie instead and reload: you stay signed in and a new cookie appears.
8. Press Sign out in the header: `ss_activity` is gone.
9. The 12-hour limit: with `SESSION_MAX_HOURS=1`, keep using the site for an hour; the next page after that goes to `/sign-in?reason=max` ("Your session ended. Please sign in again.").
10. Production safety: on a Preview deployment without `SESSION_SECRET`, signing in lands on "Please sign in again." and the Vercel log shows "A signed-in session was rejected because SESSION_SECRET is missing". Add the secret and redeploy.

### Warning: the writes project changes the live demo data
There is one Supabase project, and the end-to-end tests use it. `npm run e2e:writes` with `E2E_ALLOW_WRITES=1` really approves APP-2026-0412, creates a booking and records a simulated deposit payment. The app cannot undo this. Putting the demo data back needs SQL by the project owner. Run it only when the team agrees, and tell the team afterwards. Never set `E2E_ALLOW_WRITES=1` in `.env.e2e` for everyday use.

Payments stay simulated: no real money moves, and no card or mobile-money number is ever typed.

### Reading a failure
- Sign-in fails in `setup`: check `E2E_PASSWORD`, and that the accounts have a password set.
- axe: the message names the rule (for example `color-contrast`), the impact and the CSS selectors of the elements. Look the rule up at https://dequeuniversity.com/rules/axe/.
- A smoke test that says "redirected to /sign-in": the saved session expired. Run again, and `setup` signs in afresh.

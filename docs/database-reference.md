# StudentStay database reference

Plain-text copy of the database design for people and AI tools. The SQL in `supabase/migrations/` is the source of truth.
If this file and the SQL disagree, the SQL wins. Update this file in the same pull request as any database change.

## The project
- Supabase project ref: `erzcamqjhoskqkmyxvxc` (region eu-west-1, Postgres 17). One database, used for everything for now.
- Everything in it is invented demo data. Payments are simulated. Do not add real personal data.
- Public URL and publishable key go in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The secret key goes in `SUPABASE_SERVICE_ROLE_KEY` (server only).

## Tables (23)
| Table | Holds |
|---|---|
| institutions | Universities and colleges. Evelyn Hone College is `validation_pending`. |
| profiles | One per sign-in account (created by a trigger). Role, name, institution, student number, preferences. |
| partners | Property owners and operators. `owner_id` is null for demo partners with no login. |
| listings | A property. Type, area, rules, facilities, `moderation` state, `verification` badge, `last_updated_at`. |
| listing_distances | Distance to each campus and whether that institution recognises the listing (`partnered`). |
| rooms | Room type, capacity, price. Inserting a room creates its beds automatically. |
| beds | One row per bed with `state`, who changed it, when, and `hold_expires_at`. |
| applications | University allocation or private. `status`, `status_reason`. |
| application_events | Timeline of status changes. Filled by a trigger. Read only. |
| allocation_rules | Per institution, versioned. Hard constraints (json) and five weights that total 100. |
| allocation_runs | One engine run for one application, plus the administrator decision. |
| allocation_candidates | Ranked rooms with score breakdown, and excluded rooms with reasons. |
| bookings | A student's claim on one bed for a period. Cannot overlap for one bed. |
| payments | Simulated payments only (`is_simulated` must be true). `status_reason` holds why an owner marked a payment failed (since `20261130000000_tidy.sql`). |
| maintenance_tickets | Repair requests. `status` changes only through functions. |
| ticket_events | Ticket timeline. Filled by a trigger. Read only. |
| announcements | A message with an audience. Sent with `publish_announcement`. |
| notifications | One row per recipient. Only `read_at` is writable by the user. |
| documents | Uploaded document record, automated check result, human review. File is in the private `documents` bucket. |
| listing_photos | A property's photos: storage path, optional caption (at most 140 characters), `position` (0 is the cover). At most 10 per listing. Files are in the public `listing-photos` bucket (since `20261202030000_listing_photos.sql`). |
| shortlist | A student's saved listings. |
| audit_events | Append-only log. Cannot be edited or deleted by anyone. |
| state_transitions | The allowed state changes, as data. |

Views: `listing_cards` (public, published listings with bed counts, `is_stale`, `distances`, `room_types`, `free_room_types`) and `private_application_inbox` (what an owner may see of a private applicant).

## Reading listings, rooms and beds: always name the columns
Since `20261112000001_limit_public_columns.sql`, visitors and signed-in users can read only some columns of `beds` and `listings`.
- Always list the columns you need: `select('id, name, area')`. Never `select('*')` or `select()` with no columns on `listings`, `rooms` or `beds`. On `beds` and `listings` it fails; on `rooms` it is the same rule for consistency.
- Visitors (`anon`) read `beds`: id, room_id, label, state, created_at. Signed-in users also read state_note, state_changed_at, hold_expires_at. Nobody reads held_for_application_id or state_changed_by from the browser.
- Visitors read `listings`: id, institution_id, name, type, area, address, description, house_rules, gender, gender_note, facilities, rent_unit, deposit_note, min_stay_note, verification, last_updated_at, lat, lng. Signed-in users also read partner_id, moderation, created_at, updated_at. The `moderation_note` column is not readable from the browser.
- Owners read the note on their own listing with `owner_moderation_note(p_listing)` (see the server-side actions). It returns null for a listing they do not own.
- Row-level security still decides which rows.

## Public search: budget and rent unit
The budget a student types is a monthly figure. Hostel prices are stored per term (`listings.rent_unit = 'term'`). Search (`src/lib/listings/filters.ts`, applied by `src/server/listings.ts`) compares a term price as price / `TERM_MONTHS` (5, from `src/lib/allocation/constants.ts`), the same rule as the allocation engine. Month prices are compared as stored.
- The database query writes this as price <= budget x `TERM_MONTHS`, which gives the same answer. Budget alone: one `or=` filter on `listing_cards` with a month branch (`rent_unit.eq.month`, `price_from.lte.<max>`, `price_to.gte.<min>`) and a term branch (the same with the budget x 5).
- Room type and budget together: the `rooms` query runs once per rent unit, filtering on the embedded `listings!inner(rent_unit)`, and the listing ids are merged.
- Example: a budget of K1,500 a month keeps a hostel at K7,500 a term (K1,500 a month) and drops one at K7,505 a term (K1,501 a month).
- Prices shown on cards, the compare page and the property page are never converted. They stay as stored, with "per term" or "per month". Price sort still uses the stored `price_from`.

## State lists
- `allocation_decision`: pending, approved, modified, rejected, rerun
- `application_route`: university_allocation, private
- `application_status`: draft, submitted, profile_incomplete, under_review, recommended, pending_approval, approved, accepted, declined, no_eligible_room, withdrawn, expired
- `audience_kind`: all, institution, listing, role, users
- `bed_state`: available, held, pending_approval, reserved, occupied, blocked_for_maintenance
- `booking_state`: reserved, occupied, cancelled, expired, released
- `check_result`: clear, unclear, possible_duplicate
- `document_kind`: national_id, proof_of_enrolment, ownership_proof
- `gender_policy`: female_only, male_only, mixed
- `listing_type`: university_hostel, recognised_boarding_house, private_rental
- `moderation_state`: draft, awaiting_moderation, published, requires_review, suspended
- `payment_purpose`: application_fee, deposit, rent
- `payment_status`: pending, successful, failed, refunded
- `review_decision`: pending, verified, resubmission_required, requires_review
- `room_type`: single, double, triple, quad
- `ticket_priority`: low, medium, high
- `ticket_status`: pending, assigned, in_progress, completed, reopened, escalated, cancelled
- `user_role`: student, owner, university_admin, technician, system_admin

## Allowed state changes
Any other change raises `INVALID_TRANSITION`. They are rows in `state_transitions`, so do not hard-code them in the app. Read the table if you need them.

### Bed
- `available` to `blocked_for_maintenance`, `held`, `pending_approval`
- `blocked_for_maintenance` to `available`
- `held` to `available`, `blocked_for_maintenance`, `reserved`
- `occupied` to `available`
- `pending_approval` to `available`, `reserved`
- `reserved` to `available`, `blocked_for_maintenance`, `occupied`

### Booking
- `occupied` to `released`
- `reserved` to `cancelled`, `expired`, `occupied`

### Application
- `accepted` to `expired`, `withdrawn`
- `approved` to `expired`, `withdrawn`
- `draft` to `submitted`, `withdrawn`
- `pending_approval` to `approved`, `declined`, `no_eligible_room`, `submitted`, `withdrawn`
- `profile_incomplete` to `expired`, `submitted`, `withdrawn`
- `recommended` to `pending_approval`, `submitted`, `withdrawn`
- `submitted` to `no_eligible_room`, `profile_incomplete`, `recommended`, `under_review`, `withdrawn`
- `under_review` to `accepted`, `declined`, `withdrawn`

### Ticket
- `assigned` to `cancelled`, `escalated`, `in_progress`, `pending`
- `completed` to `reopened`
- `escalated` to `assigned`, `completed`, `in_progress`
- `in_progress` to `completed`, `escalated`
- `pending` to `assigned`, `cancelled`
- `reopened` to `assigned`, `escalated`, `in_progress`

### Listing moderation
- `awaiting_moderation` to `published`, `requires_review`, `suspended`
- `draft` to `awaiting_moderation`
- `published` to `requires_review`, `suspended`
- `requires_review` to `awaiting_moderation`, `suspended`
- `suspended` to `awaiting_moderation`

### Payment
- `failed` to `pending`
- `pending` to `failed`, `successful`

## Roles
`student`, `owner`, `university_admin`, `technician`, `system_admin`. Stored on `profiles.role`.
- Only `student` or `owner` can be chosen at sign-up, by passing `signup_role` in the sign-up metadata: `supabase.auth.signUp({ email, password, options: { data: { full_name, signup_role: 'owner' } } })`. Anything else becomes `student`.
- Staff roles are assigned with SQL by an administrator (see section 2.2 and Appendix B of the design document).
- A user cannot change their own role. The column is not writable from the browser.

## What the browser can write directly (rows are still filtered by security policies)
- `profiles`: own personal fields only (name, phone, institution, student number, programme, preferences, privacy switches). Never `role`.
- `applications`: create a draft, edit a draft. Never `status`. Use `submit_application`.
- `shortlist`, `notifications.read_at`, `documents` (upload record), `announcements` (create), `listings` (create as draft, edit details), `rooms`, `listing_distances`, `partners`.
- `beds.state`, `state_note`: owners for their own listing, administrators for their own hostel. Changes must follow the allowed list.
- `maintenance_tickets`: create (student with a live booking); owner or administrator can edit priority, access notes, due date.
- `payments.status` and `payments.status_reason`: the owner of that tenancy only.
- `listing_photos` (people who manage the listing, `can_manage_listing`): insert listing_id, storage_path, caption, position, created_by (must be the signed-in person); update caption and position only; delete. `created_by` is not readable. See "Property photos" below.
- `allocation_rules` (university administrators, their own institution, through `rule_all`): insert institution_id, name, version, hard_constraints, the five weights, active, created_by; update name, hard_constraints, the five weights, active. The app never updates `active` directly: it calls `activate_allocation_rule`. See "Allocation rule versions" below.
- Not writable at all from the browser: `bookings`, `allocation_runs`, `allocation_candidates`, `audit_events`, `application_events`, `ticket_events`, `state_transitions`, any `status` or `moderation` column.

## Server-side actions (call with `supabase.rpc('name', {...})`)
| Function | Who | Notes |
|---|---|---|
| `submit_application(p_app)` | student | Returns `submitted` or `profile_incomplete`. Needs a verified email. |
| `withdraw_application(p_app, p_reason)` | student | Releases every bed set aside. Cancels a reserved booking. A repeat call on a withdrawn application does nothing, so the first reason is kept. |
| `decide_allocation(p_run, p_decision, p_bed, p_note, p_start, p_end)` | university administrator | `p_decision`: `approved`, `modified`, `rejected`, `rerun`. `modified` needs `p_bed` and a note; `rejected` needs a note. Creates the booking. |
| `decide_private_application(p_app, p_decision, p_bed, p_note)` | owner of the listing | `p_decision`: `accepted` (needs `p_bed`, holds it 48 hours) or `declined` (needs a note). |
| `record_simulated_payment(p_app, p_purpose, p_amount, p_method)` | student | A `deposit` on an accepted application confirms the booking. Returns the payment row. Raises `ALREADY_PAID` when the application already has a successful deposit; the unique index `payments_one_successful_deposit` backs this up for two calls at the same moment. |
| `assign_ticket(p_ticket, p_technician, p_note)` | owner or administrator of the property | |
| `set_ticket_status(p_ticket, p_new, p_note)` | technician (own: in_progress, completed, escalated), student (reopen within 7 days), owner (escalated, cancelled), administrator (escalated) | |
| `submit_listing_for_moderation(p_listing)` | owner or hostel administrator | |
| `moderate_listing(p_listing, p_state, p_note)` | partnered administrator or system administrator | `p_state`: `published`, `requires_review`, `suspended`. A note is required for the last two. |
| `confirm_listing_availability(p_listing)` | owner or hostel administrator | Refreshes "last updated". |
| `confirm_student_number(p_student)` | university administrator of that institution | Writes `profiles.student_number_confirmed` to the audit log. |
| `owner_moderation_note(p_listing)` | owner of the listing | Returns the listing's `moderation_note`, or null when the caller does not own the listing. Read only. |
| `publish_announcement(p_id)` | the author | Returns the number of recipients. |
| `activate_allocation_rule(p_rule)` | university administrator of the rule's institution (or system administrator), through `rule_all` | Makes one version active and the institution's other versions inactive, in one step. Raises `RULE_NOT_FOUND` (no such rule, or not readable) and `NOT_ALLOWED` (42501). Since `20261202020000_rule_versions.sql`. |

Server only (service role). Called by the allocation engine's server action, never from the browser:
| Function | Notes |
|---|---|
| `record_recommendation(p_app, p_rule, p_explanation, p_candidates jsonb, p_run_by)` | Saves one engine run all or nothing: the run, its candidates (at most 400 rows), the held top bed and the status change (`submitted` to `recommended` to `pending_approval`, or to `no_eligible_room`). Names `p_run_by` as the actor for the call, so the audit log, timeline and bed history show the administrator. Refuses a `p_run_by` who is not a university administrator of the application's institution (`NOT_ALLOWED`). Raises `BAD_INPUT`, `APPLICATION_NOT_FOUND`, `NOT_UNIVERSITY`, `INVALID_TRANSITION`, `RULE_NOT_ACTIVE`, `BED_UNAVAILABLE`. Granted to `service_role` only. |

Server only (service role, scheduled jobs). Never call from the browser: `expire_holds()`, `escalate_overdue_tickets()`, `_commit_booking`, `_notify`, `_release_beds`, `log_audit`.

## Scheduled jobs (pg_cron)
Migration `20261202000000_schedule_jobs.sql` turns on the `pg_cron` extension and schedules two jobs in the database. Times are cron times in UTC.

| Job name | Runs | Calls | What it does |
|---|---|---|---|
| `studentstay-expire-holds` | Every 15 minutes (`*/15 * * * *`) | `expire_holds()` | A held bed whose `hold_expires_at` has passed becomes `available` ("Hold expired"). The application behind it, if `accepted` or `approved`, becomes `expired` ("The bed hold expired"). |
| `studentstay-escalate-tickets` | Every hour, on the hour (`0 * * * *`) | `escalate_overdue_tickets()` | An `assigned` or `in_progress` repair past its `due_at` becomes `escalated` ("Past its target time"). |

So a hold can outlive its `hold_expires_at` by up to 15 minutes, and a repair can stay unescalated for up to an hour after its target time. See the payment note under "Known gaps".

## The allocation engine (slice S5)
Code: `src/lib/allocation/engine.ts` (pure, unit tested), loader `src/server/allocation/load.ts`, steps `src/server/allocation/run.ts`.
1. Order: `requireRole('university_admin')`, then with the administrator's OWN session read the application (university allocation, their institution, `submitted`) and the active rule. Only then the service role loads the pool and calls `record_recommendation` with `p_run_by` = the administrator. Decisions (`decide_allocation`) and `confirm_student_number` always use the administrator's own session. The service-role client (`src/server/supabase-admin.ts`) is imported only under `src/server/allocation/`.
2. Inputs, and only these (PRD FR5.6): the application's institution code, room type, monthly budget, who can stay, preferred facilities; the active rule (weights, `hard_constraints`); each room's id, number, type, price, wing, gender, its listing (rent unit, gender policy, facilities, last updated, distance, partnered) and its beds (state, `held_for_application_id`). Never a name, nationality, religion, student number or other personal detail.
3. Pool: every room of every published listing partnered with the institution (`listing_distances.partnered`).
4. Bed: one held or pending for this application, otherwise the lowest available label. A room with no such bed is never ranked, even with `bed_free` switched off.
5. Term prices are divided by `TERM_MONTHS = 5` (`src/lib/allocation/constants.ts`, TODO(OD): confirm per institution).
6. Hard constraints (a missing flag counts as on), first failing reason wins: "Not recognised for your institution", "No free bed in this room", "Gender policy: <policy>" (the room's gender, else the listing's), "Room type not requested (<type> room)", "Above your budget (K<monthly> a month)".
7. Scores 0 to 100, one decimal: room type 100 or 40; budget 100 up to the budget, then 100 - (ratio - 1) * 250 up to 1.2, then 0; distance max(0, 100 - 5 * km); facilities share of the preferred ones (100 if none); availability 100 up to 7 days, 100 - (days - 7) * 40 / 23 up to 30, then 30. Total = weighted sum / 100, two decimals, half up.
8. Ranking: total, then room number (numerically), then bed label. Top 5 kept with a bed each; excluded rooms kept with their reason, at most 300.
9. Recommendation is not allocation. A booking exists only after `decide_allocation`.
10. There is no preview of a draft rule. The pool of rooms needs the service role (it reads `beds.held_for_application_id`), so trying a draft on an application before activating it is not built.

## Demo dashboards (owner, technician, system administrator)
Every read and write uses the signed-in person's own session. No service role.
- `list_technicians()` (owner, university administrator, system administrator): id and full name of every technician, for assigning a repair. Read only.
- `deposit_quote(p_app)` (the student): which bed waits for the deposit and how much it is. Read only. Used by the tracker deposit card and the pay page. The pay action calls it again just before paying, and the amount it returns is the only amount ever sent to `record_simulated_payment`.

| Screen | Role | Reads | Writes |
|---|---|---|---|
| `/owner` | owner (no business: redirect to `/owner/setup`) | `partners`, own `listings` with `rooms(beds(state))` (filtered by `partner_id`, because published listings of others are readable too), `private_application_inbox`, open `maintenance_tickets` of own listings | none |
| `/owner/applications` | owner | `private_application_inbox` (drafts left out). The view says "Applicant" when the student turned owner visibility off | none |
| `/owner/applications/[reference]` | owner | the inbox row, the listing name and rent unit, free beds of that listing (requested room type first) | `decide_private_application`, only while `submitted` or `under_review` |
| `/technician` | technician | own `maintenance_tickets` (`assigned_to` = the technician) | none |
| `/technician/tickets/[reference]` | technician | the ticket, `ticket_events` (status, note and time only), `state_transitions` for `ticket` | `set_ticket_status` |
| `/student/repairs` | student | own reserved or occupied `bookings`, their bed, room and listing (published listings only), own `maintenance_tickets`, their `ticket_events`, `state_transitions` for `ticket` | insert into `maintenance_tickets` (listing_id, bed_id, booking_id, reporter_id, location_text, category, title, description, priority; the place comes from the student's own booking, not the form); `set_ticket_status(..., 'reopened')` within 7 days of completion |
| `/owner/listings` | owner | own listings with bed counts (as on `/owner`) | `confirm_listing_availability`, only on the owner's own listing. "Add a property" links to `/owner/listings/new` |
| `/owner/listings/new` | owner (no business: redirect to `/owner/setup`) | the owner's own `partners` | insert into `listings`: partner_id, name, type, area, address, description, house_rules, gender, gender_note, facilities, rent_unit, deposit_note, min_stay_note, lat, lng. Never `moderation` (the row starts as `draft`), `institution_id` (left empty), `verification` |
| `/owner/listings/[id]` | owner (404 for another owner's listing, even a published one) | the listing with its editable columns, its `rooms` and `beds` (named columns), `state_transitions` for `bed` and `listing` | `beds.state` and `beds.state_note`, guarded on the bed's current state; `rooms.price_zmw`; insert into `rooms` (listing_id, room_number, room_type, capacity, floor, wing, gender, price_zmw); update `listings` (name, area, address, description, house_rules, gender, gender_note, facilities, deposit_note, min_stay_note, lat, lng); `submit_listing_for_moderation`. Photos: see the next row |
| `/owner/listings/[id]` (Photos) | owner, drafts included, only after the listing is found to be theirs | `listing_photos` (id, listing_id, storage_path, caption, position, created_at) for that listing | storage upload to `listing-photos/<listing id>/<uuid>.<jpg, png or webp>` (no upsert), then insert into `listing_photos`; update `caption`; update `position` row by row (Move up, Move down, Make cover); delete the row, then storage `remove` |
| `/`, `/listings`, `/compare`, `/student/shortlist` (cards) | anyone; shortlist student | the cards as before, then `listing_photos` for all the card ids in ONE query (`.in('listing_id', ids)`); the lowest position is the cover | none |
| `/listings/[id]` (gallery) | anyone | `listing_photos` for the listing, ordered by position. `listing_cards` stays the published-only gate | none |
| `/owner/bookings` | owner | `bookings` with `payments(purpose, status)` and `beds(rooms(listings(name)))` (named columns, filtered to the owner's listings), `private_application_inbox` (id, reference, applicant_name) for names, `state_transitions` for `bed` | the bed only, through the guarded update (see "Bookings: Check in, Check out, Cancel") |
| `/admin/bookings` | university administrator | the same, plus `profiles(full_name)` and `applications(reference)`, filtered to hostels their institution runs (`listings.institution_id`) | the bed only, as above |
| `/student/applications/[reference]` (booking card) | student | the student's own latest booking for that application (dates, state) | none |
| `/student/documents`, `/student/applications/[reference]` (Documents) | student | own `applications`, own `documents` (named columns, never `auto_*`), `applications(reference)` | storage upload to `documents/<own id>/<uuid>-<safe name>`; insert into `documents`: uploader_id, application_id, kind (`national_id`, `proof_of_enrolment`), storage_path, original_name, mime_type, size_bytes. Only while the application is open |
| `/owner/listings/[id]` (Owner documents) | owner | own `documents` on that listing, after the listing is found to be theirs | the same, with listing_id and kind `national_id` or `ownership_proof` |
| `/admin/documents` | university administrator | `documents` with `uploader:profiles!documents_uploader_id_fkey(full_name)` and `applications!inner(reference, institution_id)` for their institution; with "Property ownership", `ownership_proof` documents on the listings `managedListings` returns (hostels they run and partnered listings) | `documents.review_decision` and `reviewer_note` only, guarded with `.eq('review_decision', <read>)` |
| `/owner/announcements`, `/admin/announcements`, `/system/announcements` | owner; university administrator; system administrator | the person's own `announcements` (id, title, body, audience columns, sent_at, recipient_count, created_at); what they may target: owner, their own listings; administrator, their own `institutions` row and `managedListings`; system administrator, all institutions and listings | insert into `announcements`: author_id (the signed-in person), title, body, audience, audience_institution_id, audience_listing_id, audience_role. Never sent_at or recipient_count. Then `publish_announcement(p_id)` |
| `/owner/notifications`, `/admin/notifications`, `/technician/notifications`, `/system/notifications` (and `/student/notifications`) | every role, own page only | own `notifications` (id, kind, title, body, link, read_at, created_at) | `notifications.read_at` only, own rows only |
| `/owner/reports`, `/owner/reports/export` | owner | see "Reports" below | none |
| `/admin/reports`, `/admin/reports/export` | university administrator | see "Reports" below | none |
| `/admin/rules`, `/admin/rules/new` (`?from=<id>` to copy), `/admin/rules/[id]` | university administrator (their institution) | `allocation_rules` (named columns, `institution_id` = theirs); a head count of `allocation_runs` per rule id | insert into `allocation_rules` (next version, `active` false); update a draft's name, hard_constraints and weights; `activate_allocation_rule` |
| `/owner/tickets`, `/admin/tickets` | owner; university administrator | the listings they look after (owner: own businesses; administrator: `listing_distances.partnered` for their institution plus hostels it runs), every `maintenance_tickets` row on them, `list_technicians()` for names, `state_transitions` for `ticket` | `assign_ticket` (offered only when the table allows a move to `assigned`, technician chosen from `list_technicians()`); `set_ticket_status(..., 'escalated')` with a reason (only when the table allows it) |
| `/system/listings` | system administrator | every listing with `partners(business_name)` and beds by state, `state_transitions` for `listing` | `moderate_listing(..., 'published')` only from `awaiting_moderation`; `moderate_listing(..., 'suspended', note)` with a reason; `submit_listing_for_moderation` ("Return to moderation") for `suspended` or `requires_review`. Also `listing_photos` for every listing in ONE query, for the photo count, a small cover preview and, for published listings, a link to the public page |
| `/system/users` | system administrator | `profiles` (name, role, institution name). Read only; no contact details | none |
| `/student/applications/[reference]` (deposit card) | student | when Accepted or Approved: `deposit_quote`, own `payments` (purpose deposit), and for Approved the booking's `deposit_due_at` | none |
| `/student/pay/[reference]` | student | own application, `deposit_quote`, own deposit `payments`, booking `deposit_due_at` (Approved) | `record_simulated_payment(p_app, 'deposit', <quoted amount>, 'Mobile money (simulated)' or 'Card (simulated)')` |
| `/student/payments` | student | own `payments` (`payer_id` = the student), application references | none |
| `/student/payments/[reference]` | student | one own payment, its booking, bed, room and listing (published listings only), application reference | none |
| `/owner/payments` | owner | the owner's listings (as on `/owner/tickets`), `payments` with `status_reason` (row-level security), their `bookings`, `beds`, `rooms`, `private_application_inbox` for the listing and reference, `state_transitions` for `payment` | `payments.status` and `status_reason` in one update, guarded with `.eq('status', <current>)`; only `successful` or `failed`, only when the table allows it |
| `/admin` (payments card), `/admin/payments` | university administrator | head counts per status on `payments`; the latest 100 `payments` with application references (row-level security: applications of their institution) | none |
| `/system` | system administrator | head counts per state on `profiles`, `listings`, `applications`, `maintenance_tickets`, `beds`; the latest 10 `audit_events` with names | none |

Rules the screens follow:
- Owners cannot read `applications`; they see a private application only through `private_application_inbox`.
- A technician is offered only the moves `state_transitions` allows from the current status, narrowed to `in_progress`, `completed` and `escalated`, and only on a ticket assigned to them (`src/lib/transitions.ts`). Mark completed and Escalate need a note.
- Technicians and owners cannot read other people's profiles, so the technician page says "Reported by a tenant" and the ticket timeline shows no names. A first name would need a database function (TODO in the page).
- Bed changes an owner is offered (agreed for the demo, `src/lib/listings/beds.ts`): available to blocked_for_maintenance, blocked_for_maintenance to available, reserved to occupied, occupied to available, each only when `state_transitions` also allows it. Held and pending approval beds show "Set by an application" and offer nothing. Held, pending approval and reserved are never offered as a new state. The update has `.eq('state', <current>)`, so a bed changed in the meantime is not overwritten (`STATE_CHANGED`).
- Payments (code: `src/lib/payments/`, `src/server/payments.ts`, `src/app/actions/payments.ts`):
  - Every payment screen and receipt shows "Demonstration payment. No real money moves." There are no number fields. The student picks Mobile money or Card; the form sends only the application reference and the method key.
  - The pay action runs in this order: `requireRole('student')`, the form, the student's own application, a fresh `deposit_quote` and the student's earlier deposits, the checks below, then `record_simulated_payment` with the quoted amount. Any amount in the form is ignored.
  - The app checks first: a successful deposit already exists (`ALREADY_PAID`), no quote (`NO_QUOTE`), `hold_expires_at` has passed (`HOLD_EXPIRED`). The database also refuses a second deposit: `record_simulated_payment` raises `ALREADY_PAID`, and the unique index `payments_one_successful_deposit` raises `23505` when two presses race. `src/lib/errors.ts` maps both to `ALREADY_PAID`, so the student sees the same message. The database does not check an expired hold: until `studentstay-expire-holds` has run, only the app's `HOLD_EXPIRED` check stops a late deposit. The 72 hour `deposit_due_at` of an approved booking is shown as "Pay by" but not enforced.
  - Owner moves come from `state_transitions` for `payment`, narrowed to `successful` (Mark received) and `failed` (Mark failed), and only on a payment whose booking or private application is on the owner's own listing. Mark failed needs a reason (at most 500 characters), saved in `payments.status_reason` in the same update as the status. Mark received sets `status_reason` to null. The owner payments page shows the reason under a Failed pill.
- Owner listing page (`/owner/listings/[id]`): after the owner's own listing is found, and only when it is Suspended or Requires review, the page calls `owner_moderation_note` with the owner's own session and shows the note under the moderation pill ("Note from the moderator"). With no note it says "The moderator did not add a note." Another owner's listing is still not found, and its note is never asked for. If the note fails to load, the rest of the page still works.
- Owner properties (code: `src/lib/listings/create.ts`, `src/app/actions/owner-listings.ts`, `src/components/owner/`):
  - Every action runs `requireRole('owner')` first, then reads the owner's own `partners` and checks the listing belongs to one of them (`ownerListingForWrite`) before any write. The owner's own session only.
  - New property: owners are offered Recognised boarding house and Private rental only (University hostel belongs to universities). With one business it is used without asking; with more, the form offers a Business choice and the server checks it is the owner's. The insert has no RETURNING, because the read policy's `can_see_listing` is STABLE and cannot see a row made by the same statement. The app then reads the id of the newest `draft` with that exact name for that business (`order created_at desc, limit 1`) and opens it. If none is found the owner sees `SAVED_NOT_FOUND`.
  - Price unit (`rent_unit`, `month` or `term`): chosen when the property is created. Edit details shows it read-only, because changing it would change how every room price is read. The database would allow the update; the app does not offer it.
  - Rooms: capacity always comes from the room type (single 1, double 2, triple 3, quad 4), never from the form. The database creates the beds (A, B, C, D) from it; the app never inserts beds. A native dialog shows the number of beds before saving. Room type and capacity cannot change later, and there is no delete: an owner who needs another type adds a new room and blocks the old one for maintenance. Price from more than K0 to K100,000.
  - Submit for review: offered only for a `draft` with at least one room, when `state_transitions` allows `draft` to `awaiting_moderation`. The action checks both again, then calls `submit_listing_for_moderation` (which checks only `can_manage_listing`). The system administrator then publishes it from `/system/listings`.
  - Edit details on a published listing: the change is visible to students at once. There is no second review; the system administrator can suspend the listing.
- Bookings: Check in, Check out, Cancel (code: `src/lib/bookings/`, `src/server/bookings.ts`, `src/server/beds.ts`, `src/app/actions/bookings.ts`):
  - The browser never writes `bookings`. Each action changes the bed and `sync_booking_with_bed` follows: Check in is bed `reserved` to `occupied` (booking `occupied`, shown as Checked in); Check out is `occupied` to `available` (booking `released`, shown as Checked out); Cancel is `reserved` to `available` (booking `cancelled`). Reserved to blocked for maintenance leaves the booking reserved, so it is never offered here.
  - Offered only when the booking and its bed are in the matching state and `state_transitions` allows the bed move. Check in is offered at any time; more than 7 days before the start date the dialog shows an early check-in notice. "Check in due" lists reserved bookings starting within 7 days or already started.
  - Each action runs `requireRole(['owner','university_admin'])` first, then re-reads the booking with the person's own session, then checks scope: an owner's own business owns the listing, or the listing's `institution_id` is the administrator's institution. Then the states and `state_transitions`, then (Check in and Cancel) that no other reserved or occupied booking is on the same bed, because the trigger would change that one too. Then `updateBedGuarded` (`.eq('state', <state read>)`, shared with the owner bed board).
  - Scope for administrators: `admin_of_hostel` (the institution runs the hostel) lets them change beds; `admin_of_listing` adds partnered private listings, which they can read but not change. `/admin/bookings` shows hostels only.
  - Cancel needs a reason (at most 500 characters), saved in `beds.state_note`. The dialog warns that the demonstration deposit is not refunded automatically and that the application stays Approved or Accepted.
  - Names: administrators see first name and last initial from `profiles` (their own institution's students). Owners cannot read profiles or applications: private applicants come from `private_application_inbox` ("Applicant" when the student hid their name); any other booking shows "University allocation". Never an email or phone number.
- Documents (code: `src/lib/documents/`, `src/server/documents.ts`, `src/app/actions/documents.ts`, `src/components/documents/`; storage access from `20261202010000_documents_storage.sql`):
  - Files are private. The app never makes a public URL. View makes a 60-second signed link with the person's own session, only after the `documents` row was read with that same session. Students and owners view their own uploads only (`uploader_id` = them); administrators view what `doc_read` allows.
  - Uploads go through a server action; the browser never writes to storage. Order: `requireRole(['student','owner'])`, the kind (students: `national_id`, `proof_of_enrolment`; owners: `national_id`, `ownership_proof`), the file (PDF, JPEG or PNG by extension, MIME type and first bytes; at most 4 MB), the student's own open application or the owner's own listing, then storage `upload` (no upsert) under `<user id>/<uuid>-<safe name>`, then the row insert. Review columns keep their defaults (`pending`, `retain_until` = today + 90 days).
  - Limits: the bucket allows 5 MB. The app allows 4 MB, because Vercel accepts about 4.5 MB per request to a function. `next.config.ts` sets `experimental.serverActions.bodySizeLimit` to 5 MB (the default is 1 MB).
  - Nobody can delete or replace a file. If the row insert fails after the upload, the file stays in storage, private and unused, and the message says so. Replacing means uploading again: the newest document of each kind is shown as current, older ones under "Earlier uploads".
  - Review: `reviewDocumentAction` (university administrators) re-reads the document with their session, checks it is on their institution's application or an `ownership_proof` on a listing from `managedListings`, then updates only `review_decision` and `reviewer_note`. The trigger sets `reviewer_id` and `reviewed_at`. A note is required for Resubmission required and Requires review. Verifying an ownership proof also sets `listings.verification` (the public badge) through `sync_listing_verification`, and the dialog says so.
  - The student sees the decision and note on their own documents, and "Upload again" for Resubmission required. The automated check (`auto_result`, `auto_checked_at`) is not built and never shown.
- Property photos (code: `src/lib/photos/`, `src/server/photos.ts`, `src/app/actions/photos.ts`, `src/components/owner/PhotosPanel.tsx`, `src/components/listings/ListingGallery.tsx`; database from `20261202030000_listing_photos.sql`):
  - The bucket is public: a photo's address is `<NEXT_PUBLIC_SUPABASE_URL>/storage/v1/object/public/listing-photos/<path>`, built in `publicPhotoUrl`. Links contain a random id, so a draft's photos are not guessable, but anyone with a link can open one. Owners are told photos are public once the property is published.
  - Storage policies on `storage.objects` for this bucket: insert, select and delete for people who manage the listing named by the first folder. The select rule is what lets `remove()` work. Public links need no rule.
  - Uploads go through a server action; the browser never writes to storage. Order: `requireRole('owner')`, the caption (at most 140 characters), the file (JPEG, PNG or WebP by extension, MIME type and first bytes; WebP is `RIFF` then `WEBP` at byte 8; at most 4 MB), the owner's own listing (`ownerListingForWrite`), fewer than 10 photos, then storage `upload` (no upsert) under `<listing id>/<uuid>.<ext>`, then the row insert with `position` after the last photo and `created_by` = the owner. The insert has no RETURNING (`photo_read` uses `can_see_listing`, which cannot see a row made by the same statement). If the insert fails, the file is removed again.
  - Order: `position` 0 is the cover. Every read sorts by position, then upload time, so a gap or a tie never changes what is shown. Move up, Move down and Make cover work out the new order in `src/lib/photos/photos.ts` and update `position` only on the rows that change, one at a time. Delete removes the row first (the photo leaves the site at once), then the file, then closes the gap so the next photo becomes the cover.
  - `remove()` answers with the files it removed. An error or an empty list means nothing was removed: the owner is told "The photo was removed from the property. Its file will be cleaned up later.", and the path is logged with a reference.
  - Public pages: cards (`/`, `/listings`, `/compare`, `/student/shortlist`) read covers for all cards with one query; a card with no photo keeps the illustration. The property page shows a gallery (cover first, Previous and Next buttons, "Photo 2 of 5" announced, the caption as alt text or "Photo 2 of <name>") in a frame of fixed height; with no photos it keeps the three illustrations. A failed photo read never fails a public page: it logs a reference and shows the illustrations.
  - `next.config.ts` allows `next/image` to load only `https://<project host>/storage/v1/object/public/listing-photos/**`, with no query string, built from `NEXT_PUBLIC_SUPABASE_URL` at build time.
- Announcements (code: `src/lib/announcements/`, `src/server/announcements.ts`, `src/app/actions/announcements.ts`, `src/components/announcements/`):
  - Audiences offered, matching `ann_insert` and `publish_announcement`:
    - System administrator: Everyone on StudentStay (`all`), Everyone at an institution, Everyone with a role (any of the five), Tenants of a property.
    - University administrator: Everyone at their own institution, Students or University administrators of their institution (owners and technicians have no institution, so a role announcement to them would reach nobody), Tenants of a hostel they run or a partnered property (`admin_of_listing`).
    - Owner: Tenants of a property they own only.
    - `users` is never offered: picking individual people is not possible with the read rules.
  - "Everyone at UNZA (students and staff)": the `institution` audience reaches every profile linked to the institution, staff included. For students only, use the role audience.
  - "Tenants of" a property: students with a reserved or occupied booking there when it is sent.
  - The send action runs `requireRole`, checks the form (title 3 to 120 characters, message 10 to 2,000), checks the institution or listing against what the person may target (read with their own session), inserts the row, then calls `publish_announcement`. If the publish fails, the row stays and shows Not sent with a Send button, which calls `publish_announcement` again for the person's own unsent announcement only. `ALREADY_SENT`, `NOT_ALLOWED` and `42501` have friendly messages.
  - The number of people is known only after sending; the confirmation dialog shows the audience in words. Announcements cannot be edited or deleted.
  - Titles and messages are shown as plain text with line breaks kept, never as HTML or links. Announcement notifications show no Open link, whatever the row holds.
- Notifications: one shared page for every role (`src/components/notifications/NotificationsPage.tsx`), All and Unread, Mark as read and Mark all as read. The actions accept every role, update only `read_at` on the person's own rows, and return only to that role's own pages. The navigation shows the unread count next to Notifications for every role.
- Reports (code: `src/server/reports.ts`, `src/lib/reports/`, `src/server/report-csv.ts`): counts and amounts only, never names, emails, phone numbers, student numbers or document details. Periods: Last 30 days, This year so far (from 1 January, Central Africa Time), All time; the period applies to `created_at`. Counts use `head: true`. Sums and the median read only the columns they need and page through every row (1,000 per request); if 100 pages are ever reached, the figure says it is based on the first 100,000 rows.
  - Owner: beds by state per property (always now, from the nested listings read), bookings by state, payments by status with the total received and failed (row-level security limits payments to the owner's private applications and bookings), repair requests by status.
  - University administrator (their institution): applications by status; Allocated (`approved`), Accepted by the owner (`accepted`), Declined, No eligible room; the median hours from `submitted_at` to the first `application_events` change to approved, accepted, declined or no eligible room; documents by review decision; repairs at hostels their institution runs; deposits by status with amounts.
  - CSV: `GET /owner/reports/export` and `GET /admin/reports/export` run `requireRole` first, then the same reads. `text/csv`, `Content-Disposition: attachment; filename="studentstay-<owner|admin>-report-<YYYY-MM-DD>.csv"`, no caching. Every text cell is quoted with quotes doubled; text starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading apostrophe so a spreadsheet does not run it as a formula.
- Allocation rule versions (code: `src/lib/rules/`, `src/server/rules.ts`, `src/app/actions/rules.ts`, `src/components/rules/`; database side from `20261202020000_rule_versions.sql`):
  - States shown: Active; Used (used by N runs): not active, at least one `allocation_runs` row; Draft: not active, never used. Runs are counted with `head: true` per rule id, with the administrator's own session.
  - Only a draft can be edited. Active and used versions show View, "Copy to new version" and (when not active) Activate. The trigger `allocation_rules_freeze` refuses a change to name, hard_constraints or a weight on an active or used rule (`RULE_LOCKED`), so a past recommendation can always be explained by the rule it was made with.
  - New version: filled from the active version (or the version being copied). The action reads the institution's versions and inserts version = highest + 1, `active` false, `created_by` = the administrator, `institution_id` from their profile (never from the form). Two saves at once: the unique (institution_id, version) refuses the second (`VERSION_TAKEN`).
  - Edit: `requireRole`, the form, a re-read of the version in their institution, refused unless it is a draft, then an update of the editable columns only with `.eq('institution_id', <theirs>).eq('active', false)`. No row back counts as `RULE_LOCKED`.
  - Weights: whole numbers 0 to 100, total exactly 100. The form shows "Total: N of 100" with what to add or remove, and Save stays disabled until the total is 100. The server checks again, and so does the database (`23514`).
  - Hard rules: the five switches are always all written. The form explains each one and what turning it off does, and warns that turning one off lets rooms that break it appear in recommendations.
  - Activate: any version that is not active, after a native dialog (it replaces version N for new matching runs; existing recommendations keep their rule; the weights). The action re-reads the version, then calls only `activate_allocation_rule`, never two updates.
- Counts use `count: 'exact', head: true` requests, so the 1,000-row page limit never cuts a total short.

## Error codes
Failures start with a code and a colon, for example `BED_UNAVAILABLE: this bed is no longer free`. Match on the code. Show a friendly message and a reference code, never the raw text.
| Code | Meaning | Suggested message |
|---|---|---|
| `BED_UNAVAILABLE` | Bed taken or an overlapping booking exists | That bed was just taken. Here are other options. |
| `INVALID_TRANSITION` | Status change not allowed | That change is not possible from the current status. |
| `NOT_ALLOWED` or SQLSTATE `42501` | Not permitted | You do not have access to do that. |
| `ALREADY_DECIDED` | Already decided | This has already been decided. |
| `NOTE_REQUIRED` | A reason is needed | Please give a reason. |
| `BED_NOT_ELIGIBLE` | Room is not one of the run's eligible rooms | Choose one of the eligible rooms. |
| `BED_REQUIRED` | Owner accepted without a bed | Choose the bed to hold. |
| `EMAIL_NOT_VERIFIED` | Email not verified | Verify your email before applying. |
| `REOPEN_WINDOW_PASSED` | More than 7 days since completed | This request can no longer be reopened. Please report a new one. |
| `NOT_A_TECHNICIAN` | Chosen person is not a technician | Choose a technician. |
| `ALREADY_SENT` | Announcement already sent | This announcement has already been sent. |
| `BED_NOT_FOUND`, `RUN_NOT_FOUND`, `TICKET_NOT_FOUND`, `BAD_DECISION`, `BAD_STATE` | Bad input | Something went wrong. |
| `AUDIT_IMMUTABLE` | Someone tried to change the audit log | Treat as a bug. |
| SQLSTATE `23505` on `profiles_student_number_uq` | The student number is already used at that institution | This student number cannot be used. Check it, or contact your accommodation office. (Does not confirm that someone else has it.) |
| SQLSTATE `23505` on `applications_one_open_per_listing` | The student already has an open application to that listing | You already have an open application to this place. (Link to it.) |
| `EMAIL_NOT_VERIFIED` from `submit_application` | Raised with SQLSTATE `42501`. Match the code before the colon, not the SQLSTATE | Verify your email before applying. |
| `INVALID_TRANSITION` from `withdraw_application` | The application is already closed | This application can no longer be withdrawn. |

| `RULE_NOT_ACTIVE` | The institution has no active rule, or the rule given is not it | There is no active allocation rule for your institution. |
| `NOT_UNIVERSITY` | Matching a private application | Only university allocation applications can be matched. |
| `APPLICATION_NOT_FOUND` (raised without a detail) | No such application | We could not find that application. |
| `BAD_INPUT` | The candidate list is not a list or too long | Something went wrong. |
| `BED_UNAVAILABLE` from `record_recommendation` | The top bed was taken while matching; nothing was saved | A bed was taken while matching, so nothing was saved. Run matching again. |
| `BED_UNAVAILABLE` from `decide_allocation` | The bed was taken before approval; nothing was saved | That bed was just taken. Nothing was saved. (The screen offers the next eligible rooms and Match again.) |
Codes raised with no detail (for example `NOT_ALLOWED` or `APPLICATION_NOT_FOUND` on their own) are matched too.

App-level checks (not raised by the database, mapped in `src/lib/errors.ts`):
| Code | Meaning | Message |
|---|---|---|
| `UNIVERSITY_APPLICATION_OPEN` | The student already has an open university allocation application | You already have an open university allocation application. (Link to it.) |
| `WITHDRAW_NOT_ALLOWED` | `state_transitions` has no move from this status to `withdrawn` | This application can no longer be withdrawn. |
| `NOT_SUBMITTED` | Matching an application that is not `submitted` | Only a submitted application can be matched. |
| `APPLICATION_INCOMPLETE` | The application has no room type, budget or who can stay | This application is missing a room type, budget or who can stay. |
| `SERVICE_ROLE_MISSING` | `SUPABASE_SERVICE_ROLE_KEY` is not set on the server | Matching is not set up on this server. |
| `APPLICATION_NOT_FOUND` (owner) | The application is not in the owner's inbox | We could not find that application. |
| `ALREADY_DECIDED` (owner, checked before the call) | The inbox row is no longer `submitted` or `under_review` | This application has already been decided. Refresh the page to see its status. |
| `INVALID_TRANSITION` (technician, checked before the call) | `state_transitions` has no such move from the current status | That change is not possible from the current status. Refresh the page to see the latest status. |
| `NOT_ALLOWED` (technician, checked before the call) | The ticket is assigned to someone else | You can only update repair requests assigned to you. |
| `NO_LIVE_BOOKING` | The student has no reserved or occupied booking for the chosen place (also SQLSTATE `42501` from `tkt_insert`) | You can report a repair only for a place you have a reserved or occupied booking for. |
| `NOT_ALLOWED` (owner or administrator, checked before the call) | The ticket is not on a property they look after | You can only manage repair requests on properties you look after. |
| `INVALID_TRANSITION` (owner bed change) | Not one of the agreed moves from the bed's current state, or refused by the trigger | That change is not possible from the bed's current state. Refresh the page to see the latest state. |
| `STATE_CHANGED` | The bed's state changed between reading and saving; nothing was updated | This bed changed while you were looking. Refresh the page and try again. |
| `INVALID_TRANSITION` (system listing moderation) | Publish on anything but `awaiting_moderation`, or a move the table does not allow | That change is not possible from the listing's current state. Refresh the page to see the latest state. |
| `NOTE_REQUIRED` (suspend) | Suspend without a reason (checked in the form and by `moderate_listing`) | Give a reason. The owner sees it. |
| `NOT_A_TECHNICIAN` (checked before the call) | The chosen person is not in `list_technicians()` | Choose a technician from the list. |
| `ALREADY_PAID` (student, checked before the call, also raised by `record_simulated_payment`) | A successful deposit already exists for this application | This deposit is already paid. Your receipt is in Payments. |
| SQLSTATE `23505` on `payments_one_successful_deposit` | A second successful deposit for the same application, from two presses at the same moment. Mapped to `ALREADY_PAID` | This deposit is already paid. Your receipt is in Payments. |
| `HOLD_EXPIRED` (student, checked before the call) | The quote's `hold_expires_at` has passed | The time to pay has passed, so the bed is no longer held for you. Nothing was paid. |
| `NO_QUOTE` (student, checked before the call) | `deposit_quote` returns nothing: not Accepted or Approved, or no held or reserved bed | There is no deposit to pay on this application. |
| `NOT_ALLOWED` or `42501` from `record_simulated_payment` | Not the student's own application | You can only pay for your own applications. |
| `BED_UNAVAILABLE` from `record_simulated_payment` | The held bed was taken while paying; nothing was saved | That bed is no longer free. Nothing was paid. |
| `PAYMENT_NOT_FOUND` (owner) | The owner cannot read that payment, or the reference does not match | We could not find that payment. |
| `NOT_ALLOWED` (owner payment, checked before the call) | The payment is not on one of the owner's listings | You can only update payments on your own properties. |
| `INVALID_TRANSITION` (owner payment, checked before the call) | `state_transitions` has no such move from the payment's status, or the trigger refused it | That change is not possible from the payment's current status. Refresh the page to see the latest status. |
| `STATE_CHANGED` (owner payment) | The payment's status changed between reading and saving; nothing was updated | This payment changed while you were looking. Refresh the page and try again. |
| `NOT_ALLOWED` or `42501` (owner property) | The listing or business is not the owner's, or the database refused the insert or update | You can only change your own properties. |
| `ROOM_NUMBER_TAKEN` (SQLSTATE `23505` on `rooms_listing_id_room_number_key`) | The property already has a room with that number. Shown on the room number field | This property already has a room with that number. Use another number. |
| `NO_ROOMS` (owner, checked before the call) | Submit for review on a draft with no rooms | Add at least one room before you submit the property for review. |
| `INVALID_TRANSITION` (owner submit, checked before the call) | Not a `draft`, or `state_transitions` has no `draft` to `awaiting_moderation` | This property cannot be submitted for review from its current state. Refresh the page to see the latest state. |
| `SAVED_NOT_FOUND` (owner) | The insert succeeded but the newest draft with that name could not be read back | Your property may have been saved, but we could not open it. Check My properties before you try again. |
| `NO_BUSINESS` (owner) | The owner has no business yet (the page redirects to `/owner/setup`) | Set up your business first. Then you can add a property. |
| `BOOKING_NOT_FOUND` (owner or administrator) | The booking cannot be read with the person's session | We could not find that booking. |
| `NOT_ALLOWED` (booking, checked before the call) | Not the owner's property, or not a hostel the administrator's institution runs | You can only manage bookings at properties you look after. |
| `INVALID_TRANSITION` (booking, checked before the call) | The booking and bed are not in the matching state, or `state_transitions` has no such bed move | That change is not possible from the booking's current state. Refresh the page to see the latest state. |
| `BED_HAS_OTHER_BOOKING` (Check in or Cancel, checked before the call) | Another reserved or occupied booking is on the same bed | This bed has another live booking (<its dates>). Changing the bed would change that booking too, so nothing was saved. (Never names the other student.) |
| `STATE_CHANGED` (booking) | The bed's state changed between reading and saving; nothing was updated | This bed changed while you were looking. Refresh the page and try again. |
| `NOTE_REQUIRED` (Cancel, checked in the form) | No reason given | Give a reason for cancelling. |
| `FILE_MISSING`, `FILE_EMPTY`, `FILE_TOO_LARGE`, `FILE_TYPE`, `FILE_NAME_TOO_LONG` (checked before upload, in the browser and again on the server) | No file, an empty file, more than 4 MB, not a PDF, JPEG or PNG by extension, MIME and first bytes, or a name over 200 characters | Use a PDF, JPEG or PNG, up to 4 MB. (Or the matching plain message.) |
| `KIND_NOT_ALLOWED` | A kind the role may not upload | You cannot upload that kind of document here. |
| `NOT_ALLOWED` or `42501` (document upload) | Not the student's own application or the owner's own listing, or storage refused the folder | You can only upload documents for your own applications or properties. |
| `APPLICATION_CLOSED` | The application is withdrawn, declined, expired or has no eligible room | This application is closed, so no more documents can be added. |
| `UPLOAD_FAILED` | Storage refused the file for another reason; nothing was saved | The file could not be uploaded. Nothing was saved. Please try again. |
| `SAVED_FILE_UNUSED` | The file was uploaded but the row insert failed | The file was uploaded but could not be recorded. It stays private and is not used. Please try again. |
| `DOCUMENT_NOT_FOUND`, `VIEW_FAILED` | The row cannot be read with the person's session, or the signed link failed | We could not find that document. / We could not open the file just now. |
| `REVIEW_NOT_ALLOWED` | Not the administrator's institution's application or one of their listings, or no institution | You can only review documents of your own institution's applications and properties. |
| `NOTE_REQUIRED` (review) | Resubmission required or Requires review without a note | Give a note. The uploader sees it. |
| `STATE_CHANGED` (review) | The decision changed between reading and saving | Someone else reviewed this document while you were looking. Refresh the page to see the latest decision. |
| `PHOTO_LIMIT` (from the `listing_photos_limit` trigger, also checked before upload) | The property already has 10 photos | This property already has 10 photos. Delete one before adding another. |
| `FILE_TOO_LARGE` or storage `413` (photo) | More than 4 MB | That photo is too large. Use a JPEG, PNG or WebP, up to 4 MB. |
| `FILE_TYPE` or storage `415` (photo) | Not a JPEG, PNG or WebP by extension, MIME type and first bytes | That file is not a photo we can use. Use a JPEG, PNG or WebP, up to 4 MB. |
| `NOT_ALLOWED`, storage `403` or `42501` (photo) | Not the owner's own property, or storage refused the folder | You can only change photos of your own properties. |
| `CAPTION_TOO_LONG` (photo) | A caption over 140 characters | Use a caption of 140 characters or fewer. |
| `PHOTO_NOT_SAVED` (photo) | The file was uploaded but the row insert failed; the file is then removed | The photo could not be saved. Nothing was added to the property. Please try again. |
| `PHOTO_NOT_FOUND` (photo) | The photo is not on that listing, or was deleted in the meantime | We could not find that photo. Refresh the page to see the latest photos. |
| `FILE_LEFT` (photo delete, shown as information) | The row was deleted but storage removed nothing | The photo was removed from the property. Its file will be cleaned up later. |
| `ALREADY_SENT` (announcement) | `publish_announcement` on a sent announcement, or Send again on one already sent | This announcement has already been sent. |
| `NOT_ALLOWED` or `42501` (announcement) | Not the author, or an audience the person may not target (checked before the insert, and by `ann_insert`) | You cannot send an announcement to that audience. |
| `SEND_FAILED` (announcement) | The row was saved but `publish_announcement` failed for another reason | The announcement was saved but not sent. Press Send to try again. |
| `ANNOUNCEMENT_NOT_FOUND` | Send again on an announcement that is not the person's own | We could not find that announcement. |
| `RULE_LOCKED` (from `allocation_rules_freeze`, also checked before the call) | Editing a version that is active or used by a run, or a draft that became active in the meantime | This version is active or has been used for matching, so it cannot be changed. Copy it to a new version instead. |
| `RULE_NOT_FOUND` (from `activate_allocation_rule`, also checked before the call) | No such version in the administrator's institution | We could not find that rule version. |
| `NOT_ALLOWED` or `42501` (rules) | Not the administrator's institution | You can only change your own institution's allocation rules. |
| `VERSION_TAKEN` (SQLSTATE `23505` on `allocation_rules_institution_id_version_key`) | Two new versions saved at the same moment | Someone saved a new version at the same moment. Nothing was saved. Please try again. |
| `ALREADY_ACTIVE` (checked before the call) | Activate on the active version | This version is already active. |
| `REOPEN_WINDOW_PASSED` (student, checked before the call) | More than 7 days since completion, or `state_transitions` has no `completed` to `reopened` | This request can no longer be reopened. Please report a new one. |

Owner decision messages (`src/lib/owner/messages.ts`): `BED_UNAVAILABLE` "That bed is no longer free. Nothing was saved. Choose another bed.", `BED_REQUIRED` "Choose the bed to hold.", `NOTE_REQUIRED` "Give a reason. The student sees it.", `NOT_ALLOWED` "You can only decide applications sent to your own properties." On success: "A bed is held for 48 hours. The student must now pay the demonstration deposit to confirm it."

Also expect `23514` (a check failed) and `23P01` (an overlap).

## Defaults the database already applies
Hold 48 hours for an accepted private application. Listing is stale after 30 days. Ticket target time: high 24 hours, medium 3 days, low 7 days. Reopen within 7 days. Documents keep a retention date 90 days out. A booking made without dates is 180 days from today. Holds expire and overdue repairs escalate through the scheduled jobs (see "Scheduled jobs (pg_cron)"). Not enforced yet: the 72 hour deposit deadline (`bookings.deposit_due_at` is stored only), the retention deletion job.

## Sessions
OD-04 is decided: for every role, a person is signed out after **30 minutes without a page request or server action**, and **12 hours after signing in**, whatever the activity. The app enforces this itself (no Supabase Pro setting, no database call). Code: `src/lib/session/`, `src/server/session-config.ts`, `src/server/activity-cookie.ts`, `src/proxy.ts`, `src/app/session/activity/route.ts`, `src/components/session/SessionWarning.tsx`.

Environment variables (server only, never `NEXT_PUBLIC_`):

| Variable | Default | Meaning |
|---|---|---|
| `SESSION_IDLE_MINUTES` | 30 | Whole minutes, 5 to 240, and shorter than the maximum. |
| `SESSION_MAX_HOURS` | 12 | Whole hours, 1 to 24. |
| `SESSION_SECRET` | none | Signs the activity cookie. At least 32 random characters. Different for Production and Preview. Never commit it or print it. |

A limit that is not a whole number in its range falls back to its default, and the server logs one warning naming the variable (never the value). `SESSION_SECRET` missing or shorter than 32 characters: in production (`NODE_ENV=production`, which includes a local `npm run build && npm run start`) every signed-in session is rejected and the server logs "A signed-in session was rejected because SESSION_SECRET is missing..." each time, so the check is never skipped. The person lands on `/sign-in?reason=invalid` ("Please sign in again."), which is reachable with no loop because they are now signed out. In development a missing secret logs one warning and a fixed development value is used.

How it works:
- The activity cookie `ss_activity` holds the sign-in time and the last activity time, signed with HMAC-SHA256 (Web Crypto) over both times and the Supabase `session_id`. HTTP-only, SameSite=Lax, Secure on https and in production builds, `Path=/`. It is not a browser-session cookie: `Max-Age` is the maximum session length (12 hours), set again on every rewrite, so closing the browser does not delete it and reset the idle clock.
- `src/proxy.ts`, on every request from a signed-in person (public pages included), after the Supabase session refresh: no cookie, or one from another session, means a fresh cookie; a cookie less than a minute old is left alone; an older one is rewritten with the time now. Past a limit, the proxy signs the session out at Supabase (scope `local`, this browser only), clears the auth cookies and `ss_activity`, and redirects to `/sign-in?reason=idle` or `reason=max` with `next=<the page>` (307, or 303 for a POST). A tampered cookie, or a time more than a minute in the future, gives `reason=invalid`. Up to a minute of clock difference is allowed. Signed-out visitors are not checked and get no cookie.
- The 12 hours count from the earliest `amr` timestamp in the Supabase access token (the time of the password sign-in, signed by Supabase). Only when the token has no `amr` timestamp does the cookie's sign-in time count.
- `POST /session/activity` (no GET): the warning's "Stay signed in" and the activity ping. The proxy always rewrites the cookie for it, or answers 401 (not a redirect) if the session has ended. The route checks the signed-in token first, refuses another site's `Origin` with 403, and answers 204 with no body.
- `SessionWarning` (in `AppShell`, so on every signed-in role page) opens a native `<dialog>` 2 minutes before the idle limit: "You will be signed out soon", a countdown (visible each second; a live region says the time left in steps of 30 and then 10 seconds), "Stay signed in" and "Sign out now". Escape does not close it; focus goes back where it was after "Stay signed in". Mouse, key and touch activity pings the server at most once a minute (the server only learns about activity from requests). The browser counts from a minute before the page load, so it never warns later than the server's limit. Tabs share the last activity through `localStorage`. At zero it signs out (scope `local`) and goes to `/sign-in?reason=idle`. A 401 from the ping goes there too.
- Sign-in (`signIn`, and `signUp` when it signs in at once) sets a fresh cookie. Sign out and the idle sign-out delete it.
- `/sign-in` explains `reason=idle` ("You were signed out because you were inactive."), `reason=max` ("Your session ended. Please sign in again.") and `reason=invalid` ("Please sign in again."), and still returns the person to `next`.

When the cookie is deleted (by the person, a cleaner, or a browser profile copied from another): a valid Supabase session gets a fresh cookie on the next request, so the idle clock starts again. The 12 hours do not start again, because they come from the token.

Known limits:
- A copied cookie is only as protected as the cookie. Someone who copies both the Supabase cookies and `ss_activity` from a browser can use the session until a limit passes. Deleting `ss_activity` resets the idle clock (not the 12 hours).
- The Supabase refresh token is separate. Its own lifetime and reuse rules are set in the Supabase dashboard (Authentication, Sessions). The proxy revokes the session at Supabase when it signs someone out; if Supabase cannot be reached at that moment, only this browser's cookies are cleared.
- Next.js hides its prefetch headers from the proxy, so a link prefetch counts as activity. An open tab with nothing happening is not activity.
- The browser counts conservatively: it may warn and sign out up to a minute before the server would.
- "Sign out now" uses the normal sign out, which ends the account's sessions on every device. The automatic sign-outs end this browser's session only.

## Demo accounts (invented, example.com addresses)
`natasha.mwale` (student, UNZA), `rachael.musongo` (owner of Olympia Park and Northmead), `johnson.kawemba` (UNZA administrator), `joseph.sakala` (technician), `platform.admin` (system administrator), all `@example.com`. They have random passwords that nobody knows. Set one by running SQL in the Supabase SQL Editor, as in the design document, section 2.2. Never put a password in a file, a commit or a chat. Eight more demo people (seven students and a second technician) never sign in.

## Changing the database
1. Write a new file in `supabase/migrations/` named `YYYYMMDDHHMMSS_short_name.sql`. Never edit a migration that has been applied.
2. Every new table: enable row-level security, add explicit policies, grant only the columns the browser needs. New tables are not exposed to the API until you grant access.
3. Anything that changes a status goes in a function that checks who is calling. Do not grant update on a status column.
4. Test as each role before merging. Run Supabase's security advisor and explain any new warning.
5. Update this file and `docs/StudentStay_Database_Design_v0.9.docx` in the same pull request.
6. After any change, regenerate the TypeScript types (see CLAUDE.md).
7. The migration history in the Supabase dashboard uses different timestamps from the file names, because migrations were applied through the dashboard and connector. Do not run supabase db push without repairing the history first. Ask before using the Supabase command line.

## Known gaps
- One open university allocation application per student is checked in the app only (`src/lib/applications/rules.ts`). The unique index `applications_one_open_per_listing` does not cover it, because university applications have no `listing_id`. A database rule can come later.
- Notification links written by the database use `/applications/<reference>`. The app redirects them to `/student/applications/<reference>` (only for references like `APP-2026-0412`).
- `submit_application` reads institution and student number from the student's profile, not the application. The apply wizard saves them to the profile first, which resets the profile's confirmation (`student_number_matched`).
- `record_simulated_payment` always writes `successful`, so nothing creates a `pending` payment yet and the owner's Mark received and Mark failed do not appear on demo data. They are built and tested for when pending payments exist.
- A property an owner creates has no `listing_distances` rows. Its cards show no distance, it does not match a search near a campus, and it is not in any university allocation pool (which needs `partnered`). Private applications work once it is published. Distances are added by the platform team for now; the property page says so.
- Document retention: `documents.retain_until` is set (today + 90 days), but nothing deletes the rows or the files after that date. A deletion job is not built, and nobody can delete a file from the app.
- Photo files left behind: when storage removes nothing after a delete, or after a failed insert, the file stays in the public bucket under a random id and no row points to it. Nothing cleans these up yet; the path is in the server log with a reference.
- Photo order is written row by row, not in one step. If a move stops half way, the photos may show in a slightly different order or with a gap in `position`; every read sorts by position, so there is still one cover. Moving again fixes it.
- Photos are not moderated before they appear: a published listing shows a new photo at once. The system administrator sees the count and the cover on `/system/listings`.
- Ownership proofs on a private listing that no institution is partnered with cannot be reviewed by anyone: `doc_review` allows university administrators only, through `admin_of_listing`.
- A hold expiring does not by itself stop the deposit being paid after `hold_expires_at`. The database changes nothing at that moment: the bed stays held and the application stays `accepted` or `approved` until `studentstay-expire-holds` next runs, up to 15 minutes later. In that window the app-level check covers it: the pay action refuses with `HOLD_EXPIRED` before it calls the database.

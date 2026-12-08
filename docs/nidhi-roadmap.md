# Nidhi (নিধি): implementation status

Source spec: `Project Nidhi (নিধি).md`. Decisions made with the treasurer on 2026-12-02:

| Decision | Choice |
|---|---|
| Frontend | Rebuild in Next.js + TypeScript (new app; the vanilla PWA stays until it is replaced) |
| Tenancy | Retrofit the existing database in place; existing rows belong to a default organisation |

## How tenancy works (migrations 020, 021)
- `organisations` -> `organisation_memberships` -> org-scoped `roles` -> `permissions`.
- The client sends `x-organisation-id`. `app.active_org()` honours it only for an **active member**; one membership means no header is needed; anything ambiguous or invalid resolves to NULL, which matches no rows.
- Every tenant table has `organisation_id`. A **restrictive RLS policy** (`tenant_isolation`) is ANDed with the existing permission policies. `app.enforce_tenant()` blocks inserts and updates in another organisation, which covers the SECURITY DEFINER functions that bypass RLS. `app.check_same_org()` stops a row pointing at another organisation's row.
- Document numbers, settings, lookups, uniqueness and the "last admin" rule are all per organisation.
- Tooling (psql, imports) pins an organisation with `set app.org_id`; API clients cannot.

## Status by release (honest)

Legend: **DB** = schema, rules and functions, tested on a scratch Postgres (`npm run test:db`, 457 assertions).
No release has any UI in the new stack yet. Migrations 022-027 are **applied to the dev project** (books reconcile: 340 cash-book entries, 340 balanced journals, 0 failing checks); 031-034 too; 028-034 are applied.

| Release | Item | State |
|---|---|---|
| 1 | Tenancy, memberships, org-scoped roles, RLS, guards (020-021) | DB done and **applied to dev** |
| 1 | `create_organisation` (clones roles, settings, lookups; invites first admin), platform admins (022) | DB done |
| 1 | Event types, events, event members (022) | DB done |
| 1 | Financial years | Exist as `puja_years`; no rename |
| 1 | Next.js app: sign-in, org and year switcher, rail + bottom bar, PWA (install, update flow), phone biometric lock, push registration, notifications bell | **UI built** on `v2/nidhi-app`. Browser tests use a mocked Supabase; not yet run against real dev data or on a phone |
| 2-3 | Screens: Home dashboard with charts; Receipts (donations, donor promises, sponsorships, proof upload, void); Expenses (list, new with duplicate check, detail, approve/reject, pay incl. donor/sponsor-paid, void, bills); Approvals queue; Money (accounts and transfers, advances, bank reconciliation with CSV import and mapping, journal and reversals); Plan (budget with approval, events, funds and allocations, years and carry-forward); Reports (cash flow, income and expenditure, balance sheet, by event, payables, restricted funds, year on year, trial balance, books check; CSV and print); Admin (people and invites, roles and permissions, lists, settings, approval rules, organisation, audit log, create organisation) | **UI built.** Database calls checked column-by-column against dev; 60 browser tests (mocked), 108 static, 7 unit. Not exercised with a real signed-in user |
| 2 | Donations and sponsorship payments post to the cash book the moment they are recorded (no pending, no verifier); proof must come with them; part payments; a donor paying a vendor directly reduces their promise (031) | DB done, applied to dev. Old app updated (proof fields on donation forms); not tested in a browser |
| 2 | A sponsor paying a vendor directly reduces their commitment, like a donor (032) | DB done, applied to dev. No screen in the old app (it has no sponsorship screens) |
| 2 | Pledges, expenses, maker-checker on expenses, budgets | DB done (pre-Nidhi) |
| 2 | Funds (restricted/unrestricted/contingency), event allocations with history, fund designation (023) | DB done |
| 2 | Planned/unplanned/emergency classification; restricted money blocked for unrelated purposes (023) | DB done |
| 2 | Sponsors, packages, commitments, partial payments, verify/reject/void, outstanding (023) | DB done. Proof upload for sponsorship payments is not wired (attachments table has no sponsorship link yet) |
| 2 | Configurable approval rules: amount, category, planned, emergency, over-budget; sequential steps; plan snapshots; stricter approval when reclassified (026) | DB done |
| 2 | Budget available = approved - actual - committed (026) | DB done |
| 2 | Duplicate-expense and missing-receipt flags (027) | DB done (flags only) |
| 2 | Approver reminders: everyone with an expense to approve or a donation/sponsorship payment to verify is notified every 2 hours (interval and on/off are settings) until the queue is empty (029) | DB done. Notifications are rows (`notifications`); showing them in the app and sending email/push is not built. Needs pg_cron to run hourly (scheduled automatically where the extension exists) |
| 2 | Only Treasurer and Admin approve (no delegation); push reminders to phones only: subscriptions, outbox, sender function `supabase/functions/send-push` (033) | DB done and applied. The sender is written but **not deployed or tested on a phone** (needs VAPID keys and a schedule). The app must register the phone |
| 2 | Receipt verify permissions (`donation.verify`, `sponsorship.verify`) removed (035; the verify/reject functions went in 031) | Done, applied to dev |
| 2 | Request-more-information | Not built (a possible later addition) |
| 2 | Proof mandatory for donations, sponsorship payments and expenses, enforced on verify/approve/pay; per-kind switch in settings; sponsorship payments can now carry proof (028) | DB done. The legacy PWA has no upload step for sponsorship payments (it has none for sponsorships at all) |
| 3 | Year carry-forward: a new year opens with the previous closing balance of every account; gap view and sync if the previous year changes; fund opening/closing by year (030) | DB done |
| 2 | Documents: library of every bill and proof with its record, filter and search; proofs open through short-lived signed links from the library, expense detail and the receipts lists | **UI built** (mocked tests) |
| 2 | Donor directory (search, edit, hide, giving history across years); vendor and sponsor managers | **UI built** (mocked tests) |
| 3 | Chart of accounts, balanced append-only journals, auto-journal of every cash-book entry, idempotent posting, reversals, manual journals (024) | DB done |
| 3 | Transfers (not income/expense), volunteer advances and settlements (025) | DB done |
| 3 | Bank statement import (rows), auto/manual matching with history, duplicate lines, close only when it adds up (025) | DB done. CSV parsing/column mapping is a client job and is not built |
| 3 | Income & expenditure, balance sheet, trial balance, books-integrity view (024) | DB done. Cash-flow, event-wise, payables, restricted-fund and year-on-year reports: DB done (034); no screens yet |
| 3 | Period locking | Uses the existing closed-year lock; no finer periods |
| 3 | Bank-charge/interest reconciliation adjustments | **Not built** |

Spec test scenarios covered at the database level: 1 (existing), 3, 4, 5, 6 (existing), 7, 8, 9, 11, 13, 14.
Not covered (later releases): 2 online donation, 10 published-report correction, 12 offline sync, 15 webhook idempotency.

## Known gaps in the app
- Not run against dev with a real login, and nothing tested on a real phone (biometric, install, push).
- Request-more-information, delegation (decided: none), bank-charge adjustments, finer period locks, public portal and online payments (Release 4) are not built.
- Names of other people show only to roles that can read profiles (`users.manage`, `money.read_all`).
- Offline drafts (Release 5) are not built; the app shell works offline, data does not.

## Known gaps in what is built
- `set_user_status` still disables a profile globally; with several organisations it should end only the membership.
- `verify_audit_chain()` walks the single global chain (returns counts only). Per-organisation chains are a later option.
- `organisation_id` on `audit_log` is not part of the row hash.
- The legacy vanilla PWA does not send `x-organisation-id`; it keeps working only while the user belongs to one organisation.

## Next steps, in order
1. Build the screens for Releases 1-3 on the scaffold, one area at a time (receipts and expenses first).
3. Release 4 (payments, webhooks, public snapshots).

## v2.0 UI status (branch `v2/nidhi-2.0`, 2026-12-08)
All screens call `src/lib/data` only; wording is in `src/lib/i18n.ts`. Browser tests use a mocked Supabase; nothing has run against dev data or on a phone.

| Area | Screen | State |
|---|---|---|
| Action Centre | `/actions/` (`my_action_items`) | Built |
| Search | `/search/` (`global_search`) | Built |
| My Activity | `/activity/` (`volunteer_activity`) | Built |
| Validation | `/validation/`: validate, bulk validate, reject; cash handover submit and reconcile | Built |
| Claims | `/claims/`: reimbursements (submit, approve, return, reject, mark paid), direct-to-vendor (record, verify, return) | Built. Returned items can be corrected and resubmitted by their owner (amount and description only; proof is not re-attached) |
| Direct vendor sponsorship | `/receipts/vendor-sponsorship/` | Built. Linking to an expense (Treasurer) and voiding are not in the UI |
| People and committee | `/people/`: members, persona change, activate/deactivate, Primary Treasurer transfer, committee history, access requests | Built |
| Access request | Shown to a signed-in person with no organisation | Built |
| Event lifecycle | Activate and Close event (with closing summary) in Plan > Events | Built. Event creation still uses the earlier dialog, not `save_event_v2` |
| Notifications | Preferences card on Account (required types locked) | Built. Bell list unchanged |
| Reports | Ten: cash flow, income and expenditure, by event, payables, restricted funds, year on year, reimbursements owed, exceptions, volunteer activity, books check. CSV and print | Built. Reimbursements owed and Exceptions render the view's columns generically |
| Hidden by decision | Journals, trial balance, balance sheet, advances, bank matching, Reopen year | Hidden (code kept) |
| Home | Persona band (treasurer, volunteer, read-only) above the existing role-based home | Built. The three personas share one dashboard below the band |

Activity budgets: dialog on each event (volunteers suggest, `budget.manage` publishes with a reason).

Since the first v2.0 pass: new events use `save_event_v2`; expense categories use `save_expense_category`; donor pledges can carry a restricted purpose and a solicitor (`create_commitment`); direct payment amounts can be changed by the verifier (`override_d2v_amount`); paid expenses can be corrected (`correct_expense_post_payment`); Claims is now two tabs of Expenses (bills, reimbursements, direct vendor payments); the year selector shows the current and previous year with the rest behind "Older years"; a volunteer's Home shows their own activity numbers; the database lets only the Treasurer persona record a direct vendor payment (migration 042).

Not built: a dev-data script for personas, Home dashboards that differ more than by band and content, `link vendor sponsorship to an expense`, and a Notifications bell list as a screen of its own. Approvals, Validation and People remain separate menu entries next to the spec 31.6 groups.

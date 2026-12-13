# v2 decisions (Phase 0)

Status: **provisional**. The treasurer said "go ahead, we can modify later", so every
"assumed" line below was a proposed default, not an explicit answer. Change them here
first, then in `app_settings` / lookups (never in code).

## Decided by the treasurer

| # | Decision |
|---|---|
| D1 | **Approvals:** an expense up to the threshold needs no approval. Above it needs **at least one** approver (treasurer/committee, never the submitter, enforced in the database). Threshold = **₹2,000**, approver count = **1**. Both live in settings. The two-approver tier is dropped. |
| D2 | **Cash and online both recorded.** Cash lands in a cash account, UPI / bank transfer / cheque in a bank account. Both donations and expense payments keep their mode. |
| D3 | Everything configurable (years, donor categories, payment modes, accounts, roles, permissions, settings). Values only in seed and test fixtures. |
| D4 | Business rules carried over from the sheet are listed in the brief §7. |

## Assumed (proposed defaults, not yet confirmed)

| # | Assumption | Where it lives |
|---|---|---|
| A1 | Exactly ₹2,000 is **exempt** (approval needed when amount > threshold). | setting |
| A2 | Volunteers see dashboard totals and their own entries only. | role permissions |
| A3 | Proof: UPI / bank / cheque donations need a screenshot before verification. Cash donations optional. Every expense payment needs a bill unless "no bill" + reason (flagged). | payment-mode flags + settings |
| A4 | Donor data: name, block, flat, optional phone/email. No PAN/Aadhaar. | schema |
| A5 | Opening balance carried forward is treated as **bank** until the treasurer says part is cash. | opening ledger entry |
| A6 | Spending past a category's budget is **allowed with a flag**, not blocked (the sheet allowed it). | setting |
| A7 | Duplicate donor rows in one year are **merged into one pledge** (the sheet's merge rule); payments accumulate. | import |
| A8 | Expense rows with no payment mode import with an explicit "unknown" mode and are flagged. | import |
| A9 | Overpayment is allowed and shown as an `overpaid` indicator. | view |
| A10 | The Lokkhi Pujo tab is **out of scope** (stays a spreadsheet). | n/a |

## Answered after Phase 0

- **Repos:** one repo only (this one). The frontend is the Next.js app in `src/` (it replaced the old `web/` page, which stays in git history). There is no separate backend repo. `supabase/` (migrations, seed, tests) lives here. Consequence: the repo is public, so it may hold schema, policies and tests but never secrets, the service-role key, donor data or `docs/private/`. Security rests on RLS, not on the schema being secret.
- **Workbook:** `Durga_Puja_Fund_Tracker_2026.xlsx` (repo copy, identical to the Downloads copy) is the source of truth.
- **Sheets-direct version:** removed. It stays recoverable in git history on branch `pwa-migration`.
- **Database:** one cloud Supabase project (ref `cgcwadfwdlrhzckuxnqc`). Treated as the **dev** project (disposable). A separate prod project comes later. The connection string and password live only in an untracked `.env`, never in git or chat.
- Direct host `db.<ref>.supabase.co:5432` resolves to IPv6 only and this machine has no IPv6, so migrations must use the **Session pooler** string (Dashboard → Connect → Session pooler) or the Supabase CLI.

## Receipts post instantly (2026-12-02, treasurer's decision)

- A donation or sponsorship payment is recorded and posted to the cash book in one step. There is no "pending" and no verifier. This **replaces non-negotiable 3 (maker-checker) for receipts only**; expenses keep approval by someone other than the requester.
- Proof is mandatory and arrives with the receipt (`p_proof`), so a receipt cannot exist without it. A mistake is corrected by voiding (a reversing cash-book entry).
- Promises are separate from payments: donors via `set_pledge`, sponsors via `create_sponsorship`. Part payments are normal. Overpayment is allowed and flagged.
- A donor who pays a vendor directly is counted against their pledge (derived from the posted expense payment, so voiding that payment restores the promise). The same applies to a sponsor paying a vendor directly (migration 032): it reduces what they promised, is booked as sponsorship income, and with several sponsorships in a year it is applied to the oldest first.

## Approvers, push (2026-12-02, treasurer's decisions)

- Only the Treasurer and Admin can approve expenses (`expense.approve`; the senior step `expense.approve_high` is Admin only). Committee no longer approves. There is no delegation; whoever holds the role approves. Never their own.
- Reminders go out as **push notifications to phones only** (Android or iOS installed app). No email. Desktop browsers cannot register.

## Frontend rebuild (2026-12-02, treasurer's decisions)

- **Static Next.js + TypeScript** at the repo root; the database enforces every rule, so no Next server. The old `web/` and `legacy/` were deleted (recoverable from git at `693fc1b`).
- **Sign-in:** email + password. **Phone unlock:** Face ID / fingerprint via WebAuthn as an app lock on the saved sign-in (new; the old app had none). It is a local lock, not a server-verified login.
- Unused receipt verify/reject functions and permissions dropped (031, 035).
- Charts: Recharts, light indigo base with glass and glow accents; every chart is also readable as data.

## Still open

- Real users and their roles (needed for Phase 2).
- Local Docker is not set up; with a cloud dev project, SQL tests run against it (use a scratch schema, never real data).

## Verified against current Supabase docs (Phase 0)

- **Passkeys:** Supabase Auth passkeys are in **beta** (announced 28 May 2026), configured under Authentication → Passkeys with relying-party ID, display name and allowed origins; JS has `registerPasskey()` and `signInWithPasskey()`. Passkeys as an MFA factor are not generally available. Treat as an **optional** second method; keep a local biometric unlock fallback. Origin-bound, so a domain move means re-enrolment.
  <https://supabase.com/docs/guides/auth/passkeys>, <https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta>
- **Local dev:** `supabase start` needs a running Docker-compatible runtime (Docker Desktop, OrbStack, Rancher Desktop, Podman, colima), about 7 GB RAM. An experimental native runtime exists for Apple-silicon Macs and Linux without containers.
  <https://supabase.com/docs/guides/local-development>
- **Free plan:** 500 MB database and 1 GB file storage per project (50 MB max upload), 2 active projects, pause after about a week of low activity (restorable for 90 days), **no automatic backups**.
  <https://supabase.com/pricing>
- Not yet re-verified (needed in Phase 1/4): RLS performance patterns, Storage policy syntax, Realtime filters, Edge Function invite flow.

## Redesign phase 1 (Material Design 3)
- Shell, Home, Money In & Out (`/ledger/`), Events & Funds (`/events/`) and Approvals & People (`/approvals/`) follow the supplied Material 3 design: deep espresso header with the interlocking pill cutout, oatmeal hero balance, 80 px bottom bar with stadium-pill indicators on phones, pill tabs on desktop, Quick Log sheet, inverse snackbar with Undo.
- Everything shown comes from the database. Roles are data, so the Home a person gets depends on permissions: approvers (`expense.approve`), contributors (submit or record), read-only viewers.
- Undo never deletes. It cancels the new expense or voids the new receipt, which the database records as a reversal. Approvals have no Undo.
- "Preview as" (admins) reuses the read-only view-as mode. The desktop-only 390 px frame is a per-browser preview and never affects phones.
- Quick Log amounts (`quicklog.step`, `quicklog.chips`) and the alert threshold are settings. Material Symbols are self-hosted as a subset (`scripts/fetch-icons.mjs`) so the installed app works offline.
- Screens not yet redesigned (receipts, expenses, money, plan, reports, documents, admin, account) stay reachable from the header menu and keep working.

## Redesign phase 1, round 2
- Three roles are live in the dev organisation: Admin / Treasurer (the old admin plus treasurer and committee permissions), Volunteer, Member / Auditor (read only, no approvals). The old treasurer and committee roles are switched off, not deleted. The seed file and the database tests still use the five-role model; moving them is a separate change.
- The role preview and phone-frame controls are a developer tool: they show only when setting `ui.role_preview` is 1 and the signed-in user is the one named in `ui.role_preview_user`. Set `ui.role_preview` to 0 to hide them.
- The 2026 budget (28 category lines, 7,29,850) was already in the database. The event "Durga Puja 2026", a "General fund" and an allocation of the full budget were added so Events & Funds shows it, and the 94 imported 2026 bills were attached to that event.
- Dropdowns are the app's own (`src/components/m3/combo.tsx`), with search when a list has seven or more entries. The organisation logo comes from `org.logo_url`.

## Nidhi v2.0 build (2026-12-08, treasurer's decisions; branch `v2/nidhi-2.0`)
Requirements baseline: "Nidhi - Final Business Requirements and UI UX Specification" (v2.0 + section 31 supersede earlier sections).
- **Validation (replaces "post instantly" for non-Treasurer entries):** a donation is recorded at once but counts in balances, the cash book and the Thank You note only once the Treasurer validates it: one by one, in bulk (`verify_donations`), or by accepting a cash handover. Entries made by an Admin/Treasurer are validated on the spot. A person cannot validate a donation they recorded or were named on. Same principle for expenses: nothing leaves Bank/Cash until approved and paid. Unvalidated money is shown separately and never added to balances.
- Cash proof is optional; Bank/UPI/Cheque need proof (spec 13.4). Proof rules stay per payment mode.
- Menu follows spec 31.6 (Income, Expenses, Budgets, Cash & Bank, Action Centre, Reports & History, Notifications, My Activity, Settings). Old Plan/Money/Approvals content is folded in.
- Double-entry journals, trial balance, balance sheet, advances and bank-statement matching are hidden from the menu (data and code kept). "Reopen year" is not offered (deferred in spec).
- Year selector: current and previous year; older through an Archive link.
- Reports: PDF through the browser's print dialog (no new package). CSV stays.
- Reminders: daily in-app until resolved; phone push stays optional.
- Direct-to-vendor sponsorship: Treasurer chooses to create sponsorship and expense together, or link later (Treasurer only).
- Thank You note: short editable English template (setting); Bengali on request.
- Self-registration screens are built; "allow sign-ups" is switched on in the Supabase dashboard by the treasurer.
- Dev database only; nothing is pushed or applied to production.

## Personas, roles and permissions (final, 2026-12-08)
- **Persona** (three): Treasurer (`admin_treasurer`), Volunteer, Member / Auditor. It sets the overall experience and is stored on the membership, not as a role. Member / Auditor can only ever use read-only permissions.
- **Role** = a bundle of permissions; a person may hold several. Catalogue (12): Administrator, Donation Manager, Sponsorship Manager, Expense Manager, Direct Vendor Payment Submitter, OBO Submitter, Financial Overview Viewer, Transaction Viewer, Donor Information Viewer, Supporting Documents Viewer, Volunteer Activity Viewer, Reader (read-only bundle; formerly "Auditor"). No role is named after a persona.
- **Permission** = one action. Migration 041 added `expense.d2v_submit` (record a vendor payment made directly) and `document.read` (view bills, receipts and proofs).
- A viewing role never carries an edit, approval or deletion permission. Approval and verification stay inside Administrator.
- Primary Treasurer is a designation on one Administrator, not a role (max 3 active administrators, exactly 1 primary, transferable by the primary).
- Dev data moved on 2026-12-08: "Admin / Treasurer" renamed Administrator in place (its three holders keep it); "Volunteer" and "Member / Auditor" roles switched off (not deleted) and their holders given the catalogue roles. Direct Vendor Payment Submitter is not granted by default; add it to people who record vendor payments.
- The older lowercase test roles in `seed.sql` (volunteer, committee, treasurer, admin) exist only for the database tests.

## Fund totals and direct vendor payments are role driven (v2.0 UI)
- `totals.read` is held only by Financial Overview Viewer, Reader and Administrator. The entry roles (Donation Manager, Sponsorship Manager, Expense Manager, Direct Vendor Payment Submitter) no longer carry it, so a volunteer sees their own entries and no fund balance. Existing databases: run `supabase/dev/role-catalogue.sql` again.
- A direct vendor payment is recorded by anyone with `expense.d2v_submit` (Home tile "Vendor paid", or Claims > Paid to vendor directly), verified by `expense.verify_d2v` / `expense.approve` (never the submitter), who may also change the amount with a reason. The Administrator role already holds every permission, so it sees this without any change.
- "View as" previews by persona (Treasurer, Volunteer, Member / Auditor), not by role.

## Expense entry: who is paid depends on the persona (v2.0 UI)
- The floating Quick Log button is removed; the Home tiles (Receive, Expense, Pledge) open the same entry sheet.
- A Volunteer's expense always names the vendor. The Treasurer's expense defaults to "Reimburse to" a volunteer (a reimbursement created for that person); the switch "Paid directly to the vendor" swaps it for a vendor and records a direct vendor payment, which another person then verifies.
- There is no separate "Record a direct payment" button or Home tile. Claims keeps the verification list.
- Direct vendor payment is open to both the Treasurer and Volunteer personas (anyone holding `expense.d2v_submit`). Volunteer-to-volunteer payment is closed in the database (migration 043): a volunteer cannot create a reimbursement or direct payment for another volunteer. Migration 042 (Treasurer-only) is superseded by 043.
- Pledge, like every entry type, is shown by permission (`donor.write` or `sponsorship.record`), not by persona.
- The Search entry lives in the header only; More sits at the bottom bar on phones.

## Report-card alignment, Phase 1 (2026-12-08, migration 044; supersedes earlier lines where they differ)
- **Cash is collected at once.** A donation recorded in a Cash mode posts to the cash book immediately and gets its Thank You note, whoever records it. The collecting volunteer stays identifiable (`collector_id`) and hands the cash over donor by donor; reconciling the handover marks its status and changes no donation. Bank, UPI and cheque stay pending until the Treasurer validates them against proof. This replaces "cash is validated by handover" in the v2.0 build section.
- **One active event.** `activate_event` refuses while another event is active (and a unique index backs it). A new event can be created and stays planned.
- **Closing cancels uncollected commitments.** After the pending-items check passes, `finalise_event` cancels the event's commitments that were not fully collected; what was received stays. Cancelled commitments leave the fund summary.
- **Cash cannot be overdrawn.** `transfer_funds` refuses to take more out of a Cash account than it holds. The UI offers "Transfer Cash to Bank" (amount, date, note, confirm) to people with `account.transfer`.
- **Fund summary includes sponsorship.** `v_fund_summary.collected` and `closing` now add verified sponsorship receipts (direct-to-vendor contributions were already counted through the expense payment). Net surplus on Home follows.
- **Summary for everyone.** `dashboard_totals` returns the fund summary and account balances to every active person; category, budget and per-year account detail still need `totals.read`.
- **Role names.** The read-only bundle is called Auditor (not Reader). OBO Submitter is switched off for the MVP (`supabase/dev/role-catalogue.sql`); the Treasurer still reimburses a volunteer through the Administrator role.
- **Parent expense and instalments** were already built (`expense_reimbursements` linked to a parent expense; the approval threshold is tested on the parent bill). No change.
- **Carry-forward does not double the balance (migration 045).** Opening a new year posts the previous closing as `opening` entries in the new year. The all-time account balance counts them only for the first year. Found on 2026-12-08 when opening 2027 showed Bank and Cash at twice their real values; no ledger data was wrong.
- **Deferred features hidden in the app:** expense cancel and payment void buttons, and CSV export (PDF through print stays). The database functions remain; the Quick Log Undo still reverses the entry it just made.

## Report-card alignment, Phase 2 (2026-12-09, migration 046)
- **Threshold stays as it is** (treasurer, 2026-12-09): an expense of exactly ₹2,000 needs no approval; above it needs one approver.
- **Closing report.** `event_closing_report(event)` gives opening Bank and Cash (the day before the event starts), the previous carry-forward received, donations, sponsorship, money paid straight to vendors by sponsors or donors, gross fund position, expenditure, unpaid bills and reimbursements owed, closing Bank and Cash, unutilised funds, the restricted part, the amount eligible to carry forward, and each activity's budget, actual and unused. Closing the event saves it unchanged in `event_closing_summaries` (never edited or deleted).
- **Restricted money.** The restricted part is the larger of donations given under a restricted commitment for this event and the unspent balance of restricted funds for it, never more than the unutilised funds. Only the rest is eligible to carry forward as general funds.
- **Carry-forward.** Bank and Cash are shared by all events, so nothing moves; the eligible amount is earmarked. Activating the next event stamps the summary with that event, and the next event's report shows it as opening general funds. Activity budgets are never copied: each event starts fresh.
- **Ten reports** are served by `report_data(code, year)`: income and expenditure statement (existing), donation collection, sponsorships, expenses, activity budget vs actual, Bank and Cash, donor-wise, volunteer activity (existing), outstanding commitments, reimbursements and payments due. Donation and donor reports also need `donor.read`; volunteer report needs `volunteer.activity_read`. "Save as PDF" shows only with `report.download`. The older reports stay under More.
- **One Bank and one Cash.** A unique index allows one active Bank and one active Cash account per organisation. The accounts list has no Add button.
- **Roles are predefined.** The Roles screen no longer creates roles or changes permissions; people are given several predefined roles from People. The database functions still exist.

- One way to enter an expense (provisional). The Home Expense/Log bill tile, the Expenses "New expense" button and the Reimbursements "Claim a reimbursement" button all open the same Quick Log sheet. `/expenses/new/` only redirects to Expenses and opens that sheet. The separate full form and the reimbursement modal were removed. What the sheet does depends on the person's permissions (bill for approval, reimbursement, direct vendor payment), not on which button they pressed. The sheet gained a bill date and the duplicate warning from the old full form; the old form's Fund, Emergency and Notes fields are not in the sheet yet.

- Home shows figures once (provisional). The balance is in the header only; Home keeps Income, Spent, Event budget left, what is still to collect and still to pay, and recent activity. The two warning panels (Needs your attention, Alerts) are gone; the one "Needs attention (n)" link goes to the Action Centre. The "to reconcile" and "advances not settled" warnings pointed at Money tabs that do not exist and were removed.

- One way to receive money and to record a promise (provisional). The Receive and Pledge parts of the Quick Log sheet are the only forms. Receipts' Donation, Sponsor payment, New promise and New sponsorship buttons and the "Record a payment" link open that sheet; `/receipts/new/` and `/receipts/sponsor-payment/` only redirect. Receive has a Donor / Sponsor choice, a date and a donor category.
- A promise is always against an event (migration 047: `create_sponsorship` and `create_commitment` refuse a missing event). With one open event it is chosen for you. A donor promise adds a commitment for that event; it no longer replaces a yearly total. The donation form no longer sets a promised total.
- Receiving from a sponsor (`receive_from_sponsor`, one database call): the sponsor is picked from the sponsors in the database, or a typed name is added as a new sponsor first. If that sponsor has an open promise for the event, the payment is deducted from it. Otherwise the amount received is recorded as the promise and paid at once, so nothing is outstanding.
- "Change the promised amount" stays as a correction when a donor promise row is tapped. Package and benefits are no longer asked when a sponsorship is created. "Sponsor paid a vendor directly" is a separate job and is unchanged.

- "Record a vendor payment" (a sponsor paying a vendor) is no longer a separate screen (provisional). It is the switch "A sponsor paid the vendor directly" on the expense sheet. **Treasurer's decision: this bill is approved at once, with no second approver** (an exception to maker-checker for this case only; the bill photo is mandatory). One call, `record_sponsor_paid_expense` (migration 048), writes the sponsor's promise for the event (or uses the open one), the bill as an approved and paid expense, and a sponsor-funded payment. As with any sponsor-funded payment (migration 032) the money comes in from the sponsor and goes straight out on the pass-through account: sponsorship income and the spending are both on the books, event spending includes it, and bank and cash do not move. The payment is tied to the promise for the event (`expense_payments.sponsorship_id`), so it is deducted from that promise. A mistake is corrected by voiding the payment. The older separate note table (`sponsor_vendor_payments`) is no longer used by the app. `/receipts/vendor-sponsorship/` redirects to the expense sheet.

- Payment mode on the expense sheet (provisional). The sheet now asks for the payment mode on an ordinary bill or reimbursement (optional; saved in `expenses.d2v_payment_mode_id` through `set_expense_payment_mode`) and on a direct vendor payment (required). It is not shown when a sponsor paid the vendor: that payment is stored with a system payment mode "N/A" (`payment_modes.is_not_applicable`, created on first use, inactive so it is never offered in a list).

## Collections screen (Receipts renamed)
- The screen is called **Collections** (the Business wording; Spending follows for expenses). It answers "What came in, and what are we still expecting?". Route `/receipts/` is unchanged.
- Two tabs: **Donations** and **Sponsorships**. Donor promises sit inside Donations as a "promised / received / still to collect" list; the old `?tab=promises` link opens Donations. The full donor list is one small "All donors" button (`?tab=donors` still works).
- Each button sits where it belongs: Donations has Add donation, New promise, All donors; Sponsorships has Sponsor paid us, New sponsorship, Sponsors; each sponsorship has **Sponsor paid us** and **Sponsor paid a vendor** (both open the one shared form, pre-filled with that sponsor and event).
- **Proof on a receipt is required only when the chosen payment mode says so** (`payment_modes.requires_proof`), as the database already enforced. Cash handed to a volunteer can be recorded without a photo.
- Collections has one **New** menu per tab instead of several buttons. Donations: Record donation, Create donor promise. Sponsorships: Record sponsor payment, Create sponsorship, Add sponsor (opens the sponsor list straight to the add form). All donors stays a small button; Sponsor paid us / Sponsor paid a vendor stay on each sponsorship.
- **Donors & Sponsors** (People > Donors & Sponsors, next to Committee history) is the one master list of supporters: a Supporters directory with Donors and Sponsors views and a single Add menu (Add donor, Add sponsor). The donor list left Collections. People opens for anyone who can read donors or record sponsorships, but they see only this tab. Collections keeps Create donor and Add sponsor in its New menu so a donor can be added while recording.

## Spending screen (Expenses renamed)
- The screen is **Spending** ("What did we spend, and what do we still owe?"); route `/expenses/` unchanged. One list of every bill, reimbursement claim and direct vendor payment, with a **+ Record expense** button and four filters: All, **Waiting for review** (submitted, awaiting verification, returned), **Still to pay** (approved with money left), **Paid**. Rows show "paid · left to pay"; the bill page says **Left to pay**.
- The Reimbursements and Paid-to-vendor-directly tabs are gone. Their actions now sit on the bill itself: approve / return / reject / **Record reimbursement paid** / resubmit for each claim, and verify / return / change amount / resubmit for a direct vendor payment. `/claims/` redirects to Waiting for review.
- A bill can have several claims. **Add reimbursement instalment** on the bill adds the next claim (database: `p_parent_expense_id`), capped at what is still unclaimed; each claim is decided separately. A reimbursement is paid through its claim, so the plain **Add payment** button (vendor bills, Treasurer) is hidden on it.
- Open: a volunteer cannot yet start a reimbursement of their own money from the entry sheet (it routes them to a vendor bill); the "What happened?" step is the planned fix.

## Fundamentals: how a volunteer's payment to a vendor is booked (confirmed by the treasurer)
A volunteer logs a payment to a vendor only after it is made, in one of three ways. Migration 049 (unreleased, edited in place) and the entry sheet do exactly this:
1. **Own money.** Automatically a reimbursement request in the volunteer's own name (vendor and bill required). When the Treasurer approves it ("Approve and settle", choosing the payment mode), it is settled in the same step: posted as an expense and taken from the account of that payment mode (`approve_reimbursement_and_pay`). A small claim under the approval limit is approved by the rules and the Treasurer then records it paid.
2. **Committee funds.** A direct vendor payment, posted and deducted at once; no approval for now. Payment mode, vendor and payment proof are required. The setting `d2v.volunteer_needs_verification` (seeded 0) brings the old verify step back later.
3. **A sponsor paid the vendor.** A volunteer's entry goes to an approver (the usual rules and maker-checker). On approval it is booked as income and expense (sponsor-funded payment, N/A payment mode) with the committee fund unchanged, and the sponsor's promise for the event is reduced, or created and paid in full. The Treasurer's own entry is booked at once. This replaces the earlier "auto-approved" decision for volunteers.
- The sheet asks "How was this expense paid?" with three cards (own money, committee funds, paid by sponsor), nothing chosen at first. The Treasurer never pays "with own money": their sheet asks "Who was this paid to?" with **Paid to vendor** (directly from committee funds, posted at once) and **Paid by sponsor** (booked at once, no money moves). There is no "paid to a volunteer" card: a volunteer's own-money expense is already a reimbursement request, so the Treasurer only settles it from Spending. The old slider and the two switches are gone. Reimbursing a volunteer happens only by settling their request in Spending ("Approve and settle"); the Treasurer also adds the next instalment there.
- Any holder of `expense.submit` may pay a vendor directly and log a sponsor-paid bill (no separate permission); they can read and add sponsors.

## Vendor summary on the expense form, and one "Approve and Settle" step
- Once a category is chosen on Record expense, the form shows a card for it: **Total Budget**, **Already Paid**, **Remaining**, a paid/pending bar, and a yellow note for submissions still waiting. Totals only; no names, claims or screenshots (`category_budget_summary`).
- A claim has one decision step, **Approve and Settle**. The dialog shows who is paid, the amount and the bill image; choosing the payment mode only selects it, and the Treasurer's button settles it (posts the expense, deducts the account). The separate "Record reimbursement paid" button is gone; a claim the rules already approved (small amount) is settled through the same dialog. The volunteer's button reads **Submit Re-imbursement Request**.
- The bill or invoice number is optional.

## Budgets belong to an event (migration 051)
- There is no year budget and no year-wide category. A budget belongs to one event: **parent groups**, each with **child categories** that carry the planned amount and an optional default vendor, plus one standalone **Miscellaneous** line (name from setting `budget.misc_name`). "Activity" means the event. The old Activities list and activity budgets are gone from the app.
- Storage: a category is an `expense_categories` row with `event_id` (and `parent_id` for a child); its planned amount is its current `budget_lines` row. So the existing views, reports and approval rules keep working and now read event budgets. Old categories (no event) are untouched and old expenses keep them until they are mapped to the new hierarchy.
- An expense carries the event and a child category or Miscellaneous, never a parent group; the database derives the event from the category and refuses a mismatch. The expense form needs the event first, then a group, then a child; the child's default vendor pre-fills the vendor.
- **Paid** = money out. **Committed** = approved, not yet paid. **Pending approval** = submitted, waiting for a decision. **Available** = planned − paid − committed. Pending is shown but not deducted. These are worked out from expenses; the budget stores only the planned amount.
- The Plan screen is now **Budget**: pick an event; totals; collapsible groups; each child shows planned, default vendor, paid, committed, pending, available; Miscellaneous is its own row. Only people with `budget.manage` edit, in place, with no approval step; a closed event is read-only. Event creation, Funds and Year setup stay as supporting tabs.
- Still open: old year budget RPCs (`set_budget_line`, `approve_budget_line`) remain in the database for old data and tests but nothing in the app calls them.

## Budget draft, finalise, delete, and moving old expenses (migration 052)
- **One amount.** "Pledged" and "planned" are the same: one planned amount per child category (and the miscellaneous line). The Budget screen shows Total Pledged, Actual Spent and Remaining (pledged minus spent), always in one row on desktop and phones.
- **Draft and finalised.** An event's budget is a Draft until the Admin (`budget.manage`) finalises it (`budget_finalise`, one-way, who and when recorded on the event). Draft: add, rename, delete groups and categories, edit amounts. Finalised: nothing can be added, deleted or hidden; amounts can still be re-assigned and everything can be renamed. Enforced in the database functions.
- **Actuals hidden until finalised.** `v_event_budget` returns paid, committed, pending and available as null until the event's budget is finalised. The expense form's category card is unaffected and keeps working in Draft.
- **Deleting in a draft is a real delete of the plan only.** This is the one exception to "no hard deletes" and applies only to `expense_categories` and `budget_lines` rows, inside `budget_delete_line` / `budget_delete_group` (a transaction-local flag lets `app.forbid_delete` through). Expenses are never touched: a category that has expenses or ledger entries, or is used by an approval rule, cannot be deleted. Its mirror ledger account is retired, not deleted. Reason: until finalised the plan is not a record of anything.
- **Moving old expenses.** `budget_reclassify_preview(year)` proposes, for each expense still on an old year-wide category, the best category of its own event (same name 100, one name inside the other 80, name in the description 70, same default vendor 60; ties are "ambiguous", no match is "none"). `budget_reclassify_expenses(moves, reason)` applies only what the Admin ticked: only the category changes (never amount, date, vendor or payee), what was already paid is moved in the ledger with a balancing journal, and the reason is audited. Expenses without an event are not proposed. Run it only after the event budgets are set up.
- **Moving old expenses, one step (migration 053).** The move tool now takes the target event: an old expense with no event is given that event, and each old expense is tagged to a child category (or the miscellaneous line) of it, from the Admin's reviewed list (a category can be picked by hand for rows without a match). Only the event and category change; paid amounts move in the ledger with a balancing journal. A closed event cannot be a target. The Spending list and an expense's page now show "Group › Category".
- **Cleanup (migration 054).** No event type ("event category") and no default vendor on a budget category: both are removed from the database and the app. The Events screen's Spent and Committed read the expenses' own event (falling back to the old classification row, so moved expenses count). The closing report's budget lines and the Reports budget tab read the event's budget categories, not the old activity budgets. The old `activities` and `event_activity_budgets` tables and the year-level budget functions remain in the database, unused, until the hard data cleanup.

## Database cleanup (migration 055)
- **Removed, because nothing in the app reads or writes them:** the activity budgets (`activities`, `event_activity_budgets`, `suggest_activity_budget`, `publish_activity_budget`), `event_members`, `events.coordinator_id`, `budget_lines.market_quotation`, the old year-budget functions (`set_budget_line`, `approve_budget_line`), `save_expense_category`, `find_duplicate_donations`, `get_today`, the vendor-sponsorship functions (sponsor-paid expenses replace them), and the views `v_budget_vs_actual`, `v_duplicate_donations`, `v_duplicate_expenses`, `v_fund_year_position`, `v_integrity_checks`, `v_integrity_results`.
- **`activity_id` is gone** from expenses, pledges and donation payments, and from `record_donation`, `create_commitment`, `submit_reimbursement` and `record_d2v_expense`. `expenses.is_unallocated` is gone too. `unbudgeted` now means "the category has no planned amount".
- **Over budget** is judged against the category's own planned amount (`app.is_category_over_budget`, from `v_budget_position`), not against an activity.
- **`dashboard_totals`** no longer carries a year-wide `budget` list; `v_flags` flags over-budget categories from `v_budget_position`.
- **Admin > Lists** no longer has "Expense categories"; categories are managed only inside an event's Budget.
- **Event card** shows the budget state (draft or finalised), the budget total, spent, billed but unpaid, and sponsorship received, with a bar against the budget once finalised.
- **Old rows:** the treasurer runs a one-off script that removes year-wide categories nothing points at (`app.budget_drop_category` for each). Categories still used by an expense, ledger entry, advance or approval rule stay.

## Database rebuild: nine tables (folder `db-rebuild/`)
- **Direction.** After the legacy categories could not be removed (they carry posted ledger lines), the treasurer chose to rebuild the database from scratch with a minimal schema. The files in `db-rebuild/` are numbered SQL scripts the treasurer runs by hand, one at a time. They are not Supabase migrations, nothing has been applied by Claude, and `supabase/migrations/` is untouched until the rebuild is accepted.
- **Nine tables:** `settings`, `users`, `financial_years`, `parties`, `events`, `push_subscriptions`, `budget_categories`, `transactions`, `audit_log`. Donors, sponsors and vendors are one table (`parties`, optionally linked to a login `users` row). Every money event is one `transactions` line with a type; pledges and expense requests move no money; balances are calculated from posted lines, never stored.
- **Single committee, single bank account.** No `organisations`, no funds or restricted funds, no bank reconciliation, no separate ledger or approval-rule tables. Multiple bank accounts, multiple approvers or multiple committees would each need a new table later.
- **Roles.** Three fixed roles (Admin, Volunteer, Member), at most 3 active Admins, at least 1, exactly one Main Treasurer; custom roles and per-permission grants are dropped.
- **Pay first, then settle.** The Admin reviews and pays a claim, then records the payment (partial payments allowed). "Settled" is calculated from posted payments, not stored. An Admin can never pay a claim they made or that was made for them; an entry waiting for verification is verified by someone other than its creator, and a cash handover by the person receiving the cash. The earlier threshold auto-approval is removed.
- **Numbering.** Posting numbers are unique and ordered by commit (taken under one lock) but not required to be gap-free; they are the "cutoff" bookmarks behind opening and closing balances. Receipt numbers are gap-free.
- **Corrections.** A reversal copies and mirrors the original, cannot be reversed, and is posted in the current open year; closed event and year snapshots never change.
- **Still to do:** the app's data layer, RLS tests and screens for the new schema, and an optional reload of real data (kept out of git).

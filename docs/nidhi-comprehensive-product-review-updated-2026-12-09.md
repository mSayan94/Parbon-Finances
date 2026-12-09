# Nidhi — Updated Product, Business Flow, Implementation and UX Review

**Review date:** 9 December 2026  
**Repository:** Parbon-Finances, branch `v2/nidhi-2.0`  
**Scope:** Read-only source, migration, route, component, test/documentation and authenticated UI review  
**Status:** Product and release corrections required before MVP acceptance

## 1. Executive verdict

I still agree with the main conclusion in the pasted verdict: **Nidhi has a stronger financial foundation than its current user experience, and the application should be simplified before more features are added.** This is not a recommendation to rebuild it.

This updated review checked the claims against the current repository. It also corrects a few statements from the pasted verdict that were either too broad or did not distinguish the UI from database behavior.

The highest-confidence findings are:

- Event status can be changed to Completed from the ordinary edit form, bypassing the formal close workflow.
- Treasurer D2V entry does not show a payment-mode field in Quick Log; it silently uses the first active mode.
- Treasurer D2V has a no-evidence exception in its function, but the existing expense-payment proof trigger can still reject a payment with no proof when the expense proof setting is enabled.
- Parent expense and instalment support exists in the database, but the ordinary reimbursement UI and client data method do not expose the parent-expense link.
- Volunteer Quick Log calls the ordinary `submit_expense` function, not the D2V recording function. However, the inserted expense kind defaults to `d2v`, so the classification/reporting needs to be made explicit and verified. This is a real concern, but the pasted verdict’s wording implied that the UI called the D2V workflow; that is not what the code shows.
- Cash donation proof is required by both donation entry forms, despite the agreed rule making it optional.
- The current Home route replaces the common summary with My Activity when `totals.read` is absent, despite the newer agreed requirement for a high-level summary for all three personas.
- Migration 046 is present in the repository but the developer inventory says it is not applied to the dev database. The business overview and inventory differ on whether 044/045 are applied; confirm the database directly before release.
- Navigation and transaction entry remain fragmented. The live Treasurer UI showed Home, Ledger, Events, Approvals and More, with Action Centre, Receipts, Expenses, Money, Plan, Reports and admin screens behind More.

The earlier indicative scores (for example, 82/100 or 55/100) should **not** be treated as measured results. There has been no formal usability study or production audit to support numerical scores, so this review removes them.

## 2. Review baseline and evidence labels

This review uses the latest business decisions in `docs/decisions.md`, the developer inventory and overview, the current source and migrations, and a read-only inspection of the authenticated Treasurer UI.

- **Verified in code** means directly visible in the checked source or migration.
- **Documented, deployment unverified** means the repository documentation reports a database state or behavior that was not independently queried against the cloud database.
- **Recommendation** means a proposed product or implementation change, not an already-approved business rule.
- **Needs business confirmation** means existing behavior may be deliberate but conflicts with a parked or unsettled policy.

The current working tree had existing modified and untracked files. This report describes the checkout as found; it does not attribute those pre-existing changes to this review. No source, schema, test or project file was changed, and tests were not run.

## 3. What is already implemented

| Capability | Current status | Review consequence |
|---|---|---|
| Three personas and granular permission checks | Present in membership/session and role catalogue; database checks permissions as well | Retain. Redesign navigation around persona while leaving permission enforcement authoritative. |
| RLS, security-definer workflow functions, audit context and maker-checker expense approvals | Present in migrations and project conventions | Retain the protections; simplify only the user-facing path. |
| Double-entry, append-only ledger records and reversal/void mechanisms | Present | Retain the financial architecture; advanced accounting screens can remain outside MVP. |
| Cash donation immediate recognition and digital donation validation workflow | Present in migration 044 and documented in decisions; UI proof requirement remains too strict | Keep the business behavior, correct the form requirement. |
| Cash handover and reconciliation | Database and user flows exist | Retain; show handover as an operational action that does not record the donation a second time. |
| Parent expenses, reimbursement records, multiple payment records and a database claim cap | Present in migrations, including 043 | Retain. The gap is the incomplete UI/data-layer connection for later claims against an existing parent. |
| Treasurer and Volunteer D2V paths | Separate backend behavior exists; volunteer D2V requires payment proof and Treasurer verification | Retain. Correct Quick Log’s mode selection, status copy and no-evidence handling. |
| Cash-to-Bank transfer | Dedicated UI and RPC exist; Cash overdraft is blocked | Retain and make discoverable under Cash & Bank. |
| One active event and formal event finalisation | Activation and finalisation functions exist; closure checks outstanding work and creates a report/summary in migration 046 | Retain, but prevent status changes in the edit path from bypassing finalisation. |
| OBO disabled for MVP | Upgrade script disables the role, but seed/setup is inconsistent | Align new install and upgrade paths; do not reintroduce general OBO. |
| Ten agreed reports | Decisions describe ten reports; older reports remain in the app/More | Keep the agreed ten as the MVP report surface; classify the rest as deferred or secondary. |
| Old Apps Script architecture | No evidence of it in the current app source; repo conventions describe a Next.js/Supabase app | Do not inherit the old architecture. |

## 4. Corrections and additional findings

### 4.1 Event closure bypass — verified, P0

The event edit form includes a status selector, and saving calls `data.saveEvent`, which directly updates the events row. The lifecycle trigger prevents editing an already completed event and prevents multiple active events, but it does not require the formal close function when changing an active event to completed. The formal `finalise_event` path performs outstanding-item checks and closing work.

**Recommendation:** Remove status editing from the general event form. Allow only the business actions Activate and Close, backed by permission-checked functions. Add a database guard that rejects direct transitions to completed except inside the formal finalisation path.

Evidence: [Event editor](../src/components/plan/events.tsx), [event data access](../src/lib/data/plan.ts), [event lifecycle migration](../supabase/migrations/20260101000037_v2_events_activities_budgets_rls_and_grants.sql), [formal close function](../supabase/migrations/20260101000046_v2_closing_report_carry_forward_reports.sql).

### 4.2 D2V payment mode silently defaults — verified, P0

Quick Log computes the mode as the explicitly chosen mode or the first active mode. The D2V form does not render a payment-mode selector. It sends the resulting mode to the D2V RPC, which maps it to an account. The error check only fires if there is no active mode, not when the user has failed to choose the correct mode.

**Recommendation:** Require an explicit mode for an actual committee payment and show the account it affects. Do not use “first active mode” as a silent default for D2V.

Evidence: [Quick Log mode selection and D2V path](../src/components/quick-log.tsx), [D2V data method](../src/lib/data/v2.ts).

### 4.3 Treasurer no-evidence exception versus proof trigger — verified code conflict, P0

The D2V function accepts a Treasurer no-evidence justification and records an exception flag. It then creates an expense payment. The earlier proof migration installs a before-insert trigger on expense payments that rejects payment without proof when `proof.required.expense` is true, explicitly saying a “no bill” reason is not enough. The D2V function does not appear to disable or supersede that trigger.

This means the advertised exception may fail under the default proof setting. The developer inventory says some tests turn the proof setting off; that would not establish production behavior with the intended setting.

**Recommendation:** Decide and implement one authoritative evidence rule. If the exception remains approved, update the trigger/RPC policy so it is narrowly allowed for authorized Treasurer D2V with a mandatory audited reason. Keep Volunteer D2V proof mandatory. Verify the behavior using the production-intended settings.

Evidence: [proof enforcement migration](../supabase/migrations/20260101000028_proofs_mandatory.sql), [D2V workflow](../supabase/migrations/20260101000043_v2_no_volunteer_to_volunteer_payment.sql).

### 4.4 Volunteer expense classification — clarify, then correct if confirmed, P0/P1

The Volunteer Quick Log path calls `submit_expense`, then attaches proof and classifies the expense. It does **not** call `record_d2v_expense`. The older expense schema defaults `expense_kind` to `d2v`, so a regular bill can be stored/labeled as D2V while it follows a submitted/approval path. The developer inventory itself flags this classification concern.

**Recommendation:** Confirm the intended business meaning for a Volunteer expense paid from personal funds. If it is a reimbursement, create a reimbursement parent and link claims/payments to it. If it is a standard unpaid vendor bill, store a non-D2V kind. Do not label a record D2V merely because of a column default. Add explicit tests and ensure reports/action queues distinguish these routes.

Evidence: [Quick Log branches](../src/components/quick-log.tsx), [expense submission migration](../supabase/migrations/20260101000013_expense_functions.sql), [developer inventory notes](nidhi-app-inventory.md).

### 4.5 Parent expense instalments exist in the database, not end-to-end in the UI — verified, P0

Migration 043 accepts `p_parent_expense_id`, locks the parent, checks its kind/status, sums prior claims and prevents claims exceeding the parent bill. The form’s call and `data.submitReimbursement` signature omit that parent ID. A user cannot select the existing parent from the current reimbursement form.

**Recommendation:** Make the parent bill the main detail record. Add an action to record another reimbursement/payment against it, show bill/paid/due totals, and pass the parent ID through the client RPC. Keep the database cap and approval decision anchored to the parent bill.

Evidence: [claim form](../src/components/claims-panel.tsx), [data API](../src/lib/data/v2.ts), [parent validation in migration 043](../supabase/migrations/20260101000043_v2_no_volunteer_to_volunteer_payment.sql).

### 4.6 Approval threshold and parked Budget rules — needs reconciliation, P0 decision

The agreed threshold is ₹2,000: exactly ₹2,000 is exempt; above it needs one approver. The reimbursement function also makes auto-approval depend on the parent being planned and not over budget. That may be an intentional stricter rule, but Budget Management is parked and the latest decision says the threshold stays as agreed.

**Recommendation:** Confirm whether unplanned/over-budget conditions are approved MVP exceptions. If not, simplify the rule so the approved threshold is the sole gate. If yes, record the exception in the business baseline and acceptance tests before UI work. Do not silently remove database checks.

Evidence: [reimbursement rules](../supabase/migrations/20260101000043_v2_no_volunteer_to_volunteer_payment.sql), [decisions](decisions.md).

### 4.7 Cash proof required in forms — verified, P1

Both Quick Log and the dedicated donation form require a proof file before saving, regardless of payment method. The agreed rule is optional proof for Cash and required proof for Bank/UPI/Cheque.

**Recommendation:** Make the UI requirement conditional on payment mode; preserve the database proof rules and the selected mode’s account mapping.

Evidence: [Quick Log](../src/components/quick-log.tsx), [donation form](../src/app/(app)/receipts/new/page.tsx), [business overview](nidhi-business-overview.md).

### 4.8 Donation dashboard summary — verified mismatch, P1

Migration 044 documents a high-level summary for every active person, with detailed breakdowns controlled by `totals.read`. The current Home page returns a My Activity-only view when a user lacks `totals.read`. The business overview and test inventory have also described visibility differently.

**Recommendation:** Keep the agreed high-level summary for all three personas and gate detailed financial information by permissions. Align RPC payload, Home rendering, tests and product documents.

Evidence: [Home page](../src/app/(app)/home/page.tsx), [migration 044](../supabase/migrations/20260101000044_v2_alignment_report_card.sql), [decisions](decisions.md).

### 4.9 Action Centre location and incorrect reimbursement link — verified, P1

Action Centre exists, but sits under More. Home attention items and the approvals bell provide separate entry points. The Action Centre maps a reimbursement subject ID to the expense detail route, whose loader fetches an expense by ID. For a reimbursement ID, that is the wrong identifier/type.

**Recommendation:** Make Action Centre the Treasurer’s primary queue; keep Approvals and Validation as filtered sections or contextual views. Route a reimbursement item to the correct claim and parent expense record.

Evidence: [navigation](../src/components/nav.ts), [Action Centre](../src/app/(app)/actions/page.tsx), [expense detail](../src/app/(app)/expenses/view/page.tsx).

### 4.10 Home reconciliation link points to an unavailable tab — verified, P1

Home points to `/money/?tab=bank`, but the current Money page declares only an Accounts tab. Reconciliation code exists elsewhere, but the route advertised by Home is not the current Money page’s tab.

**Recommendation:** Decide whether statement import/matching belongs in MVP. If it is deferred, remove the misleading link. If retained, provide an actual permission-gated reconciliation destination.

Evidence: [Home attention link](../src/components/home/use-home.ts), [Money page](../src/app/(app)/money/page.tsx), [reconciliation component](../src/components/money/reconcile.tsx).

### 4.11 Event and Plan duplication; Budget remains surfaced — verified, P1/P2

Events is a top-level primary tab, while Plan includes an Events tab. Plan defaults to Budget, even though Budget Management is parked. The event screen also shows account balances and event budgets, mixing planning with money-in-custody concepts.

**Recommendation:** Consolidate event entry and overview into one destination. Keep cash/bank balances under Cash & Bank. Park the Budget interface from ordinary MVP navigation until the separate discussion; do not delete its data or change ledger behavior.

Evidence: [Plan page](../src/app/(app)/plan/page.tsx), [Events page](../src/app/(app)/events/page.tsx), [event/budget component](../src/components/plan/events.tsx).

### 4.12 OBO setup inconsistency — verified, P1

The development role-catalogue script disables OBO Submitter for MVP, while the seed inserts the role and permission without an explicit inactive setting. This creates different outcomes for new and upgraded organizations.

**Recommendation:** Make seed and upgrade behavior consistent and test both. Preserve Treasurer-authorized reimbursement operations without enabling general OBO.

Evidence: [seed](../supabase/seed.sql), [upgrade script](../supabase/dev/role-catalogue.sql).

### 4.13 Quick Log asks for invoice and budget classification too early — verified, P1/P2

Quick Log requires a bill/invoice number and proof for expense entry, shows category chips, event chips and a planned/unplanned switch, and asks for a reason when unplanned. A formal invoice number is not available for every small vendor purchase. Expense form paths also differ in fields and validation.

**Recommendation:** Make invoice/reference optional unless a specific payment mode or business rule requires it. Reveal event/activity, exception and proof fields conditionally. Keep proof and audit rules intact. Establish shared validation and reusable form sections so Quick Log and full forms cannot drift.

Evidence: [Quick Log](../src/components/quick-log.tsx), [claim form](../src/components/claims-panel.tsx), [donation form](../src/app/(app)/receipts/new/page.tsx).

### 4.14 Multi-call Quick Log save can partially complete — verified sequence, P1

For a regular expense, Quick Log first submits the expense, then separately uploads/attaches proof, then classifies it. If a later call fails, the first write may already have succeeded. The user sees an error although a partial record may remain.

**Recommendation:** Prefer one permission-checked transactional workflow where business state and required evidence/classification commit together, or provide a clear recoverable state and retry path. Preserve the existing RPC security boundary.

Evidence: [Quick Log save sequence](../src/components/quick-log.tsx), [expense data layer](../src/lib/data/expenses.ts).

### 4.15 Deployment and testing state — documented, deployment unverified, P0

Migration 046 and its closing/report functions exist in the working tree. The inventory says it is not applied to the dev DB; the overview says latest updates are not applied, while the inventory says 044/045 have been applied. This report did not connect to the Supabase database to query applied versions.

**Recommendation:** Confirm deployed migration versions directly and run the database/UI acceptance suite against a disposable test environment before release. Do not represent migration-backed screens as verified until their schema is deployed and tested.

Evidence: [migration 046](../supabase/migrations/20260101000046_v2_closing_report_carry_forward_reports.sql), [inventory](nidhi-app-inventory.md), [business overview](nidhi-business-overview.md).

## 5. Architecture, scope and security

### Retain

- Static Next.js/TypeScript PWA and Supabase/Postgres boundary.
- Permission-checked SECURITY DEFINER functions, RLS and tenant isolation.
- Append-only financial ledger, immutable posted money and reversal/void audit behavior.
- Three personas, granular roles/permissions and maker-checker approvals.
- Parent expense and payment/reimbursement data model.
- Cash handover, event closing and carry-forward logic once deployment and business rules are verified.

No dependency removal or architecture rewrite is justified by this review. The opportunity is to reduce duplicated client workflows and inconsistent forms.

### Simplify or consolidate

- Put donations, promises and sponsorships under one **Money In** destination with distinct donation/sponsorship sections.
- Put bills, reimbursements and D2V under **Expenses**, with the parent expense as the central record.
- Use one Treasurer **Action Centre** for review, verification, payment and reconciliation tasks.
- Put balances, transfers and any retained reconciliation tool under **Cash & Bank**.
- Consolidate duplicated Events/Plan entry points and keep admin/setup secondary.

### Keep outside the active MVP experience

- Budget Management until its separate business discussion.
- OBO as a general transaction capability.
- User-facing journals, trial balance, balance sheet and advanced accounting screens.
- Bank statement import/matching and volunteer advances unless explicitly retained in MVP decisions.
- Reports beyond the agreed ten in the primary MVP report surface.

Keep stable infrastructure where removing it creates risk; hide/defer its user-facing route and ensure deferred functions do not leak into ordinary flows.

### Security

Retain the permissions as the source of truth; use persona for defaults and navigation, not as a replacement for authorization. Verify record visibility and storage proof access for each persona, including direct file access. A hidden menu item alone is not access control. Keep Member/Auditor read-only and preserve the Volunteer-to-Volunteer payment restriction.

## 6. Proposed information architecture and persona navigation

### Screen inventory

| Destination | Consolidated scope | Notes |
|---|---|---|
| Home | Role-appropriate summary, next action, recent relevant activity | High-level totals for all personas per latest decision; details permission-gated. |
| Action Centre | Approvals, donation validation, D2V verification, reimbursement/payment due, handover/reconciliation, returned items | Treasurer’s operational queue. |
| Money In | Donations, promises, sponsorship commitments/payments, donor and sponsor records | Keep donations and sponsorships logically distinct. |
| Expenses | Bills, reimbursements, D2V, parent detail, payments and evidence | One lifecycle and one parent context. |
| Cash & Bank | Cash/Bank balances, cash-to-bank transfer, reconciliation only if MVP-approved | Do not imply a tab that does not exist. |
| Events | Event lifecycle, activity context and closing | Move accounts out; do not expose budget as default while parked. |
| Records & Reports | Ledger, ten agreed reports, documents and search | Granular permission gating. |
| People & Setup | People, roles, lookups, policies, organisation and audit | Treasurer/admin secondary area. |
| My Activity | Own submissions, handovers and statuses | Volunteer-focused, not a substitute for common summary. |
| Account | Profile, appearance and sign-out | All personas. |

### Desktop navigation

- **Treasurer:** Home, Action Centre, Money In, Expenses, Cash & Bank, Events, Reports. People and Setup in a secondary menu.
- **Volunteer:** Home, Record, My Activity, Cash Handover, My Expenses. Show only actions allowed by permissions.
- **Member/Auditor:** Summary, Records, Reports, Documents, all read-only and permission-gated.

### Mobile navigation

- **Treasurer:** Home, Action Centre, Record, Events, More.
- **Volunteer:** Home, Record, Activity, Handover, More.
- **Member/Auditor:** Summary, Records, Reports, More.

These are recommendations to validate with users, not approved wireframes.

## 7. Simplified business flows

### Donation and sponsorship

1. Choose **Donation received**, **Donor promise**, **Sponsorship commitment**, or **Sponsor payment**.
2. Collect only fields required for that choice.
3. Cash proof remains optional; digital proof follows payment-mode rules.
4. A promise is never shown as received money.
5. Partial receipts reduce outstanding commitment; direct-to-vendor sponsorship is not counted as Bank/Cash.
6. Preserve immediate Cash recognition, Treasurer validation for non-cash volunteer donations, cash handover reconciliation and audit history.

### Expense, reimbursement and D2V

1. Create one parent bill.
2. Choose whether a volunteer paid personally, a Treasurer is recording a reimbursement obligation, or committee money was paid directly to the vendor.
3. Show vendor bill total, paid, pending reimbursement and remaining balance.
4. Record additional payments/claims against the parent. Enforce the parent total in the database.
5. Ask for payment mode whenever committee money actually left Cash/Bank.
6. Require Volunteer D2V payment evidence and independent Treasurer verification.
7. Apply the agreed approval threshold to the parent bill; resolve unplanned/budget exceptions explicitly before changing rules.
8. Keep any Treasurer no-evidence exception narrow, justified, audited and compatible with proof triggers.

### Treasurer Action Centre

1. Review the record and evidence.
2. Approve, return or reject where allowed; require reasons when specified.
3. Record actual payment or verification.
4. Reconcile handover/bank work where included in MVP.
5. Open the correct parent/child record from the queue.
6. Maintain maker-checker, RLS, audit and immutable ledger controls.

## 8. Terminology and progressive disclosure

Use consistent plain language across navigation, forms, confirmations and reports:

| Prefer | Avoid in ordinary workflows |
|---|---|
| Money In | Receipts, when the section also includes promises/sponsorship |
| Record a donation | Receive / Cash receipt |
| Donor promise | Pledge, where users may confuse it with received money |
| Reimburse a volunteer | Disbursement |
| Paid directly to vendor | “External payee / third-party payee” |
| Cash & Bank | Money |
| Bill / amount paid / amount left | Payables / unallocated / ledger movement |
| Needs review | Internal status codes |

Start with the transaction type and essential facts. Reveal event/activity, invoice number, restrictions, unplanned reason, evidence and payment details only when relevant. Progressive disclosure must not weaken backend validation or permissions.

## 9. Prioritized backlog

### P0 — Release blockers and financial integrity

1. Block direct event status changes to Completed; require formal close function.
2. Require an explicit payment mode for D2V and show the account.
3. Make Treasurer no-evidence D2V exception compatible with proof enforcement; test default production settings.
4. Restore parent expense selection/linking through form, data API and RPC; preserve the claim cap.
5. Resolve Volunteer regular expense classification and reimbursement-versus-unpaid-bill business route.
6. Align approval threshold behavior with parked Budget Management and the agreed ₹2,000 rule.
7. Confirm deployed migrations 044–046 and test dependent event close/carry-forward/reports.

### P1 — MVP business acceptance

1. Make Cash donation proof optional in all entry paths.
2. Align common high-level Home summary across all three personas; keep details permission-gated.
3. Fix Action Centre reimbursement deep links and unify Treasurer queues.
4. Fix/remove the dead reconciliation tab link.
5. Align OBO activation in seed and upgrade scripts.
6. Consolidate overlapping Money In, Expenses, Claims, Validation, Approvals and Action Centre entry points.
7. Make invoice/reference optional where there is no formal invoice.
8. Make multi-call expense entry transactional or safely recoverable.
9. Run authenticated role and document visibility checks.

### P2 — Product simplification

1. Implement persona-specific mobile/desktop navigation after representative user review.
2. Consolidate Events and Plan, and park Budget UI.
3. Share form components/validation across Quick Log and dedicated forms.
4. Standardize statuses, labels, errors and success messages.
5. Reduce category and lookup clutter; provide search/defaults and contextual fields.
6. Keep only the ten agreed reports in the main MVP report experience.

### P3 — Post-MVP

1. Revisit advanced accounting, journal and statement-matching screens.
2. Reopen Budget Management as a separate discovery and decision.
3. Consider optional usability refinements after task-flow validation; do not infer success from visual polish alone.

## 10. Functional and usability acceptance scenarios

1. Cash donation saves without proof; configured non-cash modes require proof and validation as agreed.
2. A promise is shown as outstanding, not collected; partial receipts update the remaining commitment without double counting.
3. A single parent bill accepts multiple linked claims/payments; combined reimbursement claims cannot exceed the parent bill.
4. Volunteer-personal payment, Treasurer reimbursement, Treasurer D2V and Volunteer D2V each follow their correct business route and status.
5. D2V requires the user to choose the actual payment mode; resulting account and ledger movement match it.
6. A Treasurer no-evidence D2V succeeds only with a reason under the intended settings; Volunteer D2V without payment proof is blocked.
7. A user cannot approve their own expense; required return/rejection reason is recorded; all decisions are audited.
8. Event cannot become Completed through the edit form/API; formal close checks pending items and saves the closing summary.
9. Cash handover reconciliation does not record donation income again; cash-to-bank transfer moves equal amounts and is not income/expense.
10. All personas see the approved high-level summary; detailed records/proofs are gated by permission; non-Treasurers remain read-only where required.
11. OBO remains unavailable in both newly seeded and upgraded organizations.
12. Action Centre links open the correct underlying transaction; every visible navigation link resolves to an available, authorized destination.
13. A failed expense save does not leave an unexplained partial record; retry/recovery is clear.
14. Budget and advanced accounting are not required to complete ordinary MVP donation/expense tasks.

For usability review, test a first-time Volunteer, a repeat Volunteer, a Treasurer and a Member/Auditor on both desktop and real phones. Observe navigation errors, fields users cannot answer, misunderstanding of status, failed saves and requests for help. Any time/interaction targets should be proposed and measured rather than represented as existing requirements.

## 11. Regression risks

- Form simplification must retain proof requirements by mode, account mapping, event restrictions, approval rules and audit context.
- Parent/instalment changes must not duplicate expenses or exceed the parent total.
- Route cleanup must not remove direct links or expose unauthorized pages.
- Event UI repairs must preserve controlled activation, closure checks, immutable summaries and carry-forward behavior.
- Hiding Budget/OBO/advanced screens must not delete stored data or relax any required backend controls.
- Changing proof triggers must retain mandatory Volunteer D2V evidence and strict proof access policies.
- Home summary changes must not expose detailed donor or transaction records beyond permissions.
- Migration deployment must be tested for idempotence and reconciliation before the screens are considered available.

## 12. Verification limits and source references

The authenticated UI review was read-only and limited to the Treasurer view. I did not complete Volunteer and Member/Auditor walkthroughs, real-device phone testing, a live database version query, financial reconciliation, or test execution. The repository documentation reports no real-phone or real-committee-data testing yet.

Key sources: [business decisions](decisions.md), [developer inventory](nidhi-app-inventory.md), [business overview](nidhi-business-overview.md), [project security conventions](../CLAUDE.md), [event workflow](../src/components/plan/events.tsx), [Quick Log](../src/components/quick-log.tsx), [expense claims](../src/components/claims-panel.tsx), [Action Centre](../src/app/(app)/actions/page.tsx), [reimbursement/D2V migrations](../supabase/migrations/20260101000039_v2_expenses_reimbursement_d2v_rls_and_grants.sql) and [migration 043](../supabase/migrations/20260101000043_v2_no_volunteer_to_volunteer_payment.sql).

## Final recommendation

Pause new feature expansion while the P0 business and integrity findings are resolved. Keep the proven financial architecture and controls. Simplify the product around Money In, Expenses, Cash & Bank, Events and one Treasurer Action Centre, with a different task-focused entry/navigation experience for each persona. Keep Budget Management parked and advanced accounting outside the MVP experience.

> Simple for Volunteers. Powerful for Treasurers. Transparent for Members.  
> Complexity belongs in the system, not in the user’s experience.


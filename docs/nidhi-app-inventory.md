# Nidhi / Parbon Fund Tracker: full app inventory

Written for: the treasurer, as a baseline for deciding what to simplify. Generated 2026-12-09 from the code on branch `v2/nidhi-2.0` (uncommitted state), by reading the source only. Nothing was run in a browser and no database was consulted, so statements about "what the user sees" are derived from the code and need a visual check.

## Contents
1. Business rules (179, grouped by area, each tagged DB / UI / both)
2. Screens, screen by screen (shell, Home, Action Centre ... Admin)
3. What each persona sees (Treasurer/Admin, Volunteer, Member/Auditor, plus "View as")
4. Features currently enabled in the UI (and the ones built but hidden)
5. Simplification candidates (observations from the audit)

Conventions: "DB" = enforced in Postgres (cannot be bypassed from the app); "UI" = enforced only by the screens; a permission code such as `expense.approve` is what a screen checks to show or hide a control.

### Screen index

| Route | Screen | Where reached | Shown when you hold (any of) |
|---|---|---|---|
| `/home/` | Home | Tab | everyone |
| `/ledger/` | Money In & Out | Tab | everyone |
| `/events/` | Events & Funds | Tab | everyone |
| `/approvals/` | Approvals | Tab | `expense.approve` |
| `/actions/` | Action Centre | More | everyone |
| `/activity/` | My Activity | More | `donation.record`, `expense.submit`, `report.read` |
| `/validation/` | Validation | More | `donation.verify`, `donation.record` |
| `/receipts/` (+ `new`, `sponsor-payment`, `vendor-sponsorship`) | Receipts | More | `donor.read`, `donation.record`, `sponsorship.record`, `money.read_all` |
| `/expenses/` (+ `new`, `view`) | Expenses | More | `expense.submit`, `money.read_all`, `expense.d2v_submit`, `expense.approve`, `expense.pay`, `expense.verify_d2v` |
| `/claims/` | Claims | no menu entry | see Expenses |
| `/money/` (+ `statement`) | Money | More | `money.read_all`, `account.transfer` |
| `/plan/` | Plan | More | `budget.manage`, `event.manage`, `fund.manage`, `money.read_all` |
| `/documents/` | Documents | More | `money.read_all`, `proof.upload`, `document.read` |
| `/reports/` | Reports | More | `report.read` |
| `/people/` | People | More | `users.manage`, `report.read` |
| `/admin/` | Admin | More | `users.manage`, `settings.manage`, `lookups.manage`, `policy.manage`, `org.manage` |
| `/account/` | Account | More | everyone |
| `/search/` | Search | header icon | everyone |
| `/sign-in/` | Sign in | signed out | n/a |

---

# 1. Business rules


Sources read: all 46 migrations (latest definition of each function/view wins), `supabase/seed.sql`, `supabase/tests/database/*.sql`, `src/lib/**`, `src/components/**`, `src/app/**`, `docs/decisions.md`, `docs/nidhi-business-overview.md`, `tests/static/*`.
Working tree has uncommitted edits (seed.sql, several UI files, migrations 044-046 untracked); this document reflects the working tree.

Tags: **[DB nnn]** = enforced in the database by migration nnn (cannot be bypassed from the app). **[UI]** = enforced only in the app (a direct API caller could skip it). **[DB+UI]** = both. **[SETTING]** = value lives in settings/seed data, not code. **[TEST]** = shown by a database test only. Flags marked **FLAG** are contradictions or gaps (collected again in section 20).

Abbreviations: "Treasurer persona" = persona `admin_treasurer`. "perm" = permission code.

---

## 1. Money and ledger

1. Every movement of money is a row in an append-only ledger (`ledger_entries`); rows can never be updated, deleted or truncated. [DB 009]
2. A ledger entry is always positive (`amount > 0`), has a direction (in/out), an account, a date, a source type and a source id. [DB 008, 030]
3. Amounts are `numeric(14,2)`, business dates are `date`, instants are `timestamptz`. [DB 008 and all tables]
4. Account balances are never typed in; they are summed from the ledger (`v_account_balances`). [DB 015, 045]
5. A posted receipt or payment is never edited. Correction = void/reverse, which posts an equal and opposite ledger entry linked to the original (`reverses_entry_id`, unique so an entry can be reversed only once). [DB 008, 010, 038, 039]
6. No hard deletes on business tables: delete is blocked by trigger (`forbid_delete` / `forbid_change`) on donations, expenses, payments, attachments, ledger, pledges, events, funds, sponsorships, transfers, advances, statements, closing summaries, etc. Truncate is blocked on the core ones. [DB 010, 009, 022-025, 036-040, 046]
7. Money tables have no client write policy. The client may only read through RLS-filtered views/tables and write through RPC functions. A static test fails if app code does a direct insert/update/delete on `donation_payments`, `expense_payments`, `ledger_entries`, `journal_entries` or `sponsorship_payments`. [DB 016 + static test `app-hardcode`]
8. Amount must be greater than zero and within `amount.min` (seed 1) and `amount.max` (seed 10,000,000). [DB 011, SETTING]
9. A business date must fall inside the Puja year's start/end (`date.window_enforced`, seed true) and may not be in the future (`date.future_allowance_days`, seed 0). A closed year refuses the date. [DB 011, SETTING]
10. Dates and amounts are never parsed from locale text. Dates are plain `YYYY-MM-DD`; "today" is computed in the organisation's `timezone` setting. The UI amount parser accepts only plain positive numbers with up to 2 decimals. [UI `parseAmount`, `useToday`; DB uses `app.local_today()` 020]
11. A closed Puja year blocks insert/update on pledges, donation payments, expenses, expense payments, ledger entries and budget lines (so even voids into a closed year are refused). [DB 010 `assert_year_open`]
12. Document numbers are generated by the database as PREFIX-YEARLABEL-NNNN (prefix, padding and reset-per-year come from `document_kinds`). Kinds: donation, expense, sponsorship, sponsor_vendor. [DB 008, 020, 040; SETTING]
13. Exactly one active Bank and one active Cash account per organisation (unique partial index on type). The accounts list has no "Add" button. A third "pass-through" account type exists for donor/sponsor-paid-direct payments. [DB 046 + UI]
14. A payment mode maps to a default account; a receipt or payment posts to that mode's account. A mode with no active account refuses to post. Cash modes post to Cash, UPI/Bank/Cheque to Bank (seed data). [DB 012/038/039, seed]
15. Transfers between own accounts: `transfer_funds` needs perm `account.transfer`, two different active accounts, a year covering the date; it posts an out and an in entry, and is not income or spending. [DB 025, 044]
16. Cash cannot be overdrawn by a transfer: transferring more than the Cash balance is refused. UI offers only "Transfer Cash to Bank" and disables Confirm if amount > Cash held. [DB 044 + UI `accounts.tsx`]
17. A posted transfer cannot be edited; it can be reversed with a reason (`reverse_transfer`), which posts reversing ledger entries. [DB 025]
18. **Not enforced:** nothing stops an expense payment or Bank-source transfer from taking Bank or Cash below zero; the only overdraft check is Cash-source transfers (grep of migrations shows no other balance check). FLAG (see section 20).
19. Opening balance: `set_opening_balance` (perm `year.manage`) posts a positive `opening` entry to a non-pass-through account; one opening per year+account (unique index). [DB 014, 008]
20. Opening a new year (`open_new_year`, perm `year.manage`) creates the year and, if a previous year exists, posts the previous year's closing balance of every active non-pass-through account as `opening` entries (an overdrawn account carries as an `out` entry). Optionally copies the current budget lines from a chosen year (auto-approved unless `budget.requires_approval`). [DB 030]
21. The all-time account balance counts `opening`/`carry_forward` entries only for the first year, so a carry-forward is not double counted. Per-year views are unchanged. [DB 045; TEST 24]
22. If the previous year changes after the carry-forward, `carry_forward_sync` (perm `year.manage`, open year only) posts a `carry_forward` adjustment entry; `v_carry_forward` shows any difference. [DB 030 + UI "Sync from previous year"]
23. Closing a year (`close_year`, perm `year.close`) refuses while donations await verification or expenses await approval (`submitted`). Reopen (`reopen_year`, perm `year.reopen`, reason required) exists in the database but the UI does not offer it. [DB 014; UI omits reopen]
24. The audit log, ledger, journals, transfers, statements and closing summaries are tamper-protected (see section 16).
25. Double-entry journals are auto-posted from every ledger entry (assert balanced debit = credit) with mapped income/expense/equity accounts. Journals, trial balance, balance sheet, advances and bank-statement matching exist in code and DB but are hidden from the menu. [DB 024, 025; docs decisions v2.0]
26. Advances to volunteers (`issue_advance`, `settle_advance`) and bank statement import/matching exist in DB: the holder cannot settle their own advance; settlement cannot exceed what is outstanding; a statement must add up (opening + lines = closing) and have no unmatched lines to be reconciled. Hidden from menu. [DB 025]

## 2. Donations (money in from donors)

27. A **commitment/pledge** records what a donor promised, separate from payments. It has donor, year, category, optional event/activity/purpose, optional "restricted" flag with note, solicitor, "created for" person, status active/fulfilled/cancelled. [DB 005, 038]
28. `create_commitment` needs perm `donation.record`; amount > 0; donor must be active; a donor category is required (defaults from the donor); a restricted commitment must give a restriction note or an event. [DB 038]
29. `set_pledge` can only raise a promise, never lower it ("a pledge can only go up"). `record_donation` with `p_committed` also only raises. [DB 038]
30. A donor can have more than one commitment in a year, one per event (a payment goes to the active commitment for the same event, else a new commitment is created with the donor's category). [DB 038]
31. `record_donation` needs perm `donation.record`; donor, mode and year required; mode must be active; if the mode `requires_txn_ref` a reference is required. [DB 038, 044]
32. Proof: if the payment mode has `requires_proof` (seed: UPI, Bank Transfer, Cheque yes; Cash no) a proof object (kind, path, file name, mime, size, sha256) is mandatory at entry; Cash proof is optional in the database. [DB 031, 038 + SETTING]
33. **Cash vs non-cash status:** a donation in a Cash-type account posts to the cash book at once (status `verified`, Thank You note generated) whoever records it; the collecting volunteer is stored as `collector_id`. A Treasurer-persona entry is also verified at once. Bank/UPI/Cheque entered by a non-Treasurer is `pending_verification`: it does not touch the ledger, balances, pledge `received`, or the Thank You note. [DB 044 (supersedes 038)]
34. For a pending donation, every active Treasurer-persona member gets a `donation_pending` notification. [DB 038, 044]
35. Validation (`verify_donation`, `verify_donations` bulk) needs perm `donation.verify`; a person cannot validate (or reject) a donation they recorded or were named on (`created_by`/`created_for`); bulk validation silently skips the caller's own. [DB 038]
36. On validation: proof must exist if the mode requires it; the donation posts to the mode's account on the received date; the Thank You note is built from template and stored. [DB 038]
37. Rejection (`reject_donation`) needs `donation.verify`, a reason, a pending donation, and is subject to the same not-your-own rule. A rejected donation never touched the ledger. [DB 038]
38. Donation status machine: `pending_verification` -> `verified` or `rejected`; `verified` -> `void`; nothing else. A recorded donation's amount, mode, date, pledge, doc number cannot be edited. [DB 038 guard]
39. Void (`void_donation`) needs perm `donation.void`, a reason, status `verified`; it posts reversing ledger entries dated today and the commitment's received amount falls. [DB 012]
40. Thank You note: template in setting `thank_you.template` with placeholders {donor} {currency} {amount} {org} {ref} {date}; default English sentence if unset. [DB 038, SETTING]
41. Pledge status is derived: pending / partial / received / overpaid / cancelled. Overpayment is allowed and shown (`excess_amount`, `overpaid` flag). Only verified donations count. [DB 038 `v_pledge_status`]
42. A donor who pays a vendor directly (donor-funded expense payment) counts toward that donor's first pledge for the year; voiding that expense payment restores the promise. [DB 038, 032]
43. Duplicate warning: `find_duplicate_donations` and `v_duplicate_donations` flag same donor + amount within +/-3 days (same mode if given) or matching proof file hash among pending/verified donations. Warning only. [DB 038]
44. On-behalf-of (OBO): recording for another person (`p_created_for` != caller) requires perm `obo.submit`. "Created by" and "Created for" are both stored. [DB 038, 039]
45. Solicitor (who asked for the donation) is stored as user id or free-text name. [DB 038]
46. A designated fund can be set on a payment only while still pending (migration 023) or, after 031, only on a live verified payment; once set it cannot be changed ("void and record again"). Perm `fund.manage`. [DB 023, 031]
47. Visibility: a person sees donations they created, were named on, or collected; people with `money.read_all` or `volunteer.activity_read` see all. [DB 038 RLS]
48. UI Quick Log "Receive" requires a proof file for every mode, including Cash; the Receipts form also requires a file. So in the UI cash proof is effectively mandatory although the DB and the docs say it is optional for Cash. [UI] FLAG
49. Donor details are minimal: name, block, flat, optional phone/email; no ID numbers. `donors_identity_uq` prevents duplicate identities. Donor info visibility: `donor.read` / `donor.info_read`. [DB 004, 020; docs A4]
50. Donor categories, payment modes, accounts, proof kinds, expense categories, event types, sponsor packages are admin-managed lists (soft deactivate, never delete). [DB 003, 010; UI Admin > Lists]

## 3. Cash handover

51. A volunteer who collected cash can hand it over: `submit_cash_handover` (perm `donation.record` or `expense.pay` or `donation.verify`) takes a list of cash donations for one collector. [DB 038]
52. Only cash donations (default account type cash) in status pending or verified, for that year, belonging to the same collector, and not already in a pending/reconciled handover are eligible. Handing over for someone else needs `donation.verify` or `money.read_all`. [DB 038]
53. A handover stores each donor line separately (`cash_handover_items`) and a total. Statuses: pending, reconciled, disputed. [DB 038]
54. `reconcile_cash_handover` needs `donation.verify` or `expense.pay`; accept = status reconciled (and validates any still-pending donations in it); dispute needs a reason and status disputed. Only pending handovers can be reconciled. Since 044 cash is already counted, so reconciling changes no balance. [DB 038, 044; TEST 24]
55. `v_unhanded_cash_donations` shows cash collected and not yet handed over, per collector. [DB 038]
56. Closing an event is blocked while a cash handover involving that event's donations is pending. [DB 040, 044, 046]

## 4. Sponsorship

57. Sponsors, packages (admin lists) and sponsorships (commitments) exist. `create_sponsorship` needs perm `sponsorship.record`, active sponsor, amount >= 0. A sponsor may have several sponsorships in a year. [DB 023]
58. `record_sponsorship_payment` needs `sponsorship.record`, an active (not cancelled) sponsorship, active mode, txn ref if the mode requires, active account, and proof if the mode requires proof (or setting `proof.required.sponsorship`). It posts to the ledger immediately as `verified` for everyone (no pending step for sponsorship receipts). [DB 031]
59. Receipts post instantly "by the treasurer's decision" (2026-12-02); the later v2.0 validation rule was built for donations only, not sponsorship payments. [DB 031; docs decisions]
60. Sponsorship payment guard: a recorded sponsorship payment cannot be edited (void and re-record); status machine pending_verification -> verified/rejected, verified -> void. Void needs `sponsorship.void` and a reason, posts reversing entries. [DB 023]
61. Sponsorship status is derived: pending / partial / received / overpaid / cancelled; overpayment allowed. `outstanding = max(committed - received, 0)`. [DB 023, 032, 040]
62. **Direct-to-vendor sponsorship, route 1 (via an expense):** when an expense is paid with a donor-funded "funded by" type and a sponsor id (pay_expense 032), it posts a paired in/out on the pass-through account, counts as sponsorship income, and reduces what the sponsor still owes. With several sponsorships in a year it applies to the oldest first. Voiding the expense payment restores the commitment. Exactly one of donor or sponsor must be given, never both. [DB 032, 040]
63. **Direct-to-vendor sponsorship, route 2 (record only):** `record_vendor_sponsorship` (perm `sponsorship.record`) records that a sponsor paid a vendor (vendor id or free-text name, amount, date, txn ref). It counts toward the commitment (`paid_to_vendors`) but never touches Bank or Cash. [DB 040; TEST 22]
64. Linking such a record to an expense (`link_vendor_sponsorship_expense`, or passing `p_expense_id` at creation) needs perm `expense.pay` (Treasurer only), only for a confirmed, unlinked record. [DB 040; TEST 22]
65. A confirmed direct sponsorship cannot be edited; it can be voided (`void_vendor_sponsorship`, perm `sponsorship.void`, reason required) and then no longer counts. [DB 040]
66. **Full Contribution Reporting:** the closing report adds three separate lines to the fund position: sponsorship paid to the committee, `direct_sponsorship` (sponsor paid vendor via expense payment) and `direct_donor_payments`, so the gross fund position includes money that never touched Bank/Cash. [DB 046]
67. Sponsorship `status = 'cancelled'` exists in the schema, but no function in the migrations sets it; there is no cancel-sponsorship action. FLAG (section 20).
68. Sponsorship proof is attached to the payment (`sponsorship_payment_id`) or the direct-sponsorship record (`sponsor_vendor_payment_id`). [DB 028, 040]

## 5. Expenses (money out)

### 5.1 Types and status machine
69. Two kinds of expense: `reimbursement` (a person paid out of pocket and claims back) and `d2v` (direct-to-vendor: committee/volunteer paid the vendor directly). Default for old rows is d2v. [DB 039]
70. Expense statuses (fixed state machine in code): draft, submitted, pending_verification, returned, approved, pending_disbursement, paid, rejected, cancelled. Allowed moves: submitted -> approved/returned/rejected/cancelled; pending_verification -> approved/paid/returned/rejected/cancelled; returned -> submitted/pending_verification/approved/cancelled; approved -> pending_disbursement/paid/cancelled; pending_disbursement -> paid/cancelled; paid -> approved (only when a payment is voided). All other moves are refused. [DB 039 `guard_expense`]
71. Reimbursement claim statuses: pending_approval, returned, pending_disbursement, paid, rejected, cancelled. [DB 039]
72. A submitted expense's core fields (doc no, year, category, vendor, description, amount, invoice, bill date, requester, source) cannot be edited; the only edit routes are return-for-correction + resubmit, D2V amount override, and post-payment correction. [DB 039 guard]
73. Display labels for statuses come from setting `labels.status`; the statuses themselves are code. [SETTING + UI `useStatusLabel`]

### 5.2 Submission, threshold, approval
74. Submitting an expense needs `expense.submit`; year, category (active), description (non-empty), amount required; vendor, if given, must be active. [DB 013 `submit_expense`]
75. A category with no current budget line is "unbudgeted": refused unless setting `expense.allow_unbudgeted` is true (seed false); if allowed it is flagged. [DB 013, SETTING]
76. **Threshold rule:** an expense whose amount is **<= `approval.threshold`** (seed 2,000) is auto-approved (status approved, 0 approvals); an amount **above** it needs `approval.required_count` approvers (seed 1). Exactly 2,000 is exempt (decision A1, re-confirmed by treasurer 2026-12-09). [DB 013, 039 `v_auto`, SETTING]
77. A reimbursement is auto-approved only if the parent bill is <= threshold AND the activity is not over budget AND it is not marked unplanned. Over-budget or unplanned reimbursements always need approval even if small. [DB 039, 043]
78. Instalment reimbursements: several claims can hang off one parent bill; the threshold test uses the **parent bill amount**, not the instalment, so splitting cannot slip under the limit; total claims cannot exceed the parent bill; claim cannot exceed bill; parent must be a reimbursement expense and not rejected/cancelled. [DB 039; TEST 21]
79. Approving an expense (`approve_expense`) needs `expense.approve`, status `submitted`, and the approver must not be the requester (`requested_by`) nor the person it was created for (`created_for`) (maker-checker). Same for reject and return. [DB 039]
80. Approving/rejecting a reimbursement claim (`approve_reimbursement`, `reject_reimbursement`, `return_reimbursement`) needs `expense.approve`; submitter and beneficiary (and for approval also the parent expense's requester/beneficiary) cannot act. [DB 039]
81. Reject needs a reason, applies to submitted or pending_verification expenses; requester is notified. [DB 039]
82. **Who may approve:** only people holding `expense.approve` (Treasurer persona via role Administrator); the senior step `expense.approve_high` is held only by Administrator (decision: no delegation, Committee no longer approves). [DB 002/026/036 + seed + docs]
83. **Configurable approval rules** (`approval_rules` + `approval_rule_steps`): lowest priority number that matches amount range, category, planned/unplanned, emergency, over-budget decides the steps (permission + required count; optionally sequential). The plan is saved as an immutable snapshot at submit; classifying later (e.g. as unplanned) re-plans only while no decision exists; editing a rule is prospective. Only `policy.manage` writes rules. **The seed contains no approval rules**, so with seed data only the simple threshold/count settings apply; rules are exercised only in tests and via Admin > Approval rules. [DB 026; TEST 14; UI admin/rules.tsx]
84. Where a rule's plan exists, a step can be completed only by a person holding that step's permission; sequential rules block out-of-order approvals; the approver still cannot be the requester or beneficiary. [DB 026, 039]
85. Proof before approval and payment: with setting `proof.required.expense` true (seed true) a bill must be attached before an expense moves submitted -> approved, and before any expense payment is inserted ("a 'no bill' reason is not enough"). [DB 028] (see conflict with D2V no-evidence path, section 20)
86. Each expense can be classified planned/unplanned (reason required for unplanned), emergency, event, fund. A restricted fund can be used only for its own event. Cannot reclassify a paid/cancelled/rejected expense or one with payments. [DB 023 `classify_expense`, 039]
87. An expense that picks an event + activity and would take actual+approved spend over the activity's current published budget is flagged `is_over_budget`; it is allowed but flagged and shown as "Over budget" to approvers and in Action Centre. An expense with no activity is flagged "unallocated". [DB 039 `is_activity_over_budget`; decision A6]
88. Spending over a category budget is allowed with a flag, never blocked. [DB 026 views; docs A6]

### 5.3 Payment and reimbursement
89. Paying an approved expense (`pay_expense`) needs `expense.pay`, status approved, amount > 0, date valid, and `paid + amount <= bill amount`; txn ref if the mode requires it; either an attached bill/receipt or a written "no bill" reason; funded-by type active. Status becomes `paid` when fully paid; part payments allowed. [DB 013, 032]
90. A non-donor payment posts an out entry to the mode's non-pass-through account; a donor- or sponsor-funded payment posts in+out on the pass-through account (the money never touches Bank/Cash). [DB 013, 032]
91. Reimbursement payout (`mark_reimbursement_paid`) needs `expense.disburse` or `expense.pay`; claim must be `pending_disbursement`; mode must resolve to an active Bank/Cash account; it posts the out entry dated **today** (not backdated), records disburser, and marks the parent paid when payments reach the bill. Money leaves only now. [DB 039; TEST 21]
92. An expense payment cannot be edited; it can be voided (`void_expense_payment`, perm `expense.void`, reason) which reverses the ledger and moves a `paid` expense back to `approved`. The void and expense-cancel buttons are hidden in the UI (deferred), except the Quick Log Undo. [DB 013, 039; UI]
93. `cancel_expense` (requester or `expense.void`, reason required) works only on submitted/approved expenses with no posted payments. [DB 013]
94. **Post-payment correction:** `correct_expense_post_payment` (perm `expense.pay`, mandatory reason, expense must be `paid`) can change only the bill date, the category, and the payment's mode/date; never amount, vendor or ownership. A mode change moving to a different account reverses the original ledger entry and re-posts to the new account. UI: "Correct bill date or category" button (the mode correction is DB-only). [DB 039; TEST 21; UI expenses/view]
95. Return for correction (`return_expense`, `return_reimbursement`): needs `expense.approve` or `expense.verify_d2v`; reason required; only submitted/pending_verification (or pending_approval) items; cannot return your own; owner is notified. [DB 039]
96. Resubmit (`resubmit_expense`, `resubmit_reimbursement`): only the original submitter/beneficiary, only from `returned`; an expense returns to `submitted` (reimbursement) or `pending_verification` (D2V); a reimbursement is re-tested against the threshold (can auto-approve); claim total cannot exceed the bill. Doc number and ownership cannot change. [DB 039; UI claims-panel]

### 5.4 Direct-to-vendor (D2V)
97. Recording a D2V (`record_d2v_expense`) needs perm `expense.d2v_submit`; category, mode, description, bill amount, pay amount required; pay amount <= bill amount; the mode must resolve to an active Bank/Cash account; an unplanned expense needs a reason. [DB 043 (supersedes 039/041/042)]
98. **Persona decides the route.** (a) A Treasurer-persona caller who also holds `expense.pay`: the D2V is confirmed on the spot, the payment posts to the ledger immediately, status `paid` (or `approved` if part-paid), no approval (approvals_required 0, auto_approved true). Proof: a bill or payment proof, or else a mandatory "no evidence" justification, and the expense is flagged `no_evidence_exception`. (b) Any other caller (volunteer): status `pending_verification`, nothing posts, **payment/UPI proof is mandatory**; other Treasurer-persona members (not the submitter or beneficiary) are notified. [DB 043; TEST 21]
99. Verification (`verify_d2v_expense`) needs `expense.verify_d2v` or `expense.approve`; only `pending_verification` D2V; the verifier cannot be the submitter or the person it was created for; a payment/UPI proof must exist; paid amount cannot exceed the bill; it then posts the ledger entry and marks the expense `paid` (full) or `approved` (part). Submitter is notified. [DB 039; TEST 21]
100. The verifier may change the bill amount during verification (`override_d2v_amount`, `expense.verify_d2v` or `expense.approve`) with a mandatory reason; the original amount is kept in `original_bill_amount`; after verification or return the amount is locked and the override is no longer allowed. [DB 039; TEST 21]
101. **Volunteer-to-volunteer payments are blocked:** a non-Treasurer caller may not create a reimbursement or D2V for another volunteer (`p_created_for` pointing at a member with persona volunteer), even with `obo.submit`. Treasurer persona may. [DB 043; TEST 21; UI Quick Log]
102. D2V open to both Treasurer and Volunteer personas (anyone holding `expense.d2v_submit`). Migration 042 (Treasurer-only) is superseded by 043. [DB 043; docs]
103. Expense entry UI: a Volunteer's expense always names the vendor; the Treasurer's defaults to "Reimburse to" a volunteer (creates a reimbursement for that person); switch "Paid directly to the vendor/external payee/third party payee" (visible only with `expense.d2v_submit`) records a D2V. The UI requires: description, vendor (or payee), invoice number, category, bill file; unplanned needs a reason. [UI quick-log.tsx]
104. For a reimbursement, a supporting document (vendor bill or payment proof) is mandatory at submit. [DB 039, 043]
105. Reimbursement requested "for" another person requires `obo.submit`. OBO Submitter role is switched off for the MVP. [DB 039; docs]
106. `expense.disburse` ("Mark approved reimbursement requests as paid") and `expense.verify_d2v` exist as separate perms; both are held in practice by Administrator. [DB 036]

## 6. Proof and attachments

107. `attach_proof` needs `proof.upload`; exactly one parent record (donation payment, expense, expense payment, sponsorship payment, reimbursement, sponsor-vendor payment); active proof kind; file size <= `proof.max_bytes` (seed 1 MB); mime in `proof.allowed_mime` (webp, jpeg, png, pdf). You can only add proof to your own records unless you hold `money.read_all`. [DB 013 -> 040, SETTING]
108. Attachments are immutable; replacing = supersede (old row points at new); removal needs a reason and only the uploader; **a proof on a verified donation/sponsorship payment, or an approved/paid expense, can be replaced but never removed**. [DB 010, 028]
109. Private storage bucket `proofs`; upload only under your own user-id folder and only with `proof.upload`; read for active users for their own folder or any file referenced by an attachment row. [DB 019]
110. UI compresses/uploads proof via `uploadProof` honoring settings for size/mime. [UI]
111. Expense documents without a bill: allowed only with a written justification and flagged (`v_flags` "no_bill"). Overview rule 11 says a payment with no bill needs a reason and is flagged. [DB 013, 038 views]

## 7. Budgets and activities

112. Category budget lines are versioned: `set_budget_line` (perm `budget.manage`) retires the current line and inserts a new version; amount >= 0; category must be active. If setting `budget.requires_approval` is true a second person (`budget.approve`, not the creator) must approve; seed false = auto-approved. [DB 014; SETTING]
113. Budget availability = approved budget - actual paid - committed (approved but unpaid) per category (`v_budget_position`); alert threshold `alert.budget_pct` (seed 85) drives Home warnings. [DB 026; UI use-home]
114. **Activities** are admin-managed (name unique per org); each is linked to an expense category; saving a category can sync its activity (`save_expense_category`, perm `category.manage` or `lookups.manage`). [DB 037]
115. **Activity budgets per event:** volunteers (`expense.submit`) or budget managers suggest an amount (`suggest_activity_budget`, status `suggested`, approved budget stays 0); a budget manager (`budget.manage`) publishes (`publish_activity_budget`). Re-publishing an already published budget needs a mandatory reason and creates a new revision (old one retired, never reactivated); a published revision cannot be overwritten; revisions are never deleted. Not allowed for completed/cancelled events. [DB 037; UI ActivityBudgetDialog]
116. Closed events are read-only: no new donations, expenses, sponsorships, commitments or activity budget changes can reference a completed event. [DB 040 `guard_closed_event`; TEST 22]
117. Previous event's activity budgets are never copied; each event starts fresh. [DB 046; TEST 25]
118. Funds: `create_fund` (perm `fund.manage`) kinds unrestricted/restricted/contingency; a restricted fund must name its event and can be allocated or spent only for that event. Allocation (`allocate_fund`) is versioned; revising needs a reason; allocations are never deleted. [DB 023; UI plan/funds]

## 8. Events

119. Event statuses: planned, active, completed, cancelled. Create (`save_event_v2`, perm `event.manage`) always starts `planned`. [DB 022, 037]
120. **One active event at a time.** `activate_event` (perm `event.manage`, only from planned) refuses while another is active, and a unique partial index plus a lifecycle trigger back this. [DB 037, 044]
121. A closed (`completed`) event cannot be edited at all ("a closed event is read-only"). [DB 037 trigger]
122. **Closing (`finalise_event`, perm `event.close`):** only the active event; refused while any of these are open for the event: pending donations, pending expenses (submitted, pending_verification, returned), pending reimbursements, pending cash handovers (the report also lists unpaid payables and outstanding sponsor amounts, which do not block). [DB 040, 044, 046]
123. On closing, the event's commitments that are not fully collected are cancelled (reason "Event closed with the commitment uncollected"); what was received stays. They leave the fund summary. [DB 044]
124. On closing, the **closing report** is saved unchanged in `event_closing_summaries` (snapshot, general carry, restricted amount, note, who/when); it can never be edited or deleted; once carried to an event the link cannot change. [DB 046; TEST 25]
125. Closing report contents: opening Bank/Cash (balance the day before the event starts), previous carry-forward received, donations, sponsorship, direct sponsorship, direct donor payments, gross fund position, expenditure, unpaid bills, reimbursements owed, closing Bank/Cash, unutilised funds (= gross - spent), restricted part, eligible carry-forward, per-activity budget/actual/unused, unallocated spending. `event_closing_report` is readable with `event.close` or `report.read`. [DB 046]
126. **Restricted money:** restricted amount = min(max(unutilised,0), max(verified donations under a restricted commitment for the event, unspent balance of restricted funds for the event)); eligible carry-forward = max(unutilised,0) - restricted. Only the eligible part is carried as general funds. [DB 046; TEST 25]
127. **Carry-forward between events:** Bank and Cash are shared by all events, so no money moves; the eligible amount is earmarked. Activating the next event stamps the unlinked closing summary(ies) with that event; the next event's report shows it as `previous_carry_forward` (opening general funds). [DB 046]
128. The UI Edit-event dialog offers a free "Status" dropdown (planned/active/completed/cancelled) and saves it by a **direct table update**; RLS lets `event.manage` update events. This bypasses `finalise_event`'s pending-item check and closing snapshot, while the DB triggers still enforce one-active and closed-is-read-only. FLAG (section 20). [UI plan/events.tsx + DB 022 RLS]
129. Event cancel: status `cancelled` exists but no function; only via the Edit dialog's status field. [DB 022]

## 9. Years

130. Each Puja year is its own book (label unique per org). Year selector shows the current and the previous year; older years sit behind "Older years" (archive); records are not hidden from reports. [UI shell.tsx; docs]
131. Open new year, close year, set opening balance, sync carry-forward: see rules 19-23. Opening a year does not auto-create events. Reopen year is not offered. [DB 014, 030; UI]

## 10. Funds and carry-forward earmarking

132. v_fund_summary per year: opening, committed (non-cancelled pledges), collected (verified donations + verified sponsorship receipts + donor/sponsor-funded direct payments), pending, budget total, spent, closing, ledger balance. Sponsorship receipts are included since 044 (net surplus on Home follows). [DB 044]
133. `dashboard_totals` returns the fund summary and account balances to every active person; category, budget and per-year account detail require `totals.read`. [DB 044]
134. Year-over-year, cash-flow, payables, restricted-funds and event-summary views exist for reports (More section). [DB 034]

## 11. People, roles, permissions

135. **Persona** (3): Treasurer (`admin_treasurer`), Volunteer, Member/Auditor; stored on the organisation membership, not as a role. Persona is derived automatically when a role is first granted (approve/pay perms -> Treasurer; submit/record perms -> Volunteer; else Member/Auditor) and can be set by `users.manage` (`set_member_persona`). Granting later keeps the stronger persona. [DB 036, 020]
136. **A Member/Auditor persona can only ever use read-only permissions** (donor.read, donor.info_read, money.read_all, totals.read, audit.read, integrity.read, report.read, report.download, volunteer.activity_read, finance.detail_read, document.read); every write/approve permission is masked off in `has_permission` and `my_permissions`. [DB 036, 041]
137. Role = bundle of permissions; a person may hold many roles; permission comes from tables (user_roles, role_permissions), not JWT claims. A permission requires active role + active profile + active membership in the active organisation. [DB 002, 020, 036]
138. Role catalogue (12, in seed/`role-catalogue.sql`): Administrator (all perms, system admin), Donation Manager, Sponsorship Manager, Expense Manager, Direct Vendor Payment Submitter, OBO Submitter (switched off for MVP), Financial Overview Viewer, Transaction Viewer, Donor Information Viewer, Supporting Documents Viewer, Volunteer Activity Viewer, Auditor (read-only bundle; docs also call it "Reader"). Older lowercase roles (volunteer, committee, treasurer, admin) exist only for DB tests. [seed, docs]
139. Roles are predefined: the Roles screen shows permissions read-only; people get several predefined roles from People; the DB functions to create roles/change permissions still exist. A viewing role never carries an edit, approval or deletion permission. [UI roles.tsx; docs; TEST 23]
140. `totals.read` (fund totals/balances detail) is held only by Financial Overview Viewer, Auditor and Administrator; entry roles no longer carry it, so a volunteer sees their own entries and no fund balances (but does get the high-level fund summary, rule 133). [seed; docs]
141. **Primary Treasurer:** at most 3 active Treasurer-persona members per organisation; at most one active primary (unique index); primary must be Treasurer persona; the primary cannot be removed/deactivated/demoted until the designation is transferred; only the current primary can transfer it (`transfer_primary_treasurer`, reason required, target must be another active Treasurer-persona member); committee history records it. [DB 036]
142. Last-admin protections: cannot revoke the last system-admin role, disable the last admin profile, remove `users.manage` from the admin role, remove your own admin role, deactivate or disable yourself. [DB 010, 014, 020, 036]
143. Member activation/deactivation (`set_member_status`, `users.manage`, reason required) and revocation (`revoke_role`, reason). Granting a role requires an active user and active role. [DB 014, 036]
144. Invites (`invite_user`), claim on sign-in, removal with reason; a pending invite per email per org; an existing active user must be granted a role instead. [DB 018]
145. **Access requests:** a signed-in person without access can request to join an active organisation (name required; not already a member; one pending request per email per org); Treasurer-persona members are notified. `decide_access_request` (`users.manage`): approving requires at least one active role and a valid persona, creates membership + roles + committee history; rejecting requires a reason. Self-registration screens exist; "allow sign-ups" is a Supabase dashboard setting. [DB 036; UI access-request.tsx]
146. Committee history (who held which post and when) is append-only. [DB 036]
147. "View as": a read-only preview of another person's permissions; the client refuses every non-whitelisted write and storage/function call while it is on; shown only if `users.manage`, setting `ui.role_preview` = 1 and the signed-in user is the one named in `ui.role_preview_user`. Previews by persona. [UI supabase.ts, session.tsx, shell.tsx]
148. Menu items show only if the person holds one of the item's permissions (e.g. Validation: `donation.verify` or `donation.record`; Approvals: `expense.approve`; Reports: `report.read`; Admin: users/settings/lookups/policy/org manage). The server still enforces permissions. [UI nav.ts]
149. UI home persona: `expense.approve` -> manager; any submit/record perm -> contributor; else viewer. Pledge entry is shown by permission (`donor.write` or `sponsorship.record`), not persona. [UI persona.ts, quick-log.tsx]

## 12. Organisation isolation (multi-tenancy)

150. Every business table has `organisation_id` defaulting to `app.active_org()`; a restrictive RLS policy `tenant_isolation` requires `organisation_id = app.active_org()`; triggers refuse rows pointing at another organisation. Foreign keys are checked to be in the same organisation (`check_same_org`). [DB 020, 022 onward]
151. The client sends `x-organisation-id` on every request (set by the org switcher in `supabase.ts`). The database honours it only for an active member of an active organisation; a malformed or non-member header resolves to no organisation (deny). With one membership and no header, that one organisation is used. [DB 020; UI supabase.ts]
152. Creating organisations is for platform admins only (`create_organisation`, `add_platform_admin`). [DB 022]
153. Settings, lookups, roles, accounts, years, etc. are per-organisation; unique names are per organisation. [DB 020]

## 13. Reports

154. Ten agreed reports via `report_data(code, year, event?)` (perm `report.read`): income and expenditure statement (existing function), donation collection, sponsorships, expenses, activity budget vs actual, Bank and Cash, donor-wise, volunteer activity, outstanding commitments, reimbursements and payments due. Unknown code refused. Older reports (cash flow, by event, payables, restricted funds, year on year, exceptions, books integrity) are under More. [DB 046; UI reports/page.tsx]
155. Donation and donor-wise reports additionally need `donor.read`; the volunteer report needs `volunteer.activity_read`. Volunteers cannot run reports. [DB 046; TEST 25]
156. "Save as PDF" (browser print) shows only to people with `report.download` (Treasurer, Auditor). CSV export is hidden in the UI (deferred); the CSV code remains. [UI reports/page.tsx; docs]
157. Flags view (`v_flags`): no-bill payments, unbudgeted, needs-review imports, overpaid pledges, over-budget categories. [DB 038]
158. Volunteer activity (`volunteer_activity`): a person sees only their own totals unless they hold `report.read`; counts donations (recorded/validated/pending) and expenses. [DB 040]
159. Global search needs 2+ characters and runs with caller's RLS (security invoker). [DB 040]

## 14. Notifications and reminders

160. In-app notifications are rows per user; created on pending donation, pending reimbursement/D2V, returned, rejected, approved, access request/approval/rejection. [DB 029, 036, 038, 039]
161. Reminders: `send_approval_reminders` (scheduled hourly via pg_cron where available) sends one in-app "N item(s) waiting for you" per person per interval (`reminder.interval_hours`, seed 24 = daily) while `reminder.enabled`; older unread reminders are dismissed. Work counted: expenses to approve, donations to validate, reimbursements to approve, D2V to verify, disbursements, handovers, returned items, access requests. A person is never asked to act on their own entry. [DB 029, 040; TEST 22]
162. Critical notification types in setting `notifications.critical` (seed approval_reminder, returned) cannot be switched off; others can (preference per kind). A switched-off, non-critical notification is simply not written. [DB 040; UI account page]
163. Push notifications are phone-only: registration refuses any platform other than android/ios; no email. [DB 033; docs]
164. Action Centre = `my_action_items`: priority order D2V/reimbursement/expense/returned (1), donation/handover (2), disbursement (3), access request (4); flags over_budget / unplanned. [DB 040]

## 15. Row-level security and visibility

165. Default deny: RLS enabled on every table, with no default grants to anon/public; functions are `revoke ... from public, anon` then granted to `authenticated` individually. A static test fails if a created table is not covered by a grants migration. [DB 016 + all; static test no-hardcode]
166. Workflow functions are `SECURITY DEFINER`, `set search_path = ''`, call `app.require_permission(...)` (or an equivalent explicit check) first, and wrap with `app.audit_ctx`. [DB conventions; spot-checked in all workflow functions]
167. Read scope: expenses visible to requester, beneficiary, `money.read_all`, `volunteer.activity_read`, `expense.approve`, `expense.verify_d2v`; donations/pledges to creator, beneficiary, collector, `money.read_all`, `volunteer.activity_read`; profiles to self or `users.manage`/`money.read_all`/`volunteer.activity_read`. [DB 036, 038, 039]

## 16. Audit log (hash chain)

168. Every change on audited tables writes a row to `audit_log` (actor, roles, action, table, record, old/new data, changed fields, reason, request id, ip, user agent). Workflow functions label the action and reason via `audit_ctx`. [DB 009]
169. The log is hash chained: each row's SHA-256 includes the previous row's hash (first row prev = 'GENESIS'); writing takes an advisory lock so the chain is serial. `verify_audit_chain()` (perm `audit.read`) recomputes and reports the first bad row. Update, delete and truncate on the log are blocked. [DB 009]
170. `log_event` lets the app record UI events (type pattern restricted, detail <= 4000 chars). [DB 009]
171. The log must move intact to a later database (design constraint); the hash input is plain text/JSON so it can be re-verified elsewhere. [CLAUDE.md, DB 009]

## 17. Security and architecture

172. Static Next.js export, no server; origin-specific values only in `src/lib/config.ts` (URL + anon key); no secrets or service-role key in the repo; the repo is public. A static test scans for secrets. [CLAUDE.md; static test no-secrets]
173. Screens call only `src/lib/data` (reads from RLS-filtered views, writes via RPC); one Supabase client. [CLAUDE.md; UI]
174. Sign-in is email + password; phone biometric lock (WebAuthn) is a local app lock, not a server-verified login. [UI biometric.ts; docs]
175. Separate dev and prod Supabase projects; schema only as versioned SQL migrations; dev DB only so far. [CLAUDE.md]

## 18. Golden rule (nothing hard-coded)

176. Years, donor categories, payment modes, stages, accounts, expense categories, roles, permissions, thresholds, org name, currency, labels are admin-managed data; literals allowed only in `seed.sql`, test fixtures and the i18n layer. Two static tests fail CI if a migration or `src/` file contains a currency symbol/code, org/event name, payment-mode or category name, account name, a year, a time zone/locale, or a lookup resolved by name. Statuses are code; display labels come from setting `labels.status`. [static tests no-hardcode, app-hardcode; DB]
177. Business parameters live in `settings`: org name/logo, currency, locale, time zone, `approval.threshold`, `approval.required_count`, `amount.min/max`, date window flags, `expense.allow_unbudgeted`, `budget.requires_approval`, `proof.required.*`, `alert.budget_pct`, `quicklog.step/chips`, reminder settings, `notifications.critical`, `proof.max_bytes`, `proof.allowed_mime`, `labels.status`, `thank_you.template`, `ui.role_preview*`. [seed, SETTING]

## 19. Data conventions

178. Money `numeric(14,2)`; dates `date`; instants `timestamptz`; balances derived from the ledger; amounts and dates never parsed from locale text; currency symbol and number grouping come from settings. [DB + UI]
179. Tab/section state, filters and other UI preferences are client-side only. [UI]

---

## 20. Contradictions, gaps and things to confirm (docs vs code, tests vs code)

A. **Cash proof.** Docs (decisions A3, overview rule 11) and the DB say Cash donation proof is optional; the Quick Log "Receive" and Receipts forms require a file for every mode including Cash. UI is stricter than DB/docs.

B. **Overview doc is out of date on cash.** `nidhi-business-overview.md` (section 4 volunteer journey, section 3 "Validation", rule 8) still describes volunteer cash waiting for validation and the handover validating it. Migration 044 (and `docs/decisions.md` "Report-card alignment") made cash instant; handover reconcile no longer changes any donation or balance.

C. **Overview doc: Roles screen.** Overview says Admin > Roles can "create roles and choose what each can do"; decisions (Phase 2) and `roles.tsx` make it read-only/predefined. Overview also calls the read-only bundle "Reader"; decisions and seed call it "Auditor". Overview lists OBO Submitter as live; decisions say it is switched off for MVP.

D. **Overview doc "net surplus" caveat (section 8)** says the figure may exclude sponsorship; migration 044 `v_fund_summary.collected` now includes sponsorship, and Home net = collected - spent, so the caveat is resolved in code.

E. **Treasurer D2V "no evidence" path vs proof trigger.** `record_d2v_expense` allows a Treasurer D2V with no bill and no payment proof if a justification is given (test 21 passes). But trigger `expense_payments_zz_proof` (028) refuses any expense-payment insert when `proof.required.expense` is true and no bill/proof exists on the expense, and the seed sets `proof.required.expense = true`. Test fixtures set all `proof.required.%` to false (`fixtures.sql` line 69), so the tests do not exercise the production default. By code reading, with seed settings a Treasurer D2V that has only a payment proof (attached to the payment after insert) or no evidence would be rejected. Needs confirming against the seeded dev database.

F. **Event close via Edit dialog.** The UI event editor exposes a Status select and updates `events` directly; RLS allows it for `event.manage`. This can set `completed` without the pending-items check, the cancellation of uncollected commitments, or the saved closing summary (only `finalise_event` does those). One-active and closed-is-read-only are still enforced by triggers.

G. **Approval model.** Docs/decisions describe a single threshold (2,000) with 1 approver and `approve_high` held by Administrator. Code supports that plus an optional multi-step rules engine (Admin > Approval rules, `policy.manage`); seed has no rules, so `expense.approve_high` is used only if rules are created. When rules exist, a `BEFORE INSERT` trigger (`expense_apply_plan`) recomputes status/approvals on every expense insert, including reimbursement and D2V rows, which may override their intended initial status. Reimbursement approval ignores the rules engine (single approver; threshold on the parent bill).

H. **Sponsorship receipts are instant for everyone**, with no maker-checker, unlike donations (decisions "Validation" applies to donations; "Receipts post instantly" still stands for sponsorship). Overview section 3 groups "Validation" under donations only, so docs are consistent, but the v2.0 spec wording "same principle for expenses" does not extend to sponsorship.

I. **No overdraft protection** except Cash-source transfers (rule 18). Expense payments and Bank-source transfers can drive balances negative; docs mention overdraft only for Cash transfer.

J. **Sponsorship cancel** exists as a status and appears in views, but no function can set it (rule 67). Commitment (pledge) cancellation happens only on event close.

K. **Treasurer's own D2V and reimbursements.** A Treasurer-persona D2V is auto-confirmed with no second person (decision-based), so maker-checker does not apply to it; the `no_evidence_exception` flag is the only control. Docs (decisions) record this as intended.

L. **`expense_kind` default is `d2v`** for legacy rows and for any expense inserted via `submit_expense` (the volunteer "bill" path used by Quick Log, which does not set `expense_kind`); such bills therefore carry kind `d2v` while following the submitted/approval flow. Reports label it "route". Worth confirming this is intended.

M. **Closing a year blocks voids** in that year (assert_year_open on ledger_entries), and there is no UI to reopen; correcting a mistake after year-end would require DB-level reopen.

N. **Not tested by DB tests but present:** `reject_reimbursement` reason, `reconcile_cash_handover` dispute, access-request flow (tests 23/20 cover parts). Real-phone behaviour untested (per CLAUDE.md).


---

# 2. Screens, screen by screen

Order: app shell and sign-in, then the screens in the menu order, then Money/Plan/Reports, then People and Admin.


Source: read from `src/` only (no database consulted). "Perm" = permission code checked in the UI; the database enforces the real rule. Labels in quotes are exact on-screen text. `data.x` = function in `src/lib/data/*` (all merged into `data` in `src/lib/data/index.ts`). "RPC" = Supabase `rpc(...)` call; "view/table" = RLS-filtered read.

Conventions that apply everywhere
- Every screen in `src/app/(app)/*` is wrapped by `Gate` (`src/components/gate.tsx`) then `Shell`. Pages themselves mostly do NOT check permissions; the More menu and the nav hide items using `NAV[].any` in `src/components/nav.ts`. Typing the URL of a hidden screen still renders it (the database then returns no rows or refuses). Exceptions where the page itself gates are called out.
- Money is formatted from settings (`currency.code`, `number.grouping`); dates are plain `YYYY-MM-DD`; "today" is in the org time zone (setting `timezone`) via `useToday`.
- Action buttons use `useAction`: on success a toast with the success text appears and ALL queries are invalidated; on failure a red toast with the database's own message.
- Tabs honour `?tab=<id>` on first load (`useTab`).
- "Persona" in the UI (`src/lib/persona.ts`, derived only from permissions): `manager` if `expense.approve`; else `contributor` if any of `expense.submit`, `expense.d2v_submit`, `donation.record`, `sponsorship.record`; else `viewer`. (Separate from the stored persona in the DB: `admin_treasurer`, `volunteer`, `member_auditor`, labels "Treasurer", "Volunteer", "Member / Auditor", derived by `personaOfPerms` with the same rules.)

---

## App shell and navigation (`src/components/shell.tsx`, `gate.tsx`, `nav.ts`, `session.tsx`)

### Gate / boot states (`gate.tsx`)
- Status `out` (no session) or `in` with `recovery` (password-recovery link or `user_metadata.must_change_password`) redirects to `/sign-in/` (sign-in shows the "Choose a new password" step).
- Status `locked` (biometric lock on, not yet unlocked) shows the Lock screen (below).
- Not ready (`ready` = session + an org + a year + permissions loaded + settings loaded) shows Splash: Bengali wordmark "নিধি" and two skeleton blocks.
  - If `bootError` or 8 seconds pass: shows the error message (or "This is taking longer than usual. Your connection may be slow.") with buttons "Try again" (invalidates all queries) and "Reload".
  - If signed in but belongs to no organisation (`orgs.length === 0`): message "Your account is not a member of any organisation yet. Ask an admin to invite you, or request access below." with a "Sign out" link, followed by the Access request panel (see "Access request").
- `app/error.tsx`: on a chunk-load error reloads once ("A new version is available. Reloading…"); otherwise "Something went wrong on this screen." with "Try again" and "Reload".

### Lock screen (biometric app lock) (`gate.tsx` `LockScreen`, `lib/biometric.ts`)
- Shows fingerprint icon, title "Locked", hint "Use Face ID or your fingerprint to open", button "Unlock", link "Sign in with a password instead" (signs out).
- It tries to unlock automatically on mount. `s.unlock()` runs `biometric.verify()` (WebAuthn platform authenticator, user verification required, 60 s timeout). On failure shows "Could not verify. Try again."
- Lock state: stored in `localStorage` key `nidhi.biometric` (`{user, id}`); locked at startup only if enabled for the current user id. It is an app lock only: the assertion is not verified by a server (comment in code), so it does not replace the password.
- Enabled/disabled from Account (see Account).

### Header (`Header` in shell.tsx), on every screen
- Left: org logo tile (`OrgLogo`, 128 px; setting `org.logo_url`; SVG drawn as a mask in the text colour; fallback Bengali "নিধি").
- Top-right icon buttons (each 40 px):
  1. Search (magnifier), link to `/search/`, aria "Search". Always shown.
  2. Help (question mark), aria "Beginner guide", opens the Guide sheet. Always shown.
  3. Notifications bell (icon `notifications`): shown ONLY for persona `manager`. It is a link to `/approvals/` (aria "Approvals" or "Approvals, N waiting"; title "Approvals") with a red count badge of `s.pending.length` (from RPC `my_pending_work`, refetched every 60 s). It is not a notifications inbox.
  4. Theme toggle (hidden below `sm`): cycles Light, Dark, Automatic (follows phone). Stored in localStorage `nidhi.theme`.
  5. "More" (apps icon, aria "More screens and settings", title "More"): hidden except at `lg` and wider and not in phone frame; opens the More sheet. (On narrow screens More is in the bottom bar.)
- Text block: greeting "Good morning" / "Good afternoon" / "Good evening" (by browser hour: <12, <17, else) plus ", FirstName". First name = first word of `viewAs.name` when previewing, else `profiles.full_name` (`data.profile`, view/table `profiles`).
- Line with org name (setting `org.name`, falls back to org record name) and the Year selector pill (`Combo`, aria "Year").
- Subtitle by persona: manager "Finance command centre"; contributor "Committee volunteer"; viewer "Read-only transparency view".

### Year selector
- Options: the two most recent years by `start_date` plus the currently selected year; label is `<year label>` and `" (closed)"` appended if status is closed.
- If other years exist, the last option reads "Older years (N)…" which, when chosen, expands the list to all years (no year is changed by that click).
- Choosing a year calls `setYear` (stored in localStorage `nidhi.year.<orgId>`). Default year: stored one, else first year with status `open`, else first. Years come from `puja_years` (`data.years`).
- Search is disabled in the dropdown (`searchAt=99`).

### Org switcher
- Only inside the More sheet, labelled "Organisation" (dropdown), and ONLY when the person has more than one active org membership (`organisation_memberships` via `data.organisations`). Switching: stores `nidhi.org`, clears view-as and year, sets the `x-organisation-id` header, removes all cached queries except orgs.
- Org used when none chosen: stored `nidhi.org`, else first membership.

### Hero card (`Hero`), shown only on the "tab" routes: any path starting with `/home/`, `/ledger/`, `/events/`, `/approvals/` (`TABS`). On other routes a plain gradient join strip is shown instead.
- If the person has `totals.read` and totals not loaded yet: skeleton.
- No `totals.read`: shows year label, "Record a donation or submit an expense from the menu; the Treasurer validates them." (`t.band.myEntries`) and "Fund totals are shown to people with the financial overview role." (`t.band.noTotals`).
- With `totals.read`:
  - Pill "Actual money held" (if the person has `money.read_all`: "Actual money held · N to reconcile" when N unreconciled ledger entries > 0, else "Actual money held · reconciled"). Source for N: `data.unreconciled` (view `v_unreconciled_entries`).
  - Right of pill: `<currency code> • <year label>` uppercase.
  - Big number: sum of all account balances (`accounts_all_time` from RPC `dashboard_totals`), currency symbol + digits (aria "Actual money <full>").
  - Note: "Real money in your bank and cash accounts. Promises and budgets are kept apart below."
  - Per-account-type line (e.g. `bank 1,000 • cash 200`), type name with underscores turned into spaces.
- Action tiles (not for persona `viewer`; for viewer a bar "Transparency view · verified committee ledger" with chip "Read only"):
  - Receive (contributor label "Cash in"), needs `donation.record`: opens Quick Log on type `receive`.
  - Expense (contributor label "Log bill"), needs `expense.submit`: opens Quick Log on `expense`.
  - Pledge, needs any of `sponsorship.record` or `donor.write`: opens Quick Log on `pledge`.
  - Link tile to `/ledger/`: "Analytics & Ledger" (contributor: "View ledger").
- This is the ONLY place the Quick Log opens from, besides the Home "Submit a bill" button (no floating button; the commit log says the Quick Log button was removed).

### Desktop tabs (`DesktopNav`), shown when not phone frame and at `lg`+ (sticky under the hero)
- Tabs (`TABS`): "Home" `/home/`, "Money In & Out" `/ledger/`, "Events & Funds" `/events/`, "Approvals" `/approvals/` (only with perm `expense.approve`, with a count badge from `s.pending.length`). Active tab by path prefix.

### Bottom bar (`BottomNav`), shown below `lg` (or always inside the phone frame)
- Same four tabs (same Approvals gating and badge) with icons home / donut_small / festival / verified_user, plus a fifth "More" (apps icon) that opens the More sheet.

### More sheet (`MenuSheet`, title "More")
- Grid of all `NAV` items the person can see, excluding the four tab destinations. An item shows if it has no `any` list or the person holds at least one listed perm. Full list with required perms (any-of):
  - "Home" `/home/`: none (but it is a tab so excluded here)
  - "Action Centre" `/actions/`: none
  - "My Activity" `/activity/`: `donation.record`, `expense.submit`, `report.read`
  - "Validation" `/validation/`: `donation.verify`, `donation.record`
  - "Receipts" `/receipts/`: `donor.read`, `donation.record`, `sponsorship.record`, `money.read_all`
  - "Expenses" `/expenses/`: `expense.submit`, `money.read_all`, `expense.d2v_submit`, `expense.approve`, `expense.pay`, `expense.verify_d2v`
  - "Approvals" `/approvals/`: `expense.approve` (it is a tab, so excluded from the grid)
  - "Money" `/money/`: `money.read_all`, `account.transfer`
  - "Plan" `/plan/`: `budget.manage`, `event.manage`, `fund.manage`, `money.read_all`
  - "Documents" `/documents/`: `money.read_all`, `proof.upload`, `document.read`
  - "Reports" `/reports/`: `report.read`
  - "People" `/people/`: `users.manage`, `report.read`
  - "Admin" `/admin/`: `users.manage`, `settings.manage`, `lookups.manage`, `policy.manage`, `org.manage`
  - "Account" `/account/`: none
  - `NAV` also defines `badge: 'approvals'` on Approvals (unused in the sheet). `Search`, `Claims` and `Events`/`Ledger` have no NAV entry (Search is reached from the header; `/ledger/` and `/events/` only as tabs).
- Below the grid: "Organisation" switcher (only if >1 org), "Appearance" with the Light/Dark/Automatic picker, a static note "The screens above keep their earlier design until the next phases of the redesign." (visible text, looks like a leftover), and button "Sign out".

### Beginner guide sheet (`guide.tsx`), title "How Nidhi works"
- Opened by the header help button or Home's "What do these mean?".
- Heading "How <org name> tracks its money" / "Simple rules for anyone who is not an accountant"; four cards using the org's own figures (from the same dashboard queries as Home): "1. Actual money" (cash), "2. Event budgets" (static), "3. Promises and bills" (`pledgeDue + sponsorDue` promised still to come; `due` owed to vendors), "4. Cash advances" (static). Button "Got it".
- Note: the figures come from queries that only run when the person holds the matching perms (see Home data), so a person without them may see zero amounts.

### View-as banner and preview bar (developer preview)
- Condition (`canViewAs`): perm `users.manage` AND setting `ui.role_preview` = 1 AND setting `ui.role_preview_user` = the signed-in user id. Otherwise none of this exists.
- Preview bar at the very top (`PreviewBar`): label "View" and a dropdown (aria "View as") with options "Me · Desktop view" (hint "Your own view"), "<Persona> · Desktop view" (hint "Read only, as <name>"), "Me · Mobile app (390 px)" (hint "Phone-sized frame"), "<Persona> · Mobile app (390 px)". One entry per persona (Treasurer, Volunteer, Member / Auditor), using the first active other person who has it (`data.viewAsCandidates`). The mobile option draws the phone frame (`nidhi.phoneframe` in localStorage), including a fake status bar with clock, "PWA" chip and online/offline icon.
- Banner (`ViewAsBanner`, sticky amber bar): "Viewing as <name> (<Persona label>) · read only" with an "Exit" button.
- While active: permissions (`can`/`canAny`) come from the previewed user; all non-whitelisted writes are blocked client-side with 403 message "You are viewing as another user (read only). Exit that view to make changes." (allowed RPCs include `my_permissions`, `my_pending_work`, `my_persona`, `my_action_items`, `volunteer_activity`, `global_search`, `dashboard_totals`, `cash_flow`, `year_on_year`, `balance_sheet`, `income_expenditure`, `org_members_directory`, `list_joinable_organisations`, `my_access_requests`, `find_duplicate_expenses`, `event_closing_summary`, `suggest_matches`, `verify_audit_chain`, `log_event`). Starting and stopping is logged via `data.logViewAs('view_as.start' | 'view_as.stop', userId)`. Stored in sessionStorage `nidhi.viewas`; cleared on org switch and sign-out.
- A second entry point, "View as another user" card, is on the Account page (see Account).

### PWA install and updates (`pwa.tsx`)
- Install prompt is captured (`beforeinstallprompt`); install button lives only on Account ("Install the app" row). No banner elsewhere.
- Service worker registered at `<base>/sw.js` only in production. When a new worker is waiting, a fixed bar appears: "A new version is ready" with button "Update" (sends `SKIP_WAITING` and reloads; fallback reload after 2.5 s). Re-checks for updates when the tab becomes visible; Account has "Check for updates".
- `installed` = display-mode standalone or iOS `navigator.standalone`.

### Notifications bell component (`bell.tsx`)
- `Bell_` (modal "Notifications", "Nothing new.", "Mark all as read", calls `data.notices` / `data.markRead`) is defined but not imported anywhere in `src/` (dead code). The visible header bell is the Approvals shortcut described above.

### Quick Log sheet
- See the "Quick Log" section below.

---

## Sign-in (`/sign-in/`, `src/app/(auth)/sign-in/page.tsx`)
- Route group `(auth)`: no Shell. If the session is `in` or `locked` and not in recovery, it redirects to `/home/`.
- Header: "নিধি" and "Nidhi".
### Sign in mode (default)
- Field "Email" (type email; zod `email()` format required).
- Field "Password" (zod `min(1)`, required).
- Button "Sign in": `supabase.auth.signInWithPassword`. Any error is shown in red under the fields (the Supabase message). The form has `noValidate`; field-level zod errors are not rendered (only the submit is blocked).
- Link "Forgot password?" switches to reset mode.
### Reset mode
- Only the Email field. Button "Send reset link": `supabase.auth.resetPasswordForEmail(email, redirectTo = origin + base path + '/sign-in/')`. Success message "Check your email for the link"; error shows the Supabase message.
- Link text becomes "Sign in" to switch back.
### New password step (`NewPassword`)
- Shown when the session is in recovery: either the Supabase `PASSWORD_RECOVERY` event (reset email link) OR `user_metadata.must_change_password` true (invited person with a temporary password).
- Title "Choose a new password"; single password input (aria "Password", autocomplete new-password); zod `min(8)`; error text "At least 8 characters".
- Button "Save password": `supabase.auth.updateUser({password, data:{must_change_password:false}})`; on success hard-navigates to `<base>/home/`; on error shows message.
- No confirm-password field, no sign-out link on this step.
- There is no self-service sign-up on this page; new people are invited by an admin (invite message template exists in `i18n.invite.message`: Bengali + English text with app URL, email, temporary password) or use "Access request".

## Access request (`components/access-request.tsx`, rendered inside the Splash)
- Appears only for a signed-in person with zero org memberships (see Gate). Not a route.
- Card "Join an organisation" / "Ask the committee to let you in".
- Fields: "Organisation" (dropdown "Choose"; options from RPC `list_joinable_organisations` via `data.joinableOrgs`; required to enable the button), "Your name" (required, trimmed non-empty), "A note for the committee" (optional textarea).
- Button "Send request" (disabled while busy or without org/name): RPC `request_organisation_access(p_org_id, p_full_name, p_note)` via `data.requestAccess`. Success text "Request sent" (green); failure shows the database message (red) or "Failed".
- List "Your requests" (RPC `my_access_requests`): `<org name>: **<status>** (<decision reason>)`.
- Admin side (People > Access requests, `data.accessRequests`/`decideAccessRequest`) is outside this part.

---

## Home (`/home/`, `src/app/(app)/home/page.tsx`, `components/home/*`)
Visible to everyone signed in (no NAV perm). It is a "tab" route, so the Hero card (above) sits at the top. Data hook `useHome` (`components/home/use-home.ts`, shared through `FinanceProvider`; only fetched while on a tab route). Each query runs only if the person has the stated perm (`full` = `money.read_all`, `rep` = `report.read`, `mine` = any of `expense.submit`, `donation.record`, `expense.approve`):
- `totals` RPC `dashboard_totals(year)`: always (detail limited by the DB).
- `cash_flow` RPC (rep); `payables` view `v_payables` due>0 (full); `missing` view `v_missing_receipts` (full); `advances` view `v_advance_status` (full or mine); `unreconciled` view `v_unreconciled_entries` (full); `v_event_summary` (full or rep); `year_on_year` RPC (rep); `v_budget_position` (full or rep); `expenses` table (full or mine); `expense_classification` (full or mine); `v_pledge_status`, `v_sponsorship_status`, `donation_payments`, `sponsorship_payments`, recent `expense_payments` (limit 15), `account_transfers`, `v_flags` (all full only).

### Case: person lacks `totals.read`
- Replaces the page with a card: heading = org name, "Your entries for this year.", the "My activity" stat row (below) and buttons "My Activity" (link `/activity/`) and, if holding `expense.submit` or `expense.d2v_submit`, "Claims" (link `/expenses/?tab=reimbursements`).
### While `dashboard_totals` loads: three skeleton blocks.

### "Share" button (all with totals)
- Top right, "Share" (shows "…" while working). Renders the page content to a PNG (`html-to-image`, loaded on tap, elements marked `data-no-capture` excluded), shares via the phone share sheet (file `<org>-<year>-<today>.png`), else downloads it (toast "Picture saved to your downloads"). Errors: toast "Could not share".

### Persona band (`persona-band.tsx`), top of the page for everyone
- Data: RPC `my_persona` (stored persona, `designation`, `is_primary_treasurer`) and RPC `my_action_items(year)` (count N, refetched on window focus, staleTime 30 s). While viewing-as: persona taken from previewed perms, N forced to 0, designation hidden.
- Title: "Treasurer view" (`admin_treasurer`) / "Volunteer view" (`volunteer`) / "Read-only view" (`member_auditor`), plus " • <designation>" if set.
- Subtitle: read-only: "You can see everything but cannot change anything."; volunteer: "Record a donation or submit an expense from the menu; the Treasurer validates them."; treasurer: "N waiting for you".
- Button "Open Action Centre" (+ " (N)" when N>0), link `/actions/`; hidden for read-only persona. Band is hidden until persona loads.

### Viewer-only banner (UI persona `viewer`)
- "Verified transparency summary" / "You can see how the community's money is held and used. Nothing here can be changed."

### Contributor cash-advance card (UI persona `contributor` AND the person holds at least one advance, `holder_id` = me)
- Needs the `advances` query (requires `money.read_all` or `mine` perms).
- "Cash advance from the treasurer" / "Money handed to you upfront, so you never pay from your own pocket."; chip "N% settled" = (spent+returned)/issued.
- Three boxes: "Given upfront" (sum issued), "Bills and returns" (sum spent + returned), "Cash left with you" (sum remaining). Progress bar "Advance settled".
- Button "Submit a bill" (needs `expense.submit`): opens Quick Log on Expense.

### Manager "Needs your attention" panel (persona `manager` and (attention items or waiting expenses))
- "Waiting" rows: up to 3 expenses where `status = 'submitted'`, requested by someone else, and whose id is in `my_pending_work`. Each shows description, doc no and bill date (link to `/expenses/view/?id=`), amount, and an inline "Approve" button -> `data.approve` (RPC `approve_expense`), toast "Approved", refreshes all queries.
- Attention list (rows link to the target; dot colour = severity), built in `useHome`:
  - "N expense(s) waiting for your approval" (needs `expense.approve` and pending>0; hidden here if the waiting rows already show) -> `/approvals/`
  - "N bill(s) still to pay" with amount (sum due) -> `/expenses/`
  - "N payment(s) without a bill" with amount paid (from `v_missing_receipts`) -> `/expenses/`
  - "N advance(s) not settled" with remaining amount -> `/money/?tab=advances`
  - "N entries to reconcile" -> `/money/?tab=bank`
  - "Promised money still to collect" with amount (pledge balance due + sponsor outstanding) -> `/receipts/?tab=promises`
  - (Items depend on the same perm-gated queries; empty lists mean the item is absent.)

### Key figures (three KPI cards, all link-cards)
- "Income received" (`fund.collected` from totals): chip "+N% vs <previous year label>" (only when the previous year income > 0, from `year_on_year`, i.e. `report.read`), foot "Donations and sponsorships received", link `/ledger/`.
- "Total spent" (`fund.spent`): chip "N% unplanned" (unplanned share of billed amounts excluding rejected/cancelled/draft expenses, using `expense_classification.is_planned === false`), foot "Planned X • Unplanned Y", link `/ledger/`.
- "Event budget left": `max(0, cap - used)` where cap = sum of event `allocated` (`v_event_summary`), else `fund.budget_total`; used = events `spent + committed`, else `fund.spent + fund.committed`; chip "N% used", progress bar "Event budget used", foot "Of X planned" or "No budget set yet"; link `/events/`.

### "Fund health in four lines" panel
- Link "What do these mean?" opens the Guide.
- Boxes: "Actual money held" (sum of account balances; note "Bank and cash in hand"), "Net surplus" (collected - spent, sign shown; note "Received minus spent"; red if negative), "Expected promises" (pledge balance due + sponsorship outstanding; note "Promised, not yet received"), "Unpaid bills" (sum due from `v_payables`; note "Vendor dues to clear").

### "Alerts (N)" panel (persona `manager` only, when any alerts) subtitle "Based on your own budgets and records"
- Sorted Critical, Warning, Notice (labels). Built from:
  - Overall budget: if setting `alert.budget_pct` is a number and spent/budget_total >= it: "The budget is N% used." (Critical if spent > budget else Warning) -> `/plan/?tab=budget`
  - Per category (`v_budget_position`): "<category> is N% of its budget." (used = actual + committed) -> `/plan/?tab=budget`
  - Per event: "<event> has used N% of its allocation." -> `/reports/?tab=events`
  - Flags (`v_flags`, grouped by flag code): "N expense(s): <flag with spaces>." (Warning) -> `/expenses/`
  - "N ledger entries are not matched to a bank statement." (Notice) -> `/money/?tab=bank`
  - "Spending is already above all of <previous year> (N% more)." (Notice, from `year_on_year`) -> `/reports/?tab=yoy`
  - Thresholds depend on setting `alert.budget_pct`; if unset (null) the budget and event alerts are omitted.

### "My submitted bills" panel (persona `contributor` with at least one own expense)
- Up to 5 expenses with `requested_by` = me: description, doc no, bill date, amount, status pill (label from setting `labels.status`, else status with underscores as spaces). Each row links to `/expenses/view/?id=`.

### "Recent financial activity" panel, subtitle "Latest money in and out", button "See full ledger" -> `/ledger/`
- Merged feed of donations (`+`, "Received"), sponsor payments (`+`), expense payments (`−`, "Paid"), account transfers ("Transfer", no sign), newest 10 by date, first 6 shown. Row: icon, title (donor/sponsor name, expense description, or "From → To"), `<Received|Paid|Transfer> · date · sub`, plus ` · <status>` unless status is verified/posted/paid. Rows link: donation -> `/receipts/`, sponsor -> `/receipts/?tab=sponsors`, payment -> `/expenses/view/?id=`, transfer -> `/money/`.
- Empty: "Nothing recorded yet."
- Since the feed queries need `money.read_all`, contributors/viewers without it will normally see the empty message.

### "My activity" stat row (`MyActivityCard`), shown only in the no-`totals.read` case of Home
- RPC `volunteer_activity(year)`; finds my row; hidden if none. Boxes: "Donations recorded" `N • amount`, "Validated" N, "Waiting for validation" N, "Expenses submitted" `N • amount`.

### Dead / unused on Home
- `components/charts*.tsx`, `m3/charts.tsx`: not used by Home (Home has no charts; "cash flow" query `flow` is fetched for `report.read` but not displayed on Home).

---

## Action Centre (`/actions/`, `app/(app)/actions/page.tsx`)
- Perm: none (in NAV for everyone; More menu "Action Centre"). Title "Action Centre", sub "Everything waiting for you, most important first".
- Data: RPC `my_action_items(p_year_id)` via `data.actionItems`, refetched every 60 s. The database decides what a person sees.
- Each item is a card: pill with kind label (amber "warn" if `priority === 1`, else neutral), optional pill "Over budget" (flag `over_budget`, red) or "Unplanned" (flag `unplanned`, amber), title, `<doc_no> • <since date>`, amount (if present), and link "Open".
- Kind labels: `expense` "Expense to approve", `d2v` "Direct-to-vendor to verify", `reimbursement` "Reimbursement to approve", `returned` "Returned to you", `donation` "Donation to validate", `handover` "Cash handover to reconcile", `disbursement` "Payment to make" (unknown kinds show the raw code).
- "Open" targets: expense/d2v/returned/reimbursement -> `/expenses/view/?id=<subject_id>`; donation/handover -> `/receipts/` (note: not `/validation/`); everything else (e.g. disbursement) -> `/expenses/`.
- States: loading skeleton; error box; empty "All caught up" / "Nothing needs your attention."

## My Activity (`/activity/`, `app/(app)/activity/page.tsx`)
- NAV perm (any): `donation.record`, `expense.submit`, `report.read`. Title "My Activity", sub "What you have recorded this year".
- Data: RPC `volunteer_activity(p_year_id, p_user_id=null)` via `data.volunteerActivity`. Comment says a volunteer sees only their own row and people with report access see everyone (decided by the database).
- One card per row (2 columns on large screens). Card title: "My Activity" for my own row, else the member name (from `profiles`) or "Volunteers" if unknown. Four stats: "Donations recorded" (`count • amount`), "Validated" (count), "Waiting for validation" (count), "Expenses submitted" (`count • amount`).
- States: skeleton, error box, empty "Nothing recorded yet".

---

## Validation (`/validation/`, `app/(app)/validation/page.tsx`)
- NAV perm (any): `donation.verify`, `donation.record`. Title "Validation", sub "Donations wait here until the Treasurer validates them. They do not count in balances before that."
- Tabs: "Donations" and "Cash handover" (`?tab=donations|handover`).
- Note: the sub-title says donations wait for validation, while the Receipts forms say a donation "is posted ... as soon as you save" (and CLAUDE.md says receipts post instantly). The UI text conflicts; this screen only lists rows whose status is `pending_verification`. I cannot tell from the UI alone which is current.

### Tab "Donations"
- Gated in the page: needs `donation.verify`; otherwise shows Empty title "Only the Treasurer validates donations."
- Data: `data.pendingDonations(year)` = table `donation_payments` where `status = 'pending_verification'` ordered by `received_on`.
- Top buttons: "Validate selected (N)" (quiet; disabled with none selected) -> `data.verifyDonations(year, ids)` RPC `verify_donations(p_year_id, p_payment_ids)`; "Validate all" -> same RPC with ids null (validates every pending donation in the year, with no confirmation dialog). Success toast "Validated".
- Row: checkbox (aria = doc no), donor name, `doc_no • received date • payment mode • txn ref`, amount, button "Validate" -> RPC `verify_donation(p_payment_id)`, button "Reject" (red) -> dialog "Reject this donation" with required "Reason" textarea (error "A reason is required"), confirm button "Reject" -> RPC `reject_donation(p_payment_id, p_reason)`; toast "Rejected".
- States: skeleton, error box, empty "Nothing to validate".

### Tab "Cash handover" (visible to anyone who can open the screen; no tab-level perm check)
- Section "Cash you collected and have not handed over": `data.unhandedCash(year)` = view `v_unhanded_cash_donations`. A row is shown if `collector_id` is me OR the person has `donation.verify` (Treasurer sees all). Row: checkbox, donor name, `doc_no • received date`, amount. Empty: "No cash waiting to be handed over".
- Form below the list: "Handover date" (date, defaults to today in org tz), "What was it for" (text; this is the notes field, label reused from `claims.description`), `Total: <sum of selected>`, button "Hand over selected cash" (disabled with none selected) -> `data.submitHandover` RPC `submit_cash_handover(p_year_id, p_donation_payment_ids, p_handover_date, p_notes)`; toast "Handover submitted".
- Section "Handovers to reconcile": shown only to people with `donation.verify` or `expense.pay`; list of handovers with status `pending` (`cash_handovers`): collector name, date and notes, total, pill (raw status "pending"), buttons "Accept" -> RPC `reconcile_cash_handover(p_handover_id, p_accept=true)` toast "Handover reconciled"; "Dispute" (red) -> dialog "Dispute this handover" with required Reason -> same RPC with `p_accept=false`, `p_reason`. Empty: "No handovers waiting".

---

## Receipts (`/receipts/`, `app/(app)/receipts/page.tsx`)
- NAV perm (any): `donor.read`, `donation.record`, `sponsorship.record`, `money.read_all`. Title "Receipts", sub = year label.
- Header buttons (links): "Donation" (needs `donation.record`) -> `/receipts/new/`; "Sponsor payment" (needs `sponsorship.record`) -> `/receipts/sponsor-payment/`; "Record a vendor payment" (needs `sponsorship.record`) -> `/receipts/vendor-sponsorship/`.
- Stat strip: "Received this year" (sum of verified donations + verified sponsor payments, green), "Promised by donors" (sum `committed_amount` of `v_pledge_status`), "Sponsors outstanding" (sum `outstanding` of `v_sponsorship_status`, amber).
- Tabs: "Donations", "Donor promises", "Sponsors", "Donors" (`?tab=donations|promises|sponsors|donors`). A search box ("Search") shows on the first three tabs.
- Data: `donation_payments` (+ `pledges(donor_id)`), `v_pledge_status`, `v_sponsorship_status`, `sponsorship_payments`, and receipt proofs from `attachments` (`data.receiptProofs`).

### Tab "Donations"
- Search matches doc no, donor name, txn ref. Row: donor name; `doc_no · received date · mode · txn ref`; amount; link "Proof" (opens a signed URL of the attachment, 5 min, new tab) if a proof exists; status pill (label from `labels.status`); red link "Void" only when `status === 'verified'` and perm `donation.void`.
- Void: dialog "Void this donation" (Reason required), confirm "Void donation" -> RPC `void_donation(p_payment_id, p_reason)`; toast "Donation voided".
- Empty: "No donations yet". Skeleton / error box.

### Tab "Donor promises"
- Search matches donor name. Row (button; clickable only with `donor.write`, opens "Donor's promise" dialog for that donor): donor name; "Promised X · received Y" plus " (incl. Z paid to vendors)" when `via_donor_payment` > 0; right side: balance due (if negative, shown as `+X` in amber = overpaid) and status pill.
- Button "Set promise" (needs `donor.write`), opens the same dialog empty.
- Dialog "Donor's promise": Donor picker (required), "Promised for the year" (amount; hint "Replaces the earlier promise; payments are not affected"; must parse as positive decimal with max 2 decimals), "Category" (dropdown, placeholder "Keep current"; active donor categories). Buttons "Cancel", "Save" (disabled unless donor and valid amount) -> `data.setPledge` RPC `set_pledge(p_year_id, p_donor_id, p_committed, p_category_id)`; toast "Promise saved".
- Empty: "No promises yet" with hint "Set what a donor has promised, then record each payment against it."

### Tab "Sponsors"
- Buttons next to search (need `sponsorship.record`): "Sponsors" (quiet; opens the sponsor manager modal) and "New sponsorship".
- Card per sponsorship: sponsor name; `<event name | "General"> · promised X`; status pill; stat boxes "Paid to us", "Paid to vendors", "Outstanding"; link "Record a payment →" (needs `sponsorship.record`) -> `/receipts/sponsor-payment/?sponsorship=<id>`; list of that sponsorship's payments: `doc_no · date · mode`, amount, "Proof" link, status pill, red "Void" (verified rows, perm `sponsorship.void`).
- Void: dialog "Void this payment" (Reason), confirm "Void payment" -> RPC `void_sponsorship_payment(p_id, p_reason)`; toast "Payment voided".
- Dialog "New sponsorship": Sponsor picker (required; plus button "Add a new sponsor" if `sponsorship.record`, which opens "New sponsor" modal with "Name" and "Add sponsor", calls `data.saveSponsor`), "Package" (dropdown, placeholder "None"; choosing one fills "Amount promised" from the package default if the amount is empty), "Amount promised" (required, valid amount), "Event" (dropdown "General"; events of the selected year), "Benefits" (textarea). Buttons "Cancel", "Create" (disabled unless sponsor and valid amount) -> `data.createSponsorship` RPC `create_sponsorship(p_year_id, p_sponsor_id, p_committed, p_package_id, p_event_id, p_benefits)`; toast "Sponsorship created".
- Sponsor manager modal "Sponsors" (`EntityManager`): button "Add"; list with name (struck through if inactive), contact/phone/email, "Edit"; dialog "Add"/"Edit": "Name" (required), "Contact person", "Phone", "Email", "Notes", checkbox "Show in lists"; "Cancel"/"Save" -> `data.saveSponsor` (direct table insert/update on `sponsors`, RLS enforced); toast "Saved". (The same `EntityManager` with kind vendor has only Name, Phone, Show in lists; it is used elsewhere.)
- Empty: "No sponsorships yet".

### Tab "Donors" (`DonorDirectory`)
- No perm check for the tab; contact details visible only to those who can read donors (per code comment, enforced by the database).
- Search "Search donors"; button "New donor" (needs `donor.write`).
- Row: name (struck through if inactive), `Block X · Flat Y · phone` (or "No details"), category pill, "Edit" (needs `donor.write`). Clicking the name opens the history modal.
- Dialog "New donor"/"Edit donor": "Name" (required), "Block", "Flat", "Phone", "Email", "Category" (placeholder "None"), checkbox "Show in lists"; "Cancel"/"Save" -> `data.saveDonor` (insert/update on `donors`); toast "Donor saved".
- History modal (title = donor name): "Total given across all years: X" (verified payments only), pills "<year>: promised X", list of payments `date · year · mode doc_no` with amount and status pill, or "No payments yet." Data `data.donorHistory` (tables `donation_payments`, `pledges`).
- Empty: "No donors found".

## Record a donation (`/receipts/new/`)
- Page-level gate: without `donation.record` shows title "Record a donation" with "You do not have permission to record donations." Back link "← Receipts". Title "Record a donation", sub "<year label>. It is posted to the cash book as soon as you save."
- Left card: Donor (required "Choose a donor"; "Add a new donor" plus button for `donor.write`, opening "New donor" modal: "Name" required, "Block", "Flat", "Phone (optional)", "Category", button "Add donor"); info line when the donor has a promise: "Promised X · received Y · still due Z"; "Amount received" (required; message "Enter an amount like 500 or 500.50"; regex `^\d+(\.\d{1,2})?$`, > 0); "Paid by" (required, "Choose how it was paid"; active payment modes); "Reference (required)" or "Reference (optional)" depending on the mode flag `requires_txn_ref`; "Date received" (required, defaults to today).
- Right card: Proof picker "Proof (required)" ("Take a photo or choose a file"; type/size limits from settings `proof.allowed_mime` and `proof.max_bytes`, messages "Too large: limit is N KB" / "Use a photo (JPEG, PNG, WebP) or a PDF"; "Proof type" dropdown only when more than one active proof kind), "Promised total (optional)" (shown only if the donor has no promise yet; hint "Sets what this donor has promised for the year"), "Category" (placeholder "Keep current"), "Notes".
- Submit "Record donation" ("Saving…"): requires a file (toast "Add the proof (photo or file) first"); requires reference if the mode requires it (error "This payment type needs a reference"); uploads to private storage bucket `proofs` (`<userId>/<uuid>.<ext>`, SHA-256 recorded), then RPC `record_donation(p_year_id, p_donor_id, p_amount, p_mode_id, p_received_on, p_txn_ref, p_committed, p_category_id, p_notes, p_proof)`; toast "Donation recorded" and navigates to `/receipts/`.

## Record a sponsor payment (`/receipts/sponsor-payment/`)
- Page gate: without `sponsorship.record`: title "Record a sponsor payment", sub "You do not have permission." Title "Record a sponsor payment", sub "Part payments are normal. It is posted as soon as you save." Optional `?sponsorship=<id>` preselects.
- Fields: "Sponsorship" (required "Choose the sponsorship"; options `Sponsor · promised amount`), info line "Promised X · received Y · outstanding Z", "Amount received" (required, same amount rule), "Paid by" (required), "Reference (required|optional)", "Date received" (default today), "Proof (required)", "Notes".
- Submit "Record payment": same proof/reference checks as above; RPC `record_sponsorship_payment(p_sponsorship_id, p_amount, p_mode_id, p_received_on, p_txn_ref, p_notes, p_proof)`; toast "Sponsor payment recorded"; navigates to `/receipts/?tab=sponsors`.

## Sponsor paid a vendor directly (`/receipts/vendor-sponsorship/`)
- Page gate: without `sponsorship.record`: title "Sponsor paid a vendor directly", sub "You do not have permission." Title "Sponsor paid a vendor directly", sub "The sponsor paid our vendor; no money passes through our accounts. It still counts toward their commitment." Back link "← Back".
- Fields: "Sponsorship" (options `Sponsor (X outstanding)`), "Vendor" (placeholder "None"; active vendors), "Or the vendor name, if not in the list", "Amount paid", "Paid on" (default today), "Reference", "Notes". No proof upload on this form.
- Button "Record": validation in code: sponsorship required, amount valid, and either a vendor or a vendor name; otherwise toast "Choose the sponsorship, the vendor and an amount". RPC `record_vendor_sponsorship(p_sponsorship_id, p_amount, p_paid_on, p_vendor_id, p_vendor_name, p_txn_ref, p_notes)`; toast "Recorded"; navigates to `/receipts/`.

---

## Search (`/search/`, `app/(app)/search/page.tsx`)
- Reached only from the header magnifier (no NAV entry; no perm check). Title "Search" with a close (X) button (aria "Close search"): goes back in history if possible, else `/home/`.
- Input (autofocus, placeholder "Donor, bill number, receipt or reference"), 300 ms debounce; fewer than 2 characters shows "Type at least two characters".
- Data: RPC `global_search(p_query, p_year_id)` (scoped to the selected year; DB decides what the person may find).
- Result card: kind label (Donor / Expense / Donation / Sponsor / Vendor), label, detail, amount. Link targets: expense -> `/expenses/view/?id=`; donor and donation -> `/receipts/`; every other kind (sponsor, vendor) -> `/home/`.
- States: error box; "No matches".

---

## Documents (`/documents/`, `app/(app)/documents/page.tsx`)
- NAV perm (any): `money.read_all`, `proof.upload`, `document.read`. Title "Documents", sub "Every bill and proof, with the record it belongs to. Files are private and open through a short-lived link."
- Data: `data.documents` = table `attachments` where `removed_at is null`, newest first, limited to 500 rows, joined to expenses, donation payments, sponsorship payments and expense payments.
- Tabs with counts: "All (n)", "Bills (n)" (attached to an expense), "Payment proofs (n)" (attached to an expense payment), "Donations (n)", "Sponsors (n)". Search "Search by file, record or type" matches file name, linked record label and proof type name.
- Row: icon (image or file), file name, link to the record (`<doc no> · <description>`, `<doc no> payment · ...`, `Donation <doc no>`, `Sponsor payment <doc no>`) with upload date, uploader name and size (KB/MB), proof-type pill, button "Open" (signed URL valid 300 s, opened in a new tab; failure toast "Could not open the file").
- Link targets: expense `/expenses/view/?id=`; donation `/receipts/`; sponsor payment `/receipts/?tab=sponsors`.
- Empty "No documents here". No upload or delete action on this screen.

---

## Account (`/account/`, `app/(app)/account/page.tsx`)
- Perm: none (always in More). Title "Account", sub = signed-in email.
### Card "This phone"
- "Appearance": Light / Dark / Automatic radio buttons.
- "Face ID / fingerprint": text "Ask your phone to verify you when the app opens" if the device supports a platform authenticator, else "Not available on this device"; button "Turn on" (WebAuthn credential create; failure text shown in red e.g. "Biometric setup was cancelled") or "Turn off" (removes localStorage key). Only shown when supported.
- "Install the app": "Installed" or "Add it to your home screen"; button "Install" only when the browser offered an install prompt.
- "Phone notifications": status text by `pushState`: "Not available yet on this device" (unavailable: not a phone, no push support, or `CONFIG.VAPID_PUBLIC_KEY` empty, which it currently is in `src/lib/config.ts`, so this is always the status), "Install the app first (phones only)", "Get approval reminders on this phone" (button "Turn on" -> browser permission then `data.registerPush` RPC `register_push_subscription`), "On for this phone", "Blocked in your phone settings". Phones (Android/iOS) only.
- "Version 3.0.0" (`CONFIG.APP_VERSION`) with link "Check for updates".
### Card "Notifications" (`NotificationPrefs`)
- Sub "Choose which reminders you get. Required ones cannot be switched off." Rows from the i18n kinds: "Approval reminders" (`approval_reminder`), "Items returned to you" (`returned`); checkbox on by default; kinds listed in setting `notifications.critical` show "Required" and the checkbox is disabled and checked. Toggle -> RPC `set_notification_preference(p_kind, p_enabled)`; reads from table `notification_preferences`. Shown to everyone regardless of perms.
### Card "View as another user" (`ViewAsPicker`)
- Only for the developer-preview person (`canViewAs`, see shell). Description "See the screens and buttons that person gets. You stay signed in as yourself, so this is read only: nothing can be saved. To try a role end to end, sign in as that user." Search "Search people or roles"; list of other active people (name, persona label and email) with "View as" button; "Loading…" / "No one else to view as."
### Bottom
- Button "Sign out".
- Not on this page: change password, profile editing, language, org switch, delete account (none exist in the code of this page).

---

## Quick Log (`components/quick-log.tsx`, sheet "Quick financial log")
- Opened from the Hero tiles and Home's "Submit a bill" only. Content is not fetched until first opened. A sheet on mobile; a centred dialog on wide screens. Header: "Cancel" | "Quick financial log" | "Save" ("Saving…"). Closing resets the form after 300 ms.
- Type switch (segmented, "Entry type"), only types the person may use: "Receive" (`donation.record`; contributor label "Cash receipt"), "Expense" (`expense.submit`; contributor label "Log expense"), "Pledge" (any of `sponsorship.record`, `donor.write`). If none: "You do not have permission to record anything." The initial type = tile tapped, else the first available.
- Amount box (caption "Bill amount" / "Amount received" / "Amount promised"): currency symbol + decimal input (placeholder 0), optional minus/plus step buttons (setting `quicklog.step`) and preset chips (setting `quicklog.chips`). Required, must match the amount rule ("Enter an amount like 500 or 500.50").
### Type "Expense"
- Branching on role:
  - Volunteer (no `expense.approve`): always names a vendor; saves via `data.submitExpense` (RPC `submit_expense`), then `data.attachProof` (RPC `attach_proof`), then `data.classify` (RPC `classify_expense`, planned/unplanned, event). Toast "<amount> expense submitted" with an Undo action that calls `data.cancel` (RPC `cancel_expense`, reason "Undone straight after submitting"). Bill date = today.
  - Volunteer or Treasurer with the "Paid directly..." switch on (needs `expense.d2v_submit`): `data.recordD2v` (RPC `record_d2v_expense`, bill amount = pay amount, same proof as bill and payment proof, paid today). Toast "<amount> paid to the vendor, waiting for verification".
  - Treasurer (`expense.approve`) with the switch off: reimbursement: `data.submitReimbursement` (RPC `submit_reimbursement`, claim = bill amount, `createdFor` = chosen person unless it is oneself). Toast "<amount> reimbursement submitted".
- Fields: "What is it for?" (required, "Say what it is for"); switch "Paid directly to the vendor/external payee/third party payee" (only with `expense.d2v_submit`); "Reimburse to" (Treasurer, switch off; required "Choose a volunteer", error "Choose who is being reimbursed"; people from `profiles`) otherwise "Vendor or shop" (required, error "Choose or add a vendor"; active vendors) or "New vendor/payee name" (required; used when no active vendors exist or after "Add Vendor/Payee"); button "Add Vendor/Payee" / "Choose an existing vendor/payee" (needs `vendor.write`, hidden for Treasurer's reimbursement path); new vendor is saved first with `data.saveVendor`; "Bill or invoice number" (required, "Enter the bill number"); "Event" chips ("None" plus the year's events; shown only if the year has events); "Category" chips (required, "Choose a category"; active expense categories); "Paid by" error "Choose how it was paid" exists for the switch-on case but the Paid-by dropdown is not rendered in the expense form (mode defaults to the first active payment mode) - note: the validation `e.mode` can only fire if there is no active mode; switch "Mark as unplanned or unexpected" with sub text "Bills above <approval.threshold> go to the approval queue." (or "Unplanned bills are flagged for review." when the threshold is unset) revealing "Why was it not planned?" (required "Say why it was not planned"); "Bill (required)" proof picker (error "Add the bill (photo or file)").
- Submit button "Record expense". Duplicate-bill checks (`data.findDuplicates`) are NOT used here.
### Type "Receive"
- Fields: "Donor" (required "Choose a donor"; active donors with "(block-flat)"), "Paid by" (required; defaults to first active mode), line "Goes into <account>" (the mode's default account), "Reference" (required if mode `requires_txn_ref`, else "Reference (optional)"; error "This payment type needs a reference"), "Note (optional)", "Proof (required)" (error "Add the proof (photo or file)").
- Save: upload proof then `data.recordDonation` (RPC `record_donation`; date today; note goes to notes). Toast "<amount> received" with Undo (calls `data.voidDonation` reason "Undone straight after recording") only if the person has `donation.void`. Button "Record receipt".
### Type "Pledge"
- "Who promised" segmented: "Donor" or "Sponsor" (Sponsor only with `sponsorship.record`).
- Donor: "Donor" (required), "Collected by (optional)", switch "Restricted to a purpose" (reveals required "Restricted to", error "Say what the money is restricted to"). If restricted or "Collected by" is filled -> `data.createCommitment` (RPC `create_commitment`); otherwise `data.setPledge` (RPC `set_pledge`).
- Sponsor: "Sponsor" (required "Choose a sponsor"), "Event" chips -> `data.createSponsorship` (RPC `create_sponsorship`).
- Note shown: "A promise is not money yet. It is counted under what is still to collect until a payment arrives." Toast "<amount> promised". Button "Record promise".
- After any save: all queries invalidated and the sheet closes. Errors: toast with the database message ("Something went wrong" fallback).



Source: read from code only (working tree on branch `v2/nidhi-2.0`, including uncommitted edits). Nothing was run. "UI gate" = what the screen itself checks; the database (RLS and `SECURITY DEFINER` RPCs) enforces permissions again. Where an RPC's permission is quoted it was read from the migration SQL. On-screen text is quoted exactly as in the code.

## 0. Shared behaviour used by every screen below

### Navigation and visibility (`src/components/nav.ts`, `src/components/shell.tsx`)
- Menu entries (the "More" sheet / desktop nav) show only if the person holds at least one of the listed permissions (`any`):
  - Expenses (`/expenses/`): `expense.submit`, `money.read_all`, `expense.d2v_submit`, `expense.approve`, `expense.pay`, `expense.verify_d2v`
  - Approvals (`/approvals/`, badge = pending count): `expense.approve`
  - Money (`/money/`): `money.read_all`, `account.transfer`
  - Plan (`/plan/`): `budget.manage`, `event.manage`, `fund.manage`, `money.read_all`
  - Reports (`/reports/`): `report.read`
- Bottom/desktop tab bar (`TABS` in shell.tsx), independent of NAV: Home, "Money In & Out" (`/ledger/`), "Events & Funds" (`/events/`), and "Approvals" (`/approvals/`, only if `expense.approve`). Approvals tab shows a badge with `s.pending.length`. Ledger and Events tabs are shown to everyone signed in (no permission requirement in the tab list).
- On the three tab screens (Home, `/ledger/`, `/events/`, `/approvals/` — anything whose path starts with a TABS href) the shell shows the "Hero" band (actual money held, Receive/Expense/Pledge tiles, "Analytics & Ledger" link). Other routes (Expenses, Money, Plan, Reports, Claims) show no hero.
- Header: search icon (`/search/`), help (Beginner guide), a bell linking to `/approvals/` with a count only for persona `manager` (Treasurer-type), theme toggle, "More screens and settings" button. A year selector (current and previous year; "Older years (n)…" reveals the rest; closed years are suffixed " (closed)").
- Pages that do NOT check permission themselves (they rely on menu hiding + database): `/expenses/`, `/money/`, `/money/statement/`, `/plan/`, `/events/`, `/ledger/`, `/claims/`. Pages that do check: `/approvals/` (`expense.approve`), `/reports/` (`report.read`), `/expenses/new/` (`expense.submit`).
- Tab state: `useTab` reads `?tab=` once on first load, only if the value is in that page's allowed list; otherwise default tab.

### Common components
- `Tabs`: segmented tab bar (`role=tablist`). `Modal`: bottom sheet on phones, centred dialog on desktop, closes on Esc, outside click, or X. `ReasonDialog`: textarea field "Reason", empty submit shows "A reason is required", buttons Cancel + a confirm button (tone `danger` by default, `primary` where noted); closes only on success; server error shown under the field.
- `useAction(fn, successText)`: runs the RPC; on success shows toast successText and invalidates all queries; on failure shows the database's error message in a red toast (or "Something went wrong").
- `MoneyInput`: plain decimal text input (placeholder "0.00"). `parseAmount`: accepts only `^\d+(\.\d{1,2})?$` and > 0 (so "0", negatives, commas and 3 decimals are invalid).
- `Select` is a searchable dropdown; `placeholder` adds an empty first option.
- `ProofPicker` (label + " (required)" when required): one button "Take a photo or choose a file"; client checks size against setting `proof.max_bytes` ("Too large: limit is N KB") and MIME against `proof.allowed_mime` ("Use a photo (JPEG, PNG, WebP) or a PDF"); shows filename with a remove (X) button; a "Proof type" select appears only if more than one active proof kind exists. Upload happens on submit (`uploadProof`), then the record is saved.
- `StatusPill`: label from setting `labels.status` (fallback: status with underscores replaced by spaces). Tones: good = paid, verified, approved, posted, complete, completed, received, reconciled, active, ok; bad = rejected, void, voided, cancelled, reversed, overpaid; warn = submitted, draft, pending, part_paid, partial, open, planned; everything else neutral.
- Money formatting (`m.full`, `m.whole`, `m.compact`, `m.symbol`) comes from settings (currency).

---

## Expenses (`/expenses/`)

- Route: `/expenses/` (file `src/app/(app)/expenses/page.tsx`).
- Menu gate: any of `expense.submit`, `money.read_all`, `expense.d2v_submit`, `expense.approve`, `expense.pay`, `expense.verify_d2v`. No page-level check.
- Purpose: list of bills (expenses) for the selected year, plus (for people who handle claims) the reimbursement and direct-to-vendor queues.

### Tabs (only when the person holds any of `expense.submit`, `expense.approve`, `expense.pay`, `expense.verify_d2v`, `expense.d2v_submit`)
- If the person holds NONE of those five (e.g. only `money.read_all`), no tab bar is shown and only the Bills list (below) is rendered.
- Tab bar items, in order: "Expenses" (id `bills`, label `t.nav.expenses`), "Reimbursements" (id `reimbursements`), "Paid to vendor directly" (id `d2v`). Default `bills`; `?tab=reimbursements` / `?tab=d2v` honoured.

### Tab "Expenses" (bills list, component `ExpenseList`)
- Title: "Expenses", subtitle = year label. Header buttons:
  - "Vendors" (needs `vendor.write`): opens the Vendors manager modal (`EntityManager kind="vendor"`, see below).
  - "New expense" (needs `expense.submit`): link to `/expenses/new/`.
- Three stat tiles: "Bills" (count of non-draft/rejected/cancelled), "Total billed" (sum of `bill_amount` of those), "Still to pay" (sum of `due` from `v_payables` of those; warn tone).
- Status filter chips (horizontal scroll): All, then one per status in this fixed list: `draft`, `submitted`, `approved`, `paid`, `rejected`, `cancelled` (labels from `labels.status`). Note: statuses `pending_verification` and `returned` (used by direct-to-vendor expenses) have NO chip but appear under "All".
- Search box, placeholder "Search bills, vendors, categories": case-insensitive match against doc no, description, vendor name, category name, invoice no.
- List (`data.expenses(year)` = `expenses` table, newest requested first; `data.payables` = `v_payables`; `data.flags` = `v_flags`, fetched only if `money.read_all`). Each row links to `/expenses/view/?id=<id>` and shows: description; "doc_no · vendor · category · bill_date"; pills "Not budgeted" (warn, when `unbudgeted`) and one red pill per exception flag (flag text with underscores replaced); amount; "due X" in warn colour when due > 0 and status not rejected/cancelled; status pill.
- Empty state: "No expenses here" / "Try another filter." Loading: skeleton; error: error box.
- Vendors manager modal ("Vendors"): "Add" button; list sorted by name (inactive shown struck through; sub-line contact name/phone/email); "Edit" per row; "None yet." when empty. Add/Edit dialog (title "Add" or "Edit"): "Name" (Save disabled if blank), "Phone", checkbox "Show in lists" (is_active); Save → `data.saveVendor` (toast "Saved"). (Sponsor variant of the same component has extra fields; not part of this screen.)

### Tab "Reimbursements" and tab "Paid to vendor directly" (component `ClaimsPanel`, see "Claims panel" below)
- No page title is shown on these two tabs.

---

## New expense (`/expenses/new/`)

- Route `/expenses/new/`. Gate: `expense.submit`; otherwise the page shows title "New expense", subtitle "You do not have permission to submit expenses." and nothing else.
- IMPORTANT: this page has exactly ONE mode (a regular bill submitted for approval). There is no direct-to-vendor, reimbursement or "on behalf of" mode on this page. Those modes exist only in the Quick Log sheet (next section) and the Claims panel. The Expenses list "New expense" button links here.
- Back link "← Expenses". Title "New expense", subtitle "Attach the bill. An approver may be needed depending on the amount."
- Left card fields (validated with zod on submit):
  - "Vendor" (select, active vendors; placeholder "Choose"; required, error "Choose a vendor"). Next to it a "+" button (aria-label "Add a new payee/vendor"), shown only with `vendor.write`: modal "New vendor" with field "Name", buttons Cancel / "Add vendor" (disabled when blank); saves via `data.saveVendor({name})`, refreshes lookups and selects the new vendor.
  - "Category" (select, active expense categories; required, "Choose a category").
  - "What is it for?" (text; required, trimmed, "Describe the expense").
  - "Bill amount" (money input; required, "Enter an amount like 500 or 500.50") and "Bill date" (date; default today in the org timezone `settings.timezone`; required "Choose the bill date").
  - "Bill / invoice number" (text; required, "Enter the bill or invoice number").
  - Duplicate warning (not blocking): once vendor, amount and date are valid, after 400 ms it calls `data.findDuplicates` (RPC `find_duplicate_expenses`) and, if matches exist, shows a yellow alert: "Possible duplicate of {doc_no} ({bill_date}), … You can still submit; it will be flagged."
- Right card fields:
  - `ProofPicker` label "Bill (required)". Submitting without a file shows toast "Add the bill (photo or file) first" (red).
  - "Was it planned?" select: "Planned" (default) / "Not planned".
  - "Why was it not planned?" (textarea; appears only when "Not planned"; required then, "Say why it was not planned").
  - "Event" (select, placeholder "None"; events of the selected year, any status), "Fund" (select, placeholder "General"; active funds).
  - Checkbox "Emergency".
  - "Notes" (textarea, optional).
  - Button "Submit expense" (label "Submitting…" and disabled while saving).
- Submit sequence (separate calls, no rollback in the UI): `uploadProof` (storage) → `data.submitExpense` (RPC `submit_expense`, needs `expense.submit`) → `data.attachProof` (RPC `attach_proof`, needs `proof.upload`) → `data.classify` (RPC `classify_expense`: planned flag, reason, event, fund, emergency). Then toast "Expense submitted", all queries invalidated, redirect to `/expenses/view/?id=<new id>`. If any step fails: red toast with the error and the form stays enabled (an earlier step may already have created the expense).
- DB rules seen in `submit_expense`: description required; category/vendor must be active; "this category has no budget line for the year" is raised if the category has no budget line.

## Quick Log expense (sheet "Quick financial log") — the other expense entry modes

Not a route; opened from the Home page button and the Hero tiles ("Expense" / "Log bill" for contributors). Included because this is where direct-to-vendor and reimbursement-on-behalf are entered. File `src/components/quick-log.tsx`.
- Entry type segmented control shows only types the person may use: "Receive"/"Cash receipt" (`donation.record`), "Expense"/"Log expense" (`expense.submit`; label differs for persona `contributor`), "Pledge" (`sponsorship.record` or `donor.write`). Header buttons "Cancel" and "Save"; bottom button "Record expense" ("Saving…"). If none: "You do not have permission to record anything."
- Common expense fields: big amount box captioned "Bill amount" (optional +/- stepper if setting `quicklog.step` is set; chips from `quicklog.chips`); "What is it for?" (required, error "Say what it is for"); "Bill or invoice number" (required, "Enter the bill number"); Event chips ("None" + the year's events; shown only if any); Category chips (required, "Choose a category"); switch "Mark as unplanned or unexpected" (helper text "Bills above {approval.threshold} go to the approval queue." or "Unplanned bills are flagged for review."; when on, "Why was it not planned?" required, "Say why it was not planned"); `ProofPicker` "Bill (required)" (error "Add the bill (photo or file)"). Amount error: "Enter an amount like 500 or 500.50". Bill date is always today (no date field).
- Mode logic:
  1. Person WITHOUT `expense.approve` (typically a volunteer) and switch off, or switch not available: "Vendor or shop" (required, "Choose or add a vendor"; link "Add Vendor/Payee" / "Choose an existing vendor/payee" needs `vendor.write`; typing a new name field "New vendor/payee name" creates the vendor via `data.saveVendor`). Saves as a regular bill: `submit_expense` → `attach_proof` → `classify_expense`; toast "{amount} expense submitted" with an Undo action that calls `data.cancel` (RPC `cancel_expense`, "Undone straight after submitting").
  2. Switch "Paid directly to the vendor/external payee/third party payee" (shown only with `expense.d2v_submit`): direct-to-vendor. Vendor required. Calls `data.recordD2v` (RPC `record_d2v_expense`; bill amount = pay amount = typed amount; same file used as bill proof AND payment proof; payment mode = first active payment mode, because no mode selector is rendered in this sheet even though an error "Choose how it was paid" exists in code; paid on = today). Toast "{amount} paid to the vendor, waiting for verification". Rule from SQL: pay amount cannot exceed bill amount; payment mode must have an active Bank/Cash default account.
  3. Person WITH `expense.approve` (Treasurer) and switch off: field "Reimburse to" (required, "Choose who is being reimbursed"; lists all members); the vendor field is hidden. Calls `data.submitReimbursement` (RPC `submit_reimbursement`, vendor null, `createdFor` = chosen member or null if it is themselves). Toast "{amount} reimbursement submitted". SQL rule: a non-Treasurer cannot create an entry for another volunteer ("a volunteer cannot create a payment for another volunteer"), and acting for someone else needs `obo.submit`.
- A comment in the code states: direct vendor payment is open to anyone holding the permission; a volunteer never pays another volunteer.

---

## Expense detail (`/expenses/view/?id=<expense id>`)

- Route `/expenses/view/?id=…`. No UI gate (database RLS decides visibility). Missing id: error "No expense chosen". Back link "← Expenses".
- Header: title = description; sub = "doc_no · vendor · category"; right = status pill.
- Stat tiles: "Bill", "Paid" (good tone; sum of payments with status `posted`), "Due" (= bill − paid, min 0; warn when > 0).
- If the expense has `decision_reason`: red box "Reason: …".
- Action row (buttons):
  - "Approve" and "Reject" (danger): shown when status is `submitted` AND the current user has this expense in their pending-work list (`s.pending` with `kind='expense'`) AND they are not the submitter.
  - Text "You submitted this, so someone else must approve it." when status is `submitted` and the viewer is the submitter (shown regardless of permissions).
  - "Record payment": needs `expense.pay`, status `approved` or `paid`, and due > 0.
  - "Correct bill date or category" (quiet): needs `expense.pay` and status `paid`.
  - No cancel, void-payment or resubmit button exists on this page (RPCs `cancel_expense`, `void_expense_payment` exist in `data` but are not wired here; `removeProof` is also unused here). Reimbursement/direct-to-vendor expenses use their own actions in the Claims panel.
- Card "Details": Bill date, Invoice, "Submitted by", Planned (shows "Planned" or "Not planned: {reason}", "—" if no classification; pill "Emergency"), Event, Fund (default text "General"). Pill "Not in the budget" if `unbudgeted`.
- Card "Bill and proof": header link "Add" (statuses draft, submitted, approved, paid; no permission check in UI, RPC `attach_proof` needs `proof.upload`). Lists non-removed attachments (file name + "Open", which opens a signed URL in a new tab; failure toast "Could not open"). Empty: "No bill attached yet. It is needed before approval and payment."
- Card "Approval": text "In order"/"Any order": "step N needs K" per step of the current approval plan (`expense_approval_plans`), or "Approved automatically (under the limit)." if `auto_approved`, else "No approval steps recorded." Then each decision: approver name, decision pill, date and optional " · comment".
- Card "Payments": "Nothing paid yet." or, per payment: "paid_on · mode · stage", amount; pills "Paid by donor", "Paid by sponsor", "No bill: {reason}" (warn), and for non-posted payments a red pill with status label and ": void reason"; "proof" links for payment attachments; "add proof" (needs `proof.upload` and status posted).

### Dialogs on the detail page
- Approve dialog: title "Approve this expense", optional textarea "Comment (optional)", buttons Cancel / "Approve" → `data.approve(id, comment)` (RPC `approve_expense`, needs `expense.approve`; multi-step plans handled in DB). Toast "Approved".
- Reject dialog: `ReasonDialog` title "Reject this expense", confirm "Reject" (reason mandatory) → `data.reject` (RPC `reject_expense`). Toast "Rejected".
- "Record a payment" (`PayDialog`, `src/components/expense-dialogs.tsx`) → `data.pay` (RPC `pay_expense`, needs `expense.pay`); toast "Payment recorded". Fields:
  - "Amount ({due} due)" money, default = due (required, valid amount; UI does not stop an amount above due).
  - "Paid by" = payment mode select (active modes; required).
  - "Stage" (active stages; required) and "Funded by" (active funded-by options; required). Choosing a "funded by" marked `is_donor_funded` automatically sets "Who paid the vendor?" to donor; changing to a non-donor-funded option resets donor back to organisation.
  - "Who paid the vendor?": "The organisation" / "A donor, directly" / "A sponsor, directly". Donor or sponsor choice shows a Donor picker (with "+" new-donor modal "New donor": Name, Block, Flat, "Phone (optional)", Category; needs `donor.write`) or Sponsor picker (with "+" "New sponsor" modal; needs `sponsorship.record`); required when chosen. Info text: "This reduces what they promised, and is counted as their contribution."
  - "Reference (required)" if the mode `requires_txn_ref` else "Reference (optional)".
  - "Date paid" (date, default today, required).
  - "No bill: reason" (hint "Flagged for review"), shown only when the expense has no attached bill; not required.
  - Buttons Cancel / "Record payment" (disabled until valid).
- "Correct a paid expense" (`CorrectDialog`; only for paid expenses and `expense.pay`): "Bill date", "Category" (active categories plus the current one), "Reason" (required). "Save" is enabled only if date or category changed and reason is non-blank. → `data.correctExpensePostPayment` (RPC `correct_expense_post_payment`, needs `expense.pay`); toast "Corrected". Only the changed field is sent.
- "Add the bill" (`AddProofDialog`, opened by "Add"): `ProofPicker` "Proof (required)"; Cancel / "Upload" → upload + `attach_proof` with `p_expense_id`; toast "Proof added".
- "Add payment proof" (same dialog with `paymentId`).

---

## Claims panel (`src/components/claims-panel.tsx`) — tabs "Reimbursements" and "Paid to vendor directly"

Used by `/expenses/` (tabs) and by `/claims/`. Exports `CLAIM_TABS = ['reimbursements','d2v']`.

### Tab "Reimbursements" (component `Reimbursements`)
- Top-right button "Claim a reimbursement" (needs `expense.submit`).
- Data: `data.reimbursements(year)` = table `expense_reimbursements` (with the linked expense). Empty state: "Nothing here". 
- Each card: description; "doc_no • person (created_for) • paid_to_vendor_on"; red returned reason if present; amount; status pill (text = status with first underscore replaced by a space; tone good for `paid`, bad for `rejected`/`cancelled`, otherwise warn). Statuses used by the code: `pending_approval`, `returned`, `pending_disbursement`, `paid`, `rejected`, `cancelled`.
- Buttons:
  - status `pending_approval` and viewer has `expense.approve`: "Approve" (`data.approveReimbursement`, RPC `approve_reimbursement`, toast "Done"), "Return for correction" (quiet; ReasonDialog title "Return for correction", confirm "Return for correction" → `data.returnReimbursement`), "Reject" (danger; ReasonDialog title "Reject this claim", confirm "Reject" → `data.rejectReimbursement`). The UI does not hide these from the claim's own creator (the database is the guard).
  - status `returned` and viewer is the person it was created for: "Correct and resubmit" → modal "Correct and resubmit" with one field "Amount you paid" (must be valid) and buttons Cancel / "Correct and resubmit" → `data.resubmitReimbursement({id, amount, paidOn: today})` (RPC `resubmit_reimbursement`, needs `expense.submit`); toast "Resubmitted".
  - status `pending_disbursement` and viewer has `expense.pay`: "Mark paid" → modal "Mark paid" containing a single select "Payment mode" (placeholder "Choose"); choosing a mode immediately calls `data.markReimbursementPaid(id, modeId)` (RPC `mark_reimbursement_paid`; DB allows `expense.disburse` or `expense.pay`) — there is no separate confirm button and no reference field in this UI. Toast "Done".
- "Claim a reimbursement" modal (`ClaimForm kind="reimbursement"`, title "Claim a reimbursement", wide). Fields (labels from `t.claims`):
  - "Category" (select active categories), "Vendor" (select active vendors), "What was it for" (text, full width), "Bill amount", "Amount you paid" (if left blank it defaults to the bill amount), "Invoice number", "Event" (placeholder "None", the year's events), "Reason, if unplanned" (free text; any non-empty value marks the claim unplanned with that reason). Proof picker "Bill" (NOT marked required in the UI).
  - No date field in this mode: `paid_to_vendor_on` = today; bill date not sent.
  - Validation: if category, vendor, description, bill amount or paid amount is missing/invalid → red toast "Fill in the category, vendor, what it was for and the amounts". Buttons Cancel / "Save" ("…" while busy). Calls `data.submitReimbursement` (RPC `submit_reimbursement`, needs `expense.submit`); toast "Saved".
  - Uploads the bill file first (if chosen) and passes it as the claim proof.

### Tab "Paid to vendor directly" (component `D2v`)
- No create button exists on this tab. A `ClaimForm kind="d2v"` (title "Record a direct payment"; fields Category, Vendor, What was it for, Bill amount, "Paid on" date, "Amount you paid", "Payment mode" (required: toast "Choose the payment mode"), "Reference", "Invoice number", "Event", Bill proof, "Payment proof", "Why there is no proof" → `data.recordD2v`) exists in the file but is UNREACHABLE: `ClaimsPanel` only ever opens the form with `kind="reimbursement"`. Direct-to-vendor entries are created from Quick Log instead.
- Data: `data.d2vPending(year)` = `expenses` where `expense_kind='d2v'` and status in (`pending_verification`, `returned`), ordered by bill date. Empty: "Nothing here".
- Each card: description; "doc_no • vendor • requester • bill_date"; amount; status pill (warn, or bad for `returned`). Rows do not link to the detail page.
- Buttons:
  - `returned` and viewer is the requester: "Correct and resubmit" → modal "Correct and resubmit" with "What was it for" (required) and "Bill amount" (valid) → `data.resubmitExpense` (RPC `resubmit_expense`, needs `expense.submit`), category and vendor are kept; toast "Resubmitted".
  - `pending_verification`, viewer holds `expense.verify_d2v` or `expense.approve`, and viewer is not the requester: "Verify" (`data.verifyD2v`, RPC `verify_d2v_expense`; toast "Done"), "Return for correction" (ReasonDialog "Return for correction" → `data.returnExpense`, RPC `return_expense`), "Change amount" (modal "Change the amount paid": "Bill amount" and "Reason", both required; buttons Cancel / "Save" → `data.overrideD2vAmount`, RPC `override_d2v_amount`).

---

## Approvals (`/approvals/`)

- Route `/approvals/` (also a bottom tab). Gate: `expense.approve`. Otherwise a card "Approvals and people" / "This page is for the people who approve spending."
- Header "Approval queue", sub "Bills waiting for a decision. You cannot approve your own.", badge "{n} pending".
- Queue = expenses (from the shared dashboard query `data.expenses(year)`) whose id is in the person's pending-work list (kind `expense`), status `submitted`, and requested_by != current user. Only regular expenses appear; reimbursements and direct-to-vendor items are NOT in this queue (they are in Expenses tabs).
- Empty state: "All caught up" / "Nothing is waiting for approval."
- Each card: tag "Planned" or "Unplanned" (from classification `is_planned === false`), "event • category", description (link to detail), "Vendor {name}" and, if unplanned, " • Reason: "{reason}"", "doc_no • sent by {name} • bill_date", "Bill amount" with amount. Buttons: "Approve" (calls `data.approve(id)` with no comment; toast "Approved and posted"), "Reject" (opens ReasonDialog title "Reject this expense", confirm "Reject"; toast "Rejected"), link "Open the bill" → `/expenses/view/?id=…`.
- Footer card "How approval works here": if settings `approval.threshold` is numeric: "Bills above {threshold} need {approval.required_count, default 1} approver(s); smaller ones are recorded without sign-off. " then "An approver can never approve a bill they sent themselves. Each organisation's own approval rules, set in Admin, decide the rest."

---

## Claims (`/claims/`)

- Route `/claims/`. Not in the menu or tab bar ("Kept so old links work; the same lists now live under Expenses"). No gate.
- Title "Claims and direct payments", sub "Money you paid for the event, and bills you paid the vendor for directly". Tabs: "Reimbursements" and "Paid to vendor directly" (`?tab=` honoured), each rendering the Claims panel documented above (identical behaviour).

---

## Money (`/money/`)

- Route `/money/`. Menu gate: `money.read_all` or `account.transfer`. No page-level check.
- Title "Money", sub = year label. Tab bar has ONE tab: "Accounts". Advances, Journal and bank Reconcile tabs are deliberately hidden ("hidden from the menu by the treasurer's decision; their components stay in the repo"). Consequently `?tab=advances` and `?tab=bank` links (used by Home alerts) fall back to Accounts.

### Tab "Accounts" (`src/components/money/accounts.tsx`)
- Stat "Total across accounts" = sum of ALL balances returned by `v_account_balances` (including inactive accounts, although inactive ones are not shown as cards).
- Button "Transfer Cash to Bank" (needs `account.transfer`).
- Cards for each active account (`data.balances` = view `v_account_balances`): name, balance, type (underscores replaced).
- Card "Transfers" (`data.transfers(year)` = `account_transfers`, newest first): each row "From → To" (account names), "date · memo", amount, status pill, and a red "Reverse" link when status is `posted` and viewer has `account.transfer`. Empty: "No transfers this year" / "Moving money between accounts is never counted as income or expense."
- "Reverse" → ReasonDialog title "Reverse this transfer", confirm "Reverse" → `data.reverseTransfer` (RPC `reverse_transfer`, needs `account.transfer`); toast "Transfer reversed".
- Dialog "Transfer Cash to Bank": the direction is fixed (first active account of type `cash` → first active account of type `bank`). If either is missing: "A Cash account and a Bank account are both needed." Shows "Cash available: {balance}. This moves money between your own accounts; it is not income or spending." Fields: "Amount deposited" (valid amount; must be ≤ cash held, otherwise red text "That is more than the Cash held." and button disabled), "Date of deposit" (default today), "Reference or note (optional)". Buttons Cancel / "Confirm deposit" → `data.transfer` (RPC `transfer_funds`, needs `account.transfer`); toast "Cash deposited to Bank".

### Hidden tab components (present in code, not reachable from the `/money/` UI)
- `Advances` (`money/advances.tsx`): stat "Still with volunteers"; "Give an advance" (`advance.manage`; fields Volunteer, Amount, Paid from, Event (placeholder "General"), Date, Purpose → `issue_advance`, toast "Advance recorded"); cards with Given/Spent/Returned/Left and "Settle →" ("Settle an advance": Spent (with bills), Category of spending, Money returned, Returned into, Date, Notes → `settle_advance`, toast "Advance settled"). Empty "No advances this year".
- `Journal` (`money/journal.tsx`): search "Search entries", "Manual entry" (`journal.post`; modal "Manual journal entry": Date, Description, lines Account/Debit/Credit, "+ Add a line", must balance → `post_journal`, toast "Entry posted"), "Reverse" (ReasonDialog "Reverse this entry" → `reverse_journal`, toast "Entry reversed"), pills "Reversal"/"Reversed". Empty "No journal entries".
- `Reconcile` (`money/reconcile.tsx`): button "Import a bank statement" (`reconcile.manage`; modal with CSV column mapping, date format, bank account, opening/closing balance, warning if opening + lines != closing → `import_bank_statement`, toast "Statement imported"), statement cards linking to `/money/statement/?id=…`. Empty "No statements yet".

---

## Money statement (`/money/statement/?id=<statement id>`)

- Route exists; no link to it from any visible screen (only from the hidden Reconcile component), so it is reachable only by typing the URL. No UI gate; action buttons need `reconcile.manage`.
- Back link "← Money". Title = account name, sub "period_start to period_end", status pill. A statement is "done" when status is neither `open` nor `importing`.
- Buttons (only if `reconcile.manage` and not done): "Match automatically" (`data.autoMatch`, RPC `auto_match`; toast "Matching done"), "Finish" (`data.finishReconciliation`, RPC `finish_reconciliation`; disabled while unmatched lines remain; toast "Reconciliation finished"), and text "{n} lines left".
- Lines list: description, "date · reference", amount (red when negative, green otherwise); pills "Possible duplicate", "Ignored", "Matched ({method})". For unmatched, not-ignored lines (when not done and permitted): "Match suggestion ({entry date})" (from `suggest_matches`; `data.matchLine`, toast "Matched"), "Choose entry", "Ignore". For matched lines: "Unmatch".
- "Choose entry" → modal "Choose the matching book entry": shows line description and amount; lists up to 40 unreconciled ledger entries of the same account and direction, sorted by closeness of amount ("date · memo", amount); empty "No unmatched book entries for this account."; clicking one matches it.
- "Unmatch" → ReasonDialog "Unmatch this line" (confirm "Unmatch"; toast "Unmatched"). "Ignore" → ReasonDialog "Ignore this line" (confirm "Ignore", primary tone; toast "Line ignored").

---

## Plan (`/plan/`)

- Route `/plan/`. Menu gate: `budget.manage`, `event.manage`, `fund.manage` or `money.read_all`. No page-level check.
- Title "Plan", sub = year label. Tabs: "Budget" (default), "Events", "Funds", "Year" (`?tab=budget|events|funds|year`; Home alerts link to `/plan/?tab=budget`).

### Tab "Budget" (`plan/budget.tsx`)
- Stats: "Approved budget", "Spent", "Committed (billed, unpaid)", "Available" (= approved − spent − committed; bad tone when negative). Source: view `v_budget_position`.
- Card "Budget and spending by category" (bar chart: Budget vs "Spent + committed") when any category has budget or spend.
- Heading "By category"; button "Set a budget" (needs `budget.manage`).
- Category cards: name; pill "Awaiting approval" if the current budget line is not approved; progress bar (red above 100 %, amber above 75 %); "{spent+committed} of {approved budget}" and "{available} left" (red when negative); links "Change" (`budget.manage`) and "Approve" (green; needs `budget.approve` and an unapproved line → `data.approveBudgetLine`, RPC `approve_budget_line`, toast "Budget approved").
- Note under the cards: "{n} budget line(s) are waiting for approval; they count once approved."
- Empty: "No budget yet" / "Set an amount for each expense category."
- Dialog "Set a budget": "Category" (active categories, required), "Budget amount" (required valid), "Market quotation (optional)", "Notes". Buttons Cancel / "Save" → `data.setBudgetLine` (RPC `set_budget_line`, needs `budget.manage`); toast "Budget saved". Category pre-filled when opened via "Change".

### Tab "Events" (`plan/events.tsx`)
- Button "New event" (needs `event.manage`). Empty: "No events this year" / "Events group allocations, sponsorships and spending."
- Event cards (events of the selected year): name, "event type · start to end", status pill (label from `labels.status`). Stat tiles (from `v_event_summary`): "Allocated", "Sponsorship received" (good), "Spent", "Billed, unpaid" (warn). Text buttons:
  - "Edit" (`event.manage`).
  - "Activity budgets" (`budget.manage` or `event.manage`).
  - "Activate event" (`event.manage` and status `planned`) → `data.activateEvent` (RPC `activate_event`, needs `event.manage`); toast "Event is now active".
  - "Close event" (`event.close` and status `active`).
- Event dialog (title "New event" / "Edit event"; also reused by the "New event" button on `/events/`):
  - "Name" (required for Save), "Type" (event types, placeholder "None"), "Starts", "Ends" (dates; no check that end ≥ start), "Status" (select: planned, active, completed, cancelled, labelled from settings), "Description".
  - New event: `data.saveEventV2` (RPC `save_event_v2`, needs `event.manage`); the Status select is shown but its value is NOT sent for a new event. Edit: `data.saveEvent` which does a direct update of the `events` table row including status (plain update protected by RLS, not an RPC). Toast "Event saved".
- Dialog "Activity budgets: {event name}" (wide; `ActivityBudgetDialog`): lists ACTIVE activities (`data.activities`), each row: name, "Suggested: {amount or —}", "Approved: {amount or —}", a money input (aria-label = activity name) and a button. If the person has `budget.manage` ("publisher") the button is "Publish" (`data.publishActivityBudget`, RPC `publish_activity_budget`, needs `budget.manage`; optional field "Reason for the change" at the bottom); otherwise "Suggest" (`data.suggestActivityBudget`, RPC `suggest_activity_budget`, allowed with `expense.submit` or `budget.manage`). Button needs a valid amount; toast "Saved"; the typed value clears afterwards. Empty: "No activities yet". There is no Done button (close with X/Esc).
- Dialog "Close this event: {event name}" (wide; `CloseEventDialog`, needs `event.close` to open; RPC `finalise_event` needs `event.close`):
  - Checklist from `data.closingSummary` (RPC `event_closing_summary`): shows only rows with n > 0 as "{label}  {n} • {amount}". Labels: pending_donations "Donations waiting for validation", pending_expenses "Expenses not yet approved", pending_reimbursements "Reimbursements not yet settled", cash_handovers_pending "Cash handovers not reconciled", payables "Bills still unpaid". The first four are BLOCKING; "Bills still unpaid" is shown but does not block. Heading text "Resolve these before closing" when any row exists, else "Nothing is open. The event can be closed."
  - Closing report (from `data.closingReport`, RPC `event_closing_report`; allowed with `event.close` or `report.read`; shown only if it loaded): lines "Opening Bank and Cash", "General funds carried from the previous event", "Donations received", "Sponsorship contributions", "Paid straight to vendors by sponsors and donors" (direct sponsorship + direct donor payments), "Gross fund position" (bold), "Actual expenditure", "Outstanding obligations and unpaid expenses", "Closing Bank and Cash", "Unutilised funds" (bold), "Restricted (donor purpose continues)", "Eligible to carry forward as general funds" (bold). If activities exist: section "Activity budgets" with each activity "Budget x / Actual y / Unused z". Footer note: "Review these figures. Closing saves this summary; the event becomes read-only and uncollected commitments are cancelled."
  - Field "Note (optional)". Buttons Cancel / "Close event" (disabled while loading, while any blocking item exists, or while saving) → `data.finaliseEvent(eventId, note)`; toast "Event closed".

### Tab "Funds" (`plan/funds.tsx`)
- Intro text: "An allocation is a budget set aside for an event. It is not a transfer of money and does not post to the books."
- Button "New fund" (needs `fund.manage`). Donut card "Allocated to events" when allocations exist for this year's events.
- Active funds cards: name, kind pill (warn for restricted), "Only for {event}" for restricted funds, stats "Received / Spent / Balance" (from `v_restricted_funds`, shown only if the fund has a row there), list of current allocations "event  rev N  amount", link "Allocate to an event" (`fund.manage`). Empty: "No funds yet" / "Create an unrestricted fund, or restrict one to an event."
- Dialog "New fund": "Name" (required); "Kind" select with the hard-coded options `unrestricted`, `restricted`, `contingency`; if restricted "Only for this event" (hint "Money in a restricted fund cannot be used for anything else", required). → `data.createFund` (RPC `create_fund`, `fund.manage`); toast "Fund created"; button "Create".
- Dialog "Allocate to an event": "Event" (required), "Amount" (hint "Replaces the earlier allocation; the history is kept"; valid amount), "Reason" (optional in UI). → `data.allocateFund` (RPC `allocate_fund`, `fund.manage`); toast "Allocation saved".

### Tab "Year" (`plan/years.tsx`)
- Card with the selected year: label, "start_date to end_date", status pill, and buttons "Open a new year" (needs `year.manage`) and "Close year" (year status `open` and `year.close`).
- Card "Opening balances" with link "Sync from previous year" (`year.manage` → `data.carryForwardSync`, RPC `carry_forward_sync`; toast "Opening balances updated from the previous year"). Text: "A new year opens with the previous year's closing balance. If the previous year changes, use sync." Rows per account (`v_carry_forward`): account name, "Previous closing {x or —}", carried amount (bold), pill "differs by {n}" when a previous year exists and it does not match, and "Set" (`year.manage`).
- "Set" → dialog "Opening balance: {account}": "Amount" (accepts a signed decimal with up to 2 places, regex `^-?\d+(\.\d{1,2})?$`), "Why" (optional) → `data.setOpening` (RPC `set_opening_balance`, `year.manage`); toast "Opening balance set".
- "Open a new year" → dialog: "Name", "Starts", "Ends" (all required), "Copy budget and lists from" (defaults to the current year; placeholder "Start empty"; hint "Opening balances come from the previous year automatically") → `data.openYear` (RPC `open_new_year`, `year.manage`); toast "New year opened".
- "Close year" → ReasonDialog title "Close this year", confirm "Close year" (primary tone; a note is required by the dialog) → `data.closeYear` (RPC `close_year`, `year.close`); toast "Year closed". There is no reopen button (`data.reopenYear` exists but is not used).

---

## Events & Funds (`/events/`)

- Route `/events/` (bottom/desktop tab labelled "Events & Funds"). No gate. Data from the shared dashboard queries; some are fetched only with `money.read_all` or `report.read`, so other users may see empty figures.
- Heading "Events, budgets and accounts"; button "New event" (needs `event.manage`; opens the same Event dialog as Plan > Events, new-event mode).
- Info box: "Two different things. An event budget is a limit you plan to spend within. Bank and cash accounts hold the real money. A budget never adds to or takes from an account."
- Event cards (events of the selected year): status tag (raw status text, uppercase, NOT the settings label), name, dates ("a to b", single date, or "Dates not set"), "Left to spend" (allocated − spent − committed; red when negative), "Allocated", "{pct}% used" (or "No allocation"), progress bar (bad > 100 %, warn ≥ 85 %), "Raised" (sponsorship received), "Spent", "Committed", and a button "View event ledger" → `/ledger/?event=<id>`. Empty: "No events for {year} yet. Use New event above. Event types (in Admin) are only categories."
- Section "Bank and cash accounts" ("Where the real money is"), "Total real money" = sum of all account balances (`accounts_all_time`). Each account tile: name, "type • reconciled to {period_end}" / "not reconciled yet" (only for people with `money.read_all`; others see "balance"), balance. Reconciliation date is the latest statement for that account with status not `open`/`draft`.
- No create/edit of accounts or funds here; no exports.

---

## Money In & Out (`/ledger/`)

- Route `/ledger/` (tab "Money In & Out"; heading "Money in and out"). No gate. Reads shared dashboard data: spending rows need `money.read_all` or any of `expense.submit`/`donation.record`/`expense.approve`; donation and sponsor-payment rows need `money.read_all` (otherwise only expense rows appear).
- Event filter: row of chips "All events" + one per event of the selected year (label "Filter by event"). Also honours `?event=<id>` in the URL on load (used by "View event ledger"). Event filtering matches by event NAME: donation rows have no event so they disappear when an event is selected; sponsor payments carry the sponsorship's event; spending rows use the classification's event.
- Panel "Spending by category": three top-category tiles, a column chart (top N by breakpoint: 5 phone, 6 tablet, 8 desktop, 10 wide; button "Show all {n} categories" / "Show the top {N}"), caption "Showing x of y… Swipe sideways for more. Tap a column to see its amount and filter the ledger below.", and a detail line "{name} · {pct}% of spending · planned {x} · unplanned {y} · budget {cap}" (budget cap shown only when no event is selected). Tapping a tile/column sets the category filter (tap again to clear). Spend counts non-draft/rejected/cancelled expenses at their bill amount, split by classification planned/unplanned. Empty: "No spending {for this event }yet."
- Panel "Where it comes from and goes": segmented control "Planned vs unplanned" / "Income sources"; donut with "Total spent" or "Total income" and a legend with percentages. Income sources = donation totals by donor category (received > 0) plus one "Sponsorships" slice. Empty "Nothing to show yet."
- Two link cards: "Expected contributions" ("Promised, still to arrive"; value = outstanding pledges + sponsorships) → `/receipts/?tab=promises`; "Approved unpaid bills" ("Owed to vendors"; sum of payables due) → `/reports/?tab=payables`.
- Ledger list "Ledger ({count})": 
  - Filters: category tag (removable, set from the chart), search field "Search donor, vendor or item" (matches title, party, category, event), kind chips "All", "Income", "Expenses", "Unplanned".
  - Rows (merged and sorted by date descending): expenses (not draft/rejected/cancelled; title = description, party = vendor, amount = bill amount, "−" sign), donations (not void; title = donor name or doc no, category "Donation", "+" green; includes `pending_verification` ones), sponsor payments (not void; category "Sponsorship", "+" green). Columns on desktop: Entry, Category, Event, Date, Status, Amount; on mobile a compact two-line layout; red "Unplanned" tag for unplanned expenses. Each row links: expense → `/expenses/view/?id=…`, donation → `/receipts/`, sponsor payment → `/receipts/?tab=sponsors`.
  - Paging: 20 rows at a time with a "Show more" button. Empty: "No matching entries."
- There is no export (CSV/PDF) or print action on this screen. The words "Donation" and "Sponsorship" category labels and "Sponsorships" slice name are literals in this page's code.

---

## Reports (`/reports/`)

- Route `/reports/`. Menu gate and page gate: `report.read` (otherwise title "Reports", sub "You do not have permission to view reports."). Title "Reports", sub = year label. Default tab "ie". `?tab=` honoured for the tab ids below (Home/Ledger link to `?tab=payables`, `?tab=events`, `?tab=yoy`).
- Two tab rows: first row = the ten "agreed" reports; second row labelled "More" = seven more reports. Selected tab is highlighted. Tab rows and Save button are hidden when printing (`no-print`).
- Action "Save as PDF" (button with printer icon, top-right of each report card): shown only if the viewer has `report.download` (documented in code as Treasurer and Auditors); it calls `window.print()` (browser print dialog). CSV export is DISABLED: every report passes an `onCsv` callback (and `downloadCsv` is imported) but the `Actions` component ignores it ("MVP: reports leave as PDF through the print dialog. CSV is deferred").
- Hidden/dead: tabs "Balance sheet" (`bs`, with an "As of" date input in the page header and RPC `balance_sheet`), "Trial balance" (`tb`, view `v_trial_balance`), and "Reimbursements owed" (`liability`, view `v_reimbursement_liability`) have rendering code but no tab button and are not in the allowed `?tab=` list, so they cannot be opened ("the treasurer chose to hide them from the menu").
- Errors from any report query show in an error box. Loading shows a skeleton.

### Generic coded report (8 of the agreed tabs) — `CodedReport`
Calls `data.reportData(code, yearId)` = RPC `report_data(p_code, p_year_id, p_event_id=null)` (needs `report.read`; the UI never passes an event). Card title = tab name. Columns = the keys of the first returned row (underscores shown as spaces, in the order the database returns the JSON keys); every column whose value is a JSON number is right-aligned and formatted as money; the `kind` column is prettified (e.g. "Vendor payable"); other values as text, "—" for null. A "Total" row (first column cell "Total", sums of every numeric column) is added only when there are 2+ rows and at least one numeric column. Empty: "Nothing to show."

Tab list (label, report code, columns the SQL returns):
1. "Income & expenditure statement" (id `ie`): NOT report_data; `data.incomeExpenditure(year)` (RPC `income_expenditure`). Three stat tiles "Income", "Expenditure", "Surplus"/"Deficit" (good/bad). Card "Spending by head" (donut of expense heads with amount > 0). Tables "Income" and "Expenditure" with footers "Total income" and "Total expenditure".
2. "Donation collection" (`donations`): needs `donor.read` as well as `report.read`. Columns: doc_no, date, donor, mode, amount, status, event. Excludes nothing by status (includes void/pending as stored).
3. "Sponsorships" (`sponsorships`): sponsor, committed, received, outstanding, status, event, paid_direct_to_vendor (confirmed sponsor payments made straight to vendors).
4. "Expenses" (`expenses`): doc_no, date, category, vendor, description, bill_amount, paid (posted payments), status, route (expense kind). Excludes draft, rejected, cancelled.
5. "Budget vs actual" (`activity_budget`): event, activity, budget, actual, remaining. (Per event and activity; actual = posted payments of expenses tagged to that activity.)
6. "Bank & Cash" (`bank_cash`): account, type, balance (active accounts, excluding pass-through).
7. "Donor-wise" (`donors`; also needs `donor.read`): donor, committed, received, balance_due (non-cancelled pledges of the year).
8. "Volunteer activity" (`volunteers`): NOT report_data in the UI; `data.volunteerActivity(year)` (RPC `volunteer_activity`). Table columns "Person, Donations, Amount, Validated, Pending, Expenses, Amount". (The `report_data` function's own 'volunteers' branch needs `volunteer.activity_read` but this tab does not use it.)
9. "Outstanding commitments" (`outstanding`): rows of kind donation or sponsorship with name, committed, received, outstanding (only positive outstanding; active pledges, non-cancelled sponsorships).
10. "Reimbursements & payments due" (`reimbursements`): kind (reimbursement or vendor_payable), doc_no, description, person (claimant or vendor), amount, status (`unpaid` for vendor payables).

### "More" reports (second row)
- "Cash flow" (`cash`): `data.cashFlow(year)`; card "Cash flow" with a trend area chart (Received, Paid, Balance) and a table Month / Received / Paid / Net / Closing. Empty: "No cash movements yet".
- "By event" (`events`): `data.eventSummary` (view `v_event_summary`); card "Allocated and spent" (bar chart: Allocated, Spent, Sponsorship received) and table Event / Allocated / Sponsors paid / Spent / Billed, unpaid. Empty: "No events this year".
- "Payables" (`payables`): view `v_payables` rows with due > 0; card "Owed to vendors"; table Bill / Vendor / Date / Amount / Paid / Due with total of Due. Empty: "Nothing is owed" / "Every approved bill is paid."
- "Restricted funds" (`restricted`): view `v_restricted_funds`; card "Restricted funds"; table Fund / Received / Allocated / Spent / Balance (negative balance in red). Empty: "No restricted funds".
- "Year on year" (`yoy`): RPC `year_on_year`; card "Year on year" with bar chart (Income, Expenses, Surplus, oldest first) and table Year / Donations / Sponsorships / Income / Expenses / Surplus. Empty: "No years to compare".
- "Exceptions" (`flags`): view `v_flags` for the year, grouped by flag with a count; group titles: no_bill "Expenses with no bill", needs_review "Imported with a guessed value, needs review", overpaid "Received more than promised", over_budget "Spent more than budget" (other flags shown with underscores replaced). First 10 rows per group (doc no or detail, plus detail text); link "Show all" / "Show fewer". Empty: "Nothing to show."
- "Books check" (`integrity`): view `v_books_integrity`; card "Do the books add up?" with text "Checks that the ledger agrees with the cash book. All should pass."; each check "check code · subject" with pill "OK" (good) or "Check" (bad).

### Report notes
- Year filter is the global year selector; there is no per-report date/event filter UI (the "As of" date appears only on the hidden balance sheet).
- Money columns come from the currency settings; headers are mostly literal English strings in the page code.


# People and Admin


## 1.0 How a person becomes "someone who can do things" (concepts used on both screens)

- **Persona** (stored on the membership row, `organisation_memberships.persona`): one of `admin_treasurer` (label "Treasurer"), `volunteer` ("Volunteer"), `member_auditor` ("Member / Auditor"). Labels (i18n `t.committee.personaLabels`).
- **Role** = a named bundle of permissions (table `roles` + `role_permissions`). A person may hold several roles (`user_roles`).
- **Permission** = one action code (table `permissions`).
- Effective permissions come from roles only. The persona does not add permissions, but a **Member / Auditor persona is filtered down to read-only permissions** in the database (`app.has_permission`, `my_permissions`; read-only set listed in section 2.2).
- Persona is auto-set the first time a role is granted (trigger `app.ensure_membership`): `admin_treasurer` if the role is a system-admin role or has `expense.approve`/`expense.pay`; else `volunteer` if it has any of `expense.submit`, `expense.d2v_submit`, `donation.record`, `sponsorship.record`; else `member_auditor`. On later role grants the persona only moves upward (admin_treasurer > volunteer > member_auditor), never down.
- **Primary Treasurer**: a flag (`is_primary_treasurer`) on one active `admin_treasurer` membership. DB guard: Primary must hold persona `admin_treasurer`; there is a unique index of one active primary per organisation; the trigger also enforces a maximum on active admin_treasurer members (decisions.md says "max 3 active administrators"; the guard function body for that count was not read in full, so the exact number is unconfirmed from SQL).

---------------------------------------------------------------------------------------------------

## 1.1 People screen

- **Route**: `/people/` (file `src/app/(app)/people/page.tsx`).
- **Nav entry**: "People" (`t.nav.people`), shown if the person holds any of `users.manage`, `report.read`.
- **Page access check**: if the person holds neither `users.manage` nor `report.read`, the page shows title "People and committee" with sub "You do not have permission to view this page." and nothing else.
- **Title / sub** (i18n): "People and committee" / "Who is on the committee, and who may do what".
- **Tabs** (URL `?tab=members|committee|requests` is honoured on first load; default `members`):
  | Tab id | Label (i18n) | Who sees the tab |
  |---|---|---|
  | members | "Members" | everyone allowed on the page |
  | committee | "Committee history" | everyone allowed on the page |
  | requests | "Access requests" | only `users.manage` (tab hidden otherwise; note the component itself has no extra guard, so `?tab=requests` typed in the URL by a `report.read`-only user would still render it and rely on RLS: `access_requests_read` allows select only for own rows or `users.manage`) |

### 1.1.1 Members tab, two variants

The variant is chosen by `users.manage`:
- With `users.manage`: **ManageMembers** (`src/components/people/members.tsx`), the full management screen (1.1.2).
- Without (report.read only): **read-only Members list** (1.1.3).

### 1.1.2 Members tab with `users.manage` (full management)

Data loaded: roles, user_roles (non-revoked), profiles, `org_members_directory` RPC, pending `user_invites`.

**Top bar** (right aligned):
- **"Show"** dropdown button (i18n `t.people.show`), with a count badge when filters are on. Menu has two checkboxes: **"Show disabled"** and **"Show removed"** (i18n). Default: both off (only active people listed).
- **"Invite someone"** button (only when `users.manage`) opens the Invite dialog.

**Who is listed** (function `kindOf`): a person is "active" if profile status is `active` and the member status is not `inactive`. Otherwise they are "disabled" if they still hold a role, or "removed" if they hold no role. Disabled/removed people only show when the matching checkbox is on.

**Member card** (2-column grid on md+). Shows:
- Name (profile full name, else email) and email.
- Pills: "Primary Treasurer" (green, if primary), persona label (e.g. "Treasurer"), and red "Disabled" or "Removed" if not active (i18n `t.people.disabled/removed`).
- Role chips: one per held role, each with a small "x" button (aria-label "Remove <role>") that opens the "Remove this role" reason dialog. If the person has no roles: text "No role".
- Action row (only `users.manage`):
  - **"Add role"** link: opens "Add a role" dialog. RPC `grant_role(p_user_id, p_role_id)`. Toast "Role added".
  - **Persona dropdown** (aria-label "Persona"; options "Treasurer", "Volunteer", "Member / Auditor"): shown only if the person has a directory entry and is not yourself. Changing it opens the reason dialog (title "Reason", button "Confirm"). RPC `set_member_persona(p_user_id, p_persona, p_designation=null, p_reason)`. Toast "Saved". DB closes the current committee-history row and writes a new one.
  - **"Make Primary Treasurer"** link (i18n): shown only if YOU are the current Primary Treasurer, the target is not yourself, target persona is `admin_treasurer`, target status `active`, and target is not already primary. Opens reason dialog titled "Transfer the Primary Treasurer role", confirm "Confirm". RPC `transfer_primary_treasurer(p_to_user_id, p_reason)`. Toast "Primary Treasurer changed".
  - **"Enable"** link: shown instead of Deactivate when profile status is `disabled`. Dialog "Enable this person", confirm "Confirm". RPC `set_user_status(p_user_id, 'active', reason)`. Toast "Updated".
  - **"Deactivate" / "Activate"** link (i18n): shown when profile is not disabled, the person has a directory entry and is not yourself. Label is "Deactivate" if member status is active, else "Activate". Opens reason dialog (title "Reason"). RPC `set_member_status(p_user_id, 'inactive'|'active', p_reason)` (DB: reason required; cannot deactivate yourself; deactivating closes the person's open committee-history row). Toast "Saved".
  - **"Remove"** link (red): shown for anyone but yourself. Dialog "Remove from the organisation", button "Remove". RPC `remove_user(p_user_id, p_reason)` (DB: reason required; cannot remove yourself). Toast "Member removed".
- All reason dialogs: title varies, free-text reason (required by the DB; the dialog component `ReasonDialog` is shared, its internal validation was not read).

**Dialogs**
- **Invite someone** (modal "Invite someone"): fields
  | Label | Control | Required | Validation |
  |---|---|---|---|
  | Email | email input | yes | Invite button disabled unless it matches `/.+@.+\..+/`; DB also requires `@` at position >= 2 |
  | Name | text | no (not required to enable the button) | trimmed |
  | Role | select, placeholder "Choose", lists only active roles | yes | must be chosen |
  Note under the form: "A sign-in is created with a temporary password, shown to you once. Pass it on yourself; they must choose their own at first sign-in. Nothing is emailed."
  Buttons: **"Cancel"**, **"Invite"**. Invite calls RPC `invite_user(p_email, p_full_name, p_role_id)` then the edge function `create-login` (body `{email}`) which returns a one-time temporary password; then opens the "Sign-in created" dialog. If the invite works but the login fails, a toast says: "Invited, but the sign-in was not created: <reason or 'try "Create sign-in" under Waiting to join'>". Errors toast "Could not invite". The Invite dialog does NOT choose a persona (the persona is derived from the role by the `ensure_membership` trigger; the `user_invites` table has a `persona` column defaulting to 'volunteer', but the UI never sets it; what the trigger does when the invite is later accepted was not read in 018).
- **Sign-in created** (modal): text "Send this message to the person. The password is shown only now and cannot be looked up later." A read-only 11-row textarea labelled "Invitation message" (selects all on focus). Buttons **"Done"** and **"Copy message"** (copies to clipboard; toast "Message copied", or "Could not copy; select the text instead").
  **Invite message template** (i18n `t.invite.message`, English plus Bengali): 
  ```
  নমস্কার <name>!  (or "নমস্কার!" if no name) 🙏
  <org> - নিধি (Nidhi) অ্যাপে আপনাকে স্বাগত। Welcome to the <org> fund app.

  🔗 App / অ্যাপ: <origin + base path>/sign-in/
  ✉️ Email / ইমেইল: <email>
  🔑 Temporary password / সাময়িক পাসওয়ার্ড: <password>

  প্রথমবার সাইন ইন করার পর আপনাকে নিজের নতুন পাসওয়ার্ড বেছে নিতে হবে। You will be asked to choose your own password the first time you sign in.
  এই পাসওয়ার্ড অন্য কাউকে জানাবেন না। Please do not share this password.

  ধন্যবাদ / Thank you,
  <org>
  ```
  `<org>` is the `org.name` setting. The person must change the password at first sign-in (session flag `must_change_password` forces the recovery screen).
- **Add a role** (modal): field "Role" (select, placeholder "Choose", active roles only). Buttons "Cancel", "Add" (disabled until a role is chosen).
- **Remove this role**: ReasonDialog, confirm "Remove". RPC `revoke_role(p_user_id, p_role_id, p_reason)`. Toast "Role removed".
- **Cancel this invitation**: ReasonDialog, confirm "Cancel invitation". RPC `cancel_invite(p_invite_id, p_reason)`. Toast "Invitation cancelled".

**"Waiting to join" card** (shown only if there are pending invites): list rows `<email> . <role name>`. Per row, only for `users.manage`: **"Create sign-in"** (re-runs the `create-login` edge function and shows the "Sign-in created" dialog; error toast "Could not create the sign-in") and **"Cancel"** (opens "Cancel this invitation").

### 1.1.3 Members tab without `users.manage` (read-only)

- Checkbox **"Show inactive members"** (i18n `showInactive`), default off.
- One card per member from RPC `org_members_directory` (columns: user_id, full_name, persona, is_primary_treasurer, designation, status): name, designation (blank if none), pills "Primary Treasurer", persona label, and red "Inactive" if status is not active.
- No buttons. (The management buttons render only for `users.manage`.) Note: this directory is open to any active org member at the RPC level (policy comment: names and personas, not email or phone).
- Code contains a second branch in the same component that would show Persona select, "Deactivate"/"Activate", "Make Primary Treasurer" for `users.manage`, but that branch is not reached from the page (the page uses ManageMembers instead when `users.manage`).

### 1.1.4 "Committee history" tab (any allowed viewer; read-only)

- Source: table `committee_history`, newest `started_on` first. RLS: select for any active user.
- Empty state: "No history yet".
- Row: person name; line "`<designation>` . `<persona label>`" plus " . `<change_note>`" if present; right side: "Primary Treasurer" pill if primary, then "Since `<started_on>`" and, if ended, "Until `<ended_on>`" (i18n `since`/`until`).
- Rows are written by the DB: `set_member_persona` (closes open non-primary row, opens new), `transfer_primary_treasurer`, `set_member_status` (closes the row when deactivating), and `decide_access_request` (approval writes "Approved access request").
- No edit controls.

### 1.1.5 "Access requests" tab (only `users.manage`)

- Source: `access_requests` where status = 'pending', oldest first. Empty: "No requests waiting" (i18n `noRequests`).
- Row: full name; line "`<email>` . `<note>`"; **Persona select** (aria-label "Persona", options Treasurer / Volunteer / Member / Auditor, default "Volunteer"); **"Approve"** button; red **"Reject"** button.
- **Approve**: RPC `decide_access_request(p_request_id, true, p_persona, p_reason=null)`. Toast "Approved".
  **Important finding**: the client does not pass `p_role_ids`. In migration 036 the function raises "assign at least one role before approving access" when `p_role_ids` is empty, and no later migration redefines it (only 036 contains it). So, as coded, Approve from this tab would be refused by the database. Not run; derived from reading the code.
- **Reject**: opens ReasonDialog titled "Reject", confirm "Reject". RPC `decide_access_request(id, false, 'volunteer', reason)`. Toast "Rejected". DB requires a reason when rejecting. Admin/Treasurer-persona members get an in-app notification of the outcome.
- Requesters create requests on the sign-up "Join an organisation" screen (i18n `t.access`: "Join an organisation", "Ask the committee to let you in", fields "Your name", "A note for the committee", button "Send request", toast "Request sent", list "Your requests"). That screen is outside the files assigned; only i18n strings were read.

### 1.1.6 Related component: `src/components/directory.tsx` (not on /people)

Exports `DonorDirectory` and `EntityManager`; these are used on other screens (Receipts, Expenses etc.; the host screens were not read), not in /people or /admin. Documented here for completeness:
- **DonorDirectory**: search box placeholder "Search donors"; **"New donor"** button (needs `donor.write`); empty "No donors found"; rows: name (struck through when inactive), "Block X . Flat Y . phone" or "No details", category pill, **"Edit"** (needs `donor.write`); clicking the name opens a **donor history** modal (total given across all years of verified payments, "<year>: promised <amount>" pills, payments list with date, year, mode, doc no, amount, status pill; "No payments yet.").
  - Donor dialog ("New donor"/"Edit donor"): fields "Name" (required), "Block", "Flat", "Phone", "Email", "Category" (select, placeholder "None", active categories), checkbox "Show in lists". Buttons "Cancel", "Save". Toast "Donor saved".
- **EntityManager** (vendors / sponsors modal titled "Vendors" or "Sponsors"): "Add" button, list with contact summary and "Edit"; empty "None yet.". Dialog fields: "Name" (required); for sponsors also "Contact person", "Email", "Notes"; both have "Phone"; checkbox "Show in lists". Buttons "Cancel", "Save". Toast "Saved".

---------------------------------------------------------------------------------------------------

## 1.2 Admin screen

- **Route**: `/admin/` (`src/app/(app)/admin/page.tsx`). Title "Admin", subtitle = organisation name.
- **Nav entry**: "Admin", shown if the person holds any of `users.manage`, `settings.manage`, `lookups.manage`, `policy.manage`, `org.manage`. (The page itself has no whole-page guard; each tab is individually gated, and "Organisation" always appears, so a person who reaches `/admin/` by URL always sees at least Organisation, read-only.)
- **Tabs** (default `roles`; `?tab=` honoured; if the saved tab is not allowed, the first allowed tab is used, falling back to Organisation):
  | Tab id | Label | Shown when |
  |---|---|---|
  | roles | "Roles" | `users.manage` |
  | lists | "Lists" | `canAny(lookups.manage, event.manage, sponsorship.record)` |
  | settings | "Settings" | `settings.manage` |
  | rules | "Approval rules" | `policy.manage` |
  | org | "Organisation" | always |
  | audit | "Audit log" | `audit.read` |
  There is no separate "Rules (policy/thresholds)" tab beyond "Approval rules"; thresholds live in Settings. There are no other Admin tabs.

### 1.2.1 Roles tab (`users.manage`) READ-ONLY

- Text: "These are the predefined roles. A person can hold several; give them from People. What each role may do is shown here for reference and is not edited."
- One card per role (alphabetical by name, from table `roles`, includes inactive roles because no filter is applied): name; warning pill "Administrator" if `is_system_admin`; description; right side "<n> permissions". Click toggles open a 2-column list of EVERY permission code with its description, checkbox ticked if the role has it. Checkboxes are `disabled readOnly`: they cannot be changed.
- No create/edit/delete role buttons exist in the UI. (`data.saveRole`, `grantPermission`, `revokePermission` exist in `src/lib/data/admin.ts` but nothing in these screens calls them.)

### 1.2.2 Lists tab

Permission to see each list (a list button appears only if the person holds that list's perm). Pill row of list buttons across the top; first allowed is selected by default. If none allowed: "You cannot edit lists."

| List button label | Table | Perm needed | Extra fields besides Name and Order |
|---|---|---|---|
| Payment modes | payment_modes | lookups.manage | "Proof required" (checkbox), "Reference required" (checkbox), "Goes into account" (select of active accounts, placeholder "None") |
| Accounts | accounts | lookups.manage | "Type" (select: `bank`, `cash`, `pass_through` shown as "bank", "cash", "pass through"; placeholder "Choose"; required) |
| Expense categories | expense_categories | lookups.manage | none (saved through RPC `save_expense_category`, which accepts `category.manage` OR `lookups.manage`) |
| Donor categories | donor_categories | lookups.manage | "Colour (e.g. #4F46E5)" (text) |
| Payment stages | payment_stages | lookups.manage | none |
| Funded by | funded_by_types | lookups.manage | "Paid directly by a donor" (checkbox) |
| Proof types | proof_kinds | lookups.manage | none |
| Event types | event_types | event.manage | none |
| Sponsor packages | sponsorship_packages | sponsorship.record | "Usual amount" (money input, `parseAmount`; empty saves null), "Benefits" (text) |

Behaviour common to every list:
- Rows show name (struck through and muted when inactive), small pills for the boolean fields that are true, account type pill (underscores shown as spaces) and default-account name pill.
- Per row: **"Edit"** and **"Hide"/"Show"** (toggles `is_active`; toast "Updated"). Nothing is deleted.
- **"Add"** button (top right) for every list EXCEPT Accounts. For Accounts the button is replaced by the note: "One Bank and one Cash account are used for every event. Rename or switch them off here; a second Bank or Cash is not allowed." (the DB enforces the one-bank/one-cash rule; the rule's SQL was not read).
- Dialog title "Add" or "Edit"; fields: **Name** (text, required, trimmed), the list-specific fields above, **Order** (digits only, default = rows+1 for new, sort_order). Buttons "Cancel" and "Save" (disabled while saving, if Name is empty, or for Accounts if Type is not chosen). Toast "Saved". Writes: `saveLookup(table, row)` = direct insert/update on the table (RLS decides), except expense categories which use RPC `save_expense_category(p_id, p_name, p_is_active, p_sort_order)`.
- Seeded values (seed.sql, editable afterwards): accounts "Bank" (bank), "Cash box" (cash), "Donor-paid pass-through" (pass_through); payment modes Cash (Cash box, no proof, no ref), UPI (Bank, proof+ref), Bank Transfer (Bank, proof+ref), Cheque (Bank, proof, no ref); payment stages Advance, Partial Payment, Final Payment, Full Payment; funded-by "Bank Account" (not donor funded), "Direct Donor Payment" (donor funded); donor categories Internal Volunteer, External Devotee, Sponsorship; proof types Receipt, Bill, Screenshot, Acknowledgement. Expense categories, event types, sponsor packages have no seed rows in seed.sql.
- Lists that exist elsewhere and are NOT in Admin > Lists: donors, vendors, sponsors (managed through `directory.tsx` dialogs on other screens), events (Events & Funds screen), funds, ledger accounts, years (`puja_years`; one seeded "2026", 2025-11-01 to 2026-12-31).

### 1.2.3 Settings tab (`settings.manage`)

- Lists EVERY row of the `settings` table (ordered by key), one card per key: key in monospace, description below it, a monospace text box holding the value as JSON, and a **"Save"** button (quiet; enabled only when the text differs from the stored value and no save is pending). Without `settings.manage` the screen can only be reached via URL; the boxes are disabled and no Save button shows.
- Validation: text must parse as JSON (number, `"text in quotes"`, true/false, array or object). Otherwise toast: "That is not valid: use a number, "text in quotes", true/false, or JSON". Writes: direct update on `settings` (`value` where `key`). Toast "Setting saved". Keys cannot be added or deleted here (update only).
- Seeded settings (seed.sql; key = value; description):
  - Organisation/identity (public): `org.name` "Parbon Sanskritik Samity"; `org.short_name` "Parbon"; `org.tagline` "Durga Puja Fund Tracker"; `org.logo_url` "./icons/parbon-logo.svg"; `event.label` "Durga Puja"; `period.label` "Puja Year"; `currency.code` "INR"; `currency.symbol` "₹"; `locale` "en-IN"; `timezone` "Asia/Kolkata"; `number.grouping` "en-IN"; `labels.status` (JSON map of status code to display label: pending_verification, verified, rejected, void, submitted, approved, paid, cancelled, draft).
  - Thresholds/rules: `approval.threshold` 2000 (Expenses above this amount need approval); `approval.required_count` 1; `amount.min` 1; `amount.max` 10000000; `date.window_enforced` true; `date.future_allowance_days` 0; `expense.allow_unbudgeted` false; `budget.requires_approval` false; `proof.required.donation` true; `proof.required.sponsorship` true; `proof.required.expense` true; `alert.budget_pct` 85; `proof.max_bytes` 1048576; `proof.allowed_mime` ["image/webp","image/jpeg","image/png","application/pdf"].
  - UX: `quicklog.step` 500; `quicklog.chips` [500,2000,5000,15000]; `reminder.enabled` true; `reminder.interval_hours` 24; `notifications.critical` ["approval_reminder","returned"].
  - Other keys referenced in code but NOT in seed.sql (so present only if added by migrations or by hand): `thank_you.template` (read by SQL in migration 038), `ui.role_preview`, `ui.role_preview_user` (see 2.6).
  Settings seeded as `is_public` true are readable by the anonymous sign-in page.

### 1.2.4 Approval rules tab (`policy.manage` to see; edit only with `policy.manage`)

- Intro: "The first matching rule (lowest priority number) decides who must approve. Changes apply to expenses submitted afterwards; already-submitted ones keep their plan."
- Button **"New rule"** (top right; only `policy.manage`).
- Rule card: name; pills "priority N", "from <amount>" (min), "up to <amount>" (max), category name, "planned"/"not planned", amber "emergency", amber "over budget", red "off" if inactive; **"Edit"** link (only `policy.manage`); then a numbered list of steps: "<permission code with dots as spaces>, N approval(s)" and a trailing "in order" if the rule is sequential.
- **Rule dialog** ("New rule" / "Edit rule", wide):
  | Label | Control | Notes |
  |---|---|---|
  | Name | text | required (Save disabled if blank) |
  | Priority (lowest first) | numeric text | default 100; non-numeric falls back to 100 |
  | Amount from | money | blank = no minimum (null) |
  | Amount up to | money | blank = no maximum |
  | Category | select, placeholder "Any" | expense categories |
  | Planned? | select, placeholder "Either", Yes/No | tri-state |
  | Emergency? | select, placeholder "Either", Yes/No | tri-state |
  | Over budget? | select, placeholder "Either", Yes/No | tri-state |
  | heading "Who must approve" | one row per step: select "Step N: <permission description>" (options are permissions whose code starts with `expense.approve`: `expense.approve`, `expense.approve_high`) and a small numeric box "How many" | count minimum 1; default one step `expense.approve` x1 |
  | "+ Add a step" | link | adds a step; there is no remove-step button |
  | checkbox "Steps in order" | | `sequential`, default on |
  | checkbox "Active" | | `is_active`, default on |
  Buttons "Cancel", "Save" (disabled while saving or Name blank). Save writes `approval_rules` (insert or update) then each step in `approval_rule_steps` (`step_no` = position, update existing by id or insert). Toast "Rule saved". Rules cannot be deleted from the UI; deactivate via "Active".
- Maker-checker (approver is never the requester) is enforced in the database, not in this screen.

### 1.2.5 Organisation tab (always visible)

- **Organisation profile card** (everyone who can open Admin). Fields: Name, About (textarea), Address, City, State, Country, Contact email, Contact phone, Website (labels exactly: "Name", "About", "Address", "City", "State", "Country", "Contact email", "Contact phone", "Website"). All fields are optional; blanks are saved as null. Fields are disabled and the **"Save"** button hidden unless the person holds `org.manage` (code: `can('org.manage','settings.manage') || can('org.manage')`, which reduces to `org.manage`). Toast "Saved". Write: direct update of `organisations` row.
- Footer line (read-only): "Address: **<slug>** . time zone <timezone> . currency <currency_code> . <status>".
- **"Create an organisation"** card (tag "Platform"): shown only if the signed-in user exists in `platform_admins`. Text: "Creates an independent workspace with its own roles, lists and settings, and invites its first administrator." Fields: "Name" (required; typing auto-fills the slug as lowercase-hyphenated), "Address name" (the slug, required, editable), "First admin's email" (required, must match `/.+@.+\..+/`). Button **"Create"**. RPC `create_organisation(p_name, p_slug, p_admin_email)` (DB: platform admin only). Toast "Organisation created. The first admin is invited."

### 1.2.6 Audit log tab (`audit.read`)

- Without `audit.read`: "You cannot read the audit log."
- Search box placeholder "Search the log" (filters by action, table, reason, actor name). Button **"Check the chain"** (quiet; only with `integrity.read`): RPC `verify_audit_chain`; toast "Audit chain checked: <JSON result>" or the error.
- Note text: "Every change is recorded and chained so that nothing can be altered quietly. This list is read-only."
- Shows the latest 200 rows (`audit_log`, newest first): action (underscores as spaces), time `YYYY-MM-DD HH:MM`, "<actor name or 'system'> . <table>", "Reason: <reason>" when present, and up to 6 pills of changed field names. Read-only; no export.

---------------------------------------------------------------------------------------------------


---

# 3. What each persona sees


## 2.1 How persona is derived

There are three different mechanisms; they usually agree but are not the same thing:

1. **Stored persona (database)**: column `organisation_memberships.persona` (`admin_treasurer` | `volunteer` | `member_auditor`). Set automatically from the first role granted (rules in 1.0), changed by a user with `users.manage` via the Persona dropdown (`set_member_persona`), or chosen on access-request approval. Read by RPC `my_persona` (returns persona, is_primary_treasurer, designation). Used by the Home "persona band" and by database rules (e.g. only the `admin_treasurer` persona may act for someone else on an expense/D2V; a volunteer cannot pay or create an entry for another volunteer; Treasurer-persona entries auto-validate; notifications go to `admin_treasurer` members).
2. **`personaOfPerms(perms)`** (`src/lib/persona.ts`), used to LABEL people and the "View as" preview: has `expense.approve` -> `admin_treasurer`; else has any of `expense.submit`, `expense.d2v_submit`, `donation.record`, `sponsorship.record` -> `volunteer`; else `member_auditor`. It mirrors the database backfill/trigger logic (the trigger also treats `expense.pay` and system-admin roles as admin_treasurer; the client function does not).
3. **`usePersona()`** (`src/lib/persona.ts`), used for the layout of Home and the header subtitle: `expense.approve` -> `'manager'`; else any of the four entry permissions -> `'contributor'`; else `'viewer'`. Header subtitles (shell): manager "Finance command centre", contributor "Committee volunteer", viewer "Read-only transparency view".

Server-side enforcement of read-only: a `member_auditor` membership only ever keeps these permissions even if given other roles: `donor.read`, `donor.info_read`, `money.read_all`, `totals.read`, `audit.read`, `integrity.read`, `report.read`, `report.download`, `volunteer.activity_read`, `finance.detail_read`, `document.read` (function `app.is_read_only_permission`, final version in migration 041). Test file `23_role_catalogue.sql` states a Member / Auditor given an entry role cannot `donation.record`. The `admin_treasurer` and `volunteer` personas are not filtered; their permissions are exactly their roles'.

## 2.2 Permission codes (all, with descriptions as seeded)

account.transfer (Transfer money between accounts); advance.manage (Issue and settle volunteer advances); audit.read (Read the audit log); budget.approve (Approve budget lines, not your own); budget.manage (Set budget lines); category.manage (Manage expense and activity categories); document.read (View uploaded bills, receipts and payment proofs); donation.record (Record a donation payment); donation.verify (Verify or reject a donation payment, not your own); donation.void (Void a verified donation payment); donor.info_read (View sensitive donor details); donor.read (See the donor list); donor.write (Add or edit donors); event.close (Close completed events and confirm carry-forward); event.manage (Create and edit events and their members); expense.approve (Approve or reject an expense, not your own); expense.approve_high (Approve high-value or unplanned expenses as an authorised committee member); expense.d2v_submit (Record a vendor payment made directly); expense.disburse (Mark approved reimbursement requests as paid); expense.pay (Pay / post an expense); expense.submit (Submit an expense); expense.verify_d2v (Verify, return, or reject volunteer-recorded direct vendor payments); expense.void (Void an expense payment or cancel any expense); finance.detail_read (View additional financial details and breakdowns); fund.manage (Create funds and allocate them to events); integrity.read (Read integrity checks); journal.post (Post and reverse manual journal entries); lookups.manage (Change lookup lists); money.read_all (See every donation, expense and ledger entry); obo.submit (Submit transactions on behalf of another person); org.manage (Edit the organisation profile and public page settings); policy.manage (Edit approval policies); proof.upload (Attach receipts and screenshots); reconcile.manage (Import bank statements and reconcile); report.download (Download financial reports in PDF format); report.publish (Publish a report snapshot to the public page); report.read (Read financial statements); settings.manage (Change settings); sponsorship.record (Record sponsors, commitments and payments); sponsorship.verify (Verify or reject a sponsorship payment, not your own); sponsorship.void (Void a verified sponsorship payment); totals.read (See dashboard totals); users.manage (Invite users, grant and revoke roles, edit role permissions); vendor.write (Add or edit vendors); volunteer.activity_read (View volunteer activity summaries); year.close (Close a year); year.manage (Open a year, set opening balances); year.reopen (Reopen a closed year).
(Compiled from grep of the `insert into public.permissions` statements across migrations; a couple of descriptions are paraphrased where two migrations word them differently. Whether every code above exists in the final table was not verified by running anything.)

## 2.3 Predefined roles

### 2.3.1 The v2.0 catalogue (seed.sql and `supabase/dev/role-catalogue.sql`)

Twelve roles per docs/decisions.md; "No role is named after a persona." Created by seed.sql (new database) or by the dev script (existing database; adds missing roles and links only, never removes).

| Role | Description (as seeded) | Permissions |
|---|---|---|
| Administrator (system admin; seed only: `is_system_admin` true) | Full access to configuration, users, financial records, approvals, budgets, reports and events | seed.sql: EVERY permission in `permissions` at seed time (cross join). In dev, the old "Admin / Treasurer" role was renamed Administrator in place and the dev script gives it `expense.d2v_submit` and `document.read`. |
| Donation Manager | Create and manage donation commitments and collection entries | donation.record, donor.read, donor.write, proof.upload |
| Sponsorship Manager | Create and manage sponsorship commitments, fulfilments and direct vendor sponsorship records | sponsorship.record, proof.upload |
| Expense Manager | Submit and manage expense and reimbursement requests | expense.submit, vendor.write, proof.upload |
| Direct Vendor Payment Submitter | Record vendor payments made directly, with supporting evidence | expense.d2v_submit, proof.upload |
| OBO Submitter | Create transactions on behalf of another person (Created By / Created For) | obo.submit. The dev script sets `is_active = false` on it (report card 2026-12-08: OBO off for the MVP); seed.sql leaves it active. |
| Financial Overview Viewer | View the overall financial position, event-wise collections and expenditure | totals.read, report.read |
| Transaction Viewer | View donation, sponsorship and expense transaction details | money.read_all |
| Donor Information Viewer | View donor names, contact information and contribution details | donor.read, donor.info_read |
| Supporting Documents Viewer | View uploaded bills, receipts and payment proofs | document.read |
| Volunteer Activity Viewer | View volunteer-wise activities and submissions | volunteer.activity_read |
| Auditor | Read-only bundle: detailed records, reports, supporting documents and audit history | totals.read, report.read, report.download, money.read_all, donor.read, donor.info_read, finance.detail_read, volunteer.activity_read, document.read, audit.read, integrity.read (seed: the old `auditor` role renamed "Auditor", plus the extra links; the dev script creates/links the same set; dev script also renames a role called "Reader" to "Auditor". docs/decisions.md still calls it "Reader"; the code says Auditor.) |

The dev script also deletes `totals.read` from Donation Manager, Sponsorship Manager, Expense Manager and Direct Vendor Payment Submitter (entry roles do not see fund totals). seed.sql never gives those four roles `totals.read`.

Dev data note (docs/decisions.md): "Volunteer" and "Member / Auditor" roles were switched off (not deleted) and their holders given catalogue roles; Direct Vendor Payment Submitter is not granted by default.

### 2.3.2 Legacy five-role model (seed.sql, used by database tests)

| Role | Permissions |
|---|---|
| volunteer | donor.read, donor.write, vendor.write, donation.record, expense.submit, proof.upload, totals.read, sponsorship.record, expense.d2v_submit |
| committee | volunteer's set plus budget.approve, money.read_all, report.read |
| treasurer | committee-like entry set plus expense.approve, budget.approve, money.read_all, expense.pay, donation.void, expense.void, budget.manage, audit.read, integrity.read, year.close, sponsorship.void, event.manage, fund.manage, journal.post, account.transfer, advance.manage, reconcile.manage, report.read, donation.verify, expense.verify_d2v, expense.disburse, event.close, category.manage, report.download, obo.submit, donor.info_read, volunteer.activity_read, finance.detail_read, expense.d2v_submit, document.read |
| admin (system admin) | donor.read, money.read_all, totals.read, audit.read, integrity.read, users.manage, settings.manage, lookups.manage, year.manage, year.reopen, expense.approve, expense.approve_high, org.manage, event.manage, policy.manage, report.read, report.publish, donation.verify, expense.verify_d2v, expense.disburse, event.close, category.manage, report.download, obo.submit, donor.info_read, volunteer.activity_read, finance.detail_read, expense.d2v_submit, document.read |
Per docs/decisions.md these exist for the database tests only.

## 2.4 Effective permissions per persona (default expectation)

Persona does not grant permissions; the roles a person holds do. The table shows the usual holding.

| | Treasurer / Admin (`admin_treasurer`) | Volunteer (`volunteer`) | Member / Auditor (`member_auditor`) |
|---|---|---|---|
| Typical roles | Administrator (all permissions) | Any mix of Donation Manager, Sponsorship Manager, Expense Manager, Direct Vendor Payment Submitter (and optionally OBO Submitter, which is inactive in dev) | Auditor and/or Financial Overview Viewer, Transaction Viewer, Donor Information Viewer, Supporting Documents Viewer, Volunteer Activity Viewer |
| Effective permissions | all | donation.record, donor.read, donor.write, proof.upload, sponsorship.record, expense.submit, vendor.write, expense.d2v_submit (union of those four roles); no totals.read | Only the read-only set in 2.1 that their roles contain. If Auditor: totals.read, report.read, report.download, money.read_all, donor.read, donor.info_read, finance.detail_read, volunteer.activity_read, document.read, audit.read, integrity.read. Any edit/approve permission on their roles is dropped by the database. |
| Client `usePersona()` | manager | contributor | viewer |
| DB stored persona example | admin_treasurer | volunteer | member_auditor |

A cross-case to be aware of (derived from the code, not tested): if a person has the stored persona `volunteer` but also holds the Administrator role, the database does not filter them (only `member_auditor` is filtered), so their permissions and client view would be manager-like while the persona band (from the stored persona) says "Volunteer view".

## 2.5 Navigation, Home and screen visibility per persona

### 2.5.1 How the menu is built
- Bottom bar / desktop tab strip (`TABS` in shell.tsx): "Home", "Money In & Out" (`/ledger/`), "Events & Funds" (`/events/`), "Approvals" (only with `expense.approve`). Bottom bar also has a "More" button; on desktop the header has an "apps" button titled "More screens and settings".
- "More" sheet lists every item in `NAV` (src/components/nav.ts) not already in the tabs, filtered by `any` permissions: Action Centre, My Activity, Validation, Receipts, Expenses, Money, Plan, Documents, Reports, People, Admin, Account. `Home` has no permission filter, `Action Centre` and `Account` have none. Sheet also shows an organisation switcher (only if the user has more than one organisation), "Appearance", a note, and "Sign out".
- NAV `any` rules: My Activity (`/activity/`): donation.record, expense.submit, report.read. Validation (`/validation/`): donation.verify, donation.record. Receipts: donor.read, donation.record, sponsorship.record, money.read_all. Expenses: expense.submit, money.read_all, expense.d2v_submit, expense.approve, expense.pay, expense.verify_d2v. Approvals: expense.approve (with a badge of pending work). Money: money.read_all, account.transfer. Plan: budget.manage, event.manage, fund.manage, money.read_all. Documents: money.read_all, proof.upload, document.read. Reports: report.read. People: users.manage, report.read. Admin: users.manage, settings.manage, lookups.manage, policy.manage, org.manage.
- "Money In & Out" and "Events & Funds" tabs have no permission gate in the tab definition; what each shows depends on its own page logic (those pages were not in scope; on Events the "New event" button needs `event.manage`).
- Header: Search icon (all), Beginner guide (all), bell/Approvals icon with count (only usePersona manager), theme toggle, More. Year selector "Year" shows current and previous year plus "Older years (N)...".

### 2.5.2 Home screen by permission (`src/app/(app)/home/page.tsx`)
- If the person lacks `totals.read` (the default for Volunteer): Home shows a simple card: organisation name, "Your entries for this year.", the My Activity card, a "My Activity" button, and (if `expense.submit` or `expense.d2v_submit`) a "Claims" button linking to Expenses > reimbursements. The hero shows "Record a donation or submit an expense from the menu; the Treasurer validates them." and "Fund totals are shown to people with the financial overview role." No fund balance is shown.
- If the person has `totals.read` (Administrator, Auditor, Financial Overview Viewer): full dashboard: hero "Actual money held" with the cash/bank total; KPI cards "Income received", "Total spent", "Event budget left"; "Fund health in four lines" (Actual money held, Net surplus, Expected promises, Unpaid bills); "Recent financial activity" with "See full ledger".
- **Treasurer/Admin (manager)**: persona band reads "Treasurer view" with "<n> waiting for you" and an "Open Action Centre" button; hero quick tiles "Receive" (needs `donation.record`), "Expense" (`expense.submit`), "Pledge" (`sponsorship.record` or `donor.write`) and "Analytics & Ledger"; extra panels "Needs your attention" (with inline **"Approve"** buttons for submitted expenses waiting on you; this calls `approve` directly) and "Alerts (n)" (budget %, flags, unreconciled entries, year-on-year); header bell with pending approvals count.
- **Volunteer (contributor)**: band reads "Volunteer view", "Record a donation or submit an expense from the menu; the Treasurer validates them." with "Open Action Centre"; hero tiles "Cash in" and "Log bill" (labels differ for contributors) plus "Pledge" and "View ledger"; if they hold a cash advance: card "Cash advance from the treasurer" with "Given upfront", "Bills and returns", "Cash left with you" and a "Submit a bill" button (needs `expense.submit`); panel "My submitted bills" with status pills. No approval or alert panels.
- **Member / Auditor (viewer)**: band reads "Read-only view", "You can see everything but cannot change anything." (no Action Centre button) plus a banner "Verified transparency summary: You can see how the community's money is held and used. Nothing here can be changed."; hero shows "Transparency view . verified committee ledger" with a "Read only" badge and no entry tiles; header bell hidden. If their roles lack `totals.read`, they get the same simple "Your entries" card as above.
- Every persona can use the **"Share"** button on Home (renders the dashboard as an image and shares/downloads it).

### 2.5.3 Matrix: screens and features by persona

Assumptions: Treasurer/Admin = Administrator role (every permission). Volunteer = Donation Manager + Sponsorship Manager + Expense Manager + Direct Vendor Payment Submitter. Member/Auditor = Auditor role (the most they can hold; narrower viewer roles show fewer items). "partial" means it depends on the exact roles held. Visibility of nav items is derived from the `any` lists in nav.ts; page-internal button logic was read only for the screens in scope (People, Admin, Home, Account view-as), so other screens' internal buttons are marked "not read".

| Screen / feature | Treasurer / Admin | Volunteer | Member / Auditor |
|---|---|---|---|
| Home | Yes, full dashboard + Needs your attention + Alerts + inline Approve | Yes, but "Your entries" card only (no totals); advance card if they hold an advance | Yes, read-only transparency dashboard if `totals.read` (Auditor has it) |
| Persona band text | "Treasurer view" | "Volunteer view" | "Read-only view" |
| Money In & Out tab (/ledger/) | Yes (tab always shown; page not read) | Tab shown (page not read) | Tab shown (page not read) |
| Events & Funds tab (/events/) | Yes; "New event" with `event.manage` | Tab shown; no "New event" (needs `event.manage`) | Tab shown; no "New event" |
| Approvals (tab, bell, /approvals/) | Yes (`expense.approve`) | No | No |
| Action Centre (/actions/) | Yes | Yes (no permission gate in nav; contents not read) | Yes in nav; band hides the "Open Action Centre" button for this persona |
| My Activity (/activity/) | Yes | Yes | Yes (via `report.read`) |
| Validation (/validation/) | Yes | Shown (nav allows `donation.record`); validating needs `donation.verify` (not held) so presumably view only; page not read | No (unless holds `donation.verify`/`donation.record`, which the database removes for this persona) |
| Receipts (/receipts/) | Yes | Yes | Yes (read) |
| Expenses (/expenses/) | Yes | Yes (submit own; "Claims" shortcut) | Yes (read via `money.read_all`) |
| Quick entry tiles on Home: Receive / Expense / Pledge | Yes / Yes / Yes | Yes / Yes / Yes (by permission) | No (tiles replaced by "Read only" badge) |
| Money (/money/) | Yes | No | Yes (read via `money.read_all`) |
| Plan (/plan/) | Yes | No | Yes (read via `money.read_all`) |
| Documents (/documents/) | Yes | Yes (`proof.upload`) | Yes (`money.read_all`, `document.read`) |
| Reports (/reports/) | Yes | No | Yes (`report.read`); download if `report.download` (Auditor has it) |
| People (/people/) | Yes, full management | No (no `users.manage`/`report.read`) | Yes, read-only (Members list + Committee history; no Access requests tab, no buttons) |
| People > Members tab | Manage: Invite someone, Add role, remove role, Persona, Activate/Deactivate, Make Primary Treasurer, Enable, Remove, Show filters | Hidden | Read-only list, "Show inactive members" |
| People > Committee history | Yes | Hidden | Yes (read-only) |
| People > Access requests | Yes | Hidden | Hidden |
| Admin (/admin/) | Yes | No | No (none of the five admin perms) |
| Admin > Roles | Yes (read-only reference list) | No | No |
| Admin > Lists | Yes, all nine lists (Event types needs `event.manage`, Sponsor packages `sponsorship.record`, rest `lookups.manage`) | Not reachable via nav; if opened by URL, a volunteer with `sponsorship.record` would see only "Sponsor packages" | No |
| Admin > Settings | Yes (edit) | No | No |
| Admin > Approval rules | Yes (edit) | No | No |
| Admin > Organisation | Yes, editable (`org.manage`); "Create an organisation" only for platform admins | Not reachable via nav; if opened by URL, read-only | Not reachable via nav; if opened by URL, read-only |
| Admin > Audit log | Yes (with "Check the chain" if `integrity.read`) | No | Auditor holds `audit.read` and `integrity.read`, but the Admin nav item is hidden without one of the five admin perms, so only reachable by typing `/admin/?tab=audit`, where Audit log and Organisation tabs would show (unconfirmed in a browser) |
| Account (/account/) | Yes; "View as another user" card only for the named preview user (2.6) | Yes | Yes |
| Search (header icon) | Yes | Yes | Yes |
| Can change data at all | Yes (subject to maker-checker) | Yes for own entries (donation, sponsorship record, expense, direct vendor payment); cannot approve, pay, verify others, or manage users | No: every write permission is removed by the database for this persona |
| Read-only? | No | Partly (entries only) | Yes, fully |

## 2.6 "View as" feature

Two entry points, one mechanism, both developer previews, not product features (docs/decisions.md):
1. **PreviewBar** (top of every page, shell.tsx): a "View" label with a dropdown (aria-label "View as") that offers: "Me . Desktop view" (hint "Your own view"), then for each persona that has an active person, "<Treasurer|Volunteer|Member / Auditor> . Desktop view" (hint "Read only, as <name>"), then the same set with "Mobile app (390 px)" (a phone-sized frame, hint "Phone-sized frame"). One entry per persona, chosen as the first active other person whose permissions map to that persona (via `personaOfPerms`). It is previewing by persona, not by role.
2. **ViewAsPicker** (bottom of the Account screen): card "View as another user" with text "See the screens and buttons that person gets. You stay signed in as yourself, so this is read only: nothing can be saved. To try a role end to end, sign in as that user." A search box "Search people or roles", then a list of active people other than yourself with their persona label and email, each with a **"View as"** button (aria-label "View as <name>"). Empty: "No one else to view as."; loading: "Loading…".

**Who can use it** (`session.tsx`): all three must be true: the user holds `users.manage`; the setting `ui.role_preview` equals the number 1; the setting `ui.role_preview_user` equals the signed-in user's id. Otherwise both controls are hidden and any stored preview is ignored. These two settings are not in seed.sql. Setting `ui.role_preview` to 0 hides the controls.

**What changes while on**:
- `perms`/`can`/`canAny` come from the chosen person's roles (their role-permission union), so nav, tabs, buttons and Home layout follow that person. Note: it uses the union of role permissions as listed, and does NOT apply the `member_auditor` read-only filter that the database applies, so a Member/Auditor preview shows the permission set of that person's roles as stored (unconfirmed whether this can differ in practice).
- A sticky amber banner shows: "Viewing as <name> (<persona label>) . read only" with an **"Exit"** button.
- The header greeting uses the previewed person's first name.
- The Home persona band uses the persona derived from the previewed permissions (`personaOfPerms`), not the database's answer for you; pending work count is shown as 0.
- Read-only: while previewing, every non-GET request is blocked in the client with HTTP 403 and message "You are viewing as another user (read only). Exit that view to make changes." Exceptions allowed: these RPCs (`READ_ONLY_RPC`): list_joinable_organisations, my_access_requests, org_members_directory, balance_sheet, cash_flow, dashboard_totals, find_duplicate_expenses, income_expenditure, my_pending_work, my_persona, my_action_items, volunteer_activity, global_search, event_closing_summary, my_permissions, suggest_matches, verify_audit_chain, year_on_year, log_event; and signed-URL storage reads. All other RPCs, table writes, edge functions and storage uploads are refused. The block is client-side only; the database still sees you as yourself (so reads return what YOU may read, not what the previewed person may read).
- It is audited: starting calls RPC `log_event('view_as.start', {target_user_id})`, exiting calls `log_event('view_as.stop', ...)`.
- State persists in `sessionStorage` key `nidhi.viewas` (cleared on exit, sign-out or switching organisation).


---

# 4. Features currently enabled in the UI

Enabled = reachable by a normal signed-in user with the right permission. "Built but hidden" = code exists but no button or link reaches it.

## 4.1 Enabled

**Sign-in and access**
- Email + password sign-in, forgot/reset password, forced new password on first sign-in, optional biometric (Face ID / fingerprint) lock.
- Access request: a signed-in person with no organisation can ask the committee to let them in; Treasurer approves or rejects under People.
- Organisation switcher (only when you belong to more than one) and year selector (current, previous, "Older years").
- Installable PWA, light/dark theme toggle, beginner guide, global search (donors, bills, receipts, sponsors, vendors).

**Money in**
- Record a donation (cash posts at once; non-cash waits for Treasurer validation), with donor, category, mode, date, proof.
- Record a sponsor payment against a commitment (posts at once), including partial payments.
- Record "sponsor paid a vendor directly" (counts toward the commitment; no money through our accounts).
- Pledge / sponsorship commitment, with optional restricted-to-event earmark.
- Validation screen: validate or reject donations (single, selected, all); cash handover (volunteer submits, Treasurer accepts or disputes).
- Receipts list with donor and mode filters.

**Money out**
- Submit an expense (bill) with category, activity, vendor, proof; returned-for-correction and resubmit.
- Quick Log sheet: Receive, Expense, direct-to-vendor and reimbursement-on-behalf entry modes.
- Approvals: approve / return / reject expenses and reimbursements (above the threshold needs approve_high; maker-checker).
- Mark paid, void (Treasurer), post-payment amount correction, direct-vendor payment verification (Treasurer-only switch for direct payment).
- Claims: reimbursements and "paid to vendor directly" tabs inside Expenses.
- Cash advances to volunteers (shown on the volunteer Home card).

**Money held**
- Accounts: exactly one Bank and one Cash account; **Transfer Cash to Bank** (fixed direction, blocked if more than the cash held).
- Money In & Out ledger with filters and event filter.
- Events & Funds: per-event allocated / spent / committed / raised, bank and cash balances, **New event** (Treasurer/Admin).

**Planning**
- Plan: Budget (per-category lines), Events (create, edit, activate, close), Funds, Years (open a new year).
- Activity budgets per event (suggest, then publish).
- Event closing: closing report, restricted-fund earmarking, saved immutable snapshot, carry-forward to the next activated event.

**Reporting**
- Ten agreed report tabs (Income & expenditure, Donation collection, Sponsorship, Expense, Activity budget vs actual, Bank & Cash, Donor-wise, Volunteer activity, Outstanding commitments, Reimbursements & payments due) plus "More" reports.
- "Save as PDF" for people with `report.download`. Home "Share" image of the dashboard.
- Documents library of bills and proof.

**People and Admin**
- People: members, committee history, access requests, persona, primary Treasurer, activate / deactivate, role assignment, invite message (English + Bengali).
- Admin: Lists (nine managed lists), Settings, Approval rules, Roles (read-only predefined roles), Organisation, Audit log with hash-chain check.
- Account: profile, notification preferences, security, View as (developer preview, restricted to one named user).

**Cross-cutting**
- Action Centre (everything waiting for you), My Activity, notification reminders, audit log of every workflow call, persona-based Home.

## 4.2 Built but hidden or not reachable (from the audit)
- `/expenses/new/` has one mode only; direct-to-vendor and reimbursement-on-behalf exist only inside Quick Log. The direct-payment form in the claims panel has no button, and the "Paid to vendor directly" tab has no create button.
- `/money/` shows only the Accounts tab; Advances, Journal and Reconcile are hidden. `/money/statement/` is reachable only by typing the URL.
- Reports: Balance sheet, Trial balance and "Reimbursements owed" have no button. CSV export is switched off.
- `/ledger/` has no export.
- Push notifications: the row always reads "Not available yet on this device" (no VAPID key configured).
- `bell.tsx` is dead code; the header bell is just an Approvals shortcut for the manager persona.
- Custom roles: the database functions exist but the screen is read-only (predefined roles only).
- Sponsorship "cancelled" status exists but nothing can set it.

---

# 5. Simplification candidates (observations, not decisions)

1. **Two screens for the same job.** Events & Funds (`/events/`) and Plan > Events show the same events with different capabilities; Money In & Out, Money and Expenses overlap on "where did the money go". Merging Plan and Events & Funds would remove one tab.
2. **Hidden code that still has to be maintained**: Advances, Journal, Reconcile, statements, the direct-payment form, balance sheet / trial balance, custom-role functions. Either surface or delete them.
3. **Three places to enter an expense** (`/expenses/new`, Quick Log, claims panel) with different modes in each. One entry point with a mode choice would be clearer.
4. **Event status can be edited directly** in the Edit dialog, which bypasses the closing checks and the saved closing summary (rule gap F in section 1.20). Setting it to completed should go through Close event only.
5. **Docs out of date**: `nidhi-business-overview.md` still says cash waits for validation and that roles can be created; the code and `decisions.md` say otherwise (gaps B, C).
6. **UI stricter than the database**: cash donations need a proof file in the forms though the database makes it optional (gap A).
7. **Looks like bugs worth a check**: People "Approve" for an access request calls `decide_access_request` without role ids, which migration 036 refuses; the New event dialog shows a Status field that is not sent; Action Centre donation items open Receipts instead of Validation; Quick Log has an unreachable "Choose how it was paid" error; search results for sponsor and vendor link to Home; the More sheet carries a leftover "keep their earlier design" line.
8. **Persona edge case**: a volunteer-persona person who also holds the Administrator role sees a manager-like app under a "Volunteer view" label.


---

# 6. Verified in a browser and against the dev database (2026-12-09)

**How:** the built app (`out/`) was opened in a desktop Chromium window via Playwright, once per persona, with the same mocked Supabase responses the e2e suite uses (so it checks which screens, tabs and buttons each permission set gets, not real data). Permission sets were read from the dev database: Treasurer = all 48 permission codes; Volunteer = Donation + Sponsorship + Expense Manager + Direct Vendor Payment Submitter; Auditor = the Auditor role. The dev database was read with SELECT only. No browser session as a real user was possible (no password), so real-data screens were not seen.

## 6.1 Database facts (dev, read-only)
- Migrations applied: **up to 045**. **046 is not applied**, so `event_closing_summaries` and `report_data` do not exist yet: the closing report, saved closing summary and the new report tabs will error against this database until 046 is applied.
- `supabase/dev/role-catalogue.sql` **has been applied**: roles Administrator, Auditor, Direct Vendor Payment Submitter, Donation Manager, Donor Information Viewer, Expense Manager, Financial Overview Viewer, Sponsorship Manager, Supporting Documents Viewer, Transaction Viewer, Volunteer Activity Viewer are active; OBO Submitter, Volunteer, committee, treasurer and Member / Auditor are inactive.
- Accounts: Bank (85,585.36), Cash box (21,100.00), and a pass-through "Paid by Donor" (0). Total real money 106,685.36, matching your figure.
- Years: 2026 and 2027, both open. Events: only **Durga Puja 2026** (completed, in 2026). **2027 has no events.** Event types: only **Test Event**.
- Why your new "event" did not show: it was an event type (a category), and Events & Funds lists events of the year selected in the header (2026 has the one completed event; 2027 has none). The New event button was added afterwards.
- Memberships by persona: 3 Treasurer/Admin, 4 Volunteer, 5 Member/Auditor. Settings: `approval.threshold` = 2000; `ui.role_preview` = 1, `ui.role_preview_user` set to one user id (so View as is available to that one person only).

## 6.2 What the browser run confirmed
- **More menu, Treasurer:** Action Centre, My Activity, Validation, Receipts, Expenses, Money, Plan, Documents, Reports, People, Admin, Account. **Volunteer:** Action Centre, My Activity, **Validation**, Receipts, Expenses, Documents, Account (no Money, Plan, Reports, People, Admin). **Auditor:** Action Centre, My Activity, Receipts, Expenses, Money, Plan, Documents, Reports, People, Account (no Validation, no Admin).
- **Tabs per screen (Treasurer):** Validation: Donations, Cash handover. Receipts: Donations, Donor promises, Sponsors, Donors. Expenses: Expenses, Reimbursements, Paid to vendor directly (plus a Vendors button). Money: **Accounts only**, with the single button "Transfer Cash to Bank". Plan: Budget, Events, Funds, Year. Documents: All, Bills, Payment proofs, Donations, Sponsors. People: Members, Committee history, Access requests. Admin: Roles, Lists, Settings, Approval rules, Organisation, Audit log.
- **Reports tabs (Treasurer and Auditor): 17.** The ten agreed (Income & expenditure statement, Donation collection, Sponsorships, Expenses, Budget vs actual, Bank & Cash, Donor-wise, Volunteer activity, Outstanding commitments, Reimbursements & payments due) and seven more (Cash flow, By event, Payables, Restricted funds, Year on year, Exceptions, Books check). Volunteer: no tabs (empty page if opened by URL).
- **Events & Funds:** the only action is **New event**, shown to the Treasurer only.
- **Auditor:** every entry page (`/receipts/new/`, `/receipts/sponsor-payment/`, `/receipts/vendor-sponsorship/`, `/expenses/new/`) opens with its title but with **no save button**. Expenses shows the list with no tabs. `/people/` shows Members and Committee history only. `/admin/` typed by hand shows **Organisation and Audit log**.
- **Volunteer:** `/admin/` typed by hand shows **Lists (Sponsor packages only) and Organisation**. Validation shows both tabs but no Validate/Reject buttons.
- **Direct-URL reach:** `/plan/`, `/money/`, `/events/` and `/ledger/` open for all three personas if typed, even where the menu hides them. In the real app the database's row-level security decides what data comes back; this probe used mocked data so it cannot show that.
- **Account:** Treasurer sees "View as Other Person" (only because the preview setting names this user); everyone sees Light / Dark / Automatic, Check for updates, Sign out.

## 6.3 Corrections to earlier sections
- Section 3 (persona matrix) said Validation is "presumably view only" for a volunteer: confirmed, both tabs show with no action buttons.
- Section 3 said the Auditor reaches Admin only by typing the address: confirmed (Organisation and Audit log tabs).
- `/claims/` is not in any menu but opens for all three personas by URL (Treasurer gets Approve / Return for correction / Reject buttons).
- A People button on the Treasurer's member row had the label "Remove undefined" in the probe; this may come from the mock's sample data, but check with a real member whose name or role is missing.
- Not verifiable here: real-data behaviour (closing report, carry-forward, new reports) because migration 046 is not applied to the dev database.

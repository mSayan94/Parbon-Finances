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

## Still open (needed before the matching phase)

- Names for the public frontend repo and the private backend repo; backend visibility.
- Dev and prod Supabase projects (none created yet) and a container runtime for local Supabase.
- Real users and their roles (needed for Phase 2).
- Which copy of the workbook is the latest (the `50_Personal/...` copy differs from the Downloads/repo copy).
- What to do with the finished Sheets-direct version on `pwa-migration`: archive on a tag or keep running until cut-over.

## Verified against current Supabase docs (Phase 0)

- **Passkeys:** Supabase Auth passkeys are in **beta** (announced 28 May 2026), configured under Authentication → Passkeys with relying-party ID, display name and allowed origins; JS has `registerPasskey()` and `signInWithPasskey()`. Passkeys as an MFA factor are not generally available. Treat as an **optional** second method; keep a local biometric unlock fallback. Origin-bound, so a domain move means re-enrolment.
  <https://supabase.com/docs/guides/auth/passkeys>, <https://supabase.com/changelog/46458-passkeys-for-supabase-auth-beta>
- **Local dev:** `supabase start` needs a running Docker-compatible runtime (Docker Desktop, OrbStack, Rancher Desktop, Podman, colima), about 7 GB RAM. An experimental native runtime exists for Apple-silicon Macs and Linux without containers.
  <https://supabase.com/docs/guides/local-development>
- **Free plan:** 500 MB database and 1 GB file storage per project (50 MB max upload), 2 active projects, pause after about a week of low activity (restorable for 90 days), **no automatic backups**.
  <https://supabase.com/pricing>
- Not yet re-verified (needed in Phase 1/4): RLS performance patterns, Storage policy syntax, Realtime filters, Edge Function invite flow.

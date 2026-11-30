# Phase 1: database (schema, RLS, workflow functions, audit, ledger)

Nothing here has been applied to any Supabase project. It is tested on a throwaway local Postgres
(`npm run test:db`, 186 assertions) plus 17 static checks.

## Review in this order
1. `supabase/migrations/20260101000002_access.sql`: permissions catalogue (fixed in code), roles / role_permissions (data), `has_permission()`.
2. `..._012/013/014_*_functions.sql`: the only way money tables are written (record / verify / reject / void donation; submit / approve / reject / cancel / pay / void expense; proofs; budget; year; roles).
3. `..._016_rls_and_grants.sql`: who can read what. Money tables have no write policy and no write grant.
4. `..._009_audit.sql` and `..._010_guards.sql`: hash chain, immutability, closed-year lock, last-admin protection.
5. `supabase/seed.sql`: starting data (the only place names, labels and the currency symbol appear).
6. `..._015_views.sql`: derived figures (balances, pledge status, budget vs actual, fund summary, integrity checks, flags).

## Choices you may want to change
- **Approval rule:** up to the threshold (setting `approval.threshold`, seed 2000) an expense is auto-approved; above it needs `approval.required_count` (seed 1) distinct approvers who are not the submitter.
- **Maker-checker is strict:** whoever records a donation cannot verify or reject it, and whoever submits an expense cannot approve it. A one-person committee cannot verify their own entries, so you need at least two people with verify rights.
- **Proof before verification** comes from each payment mode's `requires_proof` flag. **Paying an expense** needs a bill attached to the expense, or a `no bill` reason (flagged in `v_flags`).
- **Cash vs bank:** the account comes from the payment mode's default account at posting time. Cash donations go to the Cash box.
- **Donor-funded expense payments** post in and out through the pass-through account (net zero) and count as both received (for the donor) and spent (for the category).
- **Pledge status** adds `overpaid`; a pledge with nothing verified is `pending` even if committed is 0 (the sheet called that "Received in Full").
- **Net movement** in the fund summary is the real change in bank + cash (the sheet's figure ignored the donor-funded inflow but counted its outflow).
- **Reversals** are dated on the day the void is made and stay in the original year.
- **Volunteers** see the donor list (needed for autocomplete, including phone/email if entered), their own entries, and dashboard totals through `dashboard_totals()`.

## Known limits
- Denied attempts roll back with their transaction, so they are not in the audit log by themselves. The client should call `log_event('denied', ...)` when it catches one.
- The audit chain is serialised with an advisory lock, so audit writes are one at a time (fine at this size).
- Storage (bucket and policies) is Phase 4. Attachment rows and rules are here; file paths are not validated yet.
- Tests use a small assertion helper in `supabase/tests/support/mini_tap.sql`, not pgTAP (building pgTAP from source was blocked here). They are plain SQL and run on any Postgres. Real Supabase behaviours that are only stubbed locally (`auth.users`, `auth.uid()`, default grants) still need one run against the dev project.
- First admin: there is no way to create the first admin from the app. Insert one `user_roles` row as the database owner after the first user is invited (Phase 2 automates this).

## Run
`npm run test:db` (needs `brew install postgresql@17`).

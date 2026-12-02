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

| Release | Item | State |
|---|---|---|
| 1 | Tenancy schema, RLS, guards, memberships | **Database implemented, tested** (26 isolation assertions; 254 total pass on a scratch Postgres). **Not applied to the dev Supabase project yet.** |
| 1 | `create_organisation` + clone default lookups/roles, invite first admin | Not started |
| 1 | Events, financial-year screens, org settings UI | Not started (financial years exist as `puja_years`) |
| 1 | Next.js app, auth, org switcher, PWA shell | Not started |
| 2 | Donations, pledges, expenses, approvals, budgets, proofs | **Exist in the database** (pre-Nidhi); no UI in the new stack |
| 2 | Sponsorships, funds and event allocations, vendors UI, configurable multi-stage approval policies | Not started |
| 3 | Chart of accounts, journal entries/lines, transfers, advances, reconciliation | Not started (today: append-only `ledger_entries` per account) |

## Known gaps in what is built
- `set_user_status` still disables a profile globally; with several organisations it should end only the membership.
- `verify_audit_chain()` walks the single global chain (returns counts only). Per-organisation chains are a later option.
- `organisation_id` on `audit_log` is not part of the row hash.
- The legacy vanilla PWA does not send `x-organisation-id`; it keeps working only while the user belongs to one organisation.

## Next steps, in order
1. Apply 020 and 021 to the dev project (needs your go-ahead; the retrofit touches existing data).
2. `create_organisation` and clone-from-template, platform admin.
3. Events, funds and allocations, sponsorships; then the double-entry ledger (Release 3).
4. Scaffold the Next.js app and port screens against the same database.

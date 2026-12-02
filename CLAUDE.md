# Parbon Fund Tracker: working notes

Treasurer's app for a community's annual Durga Puja. v2 moves it from a Google Sheet to
Supabase (Postgres) behind an installable PWA, a static Next.js + TypeScript app at the repo root (`src/`).
Decisions: `docs/decisions.md`. Product spec: `docs/nidhi-spec.md`; status: `docs/nidhi-roadmap.md`.

## How we work
- Phased (0-7). Stop for the treasurer's review after each phase. Small commits on branches (`v2/phase-N`). Never touch production, never push without being asked.
- Never commit secrets, the service-role key, or real donor/financial data (`*.xlsx`, `*.csv`, `import-data/`, `docs/private/` are gitignored). This repo is public.
- Record decisions in `docs/decisions.md`. Assumptions are provisional until the treasurer confirms.

## Non-negotiables
1. Posted money is immutable: void/reverse + new entry. No hard deletes on business tables.
2. The client never writes money tables. Writes go through `SECURITY DEFINER` functions (`set search_path = ''`) that check permission and workflow state.
3. Maker-checker (approver != requester) enforced in the database for expenses. Receipts (donations, sponsorship payments) post instantly by the treasurer's decision, see `docs/decisions.md`.
4. RLS on every table, default deny. Permissions come from tables, not JWT claims.
5. Money `numeric(14,2)`, business dates `date`, instants `timestamptz`. Balances are derived from the append-only ledger.
6. Schema only as versioned SQL migrations. Separate dev and prod projects.
7. Hash-chained append-only audit log; must move intact to a later database.

## Golden rule: nothing hard-coded
Years, donor categories, payment modes, stages, accounts, expense categories, roles, permissions, thresholds, org name, currency, labels are admin-managed data. They may appear as literals only in `seed.sql`, test fixtures and the i18n layer. CI must fail otherwise. Statuses are a fixed state machine in code; their display labels come from settings.

## Code conventions
- Screens talk only to `src/lib/data.ts` (reads from RLS-filtered views, writes only via RPC); one Supabase client sits behind it.
- Static export (`output: 'export'`); relative paths; origin-specific values only in `src/lib/config.ts` (anon key + URL; no secrets).
- UI wording only in `src/lib/i18n.ts`; business labels, currency and org name come from settings.
- The org switcher sets `x-organisation-id` (`src/lib/supabase.ts`); the database enforces it.
- Amounts and dates are never parsed from locale text; dates are plain `YYYY-MM-DD`.
- The old vanilla PWA and the Apps Script backend were deleted on `v2/nidhi-app`; the PWA stays in git history (last commit `693fc1b`) and the Sheets-direct version on branch `pwa-migration`. Do not reuse either backend.

## Testing
Database: SQL tests (`npm run test:db`). App: `npm run typecheck`, `test:static`, `test:unit` (Vitest), `test:e2e` (Playwright against `out/` with mocked Supabase, 360/390/412 px + desktop; run `npm run build` first). Say what could not be tested (no real Android phone here).

## Database conventions (Phase 1)
- New table => add it to `20260101000016_rls_and_grants.sql`-style grants and enable RLS; tests fail otherwise. Money tables get no write policy.
- New workflow function => `security definer`, `set search_path = ''`, `app.require_permission(...)` first, `app.audit_ctx('name', reason)` at start and `app.audit_ctx(null, null)` at the end, then grant execute to `authenticated` (default is revoked).
- Business values never go in migrations (checked by `tests/static/no-hardcode.test.mjs`); they are seed rows or settings.
- `npm run test:db` runs the SQL tests on a scratch local Postgres.

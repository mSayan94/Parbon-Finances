# Local development plan (Phase 0)

Current machine: macOS, Node 25, Homebrew present. **No Docker or Supabase CLI installed.**

## Options (pick one)

1. **OrbStack or colima + Supabase CLI (recommended).** `brew install orbstack supabase/tap/supabase`, then `supabase init`, `supabase start`. Needs about 7 GB free RAM. Full local stack: Postgres, Auth, Storage, Realtime, Edge Functions. Required for the pgTAP and Playwright suites in the brief.
2. **Experimental native runtime** (Apple silicon, no containers). Documented by Supabase as experimental; fine as a fallback.
3. **Dev cloud project** (free plan, 500 MB DB, pauses after about a week idle, no backups). Works without Docker but tests then hit a shared cloud database; keep it disposable.

## Repo split (to confirm names)
- Public frontend: static PWA, `src/lib/config.ts` with anon key + URL only, GitHub Actions to Pages.
- Database: `supabase/` (migrations, seed, SQL tests). Private data and notes: `docs/private/` (gitignored).

Until the backend repo exists, Phase 1 SQL is drafted on a branch of this repo and moved over; no secrets or data are committed.

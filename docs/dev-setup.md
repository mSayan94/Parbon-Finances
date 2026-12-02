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

## Test users and "View as"

- `supabase/dev/test-users.sql` creates one sign-in per role (`test.<role>@example.test`) in the **dev** project only. The password is passed on the command line and is never stored in the repository:
  `psql "$DATABASE_URL" -v pw="'choose-a-password'" -f supabase/dev/test-users.sql` (safe to run again; new roles get a user too).
- An admin (permission `users.manage`) can open Account → "View as another user". The app then shows that person's screens and buttons with a banner. It is read only: the admin is still signed in as themselves, so every write is refused in `src/lib/supabase.ts` (default deny). Data that the database filters per person (for example a volunteer's own records) still reflects the admin's access. To test a role end to end, sign in as its test user.
- Starting and stopping a view is written to the audit log (`view_as.start`, `view_as.stop`).

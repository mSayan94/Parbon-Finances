# Parbon Finances (Nidhi)

Donation, expense and budget tracker for **Parbon Sanskritik Samity**'s annual Durga Puja, growing into
**Nidhi (নিধি)**, a multi-tenant finance platform for non-profits. An installable PWA on Supabase (Postgres).

- Working rules and non-negotiables: [CLAUDE.md](CLAUDE.md)
- Decisions: [docs/decisions.md](docs/decisions.md) · Nidhi status: [docs/nidhi-roadmap.md](docs/nidhi-roadmap.md) · Product spec: [docs/nidhi-spec.md](docs/nidhi-spec.md)
- Deploying: [docs/deploy.md](docs/deploy.md) · Local setup: [docs/dev-setup.md](docs/dev-setup.md)

## Layout

```
src/         The app (Next.js App Router, TypeScript, Tailwind; static export).
  app/         routes: (auth)/sign-in, (app)/home, receipts, expenses, approvals, money, plan, reports, admin, account
  lib/         data.ts (the only database access), supabase.ts (client + x-organisation-id), session.tsx, biometric.ts, push.ts, config.ts, i18n.ts
  components/  shell (rail + bottom bar), charts, pwa, gate/lock
public/      manifest, icons, sw.template.js (stamped into out/sw.js at build)
config/      Test settings (Vitest, Playwright). Next.js, PostCSS and TypeScript settings must stay at the root.
supabase/    The database: versioned migrations, seed data, SQL tests.
tests/       static/ file-level checks · e2e/ Playwright (against out/, mocked Supabase)
scripts/     db-test.sh, build-sw.mjs, make-icons.py, assets/
docs/        decisions, roadmap, spec, deploy and setup notes · archive/ old notes · private/ (gitignored)
.github/     CI: typecheck, tests, build, then deploy out/ to GitHub Pages
```

## Working on it

```sh
npm install && npx playwright install chromium
npm run dev          # http://localhost:3000 (the service worker only runs in a production build)
npm run build        # static site in out/
npm test             # static checks + unit tests
npm run test:e2e     # browser tests at 360/390/412 px and desktop (run npm run build first)
npm run test:db      # database tests on a scratch local Postgres (needs postgresql@17)
npm run icons        # regenerate public/icons from scripts/assets/logo-source.jpg
```

Set `NEXT_PUBLIC_BASE_PATH=/<repo>` when building for a GitHub Pages project site (CI does).

## Rules that never bend

Money tables are append-only and written only through `SECURITY DEFINER` functions; every table has
row-level security; maker-checker is enforced in the database; every organisation's data is isolated
(`organisation_id`, restrictive RLS and guard triggers); nothing business-specific is hard-coded.
See [CLAUDE.md](CLAUDE.md).

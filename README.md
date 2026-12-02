# Parbon Finances (Nidhi)

Donation, expense and budget tracker for **Parbon Sanskritik Samity**'s annual Durga Puja, growing into
**Nidhi (নিধি)**, a multi-tenant finance platform for non-profits. An installable PWA on Supabase (Postgres).

- Working rules and non-negotiables: [CLAUDE.md](CLAUDE.md)
- Decisions: [docs/decisions.md](docs/decisions.md) · Nidhi status: [docs/nidhi-roadmap.md](docs/nidhi-roadmap.md) · Product spec: [docs/nidhi-spec.md](docs/nidhi-spec.md)
- Deploying: [docs/deploy.md](docs/deploy.md) · Local setup: [docs/dev-setup.md](docs/dev-setup.md)

## Layout

```
web/         The installable app. Static files, no build step; this folder is what GitHub Pages serves.
  index.html, config.js, sw.js, manifest.webmanifest, js/, icons/
supabase/    The database: versioned migrations, seed data, SQL tests.
  migrations/  schema, RLS, workflow functions, audit, tenancy
  tests/       SQL tests (npm run test:db)
tests/       static/ file-level checks · e2e/ Playwright browser tests · server.mjs test server
scripts/     db-test.sh, release.sh (version bump), make-icons.py, assets/
docs/        decisions, roadmap, spec, deploy and setup notes · archive/ old notes · private/ (gitignored)
legacy/      The old single-file page. Removed once every screen is migrated.
.github/     CI: tests, then deploy web/ to GitHub Pages
```

## Working on it

```sh
npm install && npx playwright install chromium
npm run serve        # quick look at web/ on http://localhost:8123
npm test             # static checks + browser tests
npm run test:db      # database tests on a scratch local Postgres (needs postgresql@17)
./scripts/release.sh 2.3.0   # bump the app and service-worker versions together
npm run icons        # regenerate web/icons from scripts/assets/logo-source.jpg
```

Browser tests serve `web/` under `/Parbon-Finances/`, the way GitHub Pages serves a project site, so a wrong
relative path or service-worker scope fails here and not in production.

## Rules that never bend

Money tables are append-only and written only through `SECURITY DEFINER` functions; every table has
row-level security; maker-checker is enforced in the database; every organisation's data is isolated
(`organisation_id`, restrictive RLS and guard triggers); nothing business-specific is hard-coded.
See [CLAUDE.md](CLAUDE.md).

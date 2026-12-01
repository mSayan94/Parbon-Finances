# Deploying

The app is static files; the data lives in Supabase. Nothing here is secret: `config.js` holds the
project URL and the **publishable** key only. Never put a service-role/secret key anywhere in this repo.

## Run locally
`npm run serve`, then open <http://localhost:8123/>. In Supabase → Authentication → URL Configuration,
add `http://localhost:8123` to the redirect URLs so confirmation and reset emails come back to the app.

## Publish (GitHub Pages)
1. Repo Settings → Pages → Source: **GitHub Actions** (once).
2. Merge to `main`. `.github/workflows/pages.yml` runs the tests, then publishes.
3. In Supabase → Authentication → URL Configuration set **Site URL** to the Pages address and add it to
   the redirect URLs.
4. Each release: `./scripts/release.sh <version>` (keeps config.js, sw.js and package.json in step so
   installed phones see "Update available").

## Database
Migrations are in `supabase/migrations/`, applied in order. Seed data (`supabase/seed.sql`) is for a new
empty project only. Use the Session pooler connection string from `.env` (never committed).

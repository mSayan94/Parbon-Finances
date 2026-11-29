# Parbon Finances

Donation, expense and budget tracker for **Parbon Sanskritik Samity**'s annual
Durga Puja. An installable web app (PWA) that reads and writes a Google Sheet
through a small Apps Script API.

- **Deploying it:** [DEPLOY.md](DEPLOY.md)
- **Live app:** published by GitHub Pages from `main`

## How it fits together

```
Phone (installed PWA)
  └─ index.html + js/ + sw.js          ← this repository, on GitHub Pages
        │  POST text/plain, one shared passcode
        ▼
     Apps Script web app (Api.gs → Code.gs)   ← NOT in this repository
        ▼
     Google Sheet                              ← the system of record
```

The spreadsheet is the only place data lives. The app caches the last figures
it loaded so it opens offline, but it never treats that copy as authoritative.

## Layout

| Path | What it is |
|---|---|
| `index.html` | the whole app — markup, styles, and the dashboard/list/form logic |
| `config.js` | the API address and the version number. **Public. No secrets.** |
| `js/api.js` | `gsRun()` over `fetch`, and the passcode lock screen |
| `js/pwa.js` | service worker registration, update banner, install button |
| `sw.js` | the service worker: offline shell, and never a stale deploy |
| `manifest.webmanifest` | makes it installable |
| `icons/` | generated from `scripts/logo-source.jpg` by `npm run icons` |
| `scripts/` | icon generation, the version bump, and the one-off migration script |
| `tests/static/` | file-level checks — versions in step, no secrets, nothing absolute |
| `tests/e2e/` | Playwright: the real app in a real browser against a mocked API |
| `legacy/` | the previous single-file Apps Script page, kept for reference |
| `apps-script/` | **gitignored.** Local copy of the Apps Script side |

There is no build step. The files in the repository root are the files the
browser gets.

## Working on it

```sh
npm install
npx playwright install chromium

npm run serve        # http://localhost:8123 — quick look, no service worker scope
npm test             # static checks + the browser suite
npm run test:static  # just the fast file-level checks
npm run icons        # regenerate icons/ from the source logo
```

`npm test` serves the app under `/Parbon-Finances/` on purpose, because that is
how GitHub Pages serves a project site. Served from the root, a wrong relative
path or a wrong service-worker scope would pass every test and only break in
production.

To use it against the real sheet locally, put the `/exec` URL in `config.js` (or
leave it empty and paste it into the lock screen on first launch).

## The rules the numbers follow

These are the invariants; `tests/e2e/dashboard.spec.js` checks each one against
a fixed dataset.

- **Fund balance** = balance carried forward + collected − spent. It must match
  the sheet's bank balance.
- **Collected** counts money received through the bank or in cash *and* money a
  donor paid straight to a vendor. **Yet to collect** = pledged − collected.
- **Cash in hand** = cash received (from the Payments Log, net of corrections) −
  cash spent. **In bank** is the rest of the balance, so the two always add up.
- **A donation paid straight to a vendor** counts as both a donation and an
  expense, and belongs to neither cash nor bank.
- **Logging a payment for an existing donor** (same year, same name, ignoring
  case and spacing) adds to their row rather than creating a second one. Their
  committed amount only ever goes up this way; notes are appended.
- **The Payments Log** holds one row per payment, so instalments are exact. The
  log always totals to what the Donations sheet says.
- **Dates** cross the wire as `YYYY-MM-DD` strings in both directions, never as
  `Date` objects. "Today" means the phone's local date.

## Still to come

1. Real accounts: username + password, then fingerprint. Read §1 of
   [DEPLOY.md](DEPLOY.md) first — a fingerprint is tied to the web address it
   was registered at and cannot be moved.
2. A storage adapter, so the Sheet can be swapped for a database later.
3. Request de-duplication in `Api.gs` — see §2.6 of [DEPLOY.md](DEPLOY.md).

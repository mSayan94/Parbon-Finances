# Deploying the Parbon Fund Tracker

Two halves, deployed separately: the **API** (Google Apps Script, private) and
the **app** (this repository, published by GitHub Pages).

Do them in this order. Step 3 cannot be tested until step 2 works.

---

## 1. Before anything else: pick the final web address

An installed app and, later, any registered fingerprint are tied to the exact
web address they were installed from. `yourname.github.io/Parbon-Finances/` and
`parbon.example.com` are different origins as far as the browser is concerned,
so moving later means, for every person using it:

- uninstalling and re-installing the app,
- typing the passcode in again,
- and — once fingerprint login exists — **registering the fingerprint again**.
  There is no way to move a registered fingerprint to a new address. None. The
  standard has no mechanism for it.

So: **if a custom domain is coming, set it up before telling anyone to install
the app.** If the domain is not available yet, use GitHub Pages now and accept
one round of re-installs later — just don't register fingerprints until the
address is final.

The code itself is address-independent (every path is relative, the endpoint is
in one config file), so the *move* is easy. It is the installs and the saved
passcodes that are not.

---

## 2. The Apps Script API

### 2.1 Put the code in place

1. Open the script at script.google.com (check the account switcher, top right,
   matches the account that owns the spreadsheet).
2. `Code.gs` — paste in the copy from `apps-script/Code.gs` in this repository.
   Confirm `doGet` is named `legacyDoGet_`; a project may only have one `doGet`,
   and the API deployment must never serve the old HTML page.
3. `Api.gs` — add it as a new script file.
4. Project Settings → check **"Enable Chrome V8 runtime"** is on. The old Rhino
   runtime stopped executing in January 2026.

### 2.2 Set the passcode

Project Settings → Script Properties → Add:

| Property | Value |
|---|---|
| `APP_PASSCODE` | the shared passcode |

Never put it in the code, and never in this repository. `Api.gs` is written to
fail closed if the property is missing, so an unset passcode denies everything
rather than allowing everything.

### 2.3 Deploy

**Deploy → New deployment → Web app**

| Setting | Value | Why |
|---|---|---|
| Execute as | **Me** | the script needs the spreadsheet owner's access |
| Who has access | **Anyone** | see below |

**"Anyone" and "Anyone with Google account" are not interchangeable here.**
"Anyone with Google account" answers an unauthenticated cross-origin request
with a redirect to a Google login page on a different origin, which the browser
refuses to follow — the app would fail with an unexplainable error. It must be
**Anyone**.

That means the `/exec` URL is a public, unauthenticated endpoint. The passcode
check inside `doPost` is the only thing protecting the data. Treat the URL as
public, because it is.

Copy the `/exec` URL it gives you. A `/dev` URL will not work — it is only ever
accessible to accounts with edit access to the script.

### 2.4 Check it before going further

Open the `/exec` URL in a browser. You should see:

```json
{"ok":true,"service":"Parbon Fund Tracker API", ...}
```

Then check the cross-origin path actually works, which the browser test above
does *not* cover:

```sh
curl -s -D- -o /dev/null -L \
  -H 'Origin: https://YOURNAME.github.io' \
  -H 'Content-Type: text/plain' \
  -d '{"action":"ping","args":[],"passcode":"YOUR_PASSCODE"}' \
  'https://script.google.com/macros/s/.../exec'
```

Look for `access-control-allow-origin: *` on **both** hops — the 302 and the
200 it redirects to. If the second hop does not carry it, the app cannot talk to
the API from a browser and nothing below will work.

### 2.5 Releasing changes later — this one matters

**Deploy → Manage deployments → ✏️ (pencil) → Version: New version → Deploy**

That keeps the same `/exec` URL. Clicking **"New deployment"** instead mints a
**brand new URL**, and every phone with the app installed is still pointing at
the old one. (The app fetches `config.js` from the network before its cached
copy specifically so a corrected address can still reach those phones — but it
is far easier not to break it.)

Separately: the **old** deployment that serves the legacy HTML page must never
have "New version" clicked on it, or it stops serving the page. Retire it once
everyone has moved to the new app.

### 2.6 One change still outstanding: duplicate writes

Apps Script answers a `POST` with a redirect, and **the write has already
happened by the time that redirect is sent**. So a timeout, a dropped
connection, or a phone going to sleep mid-save does *not* mean the donation was
not recorded — and tapping Save again would record it twice. On a donation
ledger that is a silently wrong total.

The app already sends a `requestId` with every call. `Api.gs` should use it:

```js
// In doPost, after parsing the request and checking the passcode, and only for
// the actions that WRITE (addDonation, updateDonation, deleteDonation,
// addExpense, updateExpense, deleteExpense):
function withIdempotency_(requestId, action, fn) {
  if (!requestId) return fn();                       // older client, nothing to do
  var cache = CacheService.getScriptCache();
  var key = 'req:' + requestId;
  var seen = cache.get(key);
  if (seen) return JSON.parse(seen);                 // already applied — replay the answer
  var result = fn();
  cache.put(key, JSON.stringify(result), 21600);     // 6 hours, the cache maximum
  return result;
}
```

Until that is in place, a save that times out needs checking by hand before it
is retried. The app says so in the error message rather than pretending the
save failed.

---

## 3. The app on GitHub Pages

### 3.1 Point it at the API

Edit `config.js`:

```js
API_BASE_URL: 'https://script.google.com/macros/s/..../exec',
```

This file is public. The endpoint is not a secret (it is a public URL either
way), but the passcode must never go in here.

If you would rather not publish the endpoint at all, leave `API_BASE_URL` empty:
the app then asks for the address once on first launch and remembers it on that
device. That is one more thing for each person to paste in, and it is the only
way to keep the URL out of a public repository.

### 3.2 Publish

Settings → Pages → Source: **Deploy from a branch** → `main` / `/ (root)`.

GitHub Pages on a free account requires the repository to be **public**. The
site is public regardless of the repository's visibility. `apps-script/` and
every `.gs` file are in `.gitignore` for that reason — `Code.gs` contains the
spreadsheet's file ID, which is the entire dataset. `npm run test:static`
re-checks this on every run.

Give it a minute, then open `https://YOURNAME.github.io/Parbon-Finances/`.

### 3.3 Install it on the phone

Android Chrome: the app shows its own **"Install this app on your phone"**
button at the bottom of the Budget tab once Chrome considers it installable.
Otherwise: ⋮ → Add to Home screen.

iPhone Safari: Share → Add to Home Screen. iOS will not copy anything the app
has saved in Safari into the installed app, so **expect to type the passcode
again on first launch of the installed version**.

### 3.4 Releasing an update

```sh
./scripts/release.sh 2.0.1      # bumps config.js, sw.js and package.json together
npm test                        # static checks + browser suite
git commit -am "Release v2.0.1"
git push
```

**Always bump the version.** A browser only installs a new service worker if
`sw.js` comes back byte-different from the copy it already has. Change the app
without bumping, and every phone keeps serving the old cached version with no
banner and no clue anything is newer — which is exactly the stale-deployment
problem that has bitten this project before.

After pushing, the app checks for the update on its next launch and offers an
**"Update available — Refresh"** banner. It never updates silently: that could
throw away a half-typed donation. There is also a **"Check for updates"** button
on the Budget tab, because the very first load after a deploy is still answered
by the old worker while the new one installs in the background.

Check the version at the bottom of the Budget tab to confirm what is actually
running.

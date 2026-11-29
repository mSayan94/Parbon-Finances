# Deploying the Parbon Fund Tracker

There is **no backend**. The app is static files on GitHub Pages. It signs in to
Google in the browser and reads/writes your Google Sheet directly through the
Google Sheets API. Nothing runs in Apps Script, and nothing runs on a server.

Access control is Google's: only an account the spreadsheet is shared with can
read or write it. The spreadsheet itself stays private.

---

## 1. One-time Google setup (about 10 minutes)

You need a free **OAuth client ID**. It identifies this app to Google; it is not
a secret and opens nothing by itself.

1. Go to <https://console.cloud.google.com> and sign in with the Google account
   that owns the spreadsheet. Create a new project (name it anything).
2. **APIs & Services → Library** → search **Google Sheets API** → **Enable**.
3. **APIs & Services → OAuth consent screen** (or *Google Auth Platform*):
   - User type **External**, app name e.g. "Parbon Fund Tracker", your email.
   - Add the scope `.../auth/spreadsheets` (Google Sheets API, read/write).
   - Under **Test users**, add your own Google account.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type **Web application**.
   - **Authorised JavaScript origins** — origin only, no path, no trailing slash:
     - `https://YOURNAME.github.io`
     - `http://localhost:8123` (only if you want to test locally)
   - No redirect URI is needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`).

**About the 7-day catch.** While the consent screen is in *Testing* status,
Google makes you consent again roughly every 7 days. For a one-person app you
can instead click **Publish app**. Because the Sheets scope is "sensitive",
Google will show an "unverified app" warning at sign-in (Advanced → *Go to
Parbon Fund Tracker*). That is expected for a private app you own. Check
Google's current rules in the console, as they change.

The spreadsheet must be a **native Google Sheet** (File → Save as Google Sheets
if the link says `rtpof=true`), and the account you sign in with must be its
owner or an editor.

## 2. Publish the app

Settings → Pages → **Deploy from a branch** → `main` / `/ (root)`. On a free
GitHub account the repository must be **public**. That is safe here: the repo
holds no data and no secrets, and `npm run test:static` fails if a Google file
ID or a passcode ever lands in a published file.

Then open `https://YOURNAME.github.io/Parbon-Finances/`.

## 3. First launch

The sign-in screen asks for two things, once, and remembers them on that device:

- the **Google client ID** from step 1, and
- the **spreadsheet link** (paste the whole URL from the browser).

Then **Sign in with Google**. If you would rather not type them on every device,
put them in `config.js` (`GOOGLE_CLIENT_ID`, `SHEET_ID`). Neither is secret, but
the static tests intentionally fail if a sheet ID is committed, so a per-device
entry is the default.

## 4. Install on the phone

Android Chrome: use the **Install** button at the bottom of the Budget tab, or
⋮ → Add to Home screen. iPhone Safari: Share → Add to Home Screen. An installed
iPhone app does not share Safari's saved data, so sign in again on first launch.

## 5. Releasing an update

```sh
./scripts/release.sh 2.0.1      # bumps config.js, sw.js and package.json together
npm test
git commit -am "Release v2.0.1" && git push
```

**Always bump the version.** A browser only installs a new service worker if
`sw.js` is byte-different, so without a bump phones keep the old cached app and
nobody is told. The app checks on every launch and shows an **Update available**
banner; it never updates silently, because that could discard a half-typed
donation. The Budget tab shows the running version and has **Check for updates**.

## 6. Moving to a custom domain later

No code change: every path is relative. Add the new origin to the OAuth client's
**Authorised JavaScript origins**, then reinstall the app and sign in again on
each device. (The old passcode and fingerprint ideas are gone, so there is
nothing else tied to the address.)

## 7. Things to know

- **Writes are not locked.** Apps Script had `LockService`; a browser app does
  not. Saves from one device are queued, which covers a single treasurer. Two
  devices saving in the same second can overwrite each other.
- **A timeout may still have saved.** If Google is slow, the app says the change
  may have gone through. Check the list before entering it again.
- **Deleting a donation** clears its input cells but leaves the row, as before.
  The old rule is unchanged: rows after a blank donor name are not read, so avoid
  leaving gaps in the middle of Donations.
- **Do not sort** the Donations or Expenses tabs. The Bank Ledger mirror
  formulas are positional.
- The old Apps Script project is no longer used. Once you've confirmed the app
  works, you can delete it and its deployments. `apps-script/` here is a
  gitignored local copy of `Code.gs` and can be deleted too.

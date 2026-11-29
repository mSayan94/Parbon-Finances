#!/usr/bin/env python3
"""Derive the PWA's index.html from the legacy Apps Script page.

Run once:  python3 scripts/build-index.py

This exists so the move off Apps Script is reviewable. The legacy page in
legacy/index.legacy.html is 1,695 lines of already-approved design and business
logic; retyping it would be the single most likely way to silently break a
business rule. So every change below is an exact, asserted replacement, and
anything not listed here is carried over byte-for-byte.

It is a one-shot migration, not part of a build pipeline: after this runs,
index.html is the real source file and this script is only a record of what was
changed and why.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "legacy" / "index.legacy.html"
DST = ROOT / "index.html"

src = SRC.read_text()
edits = []


def sub(label, old, new, count=1):
    """Replace `old` exactly `count` times, or fail loudly."""
    global src
    found = src.count(old)
    if found != count:
        print(f"FAIL [{label}]: expected {count} occurrence(s), found {found}", file=sys.stderr)
        sys.exit(1)
    src = src.replace(old, new, count)
    edits.append(label)


# ---------------------------------------------------------------------------
# 1. <head>: real manifest + icon files instead of the in-page blob trick,
#    plus the iOS meta tags the manifest cannot cover.
# ---------------------------------------------------------------------------
sub(
    "head: manifest + icons + ios meta",
    """<link id="manifest-link" rel="manifest">
<link id="icon-link" rel="icon">
<link id="touch-icon-link" rel="apple-touch-icon">""",
    """<meta name="description" content="Durga Puja donation, expense and budget tracker for Parbon Sanskritik Samity.">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="icon" href="./icons/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="./icons/favicon-16.png" sizes="16x16" type="image/png">
<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">
<!-- iOS ignores the manifest for Add to Home Screen, so it needs telling separately. -->
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Parbon Fund">""",
)

# ---------------------------------------------------------------------------
# 2. Styles for the three things the static app needs that the Apps Script page
#    did not: a lock screen, an update banner, and an app footer.
# ---------------------------------------------------------------------------
NEW_CSS = """
  /* ---- Update banner: sits under the header, same shape as the
     connection banner but in brand colours, because an available update
     is news rather than a problem. ---- */
  .update-banner{
    display:flex; align-items:center; justify-content:space-between; gap:10px;
    background:var(--primary); color:var(--on-primary);
    font-size:12px; font-weight:600;
    padding:9px 16px; z-index:19;
  }
  .update-banner.hidden{display:none;}
  .update-banner .ub-actions{display:flex; align-items:center; gap:6px; flex-shrink:0;}
  .update-banner button{
    border:none; border-radius:8px; padding:5px 12px;
    font-size:11.5px; font-weight:700; cursor:pointer; font-family:inherit;
    background:var(--on-primary); color:var(--primary);
  }
  .update-banner button.ghost{
    background:transparent; color:var(--on-primary);
    border:1px solid var(--pill); padding:4px 10px;
  }

  /* ---- App footer, at the bottom of the Budget tab: version number,
     the install button, and a way to forget the passcode on this device. ---- */
  .app-foot{
    margin:22px 0 10px; padding-top:16px; border-top:1px solid var(--border);
    display:flex; flex-direction:column; align-items:center; gap:10px; text-align:center;
  }
  .foot-install{
    width:100%; background:var(--primary); color:var(--on-primary);
    border:none; border-radius:12px; padding:13px; font-size:14px; font-weight:600;
    font-family:inherit; cursor:pointer;
  }
  .foot-meta{font-size:11.5px; color:var(--text-muted);}
  .foot-link{
    background:none; border:none; color:var(--text-muted); font-family:inherit;
    font-size:11.5px; text-decoration:underline; cursor:pointer; padding:4px;
  }

  /* ---- Lock screen. Opaque and full-screen: the dashboard behind it has
     no data in it yet, and nothing of the accounts should be readable
     until the passcode is in. ---- */
  .pf-lock{
    position:fixed; inset:0; z-index:200;
    background:var(--bg); color:var(--text);
    display:none; align-items:center; justify-content:center;
    padding:24px calc(20px + env(safe-area-inset-left,0px));
    padding-top:calc(24px + env(safe-area-inset-top,0px));
    padding-bottom:calc(24px + env(safe-area-inset-bottom,0px));
    overflow-y:auto;
  }
  .pf-lock.open{display:flex;}
  html.pf-locked, html.pf-locked body{overflow:hidden;}
  .pf-lock-card{
    width:100%; max-width:360px;
    display:flex; flex-direction:column; align-items:stretch; gap:14px;
  }
  .pf-lock-logo{
    width:72px; height:72px; border-radius:18px; object-fit:cover; align-self:center;
    box-shadow:0 2px 10px rgba(0,0,0,0.18);
  }
  .pf-lock-title{font-size:22px; font-weight:600; text-align:center; letter-spacing:-0.01em;}
  .pf-lock-sub{font-size:13px; color:var(--text-muted); text-align:center; margin-top:-8px;}
  .pf-lock-note{
    background:var(--danger-bg); color:var(--danger);
    border-radius:10px; padding:10px 12px; font-size:12.5px; font-weight:600;
  }
  .pf-lock-field{display:flex; flex-direction:column; gap:6px;}
  .pf-lock-field label{font-size:12.5px; font-weight:600; color:var(--text-muted);}
  .pf-lock-field small{font-size:11px; color:var(--text-muted); line-height:1.45;}
  .pf-lock-field input{
    width:100%; background:var(--surface); color:var(--text);
    border:1px solid var(--border); border-radius:12px;
    padding:13px 14px; font-size:16px; font-family:inherit;
  }
  .pf-lock-field input:focus{outline:2px solid var(--primary); outline-offset:-1px;}
  .pf-lock-btn{
    background:var(--primary); color:var(--on-primary);
    border:none; border-radius:12px; padding:14px;
    font-size:15px; font-weight:600; font-family:inherit; cursor:pointer;
  }
  .pf-lock-btn:disabled{opacity:.6; cursor:default;}
  .pf-lock-foot{font-size:11px; color:var(--text-muted); text-align:center;}
</style>"""
sub("css: lock screen, update banner, footer", "\n</style>", NEW_CSS)

# ---------------------------------------------------------------------------
# 3. Markup: update banner, and a static footer inside the Budget tab. The
#    footer has to sit OUTSIDE the element renderBudgetTab() rewrites, or its
#    click handlers would be thrown away on every refresh.
# ---------------------------------------------------------------------------
sub(
    "markup: update banner",
    """  <div id="connBanner" class="conn-banner hidden">
    <span>Showing previously loaded data — couldn't reach the sheet.</span>
    <button id="connReloadBtn">Reload</button>
  </div>""",
    """  <div id="connBanner" class="conn-banner hidden">
    <span>Showing previously loaded data — couldn't reach the sheet.</span>
    <button id="connReloadBtn">Reload</button>
  </div>

  <div id="updateBanner" class="update-banner hidden">
    <span>Update available</span>
    <span class="ub-actions">
      <button id="updateBtn">Refresh</button>
      <button id="updateDismiss" class="ghost" aria-label="Dismiss">Later</button>
    </span>
  </div>""",
)

sub(
    "markup: budget body + app footer",
    """    <!-- BUDGET -->
    <section class="view" id="view-budget"></section>""",
    """    <!-- BUDGET -->
    <section class="view" id="view-budget">
      <div id="view-budget-body"></div>
      <footer class="app-foot">
        <button class="foot-install" id="installBtn" hidden>Install this app on your phone</button>
        <div class="foot-meta">Parbon Fund Tracker &middot; <span id="appVersion">v…</span></div>
        <button class="foot-link" id="lockBtn">Lock this device</button>
      </footer>
    </section>""",
)

sub(
    "render: budget writes into its own body element",
    "  document.getElementById('view-budget').innerHTML = h;",
    "  document.getElementById('view-budget-body').innerHTML = h;",
)

# ---------------------------------------------------------------------------
# 4. Load config + api + pwa before the app script. Plain classic scripts in
#    order, so gsRun and PF exist by the time the app's boot lines run.
# ---------------------------------------------------------------------------
sub(
    "scripts: config, api, pwa",
    "<script>\n/* =========================================================\n   THEME",
    """<!-- Endpoint + version. Public by design: no secrets in here. -->
<script src="./config.js"></script>
<!-- Replaces google.script.run. Defines gsRun() and the passcode lock screen. -->
<script src="./js/api.js"></script>
<!-- Service worker registration, update banner, install button. -->
<script src="./js/pwa.js"></script>
<script>
/* =========================================================
   THEME""",
)

# ---------------------------------------------------------------------------
# 5. Keep the Android status bar in step with the chosen theme. The manifest's
#    theme_color only covers the default; the in-app toggle has to say so too.
# ---------------------------------------------------------------------------
sub(
    "theme: sync theme-color meta",
    """  const isDark = mode === 'dark' || (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.getElementById('themeToggle').innerHTML = isDark ? THEME_ICONS.light : THEME_ICONS.dark;
}""",
    """  const isDark = mode === 'dark' || (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.getElementById('themeToggle').innerHTML = isDark ? THEME_ICONS.light : THEME_ICONS.dark;
  // Installed on a phone the page fills the screen, so the browser/status bar
  // tint comes from here rather than from the manifest's theme_color.
  const meta = document.querySelector('meta[name="theme-color"]');
  if(meta) meta.setAttribute('content', isDark ? '#161210' : '#7E2A3B');
}""",
)

# ---------------------------------------------------------------------------
# 6. The in-page manifest blob is gone — there is a real manifest.webmanifest
#    now. LOGO_URI stays: the dashboard snapshot renders inside an SVG
#    <foreignObject>, which cannot load external images, so the logo on the
#    dashboard has to remain a data URI or it vanishes from every saved report.
# ---------------------------------------------------------------------------
sub(
    "js: drop in-page manifest header comment",
    """/* =========================================================
   INSTALLABLE ICON + MANIFEST (single-file PWA trick)
========================================================= */""",
    """/* =========================================================
   BRAND LOGO
   Kept as a data URI, not a file in icons/. The dashboard snapshot draws
   the page inside an SVG <foreignObject>, and that context cannot load
   external images — a <img src="./icons/..."> would come out blank in
   every saved report. The manifest and favicons use the real PNG files.
========================================================= */""",
)

MANIFEST_IIFE_START = "\n(function setupManifest(){"
MANIFEST_IIFE_END = "})();\n"
start = src.find(MANIFEST_IIFE_START)
if start == -1:
    print("FAIL [js: drop setupManifest IIFE]: block not found", file=sys.stderr)
    sys.exit(1)
end = src.find(MANIFEST_IIFE_END, start)
if end == -1:
    print("FAIL [js: drop setupManifest IIFE]: end of block not found", file=sys.stderr)
    sys.exit(1)
src = src[:start] + src[end + len(MANIFEST_IIFE_END) :]
edits.append("js: drop setupManifest IIFE")

# ---------------------------------------------------------------------------
# 7. gsRun now lives in js/api.js and speaks fetch. Same name, same signature,
#    so none of the eight call sites below had to change.
# ---------------------------------------------------------------------------
sub(
    "js: gsRun moved to api.js",
    """/* =========================================================
   BACKEND WIRING — Google Apps Script (google.script.run)
   Apps Script has no realtime push, so we load on open, after every
   save, and on a short poll so other devices' changes show up too.
========================================================= */
function gsRun(fnName, ...args){
  return new Promise((resolve, reject) => {
    google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[fnName](...args);
  });
}
""",
    """/* =========================================================
   BACKEND WIRING — Apps Script JSON API over fetch
   gsRun() is defined in js/api.js now: same name, same signature, same
   promise, but it POSTs to the Apps Script API deployment instead of
   using google.script.run (which only existed because Apps Script used
   to serve this page itself).

   Apps Script has no realtime push, so we still load on open, after
   every save, and on a short poll so other devices' changes show up.
========================================================= */
""",
)

# ---------------------------------------------------------------------------
# 8. A refused passcode is not a connection problem. api.js has already raised
#    the lock screen in that case, so loadAll() must not also paint a
#    "could not load the sheet" error over it.
# ---------------------------------------------------------------------------
sub(
    "load: let the lock screen handle auth failures",
    """  }catch(e){
    console.error('load failed', e);
    loadFailStreak++;
    if(!hasLoadedOnce){""",
    """  }catch(e){
    console.error('load failed', e);
    if(e && e.handled){
      // Wrong or expired passcode: api.js is already showing the lock screen,
      // and the call will be retried once the right one is in. Painting an
      // error over the top of it would only be confusing.
      return;
    }
    loadFailStreak++;
    if(!hasLoadedOnce){""",
)

# ---------------------------------------------------------------------------
# 9. One poll interval, configured in one place.
# ---------------------------------------------------------------------------
sub(
    "poll: interval from config",
    "  pollTimer = setInterval(() => { if(!document.hidden) loadAll(); }, 25000);",
    "  pollTimer = setInterval(() => { if(!document.hidden) loadAll(); }, (self.PF_CONFIG && self.PF_CONFIG.POLL_INTERVAL_MS) || 25000);",
)

# ---------------------------------------------------------------------------
# 10. Wire the footer's lock button. Static markup, so this listener survives
#     every re-render.
# ---------------------------------------------------------------------------
sub(
    "boot: wire lock button",
    """/* =========================================================
   BOOT
========================================================= */
initDashboardUi();""",
    """/* =========================================================
   BOOT
========================================================= */
// Forgetting the passcode is the only "sign out" there is while the shared
// passcode is still the gate. Real accounts replace this.
document.getElementById('lockBtn').addEventListener('click', () => {
  if(!confirm('Forget the passcode on this device? You will need to type it in again.')) return;
  PF.api.lock();
});

initDashboardUi();""",
)

DST.write_text(src)
print(f"wrote {DST.relative_to(ROOT)}  ({len(src.splitlines())} lines)")
for e in edits:
    print(f"  applied: {e}")

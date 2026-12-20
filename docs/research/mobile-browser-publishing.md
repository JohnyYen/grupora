# Mobile-browser assisted publishing

Research note. Read-only investigation; no application code, tests, manifests or i18n
catalogs were changed. The only file written is this document.
Compiled 2026-12-19. Repository facts come from this worktree of `grupora`; outside-world
facts were checked with web search on that date and are marked **verified** with their
source or **uncertain** with the date they were checked. Nothing here was tested on a
physical phone.

Question: how could extension-assisted publishing work from a mobile browser?

Context from the repository: the EAP spec
([extension-assisted-publishing.md](../specs/extension-assisted-publishing.md)) and
`backend/app/modules/extension/` define a device contract (`pair`, `heartbeat`, `claim`,
`media`, `report`) authenticated with a Bearer device token. The Chrome MV3 extension in
`extension/` uses the owner's logged-in Facebook session, and `manual_assist`
(`backend/app/infrastructure/publishers/manual_assist.py`) is the always-available
fallback that prepares the content and hands control back to the user.

---

## TL;DR

1. **iOS Safari cannot run this extension.** Safari web extensions are packaged inside
   apps distributed through the App Store (**verified**, Apple developer documentation).
   Manual assist still works on iOS.
2. **Chrome for Android has no extension support** (**verified**, Android Authority
   2025-12-16). Extensions survive only in Chromium forks (Lemur, Mises, Edge Canary,
   Cromite, Yandex, Quetta, Vivaldi) with uneven reliability, and **Kiwi is dead**
   (**verified**, official README: archived after January 2025).
3. **Firefox for Android is the only major mobile browser with first-party WebExtension
   support.** Every API our extension uses is supported there per MDN compatibility data,
   but Firefox has no MV3 service worker and self-distributed add-ons need a signed XPI.
4. **The userscript route reuses the HTTP contract but not the background loop.**
   Userscript managers exist on mobile, but a script lives in a tab: no reliable
   unattended publishing while the phone is idle.
5. **The only path that fully works on a phone today is manual assist** in the responsive
   web app - on every platform, including iOS.

---

## 1. Android Chromium-based browsers that can load Chrome extensions today

| Browser | Extension support checked 2026-12-19 | Can it install our extension? | Source |
|---|---|---|---|
| Chrome for Android | None | No | **verified**: Android Authority, 2025-12-16 |
| Kiwi | Discontinued; project archived after Jan 2025 | No new installs recommended | **verified**: kiwibrowser README; Neowin 2025-01-25 |
| Edge (stable) | Small built-in extensions list from Edge Add-ons (launched Mar 2025) | Only if listed in Edge Add-ons | **verified**: SoftGuideHub 2026-10-30 |
| Edge Canary | "Extension install by id" via developer options; not Chrome Web Store | Via Edge Add-ons ID or CRX | **verified**: SoftGuideHub 2026-10-30; Mobile Browser wiki 2026-12-19 |
| Lemur Browser | Chrome Web Store, Edge Add-ons and local `.crx` import | Yes, via `.crx` import | **verified**: lemurbrowser.com; Play listing 2026-12-17 |
| Mises Browser | Chrome Web Store; CRX/ZIP/`user.js`; re-released Oct 2025; sparse updates | Yes, via CRX/ZIP | **verified**: Mobile Browser wiki 2026-12-19; browserwall Dec 2026 |
| Cromite | Chrome Web Store install possible; incomplete extension API surface (no optional permissions) | Possible, limited | **verified**: Konode 2026-12-07; Mobile Browser wiki 2026-12-19 |
| Yandex / Quetta / Vivaldi | Extension support reported with limitations | Varies | **verified**: Android Authority 2025-12-16; Konode 2026-12-07 |

What this means for `extension/`: it is installable in principle on the forks that accept a
CRX or a store listing, but it is **unproven** on them. The extension needs a MV3 service
worker with 30-second alarms (`extension/manifest.json`, `src/shared/defaults.ts`), a
background tab opened with `active: false` (`src/background/tab-runner.ts`), and the
desktop-ish Facebook group composer (`src/content/selectors.ts`). On a phone the tab gets
the mobile Facebook layout, and Android may freeze or kill the browser process in the
background (**uncertain**, checked 2026-12-19: platform behavior, no source; this is the
main reliability risk).

- **Feasibility today:** installable on some forks, not validated for our extension.
- **Effort:** S to package and test (pack a CRX, load on device); M to make it reliable
  (mobile layout selectors, background suspension, popup UX).
- **Facebook account risk:** same order of magnitude as the desktop extension - same
  account, same live session, same behavioral signals. An interrupted run is already
  covered by the lease/`UNKNOWN` design.
- **UX:** niche browsers with a desktop-style UI on a phone; the browser must stay in the
  foreground for the run to be trustworthy.

## 2. Firefox Android + WebExtension port

Firefox has supported MV3 since Firefox 109 but **does not support
`background.service_worker`** (**verified**: MDN, 2026-10-14; Firefox bug 1573659 still
open). Firefox uses an event page declared with `background.scripts`; MDN recommends
shipping both keys so each browser takes the one it knows.

The extension uses a deliberately small API surface. Per MDN browser-compat-data (queried
2026-12-19, `mdn/browser-compat-data` main):

| API used in `extension/src` | Purpose | Firefox Android |
|---|---|---|
| `chrome.storage.local` (`src/shared/storage.ts`) | device token, config, runtime state | supported since 48 |
| `chrome.alarms` (`src/background/index.ts`) | 30 s heartbeat and claim timers | supported since 48 |
| `chrome.tabs.create/get/remove/sendMessage` (`src/background/index.ts`) | open the group tab, drive the content script | supported since 54 |
| `chrome.runtime.onMessage/sendMessage` (`src/background`, `src/content`, `src/ui`) | popup/content/background messaging | supported since 48 |
| `chrome.permissions.request` (`src/ui/index.ts`) | optional API origin from the UI | supported since 120 |
| `background.service_worker` | MV3 background | **not supported** (event page instead) |
| `content_scripts`, `host_permissions` | inject on `facebook.com/groups/*` | supported |

Installation on stable Firefox Android:

- AMO shows every add-on the developer marks Android-compatible; the old tiny curation
  list ended with Firefox 120 in Dec 2023 (**verified**: Wikipedia 2026-11-28 citing
  Mozilla). A private extension can be signed as *unlisted* on AMO and still be
  distributed by the owner.
- Stable also has a hidden **"Install add-on from file"** after enabling debug settings
  (tap the logo five times); only signed XPIs are accepted (**verified secondary source**:
  xice.cx, 2026-04-27). Custom AMO collections remain a Beta/Nightly feature
  (**verified**: Android Police, updated 2024-01-12).
- Porting needs `browser_specific_settings.gecko.id`, and AMO review acceptance of an
  automation extension is **uncertain** (checked 2026-12-19, no source).

Port risks beyond the manifest: whether the code's `await chrome.*` calls return promises
under Firefox's `chrome` namespace is **uncertain** (checked 2026-12-19; MDN now says
promise/namespace support is no longer an incompatibility, but this specific style is
untested); the toolbar action on Android is a menu item; the event page can be suspended
by Android.

- **Feasibility today:** highest of the extension options; all required APIs verified.
- **Effort:** S for the manifest/signing changes, M for device testing and a mobile-friendly
  pairing/status UI.
- **Facebook account risk:** same order of magnitude as desktop.
- **UX:** a real, maintained browser; install friction (AMO/debug menu) and the same
  background-suspension caveat.

## 3. Userscript route

The device API is plain HTTP with a Bearer token (`extension/src/shared/api.ts`), so a
userscript can pair, heartbeat, claim and report without any Chrome API. Two constraints:

- **CORS:** the backend only allows configured origins (`backend/app/main.py`,
  `backend/app/core/config/settings.py`, default `http://localhost:3000`). The extension
  works because host permissions bypass CORS. A userscript running on `facebook.com`
  needs `GM_xmlhttpRequest` (which bypasses CORS in Tampermonkey/Violentmonkey) or a
  `cors_origins` configuration change (**repo fact**).
- **No background loop:** a userscript lives in a tab. Managers expose helpers such as
  `GM_openInTab`, but mobile browsers freeze background tabs, so there is no reliable
  unattended claim/publish loop while the phone is idle (**uncertain**, checked
  2026-12-19: platform behavior, no direct source). The honest scope is "assist while the
  user is on the phone".

Userscript managers available on mobile (**verified**, 2026-12-19; Tampermonkey FAQ,
awesome-userscripts, GFork 2026-12-14):

| Platform | Managers |
|---|---|
| Firefox Android | Tampermonkey (official MV2 build), Violentmonkey, ScriptCat, Greasemonkey |
| Edge Android | Tampermonkey, Violentmonkey, ScriptCat |
| Mises | Tampermonkey, ScriptCat |
| Lemur | Tampermonkey / ScriptCat (sources conflict) |
| Quetta | ScriptCat |
| Safari iOS | Tampermonkey, Userscripts (App Store apps) |

- **Feasibility today:** yes on Firefox Android and several forks; iOS only as an app-based
  manager.
- **Effort:** M - reimplement the controller, tab driving and a minimal UI with manager
  APIs, reusing the protocol/parsing logic from `src/shared/`.
- **Facebook account risk:** same order of magnitude, but pacing/guardrails must be
  reimplemented in the script; a script suspended mid-job can miss the 15-minute lease and
  the target becomes `UNKNOWN` (never retried).
- **UX:** easiest install (one `.user.js`), weakest unattended story.

## 4. No-extension fallback: manual assist from the mobile web app

What already exists:

- `ManualAssistAdapter` always supports a target and returns `REQUIRES_ACTION` with the
  group URL and media count (`backend/app/infrastructure/publishers/manual_assist.py`).
- The executions page opens a publication package with **Open group**, the exact approved
  text with **Copy text**, media previews fetched with the authenticated session
  (`frontend/src/components/authed-image.tsx`), instructions, a resolution note and
  **Mark published / Mark failed** (`frontend/src/app/(dashboard)/executions/page.tsx`,
  package modal).
- The web app is responsive (commit `2d9994c`; breakpoints at 860 px and 640 px in
  `frontend/src/app/globals.css`).

What works on a phone today: signing in, opening the package, copying the text, opening
the group (Facebook app or mobile web), pasting, and recording the outcome - on any phone
browser, iOS included.

What is missing: a Web Share API hand-off to the Facebook app; explicit media
download/save-to-gallery (the images are blob URLs; long-press saving works on some
browsers but is **uncertain**, especially on iOS, checked 2026-12-19); due-time reminders;
a deep link into the composer (Facebook does not accept prefilled text from a share
intent - **uncertain**, checked 2026-12-19, no source).

- **Feasibility today:** fully working.
- **Effort:** XS as-is; S for the polish above.
- **Facebook account risk:** lowest - a human posts from their own app.
- **UX:** manual work per target, but universal and honest.

## 5. What would NOT work

- **iOS Safari extension.** Safari web extensions are parts of apps distributed through
  the App Store (**verified**: Apple developer documentation, WWDC 2020-2026). Porting
  means a native app shell, App Store review and an Xcode-based workflow, and iOS still
  offers no unattended background tab automation. Effort L; not MVP.
- **Server-side automation / hosted browser.** Explicitly out of scope for the product:
  the EAP spec lists "Server-side session automation or a hosted browser" as a non-goal
  and forbids storing the Facebook password or session cookies. It is also the highest
  ban risk (stored session, datacenter IP, non-user device fingerprint) against Meta's
  behavioral enforcement, which the companion research note documents for every
  user-session tool ([facebook-group-publishing-tools.md](facebook-group-publishing-tools.md)).
- **Official Chrome for Android, or new Kiwi installs.** No extension support / dead
  (**verified** above).
- **Fully unattended operation while the phone is locked.** Android background limits
  (Doze, tab freezing) and mobile browser lifecycle make the claim loop unreliable; a
  missed report turns the target into `UNKNOWN` (never retried). **Uncertain**
  (checked 2026-12-19: platform behavior; conservative assumption, no benchmark run).

## Recommendation for the MVP

1. **MVP now:** keep manual assist as the phone path and polish it (share sheet, media
   download, due reminders). It is the only path that works on every phone, including
   iOS, with no new automation risk.
2. **First assisted client:** a Firefox Android port of the existing extension behind the
   same opt-in - the only mobile browser where every required API is verified supported
   and a signed, self-distributed XPI can be installed on the stable channel. Gate it on a
   real-device test of the mobile Facebook composer before promising unattended
   publishing.
3. **Do not build:** an iOS extension or server-side automation. Treat Chromium Android
   forks (Lemur, Mises, Edge Canary) as experimental side channels, not MVP.

## Architecture sketch: what a mobile client reuses unchanged

The pairing/claim/report contract is client-agnostic HTTP and can be reused unchanged by
any mobile client: `POST /api/extension/pair` (one-time code -> `device_token`),
`POST /api/extension/heartbeat` (presence plus caps; required before claiming),
`POST /api/extension/jobs/claim` (a job or 204; 15-minute lease, never renewed),
`GET /api/extension/jobs/{target_id}/media/{media_id}`, and
`POST /api/extension/jobs/{target_id}/report` (outcome plus reason). A mobile client only
needs HTTP, a place to store the Bearer token, and the same claim/report discipline;
device listing and revocation stay in Settings. What differs per client is where the loop
runs (service worker, Firefox event page, userscript tab, web app) and how the publish step
executes (tab automation vs. manual). Two contract constraints carry over: a client must
have heartbeated within the last 60 s to claim, and a client suspended mid-job can miss
its lease, turning the target into `UNKNOWN` (never auto-retried) - so a mobile client
should claim only while it can stay alive and report promptly. Browser-page clients
(a userscript without `GM_xmlhttpRequest`, a web app) additionally need the API origin in
`cors_origins`; extension contexts with host permissions do not.

## Sources

Repository (this worktree):

- `docs/specs/extension-assisted-publishing.md`, `extension/manifest.json`,
  `extension/src/shared/{api,storage,defaults}.ts`, `extension/src/background/{index,controller,tab-runner}.ts`,
  `extension/src/content/selectors.ts`
- `backend/app/modules/extension/{router,service,schemas}.py`,
  `backend/app/infrastructure/publishers/{manual_assist,registry}.py`,
  `backend/app/core/config/settings.py`
- `frontend/src/app/(dashboard)/executions/page.tsx`,
  `frontend/src/components/authed-image.tsx`, `frontend/src/app/globals.css`

Web (checked 2026-12-19 unless dated):

- Kiwi README: https://github.com/kiwibrowser/src.next/blob/kiwi/README.md
- Neowin, Kiwi shutdown, 2025-01-25: https://www.neowin.net/news/kiwi-browser-takes-final-breath-but-at-least-some-of-it-will-live-on-in-microsoft-edge/
- Android Authority, Chrome extensions on Android, 2025-12-16: https://www.androidauthority.com/chrome-extensions-android-3325587/
- Lemur Browser: https://www.lemurbrowser.com/new/en.html
- SoftGuideHub, installing extensions on Android, 2026-10-30: https://www.softguidehub.com/how-to-install-extensions-on-android-browsers-when-chrome-has-none
- Mobile Browser wiki (extension-capable Android browsers), updated 2026-12-19: https://w.atwiki.jp/sumaho_browser/pages/33.html
- Konode browser compatibility, 2026-12-07: https://konode.org/compatibility.html
- browserwall Android browsers, Dec 2026: https://mobile.browserwall.org/android
- MDN background key, 2026-10-14: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background
- MDN browser-compat-data: https://github.com/mdn/browser-compat-data
- Firefox for Android (Wikipedia), 2026-11-28: https://en.wikipedia.org/wiki/Firefox_for_Android
- xice.cx, installing local add-ons on Firefox Android, 2026-04-27: https://xice.cx/en/posts/firefoxAndroidInstallExtended/
- Android Police, add-ons in Firefox Android, updated 2024-01-12: https://www.androidpolice.com/install-add-on-extension-mozilla-firefox-android/
- Tampermonkey FAQ: https://www.tampermonkey.net/faq.php
- awesome-userscripts: https://github.com/awesome-scripts/awesome-userscripts
- GFork userscript manager list, 2026-12-14: https://home.greasyfork.org.cn/zh-hans/applist
- Apple, Safari Extensions: https://developer.apple.com/safari/extensions/

# Grupora Publisher (browser extension)

A Chrome Manifest V3 extension that publishes scheduled Grupora posts to Facebook
groups from the owner's own logged-in browser session. It only runs while the
browser is open; there is no cloud or server-side session.

It is a guardrailed assistant, not a bypass tool:

- It **never** stores Facebook credentials or cookies, and never asks for them.
- It **stops** on a checkpoint, automated-behavior warning or rate-limit page:
  the job is reported as `requires_action` and the queue enters a cooldown.
- Pacing is humanized: randomized delay between groups (default 30-120 s),
  per-hour and per-day caps, one post per group per run.
- Device tokens live only in `chrome.storage.local` and can be revoked from
  Grupora's Settings.

> Meta does not authorize automating actions outside its Platform APIs while
> logged in, and can restrict accounts on behavioral signals alone. Use this only
> with your own account, at your own risk.

## Requirements

- Chrome 120+ (the extension uses 30-second alarms).
- Node 22.18+ to build and test (tests run TypeScript directly on Node's built-in
  test runner; there is no test framework dependency).

## Build and load unpacked

```bash
cd extension
npm install
npm run build        # bundles into extension/dist/
```

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `extension/dist` (the folder that contains
   `manifest.json`).
4. The extension appears as **Grupora Publisher**. After changing source, run
   `npm run build` again and press the reload button on the card.

## Pairing

1. Start the Grupora backend (default `http://localhost:8000`).
2. In Grupora, open **Settings -> Browser extension** and generate a pairing code.
3. Click the extension icon, paste the one-time code and press **Pair**.
4. The token is stored only in `chrome.storage.local`; **Disconnect** removes it.

The API address is not editable in the popup: it is baked in at build time
(`GRUPORA_API_URL`, default `http://localhost:8000/api`) so a paired device token
can only ever talk to the server that issued it. To point the extension at
another server, rebuild it with
`GRUPORA_API_URL=https://api.example.com/api npm run build` and add that origin to
`host_permissions` in `manifest.json`.

Make sure the browser profile you use is already logged into Facebook. The
extension uses that live session; it never sees your password.

## How it works

- The service worker sends a heartbeat every 30 s and claims at most one job at a
  time from `POST /extension/jobs/claim`.
- For each job it opens the group in a background tab, asks the content script to
  fill the composer (text, then media through the file input with a
  `DataTransfer`), submits, and classifies the result as `published`, `failed` or
  `requires_action` or `timeout` (timeout maps to UNKNOWN and is never retried).
- Caps, randomized delays and cooldowns are tracked locally as well; the backend
  remains authoritative.
- A per-job timeout (3 min) is shorter than the 15-minute claim lease. A job
  interrupted by a browser restart is reported as `requires_action` and never
  retried automatically, because it may already have been published.

## Tests

```bash
npm test          # unit tests against local HTML fixtures, never facebook.com
npm run typecheck
npm run check     # typecheck + tests + build
```

The tests stub `chrome.*` APIs, the clock, `fetch` and `DataTransfer`, and drive
the DOM logic against `tests/fixtures/fake-group-page.html`.

## Layout

```
manifest.json          MV3 manifest (copied into dist/)
ui.html / ui.css       popup and options page
src/shared/            API client, storage, types, pacing/cap/cooldown math
src/background/        service worker: controller (claim loop) and tab runner
src/content/           content script: composer fill, interstitial/outcome detection
src/ui/                popup/options logic
tests/                 node:test unit tests + local fixtures
```

## Known limitations

- Facebook's DOM changes often; the composer heuristics use several fallbacks but
  may need selector updates. Failures are reported, never blindly retried.
- Media is transferred to the content script as base64, so it is capped at
  10 MB per file and 25 MB per job.
- Only one job runs at a time, and only while Chrome is running.

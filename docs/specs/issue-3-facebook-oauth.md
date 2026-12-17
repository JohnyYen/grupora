# Issue #3 — Facebook Page OAuth

## Goal

Let an authenticated Grupora owner connect a Facebook account through Facebook Login, choose an authorized Facebook Page, and publish to that Page using the existing official Graph adapter without copying a Page token.

## Binding acceptance criteria

1. The owner can authorize Facebook, choose a Page, and see a connected `PAGE_TOKEN` account without manually copying a token.
2. Access tokens and the App Secret never appear in API responses, logs, or frontend source.
3. A connected Page remains compatible with automatic publishing through `OfficialGraphAdapter`; failures remain visible through existing execution status/error reporting.
4. Denied consent, invalid/expired OAuth state, expired/revoked Page tokens, and multiple available Pages have clear UI behavior.
5. Disconnect clears the locally stored Page token; the Meta app configuration is documented in the backend environment example.
6. Backend tests cover OAuth exchange, Page listing, encrypted storage, and safe responses using mocked Graph API calls only.

## Scope and non-goals

- Support Facebook Pages only. Personal timelines and Facebook Groups remain unsupported for automatic publishing.
- Preserve the existing manual token/session account form as an advanced fallback.
- Do not add a Meta SDK, make real Facebook calls in tests, or implement an App Review/deployment workflow.
- Do not persist a user's Facebook access token after Page discovery; persist only the selected Page token, encrypted.

## Design and contracts

- Add `POST /api/accounts/facebook/oauth/authorize` (tenant owner/admin) returning an authorization URL as JSON. The existing browser API client authenticates with a bearer token in `localStorage`; a normal browser navigation cannot attach that header, and a cross-origin `fetch` cannot reliably follow Facebook's redirect. The frontend therefore obtains the URL through the authenticated API client and then navigates to it.
- Add `GET /api/accounts/facebook/oauth/callback` (public Meta redirect). Generate a random one-time state at authorization start, store only its SHA-256 digest with tenant/user ownership and a short expiry, and consume it before processing the callback. Compare the returned state using a constant-time comparison. The configured callback URL must exactly match Meta's app configuration.
- Exchange the code server-to-server using the configured Graph API version, App ID, and App Secret; attempt the documented short-lived-to-long-lived token exchange; fetch `/me` and `/me/accounts`. Do not log request parameters, token payloads, or provider response bodies.
- Encrypt the pending Page list, including Page access tokens, with the existing Fernet helper. Redirect the browser to the configured Settings URL with only a short-lived opaque OAuth session ID or a fixed allowlisted status code.
- Add authenticated `GET /api/accounts/facebook/oauth/sessions/{session_id}/pages` (IDs/names only) and `POST /api/accounts/facebook/oauth/sessions/{session_id}/connect` (selected Page ID only). Enforce tenant and user ownership, expiry, and one-time selection. Encrypt the selected Page token into the existing account model and upsert by tenant + Page ID to avoid duplicate connections.
- Keep the existing account list/check/disconnect APIs. Disconnect removes the encrypted token locally; check continues to report invalid/expired tokens as `UNAVAILABLE`.
- Set the default Graph API version to the current Meta version documented during research (v27.0), retaining a single `facebook_graph_url` setting for login and publishing. Configure App ID, App Secret, exact OAuth callback URL, and frontend Settings URL through backend environment variables; leave secret values blank in examples.

## Risks and mitigations

- OAuth callback is unauthenticated by design: bind it to a one-time, short-lived, database-backed state and tenant/user identity.
- OAuth state and Page-pick sessions are temporary sensitive data: store only a hash for the CSRF state, encrypt pending Page-token data, enforce expiry/ownership, consume after selection, and remove expired sessions opportunistically.
- Provider failures may contain sensitive or unstable details: redirect with allowlisted status codes and show actionable UI copy without returning raw provider payloads.
- Meta permission/app-review requirements can block real connections: document the required app configuration and test only against mocked Graph responses.
- Current publishing supports Pages only; do not make group or profile destinations appear officially supported.

## Traceability and verification

| Requirement | Implementation evidence | Verification evidence |
| --- | --- | --- |
| Authorize, list/select Pages, persist Page token | Accounts OAuth service/router; Settings account card | Mocked API integration tests; frontend typecheck/build |
| Protect state and token material | OAuth session persistence, Fernet encryption, response schemas, redacted failure redirects | Invalid/replayed/expired state tests; response and database assertions |
| Continue official Page publishing | Existing `OfficialGraphAdapter` contract | Existing engine integration test plus connected-account flow coverage |
| Handle denial, expiry, and multiple Pages | Callback statuses and Settings page picker/check states | Mocked OAuth + account check tests |
| Disconnect and config docs | Existing disconnect API/UI and `.env.example` | Disconnect integration test; inspect tracked frontend files for secrets |

## Delivery plan

1. Add configuration, temporary OAuth-session model/migration, and a backend OAuth service with mockable Graph API calls.
2. Expose authenticated authorize/page-selection routes and an unauthenticated, state-validated callback; cover success and security/error paths with integration tests.
3. Add the Settings connect/page-picker/callback feedback UI while retaining manual fallback; add only placeholder configuration documentation.
4. Run backend test/lint and frontend typecheck/build, inspect the diff for secret exposure, commit coherent conventional changes, push this feature branch, and open one PR against `main` without merging.

# Sign-in frontend and Django contract

The `/sign-in` page uses the real account endpoints in this repository. Student registration and verification screens are documented in [Student accounts](student-accounts.md); their new backend contracts remain outstanding. Password recovery and personal-profile editing remain later steps.
Discovery and booking/application walkthroughs remain explicitly labelled browser-only previews. Authenticating does not submit those demo records or attach them to a server account.

## Requests

| Purpose | Request |
| --- | --- |
| Obtain CSRF token | `GET /api/accounts/csrf/` returns `{ csrfToken }` |
| Sign in | `POST /api/accounts/login/` with `{ email, password }`, returns `{ access, user }` and an HttpOnly refresh cookie |
| Restore/refresh | `POST /api/accounts/refresh/` returns `{ access }` and rotates the refresh cookie |
| Current account | `GET /api/accounts/me/` with `Authorization: Bearer <access>` |
| Sign out | `POST /api/accounts/logout/` returns 204 and clears/revokes refresh credentials |

Every cookie POST first gets a fresh CSRF token and sends `X-CSRFToken`. Login rotates that cookie, so the frontend does not cache the old token for later logout/refresh.
Requests use same-origin credentials, no-store caching, no redirects, and a 10-second timeout. One CSRF rejection can retry after acquiring a fresh token.
Email is trimmed; password characters are preserved exactly. The backend requires an active email-verified account and intentionally returns a generic invalid-credentials response.
Access tokens and user state stay in memory. No password, access token, or refresh token is written to localStorage, sessionStorage, URLs, or history state.
Startup restores a valid cookie session through refresh + me. Reload, later authenticated activity, and returning to the tab can refresh a near-expired access token.
Concurrent cookie operations are serialized in the page and, where Web Locks are available, between tabs. BroadcastChannel shares only sign-in/out event types, never credentials or user data.
Logout errors remain visible; the UI does not claim the server signed out when it could not confirm that action.

## Local setup

Run Django using the backend's existing setup. From `frontend`, copy `.env.example` to `.env.local` if a different backend address is needed, set `DJANGO_API_TARGET`, and restart Vite.
The default target is `http://127.0.0.1:8000`. This target is a server-side development setting, not a browser credential.
Vite proxies `/api` while keeping the frontend Host and Origin together for Django's CSRF checks. Django must allow that frontend hostname; DEBUG's localhost/127.0.0.1 defaults cover local desktop use.
For phone/LAN testing the backend owner must configure the applicable hostnames. Keep CSRF checks enabled.
Production hosting must serve `/api` through the Django backend on the same origin and serve client routes such as `/sign-in` through the frontend fallback. Vite's development proxy is not part of a production build.
The current local Django settings use console email delivery, and existing verification emails contain token instructions. That flow will need a browser verification link when the verification screen is built.

## Returning to an unfinished action

Sign-in links include an allowlisted local `next` path. External, protocol-relative, backslash, unknown, and recursive sign-in targets fall back to `/tutors`. URL serialization drops unknown query fields.
An in-app sign-in entry privately records its source history ID and URL. Success or cancel returns to that history entry, preserving the existing booking draft key, time, topics, note, application draft, filters, and scroll restoration.
A directly opened sign-in URL returns to the validated destination without importing another history entry's private draft.
No full-page reload is needed after successful sign-in. Public browsing and the saved hero/design choices continue to work without the account server.

## Validation limits

Frontend API and browser tests use the exact local Django request/response contract, including cookies and CSRF rotation. A real login still requires the running Django/PostgreSQL services and a known email-verified account.
Do not treat a simulated test account as proof that a live Django account has signed in. No backend code or account records were changed by this frontend step.


Student signup, school verification and account-bound school details: see the ongoing [frontend to backend handoff](backend-handoff.md). Backend additions are required; no backend files were changed.

# Frontend → backend handoff (ongoing)

Owner of the backend: the backend collaborator. **Frontend work must not modify `backend/`.**

Update this list whenever frontend behavior introduces or changes an API requirement. Check a box only after the backend exists **and an integration test against Django passes**. A frontend preview or a local HTTP test fixture does not satisfy a backend item.

## Current integration status

**Core online booking flow: browser-verified against local Django with existing verified test accounts.** User-confirmed checks cover approved tutor session creation, student browsing and booking, My Sessions/My Bookings history reload (including browser refresh), student booking cancellation, and tutor session cancellation with cancellation of the student's rebooking. Signup, school-directory integration, and new-account onboarding remain separate work described below.

| Area | Frontend | Backend / integration status |
| --- | --- | --- |
| Sign in / restore / sign out | Implemented against existing accounts API; CSRF, HttpOnly refresh cookie, memory-only access token | Browser sign-in and restoration after refresh are user-verified against local Django. Browser sign-out remains unverified here. |
| Student signup | Details → review → check-email screens | **Blocked on new contracts below.** Legacy `/api/accounts/register/` does not save university or year. |
| School directory | Search by name/abbreviation with country/state in a 10,254-school development preview; at most eight suggestions | Missing approved directory API. Hipo preview entries have no verification authority. |
| Missing-school request | Separate request path in signup; no account or approval inferred | Missing request API and moderation process below. |
| Combined student email verification | Browser link, explicit confirmation, success/error/resend screens | Missing combined verification and resend routes. Existing account and membership verification are separate. |
| Student school details | Server-read, account-bound; no school editing in filters or tutor form | Existing GET membership needs the directory for names/domains. Optional year/name additions below. |
| Tutor application | Local preview, account name/school/year reused | Existing application payload differs from preview. No application is submitted. |
| Preview discovery / requests | Search, filters, cards, topic choices, pending requests, session previews | Sample data / browser storage remains at the legacy `/sessions` preview route. Signed-in My Sessions now opens live tutor history. |
| Tutor session creation | Signed-in Create session page at `/create-session`, using real approved course IDs and authenticated Django requests | User verified creation in React: the new TEST101 session appeared in Django Admin. |
| Student browsing / booking | Signed-in Available sessions at `/available-sessions`; real session GET and immediate-confirmation booking POST | User verified that the test student booked TEST101 session 3 and received booking 2 with status confirmed. |
| Student My Bookings | Signed-in `/my-bookings` loads account-owned history, including cancelled/past records and server-supplied meeting access | User verified booking 2 appeared and its Join meeting link worked; My Bookings also passed a browser refresh check. Student cancellation of a fresh booking passed and showed Cancelled. |
| Tutor My Sessions | Signed-in `/my-sessions` loads the tutor's own sessions, including scheduled, expired and cancelled records | User verified My Sessions in the browser, including refresh. Tutor cancellation of the fresh rebooked session passed; the session and student's rebooking showed Cancelled in their histories. |

### First integration step: approved tutor creates a session

The signed-in header and account menu link to [CreateSession.jsx](../src/components/CreateSession.jsx). It loads the current user's `GET /api/tutoring/applications/` and `GET /api/tutoring/courses/` through [tutoringApi.js](../src/services/tutoringApi.js), using the existing auth client's access-token refresh handling. Only approved application course IDs present in the active course response are offered. An empty result explains that approval for an active course is required. Django remains authoritative for eligibility and approval; this page does not depend on `studentProfile.verified` or the missing school directory.

The form posts `course`, `topic`, `description`, `start_at`, `end_at`, `meeting_url`, and `session_type` to `/api/tutoring/sessions/`. Browser-local datetime inputs are labeled with the browser's IANA timezone and converted to UTC ISO timestamps. Invalid calendar times and daylight-saving skipped times are rejected. Django enforces future starts, duration, scheduling gaps/limits, eligibility, and Google Meet URL format. Session type is `one_on_one` or `group`; Django assigns capacity.

Loading, permission/field errors, expired sign-in, and uncertain network outcomes are displayed. The form retains values after submission errors and blocks duplicate clicks. POST requests are never automatically replayed. A successful response displays the saved session ID and status. Account changes reset drafts, course choices, and results, and abort outstanding work; account identity is checked again after refresh and responses. No session draft or meeting link is written to browser storage. Leaving the page or signing out discards its draft.

Previously reported validation for the creation step:
- `npm test`: 118 passed (13 new tests for API contracts, approved-course selection, account changes, errors, timeout, timezone conversion, and navigation).
- `npm run build`: passed.
- `npm run lint`: failed with 4 existing errors and 4 existing warnings. The same findings were checked against committed source: `BecomeTutor.jsx` (effect state update), `useAppNavigation.js` (unused variable), `navigation.js` (control-character regex), and `schoolSuggestions.js` (unused assignment); warnings concern effect dependencies. The new Create Session files have no lint findings.
- `git diff --check`: passed.

User-confirmed creation smoke test: React session creation worked and the new TEST101 session appeared in Django Admin. No additional HTTP status, ID, or error-path checks are inferred from that report.

Creation reproduction steps and remaining checks with the approved TEST101 tutor:
1. Run local Django and the Vite development server using the existing setup. Sign in as the tutor, then select **Create session** in the header or account menu.
2. Confirm TEST101 appears with its real course title/university. Select it and enter a topic, optional description, and session type.
3. Check the displayed timezone. Choose a future 30–90-minute interval with at least 15 minutes from other commitments and room within the two-per-day/six-per-week limits. Supply a valid-format Google Meet URL; format acceptance does not establish that a meeting exists.
4. Submit once. Expected: Django returns 201 and the page displays its saved session ID and `scheduled` status. Students use Available sessions to find bookable sessions, and tutors use My Sessions for live history. Older discovery and the legacy `/sessions` route still show previews.
5. Check a server validation failure retains values; test no approved courses, lost eligibility/approval, expired sign-in, account switching, and rapid repeated clicks. These browser checks remain unverified.

The creation step changed only the frontend. Live browsing and booking are added in the next step below; signup, directory integration, tutor acceptance, and classroom integration remain separate work.

### Second integration step: student browses and books a live session

The signed-in header and mobile account menu link to [AvailableSessions.jsx](../src/components/AvailableSessions.jsx) at `/available-sessions`. The page uses the existing auth client through [tutoringApi.js](../src/services/tutoringApi.js) to GET `/api/tutoring/sessions/`. Cards display the server's course code/title, topic, university, tutor name, session type, and full start/end dates in the browser timezone. Only server results populate this page; no sample tutors, preview requests, or browser-storage records are merged into it.

Booking sends only `{ "session": <numeric ID> }` to POST `/api/tutoring/bookings/`. A matching confirmed response supplies the booking ID/status, then availability is fetched again from Django. A group may remain listed for other students; its card shows this student's returned booking confirmation for the current page visit. No remaining-seat count is inferred from `capacity`, and no frontend cutoff/eligibility calculation or `studentProfile.verified` gate is used. Django checks all current booking rules. The live flow confirms immediately; the pending/tutor-acceptance flow below belongs to the separate preview design.

[sessionBrowser.js](../src/services/sessionBrowser.js) keeps account-scoped state in memory, blocks repeat clicks during POST and refresh, and ignores aborted or outdated responses. Account changes/unmount clear sessions and confirmations and abort outstanding requests. Empty results, loading, expired sign-in, field/permission errors, and uncertain network outcomes have explicit UI states. A successful booking remains confirmed even if its subsequent availability refresh fails. Failed POSTs are never automatically replayed. The page retains only booking ID, session ID, and status from the booking response; its confirmation now links to My Bookings, which retrieves history and meeting access independently.

Previously reported checks for the browsing/booking step:
- `npm test`: 133 passed, including 15 added tests for exact request payloads, server-only results, immediate confirmation, refresh ordering/failure, double clicks, account isolation, stale responses, permission/expiry handling, timezone display, and navigation.
- `npm run build`: passed.
- `npm run lint`: failed with the same 4 pre-existing errors and 4 warnings described above. No new findings.
- `git diff --check`: passed.

User-confirmed browser smoke test: the verified test student booked TEST101 session 3 and received booking 2 with status `confirmed`. The following steps remain a reproduction/checklist; additional browser outcomes are not inferred:
1. Keep Django and Vite running. Sign out of the tutor account and sign in as the verified test student, or use a separate browser profile for the student.
2. Select **Available sessions** in the header (mobile: account menu), or open `/available-sessions`. Find TEST101 and confirm its topic, tutor, type, and browser-local times match the real session.
3. Click **Book session** once. Expected: POST `/api/tutoring/bookings/` sends only the numeric session ID and returns 201 with `confirmed` status. The page should show the returned booking ID and refresh availability.
4. A filled one-on-one session should disappear. A group may remain available until its seats fill, with this page showing the student's saved booking ID. If TEST101 is no longer returned, check its current booking window, availability, and eligibility in Django; create a fresh session as the tutor if needed.
5. Also check rapid repeated clicks, empty results, server rejection, expired sign-in, account switching, and a failed availability refresh after success. These additional live browser checks remain unverified.

### Third integration step: student My Bookings

The signed-in header and account menu link to `/my-bookings`, and the Available sessions confirmation provides **View My Bookings**. [MyBookings.jsx](../src/components/MyBookings.jsx) loads GET `/api/tutoring/bookings/mine/` through the existing auth client and [tutoringApi.js](../src/services/tutoringApi.js). On a browser reload, the existing refresh-cookie restoration resolves the account before the account-keyed history screen loads. It does not need the school directory or `studentProfile.verified`.

Cards show the server's booking ID/status, session ID/status, course, topic, tutor, session type, and browser-local start/end dates. Past and cancelled records remain in history; React does not invent completed/expired booking statuses or apply the available-session cutoff to history. A **Join meeting** link appears only when the current history response supplies a usable HTTPS `meeting_url`; absent links are never reconstructed from preview data, old responses, or booking status. Links open in a new tab with opener/referrer protection. Django remains authoritative for meeting access.

[bookingHistory.js](../src/services/bookingHistory.js) holds only in-memory account-scoped state. Loading and errors clear stale history/meeting URLs, retries fetch fresh data, and aborted or superseded responses are ignored. Sign-out/account switching remounts the screen, clears its data, and aborts pending requests. The screen uses Django data exclusively and includes loading, empty-history, expired-sign-in, and API-error states. Tutor history is added in the next step below; cancellation is implemented in the fifth step.

Previously reported checks for the My Bookings step:
- `npm test`: 145 passed, including 12 added tests covering the history contract, cancelled/past records, conditional/safe links, empty/errors, restored auth across fresh client instances, account teardown, stale responses, and direct navigation/sign-in return.
- `npm run build`: passed.
- `npm run lint`: the same 4 existing errors and 4 warnings; no new lint findings. Existing errors: effect state update in `BecomeTutor.jsx`, unused variable in `useAppNavigation.js`, control-character regex in `navigation.js`, and unused assignment in `schoolSuggestions.js`. Existing effect-dependency warnings remain in `App.jsx`, `BecomeTutor.jsx`, and `CreateAccount.jsx`.
- `git diff --check`: passed.
The restoration tests use HTTP mocks, not a live browser/Django run.

User-confirmed My Bookings browser results: booking 2 appeared, its Join meeting link worked, and the page also passed a browser refresh check. No meeting URL or additional HTTP status is recorded.

Reproduction steps and remaining checks for the already-confirmed booking:
1. Keep Django and Vite running and sign in as the verified test student. Open **My Bookings** from the header/account menu or `/my-bookings`. A new successful booking also offers **View My Bookings**.
2. Find booking **2** for TEST101 session **3**. Confirm its current server status (expected `confirmed` if unchanged), topic, tutor, session type, and browser-local dates. A Join meeting link should appear only if the GET response includes `meeting_url`.
3. Refresh the browser while on `/my-bookings`. Wait for sign-in restoration and history loading; confirm the same booking 2 appears again without creating another booking.
4. Sign out or switch accounts and confirm the previous student's history disappears. Also check an empty account, cancelled history, withheld meeting access, and API failure/retry as appropriate. Browser refresh and cancelled history are now user-confirmed; the other additional checks remain unverified.

### Fourth integration step: tutor My Sessions

Signed-in desktop navigation, mobile navigation, and the account menu now open **My Sessions** at `/my-sessions`. [TutorSessions.jsx](../src/components/TutorSessions.jsx) requests GET `/api/tutoring/sessions/mine/` through the existing auth client and [tutoringApi.js](../src/services/tutoringApi.js). After a browser reload restores sign-in, the account-keyed view loads that tutor's history. No directory, application-approval, or `studentProfile.verified` gate hides history. My Bookings remains at `/my-bookings`; the legacy `/sessions` learner-request preview stays separate and is not mixed into live tutor results.

Cards display session ID, course code/title, topic, type, browser-local start/end dates, and Django's status. `scheduled`, `expired`, and `cancelled` appear as **Scheduled**, **Expired**, and **Cancelled**. React does not infer expiration from the clock, apply availability filters, or discard past sessions. Django derives unbooked expiration for owner history; this frontend step requires no backend changes or migration. Cancellation was not part of that history step; it is added in the fifth step below.

[tutorSessionHistory.js](../src/services/tutorSessionHistory.js) keeps data in memory for the signed-in account. Loading/retry clears old records, errors have explicit retry/sign-in states, and empty history has its own message. Sign-out/account switching clears data and aborts pending work. Aborted or superseded responses cannot repopulate a previous account's history.

Previously reported checks for the My Sessions step:
- `npm test`: 155 passed, including 10 new tests for the owner endpoint, server statuses, historical data, local dates, empty/malformed/error responses, account changes, auth restoration across fresh client instances, stale responses, retry, and route isolation.
- `npm run build`: passed.
- `npm run lint`: the same 4 existing errors and 4 warnings described above; no new findings.
- `git diff --check`: passed.
Auth-restoration tests use HTTP mocks. The user subsequently confirmed My Sessions passed live browser checks, including refresh.

History reproduction steps (additional error/account-switch scenarios remain unverified):
1. Keep Django and Vite running. Sign out of the student account and sign in as the test tutor, or use a separate browser profile for the tutor.
2. Open **My Sessions** from the signed-in navigation/account menu, or visit `/my-sessions`. Find session **3** and confirm its course/topic, type, local times, and current server status.
3. Find session **2** and confirm it displays **Expired**, matching the `expired` status from GET `/api/tutoring/sessions/mine/`. Refresh sessions to retrieve the current server result; the UI does not force that status by ID or date.
4. Refresh the browser while on `/my-sessions`, wait for restored sign-in, and confirm the tutor's history reloads. Check sign-out/account switching clears it. My Bookings should continue to work for the student on its existing route.

### Fifth integration step: student and tutor cancellation

[MyBookings.jsx](../src/components/MyBookings.jsx) offers **Cancel booking** only for confirmed records. The inline confirmation identifies the booking and explains that the seat and meeting access will be released while the booking remains in history. Confirming sends POST `/api/tutoring/bookings/{id}/cancel/` with `{}` through the existing authenticated client, then reloads GET `/api/tutoring/bookings/mine/`. The cancelled record remains visible with Django's updated status and no Join meeting link. No university-eligibility gate or student time cutoff is added.

[TutorSessions.jsx](../src/components/TutorSessions.jsx) offers **Cancel session** for upcoming scheduled sessions. Its inline confirmation requires a nonblank reason and explains that **all confirmed bookings for the session will also be cancelled**. The exact request is POST `/api/tutoring/sessions/{id}/cancel/` with `{ "reason": "user-entered explanation" }`. Inspection of Django's `CancelSessionView` establishes that it reads `reason` directly; there is no cancellation input serializer. The owner response serializer names its saved output field `cancellation_reason`, which is not the request field. Django checks ownership and its own clock and performs the session/booking cancellation together. React reloads GET `/api/tutoring/sessions/mine/` after success, retaining cancelled sessions in history. Changed university eligibility or course approval does not hide this action; normal JWT account validity still applies.

[CancellationConfirmation.jsx](../src/components/CancellationConfirmation.jsx) shares confirmation and reason handling. [cancellableHistory.js](../src/services/cancellableHistory.js) shares the two account-scoped histories' loading and cancellation orchestration. Neither screen changes status optimistically. Cancel/refresh controls block competing submissions immediately, including while the post-success reload is pending. Failed POSTs show Django detail/field errors and keep existing records and the reason draft. They are not automatically replayed; a network-uncertainty message asks the user to refresh history before retrying. Django's existing repeat-cancellation behavior is idempotent. A confirmed cancellation stays acknowledged if the subsequent GET fails, while stale history and links are cleared until a successful reload. Cancelled records cannot display even an unexpectedly supplied stale meeting URL.

Account changes/sign-out clear history, success/errors, and confirmation drafts by remounting the existing account-keyed screens. Requests are aborted on teardown, and stale replies are ignored even across a restart. Expired sign-in has an explicit sign-in-again action. No preview data, browser-storage history, backend changes, or migrations are involved.

Previously reported automated cancellation-step checks:

- `npm test`: 172 passed, including 17 new tests for cancellation payloads/auth, reason and ID validation, errors, uncertain responses, duplicate submission guards, unchanged status before confirmation, history reloads, reload failure after success, account teardown/stale replies, meeting-link removal, and time-window handling.
- `npm run build`: passed.
- `npm run lint`: 4 existing errors and 4 existing warnings; no new findings after fixing the new test's timer import. Existing errors remain in `BecomeTutor.jsx`, `useAppNavigation.js`, `navigation.js`, and `schoolSuggestions.js`; existing effect-dependency warnings remain in `App.jsx`, `BecomeTutor.jsx`, and `CreateAccount.jsx`.
- `git diff --check`: passed.

These automated HTTP-mock/state tests are separate from the user-confirmed live browser results below; they were not rerun for this documentation update.

User-confirmed live browser cancellation results:

- **Student cancellation passed:** the test student cancelled a fresh booking from My Bookings, and the booking showed **Cancelled**.
- **Tutor cancellation passed:** after the student rebooked the fresh test session, the tutor cancelled it from My Sessions. The tutor's session and the student's rebooking both showed **Cancelled** in their histories.

The report confirms those cancellation outcomes without asserting additional HTTP statuses, meeting-link removal checks, reason-validation checks, or post-cancellation browser-refresh checks. Those additional checks remain pending where listed below.

Reproduction steps and remaining live checks using fresh records (leave demo **booking 2** and **session 3** untouched):
1. As the approved TEST101 tutor, create a new future session with a distinct cancellation-test topic. Follow Django's existing duration, gap, and daily/weekly limits; note its new session ID. Use a start far enough ahead to complete both checks before it begins.
2. As the verified student in a separate browser profile, book that new session. In **My Bookings**, find the newly returned booking ID. Open **Cancel booking**, first choose **Keep booking** to verify no request is sent, then reopen and confirm. Expect the refreshed cancelled record to remain without Join meeting; the tutor's fresh session should still be scheduled. Refresh the browser and check the same result.
3. Book the same fresh session again from **Available sessions** to create a new confirmed booking, or use another fresh eligible session if its window closed. Do not select booking 2 or session 3.
4. As the tutor, open **My Sessions** and cancel only that fresh upcoming session. Verify empty/whitespace-only reasons cannot submit. Enter a test reason and confirm the warning about cancelling all confirmed bookings. Expect the refreshed session to show **Cancelled**, including after browser refresh.
5. As the student, refresh **My Bookings**. The fresh rebooking should now be cancelled without Join meeting; the earlier cancelled booking should also remain in history. The cancelled statuses in both histories are user-confirmed above. Meeting-link removal, keeping a booking from the confirmation prompt, blank-reason rejection, post-cancellation browser refresh, Django errors, duplicate clicks under network throttling, and account changes while a request is pending remain additional unverified live checks.

## 1. Student-only registration and school verification

### Approved school directory

- [ ] `GET /api/universities/` public, returning the full active directory as an array, or `{ "results": [...] }` with **all results** (pagination needs an explicit adapter before use).

```json
[{ "id": 1, "name": "Example University", "country": "United States",
   "state": "New Jersey", "aliases": ["EU"], "is_active": true,
   "email_domains": ["students.example.edu", "example.edu"] }]
```

IDs are positive integers; `email_domains` contains only active approved exact **student-issued** domains. `country`, `state` and `aliases` are optional display/search fields (prefer a standard country code internally). Same-name schools may exist in different places, so retain distinct institution IDs. Frontend searches names and abbreviations, then shows no more than eight suggestions with location. Do not expose student emails or counts of pending accounts. The frontend checks domain fit for feedback; the server must enforce it independently. A subdomain is accepted only if explicitly listed; `.edu` alone is not trusted.

- [ ] Build a maintainable school import/review process. The [Hipo directory](https://github.com/Hipo/university-domains-list) supplies a useful starting list of names and countries, but its coverage is incomplete and its listed domains can differ from actual student email domains. The frontend's [snapshot](../src/data/school-preview-source.md) has 10,254 entries and is **development preview only**. Curate active institutions and student-issued email domains before registration; never import Hipo domains as automatically approved. Refresh names and aliases periodically, merge true duplicates, preserve distinct campuses, and support school additions through review.
- [ ] Supply the whole approved directory (or coordinate a paged/search adapter with the frontend before changing the contract). The current frontend expects full results; a first page alone would hide schools. Serve a cacheable response and keep school IDs stable. Alias examples such as `WPU` should resolve to the intended school while the location distinguishes duplicates.

### Missing-school requests (NEW)

- [ ] `POST /api/universities/school-requests/` public JSON, with an `Idempotency-Key` header. The frontend sends `{ "name": "Example College", "country": "United States", "email": "student@example.com" }` and requires `{ "received": true }` before showing receipt. Validate lengths and email format; apply rate limits and deduplicate requests. Do not create an account, university membership, active school, or verified domain from this request. Return 400 field errors for `name`, `country`, `email` and 429 with `Retry-After` when appropriate. Decide origin/CSRF protection for this public POST alongside student registration.
- [ ] Provide an admin review queue for requests: confirm the institution, location, and actual student-issued email domain(s), then approve/add it to the active catalog. Clarify how to notify the requester and handle rejected/duplicate submissions. No frontend claim of email delivery or approval is made from request receipt alone.

### Atomic student registration (NEW, not legacy register)

- [ ] `POST /api/accounts/student-register/`, public JSON, `Idempotency-Key` UUID header. Must save account + pending university membership atomically, validate active school/domain, unique email, password and both confirmations. Enqueue email after the transaction commits. Retrying the same key/payload must not duplicate account creation or email dispatch; a reused key with a different payload must fail.

```json
{
  "first_name": "Ada", "last_name": "Student",
  "email": "ada@students.example.edu",
  "password": "user supplied", "password_confirm": "user supplied",
  "university": 1,
  "current_student_confirmed": true,
  "age_18_or_older_confirmed": true,
  "student_year": "junior"
}
```

`student_year` is optional; allowed values: `first-year`, `sophomore`, `junior`, `senior`, `graduate`, `other` (another current-student year). No alumni / not-enrolled signup. Keep Django password validators authoritative. Email is also the sign-in address. Never log passwords, tokens or full request bodies.

Required successful response (201; stable replay response for idempotent retries):

```json
{
  "id": 42, "email": "ada@students.example.edu",
  "student_membership": { "university": 1 },
  "verification_email_sent": true
}
```

Return `verification_email_sent: false` if the account was saved but dispatch failed; frontend offers resend. Do not return success for ignored school fields. 400 validation uses DRF field arrays, e.g. `{ "email": ["Use your school email address."] }`. Do not expose database traces. Rate-limit registration/resend with 429 and numeric `Retry-After` seconds.

- [ ] Enforce the **student-only, currently enrolled, 18+ policy across every account creation path**, including legacy generic register, admin/import/social auth as applicable. Frontend checkboxes are not enforcement. Current enrollment is self-attested; school email access is verified. Do not describe this as identity or enrollment verification.
- [ ] Add and persist optional `student_year` and expose it in membership GET (below). Reuse existing account first/last name; do not create duplicate identity fields unnecessarily.

### One email link verifies both account and school mailbox

- [ ] Send an actual email through a configured mail provider (current console output/raw token instructions are not delivery). Include the trusted configured frontend origin, e.g. `https://app.example/create-account` for entry, and **`https://app.example/verify-student-email?token=...`** for confirmation. Construct links from configured origins, not an untrusted Host header. SPA hosting must serve `index.html` for this deep link. No tracking pixels on the verification page.
- [ ] `POST /api/accounts/verify-student-email/` public `{ "token": "..." }`.
  Must verify the account email AND membership email together only when they match the current school/email registration. Bind a purpose-specific, single-use, expiring token to user, school, membership and email; recheck active user/school/domain and eligibility. Do not accept a legacy generic account token as proof of school verification. Expired, tampered, reused or reassigned tokens return 400. GET/browser prefetch/email scanners must not consume the token.

```json
{ "email_verified": true, "membership_email_verified": true }
```

The frontend removes the token from the address bar before React navigation captures history, keeps it only in memory, and posts only after the user clicks Confirm. Reload requires reopening the original email link. Verification does not automatically sign in the user.

- [ ] `POST /api/accounts/student-resend-verification/` public `{ "email": "..." }`. Return the same successful JSON response for unknown, already-verified and eligible addresses to avoid exposing account existence. Apply server throttling and resend limits, invalidate older links as appropriate, handle delivery failure without logging tokens. Frontend message is intentionally generic.
- [ ] Decide CSRF/origin protection for new public POST routes and retain server throttling. The existing authenticated refresh/login/logout flow already uses CSRF; do not replace it or return refresh tokens in JSON. New routes above currently use same-origin JSON requests, not session authentication. If these routes require a CSRF header, coordinate an adapter update before release.

### Account-bound school and existing accounts

- [ ] Keep existing `GET /api/universities/membership/` JWT-protected. Return at least:

```json
{
  "id": 10, "university": 1, "university_name": "Example University",
  "university_email": "ada@students.example.edu", "email_verified": true,
  "current_student_confirmed": true, "age_18_or_older_confirmed": true,
  "student_year": "junior"
}
```

The existing numeric university/email/eligibility fields already exist; `university_name` and `student_year` are additions. Missing membership remains 404. Frontend requires server verification flags plus a matching approved directory domain before enabling My school. Failures do not grant verification. Pending accounts cannot sign in until email confirmation, matching the existing login policy.

- [ ] Reject arbitrary university reassignment from profile/filter/application requests server-side. A future school transfer requires its own re-verification/admin policy. “Any school / My school” only changes discovery; no school picker is exposed there.
- [ ] Define a verified enrollment/migration path for older accounts with no school membership. Current status screen explains the missing membership; frontend does not invent one. Password recovery is still missing and needs its own contract before a reset link is offered.
- [ ] Integration test with real Django/database/mail: student creation, duplicate retries, invalid school/domain, missing confirmations, weak password, mail outage/resend, expired/reused token, both flags set atomically, verified login, membership read, logout/session expiry. Check domain deactivation and any account email change invalidate eligibility.

## 2. Tutor applications (frontend preview already built)

- [ ] Authenticated, eligible students reuse account name, immutable school and optional year. Backend must derive name/school from authenticated identity, not trust a different school in the submitted profile.
- [ ] Align the existing `course`, `grade`, `supporting_explanation` application contract with the frontend's course, subject topics, learning levels, teaching languages, teaching style and experience. Decide which fields are public vs reviewer-only. Preview currently collects no official records/uploads and grants no approval.
- [ ] Return pending/rejected/approved status and per-course approval. Existing check badge means **approved to tutor this subject**; no global expertise claim. Only approved offerings may expose requestable times.
- [ ] Separate sample string course IDs from numeric backend course IDs. Unlisted subjects need moderation, not automatic course creation.
- [ ] Save/load account-owned drafts and application status before replacing tab-only preview storage. Guest previews and another account's drafts must not silently become a student's application.

## 3. Discovery, tutor cards and course browsing

- [ ] Replace sample courses/tutors with active catalog endpoints and stable IDs. Return course topics, category (college/practical skill), course images, tutor headshot/header, school affiliation, year, teaching language/level, and **approval for the offering shown**.
- [ ] Support course/topic/tutor search suggestions and counts respecting active filters. Current counts are derived from sample data, not university-wide totals.
- [ ] Support availability (day/date/time of day in viewer timezone), format, duration, learning level, year, language, rating and authenticated My school. Combined scheduling filters must match the same session. Do not accept a URL school ID as authenticated identity.
- [ ] Ratings require actual review count and valid rating. A score without reviews is not feedback. Implement authorization/moderation/eligibility before accepting reviews.
- [ ] Define pagination, loading/error/empty states and sorting semantics before swapping data adapters. Frontend sample school names are used only to match demonstration tutors after an exact verified-school-name match; this is not live tutor discovery.

## 4. Booking and My sessions (frontend preview already built)

- [ ] Session request **requires tutor acceptance**: pending → confirmed/declined/withdrawn/expired; only tutor may accept/decline, only involved accounts may read it. Existing backend immediately confirms bookings and has only confirmed/cancelled, which differs from the approved frontend flow.
- [ ] Align session/slot IDs, timestamps, duration, format, capacity, approval, duplicates and race-safe booking validation. Recheck availability/capacity at acceptance. Preview pending requests do not consume group seats.
- [ ] Accept per-course topic IDs, an optional Other topic and optional extra learning goals. Validate listed topic ownership; retain a request snapshot so later catalog edits do not erase intent.
- [ ] Return request status/history and cancellation/withdrawal permissions. Existing browser-only requests and examples must not migrate as real bookings automatically.
- [ ] Lessons will happen **inside StudyCircle**. Existing backend validates external Google Meet URLs; choose the actual embedded meeting provider and authorization design before enabling Join lesson. No meeting API is integrated in the frontend.
- [ ] Add real status notifications and clear timezone handling when requests become network-backed. Current actions are labelled preview and send no tutor notification.

## Not in the current release

Certification classes, paid tutoring, recordings, the archived floating-glass hero, and additional tutor management screens are not authorized implementation tasks in this handoff. Active scope is free student peer tutoring for college subjects and practical skills.

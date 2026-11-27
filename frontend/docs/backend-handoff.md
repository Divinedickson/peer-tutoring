# Frontend → backend handoff (ongoing)

Owner of the backend: the backend collaborator. **Frontend work must not modify `backend/`.**

Update this list whenever frontend behavior introduces or changes an API requirement. Check a box only after the backend exists **and an integration test against Django passes**. A frontend preview or a local HTTP test fixture does not satisfy a backend item.

## Current integration status

**Core online booking flow: browser-verified against local Django with existing verified test accounts.** User-confirmed checks cover approved tutor session creation, student browsing and booking, My Sessions/My Bookings history reload (including browser refresh), student booking cancellation, and tutor session cancellation with cancellation of the student's rebooking. Approved school-directory integration and browser selection are also user-verified. Student signup and combined verification are now implemented below, with their own live browser checks pending.

| Area | Frontend | Backend / integration status |
| --- | --- | --- |
| Sign in / restore / sign out | Implemented against existing accounts API; CSRF, HttpOnly refresh cookie, memory-only access token | Browser sign-in and restoration after refresh are user-verified against local Django. Browser sign-out remains unverified here. |
| Student signup | Details → review → check-email screens | Implemented through `/api/accounts/student-register/`: atomic pending account/membership, UUID idempotency key, one post-commit combined verification email. Legacy `/api/accounts/register/` is retired (404). |
| School directory | Signup searches the complete approved Django directory by name/abbreviation, retaining real IDs; at most eight suggestions | Public GET `/api/universities/` implemented and tested. Loading, empty, error/retry states; no signup preview fallback. Directory and browser school selection are user-verified. |
| Missing-school request | Separate request path in signup; no account or approval inferred | Missing request API and moderation process below. |
| Combined student email verification | Browser link, explicit confirmation, success/error/resend screens | Dedicated combined verification and resend routes implemented and tested for signup-created accounts/memberships. Console email backend; live signup/verification checks remain pending. Existing separate verification routes remain intact. |
| Student school details | Server-read, account-bound; no school editing in filters or tutor form | Existing GET membership can now join the approved directory for names/domains through the existing profile hook. Optional student year is now saved during signup and returned by membership GET. The profile display still needs a live browser check. |
| Tutor application | Live course application at `/become-a-tutor`, with grade and supporting explanation; server review status reloads | User verified that a newly verified student applied for TEST101 in React, received approval in Django Admin, and could create a session in React after approval. |
| Find a Tutor | Authenticated Django availability grouped by numeric tutor ID; real courses, local session times and booking actions | Browser-verified against Django: a fresh TEST101 session appeared after refresh, the student booked it, the filled one-on-one session disappeared from availability, and the confirmed booking appeared in My Bookings. The 18 sample profiles are gone. |
| Courses | Authenticated live `/api/tutoring/courses/`, real names/codes and university filter | Active courses remain listed without bookable tutor sessions. Loading, empty, error and expired-sign-in states; browser verification pending. |
| Remaining previews | Legacy session requests | Sample data remains only in the legacy `/sessions` preview route. It does not populate Courses or Find a Tutor. Signed-in My Sessions opens live tutor history. |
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

Booking sends only `{ "session": <numeric ID> }` to POST `/api/tutoring/bookings/`. A matching confirmed response supplies the booking ID/status, then availability is fetched again from Django. Django excludes the viewer's confirmed bookings from availability, including groups with remaining seats; other eligible students can still see those groups. The booking receipt remains above the results. No remaining-seat count is inferred from `capacity`, and no frontend booking-cutoff/eligibility calculation or `studentProfile.verified` gate is used. Django checks all current booking rules. The live flow confirms immediately; the pending/tutor-acceptance flow below belongs to the separate preview design.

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

#### Tutor Join meeting link

The authenticated owner-only `GET /api/tutoring/sessions/mine/` already returns `meeting_url` through `SessionOwnerSerializer`; the frontend now retains usable URLs. My Sessions shows **Join meeting** for scheduled sessions before `end_at`, including upcoming and in-progress sessions. It hides the link exactly at the end boundary, for cancelled/expired sessions, or when the URL is missing/invalid. A timer updates an open page at the end time and rechecks when the tab regains focus/visibility. This controls presentation, not the validity of the underlying Google Meet URL.

[MeetingLink.jsx](../src/components/MeetingLink.jsx) shares the existing My Bookings styling, HTTPS/no-embedded-credentials validation, new-tab behavior and opener/referrer protection. The tutor's time restriction does not change student meeting access or either attendance confirmation flow. No backend change or new migration is needed for this link.

Checks: **224 frontend tests passed**, build passed, ESLint passed for the changed JavaScript/JSX files, and `git diff --check` passed. `pipenv run python manage.py test tutoring.tests_sessions tutoring.tests_attendance --noinput` passed **42 tests** against the separate test database; its system check reported no issues. Existing negative naive-datetime cases emitted warnings. Tests cover upcoming/in-progress visibility, exactly at/after end, cancellation/expiration, missing/unsafe URLs, owner response fields, student access and attendance preservation.

User-confirmed browser result: the tutor opened the meeting from **Join meeting** on My Sessions.

Reproduction steps and remaining browser checks: with existing migrations applied, create a fresh future TEST101 session and open My Sessions as its tutor. Confirm Join meeting opens the supplied URL in a new tab before/during the session. A format-only placeholder does not establish a real meeting. Keep the page open through `end_at` and confirm the link disappears while history/attendance remain. Use a separate fresh session for cancellation and confirm its link disappears after cancellation. Verify the booked student's My Bookings meeting access and both attendance actions still follow their existing rules. Only opening the meeting from My Sessions is confirmed here; the additional visibility and access checks remain pending.

### Fifth integration step: student and tutor cancellation

[MyBookings.jsx](../src/components/MyBookings.jsx) offers **Cancel booking** only for confirmed records on scheduled sessions before `end_at`. The inline confirmation identifies the booking and explains that the seat and meeting access will be released while the booking remains in history. Confirming sends POST `/api/tutoring/bookings/{id}/cancel/` with `{}` through the existing authenticated client, then reloads GET `/api/tutoring/bookings/mine/`. The cancelled record remains visible with Django's updated status and no Join meeting link. No current university-eligibility gate is added. The newer end-time rule below supersedes the original unrestricted student cancellation window.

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

### Sixth integration step: approved university directory and signup selection

This step adds the explicitly requested backend directory alongside the React picker integration. GET `/api/universities/` is public, read-only, and returns the full active directory as a JSON array. Each row contains only `id`, `name`, `is_active`, and `email_domains` (active approved exact domain strings). Inactive universities and domains are excluded. An active university with no active domains has an empty array and cannot satisfy the existing school-email domain validation. No membership or personal data is serialized. Country, state, and aliases are omitted because the current University model has no such fields; optional display fields in the future contract below are not fabricated.

`backend/universities/views.py` uses a filtered domain prefetch (two queries for a nonempty directory), with a public 60-second cache header. `UniversityDirectorySerializer` in `backend/universities/serializers.py` explicitly lists public fields; `urls.py` adds the directory without replacing membership routes. Authentication is disabled for this public read, so a stale Bearer header does not block signup selection. No models or migrations changed.

[CreateAccount.jsx](../src/components/CreateAccount.jsx) continues to use [studentApi.js](../src/services/studentApi.js) and the existing [SchoolSelector.jsx](../src/components/SchoolSelector.jsx). Loading/error disables selection; an empty directory has an explicit message, and failures offer retry. The development preview fallback is removed from signup. Preview-only schools remain separate development data and cannot become approved options. The API normalizer accepts positive safe integer IDs from Django, keeps their string representations for the picker, and the existing payload helper converts a selection back to its numeric ID. Partial paginated responses fail explicitly instead of hiding schools. Selecting a school grants no membership or verification.

Actual checks:

- `cd backend` then `pipenv run python manage.py test universities accounts --noinput`: **132 passed**, including 7 new public-directory tests, on the separate PostgreSQL test database.
- `pipenv run python manage.py check`: passed.
- `pipenv run python manage.py makemigrations --check --dry-run`: no changes detected. No development migrations or data writes were performed.
- `cd frontend` then `npm test`: **179 passed**, including 7 new directory contract/search/real-ID/preview-rejection/error/empty/abort tests.
- `npm run build`: passed.
- `npm run lint`: the existing 4 errors and 4 warnings; no new findings. Existing errors remain in `BecomeTutor.jsx`, `useAppNavigation.js`, `navigation.js`, and `schoolSuggestions.js`; warnings remain in `App.jsx`, `BecomeTutor.jsx`, and `CreateAccount.jsx`.
- `git diff --check`: passed.

A read-only invocation of the actual directory view through Django's shell against the configured local database returned 200 and **Example University, ID 1**, with approved domain `students.example.edu`. This establishes the real local directory data, not a live browser result from that run. At that time the HTTP service at `127.0.0.1:8000` was unavailable. The user subsequently confirmed that the directory and browser school selection work.

Directory/selection reproduction steps (core selection is now user-confirmed; error-state checks are additional):

1. Start Django from `backend/` with `pipenv run python manage.py runserver`, and Vite from `frontend/` with `npm run dev`. Use Vite's displayed local URL; its existing `/api` proxy defaults to Django on port 8000.
2. Open `/create-account` while signed out, with browser DevTools Network open. Reload and inspect GET `/api/universities/`: expect 200, an array, and the current real Example University ID/domain. No sign-in is required.
3. In **School or university**, search **Example University** (or **EU**) and select it. The chosen name should remain after focus leaves the picker. With React DevTools if available, inspect `CreateAccount`'s selected `values.university`: expect the string `"1"`, matching the API's numeric `1`. No POST is needed to verify selection.
4. Block the directory GET in DevTools and reload: expect the unavailable message and retry, with no preview school choices. Unblock and retry to restore the real list. Use network throttling for the loading state; empty-directory behavior has automated coverage and does not require deleting local universities.
5. Stop at school selection. Account creation and combined email verification are implemented in the next step; missing-school requests remain follow-up work. The existing verified-account tutoring flow remains separate.

### Seventh integration step: atomic student signup and combined email verification

The existing Create Account and Verify Student Email screens now have their dedicated Django endpoints:

- POST `/api/accounts/student-register/` accepts the existing payload below and requires a UUID `Idempotency-Key`. It returns 201 with `id`, normalized `email`, `student_membership: { university }`, and Boolean `verification_email_sent`.
- POST `/api/accounts/verify-student-email/` accepts `{ "token": "..." }` only after explicit confirmation and returns `{ "email_verified": true, "membership_email_verified": true }` when both updates commit.
- POST `/api/accounts/student-resend-verification/` accepts normalized email and returns a generic acknowledgement for unknown, verified, ineligible, cooldown-limited, or eligible addresses. Missing-school requests are still separate and unimplemented.

`backend/accounts/student_serializers.py` validates names, exact active school/domain selection, Django password rules and matching confirmation, explicit Boolean `true` for student/18+ confirmations, and optional `student_year`. Client-supplied ownership/verification/privilege fields are rejected. `student_signup.py` creates User through the existing manager (password hashing) and calls membership model validation before saving. Both pending records and the retry receipt commit in one transaction. Student status and age are self-declared; email ownership verification is not independent proof of enrollment or age. Legacy register/verification routes, admin login, and JWT sign-in remain unchanged.

`StudentSignup` is a durable retry receipt keyed by the frontend UUID, protected by database uniqueness and row locks. It stores a secret-keyed request digest, the signup identity, a verification nonce, and the finalized public response; no raw request body, password, or signed token is persisted. Exact key/payload replays return the stored 201 response without dispatching another email. A changed payload under the same key returns 400. Invalid registrations roll back the receipt as well as the user/membership. A concurrent retry while the original post-commit delivery callback is running returns controlled 503 `signup_pending`; the frontend keeps its key/details for an explicit retry. It does not automatically repeat the POST.

Email is attempted only from `transaction.on_commit()`. Failure preserves the pending account, finalizes `verification_email_sent: false`, and allows an explicit resend. Successful dispatch means the configured backend accepted the message; the local console backend prints the link and does not deliver to a real inbox. Stable replay results are not rewritten by resends. The at-most-once registration dispatch reservation deliberately avoids automatic recovery sends: a process crash after commit can leave a pending response or unsent email, recoverable via the explicit resend flow. This is not a durable mail queue or an exactly-once delivery guarantee. Production receipt retention, cleanup/reconciliation, a real mail provider, and shared abuse controls remain deployment work.

Combined tokens use a dedicated signing salt and a 24-hour timeout, bind the original account, membership, university, normalized email, and current nonce, and cannot be replaced with legacy registration or university-verification tokens. Verification locks the receipt, membership, user, then approved domain/university, rechecks current identity/eligibility and unverified flags, and updates both flags atomically with server `verified_at`. Only one concurrent use succeeds. Invalid, expired, tampered, changed-identity, cross-purpose, and reused tokens return the same controlled 400. No access/refresh tokens are issued during verification. Normal CSRF-protected login works after email confirmation.

Public student endpoints accept JSON only, do not authenticate via cookies, set `Cache-Control: no-store`, and reject browser Origin headers that match neither the configured frontend origin nor the request's own origin. Non-browser callers may omit Origin. Existing login/refresh/logout CSRF requirements are unchanged. Per-IP throttles are 10/hour registration, 30/hour verification, and 10/hour resend, with numeric Retry-After on 429. Resend also uses a database-locked 60-second account cooldown and rotates the nonce, invalidating older links. Frontend resend controls re-enable after a minute. Local-cache IP counters are per-process and non-atomic; they are not sufficient distributed production abuse protection.

`FRONTEND_ORIGIN` configures the trusted origin used to construct links, defaulting to `http://localhost:5173`. It never comes from the incoming Host header. Use the exact Vite origin for local checks and a trusted HTTPS origin outside DEBUG. `STUDENT_EMAIL_VERIFICATION_TIMEOUT_SECONDS` is 86400 and `STUDENT_RESEND_COOLDOWN_SECONDS` is 60. Tokens are removed from the browser address bar on entry and kept only in memory; reopening the original console link is required after a page refresh.

Migrations generated and inspected, **not applied to development**:

1. `universities.0002_universitymembership_student_year`: optional year, blank by default for existing memberships.
2. `accounts.0002_studentsignup`: durable signup receipts and nonce/cooldown state; depends on the university migration.

Actual checks for the signup step:

- From `backend/`: `pipenv run python manage.py test accounts universities --noinput` ? **152 passed**, including 20 new signup tests covering atomicity, validation, password hashing, post-commit delivery/failure, idempotent and concurrent retries, nonce rotation, eligibility/identity changes, invalid/expired/reused/cross-purpose tokens, concurrent verification, and subsequent CSRF-protected JWT login.
- `pipenv run python manage.py check` ? passed.
- `pipenv run python manage.py makemigrations --check --dry-run` ? no changes detected.
- `pipenv run python manage.py migrate --plan` ? exactly the two migrations above pending.
- From `frontend/`: `npm test` ? **183 passed**, including four new retry/response, pending-key, link confirmation, and resend client tests.
- `npm run build` ? passed.
- `npm run lint` ? the same four existing errors and four warnings; no new findings. Errors remain in `BecomeTutor.jsx`, `useAppNavigation.js`, `navigation.js`, and `schoolSuggestions.js`; warnings remain in `App.jsx`, `BecomeTutor.jsx`, and `CreateAccount.jsx`.
- `git diff --check` ? passed.

Django tests use a separate PostgreSQL test database and the in-memory email backend; no demo accounts or memberships were created in development. The tests intentionally inject save failures to check rollback; those expected test exceptions do not represent a failed check. Live signup/verification remains pending.

Pending browser signup check using the requested local test address:

1. Review/apply the two pending migrations from `backend/` with `pipenv run python manage.py migrate`. Start Django (`pipenv run python manage.py runserver`) and Vite (`npm run dev` in `frontend/`). Use `http://localhost:5173` or configure `FRONTEND_ORIGIN` to match Vite before starting Django.
2. While signed out, open `/create-account`. Select **Example University** from Django, enter `directory-test@students.example.edu`, names and a strong matching password of your choice, and explicitly check current student and age 18+. Optional year is saved if supplied. Review and create the account. If this address already exists, use resend/sign-in as appropriate; do not reset its data.
3. Expect the check-email screen and a single new verification email in Django's console. A retry with the same form/key should reuse the saved result and not print another registration email. Do not share or record the link/token or password in reports.
4. Open the full `/verify-student-email?...` link from the Django console. Opening it does not consume it. Click **Confirm school email**; expect success, then use **Continue to sign in** with the same address/password. Account and membership email flags should both be true; membership has a server verification timestamp and any selected year.
5. Reopen the original link and confirm again: expect the invalid/expired/already-used message. For an expired link or failed delivery, use **Need a new verification link?**; allow the one-minute resend cooldown. New links invalidate previous ones. Do not expect delivery to a real inbox from the console backend.
6. Check field validation, verification errors, and sign-in restoration as additional live checks. These signup/verification browser outcomes are pending; the previously confirmed directory and tutoring flows are not being claimed as new signup evidence.

### Eighth integration step: real course tutor applications

[BecomeTutor.jsx](../src/components/BecomeTutor.jsx) replaces the tutor preview with a signed-in course application and saved application history. The existing **Become a tutor** navigation and `/become-a-tutor` route remain available. Signup and verification routes are unchanged by this step.

Through the existing auth client, [tutoringApi.js](../src/services/tutoringApi.js) loads `GET /api/universities/membership/` for the saved university ID and `GET /api/tutoring/applications/` for the current user's applications. The applications endpoint enforces current university eligibility; React does not gate on `studentProfile.verified`. It then loads `GET /api/tutoring/courses/?university=<saved ID>` and offers only that university's active courses with real numeric IDs. No school directory or preview school/course ID is used to infer approval.

The form requires one course, the earned grade (`B+`, `A-`, `A`, or `A+`), and a nonblank supporting explanation. POST `/api/tutoring/applications/` sends only `course`, `grade`, and `supporting_explanation`. Django derives ownership, rechecks eligibility/course university, rejects duplicates, and saves `pending`. Grades and explanations are self-reported reviewer evidence, not independently verified academic proof. No document upload, profile fields, notifications, or automatic approval are added.

[tutorApplications.js](../src/services/tutorApplications.js) keeps the draft in memory for the signed-in account, blocks duplicate clicks during submission and reload, preserves values on failure, and ignores aborted/stale responses. Account changes and page exit clear drafts and results. Old preview browser-storage drafts are neither read nor submitted. POSTs are not automatically retried after uncertain failures; the message directs the student to refresh application history first. Loading, missing membership, expired sign-in, eligibility/validation errors, empty courses, and empty history have explicit states.

After a successful POST, the application ID is shown and GET reloads saved applications. Browser refresh or **Refresh applications** retrieves **Pending**, **Approved**, or **Rejected**, reviewer notes and review time from Django. An inactive course's historical application remains visible by course ID if its catalog entry is absent. Already-applied courses cannot be submitted again, including rejected applications; editing/resubmission remains unsupported. Approval stays in Django Admin, which records reviewer/time and enforces current eligibility. Approved applications link to **Create session**, whose existing fresh applications/course reads offer active approved courses.

Actual checks for this frontend-only step:

- `npm test`: **199 passed**, including 16 new application tests for payloads, university scoping, validation/duplicates, review statuses, errors, account changes, stale responses, duplicate-click prevention, and the approved-course/signup route contracts.
- `npm run build`: passed.
- `npm run lint`: **3 existing errors and 3 existing warnings; no new findings**. Errors remain in `useAppNavigation.js`, `navigation.js`, and `schoolSuggestions.js`; warnings remain in `App.jsx` and `CreateAccount.jsx`. Replacing the preview removed the previous `BecomeTutor.jsx` error and warning.
- From `backend/`, `pipenv run python manage.py test tutoring.tests --noinput`: **32 passed** against the separate PostgreSQL test database, covering application/course API, constraints, eligibility, ownership, duplicate handling and admin approval/audit behavior.
- `pipenv run python manage.py check`: passed. `pipenv run python manage.py makemigrations --check --dry-run`: no changes detected.
- `git diff --check`: passed. No backend code, dependencies, or migrations added by this integration step; earlier signup work is preserved.

User-confirmed browser result: the newly verified student account applied for TEST101 in React, received approval in Django Admin, and could create a session in React after approval. No application/session ID, HTTP status, reviewer-note check, or error-path result is inferred from that report.

Reproduction steps and additional checks (automated API tests use HTTP mocks on the frontend and Django's separate test database on the backend):

1. Run local Django and Vite using the existing setup. Sign in as the new student after completing email verification. Open **Become a tutor** or `/become-a-tutor`.
2. Select **TEST101**, choose the earned grade, enter a supporting explanation, and submit once. TEST101 was observed as an active course at Example University in the local catalog; the student's verified membership must match its university. Expected: a saved application ID and **Pending** status. Refresh the browser and confirm it remains Pending.
3. In a separate admin tab, open **Tutoring > Tutor course approvals**, select that application ID, set status to **Approved**, optionally enter a review note, and save. Django records the reviewer and review time; the applicant must still meet eligibility.
4. Return to React, select **Refresh applications**, and confirm **Approved** plus the review details. Select **Create session** and confirm TEST101 is now offered with its real course ID. No session needs to be created for this check.
5. Check a duplicate application, blank explanation, unavailable eligibility, and sign-out/account switching as additional browser checks. These additional checks, pending-status persistence, and review-detail display remain unverified; the successful application/admin approval/session-creation flow above is user-confirmed.

### Ninth integration step: Find a Tutor uses live availability

**Find a Tutor** at `/tutors` (also the home route) now renders [AvailableSessions.jsx](../src/components/AvailableSessions.jsx) in its grouped view. It uses the same authenticated [tutoringApi.js](../src/services/tutoringApi.js) GET `/api/tutoring/sessions/` and [sessionBrowser.js](../src/services/sessionBrowser.js) state/booking flow as Available sessions. [liveTutors.js](../src/utils/liveTutors.js) groups by numeric `tutor` ID, deduplicates courses by numeric `course` ID, and orders sessions/tutors by their next returned start time. Equal tutor names do not merge different people, and equal course titles do not merge different course IDs.

Cards show the tutor name, course code/title/university, topic, session type and start/end times in the labeled browser timezone. A tutor appears only while Django returns bookable sessions for them. This is availability discovery, not a directory of all approved tutors. Django remains authoritative for university eligibility, approval, availability, capacity and booking cutoffs; the page neither calculates remaining seats nor gates on `studentProfile.verified`.

The 18 sample profiles, sample search suggestions/course shortcuts, rating/language filters, review labels, and preview profile panels are removed from Find a Tutor. Legacy query filters do not filter live results. Browse courses now uses its own live course endpoint; the legacy `/sessions` preview remains separate future integration work. Preview records are never merged into live cards. Old sample profile links without the legacy session-preview context show the unavailable-page state.

Booking posts only `{ "session": <numeric ID> }` to `/api/tutoring/bookings/`, shows the confirmed booking ID/status, and refreshes availability. A filled session disappears; a group may remain bookable for others. My Bookings is linked from the confirmation and remains the authorized place to retrieve a meeting link. Neither session cards nor tutor groups expose meeting links, email addresses, or fields invented from sample profiles.

Signed-out/restoring-auth, loading, empty availability, eligibility denial, expired sign-in and service/booking errors have explicit states. Eligibility denial links to Student school details. Refresh retries GET; POST is not automatically replayed. Account changes clear results and abort requests; stale replies are ignored. Duplicate submission prevention and successful-booking retention if refresh fails are shared with Available sessions. Signup routes and Django Admin approval behavior are unchanged; no backend edits or migrations are needed.

Actual checks:

- `npm test`: **206 passed**, including seven added tests for grouping/identity, course deduplication, ordering, response field privacy, real booking/refresh behavior, denied access without fallback profiles, and rendered tutor/session cards.
- `npm run build`: passed.
- `npm run lint`: **3 existing errors and 3 existing warnings; no new findings**. Errors remain in `useAppNavigation.js` (unused variable), `navigation.js` (control-character regex), and `schoolSuggestions.js` (unused assignment). Existing effect-dependency warnings remain in `App.jsx` and `CreateAccount.jsx`.
- `git diff --check`: passed.

User-confirmed live browser results against Django:

- A fresh TEST101 session appeared in Find a Tutor after refresh.
- The student booked the session.
- The filled one-on-one session disappeared from availability.
- The confirmed booking appeared in My Bookings.
- The 18 sample profiles are gone.

These manual results are separate from the 206 passing automated tests reported above. No additional HTTP statuses, IDs, meeting-link checks, or error-path results are inferred.

Additional user-confirmed group capacity results on Find a Tutor:

- After four students booked the same group session, the session was hidden from the fifth student.
- After one student cancelled before the booking cutoff, the session reappeared and the fifth student booked the open seat.

The verified full-capacity behavior is that the session is hidden, not that students see a **Full** badge on Find a Tutor. These are user-reported browser results; no additional HTTP statuses or direct fifth-booking rejection are inferred. No application tests were rerun for this documentation-only update.

Reproduction steps and remaining browser checks:

1. With Django and Vite running, sign in as the approved TEST101 tutor. Create a fresh session starting in the future, using a valid 30-90 minute interval, existing schedule gaps/limits, and a valid-format meeting URL. Confirm its saved session ID.
2. Sign in as a different verified, eligible student, preferably in a separate browser profile. Open **Find a Tutor** or `/tutors`. Expect that tutor's real name and TEST101 session with browser-local times, grouped under one tutor card. Multiple returned sessions for the same tutor share that card.
3. Verify the 18 sample profiles, sample ratings, languages, preview search/filter controls, and profile popups are absent. Live tutor star averages/counts are now supplied by Django (see Student star ratings below). Refresh the browser to confirm sign-in restoration reloads live availability. Find a Tutor should agree with Available sessions.
4. Book the fresh session once. Expect a real booking ID and confirmed status, followed by refreshed availability. A filled one-on-one session disappears; a group may remain for other students. Follow **View My Bookings** for the saved booking and any server-authorized Join meeting link.
5. Sign out and confirm only the sign-in prompt remains. If no bookable sessions exist, expect the explicit empty state rather than sample fallback. Sign-out, empty-state, eligibility/error/retry/account-switch behavior, multiple-session grouping, and meeting-link access from this fresh booking remain additional live checks; the successful discovery/booking/history results above are user-confirmed.

### Attendance confirmation in booking and tutor history

My Bookings now shows each booking's student/tutor confirmation timestamps and whether the other side is pending. My Sessions privately lists the tutor's student bookings, including each group participant, with a separate confirmation action per booking. Attendee names and IDs are returned only by the authenticated tutor's `/api/tutoring/sessions/mine/` history; public availability and students' booking history do not contain other attendees. Email addresses are not part of the attendee payload.

Both screens POST an empty object to `/api/tutoring/bookings/<booking_id>/confirm-attendance/`. Django derives the caller's side, requires a confirmed booking on a non-cancelled session whose `end_at` has passed, and records the server timestamp. Repeats preserve the first timestamp. Both timestamps together mean attendance is confirmed. Current JWT/account authentication still applies; later university eligibility or approval changes do not prevent participants confirming their historical attendance. Missing/other users' bookings return 404; early or cancelled confirmations return 400. Clients cannot supply a side or timestamp.

The existing auth client and account-scoped history controller handle submission, errors, duplicate clicks, stale replies and history reload. The UI uses Django's `can_confirm_attendance` flag instead of deciding eligibility from the browser clock. Refresh history after the end time if the page was already open. No timestamp is shown optimistically; an older server response without attendance fields offers no action. Confirmation does not change session/booking status or meeting access. Star ratings are implemented below; text reviews remain future work.

Migration `tutoring.0006_booking_student_attendance_confirmed_at_and_more` adds two nullable timestamps to existing bookings, initially unconfirmed. It was generated/reviewed but not applied to development. See `docs/setup_commands.txt` for actual checks.

Attendance checks: **323 backend tests passed** against the separate PostgreSQL test database; Django system and migration-drift checks passed, and `migrate --plan` lists only migration 0006. **220 frontend tests passed**, including nine new attendance contract/state/UI tests; build and `git diff --check` passed. Lint retains three existing errors (`useAppNavigation.js`, `navigation.js`, `schoolSuggestions.js`) and three existing warnings (`App.jsx`, `CreateAccount.jsx`), with no new findings.

User-confirmed browser result: attendance confirmation worked for **TEST101 session 8, booking 6**.

Reproduction steps and remaining browser checks:

1. Apply the migration locally from `backend/` with `pipenv run python manage.py migrate` and restart Django if needed. Keep Vite running.
2. Use a completed TEST101 session with an existing confirmed booking and a non-cancelled session. For a new test, create and book a future session normally, then wait for its end; no development record reset or fabricated confirmation is needed.
3. As the booked student, open My Bookings, refresh, and click **Confirm attendance**. Expect the saved student timestamp and **Tutor confirmation pending**. Reload to confirm persistence.
4. As the session's tutor in a separate browser profile, open My Sessions and refresh. Find that student booking and confirm it. Expect both confirmations; refresh the student's history to see the same result.
5. For a different booking, reverse the order. For groups, confirm each student's booking separately and verify other bookings remain pending. Before end time and on cancelled records, there should be no confirmation action. An unrelated account must not see the attendee list or confirm either side. Repeat POST/idempotency is covered by automated tests; the UI hides the action once that side is saved.

The attendance outcome for TEST101 session 8, booking 6 is confirmed above. The later browser results below also confirm independent attendance and ratings per group student booking. Confirmation order, timestamp persistence, repeat requests and rejection/privacy checks remain pending as manual checks unless separately recorded. Earlier user-confirmed booking/cancellation flows remain preserved.

### Student star ratings

My Bookings now offers a 1–5 star rating when Django returns `can_rate: true`. It sends only `{ "rating": 4 }` to authenticated `POST /api/tutoring/bookings/<booking_id>/rating/`. Django requires the booked student, a confirmed booking, a non-cancelled session at or beyond `end_at`, and both attendance timestamps on that student's own booking. Tutor/staff/other-student requests cannot rate someone else's booking (404). Ineligible and duplicate submissions return controlled 400 errors. Current JWT/account checks apply; later university eligibility changes do not prevent rating a qualifying historical booking.

`Booking.rating` and `rated_at` store the stars and server save time. The database checks the 1–5 range and enforces one non-null rating per student/session, even across cancelled/replacement booking records. The transaction uses the existing course → users in sorted ID order → session → booking locks, rechecks eligibility, and catches uniqueness races outside an inner atomic block. Duplicate requests do not overwrite a saved rating or time. Group students qualify and rate independently. Saved feedback remains historical if a booking is subsequently cancelled; rating edits, deletion, text reviews and moderation are not part of this version.

The success response and `GET /api/tutoring/bookings/mine/` include `rating`, `rated_at`, and `can_rate`. React reloads history after a confirmed save, retains values on errors, prevents duplicate writes, and clears/ignores account-specific work on sign-out or account changes. Saved stars appear after browser refresh. Older responses without rating fields offer no rating action.

Available-session discovery now includes `tutor_rating_average` and `tutor_rating_count`. Django aggregates all saved ratings across that tutor's courses and sessions using database subqueries; the available sessions' seat counts are not multiplied. Find a Tutor shows one aggregate per numeric tutor ID, rounded to one decimal for display, or **No ratings yet.** for a known zero count. Course search does not recalculate the average from visible sessions. Missing rating data is shown as unavailable rather than inventing feedback. Meeting links and private attendee lists remain outside discovery.

At implementation, migration `tutoring.0007_booking_rated_at_booking_rating_and_more` was generated and reviewed but left for local application. The implementation-time `migrate --plan` listed only this migration. System and migration-drift checks passed. Full backend suite: **334 passed**; final focused rating suite: **12 passed**, including the subsequently added one-on-one/lost-university-eligibility case. Frontend: **231 passed**, production build and `git diff --check` passed. Lint retains the three existing errors and three warnings documented above; no new findings.

Previously user-confirmed browser outcomes remain: attendance confirmation worked for **TEST101 session 8, booking 6**, and the tutor opened the meeting from **Join meeting** on My Sessions.

User-confirmed star-rating browser results:

- The rating for **TEST101 session 8, booking 6** persisted after refreshing **My Bookings**.
- **Find a Tutor** showed the tutor's updated average and rating count.

Reproduction steps and remaining browser checks follow. The two rating outcomes above are confirmed; the later browser results below also confirm group independence. Duplicate-form hiding, zero-rating display, ownership rejection and pending-attendance restrictions remain pending as manual checks.

1. From `backend/`, apply the reviewed migration locally with `pipenv run python manage.py migrate`, then restart Django; keep Vite running.
2. Sign in as the student who owns **TEST101 booking 6**. Open My Bookings and refresh. If that booking remains confirmed, its session is not cancelled and has ended, and both attendance confirmations are saved, the star form should appear. Otherwise use a fresh qualifying completed booking; do not reset the demo records.
3. Select a star value and submit once. Expect the saved stars on booking 6, then refresh the browser to confirm persistence and that no second submission form is shown.
4. Give the same tutor a fresh bookable TEST101 session using Create session. As an eligible student, refresh Find a Tutor and search TEST101. Expect the tutor's actual average and rating count; the count covers all saved ratings, not just this course or visible sessions. With only this first rating, the count is one and the average equals the selected value. A tutor without submitted ratings shows No ratings yet.
5. Additional manual checks: pending attendance hides the form; other students cannot rate booking 6. Group attendance and ratings working independently per booking are now user-confirmed below. Duplicate/concurrent rejection and broader aggregation cases remain automated coverage; the updated average/count display is user-confirmed above.

### Student-specific availability and session-card update

Each student-facing live session card now explicitly shows Django's tutor display name, including nested Find a Tutor sessions and My Bookings. Cards inherit the app font and use clearer course/topic, tutor, local-time and status styling. Find a Tutor combines a star, numeric average and count in one accessible summary, retaining No ratings yet for zero ratings. My Bookings uses native radio inputs with visible focus, selected borders/background, filled stars and a live selected-value label. Tab and arrow keys select stars; feedback is still saved only by submitting. Tutor photos and cancellation emails remain future work. The purple hero and search-box components/layout are unchanged. Narrow cards use stacked time details and wrapping rating controls.

`GET /api/tutoring/sessions/` now excludes sessions with a confirmed booking owned by `request.user`, using an `Exists` subquery on top of the existing eligibility, approval, capacity and booking-window queries. This applies to Find a Tutor and Available sessions and survives reloads. Group seats remain available to other eligible students. Cancelling removes that exclusion only if all normal availability rules still pass; a cancellation after the group booking cutoff does not reopen booking.

Booking success reloads availability. Cancellation success reloads booking history and notifies any mounted same-account discovery view to reload Django. Navigation back to discovery makes a fresh GET; returning to another browser tab refreshes availability on focus/visibility. No browser storage determines whether a session is booked. When Django returns a session again, the old in-memory confirmation guard is cleared so the student can rebook. Failed cancellations do not announce a change.

Student cancellation now checks server time **after acquiring the existing course → sorted user rows → session → booking locks**. New cancellation attempts at or after `end_at` return a controlled 400; a repeat of an already saved cancellation still returns its unchanged result. Student history omits `meeting_url` at that same boundary in addition to existing eligibility/approval/status checks. These rules do not delete or mark completed bookings cancelled: attendance confirmation and star ratings remain available when their own requirements pass.

[StudentBookingActions.jsx](../src/components/StudentBookingActions.jsx) hides both Cancel booking and Join meeting at the boundary, including on a page left open. It shares [useSessionTime.js](../src/hooks/useSessionTime.js) with the tutor Join meeting component, which continues to expire at `end_at`. Timers and focus/visibility checks remove stale actions after a suspended tab resumes. Django remains authoritative if browser time is inaccurate. The existing Google Meet URL itself is not revoked by hiding it or withholding it in later responses.

No model changes or migrations are needed. Checks for this update: **91 focused backend tests passed**, then **341 full backend tests passed** on the separate PostgreSQL test database. System and migration-drift checks passed. **237 frontend tests passed**, including end-time timers, booking/cancellation availability refresh, rendered actions and rating accessibility markup. Production build and `git diff --check` passed. Lint retains the three pre-existing errors (`useAppNavigation.js`, `navigation.js`, `schoolSuggestions.js`) and three warnings (`App.jsx`, `CreateAccount.jsx`); no new findings. Existing user edits in `docs/setup_commands.txt` and `docs/engineering_walkthrough.md` were left untouched.

User-confirmed browser results for the session-card and booking behavior update:

- Group attendance and ratings worked independently per student booking.
- Tutor cancellation cancelled both students' group bookings and removed both students' meeting links.
- Sessions with a confirmed booking disappeared from Find a Tutor for the booked student while remaining available to other students when seats were open.
- Student cancellation restored the session when it was still bookable.
- At the scheduled end, Cancel booking and Join meeting disappeared. Booking history, attendance and eligible ratings remained available.
- Tutor names, session-card layout, rating summaries and keyboard star selection passed the browser checks.

These are user-reported outcomes, separate from the automated checks above. No additional HTTP statuses, viewport/theme coverage or rejection cases are inferred. Existing attendance, Join meeting and star-rating results remain preserved. The subsequent UI cleanup is now user-verified as recorded below.

Reproduction steps and additional checks (use fresh TEST101 records; keep existing demo records). Only outcomes explicitly recorded above are confirmed:

1. Restart Django/Vite if necessary. Create a future group TEST101 session. As student A, find it in Find a Tutor and check the tutor name on the individual card, local times, and combined star/average/count. Book it: the receipt remains, but its session card disappears. Reload and confirm it stays absent.
2. In another browser profile, student B should still see the group if seats remain. As A, cancel before the session's end and booking cutoff, then return to Find a Tutor: the session should reappear and be bookable. Reload to confirm. Cancellation after the booking cutoff must not reopen it.
3. Keep a confirmed booking's My Bookings page open across its scheduled end. Join meeting and Cancel booking should disappear at the boundary; refresh history to verify the confirmed record remains without the URL. A direct new cancellation attempt should return 400. The tutor's Join meeting link must also disappear at end.
4. Refresh histories after end, confirm attendance on each side, then use the student's star form. Use Tab and arrow keys to choose a rating; verify the checked value, visible selection/focus and selected-value text agree. Submit and reload to confirm saved stars.
5. Check desktop and 375px/mobile widths: the purple hero/search layout should remain intact, tutor names and dates should wrap without horizontal overflow, and rating/cancellation controls should remain readable and keyboard/touch accessible. Confirm cards show only live Django results.

### Subsequent app-wide palette, typography and rating-input cleanup

This frontend-only cleanup uses shared light/dark color tokens in [theme.css](../src/theme.css) for purple accents, surfaces, text, borders, buttons, status colors, stars and focus indicators. [index.css](../src/index.css) loads a locally bundled Inter variable font with a system fallback and shared typography sizes. Navigation and live cards use consistent heading, tutor, time and supporting-detail styles. The theme selector, saved preference and initial-page theme bootstrap remain in place; the purple hero/search layout, routes and booking/attendance/rating behavior are preserved.

[BookingRating.jsx](../src/components/BookingRating.jsx) now renders a compact row of five stars using labelled native radio inputs: stars start empty, fill through the chosen value, and show text such as **4 out of 5**. Tab/arrow-key selection and visible focus remain supported. **Submit rating** is a separate action. Saved ratings use a simpler read-only star and numeric value. The user has now verified the compact star-rating input in the browser.

At the cleanup checkpoint, **240 frontend tests passed**, as did the production build, changed-file lint and `git diff --check`. Automated shared-token checks passed 4.5:1 for the tested text/button/status pairs and 3:1 for the tested star/control/focus pairs in both themes; they do not establish a full rendered accessibility audit. **User-confirmed visual verification:** the palette, Inter typography, compact star-rating input, and light/dark presentation on desktop and mobile passed the browser review. This confirmation supersedes the implementation-time pending visual checks; automated results remain separate evidence. No application tests were rerun for this documentation-only update.

## 1. Student-only registration and school verification

### Approved school directory

- [x] `GET /api/universities/` public, returning the full active directory as an array. Implemented response: `id`, `name`, `is_active`, and active `email_domains`. Django tests pass; directory and browser selection are now user-confirmed. The optional display fields in the example below describe possible future data, not fields in the current model.

```json
[{ "id": 1, "name": "Example University", "country": "United States",
   "state": "New Jersey", "aliases": ["EU"], "is_active": true,
   "email_domains": ["students.example.edu", "example.edu"] }]
```

IDs are positive integers; `email_domains` contains only active approved exact **student-issued** domains. `country`, `state` and `aliases` are optional display/search fields (prefer a standard country code internally). Same-name schools may exist in different places, so retain distinct institution IDs. Frontend searches names and abbreviations, then shows no more than eight suggestions with location. Do not expose student emails or counts of pending accounts. The frontend checks domain fit for feedback; the server must enforce it independently. A subdomain is accepted only if explicitly listed; `.edu` alone is not trusted.

- [ ] Build a maintainable school import/review process. The [Hipo directory](https://github.com/Hipo/university-domains-list) supplies a useful starting list of names and countries, but its coverage is incomplete and its listed domains can differ from actual student email domains. The frontend's [snapshot](../src/data/school-preview-source.md) has 10,254 entries and is **development preview only**. Curate active institutions and student-issued email domains before registration; never import Hipo domains as automatically approved. Refresh names and aliases periodically, merge true duplicates, preserve distinct campuses, and support school additions through review.
- [x] Supply the whole approved directory (coordinate a paged/search adapter with the frontend before changing the contract). The current frontend expects full results; a first page alone would hide schools. Serve a cacheable response and keep school IDs stable. Alias examples such as `WPU` should resolve to the intended school while the location distinguishes duplicates.

### Missing-school requests (NEW)

- [ ] `POST /api/universities/school-requests/` public JSON, with an `Idempotency-Key` header. The frontend sends `{ "name": "Example College", "country": "United States", "email": "student@example.com" }` and requires `{ "received": true }` before showing receipt. Validate lengths and email format; apply rate limits and deduplicate requests. Do not create an account, university membership, active school, or verified domain from this request. Return 400 field errors for `name`, `country`, `email` and 429 with `Retry-After` when appropriate. Decide origin/CSRF protection for this public POST alongside student registration.
- [ ] Provide an admin review queue for requests: confirm the institution, location, and actual student-issued email domain(s), then approve/add it to the active catalog. Clarify how to notify the requester and handle rejected/duplicate submissions. No frontend claim of email delivery or approval is made from request receipt alone.

### Atomic student registration (NEW, not legacy register)

- [x] `POST /api/accounts/student-register/`, public JSON, `Idempotency-Key` UUID header. Must save account + pending university membership atomically, validate active school/domain, unique email, password and both confirmations. Enqueue email after the transaction commits. Retrying the same key/payload must not duplicate account creation or email dispatch; a reused key with a different payload must fail.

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
- [x] Add and persist optional `student_year` and expose it in membership GET (below). Reuse existing account first/last name; do not create duplicate identity fields unnecessarily.

### One email link verifies both account and school mailbox

- [ ] Send an actual email through a configured mail provider (current console output/raw token instructions are not delivery). Include the trusted configured frontend origin, e.g. `https://app.example/create-account` for entry, and **`https://app.example/verify-student-email?token=...`** for confirmation. Construct links from configured origins, not an untrusted Host header. SPA hosting must serve `index.html` for this deep link. No tracking pixels on the verification page.
- [x] `POST /api/accounts/verify-student-email/` public `{ "token": "..." }`.
  Must verify the account email AND membership email together only when they match the current school/email registration. Bind a purpose-specific, single-use, expiring token to user, school, membership and email; recheck active user/school/domain and eligibility. Do not accept a legacy generic account token as proof of school verification. Expired, tampered, reused or reassigned tokens return 400. GET/browser prefetch/email scanners must not consume the token.

```json
{ "email_verified": true, "membership_email_verified": true }
```

The frontend removes the token from the address bar before React navigation captures history, keeps it only in memory, and posts only after the user clicks Confirm. Reload requires reopening the original email link. Verification does not automatically sign in the user.

- [x] `POST /api/accounts/student-resend-verification/` public `{ "email": "..." }`. Return the same successful JSON response for unknown, already-verified and eligible addresses to avoid exposing account existence. Apply server throttling and resend limits, invalidate older links as appropriate, handle delivery failure without logging tokens. Frontend message is intentionally generic.
- [x] Decide CSRF/origin protection for the implemented public student POST routes and retain server throttling (JSON-only, no cookie authority, Origin validation; see implementation above). Missing-school requests still need their own implementation. The existing authenticated refresh/login/logout flow already uses CSRF; do not replace it or return refresh tokens in JSON. New routes above currently use same-origin JSON requests, not session authentication. If these routes require a CSRF header, coordinate an adapter update before release.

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

The numeric university/email/eligibility fields and `student_year` now exist; `university_name` remains a proposed addition, with the current frontend obtaining names from the directory. Missing membership remains 404. Frontend requires server verification flags plus a matching approved directory domain before enabling My school. Failures do not grant verification. Pending accounts cannot sign in until email confirmation, matching the existing login policy.

- [ ] Reject arbitrary university reassignment from profile/filter/application requests server-side. A future school transfer requires its own re-verification/admin policy. “Any school / My school” only changes discovery; no school picker is exposed there.
- [ ] Define a verified enrollment/migration path for older accounts with no school membership. Current status screen explains the missing membership; frontend does not invent one. Password recovery is still missing and needs its own contract before a reset link is offered.
- [ ] Integration test with real Django/database/mail: student creation, duplicate retries, invalid school/domain, missing confirmations, weak password, mail outage/resend, expired/reused token, both flags set atomically, verified login, membership read, logout/session expiry. Check domain deactivation and any account email change invalidate eligibility.

## 2. Tutor applications (live course application implemented)

The eighth integration step above implements the existing Django contract. Application, admin approval and subsequent React session creation are now user-confirmed in the browser; additional error-path checks remain pending.

- [x] Authenticated eligible students apply for a course at their saved university. Django derives ownership and university from the current account/membership; clients cannot submit alternate ownership or review fields.
- [x] Submit only `course`, `grade`, `supporting_explanation`; show saved pending/rejected/approved status per course. Approval remains in Django Admin, and Create session uses active approved course IDs. There is no global tutor role or independent grade verification.
- [x] Use real numeric course IDs; preview string IDs and stored preview drafts never become applications. Saved application history comes from Django; unsent drafts exist only in memory and are discarded on account change or page exit.
- [ ] Expanded tutor profiles (subject topics, learning levels, teaching languages, teaching style/experience) remain separate future work. Decide which fields would be public versus reviewer-only before extending the current contract. Document uploads are not implemented.
- [ ] Unlisted subjects need moderation, not automatic course creation. Persistent application drafts and application editing/resubmission are not implemented.

## 3. Discovery, tutor cards and course browsing

- Find a Tutor now uses real available sessions, grouped by tutor ID, as described in step nine. Discovery after refresh, booking, removal of the filled one-on-one session, confirmed My Bookings history, and removal of the 18 sample profiles are user-confirmed against Django. Sample-dependent filters and labels are removed from that screen; additional browser checks remain listed above.
- [ ] Live-browser verification of Browse courses (now integrated with the active catalog endpoint), and integration of any future public tutor profiles. Additional topics, category, images, tutor headshot/header, year, teaching language/level, and public profile fields need supported data/contracts before display.
- [ ] Add live course/topic/tutor search suggestions and filters if needed, using supported server fields and counts. Old preview queries do not constrain current live tutor cards.
- [ ] Future availability, format, duration and authenticated My school filters must match the same returned session and current account context. Do not accept a URL school ID as authenticated identity. Language, learning-level and rating filters require real supporting data first.
- [x] Live star averages/counts use saved, student-owned ratings after both attendance confirmations, as described above. Empty counts show No ratings yet. Text reviews, rating edits and moderation remain future work.
- [ ] Coordinate pagination before changing the current unpaginated availability response. The live screen already has loading/error/empty states and orders by next returned session; sample school matching remains only in legacy preview behavior.

## 4. Booking and My sessions (frontend preview already built)

- [ ] Session request **requires tutor acceptance**: pending → confirmed/declined/withdrawn/expired; only tutor may accept/decline, only involved accounts may read it. Existing backend immediately confirms bookings and has only confirmed/cancelled, which differs from the approved frontend flow.
- [ ] Align session/slot IDs, timestamps, duration, format, capacity, approval, duplicates and race-safe booking validation. Recheck availability/capacity at acceptance. Preview pending requests do not consume group seats.
- [ ] Accept per-course topic IDs, an optional Other topic and optional extra learning goals. Validate listed topic ownership; retain a request snapshot so later catalog edits do not erase intent.
- [ ] Return request status/history and cancellation/withdrawal permissions. Existing browser-only requests and examples must not migrate as real bookings automatically.
- [ ] Lessons will happen **inside StudyCircle**. Existing backend validates external Google Meet URLs; choose the actual embedded meeting provider and authorization design before enabling Join lesson. No meeting API is integrated in the frontend.
- [ ] Add real status notifications and clear timezone handling when requests become network-backed. Current actions are labelled preview and send no tutor notification.

## Not in the current release

Certification classes, paid tutoring, recordings, the archived floating-glass hero, and additional tutor management screens are not authorized implementation tasks in this handoff. Active scope is free student peer tutoring for college subjects and practical skills.


### School-email-only signup, live Courses and Sign out update

Caller inspection found no React use of `/api/accounts/register/`. That legacy route and its unused creation view/input serializer are removed; it now returns **404**. `/api/accounts/student-register/` is the only public signup route. Existing `/verify-email/`, `/verify-student-email/`, `/student-resend-verification/`, and authenticated university verification remain available. Existing accounts/sign-in and admin are unchanged.

Automated checks confirm one post-commit signup email, no extra dispatch on idempotent replay, and verification of both account and membership from the email's link. A previously existing account can use its account-only verification token and sign in without a membership. These checks use the test database and in-memory email; inbox delivery and this route-retirement browser check remain unverified.

`BrowseCourses.jsx` at `/courses` now loads `GET /api/tutoring/courses/` through `tutoringApi.js` and the shared access-token client. It shows only returned course IDs/codes/titles/university names, with trimmed, case-insensitive partial name/code search and a real university-ID filter. Active courses stay visible without bookable sessions. Django requires an active, login-email-verified JWT user; university membership verification is not a directory gate. No student-profile preview flag is consulted. Loading, empty/filter-empty, errors/retry, restored/expired sign-in and account changes are handled; aborted/stale reads cannot repopulate a previous account's state.

The account menu's **Sign out** is a full-width shared secondary action. It uses theme surfaces/text/borders, neutral hover, visible keyboard focus, and a disabled pending state. Shared theme contrast tests cover the relevant token pairs in both themes. New desktop/mobile visual verification remains pending.

Checks: focused backend accounts/course suite **115 passed**, full backend suite **342 passed** on the separate test database; Django system and migration-drift checks passed; **251 frontend tests passed**; production build and `git diff --check` passed. Changed-file lint has no new findings (two existing App warnings). Full lint retains three existing errors in `useAppNavigation.js`, `navigation.js`, `schoolSuggestions.js` and three existing warnings in App/CreateAccount. No migration is needed.

Browser checks for this update (pending):
1. Use Create account with a new address at an active approved school and both confirmations. Check one email, follow its link and confirm, then verify both flags in Admin and sign in. An identical idempotent retry must not dispatch again. Confirm the retired POST returns 404 in your API client; do not publish private request data.
2. Sign in with an existing account. On desktop and a narrow mobile viewport, open the account menu in Light and Dark appearance. Hover/focus **Sign out** with the keyboard, activate it, and confirm sign-out clears the account and Courses data. Sign in again and reload.
3. Open **Courses**, search `test101` and part of its title, filter by its real university, clear filters, and refresh. Confirm a real active course with no bookable tutor session remains listed. Search nonsense for no matches; block the course request temporarily to check error/retry. No sample catalog or fake categories/tutor counts should appear.


### Self-service account deletion (implementation; browser checks pending)

Account menu -> Account Settings -> Delete account opens an explicit permanent
removal explanation. Current password and final checkbox confirmation are required;
submissions are disabled while pending. `POST /api/accounts/delete/` uses the
existing Bearer client and accepts only `password` and `confirm: true`. A 204
clears in-memory auth, broadcasts sign-out to other tabs, and returns to the public
homepage with a confirmation. Stale responses from a previous account are ignored.

The shared Django deletion service preserves the superuser confirmation flow.
Self-service deletion verifies the password under existing course/related-record/
user/session/booking locks in one transaction. Student booking records are removed,
freeing seats. Hosted sessions and ALL their dependent bookings are removed,
including other students' historical records. Upcoming scheduled sessions are
cancelled before removal. Individual notices for their confirmed bookings capture
recipient/course/tutor/time details before deletion and run only after commit.
They link to Find a Tutor (`/tutors`), explicitly explain the removed history, and
do not link to My Bookings. Previously cancelled bookings receive no notice.
Rollback discards notifications and restores all affected records. Repeat requests
cannot send these notices again. Unrelated users and bookings are retained.

Access JWTs resolve the user in the database and refresh requires that user and
its outstanding token, so deletion prevents reuse on other devices. No migration
is needed. Password attempts are throttled at five requests per user per hour
using DRF's cache throttle. The default local cache is per process and throttle
counters are not atomic; a shared cache/stronger rate enforcement is required for
multi-worker deployment. Email is best effort, with sanitized failure logging:
there is no durable queue or retry. A process failure after commit can lose a
notice, and delivery failure does not undo account deletion.

After local PostgreSQL became available, all 403 backend tests passed against
the separate test database, including 29 focused deletion/admin/cancellation-email
tests. Coverage includes wrong passwords, ownership, throttling, both roles,
rollback, multiple recipients, concurrent deletion and old access/refresh
credentials on two simulated devices. Django system and migration-drift checks
passed; no migration is needed for account deletion. All 282 frontend tests,
the production build and git diff --check passed. Changed-file lint has no new
findings; the existing App hook-dependency warning and navigation.js
no-control-regex finding remain. Browser and inbox checks below are pending.

Manual check (disposable accounts only): give a disposable tutor/student both an
upcoming student booking and a hosted group session with two other confirmed
students. Try an incorrect password, then confirm deletion. Check the signed-out
homepage, the freed seat, the removed hosted session and dependent history, and
two individual console/inbox notices linking to Find a Tutor. Verify a second
device's old sign-in can no longer access protected data or refresh. Real-account
deletion and live browser/inbox verification have not been performed.

### Account settings, sign-in return, and password recovery

Account Settings already had the password-confirmed deletion form and authenticated
endpoint. A desktop CSS rule hid its menu link; it is now explicitly visible in
both layouts, under the labeled Account menu. Deletion behavior is unchanged.
The sign-in page no longer offers "Back to where you left off"; automatic safe
internal-page return remains in the navigation hook.

The shared layout alone renders WorkspaceBar. Its React key previously collided
with the sibling Assistant key when both used the account ID. They now use distinct
prefixes. The browser regression signs in from Courses and returns without a
reload, checks exactly one workspace with Learning selected, checks restoration,
and covers student/tutor menus at 1280px and 390px. Restoring the old keys reproduced
three duplicate-key warnings; the fixture did not consistently reproduce a visible
second bar. Public account pages and restoration keep the workspace hidden.

Password recovery did not previously exist. Forgot password links to
`/forgot-password`; POST `/api/accounts/password-reset/` gives the same confirmation
for known and unknown addresses. Active accounts with usable passwords receive an
individual email through the existing Django email configuration. The configured
FRONTEND_ORIGIN supplies `/reset-password?uid=...&token=...`. Django's password-reset
token generator supplies a one-hour, single-use token. POST
`/api/accounts/password-reset/confirm/` validates the token and password under a user
row lock. The frontend keeps credentials in component state and removes them from
the URL; reopening the original email link is necessary if that page is reloaded.
No new model or migration is needed. Reset does not verify email or school membership.

Simple JWT password-change revocation is enabled for access tokens, with an explicit
matching check in refresh. Django session hashes also invalidate prior sessions.
Tokens issued before this configuration lack the password claim and require a fresh
sign-in. Reset endpoints use the existing local-cache throttle (10 requests per IP
per hour); distributed rate enforcement remains deployment work. Delivery failures
log a generic message and retain the generic request confirmation. There is no durable
email retry queue. Console delivery remains the default; real SMTP uses the existing
email environment configuration.

Checks: 107 accounts tests passed on the separate PostgreSQL test database; the four
reset tests passed again after adding Django-session invalidation coverage. All 284
frontend unit tests and the production build passed. System and migration-drift
checks passed. The desktop/mobile navigation regression uses API fixtures. A separate
opt-in Django LiveServer browser test also passed: a disposable test-database account
requested recovery from React, followed the actual link captured from Django
in-memory email, reset its password and signed in with the new password. No live
account was changed and real provider/inbox delivery remains unverified. Changed-file
lint has no new findings; existing App hook-dependency and navigation control-regex
findings remain. git diff --check passed.

Real inbox check (pending): use a disposable account, keep a second
browser signed in, request a reset, follow the emailed link and choose a new password.
Verify old-password rejection, new-password sign-in, rejection of a reused link and
of protected requests/refresh from the old browser. Repeat the request with an unknown
address and compare the generic confirmation. Do not publish the link or password.
Run the browser regression with Vite running: `node tests/account-flows.browser.mjs`
from frontend, using an available Playwright installation (`PLAYWRIGHT_MODULE` can
specify its module URL); APP_URL defaults to http://127.0.0.1:5178.

For the real Django browser reset test, run Vite on port 5178, set
STUDYCIRCLE_BROWSER_TESTS=1 and PLAYWRIGHT_MODULE to the available Playwright module,
then run `pipenv run python manage.py test accounts.tests_password_reset_browser --noinput`
from backend. This test uses Django's separate test database and skips unless explicitly enabled.

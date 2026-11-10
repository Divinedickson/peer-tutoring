# Frontend → backend handoff (ongoing)

Owner of the backend: the backend collaborator. **Frontend work must not modify `backend/`.**

Update this list whenever frontend behavior introduces or changes an API requirement. Check a box only after the backend exists **and an integration test against Django passes**. A frontend preview or a local HTTP test fixture does not satisfy a backend item.

## Current integration status

| Area | Frontend | Backend / integration status |
| --- | --- | --- |
| Sign in / restore / sign out | Implemented against existing accounts API; CSRF, HttpOnly refresh cookie, memory-only access token | Existing routes inspected; local HTTP contract fixture tested. Live Django integration not yet verified. |
| Student signup | Details → review → check-email screens | **Blocked on new contracts below.** Legacy `/api/accounts/register/` does not save university or year. |
| School directory | Search by name/abbreviation with country/state in a 10,254-school development preview; at most eight suggestions | Missing approved directory API. Hipo preview entries have no verification authority. |
| Missing-school request | Separate request path in signup; no account or approval inferred | Missing request API and moderation process below. |
| Combined student email verification | Browser link, explicit confirmation, success/error/resend screens | Missing combined verification and resend routes. Existing account and membership verification are separate. |
| Student school details | Server-read, account-bound; no school editing in filters or tutor form | Existing GET membership needs the directory for names/domains. Optional year/name additions below. |
| Tutor application | Local preview, account name/school/year reused | Existing application payload differs from preview. No application is submitted. |
| Discovery / booking / sessions | Search, filters, cards, topic choices, pending requests, session previews | Sample data / browser storage. Backend contracts still need alignment. |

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

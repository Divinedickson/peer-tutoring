# Navigation and booking preview

## Routes

- `/tutors`: tutor search, course selection, filters, and sorting.
- `/tutors/:id`: a tutor profile; `section=sessions` opens availability.
- `/courses`: course directory; `q` and `category` retain its controls.
- `/sessions`: My sessions; `view=pending` or `view=history` selects a view.
- `/become-a-tutor`: the three-step tutor application preview.

Search, selected course, sorting, and filter parameters are validated in
`src/utils/navigation.js`. Learning notes are excluded from URLs and history
state. A profile opened from My sessions includes `from=sessions` so refresh
keeps that background view. The site title follows the current page/profile.

Native links support opening pages, courses, and tutor profiles in another tab.
Page/profile navigation adds a history entry. Typing and filter edits replace
the current entry, avoiding a Back step for every keystroke. Window and panel
scroll positions are saved per history entry, including immediately before a
refresh. Closing an internally opened profile returns to its originating
entry. A directly loaded profile closes to its corresponding tutor list.

## Local preview data

Tutor/session data is still supplied by `src/data/tutors.js`. Booking requests
remain browser-only demo records in localStorage. Unsent notes and selected
times are kept in sessionStorage per history entry. Opening a shared profile
link starts a separate draft. Draft restoration checks both the session ID and
its start timestamp, since sample slot IDs can be reused on a later day.

A saved confirmation is shown only if its request record exists. Missing tutor
profiles and unknown client pages have recovery links. Restricted tutor
profiles continue to require subject approval before accepting a request.

## Booking API handoff

`BookingPanel` accepts an asynchronous callback:

`onCreateRequest(tutor, session, note, { signal })`

Resolve with `{ booking }` after saving, or `{ error, code }` for a recoverable
problem. Current error codes include `unavailable`, `duplicate`, and
`approval-required`. Unexpected failures show a retry action while retaining
the note. An unavailable time is removed from that panel's choices so another
time can be selected. A 20-second client timeout aborts the adapter signal and
returns to the form. Submission controls prevent duplicate clicks.

The current App callback saves locally and makes no booking API request.
Delayed, failed, unavailable-time, and timeout responses were exercised with
controlled browser component tests. Live Django integration remains future
work. The API must enforce authentication, subject approval, tutor acceptance,
capacity, and duplicate protection. Use server idempotency and reconcile saved
requests after an uncertain response: aborting a client request does not prove
that a server operation was cancelled.

## Hosting

Vite development serves these routes locally. Production hosting must serve
`index.html` for client page/profile paths, including direct refreshes. Keep
backend API paths and asset responses separate from that fallback. No hosting
or backend configuration was changed in this step.

## Tutor application preview

`BecomeTutor` provides subject selection (college subjects or practical skills),
learning levels, teaching languages, a public-profile draft, and separate subject
experience for review. An unlisted subject can be entered without adding it to
the published catalog. The sidebar updates the profile preview using the six
existing subject images; it does not show ratings or an approval check.

The form validates before each step and offers an editable review. Finish preview
only completes the local walkthrough. It makes no network request, submits no
application, grants no approval, and creates no published tutor or session.
Sign-in, application review, availability management, and a real submission API
are later work. School and student year are optional preview fields; eligibility
and approval rules must come from the backend before real submissions are added.

Application details are stored in sessionStorage at
`studycircle.tutor-application-preview.v1`. They survive navigation and refresh in
that tab, remain separate from finder URLs/history, and can be cleared using
Start over with confirmation. Storage failure leaves the form usable with an
explicit saving notice. The application experience field is excluded from the
public profile preview; it is still browser-local data, not a private server
record. No email, credentials, document uploads, or grades are collected here.

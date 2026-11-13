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

`onCreateRequest(tutor, session, note, { signal, learningFocus })`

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


## School selection

A shared `SchoolSelector` is used by the tutor application and the learner's
school picker in both desktop filters and the mobile filter sheet. The list is
searchable by words in a school name, supports keyboard selection, and always
includes My school isn't listed. Only that choice exposes the manual name field.
Optional remains a field label; No school selected clears the choice.

The current catalog is still the three sample universities in
`src/data/filterOptions.js`. The component accepts that list as data so it can be
replaced with a backend catalog later. No catalog endpoint is currently wired.
Entering a name does not add a university record or verify an affiliation.

Application drafts retain the canonical name and selected school ID. Existing
name-only drafts migrate to either a matching listed choice or the manual field.
In the application, a chosen unlisted school needs a name, while the entire
school field can still be left unselected. The public preview and review summary
continue to show the chosen name.

Finder URLs retain listed IDs, or `schoolId=other` with a bounded `schoolName`.
A My school filter for an unknown name yields no sample tutors; it cannot match
independent tutors via a missing affiliation ID. A typed name matching a catalog
school exactly can resolve for filtering, with case and whitespace normalized.
School chips and empty-result recovery use the typed name and retain the other
search preferences. Clear all still clears filters without erasing the chosen
learner school.


## Booking topics and learning goals

The booking Review screen includes course-specific multiple topic choices,
a searchable list, an Other topic option with a separate 160-character field,
and the existing optional 500-character learning-details note. At least one
course topic or a described Other topic is required. A checked Other option
needs a description even when course topics are also selected.

`src/data/courseTopics.js` supplies starter topics for all current courses.
Listed by tutor means a specific topic matches a tag on that tutor's profile;
a broad course keyword does not imply coverage of every topic. Additional topics
are marked Ask tutor first. Both kinds of request continue to require tutor
acceptance; these labels grant no new subject approval.

The callback's `learningFocus` option carries
`{ topicIds, otherTopicEnabled, otherTopic }`. Drafts preserve these selections
alongside the optional note, including when a saved time becomes unavailable.
A snapshot of topic labels and listing indicators plus the Other text is saved
as `booking.learningFocus`. Confirmation and My sessions display that focus,
with the optional extra details kept separately. Older notes-only records and
drafts remain readable. Topics and goals never enter profile URLs or navigation
history; they remain in the existing browser-local preview storage.

No backend booking payload or tutor-request inbox is connected in this step.
The real API will need course-topic validation, a custom-topic field, and the
learning-details note, and must return them for both student and tutor views.
The backend remains responsible for authentication, approval, acceptance, and
capacity. Clearing or changing topic choices cannot alter those checks.


## Appearance preference

The shared Site menu offers Appearance: Use device setting, Light, and Dark.
The default follows `prefers-color-scheme`, including device changes while the
page is open. An explicit light or dark choice takes precedence. The preference
is saved at `studycircle.theme-preference.v1` in localStorage and synchronized
between tabs; clearing it returns to the device setting. If storage is blocked,
the choice still applies to the open app with a notice explaining that refresh
will lose it. This setting is independent of the existing motion preference.

The document receives `data-theme` before the React bundle loads, then the
preference hook updates it along with native control color-scheme and browser
theme-color. The current light palette is the base; `src/theme.css` supplies dark
surfaces, accessible action colors, borders, and status/validation colors across
finder cards, course browsing, booking, My sessions, school choices, and tutor
applications. The existing subject artwork and automatic motion are retained.


## Sign-in integration

The new `/sign-in` route uses the existing Django account contract; see [sign-in.md](sign-in.md). Header identity is supplied by the authenticated account. Booking and application records remain local previews until their APIs are connected. A booking-panel sign-in link returns to the same private history entry and draft after authentication or cancellation.


Student signup, school verification and account-bound school details: see the ongoing [frontend to backend handoff](backend-handoff.md). Backend additions are required; no backend files were changed.

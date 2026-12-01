# StudyCircle Assistant

This guide describes the current implementation. The assistant provides two approved FAQs, read-only session discovery, and subject-specific tutor rating lookups. **Students book through Find a Tutor**, not through chat. It cannot create bookings, approve tutors, cancel sessions, or change accounts.

## Signed-in chat drawer

[App.jsx](../frontend/src/App.jsx) mounts the Assistant outside the page switch and keys it by account ID. [Assistant.jsx](../frontend/src/components/Assistant.jsx) and [Assistant.css](../frontend/src/components/Assistant.css) implement:

- A bottom-right launcher only after sign-in is confirmed; no Assistant navigation item.
- A full-height right drawer, up to 440px wide on desktop, with a dimmed backdrop. At widths of 760px or less it occupies the full screen.
- A compact StudyCircle header, close button, welcome bubble, and three clickable suggestions. Suggestions disappear after the first student message.
- An independently scrolling transcript and pinned textarea composer. Visual Viewport resize/scroll events adjust the drawer height and top position for the mobile keyboard; CSS uses `100dvh` as a fallback.
- Enter sends; Shift+Enter inserts a newline. IME composition does not trigger a send. Blank input and duplicate pending submissions are blocked.
- New replies are followed when the student is within 64px of the bottom. Scrolling up preserves their position and exposes **Jump to latest**.
- Escape, the close button, or the backdrop closes the drawer. Background content is inert while open, keyboard focus stays inside, and closing returns focus to the launcher. Shared theme tokens provide light/dark colors and typography.

Closing the drawer and navigating between pages keep the conversation and draft. Sign-out, account switching, a full page reload, or unmounting the app clears them. There is no transcript persistence in browser storage or Django. The panel controller feeds React state; it aborts pending requests on teardown and ignores late replies. The API client also checks that the account has not changed before accepting a response.

Old `/assistant` links wait for session restoration. Signed-out visitors use the existing sign-in return destination; after sign-in the app opens the drawer over Find a Tutor and replaces the legacy route. Ordinary launcher use does not change the current page.

## Request flow

1. [assistantPanel.js](../frontend/src/services/assistantPanel.js) appends the student's message and calls [assistantApi.js](../frontend/src/services/assistantApi.js). The current message and bounded search context are sent: ordered candidate course IDs, up to three last displayed session IDs, timezone, date/time preferences, pending clarifications, search status, and the assistant's last question. Session references are separate from course choices. Previous bubbles remain display history; the full transcript is not sent. A failed network/API request can be retried without duplicating the student bubble.
2. The API client obtains an access token through [authClient.js](../frontend/src/services/authClient.js), including its existing refresh behavior, and posts JSON to `/api/assistant/chat/` with a Bearer header. Its timeout is 12 seconds.
3. [config/urls.py](../backend/config/urls.py) includes [assistant/urls.py](../backend/assistant/urls.py), which routes to `ChatView.post()` in [views.py](../backend/assistant/views.py).
4. `VerifiedJWTAuthentication` and `IsAuthenticated` run **before** message validation, Groq, or session queries. The database user must remain active with a verified login email. Missing/invalid authentication returns 401. University eligibility is additionally required for live search, not for FAQs.
5. [ChatSerializer](../backend/assistant/serializers.py) requires a nonblank string and trims outer whitespace. Invalid input returns 400. The endpoint accepts JSON POST only and sets `Cache-Control: no-store`.
6. Django chooses a local response, requests a model classification, or queries sessions as described below. Successful conversational responses retain the contract:

```json
{"message": "How do I book a tutoring session?"}
```

```json
{"reply": "Open Find a Tutor and search by course name, course code, or tutor name. Choose an available session and select Book session. After confirmation, you can find it in My Bookings."}
```

Authentication/validation errors use DRF error responses; search eligibility failures return 403 with a `reply`. The frontend treats non-success HTTP responses as errors and offers retry. Replies are rendered as plain text, never HTML.

## Intent actions and local fallback

Natural-language messages go to [classifier.py](../backend/assistant/classifier.py) with the current search context. Django resolves candidate IDs to current catalog codes/titles before sending context to Groq; it does not send private account details or session meeting links. The last question tells the classifier whether the assistant was asking for a selection or a full course name.

Groq must return exactly these fields: `action`, `course_code`, `candidate_index`, `session_index`, `date`, `time_from`, and `time_until`. The prompt defines actions by meaning, without embedding the held-out regression paraphrases:

- `start_search` starts a named subject search and clears previous choices and time filters. The subject is extracted even when it is not an official course code; Django resolves it against the live catalog.
- `browse_sessions` explicitly requests sessions across subjects. It alone authorizes a new search without a course filter. Missing subject extraction in `start_search` instead asks for the course name/code.
- `refine_search` retains the search while adjusting date/time preferences.
- `provide_course_name` answers a pending full-name question or confirms that the supplied name is complete. Django requires the clarification context and a grounded name.
- `select_course` selects a valid 1-based position in the offered choices.
- `session_time` asks about a displayed result's stored start time. It uses a separate 1-based `session_index`; a missing index with multiple results asks which session. Its optional `date` compares the questioned day with the stored date without changing the search filters.
- `dismiss_search` clears choices, date/time preferences, and clarification state.
- `clarify` produces one Django-authored question.
- `clarify_time` distinguishes an ambiguous time reply from a decision to pause: "Do you mean later today, or would you like to pause the search?" It retains the choices and filters.
- `become_tutor`, `book_session`, and `rank_tutors` preserve application guidance, booking instructions, and recorded-rating lookup. Social and unsupported/off-topic actions have separate approved replies.

A withdrawal of the search differs from a request for sessions at a later time. A time preference can refine the search before a course has been chosen: Django keeps the choices, saves the filter, and asks which course to use. Local dates and inclusive/exclusive start-time bounds use the student's timezone. Day-part conventions are morning 06:00-12:00, afternoon 12:00-18:00, and evening 18:00-23:59. Changing the date clears the old time window unless restated.

An initial request such as "I need a chemistry session for today" carries the student's local date through course selection. Both the options and an empty result show the requested date and timezone; empty results also name the selected course. After options, "later" asks the time clarification above. "Later today" keeps the options and narrows session start times; "I'll look another time" clears the search.

After session results, "Is it today?" and "When does that start?" inspect the displayed session instead of searching again with a different date. With more than one possible result, the assistant asks which session, retains the ordered IDs, and accepts its number. "Is the second one tomorrow?" uses the second session, never the second course choice. A fresh request such as "Any available sessions for today?" starts broad browsing with the user's local date, even after named-course results; a named request remains scoped to that course.

`displayed_session_ids` is replaced by each search's result IDs, including an empty list when nothing matches or course selection is pending. New searches, dismissal, and chat/account reset clear old references. `awaiting_session_reference` distinguishes a requested session number from course selection. Django re-fetches results through the same eligibility, discovery, and open-seat checks before providing public metadata to Groq and again before answering. Changed, cancelled, full, or otherwise inaccessible sessions cannot be read through old IDs; a newly booked result directs the student to My Bookings. Replies use stored start times in the student's timezone, including today/tomorrow and the full date. No meeting URLs, email addresses, or attendee data are included.

Django validates the entire action schema, catalog selections, grounded course terms, dates, and time bounds. Model prose is never displayed or executed. Context is untrusted navigation state, not authorization; every search still checks current database eligibility and availability.

An unresolved subject never falls through to all sessions. A known course with no availability is named in the empty-results reply; an unknown subject asks for the full name. A new named subject replaces previous course choices. The drawer preserves an explicit `broad_search` flag only for cross-subject browsing, so a time refinement cannot accidentally broaden a named or unresolved search.

Canonical FAQs, code-shaped course identifiers, explicit `Find sessions for TEST101` commands, and unambiguous numbered selections retain local shortcuts. Other natural language reaches Groq first. If Groq fails or returns an invalid action, the existing deterministic local commands, broad search, social replies and simple selection/date handlers remain available. Unknown phrasing gets a useful next step instead of an off-topic reply.

An unknown course asks for its full name; the next supplied name is searched as a whole phrase. If "Finance" still has no match, Django replies: "I couldn’t find Finance in the course catalog. You can browse Courses for supported subjects." The pending question and active search are cleared. The last unknown name remains only to understand a follow-up confirming it was already complete; it does not select a course or authorize an unfiltered search. Confirmation that it is already the full name does not trigger the same question again. After dismissal, a number gets: "Which course are you looking for? Enter a course name or code."

## Live search and booking boundary

Both the assistant and [SessionView](../backend/tutoring/session_views.py) call `sessions_for_viewer()` in [sessions.py](../backend/tutoring/sessions.py). Search also uses the same `UniversityEligible` permission as session browsing, backed by [require_university_eligibility](../backend/universities/eligibility.py).

The viewer needs an active account, verified login and university emails, both self-declared current-student and age-18+ confirmations, and an active university and exact approved email domain. Cross-university browsing is allowed.

The shared query checks the tutor's current eligibility, verified membership, active exact domain, university/course match, active course/university, and approved application for that exact course. Sessions must be scheduled and inside the booking window in [scheduling.py](../backend/tutoring/scheduling.py): one-on-one before start, group strictly before start plus ten minutes. It hides sessions for which this viewer already has a confirmed booking.

The assistant filters by exact case-insensitive course code **or** case-insensitive course-title substring, then requires an open seat (fewer than one/four confirmed bookings for one-on-one/group). It returns at most three rows ordered by start time and ID, with course code/title, tutor display name, and start time labeled with the student's timezone (UTC for message-only requests). It exposes no email addresses, attendees, or meeting links. No matches gets an explicit message.

A distinction in the current code: the shared discovery query also allows upcoming full groups to be returned for a disabled Full card in Find a Tutor. The assistant applies an extra open-seat filter so its recommendations are bookable candidates. Both rely on current database counts. Discovery does not reserve a seat or guarantee that booking will succeed; eligibility, capacity, conflicts, and cutoff are rechecked by the existing booking service when the student books through Find a Tutor.

## Environment and local setup

See [settings.py](../backend/config/settings.py) and [backend/.env.example](../backend/.env.example). Set secrets only in the private backend environment; never put provider keys in frontend variables, source, screenshots, or logs.

| Variable | Current behavior |
| --- | --- |
| `GROQ_API_KEY` | Groq credential; default empty. Django reads it from the process environment loaded by Pipenv. |
| `ASSISTANT_PROVIDER` | `groq` or `openai`; trimmed/lowercased. If omitted, selects Groq when a Groq key exists, otherwise OpenAI. |
| `ASSISTANT_MODEL` | Explicit override; otherwise `openai/gpt-oss-20b` for Groq or `gpt-4.1-mini` for OpenAI. Must match the chosen provider and structured-output support. |
| `OPENAI_API_KEY` | Optional credential for the retained OpenAI adapter; not needed for Groq. |
| `DJANGO_API_TARGET` | Frontend development proxy target; defaults to `http://127.0.0.1:8000`. This is not a model provider URL. |

For Groq, set `ASSISTANT_PROVIDER=groq`, `ASSISTANT_MODEL=openai/gpt-oss-20b`, and your private `GROQ_API_KEY`. Restart Django after configuration changes. The Groq endpoint is fixed in code at `https://api.groq.com/openai/v1/chat/completions`; it uses `messages`, strict `response_format`, and `choices[0].message.content`. The optional OpenAI adapter uses `https://api.openai.com/v1/responses` and its separate format/parser. There is no automatic provider failover.

Use the existing PostgreSQL service at `127.0.0.1:5433`, backend Pipenv environment, and installed frontend dependencies. See the [README setup](../README.md#local-postgresql) and [setup history](setup_commands.txt) for initial project setup. The assistant itself adds no migrations or model SDK dependency.

In separate terminals:

```powershell
cd backend
pipenv run python manage.py check
pipenv run python manage.py runserver
```

```powershell
cd frontend
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`, and sign in. [vite.config.js](../frontend/vite.config.js) proxies `/api` to Django with a ten-second proxy timeout. Use an eligible verified test student for search and existing approved courses/tutor sessions; do not reset development data just to test chat.

## Example questions and expected replies

These are expected behaviors, not additional claims of individual manual tests. Model-routed examples depend on a valid provider classification.

| Question | Expected reply/behavior |
| --- | --- |
| `Hi` / `Hello` | `Hi! I can help you find tutoring sessions, learn how to book, or learn how to become a tutor.` |
| `Thanks!` / `Thank you` | `You're welcome! Let me know if you need help finding sessions, booking, or applying to become a tutor.` |
| `How do I become a tutor?` / `How can I sign up to tutor?` | `Open Become a Tutor, select a course, and submit your application. An admin must approve it before you can create sessions for that course.` |
| `Thanks! How do I book a tutoring session?` / `How can I reserve a tutoring spot?` | The approved booking reply shown in the JSON example above. |
| `Find sessions for TEST101` / `Any tutoring available for TEST101?` | Up to three current results, then `Open Find a Tutor to book. Availability may change.` |
| Search with no matching available rows | Names the known course when selected, explains that no sessions match, and suggests another course/date. An unknown course instead asks for its full name. |
| `Any tutoring available?` | Up to three bookable sessions across courses, or the normal no-results reply. |
| `How do I change my StudyCircle password?` | `I don't have the answer to that StudyCircle question yet. I can help you find sessions, book a spot, or apply to become a tutor.` |
| `Write me a recipe for soup` | `I can help with StudyCircle: finding tutoring sessions, booking a spot, or applying to become a tutor.` |
| Provider failure during a paraphrase | Uses the local fallback when it can interpret the request; otherwise points to Find a Tutor or the explicit `Find sessions for` command. |

## Adding an approved FAQ

1. Add the reviewed answer under a new label in `APPROVED_REPLIES` in `assistant/views.py` and map its lowercase canonical question in `EXACT_QUESTIONS`.
2. Add the action to `ACTIONS` in the classifier and its approved Django reply. Update the semantic instructions to distinguish nearby intents. All other action fields must be null for FAQs.
3. Update schema assertions and add exact-match, case/whitespace, paraphrase, nearby-unsupported, mixed-courtesy, and provider-failure regression tests. Exact matches must still bypass the provider.
4. Optionally update starter suggestions in `Assistant.jsx`; adding a FAQ does not require changing the React API contract.
5. Run the checks below, then verify paraphrases against the configured live model. Mocked outputs verify routing and validation, not semantic accuracy of a live model.

## Troubleshooting provider failures

The logger `assistant.classifier` records fixed outcome categories and, for HTTP failures, a numeric status. It does not log keys, raw questions, provider response bodies, or exception text.

| Outcome | What to check |
| --- | --- |
| `missing_configuration` | Selected provider key and model are loaded in Django. Check presence as a boolean, never print the key. Run Pipenv from `backend/` and restart Django. |
| `invalid_provider` | `ASSISTANT_PROVIDER` must be `groq` or `openai`. |
| `provider_http_error` | Inspect the numeric status: credentials/access for 401/403, model/request compatibility for 400, quota/rate limits for 429, provider availability for 5xx. Do not dump raw bodies. |
| `timeout` | Provider socket timeout is eight seconds; check connectivity/provider latency. |
| `connection_error` | Check network, DNS, TLS, and proxy connectivity. Do not disable certificate verification. |
| `invalid_response` | Malformed JSON, wrong/missing fields, invalid choice/code, refusal, incomplete output, or incompatible endpoint/parser. Groq expects exactly one completed choice with `finish_reason=stop`. |

A prior Groq integration issue was that Django still selected OpenAI while only the Groq key was configured. The corrected adapter also sets `User-Agent: StudyCircle-FAQ/1.0`; a live 403 cleared with that application header. Retain the provider-specific request/parser rather than merely replacing the URL.

Classifier failures become `service_unavailable` internally and a controlled 200 `reply`, distinct from a valid `unsupported_app` or `off_topic` classification. The UI displays that reply as a normal assistant bubble; it does not automatically retry it. Send the question again later. Network failures, frontend timeouts, authentication errors, and other non-success API responses instead show the panel error and **Retry reply**. Exact FAQs, course identifiers and explicit search commands bypass the model. Greetings and other natural language normally reach it first, with deterministic fallback during an outage; search still needs the database and eligibility.

## Verification record and repeatable checklist

**User-verified:** the latest live Assistant checks are recorded as passed based on the user's confirmation accompanying this documentation request. This is user-reported live verification, not a new browser run by the coding agent. No per-device/browser matrix or individual live failure-injection results were supplied; the checklist below is for repeatable regression testing, not a claim that every row was separately observed.

**Automated:** the latest reported backend run passed **33 assistant tests** with Django's system check. Coverage includes greetings, thanks, mixed messages, approved FAQs, unsupported app/off-topic routing, provider HTTP errors/timeouts/connection errors, malformed responses, invalid extracted codes, authenticated search, full/no-match results, and eligibility. Provider failure handling is **automated-test coverage**, not user-verified outage testing. Model responses are mocked in these tests.

The latest frontend run reported **261 passing tests**, a passing production build and changed-file lint. Full-project lint retains three pre-existing errors and three warnings outside this assistant change. These are prior results; this documentation-only update runs `git diff --check` rather than rerunning application tests.

Run from the repository root in PowerShell:

```powershell
Push-Location backend
pipenv run python manage.py test assistant --noinput
pipenv run python manage.py check
Pop-Location
Push-Location frontend
npm test
npm run build
npm run lint
Pop-Location
git diff --check
```

Backend tests use the separate test database. Do not apply migrations, reset production/development data, or use real credentials in fixtures to run this checklist.

- [ ] Signed out: launcher absent; direct `/assistant` waits for restoration and returns through sign-in. Unauthenticated API POST gets 401 before Groq/search.
- [ ] Signed in: open over a page, send multiple messages, close/reopen, navigate, and confirm transcript/draft persist. Reload clears in-memory chat.
- [ ] Switch accounts/sign out during a pending request: drawer/transcript disappear and the late reply cannot populate the next account.
- [ ] Desktop/light/dark: drawer, dimmed backdrop, icon header, welcome and suggestions. Suggestions disappear after first message.
- [ ] Mobile/light/dark: full-screen drawer; keyboard leaves composer visible; transcript scrolls independently. Tab/Shift+Tab stay inside; Escape/close returns launcher focus.
- [ ] Enter sends once; Shift+Enter inserts a line; pending input cannot double-submit. Scroll up while a reply arrives; position remains and Jump to latest works.
- [ ] Run the example questions above, including both local exact FAQs and live-model paraphrases. Check follow-ups using the offered choices and time preferences, and confirm dismissal makes a later number unable to select an old course.
- [ ] With controlled test sessions, verify available/full/already-booked/no-match cases and expired booking windows. Compare against Find a Tutor, accounting for its possible disabled full-group cards. Book there, then confirm My Bookings.
- [ ] Revoke test-student university eligibility and verify search is denied while authenticated FAQs remain available.
- [ ] Run mocked provider-failure tests. Separately simulate a frontend network failure in a disposable browser test and confirm retry does not duplicate the student bubble.

Only the bounded search context carries across requests. Booking actions, persistent chat history, and generated free-form answers are not implemented.

## Semantic routing regression checks

Run `pipenv run python manage.py test assistant --noinput` from `backend/`. Tests cover action validation, last-question context, retained timezone/time bounds, changed subjects, full-name replies, and stale selections after dismissal. Provider failures are mocked; these tests establish Django behavior, not model accuracy.

For an opt-in real-provider check in PowerShell, using the existing private Groq settings:

```powershell
$env:STUDYCIRCLE_LIVE_ASSISTANT = "1"
pipenv run python manage.py test assistant.tests_actions.LiveGroqActionsTests --noinput
Remove-Item Env:STUDYCIRCLE_LIVE_ASSISTANT
```

This test sends seven synthetic paraphrases and public sample course names, without accessing account data. The live check passed for withdrawal versus time refinement, candidate selection, tutor application guidance, and subject rating lookup. These are agent-run provider checks, not user-confirmed browser checks; model classifications may vary. Full browser verification of the updated conversation is pending.

The named-subject regression suite is `assistant.tests_subjects`; its opt-in `LiveSubjectReproductionTests` also uses the separate test database. It records only structured actions, synthetic fixture course IDs, applied course filters, and final result course IDs. Before the fix, both reported tutor requests produced `start_search` with a null subject and returned mixed Chemistry/Python rows. After the fix, live Groq extracted Python and Finance, applied only their resolved course IDs, and used `browse_sessions` for the explicit cross-subject request. Both unseen named-subject paraphrases and the two-Python-course choice case passed. An extended live run encountered HTTP 429 rate limiting; a later single-request check passed for missing Finance replacing previous Python choices, returning no sessions. These paths also have deterministic queryset-ID assertions. No development records were populated or changed.

The follow-up conversation regressions are in `assistant.tests_conversations`. `pipenv run python manage.py test assistant --noinput` passed 68 tests with 7 opt-in live tests skipped (75 discovered). They cover the Finance full-name reply without a loop, Chemistry today across the UTC/New York date boundary, course-choice date retention, ambiguous time versus dismissal, actual filtered course IDs, and broad browsing during an outage. The three opt-in `LiveConversationIntentTests` passed separately against configured Groq with five synthetic requests: Finance, Chemistry today, ambiguous time, a same-day preference, and postponing the search. This verifies model actions alongside the deterministic database tests; a fresh browser replay of these conversations remains pending. No migration is needed.

Session-date follow-ups are covered by `assistant.tests_session_dates`. With the clock fixed to December 1, a CS101 result starting December 2 at 3 p.m. Eastern is answered as tomorrow, with its stored time and timezone. Tests cover multiple results and clarification, numeric session selection, reset/dismissal/new-search clearing, replaced result IDs, current access checks, and broad today searches excluding the next local day. The updated assistant suite passed 78 tests with 10 opt-in live tests skipped (88 discovered), using the separate PostgreSQL test database. The 20 frontend assistant tests, changed-file ESLint, production build, Django system check, and `git diff --check` passed.

Live Groq probes classified three date-question paraphrases, two fresh today-search phrasings, an explicit second-result reference, and an ambiguous multiple-result question. Initial probes exposed a quoted `"null"` time bound and encountered rate limiting; the affected cases were retried after the fix. The provider adapter now normalizes only that exact empty-time sentinel before validation; malformed times, dates, and references remain rejected. A queried date is optional for `session_time`: even without it, Django states the stored relative day and full start time. These are tool-driven checks; the new drawer follow-ups still need a browser replay. No migration or development data changes were needed.

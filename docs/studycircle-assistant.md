# StudyCircle Assistant

This guide describes the current implementation. The assistant provides two approved FAQs and read-only session discovery. **Students book through Find a Tutor**, not through chat. It cannot create bookings, approve tutors, cancel sessions, or change accounts.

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

1. [assistantPanel.js](../frontend/src/services/assistantPanel.js) appends the student's message and calls [assistantApi.js](../frontend/src/services/assistantApi.js). Only the current message is sent; previous bubbles are display history, not model context. A failed network/API request can be retried without duplicating the student bubble.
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

## Local answers and model classification

`ChatView` handles these locally, without Groq:

- Standalone `Hi`, `Hello`, `Hey`, `Thanks`, and `Thank you`, case-insensitively, with supported trailing punctuation.
- Canonical `How do I become a tutor?` and `How do I book a tutoring session?`, ignoring capitalization and outer whitespace.
- Explicit `Find sessions for TEST101` commands, which go directly to authenticated live search.

Punctuated courtesy prefixes are removed first: `Thanks! How do I book a tutoring session?` still matches the canonical FAQ. Other mixed messages reach the classifier with instructions to answer the actual question rather than the greeting.

[classifier.py](../backend/assistant/classifier.py) asks Groq for structured JSON containing exactly `choice` and `course_code`. Allowed choices are `become_tutor`, `book_session`, `search_sessions`, `unsupported_app`, and `off_topic`. All non-search choices require a null course code. Django validates the fields and label; model-written prose is never presented as the answer.

For search, an extracted code is trimmed, uppercased, and checked against `[A-Z]{1,12}[ -]?[0-9]{1,6}[A-Z]?`. It must also appear explicitly in the submitted question with identifier boundaries. Invalid or invented codes produce the service-failure reply rather than a query. A null search code asks which course the student wants. Since each request is independent, answer with a complete request such as `Find sessions for TEST101`, not just `TEST101`.

## Live search and booking boundary

Both the assistant and [SessionView](../backend/tutoring/session_views.py) call `sessions_for_viewer()` in [sessions.py](../backend/tutoring/sessions.py). Search also uses the same `UniversityEligible` permission as session browsing, backed by [require_university_eligibility](../backend/universities/eligibility.py).

The viewer needs an active account, verified login and university emails, both self-declared current-student and age-18+ confirmations, and an active university and exact approved email domain. Cross-university browsing is allowed.

The shared query checks the tutor's current eligibility, verified membership, active exact domain, university/course match, active course/university, and approved application for that exact course. Sessions must be scheduled and inside the booking window in [scheduling.py](../backend/tutoring/scheduling.py): one-on-one before start, group strictly before start plus ten minutes. It hides sessions for which this viewer already has a confirmed booking.

The assistant filters by exact case-insensitive course code **or** case-insensitive course-title substring, then requires an open seat (fewer than one/four confirmed bookings for one-on-one/group). It returns at most three rows ordered by start time and ID, with course code/title, tutor display name, and start time labeled **UTC**. It exposes no email addresses, attendees, or meeting links. No matches gets an explicit message.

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
| `Hi` / `Hello` | `Hi! I can help you find tutoring sessions, book a spot, or learn how to become a tutor.` |
| `Thanks!` / `Thank you` | `You're welcome! Let me know if you need help finding sessions, booking, or applying to become a tutor.` |
| `How do I become a tutor?` / `How can I sign up to tutor?` | `Open Become a Tutor, select a course, and submit your application. An admin must approve it before you can create sessions for that course.` |
| `Thanks! How do I book a tutoring session?` / `How can I reserve a tutoring spot?` | The approved booking reply shown in the JSON example above. |
| `Find sessions for TEST101` / `Any tutoring available for TEST101?` | Up to three current results, then `Open Find a Tutor to book. Availability may change.` |
| Search with no matching available rows | `No available sessions match that course.` followed by the Find a Tutor direction. |
| `Any tutoring available?` | `Which course would you like tutoring for? Please provide its course code.` |
| `How do I change my StudyCircle password?` | `I don't have the answer to that StudyCircle question yet. I can help you find sessions, book a spot, or apply to become a tutor.` |
| `Write me a recipe for soup` | `I can help with StudyCircle: finding tutoring sessions, booking a spot, or applying to become a tutor.` |
| Provider failure during a paraphrase | `The assistant service is temporarily unavailable. Please try again shortly. You can also open Find a Tutor to browse sessions.` |

## Adding an approved FAQ

1. Add the reviewed answer under a new label in `APPROVED_REPLIES` in `assistant/views.py` and map its lowercase canonical question in `EXACT_QUESTIONS`.
2. Add that label to both the classifier JSON-schema enum and Django's validated non-search choice list. Update the classifier instructions to define its scope and distinguish nearby intents. Keep `course_code` null for FAQs.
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

Classifier failures become `service_unavailable` internally and a controlled 200 `reply`, distinct from a valid `unsupported_app` or `off_topic` classification. The UI displays that reply as a normal assistant bubble; it does not automatically retry it. Send the question again later. Network failures, frontend timeouts, authentication errors, and other non-success API responses instead show the panel error and **Retry reply**. Local greetings, exact FAQs, and explicit search commands do not need the model; search still needs the database and eligibility.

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
- [ ] Run the example questions above, including both local exact FAQs and live-model paraphrases. An availability follow-up includes the course code in a complete request.
- [ ] With controlled test sessions, verify available/full/already-booked/no-match cases and expired booking windows. Compare against Find a Tutor, accounting for its possible disabled full-group cards. Book there, then confirm My Bookings.
- [ ] Revoke test-student university eligibility and verify search is denied while authenticated FAQs remain available.
- [ ] Run mocked provider-failure tests. Separately simulate a frontend network failure in a disposable browser test and confirm retry does not duplicate the student bubble.

No conversation memory across requests, booking actions, persistent chat history, or generated free-form answers are implemented in this version.

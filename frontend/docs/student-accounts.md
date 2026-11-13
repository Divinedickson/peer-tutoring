# Student accounts frontend

Start the existing frontend with `npm.cmd run dev` from `frontend/`. Open **Create account** in the desktop header, the Site menu on phones, or the sign-in page. The direct route is `/create-account`.

The form collects first name, last name, current school, school email (also the login address), password and confirmation, optional year of study, and required current-student / 18+ confirmations. It has details, review and check-email stages. Passwords are not serialized into URLs, navigation history or browser storage.

The approved school directory must come from the backend. If that endpoint is unavailable, **development mode only** loads a 10,254-entry [university preview snapshot](../src/data/school-preview-source.md). Typing two letters searches names, generated abbreviations and backend-supplied aliases; suggestions show up to eight results with country/state where present. The final account-creation button stays disabled for preview schools. Production shows an unavailable-directory message and retry control. A listed preview school never grants school verification.

“My school isn’t listed” opens a separate request path with school name, country and contact email. Password and enrollment fields are hidden there. The frontend only shows “request received” if the new backend request endpoint confirms it; this never creates an account or approves a school. If the endpoint is unavailable, it shows that the request was not sent.

`/verify-student-email?token=...` removes the token from the visible URL before navigation initializes. The token stays in memory; the student explicitly confirms to send it to the verification API. Reloading requires reopening the original email link. Invalid/expired/already-used links offer a resend form. No frontend code grants verification or creates a simulated account.

`/student-status` reads the signed-in account's membership and directory. Only server-confirmed school email and eligibility flags enable **My school**. Any school remains selectable; the affiliation itself cannot be edited in filters or tutor applications. Legacy `schoolId` / `schoolName` search parameters cannot replace the signed-in account's school. Unknown verified schools may have no tutors in the sample catalog.

Signed-in tutor previews reuse account name, school and saved year. If year was omitted at signup, it may be entered in the tutor form. Teaching details are still collected. Signed-in application drafts use separate per-account tab-storage keys; guest previews are separate. No tutor application is sent or approved by this frontend.

## Backend dependency

**Real signup and combined email verification are not live yet.** New API paths are deliberate contracts, not claims about existing Django capabilities. The frontend does not send extra school fields to legacy generic registration, where they could be ignored. Backend files remain untouched.

See the ongoing [frontend → backend handoff](backend-handoff.md) for routes, payloads, responses, verification rules, existing-account migration and the other preview features awaiting backend integration. Update that list as frontend work continues.

## Verification performed

Run `npm.cmd test` and `npm.cmd run build`. Account tests cover approved domains, required eligibility, whitelisted payloads, both verification flags, contract failures, token stripping and safe return links.

Chrome checks used a separate local HTTP contract fixture through the actual Vite proxy; they did not use real Django users or send email. Checked details/review/error layouts at 1440, 768, 390 and 320 pixels in both themes, plus 32px root text on phones. Checked duplicate submit prevention, registration outage/retry, email-dispatch failure/resend, expired and valid tokens, blocked unverified login, booking draft return after account-screen switching, tampered school URL, reused tutor identity/year, reload and read-only mobile filters. Real Django/database/mail-provider integration remains outstanding.

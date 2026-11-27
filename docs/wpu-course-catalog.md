# Shared starter course catalog

## Scope

At the user's direction, this is a curated list of popular tutoring subjects,
not WPU's official catalog. The codes are editable StudyCircle starter codes,
not verified university course numbers. These courses are now shared across supported universities (`university=null`).
Their existing IDs are preserved. University-specific courses such as TEST101
remain separate records.

The earlier official-catalog research was superseded by this decision. No claim
is made about WPU's official titles, Python teaching language, or curriculum
alignment. Official course mapping can be revisited later.

| Starter code | Title |
| --- | --- |
| CS101 | Introduction to Programming with Python |
| CS201 | Data Structures and Algorithms with Python |
| CS210 | Database Fundamentals |
| CS220 | Web Development |
| MATH101 | College Algebra |
| MATH151 | Calculus I |
| MATH152 | Calculus II |
| MATH201 | Linear Algebra |
| MATH210 | Introduction to Statistics |
| BIO101 | General Biology I |
| BIO102 | General Biology II |
| BIO201 | Cell Biology |
| BIO210 | Genetics |
| CHEM101 | General Chemistry I |
| CHEM102 | General Chemistry II |
| PHYS101 | Physics I |
| PHYS102 | Physics II |
| ACCT101 | Financial Accounting |
| ECON101 | Microeconomics |
| ECON102 | Macroeconomics |

The two Python offerings are CS101 and CS201. They are standalone curated course
titles, not mappings to official WPU courses. Each still requires its own tutor
approval through the existing application flow.

## Seeding and later edits

From `backend/`:

```powershell
pipenv run python manage.py seed_courses
```

Source data: `backend/tutoring/data/wpu_courses.json` (retained filename).
`seed_courses` is the preferred command; `seed_wpu_courses` remains an alias.
It creates shared courses without requiring a university record, skips existing
shared codes including spaced variants, and preserves existing data. It does not
turn unrelated university-specific records into shared courses.

Migrations:

- `0008_alter_course_university_and_more`: nullable course university, retaining
  PROTECT for university-specific records; case-insensitive trimmed-code unique
  constraint for shared courses.
- `0009_share_starter_courses`: frozen exact starter code/title matches under WPU
  become shared in place. Edited/nonmatching records and TEST101 are untouched.
  A collision with an existing shared code aborts the migration for review.
  The reverse data operation is intentionally a no-op; do not reverse the schema
  while shared courses exist without first choosing their university ownership.

The original seed created 20 records and skipped all 20 on its second run.
Both migrations were applied locally. The before/after check confirmed all 20
starter IDs and every application/session/booking link were preserved; unrelated
courses were unchanged. Two shared-seed reruns each created 0 and skipped 20. No sessions,
applications, or bookings are created by seeding.

Edit existing courses through Django Admin. Changing JSON titles will not update
existing records because preserving existing data is intentional. If renaming a
code in Admin, also update the seed JSON before rerunning so the old code is not
recreated. Artwork overrides can be adjusted independently.

## Image cards

Reused `frontend/src/assets/subjects.webp` and the original Courses design from
commit `84b38fe`: 120px image strips, rounded cards, padded text, and the existing
responsive 4/3/2/1-column grid. No remote artwork or sample course data is used.

`frontend/src/utils/courseArtwork.js` maps shared course codes (and legacy university-specific overrides) to decorative artwork, independently of Django metadata. Shared CS101 uses the
coding laptop; CS201 uses the distinct server image; CS210 uses networking.
Other CS courses use the laptop, math/accounting/economics use the notebook,
biology/chemistry use laboratory glassware, and physics uses the prism. Unknown
subjects fall back to the academic notebook. These are illustrative images, not
photos of WPU or evidence of course content. Images are hidden from assistive
technology; course titles and university names remain visible text below them.

## University rules and verification

Verified login email, verified school membership, both eligibility confirmations,
and an active university/exact approved email domain remain required. Shared
courses impose no course-university match when applying, approving, creating,
browsing, or booking. Local courses retain their existing tutor-university match.
Approvals remain tied to a numeric course ID. Online students can book across
universities; the current backend has no in-person session model or policy.

Discovery validates the tutor's own school/domain for shared courses and is reused
by assistant search. Capacity, cutoffs, conflicts, locking, private meeting-link
access, attendance, and ratings retain their existing rules. Courses remain
visible without sessions. The Courses screen no longer shows school labels or a
university filter. Applications ask students to identify the class they took and
explain how its content matches the shared course.

Automated checks: 397 backend tests and 278 frontend tests passed. Coverage includes
two verified accounts at different universities applying/approving Physics I,
pending rejection, online session creation, discovery, assistant search, booking,
revoked school eligibility, shared-code uniqueness, and preservation of IDs and
links through migration. System and migration-drift checks passed. Production
build and changed-file lint passed.

Live browser checks remain pending. Sign in at either supported school, open
Courses, search `PHYS101`, `Physics I`, or `Python`, and confirm no school filter or
labels. Apply for Physics I with the class taken and matching-content explanation;
approve in Admin; create an online session. Sign in at the other school and find
and book it. Check desktop/mobile light/dark cards retain their images, title
wrapping, and keyboard focus. No disposable accounts were added to development;
the two-account flow ran in the separate PostgreSQL test database.

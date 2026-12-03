# Engineering walkthrough

This guide explains the code in this repository as inspected on November 10, 2026. Read it alongside [setup_commands.txt](setup_commands.txt), which records commands, historical checkpoints, test outcomes, and user-confirmed manual checks. Earlier checkpoints describe earlier behavior; later entries may supersede them. This guide describes the current implementation, without changing that history.

The project aims to provide free peer tutoring. The current eligibility policy is **self-declared student, age 18 or older**. The university models store those two declarations separately; there is no birth-date collection or independent enrollment check. There is also no university-membership eligibility gate in registration or JWT login yet. Today's JWT login rule is an active account with a verified **login email**.

The backend implements registration, login-email verification, JWT authentication, university membership and email verification, courses, tutor applications with admin review, online one-on-one and four-seat group sessions, and bookings with student booking cancellation and tutor session cancellation. The React frontend remains a local-data demonstration, unconnected to these backend flows. Membership editing/deletion, frontend verification links, and production email delivery remain future work.

## 1. Project structure, dependencies, and environment variables

Start with [README.md](../README.md), [backend/Pipfile](../backend/Pipfile), [backend/Pipfile.lock](../backend/Pipfile.lock), and [backend/config/settings.py](../backend/config/settings.py).

| Location | What it does |
| --- | --- |
| `backend/manage.py` | Runs Django commands such as checks, tests, and migration inspection. |
| `backend/config/` | Project settings, root URL routing, and server entry points. |
| `backend/accounts/` | Users, registration, verification emails, JWT endpoints, and tests. |
| `backend/universities/` | Universities, approved domains, membership API, admin, and tests. |
| `backend/tutoring/` | Courses, tutor applications, session/booking scheduling, history/privacy, database constraints, API, admin, and tests. |
| `frontend/` | React/Vite interface and its separate JavaScript dependency files. |
| `compose.yaml` | Runs the local PostgreSQL service. Django itself runs on the host. |
| `docs/` | This explanation and the command/result history. |

Pipenv keeps backend Python packages in a project environment instead of installing them globally. `Pipfile` expresses requested dependencies; `Pipfile.lock` records exact resolved versions and package hashes. `pipenv run` runs a command inside that environment. The local `.venv/` directory is ignored by Git.

An excerpt from `backend/Pipfile`:

```toml
django = "<5.3,>=5.2"
djangorestframework = "*"
psycopg = {extras = ["binary"], version = "*"}
djangorestframework-simplejwt = "==5.5.1"
```

The Python requirement is 3.13.5. The inspected lockfile pins Django 5.2.19, Django REST Framework (DRF) 3.18.3, Psycopg 3.3.6, and Simple JWT 5.5.1. Django supplies the web framework and database layer; DRF supplies API request/response handling and serializers; Psycopg connects Python to PostgreSQL; Simple JWT supplies token primitives and blacklist models. PyJWT 2.15.1 is a transitive dependency used by Simple JWT. A transitive dependency is a package required by another package.

For example, run this from `backend/` to ask Django to inspect its configuration:

```powershell
pipenv run python manage.py check
```

Pipenv normally loads the private local `.env` into the process environment. Django reads variable names from `os.environ`; it does not embed their secret values in source code:

```python
SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
```

| Variable | Purpose |
| --- | --- |
| `DJANGO_SECRET_KEY` | Django signing secret; Simple JWT's current default signing key uses that same Django secret. |
| `POSTGRES_DB` | Database name. |
| `POSTGRES_USER` | Database account name. |
| `POSTGRES_PASSWORD` | Database authentication secret. |
| `POSTGRES_HOST` | Address Django connects to. Local host access uses `127.0.0.1`. |
| `POSTGRES_PORT` | Port Django connects to. Local host access uses `5433`. |

Use the repository's `.env.example` as a setup template and enter private values locally. [.gitignore](../.gitignore) excludes real environment files. Do not print them, copy them into documentation, or commit them. `DEBUG=True` and the existing `ALLOWED_HOSTS` configuration are development settings; production configuration is unfinished.

The frontend has a separate dependency system: [frontend/package.json](../frontend/package.json) declares React/Vite and scripts, while `package-lock.json` locks JavaScript dependencies. In [App.jsx](../frontend/src/App.jsx), data comes from repository files:

```javascript
import { courses, popularCourses } from './data/courses.js'
import { tutors } from './data/tutors.js'
```

React's `useState()` stores filter/navigation state and triggers rendering when that state changes. [tutorSearch.js](../frontend/src/utils/tutorSearch.js) matches courses, tutors, and topics locally. [TutorCard.jsx](../frontend/src/components/TutorCard.jsx) expands sample session availability. This is implemented interface behavior, but it does not fetch real tutors, authenticate against Django, or book database-backed sessions. Other navigation panels are introductory placeholders.

## 2. PostgreSQL, Docker, volumes, and migrations

[compose.yaml](../compose.yaml) defines a `db` service using PostgreSQL 17:

```yaml
ports:
  - "127.0.0.1:5433:5432"
volumes:
  - postgres_data:/var/lib/postgresql/data
```

Read the port mapping from left to right: bind to the host's loopback address on port **5433**, then forward to PostgreSQL's port **5432** inside the container. That is why Django, running on the host, connects to `127.0.0.1:5433`. The loopback bind keeps this published database port local to the machine. The health check uses PostgreSQL's `pg_isready` command to test whether the service is accepting connections.

A container is a running service; a volume holds persistent data separately from that service. The named `postgres_data` volume survives normal container stops. Compose may prefix its actual Docker name with the project name. Deleting the volume, including through `docker compose down -v`, destroys the database data. PostgreSQL's initialization variables create the database/account when a fresh volume is initialized; editing those values later does not change existing database credentials.

The following are reference commands from the project root, not actions performed while writing this guide:

```powershell
docker compose --env-file backend/.env config --quiet
docker compose --env-file backend/.env up -d db
docker compose --env-file backend/.env ps db
docker compose --env-file backend/.env stop db
```

`config --quiet` checks Compose configuration without displaying expanded values. Start the service before database-backed Django operations; stopping it preserves the volume.

Django's object-relational mapper (ORM) lets Python models represent database rows. A migration records how to create or change the schema—the tables, columns, relationships, and constraints. These are different operations:

| Command, from `backend/` | Effect |
| --- | --- |
| `pipenv run python manage.py makemigrations universities` | Generates migration files from model changes. Does not apply schema changes. |
| `pipenv run python manage.py migrate --plan` | Reads migration history and shows pending operations. Does not apply them. |
| `pipenv run python manage.py migrate` | Applies pending migrations to the selected database. This is a separate deliberate action. |

[accounts/migrations/0001_initial.py](../backend/accounts/migrations/0001_initial.py) creates the custom user. [universities/migrations/0001_initial.py](../backend/universities/migrations/0001_initial.py) creates three university-related models. Its `migrations.swappable_dependency(settings.AUTH_USER_MODEL)` ensures the configured user model exists before the membership relationship is created. Simple JWT ships its blacklist migrations inside the installed package.

The history in `setup_commands.txt` says the user applied all 12 blacklist migrations on November 4; university migration `0001_initial` was generated/reviewed and remained pending at the next checkpoint. The user has since confirmed that William Paterson University and `student.wpunj.edu` were added through admin. No seed migration exists. These are recorded user confirmations, not a live inspection of today's migration history. No model changes, new migrations, or development migration applications were needed for the membership endpoint.

## 3. The custom User, manager, password hashing, forms, and admin

[accounts/models.py](../backend/accounts/models.py) defines the project's account identity:

```python
class User(AbstractUser):
    username = None
    email = models.EmailField(unique=True)
    email_verified = models.BooleanField(default=False)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []
```

`AbstractUser` supplies Django's existing password, permissions, active/staff flags, names, and authentication helpers. Setting `username=None` removes the inherited username field. `USERNAME_FIELD` tells Django that email is the login identifier; `AUTH_USER_MODEL = "accounts.User"` connects the framework to this model. `get_user_model()` retrieves that configured class without hardcoding it everywhere.

The manager, `UserManager`, is the object behind `User.objects`. It centralizes account creation and email lookup. Our override normalizes the **whole email** to lowercase and strips outer whitespace:

```python
return super().normalize_email(email.strip()).lower() if email else ""
```

`super()` delegates to the parent class. Django's base manager normalizes the domain portion; our final `.lower()` deliberately extends that policy to the complete address. `get_by_natural_key()` normalizes before delegating to the inherited lookup. Django's default authentication backend calls that lookup, so login accepts casing differences and outer whitespace.

Inside `create_user()`, the important sequence is:

```python
user = self.model(email=email, **extra_fields)
user.set_password(password)
user.save(using=self._db)
```

`self.model` is the user class attached to this manager. `set_password()` is inherited from Django: it creates a salted, one-way password hash in memory; it does not save the row itself. `save()` persists the row, and `using=self._db` respects the manager's database selection. Login uses inherited `check_password()` through `authenticate()` to compare an incoming value with the stored hash. Password checking is different from password-strength validation, which registration performs separately. No password values or hashes belong in API responses or this guide.

`create_user()` defaults ordinary users to non-staff/non-superuser. `create_superuser()` requires both admin flags to be true. The user model's `save()` also normalizes email, while the database unique field prevents duplicate stored email values. Direct bulk updates bypass that Python save hook; this login-email field does not have the separate `LOWER()` database constraint used for university emails.

[accounts/forms.py](../backend/accounts/forms.py) adapts Django's admin forms:

```python
class UserCreationForm(BaseUserCreationForm):
    class Meta:
        model = User
        fields = ("email", "first_name", "last_name")
```

The inherited creation form supplies password-entry/confirmation fields, validation, and password hashing during save; those are not ordinary model fields listed in `Meta.fields`. The inherited change form handles existing user editing without treating the stored hash as a new plain password. These forms are for Django admin, while DRF serializers handle API input.

[accounts/admin.py](../backend/accounts/admin.py) subclasses Django's `UserAdmin`, preserving its permission-management tools while changing fieldsets, searches, and creation fields for email-based users. `@admin.register(User)` makes the model available at `/admin/`. Login-email `email_verified` is currently editable there. University membership verification fields have a different, read-only admin policy explained below. The admin still uses Django's normal staff/session authentication; the API's verified-email JWT rule does not replace admin login.

## 4. Models, serializers, views, and URL routing

These layers have different jobs:

| Layer | Project example | Responsibility |
| --- | --- | --- |
| Model | `accounts/models.py` | Persistent fields, relationships, database operations, and model rules. |
| Serializer | `accounts/serializers.py` | Validate API input and choose public output fields. |
| View | `accounts/views.py`, `accounts/jwt_views.py` | Handle an HTTP request and coordinate validation, authentication, database work, and response status. |
| URL configuration | `config/urls.py`, `accounts/urls.py` | Map a path to its view. |

For example, the root configuration includes the accounts routes under one prefix:

```python
path('api/accounts/', include('accounts.urls')),
```

Inside [accounts/urls.py](../backend/accounts/urls.py):

```python
path("student-register/", StudentRegisterView.as_view(), name="student-register"),
```

The two pieces produce `/api/accounts/student-register/`. Inherited `as_view()` turns a view class into the callable Django's router expects. DRF dispatches the request to a method such as `get()` or `post()`, and its `Response` is rendered as JSON under the normal API configuration. The `name` and `app_name="accounts"` let code and tests use `reverse("accounts:student-register")` instead of repeating path strings. `/admin/` remains a separate root route.

| Method and path | Implemented result |
| --- | --- |
| `POST /api/accounts/student-register/` | Create an unverified account and pending university membership atomically; 201. Requires a UUID `Idempotency-Key`. |
| `POST /api/accounts/verify-student-email/` | Verify both signup email flags using the combined token; 200. |
| `POST /api/accounts/student-resend-verification/` | Request another combined verification email, subject to throttling/cooldown. |
| `POST /api/accounts/verify-email/` | Validate the login-email token and mark that email verified; 200. |
| `GET /api/accounts/csrf/` | Supply CSRF JSON token and cookie. |
| `POST /api/accounts/login/` | Check credentials and issue access JSON plus refresh cookie. |
| `POST /api/accounts/refresh/` | Rotate refresh cookie and return new access JSON. |
| `POST /api/accounts/logout/` | Revoke refresh and clear its cookie; 204 with valid CSRF. |
| `GET /api/accounts/me/` | Return the authenticated user's public fields. |
| `GET /api/universities/membership/` | Return only the current user's membership, or 404. |
| `POST /api/universities/membership/` | Create the current user's membership after validation; 201. |
| `POST /api/universities/membership/send-verification/` | Send university-email verification instructions to the owner's saved university email; 200. |
| `POST /api/universities/membership/verify-email/` | Verify the owner's university email using the signed value; 200. |
| `GET /api/tutoring/courses/` | List active courses at active universities; optional `university` ID filter. |
| `GET /api/tutoring/applications/` | List only the eligible authenticated user's tutor applications. |
| `POST /api/tutoring/applications/` | Create a pending application for an eligible user at the course's university; 201. |
| `POST /api/tutoring/sessions/` | Create an approved eligible tutor's future online session, one-on-one or group; 201 with owner fields. |
| `GET /api/tutoring/sessions/` | Browse scheduled sessions within their booking window with space and valid tutor/course eligibility; no meeting URL or email fields. |
| `GET /api/tutoring/sessions/mine/` | Read only the current tutor's sessions, including private URLs and historical/cancelled records. |
| `POST /api/tutoring/bookings/` | Confirm one available session for the eligible authenticated student; 201. |
| `GET /api/tutoring/bookings/mine/` | Read only the current student's booking history, with meeting links conditionally included. |
| `POST /api/tutoring/bookings/<booking_id>/cancel/` | Cancel only the authenticated student's booking; 200, including repeats. |

The output serializer is intentionally smaller than the user model:

```python
fields = ("id", "email", "first_name", "last_name", "email_verified")
read_only_fields = fields
```

`RegisterResponseSerializer` inherits `ModelSerializer`, which derives field handling from a model but exposes only this explicit list. `StudentRegistrationSerializer` instead inherits plain `Serializer` and declares signup inputs directly. The response serializer above is still used by login and `/me/`. A model field is not automatically an accepted registration input. University routes are included under `api/universities/`; tutoring course/application/session/booking routes, including student booking cancellation and tutor session cancellation, are included under `api/tutoring/`.

## 5. Registration: request to database to response

Follow [StudentRegisterView](../backend/accounts/student_views.py), [StudentRegistrationSerializer](../backend/accounts/student_serializers.py), [register_student()](../backend/accounts/student_signup.py), and [UserManager](../backend/accounts/models.py).

1. React sends names, school email, matching passwords, the real university ID, both explicit true eligibility confirmations (current student and age 18+), optional student year, and a UUID `Idempotency-Key`. This is the only public signup route. The retired `/api/accounts/register/` returns 404; existing accounts are unchanged.
2. The public view calls `register_student()`. Inside `transaction.atomic()`, a locked `StudentSignup` receipt reserves the key. An identical retry returns the saved response without creating another account or dispatching another email; a changed payload with the same key is rejected.
3. Inherited `serializer.is_valid(raise_exception=True)` runs field and cross-field validation. We normalize email, validate matching passwords using Django's configured validators, and require both declarations. Unknown fields are rejected. Password whitespace is preserved.
4. The service checks the active university and exact active approved email domain, then creates the user through `User.objects.create_user()` (which hashes the password). It explicitly calls membership `full_clean()` before saving. User, membership, and receipt share one transaction; database uniqueness constraints protect competing requests.
5. Both email flags start false. The service registers the verification callback after saving the receipt:

   ```python
   transaction.on_commit(lambda: finish_registration_delivery(receipt))
   ```

6. After commit, one verification message is sent to the saved school email. HTTP 201 contains `id`, `email`, `student_membership: {university}`, and `verification_email_sent`. Signup does not sign in or return JWTs.

The combined link opens React's `/verify-student-email` page. Its explicit confirmation posts to `/api/accounts/verify-student-email/`. The signed, expiring token binds the receipt, user, membership, university, normalized email, and nonce. Locked revalidation rejects changed details, invalid/expired/reused tokens, and inactive eligibility. Success sets **both** `User.email_verified` and membership `email_verified`, with server `verified_at`, in one transaction. The older account-only and authenticated university-only verification routes remain available for existing accounts; their separate token salts are not interchangeable.

## 6. Login-email verification: signing, expiration, and updates

[accounts/tokens.py](../backend/accounts/tokens.py) creates timestamped signed data containing only the saved user's ID and normalized login email. The dedicated salt separates this use of Django signing from other purposes. A salt is a context label, not another secret key.

Signing detects modification; it does **not** encrypt the payload or prove student status. Someone holding the value may read its payload, so it contains no password or other secret. The signing key comes from Django configuration. The current expiration setting is 86,400 seconds (24 hours).

The validation helper uses the matching salt and maximum age:

```python
payload = signing.loads(
    token,
    salt=REGISTRATION_EMAIL_VERIFICATION_SALT,
    max_age=settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS,
)
```

Django's `signing.loads()` checks integrity and age before returning decoded data. The helper then checks the exact payload structure, ID type/range, current database user, matching normalized email, active status, and unverified state. Tampered, expired, malformed, missing-user, changed-email, inactive, or already-verified cases produce the same controlled verification error. Calling this helper alone does not modify the account.

`VerifyEmailSerializer` accepts a required token string without silently stripping whitespace. Its `validate()` calls the helper and passes the resulting user to `VerifyEmailView`. The view performs a conditional database update:

```python
updated = type(user).objects.filter(
    pk=user.pk, email=user.email, is_active=True, email_verified=False
).update(email_verified=True)
```

`filter()` builds a database query; `update()` executes an SQL update and returns the number of matching rows. It bypasses model `save()`. Rechecking the conditions in that update prevents concurrent token reuse from succeeding twice. Zero updated rows produces a controlled 400 error; success produces 200. A later reuse fails because the user is already verified. This verifies the login email only; it does not change university membership or log the user in.

## 7. Console email, on_commit(), and delivery failures

[accounts/student_signup.py](../backend/accounts/student_signup.py) builds the combined signup/resend message and frontend link using `FRONTEND_ORIGIN`. [config/verification_email.py](../backend/config/verification_email.py) shares delivery handling with existing account and university verification helpers. [settings.py](../backend/config/settings.py) defaults to console delivery; environment settings can enable SMTP. The optional terminal copy is development-only and off by default. Credentials belong only in local environment configuration.

`transaction.on_commit()` runs the callback only after the surrounding database transaction commits; rollback discards it. The lambda above delays delivery until the saved account and membership exist. Delivery remains synchronous, without a worker queue. A failed initial delivery preserves the account and records `verification_email_sent=False`; an idempotent retry does not dispatch again. Explicit resend is the recovery path, subject to cooldown and throttling, and rotates the verification nonce. A process crash after commit can leave a pending receipt; resend is also the documented recovery path. A successful send reports backend acceptance, not guaranteed inbox delivery.

The earlier account-only helper in [accounts/emails.py](../backend/accounts/emails.py) is retained, but there is no longer a public account-only registration view. Previously issued account-only tokens still use `/api/accounts/verify-email/`.

## 8. JWT login, cookies, refresh rotation, logout, /me/, and CSRF

Read [accounts/jwt_views.py](../backend/accounts/jwt_views.py), [accounts/authentication.py](../backend/accounts/authentication.py), and [settings.py](../backend/config/settings.py) together. A JSON Web Token (JWT) is signed data with claims such as identity, token type, and expiration. Like the email-verification payload, it should not be treated as encrypted storage.

### Login and access authentication

Login validates its input, normalizes email with the manager, and calls Django's `authenticate()`. The default Django backend finds the user through `get_by_natural_key()` and calls inherited `check_password()`. Our additional API rule is:

```python
def eligible_user(user):
    return user is not None and user.is_active and user.email_verified
```

Despite the helper's name, this is currently **account-authentication eligibility**, not the university/student/age policy. It does not inspect `UniversityMembership`. Django's general backend and admin do not acquire this additional verified-email rule.

Successful login calls Simple JWT's `RefreshToken.for_user(user)`, which builds a refresh token and records it as outstanding because the blacklist app is enabled. Its `access_token` property creates the shorter-lived access token. Login returns 200 JSON with `access` and `user`, plus a refresh cookie. The public user object has the same five fields used at registration. Invalid credentials or inactive/unverified users receive a generic 401 response; malformed input receives 400.

Access JWTs last **5 minutes** and are presented in the `Authorization` header using the Bearer scheme. `VerifiedJWTAuthentication` inherits Simple JWT's signature/type/expiration validation and database user lookup. Its overridden `get_user()` rechecks active and login-email-verified status after lookup. This is database-backed authentication, not Simple JWT's stateless `TokenUser` mode. Revoking a user's active/verified status therefore blocks later access even before token expiry.

`MeView` uses `IsAuthenticated` and returns only the public user fields. `IsAuthenticated` is a DRF permission check after authentication resolves the user. Missing or invalid bearer authentication yields 401; a refresh cookie by itself cannot authenticate `/me/`. The global API setting selects the JWT authenticator, while public registration, verification, and cookie-action views explicitly opt out of bearer authentication.

### Refresh cookie and rotation

The cookie helper uses these actual settings:

```python
path=COOKIE_PATH, domain=None, httponly=True,
secure=not settings.DEBUG, samesite="Lax",
```

`COOKIE_PATH` is `/api/accounts/`; the cookie name is `refresh_token`. No `Domain` attribute means host-only. `HttpOnly` prevents normal browser JavaScript from reading it, though the browser still sends it on matching requests. `SameSite=Lax` restricts some cross-site sending but does not replace CSRF validation. `Secure` requires HTTPS when `DEBUG=False`, while development permits HTTP. Its lifetime is **7 days**.

Refresh credentials are accepted **only from the cookie**. A refresh value in JSON or an Authorization header does not substitute for it. The refresh endpoint validates the token, locks its outstanding-token row inside `transaction.atomic()`, rechecks the blacklist after obtaining the lock, and reloads the user to check active/verified status. `atomic()` commits the enclosed database work together or rolls it back on failure. `select_for_update()` locks the selected row until that transaction finishes, serializing reuse of the same refresh credential.

It then uses the installed Simple JWT `TokenRefreshSerializer`. Calling its inherited `is_valid()` invokes package validation and the configured rotation behavior:

```python
"ROTATE_REFRESH_TOKENS": True,
"BLACKLIST_AFTER_ROTATION": True,
```

The package blacklists the old refresh, assigns a new token identifier and timestamps, and records the rotated refresh as outstanding. Our view takes the new refresh out of the serializer result and puts it only in the cookie. JSON contains only the new `access` value. The seven-day refresh expiration is renewed on rotation; no separate absolute session-age limit is implemented. Old refresh credentials are rejected after successful rotation. Invalid refresh credentials receive a controlled 401 error.

The blacklist is stored in PostgreSQL using Simple JWT's `OutstandingToken` and `BlacklistedToken` models. Outstanding means issued/recorded, not necessarily revoked. Blacklisting prevents later refresh use; it is not a list checked for every access token.

### Logout and response caching

Logout revokes a valid supplied refresh and expires the host-only cookie using the matching path and flags. With valid CSRF, missing, invalid, expired, or already-revoked refresh credentials still produce 204 and cookie clearing. A JSON body cannot substitute for the cookie here either.

**An already-issued access token survives logout until its five-minute expiration**, provided the database user remains eligible. Logout does not delete the user or change login-email verification. Immediate revocation of every issued access token is not implemented.

All five new authentication endpoints derive from `AuthenticationResponseView`. Its overridden `finalize_response()` first lets DRF prepare the response, then adds `Cache-Control: no-store`, including controlled errors. The endpoints restrict themselves to their intended GET or POST method. Registration and verification use their existing separate view classes.

### CSRF protects the cookie actions

Cross-site request forgery (CSRF) matters because browsers can attach cookies automatically. A malicious page should not be able to submit a successful login, refresh, or logout on someone else's behalf. `GET /csrf/` calls Django's `get_token()`, returning `csrfToken` in JSON and causing the CSRF middleware to set its cookie.

Each cookie-action view explicitly enforces Django CSRF validation, even for anonymous requests:

```python
check = CSRFCheck(lambda request: None)
check.process_request(request)
if check.process_view(request, None, (), {}):
    raise PermissionDenied("CSRF validation failed.")
```

`CSRFCheck` uses Django's checks but returns a failure reason to DRF. Its inherited `process_request()` prepares cookie state and `process_view()` validates the cookie/header and origin/referer rules. We invoke it explicitly because DRF's `APIView` is exempt from normal middleware view enforcement; relying on session authentication would miss anonymous cookie actions. `initial()` is the hook that runs before the handler; our override performs CSRF checks and then calls DRF's inherited initialization. Invalid or missing CSRF produces 403 before credential processing. The check is not disabled in production or in the dedicated security tests.

Login calls `rotate_token(request)` to replace the CSRF secret. Fetch `/csrf/` again afterward before refresh/logout. The CSRF token is a separate value with a different purpose from either JWT or the login-email verification token.

Production work remains: deployment `DEBUG`/host configuration, HTTPS/proxy handling, secure CSRF/session cookies, trusted origins, any necessary credentialed CORS, signing-key management, abuse controls, and scheduling expired blacklist-record cleanup. The current host-only refresh cookie and its issuance/deletion settings must stay aligned. Passing local tests does not establish full Simple JWT compatibility with DRF 3.18.3 or production readiness.

## 9. Universities, membership constraints, and model validation

[universities/models.py](../backend/universities/models.py), [universities/admin.py](../backend/universities/admin.py), and the [initial migration](../backend/universities/migrations/0001_initial.py) define the university data. [views.py](../backend/universities/views.py), [serializers.py](../backend/universities/serializers.py), and [urls.py](../backend/universities/urls.py) connect it to the membership endpoint described below.

```text
University 1 ---- many UniversityEmailDomain
University 1 ---- many UniversityMembership
User       1 ---- 0 or 1 UniversityMembership
```

`University` has a unique name and an active flag defaulting true. A `UniversityEmailDomain` belongs to one university and has a unique domain and active flag. Both the domain-to-university and membership-to-university foreign keys use `PROTECT`, so Django refuses to delete a referenced university. The membership's user link uses `OneToOneField(settings.AUTH_USER_MODEL, ...)`: the database permits at most one membership per user. Deleting a user cascades to that membership.

A membership stores a separate university email. It follows the same whole-email lowercase/outer-trim policy as login email. Its database constraint is stronger than Python normalization alone:

```python
models.UniqueConstraint(Lower("university_email"), name="unique_university_email_ci")
```

PostgreSQL compares the lowercased expression for uniqueness, so a differently cased duplicate is rejected even when a bulk write bypasses `save()`. The test deliberately exercises that bypass. Unique university names and stored domains use their declared `unique=True` database fields; domain ordinary saves normalize first, but bulk updates do not automatically run that normalization.

Domain syntax is checked using Django's `DomainNameValidator`; ordinary domain saves also run field validation and `clean()`. Outer whitespace is removed, letters are lowercased, and `@` or remaining whitespace is invalid. Membership validation extracts the part after `@` and uses an exact database equality check:

```python
UniversityEmailDomain.objects.filter(
    university_id=self.university_id, university__is_active=True,
    domain=domain, is_active=True,
).exists()
```

The selected university and approved domain must both be active. Matching never uses an arbitrary suffix: approval of `student.wpunj.edu` does not automatically approve a child subdomain, its parent domain, or a longer attacker-controlled domain ending in something else. The user confirmed that **William Paterson University** and **`student.wpunj.edu`** were added through admin. This records that specific user-confirmed setup action, not independent proof of enrollment/domain ownership or completed manual membership API testing. There is no seed migration.

The membership's status fields represent separate facts:

| Field | Default and meaning |
| --- | --- |
| `email_verified` | False; ownership of the university email, separate from `User.email_verified`. |
| `verified_at` | Null initially; successful university-email verification sets it using server time. |
| `current_student_confirmed` | False; the student's self-declaration of current student status. |
| `age_18_or_older_confirmed` | False; a separate self-declaration of age 18+. No birth date is collected. |
| `eligibility_confirmed_at` | Model default is null; membership POST sets it using server time after both confirmations are supplied as true. |
| `created_at`, `updated_at` | Automatic timestamps for ordinary model saves. |

Neither confirmation boolean proves enrollment or age independently. Membership submission requires the current **self-declared student, age 18+** declarations, but membership eligibility is not a new condition on JWT login or registration. Login-email verification, university-email ownership, and student/age declarations must not be confused.

### Membership submission and retrieval

Both methods at `/api/universities/membership/` explicitly use the existing `VerifiedJWTAuthentication` and DRF `IsAuthenticated` permission. Supply the access JWT using Bearer authentication. The existing authenticator reloads the database user and checks active status and login-email verification; no session/refresh-cookie authentication is introduced here. Unlike login/refresh/logout, this endpoint authenticates with an explicit header rather than an automatically attached refresh cookie.

GET scopes its database lookup to the authenticated user:

```python
membership = get_object_or_404(UniversityMembership, user=request.user)
```

Django's `get_object_or_404()` returns that row or raises a controlled HTTP 404. There is no membership ID in the route and no client-selectable user. Adding another user's ID to a query string cannot change the lookup. Success returns 200; absence returns 404. Missing/invalid bearer authentication returns 401 before either handler runs.

POST accepts exactly four fields:

| Input | Rule |
| --- | --- |
| `university` | ID of an existing University. Model validation also requires it to be active. |
| `university_email` | Valid email syntax; normalized with the existing manager policy during model validation. |
| `current_student_confirmed` | Required, and must be JSON `true`. |
| `age_18_or_older_confirmed` | Required, and must be JSON `true`. |

The custom confirmation field rejects false, null, strings, and numbers; a missing declaration cannot silently become a default. `PrimaryKeyRelatedField` resolves the university ID to a model instance. The submission serializer rejects unknown fields, including attempts to supply a user, verification flags, or timestamps.

After inherited `is_valid()` checks the API fields, inherited serializer `save()` calls our `create()`. It checks for an existing membership and constructs a new instance from the four allowed inputs plus server-owned fields:

```python
membership = UniversityMembership(
    user=user, **validated_data,
    eligibility_confirmed_at=timezone.now(),
    email_verified=False, verified_at=None,
)
```

Here `user` comes only from `self.context["request"].user`. `timezone.now()` supplies server time, not a client timestamp. The serializer explicitly calls `membership.full_clean()` before persistence, so existing normalization, email syntax, exact active-domain approval, relationships, and uniqueness/constraint validation all run. A controlled 400 response handles validation failures. Membership submission does not verify university email, send email, or change the user's login-email verification.

Validation and saving are separate steps: two requests might both validate before either writes. The one-to-one user constraint and PostgreSQL `LOWER(university_email)` unique constraint remain the final defenses. The save uses an inner transaction:

```python
try:
    with transaction.atomic():
        membership.save()
except IntegrityError:
```

The handler after `except` returns a controlled serializer error (400), without SQL details. Catching outside that inner block allows rollback to complete before returning; if a caller already has an outer transaction, its connection remains usable. No update or overwrite is attempted when a duplicate membership/email exists.

Successful creation returns 201. The read-only response serializer exposes exactly `id`, `university`, `university_email`, `email_verified`, `verified_at`, both confirmation fields, `eligibility_confirmed_at`, `created_at`, and `updated_at`. It omits the user relation and unrelated account information. GET uses the same output shape. There is no list-all, edit, or delete operation; authenticated PUT/PATCH/DELETE requests return 405. Manual creation/retrieval, expired-access rejection, university-email verification, and reuse rejection after renewing authentication are user-confirmed below; other manual failure checks remain pending.

### University-email verification for an existing membership

The two new POST routes use the same `VerifiedJWTAuthentication` and `IsAuthenticated` rules as membership submission. Both require an access JWT for the membership owner; neither uses cookie authentication or changes the JWT login policy. Their base view adds `Cache-Control: no-store`, including controlled error responses. No models, migrations, or dependencies were needed.

[universities/tokens.py](../backend/universities/tokens.py) signs exactly four values: membership ID, user ID, university ID, and normalized university email. It uses the dedicated salt `universities.membership-email-verification` and `UNIVERSITY_EMAIL_VERIFICATION_TIMEOUT_SECONDS = 86400` in [settings.py](../backend/config/settings.py). Signing includes a timestamp, detects tampering, and expires after 24 hours; it does not encrypt the payload. A registration-email token fails university verification, and a university token fails registration verification, because the signing contexts differ.

For sending, [SendMembershipVerificationView](../backend/universities/views.py) finds only `request.user`'s saved membership. It ignores recipient/user values in the request body. It rejects missing/already-verified membership, inactive user/university/domain, unapproved exact domains, and missing student/age confirmations. The existing JWT rule also requires a verified login email.

[universities/emails.py](../backend/universities/emails.py) generates the signed value and calls Django's `send_mail()` with the **saved university email**, not the login email. The existing console backend prints instructions privately in the Django server terminal; no real inbox or frontend link is used. Success returns only a simple message, never the token. Exceptions or a zero delivery count produce a generic 503 response without logging exception details, tokens, message contents, or credentials. Sending changes no verification fields. Membership creation still does not automatically send anything.

For verification, the client sends JSON with a required nonblank `token` string. `UniversityVerificationSerializer` preserves whitespace, so adding spaces invalidates the value rather than silently repairing it. The helper checks signature/expiry, exact payload shape and ID ranges, ownership, the current membership/university/email binding, current active user, active university, exact active approved domain, both declarations, and unverified status. Malformed/missing input and invalid/expired/reused/wrong-owner tokens all return the same controlled 400 message without internal details. Missing or invalid JWT authentication is still rejected first with 401.

The handler validates inside a database transaction:

```python
with transaction.atomic():
    membership = validate_university_verification_token(
        serializer.validated_data["token"], request.user, lock=True,
    )
```

With `lock=True`, the helper locks the membership and rechecks eligibility using locked user, approved-domain, and university rows. It then conditionally updates the still-unverified owner's membership, setting `email_verified=True`, `verified_at`, and `updated_at` with server time. These locks prevent two concurrent requests from verifying the same membership twice. A second request sees verified status and fails. Success is 200 with a simple message; no login tokens are issued, and `User.email_verified` and all other membership details remain unchanged.

The ordinary validation helper is non-mutating; the view performs the update. Resending is allowed only while the membership is eligible and unverified. There is no stored latest-token nonce: sending again does not independently revoke an earlier unexpired message; successful verification invalidates all of that membership's values through its verified state. An email/university/owner change invalidates the bound value while those details differ. No email-change operation was added.

[universities/throttles.py](../backend/universities/throttles.py) subclasses DRF's `ScopedRateThrottle`: the send scope permits **3 requests/hour/user**, and the verify scope **20 requests/hour/user**. The inherited throttle keys the cache by scope plus authenticated user ID. Attempts reaching the throttle count even if later validation or delivery fails. Exceeding a scope returns 429 with retry timing; one scope/user does not consume another's quota. The current default local-memory cache is process-local, resets on restart, and is not shared among workers; DRF's counters are non-atomic and can admit extra concurrent requests. These limits are local development controls, not production-grade abuse protection. Production needs a reviewed shared-cache/rate-limit strategy and monitoring without secret-bearing logs.

### full_clean() is different from save()

Inherited `Model.full_clean()` runs field validation, `clean()`, uniqueness checks, and constraint validation. Our `clean_fields()` normalizes before field checks, and `clean()` checks the active university/domain relationship. Normal Django admin model forms invoke model validation as part of form processing.

An ordinary `Model.save()` does **not** automatically call `full_clean()`. Our membership override normalizes and delegates to inherited persistence, without running the active-domain rule. The membership submission serializer explicitly validates before saving, and future non-admin write paths must do the same:

```python
membership.full_clean()
membership.save()
```

This illustrates the endpoint's validation/persistence order; writing the guide does not populate development data. Database uniqueness and relationship constraints still apply during save, but the cross-table active-domain rule is Python validation rather than a database constraint. Bulk operations and `QuerySet.update()` bypass custom save methods; `update()` also does not automatically refresh an `auto_now` timestamp.

The domain model intentionally does more on ordinary save: it normalizes, checks domain field syntax, and calls `clean()` before persistence. That still is not equivalent to running every `full_clean()` stage. The distinction is important when adding future write paths.

Admin lists, searches, and filters expose each model, while `list_select_related` retrieves related rows efficiently for the list. Membership verification/status timestamps are read-only:

```python
readonly_fields = ("email_verified", "verified_at", "eligibility_confirmed_at",
                   "created_at", "updated_at")
```

`get_readonly_fields()` extends the inherited admin configuration: once verified, the membership's user, university, and university email also become read-only, preventing reassignment of a verification through admin. The university-email token endpoints now perform ownership verification; the admin still cannot manually set its verification fields.

### Courses, tutor applications, and admin review

The [tutoring app models](../backend/tutoring/models.py) add two relationships:

```text
University 1 ---- many Course
User       1 ---- many TutorCourseApproval ---- 1 Course
User       1 ---- many reviewed applications (reviewed_by)
```

A `Course` belongs to a university through a protected foreign key, so a referenced university cannot be deleted. Its code is trimmed and uppercased during validation and ordinary saves. The database unique expression combines university with `UPPER(TRIM(code))`, so even bulk writes cannot insert differently cased/outer-spaced duplicates at that university. Different universities may use the same code. Course title, active status (default true), and creation/update timestamps are stored separately.

`TutorCourseApproval` is a course-specific application, not a global user role. A user can apply for several courses; a course can have several applicants. A database unique constraint allows one record for each user/course pair, regardless of pending/approved/rejected status. The record stores a grade chosen from **B+, A-, A, A+** and a required supporting explanation. Grade and status choices also have database check constraints. Supporting explanations are trimmed and validated as nonblank by the model/API.

**Grades and explanations are self-reported, not independently verified proof.** There is no transcript upload, document review pipeline, registrar connection, or automatic grade verification. Admin approval is a review decision about that application; it does not independently establish academic results, enrollment, or age.

The application defaults to pending and records submission time. Reviewer identity, review time, and optional review note are separate fields. Deleting an applicant cascades to their applications; a referenced course is protected. Deleting a reviewer nulls the reviewer relation while retaining the application and review timestamp. No `student`/`tutor` field or global role was added to `User`.

#### Current eligibility is a reusable database check

[universities/eligibility.py](../backend/universities/eligibility.py) supplies `require_university_eligibility()`. It reloads the user and membership rather than trusting JWT claims or cached Python instances. It requires:

- Active user and verified login email.
- A membership with verified university email.
- Both self-declarations: current student and age 18+.
- An active membership university and an exact approved active email domain.
- When a university ID is supplied, membership at that university.

This differs from the pre-verification helper in `universities/tokens.py`, which intentionally requires an **unverified** university email before sending/accepting a verification value. Neither changes the existing general Django/admin login behavior or the JWT login rule. University eligibility gates tutor applications, not ordinary account registration/login.

The reusable helper raises Django `ValidationError` when eligibility is missing. Its optional locking mode must run inside `transaction.atomic()` and locks the membership, current user, approved domain, and university while rechecking them. Submission and approval use that mode to protect their eligibility decision during the write.

#### Course browsing and application submission

[tutoring/urls.py](../backend/tutoring/urls.py), [views.py](../backend/tutoring/views.py), and [serializers.py](../backend/tutoring/serializers.py) implement these flows:

1. `GET /api/tutoring/courses/` requires the existing Bearer JWT authenticator and `IsAuthenticated`. It returns active courses at active universities with only `id`, `university`, `university_name`, `code`, and `title`. It does not require university membership. `?university=<ID>` filters the list; malformed/nonpositive IDs return 400 and an unknown valid ID gives an empty list. Only admin manages courses; POST is unavailable here.
2. GET/POST `/api/tutoring/applications/` additionally use the `UniversityEligible` permission. Missing university eligibility returns 403; missing/invalid access authentication remains 401. GET filters by `request.user` and never accepts a client-selected owner. An eligible user with no applications receives an empty list.
3. POST accepts exactly `course`, `grade`, and `supporting_explanation`. Unknown fields—including user, approval/status, reviewer, review note, and timestamps—return 400. Field validation checks course existence, allowed grade, and nonblank explanation.
4. The serializer locks/reloads the course inside a transaction, rejects inactive courses, then rechecks current university eligibility with the course's university ID. An applicant cannot apply to a course at another university. It constructs a pending application using only `request.user` and the allowed fields, calls model `full_clean()`, and saves.
5. The database uniqueness constraint handles duplicates that appear after validation. An inner `transaction.atomic()` surrounds the save, and `IntegrityError` is caught after that inner block has rolled back. The endpoint returns a controlled 400 without SQL details. Failed requests do not leave partial application writes.
6. Creation returns 201. Responses expose `id`, `course`, `grade`, `supporting_explanation`, `status`, `submitted_at`, `reviewed_at`, and `review_note`, without exposing an applicant selector or reviewer account. PUT/PATCH/DELETE and resubmission—even after rejection—are unavailable. Both tutoring views add `Cache-Control: no-store`.

#### Approval is an audited admin operation

[tutoring/admin.py](../backend/tutoring/admin.py) registers courses and applications with useful lists, filters, and searches. Course codes/titles/universities/active flags are managed there. Application review uses Django's normal staff authentication and model change permission; API authentication does not grant admin approval permission.

For an application, the submitted owner, course, grade, explanation, submission time, and reviewer/time are read-only. A permitted reviewer changes status and review note; `save_model()` sets the reviewer to `request.user` and uses server time for approved/rejected decisions. A pending record has no reviewer/time. Admin cannot create/delete applications, and reviewed records cannot be reset to pending; there is no resubmission workflow. Switching a decision between approved and rejected records the current reviewer/time again. Django's admin log separately records normal admin changes.

Approval is checked during model form validation and again under database locks during admin saving. An inactive course, university mismatch, or lost user/membership/domain eligibility prevents approval. If eligibility changes after the form validates, the admin save is rolled back and a controlled message is shown. This second check is necessary because a form validation result can become stale before persistence.

Existing approved rows are not automatically rewritten when eligibility later changes. Session creation, public browsing, booking creation, and booking meeting-link access recheck current eligibility and exact-course approval instead of treating historical approval as permanent eligibility. Trusted ORM/bulk writes can bypass admin policy and Python validation; database uniqueness/grade/status constraints still apply.

The generated [tutoring initial migration](../backend/tutoring/migrations/0001_initial.py) depends on the university initial migration and the configured user model. It creates two models plus the four constraints above. At the implementation checkpoint, the inspected development plan listed only `tutoring.0001_initial`, and Codex did not apply it or populate development courses/applications. The user subsequently confirmed that **the migration was applied** and **TEST101 was created under William Paterson University through admin**. These are user-reported updates, not a fresh independent database inspection.

**User-confirmed manual application results:** an application was created through the API with pending status; admin approval changed it to approved; application GET returned the approved status, review timestamp, and review note. No HTTP statuses or reviewer identity were reported for these checks, so none are claimed. These results were reported by the user, not independently observed by Codex.

**Course-list testing is not confirmed.** Manual course browsing/filtering and other application failure/ownership/eligibility checks remain pending. For those checks, use a valid access JWT to browse/filter; test invalid eligibility/university/grade/explanation and duplicates, and confirm another user cannot retrieve the application. These are remaining instructions, not observed outcomes. No personal details, credentials, or tokens are recorded. No frontend integration, notifications, or upload handling were added.

### Online one-on-one and group tutoring sessions

[TutoringSession](../backend/tutoring/models.py) links a tutor (the custom user) to one protected course. It stores a required `topic`, optional `description`, timezone-aware `start_at`/`end_at`, a required manually supplied `meeting_url`, scheduled/cancelled status, and creation/update timestamps. Tutor deletion cascades to their sessions; referenced courses are protected. The database checks valid status and `end_at > start_at`, and indexes support tutor-schedule and future-browse queries. Tutor cancellation stores a reason and cancellation timestamp through the owner-only flow below.

[SessionSubmissionSerializer](../backend/tutoring/session_serializers.py) accepts only `course`, `topic`, optional `description`, optional `session_type`, `start_at`, `end_at`, and `meeting_url`. Datetimes must include an explicit offset or `Z`; naive inputs are rejected. Topic is trimmed and must not be blank. Client-supplied tutor, status, capacity, or timestamp fields are rejected. The server derives the tutor from `request.user` and always creates scheduled status. Sessions remain online; `session_type` is either `one_on_one` (the default, one student seat) or `group` (four student seats, in addition to the tutor).

`TutoringSession.Type` inherits Django's `TextChoices` to define stored values and readable labels. A database check rejects other types. The model's read-only `capacity` property derives 1 or 4 from `session_type`; there is no independently stored or client-selected seat count that can disagree with the type. Session browse/owner responses and the student's booking history expose `session_type` and `capacity`. Capacity is the total student-seat limit, not the number of seats currently free. Existing sessions acquire `one_on_one` through migration 0005 and keep their existing bookings. There is no session type-change/edit endpoint.

#### Creation rules and the transaction lock

POST `/api/tutoring/sessions/` requires the existing Bearer JWT and current university eligibility. [create_tutoring_session()](../backend/tutoring/sessions.py) runs inside `transaction.atomic()`. It first locks the course row, retaining the existing course-before-user order used by application/admin writes, then locks the tutor's user row with `select_for_update()`. **The tutor row is locked before rechecking eligibility, exact-course approval, times, and schedule, and remains locked until save/commit or rollback.**

Locking only matching session rows would not be enough: two simultaneous requests could both see an empty schedule. A tutor user row always exists, so all session creates for that tutor serialize even when they target different courses. The second request waits and then checks the first request's committed schedule. Keeping the course lock order aligned also avoids a course foreign-key/user-lock inversion with existing application/admin write paths. Eligibility/approval are freshly read under the transaction; later changes are not permanent guarantees, which is why browsing rechecks validity too.

Creation requires an active course/university, membership at that course's university, and a current approved tutor application for that **exact course**. Start must still be in the future after waiting for locks. Duration is **30–90 minutes inclusive**. A person's scheduled tutoring sessions and confirmed bookings on scheduled sessions share one conflict check: they cannot overlap or leave less than 15 minutes before/after one another. Cancelled bookings/sessions do not block scheduling. The conflict query uses strict comparisons:

```python
start_at__lt=session.end_at + gap,
end_at__gt=session.start_at - gap,
```

Here `gap` is 15 minutes. Exactly 15 minutes is allowed; 14 minutes 59 seconds is not. Conflicts apply across all courses for the same tutor, including a currently running scheduled session. Different tutors can schedule at the same time. The model is explicitly validated before save; ordinary validation failures return controlled 400 responses. Missing university eligibility is 403 at the view permission check, and invalid/missing account JWT authentication is 401.

#### Daily and weekly creation limits

Creation allows **at most 4 scheduled sessions per tutor per calendar day and 12 per calendar week**, across all courses. [require_session_creation_capacity()](../backend/tutoring/sessions.py) converts the proposed `start_at` to `America/New_York`; that local date determines the day and its Monday-through-Sunday week. The timezone in the request or the UTC date does not select a different bucket. Sessions count by their start, even if they end on another day/week. Only scheduled tutor sessions count; cancelled sessions are excluded. Student bookings still affect conflict checks but do not consume these tutor-session limits.

The helper builds local-midnight boundaries for the selected date, the next date, Monday, and the next Monday, then counts rows using inclusive starts and exclusive ends. Each boundary is constructed from its calendar date in New York, so daylight-saving changes do not turn a calendar day/week into a fixed 24/168-hour window. Existing scheduled records in the bucket count even when their start has passed; this is a calendar limit, not a rolling future-only count.

Both counts happen inside creation's existing `transaction.atomic()` after the tutor user row is locked and before saving. Competing requests for the same tutor, including different courses, wait on that row and recount committed sessions. The original course-before-user lock order stays intact. At capacity, the API returns a controlled 400 naming either the 4-session daily limit or the 12-session Monday-Sunday weekly limit in America/New_York. If both are full, the daily error is returned first. Duration remains 30–90 minutes inclusive and the gap remains at least 15 minutes. Tutor session cancellation releases a capacity slot; cancelling a student's booking alone does not cancel the session or release a tutor-session slot. Existing over-limit data is retained; creation is rejected until its proposed bucket has capacity. No model changes or migration are needed.

**Pending manual Insomnia checks:** with an eligible approved tutor, create four nonconflicting sessions on one New York date, then confirm a fifth returns the daily-limit error. Spread twelve sessions over a Monday-Sunday week (at most four per day) and confirm a thirteenth on another date returns the weekly-limit error. Check equivalent timestamps with different offsets, New York midnight/Monday boundaries, and tutor cancellation allowing a replacement. These are instructions, not user-confirmed results. Keep tokens and meeting URLs private.

#### Google Meet URL validation and privacy

[validators.py](../backend/tutoring/validators.py) accepts only HTTPS with the exact hostname `meet.google.com`, a nonempty meeting path, no embedded username/password, no explicit port (including 443), and no whitespace. Parent/subdomains, lookalike suffixes, a root-only path, or a URL that merely mentions Meet in its query are not accepted. It does not require Google's meeting-code format. Query parameters on an otherwise valid path are allowed.

**This validates URL structure only.** The backend does not contact Google, create a meeting, check whether it exists, verify the tutor owns it, or confirm its access settings. A structurally accepted URL may lead nowhere or be inaccessible. Meeting URLs are private: creation and owner history may return them; browse responses never include the meeting field or email fields. A tutor's public name comes from first/last name; a blank name becomes `Tutor`, never a fallback to their login email. No Google API or frontend-link workflow was added.

#### Browsing versus owner history

GET `/api/tutoring/sessions/` requires authentication and current **viewer** university eligibility. A student at another approved university may browse without matching the tutor's university. [browsable_sessions()](../backend/tutoring/sessions.py) selects scheduled rows within their booking window and checks the **tutor's** current active/login-verified account, verified university membership, both declarations, active exact approved domain, membership/course university match, active course/university, and approved exact-course application. One-on-one sessions close at their start; groups remain available until strictly before 10 minutes after their start. At/after that cutoff, cancelled, filled, or newly ineligible tutor sessions are hidden. Confirmed bookings still occupy seats if their students' eligibility later changes; no automatic cancellation/freeing policy was introduced. Within the booking window, a group remains visible with zero through three confirmed bookings and disappears at four; a one-on-one session disappears at one.

The query uses joins, correlated `Exists` checks for domain/approval, a filtered `Count` of confirmed bookings, a `Case` expression for the type's capacity, and `select_related("tutor", "course__university")`. Django translates those inherited query methods to SQL so availability is filtered without a per-session query. It does not loop over results calling the eligibility helper or fetch related names one row at a time. Optional `?course=<ID>` and `?university=<ID>` filters combine exactly; invalid IDs return 400, unknown IDs give an empty list. **Equal course titles across schools are not yet equivalent shared subjects.** Filtering one school's course ID does not include another school's similarly named course.

Browse fields are `id`, tutor ID/name, course ID/code/title, university ID/name, `topic`, `description`, `start_at`, `end_at`, `status`, `session_type`, and `capacity`. GET `/api/tutoring/sessions/mine/` instead scopes to `request.user` and includes `meeting_url`, `created_at`, `updated_at`, `cancellation_reason`, and `cancelled_at`, plus past/cancelled records. Changing tutor query parameters cannot select another owner's history. Loss of university eligibility/approval or course activation does not hide the owner's history. Existing JWT account requirements still apply: an inactive or login-unverified account cannot authenticate. All session responses inherit `Cache-Control: no-store`.

Session admin supports **read-only inspection**, including type/capacity and private meeting details for authorized staff. Creation, editing, deletion, and actions are disabled even for superusers. The API service is the only provided scheduling write path. Raw trusted ORM/bulk writes can still bypass Python scheduling rules; the database enforces status, time-order, and type row constraints, not a time-gap exclusion constraint or cross-row capacity count.

The reviewed [0002_tutoringsession migration](../backend/tutoring/migrations/0002_tutoringsession.py) creates one model with two indexes and two constraints. It depends on tutoring's initial migration and the configured user model. It was left unapplied at the implementation checkpoint; the user subsequently confirmed that **it was applied**. Codex did not reset or populate development data during implementation.

**User-confirmed manual session results (November 7):**

- Session creation returned the saved scheduled session.
- Browsing included the session and excluded `meeting_url`.
- `/api/tutoring/sessions/mine/` included the owner's `meeting_url` and timestamps.
- Submitted New York times were returned in UTC.
- The meeting link was a format-only test placeholder; no real existing Google Meet meeting was confirmed.

These results and the migration application were reported by the user, not independently observed by Codex. No HTTP statuses are inferred, and no credentials, tokens, or meeting URL values are included.

**Pending checks/policies/features:** other manual session boundary/failure, filter, cross-university, and historical/cancelled-record checks; unconfirmed manual booking/cancellation checks; manual daily/weekly limit and group checks; automatic old-session deletion; notifications; shared subjects/course equivalence; Google APIs; and frontend integration. Group support and daily/weekly tutor-session limits are implemented; a group counts as one scheduled tutor session regardless of booked seats. There are no cleanup jobs. Only the specific manual outcomes recorded in this guide are confirmed; course-list testing remains unconfirmed.

### Bookings and private meeting-link access

[Booking](../backend/tutoring/models.py) links a student to one protected `TutoringSession`. A student can have multiple bookings, while a one-on-one session has **at most one confirmed booking** and a group has **at most four**, enforced by the booking service under locks. The model stores confirmed/cancelled status (default confirmed), `created_at`, `updated_at`, and nullable `cancelled_at`. Student deletion cascades to their bookings; any booking, including cancelled history, protects its referenced session from deletion.

The database has a valid-status check and one partial unique constraint:

```python
models.UniqueConstraint(fields=("student", "session"), condition=models.Q(status="confirmed"),
                        name="one_confirmed_booking_per_student_session")
```

"Partial" means the uniqueness rule applies only to rows matching the condition. Cancelled records can coexist and remain history; they do not fill a seat. The student/session constraint prevents a student from taking several confirmed seats in the same group. Migration 0005 removes the old session-only uniqueness constraint because it would prevent groups from taking a second booking. Total capacity is now enforced by the locked service for both types, not a cross-table database check. The student cancellation endpoint records the server cancellation time on the first cancellation; there is no automatic cancellation job.

#### Creating a booking and preventing conflicts in both roles

POST `/api/tutoring/bookings/` uses the existing JWT authenticator and `IsAuthenticated`. [BookingSubmissionSerializer](../backend/tutoring/booking_serializers.py) accepts **only `session`**, a positive session ID. Client student/status/timestamp fields are rejected. [create_booking()](../backend/tutoring/bookings.py) derives the student from the authenticated user and sets confirmed status on the server.

The service rechecks current student eligibility, rejects self-booking, and requires the session to remain scheduled and within its booking window. One-on-one booking requires `now < start_at`; group booking requires `now < start_at + 10 minutes`. It rechecks the tutor's current eligibility, membership at the course university, exact-course approved application, and active course/university. The student can attend from a different approved university. Filled sessions and conflicting commitments are rejected. Invalid/unavailable bookings, including a closed booking window or missing university eligibility, produce controlled 400 errors; invalid/missing JWT authentication remains 401. Success returns 201 with the student's booking response, never an editable owner selector.

[scheduling.py](../backend/tutoring/scheduling.py) shares the gap rule between booking and tutoring creation. It checks both scheduled tutoring sessions and confirmed student bookings whose sessions remain scheduled. Overlap or less than 15 minutes before/after a commitment fails; exactly 15 minutes is allowed. This works in both directions: booking cannot conflict with teaching, and new teaching cannot conflict with an existing booking. Cancelled bookings or sessions do not block time. Tutor session creation also enforces the daily/weekly limits above; these do not impose booking-count caps.

Both creation paths use this lock order inside `transaction.atomic()`:

1. Lock the single target course first, preserving the existing course-before-user order of application/admin writes.
2. Lock all relevant user rows in **ascending user ID order**, never by student/tutor role. Session creation locks its tutor; booking locks its student and session tutor.
3. Booking then locks/reloads the target session and checks that its course/tutor still match the initial lookup. If they changed, it rejects rather than acquiring a different course/user out of order.
4. After acquiring locks, recheck eligibility, approval, availability, booking cutoff, capacity, duplicate student booking, and conflicts before saving/committing. Read server time after the locks are acquired so waiting across the cutoff does not admit a late request. Count confirmed bookings while holding the session lock and reject when that count is at least the type's capacity. A second last-seat request waits, recounts the committed booking, and returns a controlled 400.

The shared user row serializes one person's commitments across different courses and across student/tutor roles, including empty schedules. Course/session locks serialize seat availability; sorted user locks prevent reciprocal role ordering from causing a cycle. Current writers touch only one course each; any future multi-course write must preserve a reviewed deterministic course order before user locks. These rules apply to the provided services, not arbitrary raw ORM code.

Database partial uniqueness is the final safeguard against duplicate confirmed student/session records, including writers that do not honor the service locks. It cannot enforce total group or one-on-one capacity after removal of the old session-only constraint; provided writes must use the locked service. After explicit model validation, booking save is wrapped in an **inner** atomic block; expected `IntegrityError` is caught only after that savepoint exits and rolls back, then converted to a controlled validation error. The surrounding transaction stays usable and failed requests leave no partial request writes.

#### Group booking cutoff and remaining attendance

[scheduling.py](../backend/tutoring/scheduling.py) holds the shared 10-minute `GROUP_BOOKING_GRACE`. `booking_is_open()` checks a locked session in Python; `booking_window_filter()` expresses the same strict boundary using Django `Q` objects for SQL browsing. The API accepts a group booking before its start, at its start, and during the next 10 minutes while seats remain. Exactly `start_at + 10 minutes` is closed, not an inclusive final instant. One-on-one sessions keep their existing strictly-before-start rule. Browsing uses the same type-specific cutoff, plus its existing capacity and eligibility filters.

The booking service captures server time after acquiring the course, sorted user, and session locks. It uses that same time for the cutoff and remaining-attendance conflict check:

```python
attendance_start = max(session.start_at, now)
has_commitment_conflict(student.pk, attendance_start, session.end_at)
```

For a future session this is the full scheduled interval. For an ongoing group it checks only the remaining interval, from current server time to `end_at`, against the student's confirmed bookings and their own scheduled tutoring sessions. The inherited gap query remains unchanged: at least 15 minutes before the attendance interval and after its end, with exactly 15 allowed. For example, a student joining at 12:05 can attend after a prior commitment ending at 11:50, even if the group started at 12:00; a prior commitment ending at 11:50:01 is too close. This does not rewrite the session's original start/end or remove earlier commitments. Duration, tutor creation limits, capacity, eligibility, and lock order stay in force.

Closing booking is only an availability decision. No job changes status or deletes sessions/bookings at the cutoff. Existing eligible confirmed participants continue to get their meeting URL from booking history after closing; the history query deliberately omits the booking-window/capacity filters. Eligibility, approval, and cancellation still control access. No model changes or new migration are needed for this rule.

**User-confirmed manual group cutoff results from Insomnia:**

- Group session 1 started at 1:25 p.m. New York time (`America/New_York`).
- The student booked at 1:26:40 p.m. New York time, about 1 minute and 40 seconds after the start. The booking was confirmed.
- At or after the 1:35 p.m. New York cutoff, GET `/api/tutoring/sessions/` returned an empty list.
- GET `/api/tutoring/bookings/mine/` still returned the confirmed booking with its `meeting_url`.

These outcomes were reported by the user; no HTTP statuses are inferred and no meeting URL values, credentials, or tokens are recorded. **Rejection of a new booking exactly at the cutoff is automated coverage:** the previously reported booking-window tests verified a 400 at `start_at + 10 minutes`. That rejection was not reported as a manual check. No tests were rerun for this documentation-only update.

**Remaining manual cutoff checks:** booking/browse boundaries before and exactly at start, new booking rejection exactly at cutoff and afterward, unchanged one-on-one closure at start, and late-attendance conflicts with prior/later commitments, including exactly 15 minutes and a shorter gap. These are pending expectations, not additional confirmed outcomes. Earlier group Insomnia results and pending four-seat/fifth-student and multi-student tutor-cancellation checks remain preserved.

#### Unbooked session expiration in tutor history

GET `/api/tutoring/sessions/mine/` derives an `expired` label for a scheduled session at or after `start_at + 10 minutes` if it had zero confirmed bookings at that cutoff. [session_history.py](../backend/tutoring/session_history.py) reconstructs occupancy from booking creation and cancellation timestamps. A booking cancelled after the cutoff does not retroactively expire the session, and explicit session cancellations remain `cancelled`. The session record and stored status are retained. This is a tutor-history presentation rule and requires **no database migration**; the existing one-on-one and group booking windows remain unchanged.

**User-confirmed passing Insomnia smoke test**, using GET `/api/tutoring/sessions/mine/` with the tutor's Bearer token:

- Unbooked group session 2 started at 5:20 p.m. New York time (`America/New_York`) and appeared as `scheduled` before its 5:30 p.m. cutoff.
- After the cutoff, session 2 appeared as `expired` in the same tutor's history with the same ID.
- Group session 1 had a confirmed booking at its own cutoff and still appeared as `scheduled` in the same response.

These are manual results reported by the user, separate from automated coverage. No HTTP statuses or exact-cutoff manual observation are inferred, and no token values are recorded. No backend tests were rerun for this documentation-only update. The booking cutoff notes and pending manual checks above remain applicable.

#### History stays visible; link access is re-evaluated

GET `/api/tutoring/bookings/mine/` requires JWT authentication and scopes every lookup to `request.user`, ignoring client student selectors. It returns only that student's booking/session statuses, session type/capacity, course ID/code/title, tutor ID/name, topic, start/end, and booking creation/update/cancellation timestamps. Group bookings do not expose a participant list. It includes historical/cancelled rows even if university eligibility or approval changes. Existing active/login-verified JWT account requirements still apply; this endpoint does not bypass account authentication.

The `meeting_url` key is included **only** when the booking is confirmed, the session remains scheduled, the current student is university-eligible, and the tutor remains eligible/approved for the active exact course/university. Otherwise that key is omitted entirely while the history row remains visible. No email fields are exposed, and blank tutor names use `Tutor` rather than a login-email fallback. There is no additional past-session link cutoff in this version: a historical confirmed/scheduled record can retain a link while those conditions remain valid. Student booking cancellation and tutor session cancellation remove student link access through cancelled status; additional access-expiry policy remains future work.

[booking_views.py](../backend/tutoring/booking_views.py) checks student eligibility once per response and annotates tutor/session access using the same SQL eligibility/approval query as browsing, without its booking-window/capacity filters. It uses `select_related` for session/course/tutor rather than fetching them per row. Filled sessions and those past the booking cutoff disappear from available-session browsing, but eligible confirmed participants retain history/link access and the tutor's `/sessions/mine/` owner endpoint retains private URLs/history. Booking responses use `Cache-Control: no-store`.

Booking admin is read-only inspection: creation/edit/deletion and actions are disabled even for superusers. The reviewed [0003_booking migration](../backend/tutoring/migrations/0003_booking.py) depends on the session migration and configured user model and creates Booking with its three constraints. It was left unapplied at the implementation checkpoint; the user subsequently confirmed that **it was applied locally**. Codex did not reset or populate development data during implementation.

#### Group support: migration and manual checks

The reviewed [0005 migration](../backend/tutoring/migrations/0005_remove_booking_one_confirmed_booking_per_session_and_more.py) depends on 0004 and the configured user model. It adds `session_type` with the `one_on_one` default for all existing rows, checks the two allowed values, and removes `one_confirmed_booking_per_session`. It preserves bookings, their status/history, the confirmed student/session uniqueness constraint, and the booking status check. Capacity is derived in Python, so no separate capacity column is needed. Reversing to the old schema would require resolving multiple confirmed group bookings first, because it recreates the old one-booking-per-session constraint. At the implementation checkpoint, development `migrate --plan` listed only 0005; Codex did not apply it to development. Migration application was not separately reported with the Insomnia results below. The migration test explicitly migrates a legacy session and booking forward on the separate test database and verifies their preservation/default type.

**User-confirmed manual group results from Insomnia:**

- Created group session 8 with `capacity=4`.
- The student created confirmed booking 3.
- Session 8 remained in available-session browsing after that booking.
- A duplicate booking by the same student returned 400.
- Cancelling booking 3 returned a cancelled booking, kept the session scheduled, and omitted `meeting_url`.
- Rebooking succeeded with a new confirmed booking, ID 4, containing `meeting_url`.

These outcomes were reported by the user. Only the duplicate-booking HTTP status was reported; no other statuses are inferred. No personal details, credentials, token values, or meeting URL values are recorded.

**Manual group checks still pending:**

- Filling all four seats and rejecting a fifth student, including remaining browsable through three confirmed seats and disappearing at four.
- Cancelling a group session with multiple confirmed students, including retained cancelled histories without meeting links and unchanged earlier cancellation timestamps.

Other original checklist items remain unconfirmed: existing sessions reporting `one_on_one`/capacity 1, cancelled booking history/link removal, other students' unchanged access, and browse privacy. These remain expectations, not additional confirmed outcomes. The previously reported **264 passing automated tests**, including concurrent last-seat coverage, are separate evidence and do not complete these pending manual checks. No tests were rerun for this documentation-only update. No frontend, notification, or meeting API changes were added.

**User-confirmed manual booking results (recorded November 9, 2026):**

- A verified Example University student browsed a William Paterson University session. The browse response omitted the meeting link.
- `POST /api/tutoring/bookings/` created a confirmed booking.
- `GET /api/tutoring/bookings/mine/` showed the confirmed booking and its meeting link.
- `GET /api/tutoring/sessions/` returned `[]` after the only available session was filled.

These results and the local migration application were reported by the user, not independently observed by Codex. No HTTP statuses are inferred, and no email addresses, token values, or meeting URL values are included.

**Other manual booking checks remain pending:** self/filled/unavailable rejection, overlaps and the exact 15-minute boundary, ownership isolation, eligibility-loss/link withholding, unchanged tutor owner history, repeat cancellation, rebooking after student cancellation, and group capacity/cancellation checks. Loss of university eligibility/approval should retain history but remove the meeting URL; that is a remaining instruction, not an additional confirmed outcome. No notifications, booking-count caps, automatic deletion, meeting APIs, or frontend were added.

#### Student cancellation: retain history and release the place

POST `/api/tutoring/bookings/<booking_id>/cancel/` uses the existing JWT authentication and `IsAuthenticated`. Both the initial and locked booking lookups include the ID **and `request.user` as student**. Missing IDs and another student's IDs return the same controlled 404. The body is not an update payload: client owner/status/timestamp values are ignored, and cannot select another booking or override server fields. Only POST is supported.

[cancel_booking()](../backend/tutoring/bookings.py) intentionally performs **no university eligibility check and no time-cutoff check**. Owners can release a booking after losing membership eligibility or even after the session's start/end. Course/domain deactivation or tutor approval loss does not block cancellation. Existing JWT account requirements still apply; this does not enable an inactive/login-unverified account to authenticate.

Cancellation runs inside `transaction.atomic()` and follows the existing lock order: course first, student/tutor user rows in ascending ID order, target session, then the owned booking. It checks the session's course/tutor binding before proceeding, avoiding new locks out of order if a trusted writer changed those relationships. This serializes cancellation with creation/rebooking and simultaneous cancellation requests.

The first cancellation sets `status=cancelled`, `cancelled_at` to server time, and updates `updated_at`; it retains the booking row and leaves the tutoring session scheduled. Repeating cancellation returns 200 for that same booking without any further write, preserving the original `cancelled_at` and `updated_at`. Both the cancellation response and later booking history omit `meeting_url` for the cancelled record, even if the student remains eligible. Cancellation response serialization does not require a university-eligibility check.

Once cancellation commits, the partial unique student/session constraint no longer includes that row and the cancelled booking no longer blocks the student's schedule. A session with space reappears in available browsing **only while its booking window is open and all existing tutor/course/approval/eligibility rules still pass**. An eligible student can create a new confirmed booking; the cancelled record remains separate history. Concurrent booking may see a filled place before cancellation commits and return 400; a retry after successful cancellation can succeed if the place is still free and the booking window remains open. At most one confirmed booking per student/session remains allowed, within the session's capacity.

Student booking cancellation needed no model or migration changes. Tutor session cancellation now has its own flow and migration below. For a group, student cancellation frees exactly one seat; other confirmed bookings and their meeting access remain intact. If the group was full and otherwise remains eligible and within its booking window, it reappears in browsing and can accept one replacement. Freeing a seat after the cutoff does not reopen booking. Notifications, booking-count caps, cleanup, meeting APIs, and frontend integration remain pending.

**User-confirmed manual cancellation results:**

- The student cancelled their own booking.
- The response showed `status=cancelled`, a `cancelled_at` timestamp, and no `meeting_url`. The tutoring session remained scheduled.
- The booking remained in the student's history without a meeting URL.
- The session reappeared in the available sessions list.

These outcomes were reported by the user, not independently observed by Codex. No HTTP status is inferred, and no personal details, token values, or meeting URL values are recorded.

**Remaining manual Insomnia checks:** repeat cancellation and confirm the same booking/timestamps; actually book the freed session again; test other/missing IDs (404), lost university eligibility, and a past session. These are pending reference expectations, not confirmed results. Do not share JWTs, private meeting links, or personal details.

#### Tutor cancellation: cancel the session and all confirmed bookings together

POST `/api/tutoring/sessions/<session_id>/cancel/` accepts a JSON `reason` string. [CancelSessionView](../backend/tutoring/session_views.py) uses existing database-backed JWT authentication and `IsAuthenticated`, without the university eligibility permission. Both service lookups require `tutor=request.user`: missing and other tutors' sessions return the same 404, including when no reason was supplied. Only POST is allowed; responses use `Cache-Control: no-store`.

For the initial cancellation, the reason must be a nonblank string (stored with surrounding whitespace removed), and server time must be strictly before `start_at`. Missing/blank reasons and requests at or after the start return 400 without changing the session or booking. Changed university eligibility, inactive courses, or revoked course approval do not block an authenticated owner. The normal JWT account checks still apply.

[cancel_tutoring_session()](../backend/tutoring/sessions.py) runs in one `transaction.atomic()` block. It locks the course first, then the tutor and currently confirmed students' user rows in ascending ID order, then the owned session, then confirmed booking rows in ID order. All booking creation/cancellation paths acquire that same course lock before changing a place, so the confirmed-student list is stable while these locks are acquired. Availability is rechecked by booking creation after waiting. If booking wins first, tutor cancellation cancels the saved booking; if cancellation wins first, booking creation sees the cancelled session and rejects it. Neither ordering leaves a confirmed booking on a cancelled session.

The service stores session `status=cancelled`, `cancellation_reason`, and server `cancelled_at`; every confirmed booking, including all four in a full group, becomes cancelled with the same cancellation time in that transaction. Earlier cancelled bookings are untouched, including their original cancellation/update timestamps. Django's `save(update_fields=...)` writes only the listed fields; including `updated_at` allows its inherited `auto_now` behavior to record the transition. A transaction failure rolls back the session and all booking writes together.

A repeat owner request returns 200 with the saved owner response before checking reason or cutoff. It does not replace the reason or write new timestamps, even after the scheduled start. Owner responses and `/sessions/mine/` expose the saved cancellation fields and retain the tutor's meeting URL. The student's booking stays in `/bookings/mine/` without `meeting_url`. The cancelled session stays out of browsing and cannot be booked again; student cancellation alone instead leaves a session scheduled and can free its place. Session admin remains read-only.

[Migration 0004](../backend/tutoring/migrations/0004_tutoringsession_cancellation_reason_and_more.py) adds a blank-default text reason and nullable cancellation timestamp, preserving existing records. It depends on `tutoring.0003_booking`. At the implementation checkpoint, development application was pending; Codex applied it only to the separate test database. Local migration application was not separately reported with the manual results below.

**User-confirmed local tutor cancellation results:**

- A request without a reason was rejected.
- The tutor cancelled session 1 with a reason, which was saved along with the cancellation timestamp.
- Confirmed booking 2 was cancelled at the same time and stayed in the student's history without a meeting URL.
- Previously cancelled booking 1 kept its original timestamp.
- GET `/api/tutoring/sessions/` returned `[]` after cancellation.

These outcomes were reported by the user, not independently observed by Codex. No HTTP statuses are inferred, and no personal details, credentials, token values, or meeting URL values are recorded.

**Remaining manual Insomnia checks:** repeat with no reason and with a different reason to confirm unchanged reason/timestamps; cancel without a confirmed booking; inspect tutor history; attempt to book a cancelled session; test another tutor's/missing ID, whitespace-only reason, start-time cutoff, and changed university eligibility/approval. These are pending expectations, not confirmed manual outcomes. Notifications and frontend behavior remain unimplemented.

## 10. Automated tests and manual Insomnia checks

The backend tests serve different purposes from clicking through a local API client:

| Evidence | What it establishes | What it does not establish |
| --- | --- | --- |
| Automated tests | Repeatable expected behavior and failure cases in isolated fixtures. | Real inbox delivery, every deployment setting, or complete package compatibility. |
| Django system check | Framework configuration consistency. | Full endpoint behavior or whether every development migration has been applied. |
| Migration plan | Operations needed for the database inspected at that moment. | Successful application of those operations. |
| Manual Insomnia run | The tested request/cookie flow works in that local environment. | Untested cases or a substitute for regression/security tests. |

[accounts/tests.py](../backend/accounts/tests.py) tests user creation/authentication, registration, signing, verification, and email callbacks. [accounts/tests_jwt.py](../backend/accounts/tests_jwt.py) tests JWT endpoints, eligibility rechecks, token reuse/revocation, cookie flags, method restrictions, and CSRF. [universities/tests.py](../backend/universities/tests.py) tests relationships, defaults, normalization, exact-domain matching, database constraints, and admin restrictions. [universities/tests_api.py](../backend/universities/tests_api.py) adds authenticated submission/retrieval, ownership isolation, strict declarations, field-injection rejection, server timestamps, and uniqueness-race coverage. The race tests insert a competing row after model validation and let the real database constraint fail during save; a subsequent query checks that the surrounding transaction is still usable.

The inherited Django `TestCase` and DRF `APITestCase` provide database isolation, assertions, and HTTP clients. The test runner creates a **separate test database**, applies migrations there, and destroys it afterward. Applying migrations there does not apply them to the normal development database. PostgreSQL must be reachable and the configured database account must be able to create that test database.

Relevant reference commands, from `backend/`:

```powershell
pipenv run python manage.py test accounts universities
pipenv run python manage.py check
pipenv run python manage.py makemigrations --check --dry-run
pipenv run python manage.py migrate --plan
```

The email tests use an in-memory outbox. `captureOnCommitCallbacks(execute=True)` captures and runs callbacks because ordinary `TestCase` transaction isolation would otherwise prevent a normal commit during the test. Signing-expiration tests mock time instead of sleeping. `refresh_from_db()` reloads rows so assertions check persisted state, not a stale Python object. `transaction.atomic()` lets a test expect a database integrity error without leaving the outer test transaction unusable.

The JWT test client explicitly enables CSRF enforcement:

```python
self.client = APIClient(enforce_csrf_checks=True)
```

This matters because test clients normally relax CSRF checks. These tests show that missing cookies/headers, invalid headers, and untrusted origins fail, while valid CSRF succeeds for all three cookie POST actions.

The original model/admin combined run passed 88 tests on November 4, followed by a 15-test universities rerun after a validation-message adjustment. Membership submission/retrieval passed 104 tests, and university-email verification passed 125 tests. The courses/tutor-applications implementation passed **all 157 backend tests** in 87.032 seconds (the existing 125 plus 32 tutoring tests), followed by a passing system check and a no-changes migration-drift check. The separate test database was destroyed afterward. [tutoring/tests.py](../backend/tutoring/tests.py) covers model constraints, current eligibility, field injection, ownership, duplicates, admin permissions/reviewer/time, stale eligibility, and two concurrent submissions using separate connections: one 201, one controlled 400, one saved row. [tests_verification.py](../backend/universities/tests_verification.py) uses Django's in-memory email backend, mocks time for expiry, clears test throttle cache state, and checks concurrent verification. These are automated results, distinct from the specific user-confirmed migration/course setup and application submission/approval/retrieval described above. Manual course-list testing and other unconfirmed checks remain pending.

For session creation/browsing, the final complete backend run passed **189 tests in 117.663 seconds**, including 32 new [session tests](../backend/tutoring/tests_sessions.py). Django's system check passed and the migration-drift check reported no changes. Tests used a separate PostgreSQL database, which was destroyed afterward. Initial database connection timeouts prevented the first test attempt and migration-plan inspection; after the user reported the service healthy, the retry succeeded. A process-local five-second connection timeout bounded those waits without changing persistent database settings.

Session tests exercise JWT/ownership rules, current eligibility and approvals, inactive institutions/domains/courses, timezone-aware input, future start, inclusive 30/90-minute duration, Meet URL structure, overlaps, gaps immediately below/exactly at 15 minutes, cancelled/history behavior, cross-university browsing and exact filters, private-link separation, read-only admin, and database constraints. Two separate-connection concurrency cases (same course and different courses for one tutor) each produced one 201, one 400, and one stored session. A query-count test confirms browsing 11 rows uses the same number of queries as browsing one. PostgreSQL query compilation and a small offline URL validation smoke check also passed. These automated results are separate from the user-confirmed manual session results above; other manual checks remain pending.

The booking implementation passed **all 215 backend tests in 82.532 seconds**, including 26 new [booking tests](../backend/tutoring/tests_bookings.py). Django's system check and migration-drift check passed, and the separate PostgreSQL test database was destroyed afterward. Coverage includes cross-university booking, ownership/authentication, current student/tutor eligibility, exact-course approval, self/filled/past/cancelled rejection, overlap and exact 15-minute boundaries, student/tutor schedule conflicts in both directions, history/link privacy, partial unique constraints, race-error rollback, and read-only admin. Booking history with six rows uses the same query count as one row. All three required independent-connection races produced exactly one 201 and one controlled 400, with one successful commitment: competing students for one place, one student's conflicting bookings on different courses, and booking versus tutoring creation for the same person. These are automated results, distinct from the specifically user-confirmed manual booking results above; other manual checks remain pending.

Student cancellation passed **all 225 backend tests in 38.654 seconds**, including 10 new cancellation tests in the same booking test module. The separate PostgreSQL test database was destroyed afterward. System checks found no issues and migration drift reported no changes. Tests cover owner-only/missing lookup, JWT/method restrictions, server timestamps, exact repeat responses with preserved timestamps, lost/deleted membership, past sessions, inactive course/revoked approval, link removal, reappearing availability, and rebooking with retained history. Concurrent repeats both return 200 with the same cancellation data; cancellation racing with a new booking preserves the old cancelled record and at most one confirmed place, with a successful later retry if needed. The specific manual cancellation outcomes above are user-confirmed; the remaining manual checks are still pending.

Tutor session cancellation passed **all 235 backend tests in 88.625 seconds**, including 10 new [cancellation tests](../backend/tutoring/tests_session_cancellation.py); those 10 also passed separately in 1.731 seconds. The PostgreSQL test database was created/destroyed separately. Coverage includes cancellation with/without booking, retained earlier cancelled timestamps, ownership/authentication/method restrictions, invalid reasons, strict start-time cutoff, lost eligibility/revoked approval, owner/student history, student meeting-link removal, retries after start, concurrent repeats, and booking racing with tutor cancellation. The race accepts either a booking created before cancellation or a controlled rejection after cancellation, and asserts there is no confirmed booking on the cancelled session. Django's system check found no issues; migration drift reported no changes. At the implementation checkpoint, `migrate --plan` listed only migration 0004; its reviewed SQL adds the two cancellation fields. The specific local tutor cancellation outcomes above are now user-confirmed; remaining manual checks are pending, and local migration application was not separately reported.

Tutor session creation limits passed **all 247 backend tests in 109.665 seconds**. The 12 new [limit tests](../backend/tutoring/tests_session_limits.py) also passed separately in 6.984 seconds. Coverage includes both limits across courses, separate tutor counts, start-time attribution, New York versus UTC dates, midnight/Monday boundaries, spring/fall daylight-saving changes, and tutor cancellation freeing daily/weekly capacity. Each independent-connection last-slot race across different courses returned one 201 and one clear 400, leaving exactly 2 daily or 6 weekly scheduled sessions; candidate times did not conflict. The existing 15-minute boundary test now checks each valid direction independently so its third accumulated session does not hit the new daily cap. The initial full-suite run exposed that old test setup; the final run passed after the adjustment. Django's system check found no issues, migration drift reported no changes, and the separate PostgreSQL test database was destroyed afterward. Existing negative naive-datetime validation tests emitted RuntimeWarnings without failures. No new migration or development data changes were needed. Manual limit checks remain pending; earlier user-confirmed cancellation outcomes are preserved.

Group support previously passed **all 264 backend tests in 120.573 seconds**, including 17 new [group tests](../backend/tutoring/tests_groups.py); the 17 also passed separately in 15.236 seconds. Tests cover default/explicit types, fixed capacities, invalid inputs and database type validation, one-on-one capacity, four-seat browsing/booking, duplicate student prevention, cancellation reopening exactly one seat, tutor cancellation of all confirmed bookings, atomic rollback on a simulated booking-update failure, history/link privacy, current eligibility/approval, cross-university students, scheduling conflicts, both creation limits, and fixed browse query counts. The PostgreSQL last-seat race with three confirmed bookings returned exactly one 201 and one controlled 400, leaving four confirmed bookings. Booking racing with group cancellation left no confirmed booking on a cancelled session. The legacy migration test retained the existing booking and assigned one-on-one/one-seat behavior. Django's system check found no issues; migration drift reported no changes; the reviewed development plan listed only 0005 at that checkpoint. The separate test database was created/destroyed, and development migrations/data were not changed during implementation. Existing negative naive-datetime validation tests emitted RuntimeWarnings without failures. These are automated results, distinct from the user-confirmed Insomnia outcomes above. Manually filling all four seats/rejecting a fifth student and cancelling a group with multiple confirmed students remain pending.

The group booking cutoff previously passed **all 149 tutoring tests in 65.989 seconds**; its 10 focused [booking-window tests](../backend/tutoring/tests_booking_window.py) also passed separately in 6.451 seconds. This run covered the tutoring app and does not replace the earlier full-backend 264-test checkpoint. Focused cases include booking/browsing before and at start, during the window, one microsecond before cutoff, exactly at cutoff and afterward, unchanged one-on-one closure, simulated lock waiting across cutoff, filled/cancelled groups, the late join's remaining interval, both student-booking and own-teaching conflicts, exact/short 15-minute gaps before and after attendance, and continued eligible participant meeting access/history after closing. Django's system check found no issues, migration drift reported no changes, and the separate PostgreSQL test database was destroyed afterward. Existing negative naive-datetime tests emitted RuntimeWarnings without failures. No models, development migrations, or development records changed during implementation. These automated results include rejection of a new booking at the exact cutoff and are distinct from the user-confirmed late booking, closed-window browsing, and continued meeting access above. Remaining manual cutoff and multi-student checks are still pending.

### User-confirmed browser results: group bookings, history and session cards

The user confirmed these browser results, separately from the automated test checkpoints above:

- Group attendance and ratings worked independently per student booking.
- Tutor cancellation cancelled both students' group bookings and removed both students' meeting links.
- Sessions with a confirmed booking disappeared from Find a Tutor for the booked student while remaining available to other students when seats were open.
- Student cancellation restored the session when it was still bookable.
- At the scheduled end, Cancel booking and Join meeting disappeared. Booking history, attendance and eligible ratings remained available.
- Tutor names, session-card layout, rating summaries and keyboard star selection passed the browser checks.

These results supersede earlier pending notes for those specific checks, including group cancellation with multiple confirmed students and independent group attendance/ratings. They do not confirm filling all four seats/rejecting a fifth student or other unreported rejection cases. Desktop/mobile presentation in both themes is separately user-confirmed in the cleanup entry below. Existing Insomnia notes and automated results remain historical evidence; no additional HTTP statuses are inferred.

### Subsequent UI cleanup: user-verified

The later frontend-only cleanup centralizes coordinated purple light/dark colors for surfaces, text, borders, buttons, statuses, stars and focus indicators in [theme.css](../frontend/src/theme.css). [index.css](../frontend/src/index.css) loads the locally bundled Inter variable font with a system fallback and shared typography sizes. Navigation and live cards distinguish headings, tutor names, times and supporting details through size, weight and spacing. Theme selection, saved preference and initial-page theme colors remain supported. The purple hero/search layout, routes and booking/attendance/rating behavior are preserved.

[BookingRating.jsx](../frontend/src/components/BookingRating.jsx) uses five labelled native radio inputs in a compact star row. All stars begin empty; selecting a value fills stars through that value and displays text such as **4 out of 5**. Tab/arrow-key selection and visible focus remain supported, with **Submit rating** as a separate action. A saved rating uses a simple read-only star and numeric value. The user has now verified this compact star-rating input in the browser, in addition to the earlier keyboard/card checks.

At this cleanup checkpoint, **240 frontend tests passed**; the production build, changed-file lint and `git diff --check` also passed. [themeContrast.test.js](../frontend/src/utils/themeContrast.test.js) checks shared-token pairs in both themes: 4.5:1 for tested text/button/status colors and 3:1 for tested stars/controls/focus. Those checks do not replace visual review or a full accessibility audit. **User-confirmed visual verification:** the palette, Inter typography, compact star-rating input, and light/dark presentation on desktop and mobile passed the browser review. This supersedes the implementation-time pending visual checks and remains separate from the automated results. No application tests were rerun for this documentation-only update.

### Manual local flow in Insomnia

Use one consistent host, such as `http://127.0.0.1:8000`, and keep Insomnia's cookie jar enabled. Do not mix that hostname with `localhost`, because host-only cookies are scoped to the host that set them. Enter private input locally; never publish request exports, cookie jars, server console messages, or token values.

1. Register an unused approved school-email account through `POST /api/accounts/student-register/`, with authentication None, a UUID `Idempotency-Key`, university ID, names, matching passwords, and both eligibility confirmations explicitly true. Expect 201 with pending account/membership and the email-delivery result. This creates real development data.
2. Open the verification link privately and confirm in React, or submit its token to `POST /api/accounts/verify-student-email/`. Expect 200 and both email flags verified; the account is still not logged in. `/api/accounts/verify-email/` remains only for existing account-only tokens.
3. `GET /api/accounts/csrf/` with authentication None. Keep its cookie and use the returned `csrfToken` as the `X-CSRFToken` header.
4. `POST /api/accounts/login/` with JSON credentials entered locally, authentication None, the cookie jar, and that CSRF header. Expect access/user JSON and a refresh cookie.
5. Fetch `/csrf/` again after successful login, because login rotates the secret. Use this fresh header for later cookie actions.
6. `GET /api/accounts/me/` using the access value in Insomnia's Bearer authentication control. Expect exactly the five public user fields.
7. `POST /api/accounts/refresh/` with authentication None, an empty JSON body, the cookie jar, and valid `X-CSRFToken`. Expect access JSON and automatic replacement of the refresh cookie. Use the new access value for later protected requests.
8. `POST /api/accounts/logout/` with authentication None, the cookie jar, and valid CSRF. Expect 204 and cookie removal. Refresh afterward should fail; an existing access token can still work until expiry while the account remains eligible.
9. As a separate security check, missing/invalid CSRF should yield 403 for login, refresh, and logout—even without a logged-in user. Restore valid CSRF afterward. Invalid access authentication for `/me/` should yield 401.

The recorded user confirmations are narrower than that complete checklist: registration through automatic console email to successful verification was confirmed November 3. On November 4, `/me/` returned the correct authenticated user, refresh returned 200, logout returned 204, and refresh after logout returned the controlled error; its HTTP status was not reported. The user also confirmed adding WPU and `student.wpunj.edu` through admin.

On November 6, the user confirmed these manual membership results:

- Membership POST returned **201**.
- Membership GET returned the **same saved record**.
- Both eligibility confirmations were **true**.
- University email remained **unverified**, with `verified_at` **null**.
- An expired access token was rejected; retrieval succeeded after obtaining a fresh access token. The rejection's HTTP status was not reported.

The user subsequently confirmed these manual university-email verification results:

- University-email verification returned the success message.
- Membership GET showed `email_verified=True` and `verified_at` populated.
- Reusing the token after renewing authentication returned "Invalid or expired university email verification token."

HTTP statuses were not explicitly reported for these three checks; none are claimed. The earlier unverified membership result above describes the state before successful verification. These are user-reported results, not checks independently observed by Codex. No personal email addresses, credentials, or token values are included. Other manual membership and verification failure checks remain pending.

### Manual university-email verification checklist in Insomnia

This is the reference checklist. Expected HTTP statuses below describe implementation behavior, not unreported manual results. Only the specific outcomes confirmed above are marked complete.

1. Use the existing owner's valid access JWT as Bearer authentication. The saved membership must be unverified and have both declarations true, with an active university and exact approved active domain.
2. POST an empty JSON object to `/api/universities/membership/send-verification/`. Expect 200 and a simple success message. Privately inspect the Django terminal message; its recipient must be the saved university email. No token should appear in the API response.
3. POST JSON with the private value in the `token` field to `/api/universities/membership/verify-email/`, with the same owner's Bearer authentication. Preserve the value exactly. Expect 200 and a simple success message.
4. GET `/api/universities/membership/` to confirm university `email_verified=true` and a non-null `verified_at`. GET `/api/accounts/me/` to confirm login-email verification has not changed.
5. Reuse the value or try sending after verification: expect 400. Verify invalid/tampered/whitespace values and a registration-purpose value fail consistently. Use a different eligible authenticated owner to check ownership rejection; missing/invalid access authentication should fail with 401. Obtain a fresh access JWT through the existing flow if needed.
6. With a separate eligible unverified test membership, repeated sends beyond 3/hour and verification attempts beyond 20/hour should return 429. Respect the retry interval; do not disable throttling for manual testing.

Checklist items not specifically confirmed above remain pending. Keep console output, recipient addresses, cookie jars, credentials, and signed values private. Real inbox delivery, frontend links, email-change flows, and membership edit/delete operations remain future work.

### Attendance confirmation after a session

Each [Booking](../backend/tutoring/models.py) now stores `student_attendance_confirmed_at` and `tutor_attendance_confirmed_at`, both nullable. These are separate acknowledgements for that booking, so group participants are independent. The `attendance_confirmed` property is true only when both timestamps exist; no extra status column or review is created. Migration `tutoring.0006_booking_student_attendance_confirmed_at_and_more` adds the fields, leaving existing bookings unconfirmed. Development application is pending.

An authenticated participant sends `{}` to `POST /api/tutoring/bookings/<booking_id>/confirm-attendance/`. [attendance.py](../backend/tutoring/attendance.py) scopes the lookup to the booked student or session tutor and derives which field they may set. It checks that the booking remains confirmed, the session is not cancelled, and server time is at or beyond `end_at`. University eligibility is not re-required for this historical acknowledgement; the existing JWT authentication still checks account validity.

The write runs in `transaction.atomic()` and locks the course, participant users in ID order, session, then booking. `select_for_update()` is Django's query method for holding row locks until transaction completion. Rechecking under these locks coordinates with cancellation/booking writes. A field is saved only when still null, preserving its first timestamp on repeated or concurrent requests. Both confirmations can arrive in either order without overwriting each other.

[attendance_serializers.py](../backend/tutoring/attendance_serializers.py) exposes the timestamps, combined boolean and caller-specific `can_confirm_attendance`. The student's booking history includes only their bookings. The tutor's session history prefetches bookings with their students and returns a private list of booking IDs, student IDs/names, statuses and confirmation data. `prefetch_related()` loads the related bookings as one additional query rather than querying separately for every session; `select_related()` joins student/session data for those bookings. Other session serializers do not include this attendee list.

React's [MyBookings.jsx](../frontend/src/components/MyBookings.jsx) and [TutorSessions.jsx](../frontend/src/components/TutorSessions.jsx) reuse the history client and [AttendanceConfirmation.jsx](../frontend/src/components/AttendanceConfirmation.jsx). A server-approved action sends an empty POST, then reloads history. Buttons are blocked during writes; failures do not invent timestamps, and account changes abort/ignore stale work. The server permission flag avoids trusting browser time. A page open across the end time needs a history refresh to obtain the new permission. Cancellation history and meeting-link rules remain unchanged; timestamps remain audit history even if a booking is cancelled later.

Automated coverage includes both orders, idempotent repeats, wrong users, early/cancelled rejection, private group records and concurrent confirmations. The user confirmed attendance for TEST101 session 8, booking 6 and independent group attendance/ratings as recorded above; other unreported manual checks remain pending. Steps are recorded in [backend-handoff.md](../frontend/docs/backend-handoff.md). Reviews were not implemented by the attendance change; star ratings are described below.

### Student star ratings

Each booking can now hold `rating` (an integer from 1 to 5) and `rated_at` (server time), initially null. A separate review model is unnecessary for this first version: the booking already identifies the student, session and tutor. Migration `tutoring.0007_booking_rated_at_booking_rating_and_more` adds these nullable columns, a database range check, and a conditional unique constraint on `(student, session)` where `rating` is not null. The last constraint matters even if a student has several historical booking records for one session: only one may carry their rating. Development application of migration 0007 remains pending.

The student's [MyBookings.jsx](../frontend/src/components/MyBookings.jsx) renders [BookingRating.jsx](../frontend/src/components/BookingRating.jsx) when the history response says `can_rate: true`. The form asks for stars only. [tutoringApi.js](../frontend/src/services/tutoringApi.js) sends `{"rating": 4}` to `POST /api/tutoring/bookings/<booking_id>/rating/`, using the existing access-token handling. The view validates that exact payload and calls [submit_rating()](../backend/tutoring/ratings.py). It looks up the booking by both ID and authenticated student; knowing another booking ID does not grant permission.

The server requires a confirmed booking, a session that is not cancelled and whose `end_at` has passed, and both attendance timestamps on that booking. Each group participant qualifies independently. These historical rules do not depend on today's university membership or course approval; normal JWT account checks still apply. The transaction locks course, users in sorted ID order, session, then booking, matching existing attendance/booking/cancellation writes. It rechecks rules under the locks and saves the first rating. An inner `transaction.atomic()` provides a savepoint: catching `IntegrityError` outside that inner block lets Django roll back the failed save before returning a controlled duplicate error. The database unique constraint is the final safeguard, and repeat submissions never overwrite feedback.

`GET /api/tutoring/bookings/mine/` includes `rating`, `rated_at`, and `can_rate`. React displays a saved rating only after Django confirms it and reloads history; browser refresh reads it again. A failed submission retains the selected value, and writes block other actions until complete. Account changes clear state and ignore stale replies. Cancelled records keep any rating submitted earlier. Rating edits, deletion, text reviews and moderation remain future work.

[with_tutor_ratings()](../backend/tutoring/ratings.py) annotates available sessions with `tutor_rating_average` and `tutor_rating_count`. Django's `Avg` and `Count` calculate across all of the tutor's saved ratings. `OuterRef("tutor_id")` connects each aggregate subquery to the session's tutor, so adding ratings does not multiply the outer query's booking/seat counts or cause a lookup for every result. React groups sessions by tutor ID and displays that server average to one decimal and its count. A known zero count displays **No ratings yet.** Search affects which sessions are shown, not the tutor's rating aggregate. Only these aggregate fields are public to authenticated discovery; individual student ratings are not added to tutor cards.

Actual checks at the ratings implementation checkpoint: full backend suite 334 passed; final focused ratings suite 12 passed (one additional case added after the full run); frontend 231 passed. Build, Django system and migration-drift checks, and `git diff --check` passed. Lint had the same three pre-existing errors and three warnings, with no new findings. Tests cover ownership, eligibility, end-time boundary, duplicates, PostgreSQL constraints/concurrency, independent group bookings, aggregation, API contracts, saved UI state and stale responses. Subsequent user-confirmed browser results include the TEST101 session 8, booking 6 rating persisting after refresh, Find a Tutor showing the updated tutor average/count, and independent group attendance/ratings as recorded above. [The handoff](../frontend/docs/backend-handoff.md) preserves the attendance and tutor Join meeting results and remaining checks. The subsequent palette, Inter typography, compact star-rating input, and light/dark desktop/mobile presentation are now user-verified as recorded above.

When extending this project, trace a feature through its URL, view, serializer, model/manager, database constraint, and test. That makes it easier to see which layer enforces a rule—and which planned rule has not yet been connected.


### Live Courses and signup retirement checkpoint

React [BrowseCourses.jsx](../frontend/src/components/BrowseCourses.jsx) now uses [tutoringApi.js](../frontend/src/services/tutoringApi.js) to fetch the active course catalog, not the session list. [courseDirectory.js](../frontend/src/services/courseDirectory.js) scopes loading/error/results to the account and ignores aborted or stale reads. The shared auth client supplies/refreshes the access token. Courses requires login-email-verified authentication; it does not impose university membership eligibility. Name/code search trims whitespace and ignores case, while the university filter uses real IDs. Because no tutor/session join is used, an active course still appears without a bookable tutor.

The [Header](../frontend/src/components/Header.jsx) now applies the shared secondary action from [buttons.css](../frontend/src/buttons.css) to Sign out, retaining its original auth flow. Shared light/dark tokens supply hover, text/border and focus colors; the button is full-width and disabled during submission. Live desktop/mobile checks for this update remain pending.

At this checkpoint, the focused backend suite passed **115 tests**, the full backend suite **342 tests** on the separate test database, frontend **251 tests**, the production build, `git diff --check` and Django system/migration-drift checks passed. New tests establish the retired registration route's 404, one combined-verification message and both saved flags from its link, existing account-only verification/login, and course visibility without sessions. Existing combined-signup tests still cover replay, invalid/expired/reused tokens, rollback and resend. Changed-file lint reports only two existing App warnings; full lint retains three existing errors and three warnings. No migration is needed. These automated results do not claim live browser or inbox verification; follow the pending checklist in [backend-handoff.md](../frontend/docs/backend-handoff.md).


### Join clicks and attendance

The existing Join meeting action now posts an empty object to
`/api/tutoring/bookings/<id>/join/` for a student, or
`/api/tutoring/sessions/<id>/join/` for the tutor. Django rechecks ownership,
current eligibility/approval, scheduled status, and `start_at <= now < end_at`
before recording the first click and returning the meeting URL. The tutor cannot
join an expired unbooked session. The service follows the existing course, sorted
user rows, session, then booking lock order; repeated/concurrent clicks retain
the first timestamp.

`TutoringSession.tutor_join_clicked_at` records the tutor's session-level click.
`Booking.student_join_clicked_at` records each student's click independently.
Private booking history and the tutor-only roster expose both timestamps and
`both_join_clicked`; the cards display **Both clicked Join** when both exist.
A group student's booking can therefore remain one-sided while another is complete.
A student booking after the tutor joins uses that same tutor timestamp.

React records the click through its account-scoped API client before navigating
the reserved meeting tab, reloads history, and ignores late results after an
account switch. These are click records, not evidence of attendance in Google
Meet. Attendance confirmation is a separate action: both participants can confirm
as soon as that booking has both recorded Join clicks, or after the session ends
even without click records. Each group student's booking unlocks independently.
Only after both attendance confirmations can the student rate, including early
confirmation during the session. Cancellation, ownership, and one-rating rules
still apply. Opening a copied meeting URL outside StudyCircle cannot record a click.
Migration `tutoring.0010_join_clicks` is generated and reviewed, but development
application and live browser checks are pending. Existing rows start with null
click timestamps.

Automated checks for this change passed: 224 tutoring tests against the separate
PostgreSQL test database, 317 frontend tests, changed-file lint, production build,
Django system and migration-drift checks, and whitespace validation. Coverage
includes allowing the fourth daily/twelfth weekly session, rejecting the next,
concurrent last-slot requests, both Join orders, repeated/concurrent clicks,
per-student group state, and saved status after history reload. Browser checks
remain pending after applying the new migration locally.

The early-attendance follow-up passed 31 focused backend attendance, Join, and
rating tests and all 317 frontend tests, plus production build, changed-file
lint, Django system/migration-drift checks, and whitespace validation. History
reload tests cover each group's independent confirmation availability; repeated
confirmations preserve their first timestamps. This follow-up needs no new
migration. Live browser verification of early attendance and subsequent rating
remains pending.

# Deploying StudyCircle to Render and Vercel

This prepares hosting configuration; no hosting resources or production data were created.
The backend is Django/PostgreSQL and the frontend is Vite/React. Use a paid Render
web service and a persistent paid PostgreSQL database for the pilot. A Free web
service alternative is described below; it sleeps when idle and cannot use SMTP,
SSH/dashboard shell, or pre-deploy commands. Free PostgreSQL is time-limited and
is not a durable pilot database. See [Render Free limitations](https://render.com/docs/free).

## Backend service

Use repository root directory `backend`, Python runtime **3.13.5** (the Pipfile
version; set Render `PYTHON_VERSION=3.13.5`). Commands run from that directory:

| Render setting | Command |
| --- | --- |
| Build | `bash build.sh` |
| Start | `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` |
| Paid pre-deploy | `python manage.py migrate --noinput` |

`build.sh` installs Pipenv, synchronizes the committed lockfile into the runtime,
and runs `collectstatic --noinput`. Gunicorn runs on Linux; it cannot be launch-tested
on the Windows development machine. No migration runs in the build. Do not use
Django's development server in production. Gunicorn access logging is not enabled
by this command; do not add logging of credentials, request bodies, or verification URLs.

WhiteNoise sits immediately after SecurityMiddleware and serves the collected
`backend/staticfiles/` directory, including Django Admin CSS and JavaScript.
Production uses compressed, hashed manifest assets; generated static files are
ignored by Git. Open Admin directly at the Render service's `/admin/` URL.
See [Render's Django guide](https://render.com/docs/deploy-django) and
[WhiteNoise setup](https://whitenoise.readthedocs.io/en/stable/django.html).

Set these environment variables in Render, never in a committed `.env`:

| Name | Production configuration |
| --- | --- |
| `DJANGO_SECRET_KEY` | A new long random secret, stable across deploys |
| `DJANGO_DEBUG` | `false` |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated backend hostnames, without scheme/path; actual Render service hostname and any backend custom domain |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | Canonical Vercel/custom frontend HTTPS origin; comma-separated additional explicitly trusted origins if necessary |
| `DJANGO_TRUST_PROXY_HEADERS` | `true`; trust Render's overwritten `X-Forwarded-Proto`, not arbitrary direct clients |
| `DJANGO_SECURE_HSTS_SECONDS` | `3600` initially; increase after validating HTTPS |
| `FRONTEND_ORIGIN` | Canonical deployed frontend HTTPS origin, no path or trailing slash |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Render database name, username, password respectively |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Render internal database hostname and port, normally `5432` |
| `POSTGRES_SSLMODE` | `require` for encrypted Render connections; always `require` when using the external host |
| `EMAIL_BACKEND`, `DEFAULT_FROM_EMAIL`, `EMAIL_TIMEOUT` | Select a mail option below; timeout defaults to 10 seconds |
| `EMAIL_VERIFICATION_CONSOLE_COPY` | `false` |

Use Render's connection-detail fields, not the entire connection URL as the host.
Keep the database and web service in the same region and use the internal hostname
for the service. External management uses the external hostname instead. Local
PostgreSQL remains `127.0.0.1:5433`, with SSL mode `prefer` by default.
The app intentionally retains separate `POSTGRES_*` variables, not `DATABASE_URL`.

Optional assistant settings: `GROQ_API_KEY`, `ASSISTANT_PROVIDER=groq`,
`ASSISTANT_MODEL=openai/gpt-oss-20b`; the alternative uses `OPENAI_API_KEY` and
the provider/model described in [the assistant guide](studycircle-assistant.md).
No provider credentials belong in frontend `VITE_*` variables.

Production redirects HTTP to HTTPS and enables secure Django session and CSRF
cookies. The existing refresh cookie remains HttpOnly, host-only, SameSite=Lax,
Secure outside DEBUG, with path `/api/accounts/`; logout/deletion use the matching
path and domain. Local HTTP and the existing Vite development proxy still work.
HSTS subdomain inclusion and preload deliberately remain disabled until domain
ownership and HTTPS coverage are reviewed. `check --deploy` reports W005/W021
for these choices; they are not silently suppressed.

## Frontend service and API proxy

On Vercel, select root `frontend`, install `npm ci`, build `npm run build`, output
`dist`. Before deployment, replace **REPLACE-WITH-RENDER-SERVICE** in
`frontend/vercel.json` with the real Render service hostname. This placeholder
is intentionally not a working backend URL.

The first rewrite forwards `/api/:path*` to the backend's `/api/:path*`, retaining
the API prefix. The SPA fallback excludes API paths and asset/file paths, so
`/verify-student-email`, `/reset-password`, and other client routes load directly
without swallowing API errors or missing static files. Existing assets are served
by Vercel. React uses relative `/api/...` requests: no separate frontend API origin
or CORS change is required. Browser cookies belong to the frontend origin through
this proxy; keep API calls same-origin. Do not set a cookie Domain to the Render host.

Django sends `Cache-Control: no-store`, `CDN-Cache-Control: no-store`, and
`Vercel-CDN-Cache-Control: no-store` on all API responses, including errors.
The Vercel API route additionally opts out of rewrite caching. Static frontend
assets retain normal caching. Validate headers on the actual proxy after launch;
see [Vercel rewrites](https://vercel.com/docs/routing/rewrites) and
[external-origin caching](https://vercel.com/changelog/vercels-cdn-now-respects-cache-control-headers-from-external-origins-by-default).

Add only known frontend origins to CSRF trust. Preview deployments are not
automatically trusted. Inspect the deployed proxy's Host behavior if Django rejects
it; add the exact known frontend hostname to allowed hosts only if the proxy sends
that Host. Do not enable wildcard hosts or turn off CSRF to fix deployment errors.

## Inbox delivery

Local behavior stays console email by default. `backend/.env.example` contains
placeholders for both transports. All existing Django email send paths use the
selected backend, including signup, resend, password reset, and cancellation.
Development-only verification mirroring still requires DEBUG and explicit
`EMAIL_VERIFICATION_CONSOLE_COPY=true`; keep it off on hosting.

**Paid Render / Gmail SMTP:** set `EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend`,
`EMAIL_HOST=smtp.gmail.com`, `EMAIL_PORT=587`, `EMAIL_USE_TLS=true`,
`EMAIL_USE_SSL=false`, `EMAIL_HOST_USER` to the sender account and
`EMAIL_HOST_PASSWORD` to its app password. Set `DEFAULT_FROM_EMAIL` to an authorized
sender. Gmail app passwords require an eligible account with two-step verification;
some managed accounts disallow them. See [Google app passwords](https://support.google.com/accounts/answer/185833).
Never use the normal Google password. SMTP ports are blocked on Render Free.

**Render Free / HTTPS mail:** select `EMAIL_BACKEND=config.email_backend.ResendEmailBackend`,
set `RESEND_API_KEY`, and set `DEFAULT_FROM_EMAIL` to a sender at a domain verified
with Resend. The backend sends individual plain-text messages via HTTPS with a
timeout, rejects redirects, and emits sanitized errors. It supports the current
app's messages, not attachments or HTML. Verify your domain, recipient restrictions,
provider quota and sender authorization before testing. See the
[Resend send-email API](https://resend.com/docs/api-reference/emails/send-email).

Neither option adds a durable queue or automatic retries. Existing send-path
failure handling remains in place; cancellation failures do not undo committed
cancellations. Inspect provider delivery events for bounces and rejected senders.
API acceptance alone does not establish inbox delivery.

Set `FRONTEND_ORIGIN` before sending any email. Signup/resend links open
`/verify-student-email?token=...` (24-hour signed token); reset links open
`/reset-password?uid=...&token=...` (one-hour single-use reset). Existing standalone
account/membership verification flows retain their token instructions. Do not
publish actual links or tokens in logs, screenshots, or test reports.

## First deploy and management commands

1. Create the database and configure the backend environment and chosen email
   transport. Reserve the canonical frontend URL and configure FRONTEND_ORIGIN
   and trusted CSRF origins. Replace the Vercel rewrite hostname once Render exists.
2. On **paid Render**, build and run the pre-deploy migration command above before
   the new app version goes live. In Render's service shell run
   `python manage.py showmigrations` to review the applied state.
3. In that shell run `python manage.py seed_courses`, then run it again to confirm
   it skips existing records. It creates the shared starter catalog and needs no
   WPU record; it preserves existing courses and linked data.
4. Run `python manage.py createsuperuser` interactively. Do not commit a bootstrap
   password or add a public setup endpoint.
5. Open Django Admin, add active universities and their exact approved student
   email domains (lowercase, no `@`). Courses are shared; verification still needs
   an active university/domain. Add only domains you intend to approve.
6. Deploy Vercel, then run the launch checklist below with disposable accounts.

Render [pre-deploy commands](https://render.com/docs/deploys#pre-deploy-command)
require a paid service. **For a Free web service**, run management from a trusted
local machine against the external Render database *before* deploying code that
requires those migrations. From `backend/`, provision a dedicated process environment
with the production `POSTGRES_*` values (external host and SSL `require`), production
Django variables, and `PIPENV_DONT_LOAD_ENV=1` so the local `.env` is not loaded.
Use a secret manager or private shell environment, not committed command files.
Restrict external database access to your machine's IP. Then run:

```text
pipenv sync
pipenv run python manage.py migrate --plan
pipenv run python manage.py migrate --noinput
pipenv run python manage.py seed_courses
pipenv run python manage.py seed_courses
pipenv run python manage.py createsuperuser
```

Double-check the selected host/database privately before mutation, and close that
shell afterwards so later local commands cannot target production accidentally.
This workflow does not require Free shell access, a one-off job, or migrations on
every web-worker startup. Back up an existing database before future migrations.

## Launch verification

- Load homepage, assets, verification/reset deep links and Admin CSS/JS over HTTPS.
  Check `/api/accounts/csrf/` returns JSON, never the SPA page.
- Sign in, navigate, reload, and confirm session restoration. Inspect secure,
  host-only refresh-cookie attributes and successful CSRF-protected refresh/logout.
  Check no-store API headers and that another account cannot see cached history.
- With a disposable approved-domain account, check signup and resend inbox delivery,
  deployed link origin, both verified flags, and expired/reused-token rejection.
- Request a password reset; verify the same request confirmation for unknown email,
  real inbox delivery, successful reset, link reuse rejection, old password rejection,
  and invalidation of old access/refresh credentials on another browser.
- Submit a tutor application, approve it in Admin, create a session, and book from
  another verified student. Check history, private meeting access and cancellation email.
- Delete a disposable account with its password and confirmation. Verify sign-out,
  rejected old credentials, released seats and affected-student cancellation email.
  Deletion removes dependent booking history; that email directs students to Find a Tutor.

## Local preparation results

Branch: `deployment-prep`, based on clean main `5cb9fb8`. Added Gunicorn 27.0.1 and
WhiteNoise 6.12.0; no existing locked dependency versions changed. No schema migration
was added, and no development migration or seed was applied by this work.

- Accounts plus deployment tests: 114 discovered, 113 passed, one optional browser
  test skipped; separate PostgreSQL test database.
- Frontend: 284 tests passed; production build passed. Test workers reported a
  shared Vite HMR-port warning without failures.
- Three additional Vercel configuration tests passed for rewrite ordering, deep
  links/static exclusions, and cache headers. These are local configuration tests,
  not a substitute for deploying to Vercel. Changed-file ESLint passed.
- Production-mode Django checks: no errors; deliberate HSTS W005/W021 warnings.
- Production `collectstatic`: 154 files copied, 444 post-processed; WhiteNoise
  served hashed Admin CSS and JavaScript successfully with DEBUG off.
- `pip check` passed; `makemigrations --check --dry-run` found no changes.
- `git diff --check` passed. All preparation changes remain unstaged/uncommitted.
- HTTPS email transport uses mocked responses in tests; real provider delivery,
  Linux Gunicorn startup, Vercel rewrite execution and real cookie restoration
  remain hosting checks. No actual hosting URLs or provider credentials were used.

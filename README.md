# Peer Tutoring

## Team

Divine Dickson-Uwakwe and John Sam-Bruce

## Purpose

Provide free peer tutoring through individual and group sessions.

## Planned stack

- Django REST Framework
- PostgreSQL
- React

## Repository structure

- `backend/`: Backend API and server-side implementation.
- `frontend/`: React user interface.
- `docs/`: Project requirements, database design, and supporting documentation.

## Engineering guide

Read the [Render and Vercel deployment guide](docs/deployment.md) for production configuration, email options, first-deploy commands, and launch checks.

Read the [engineering walkthrough](docs/engineering_walkthrough.md) for a beginner-friendly explanation of the implemented backend, frontend boundary, authentication flows, university models, and testing.

Read the [StudyCircle Assistant guide](docs/studycircle-assistant.md) for the signed-in chat drawer, request flow, provider setup, live session search, and verification checklist.

## Progress

Requirements and initial database design are completed; implementation setup is beginning.

## Local PostgreSQL

Run these commands from the project root with Docker Desktop's Linux engine running.
For a new checkout, copy `backend/.env.example` to `backend/.env` and replace the
secret placeholders with your own values. Keep `.env` private.

Validate the configuration without displaying its values, then start only PostgreSQL:

```powershell
docker compose --env-file backend/.env config --quiet
docker compose --env-file backend/.env up -d db
docker compose --env-file backend/.env ps db
```

PostgreSQL is available at `127.0.0.1:5433`. Wait for the service to report healthy.
If that port is occupied, resolve the conflict before starting this service.

Stop PostgreSQL while keeping its data:

```powershell
docker compose --env-file backend/.env stop db
```

Data persists in the named `postgres_data` volume. Removing this volume, including
with `docker compose down -v`, permanently deletes its database data. PostgreSQL's
initial database, user, and password settings apply when the volume is first initialized;
editing `.env` does not change credentials in an existing database.

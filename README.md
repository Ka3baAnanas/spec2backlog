# Spec2Backlog - functional specs -> validated backlog + test cases (EY Cortex AI)

Turn a client's functional specification (Word/PDF) into a validated backlog (epics, user stories,
acceptance criteria, test cases) with full traceability to the source text.

The product follows five steps, one screen per step, with two human checkpoints (context approval,
backlog approval). Every item stays traceable to its source section; details are on demand. Stubs are
honest: HTTP 501 and "Soon" in the UI, never fake results.

The source of truth for the product and architecture is [`docs/BLUEPRINT.md`](docs/BLUEPRINT.md).
See also [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Pipeline

```
uploaded -> parsed -> structured -> linked -> awaiting_context_approval
        -> generating -> generated -> in_review -> approved -> exported
        (+ failed with reason)
```

Parse, structure and link run automatically after upload (`prepare`). Generation only starts after the
human approves the context. Only sections whose role is `requirement` are generated; disabled links are
excluded from the prompt.

## Quick start

```bash
cp .env.example .env        # configure an admin email/password and provider keys; use fake for offline demo
make up                     # Postgres + Redis + Celery worker + Chroma + FastAPI (:8000/docs) + React (:5173)
make test                   # end-to-end test on samples/exemple_specifications.docx
```

On startup, the backend creates the initial Administrator account from `ADMIN_EMAIL` and
`ADMIN_PASSWORD` when both are set. The password must be non-empty and no longer than 128
characters. It is only used when that account is first created; changing the environment value
does not reset it.
To let Administrators create accounts by email, configure `MAIL_SERVICE_OWNER` and
`MAIL_SERVICE_PASSWORD` in `.env` with a Gmail address and its Google App Password. A random
temporary password is sent to the new account's email; account creation fails if email delivery
isn't configured or the message can't be sent.
Sign in with the Administrator email and password; the app detects the account role automatically.
Choose **Manage user accounts** to create accounts, change their user type, or delete accounts and
their associated data. Email addresses and passwords cannot be changed from this page.
Deleting a Product Owner also permanently removes their owned projects and associated project data;
Developer accounts remain, but lose access to those projects.

**Fake mode is explicit**: set `LLM_PROVIDER=fake` (and optionally `EMBEDDING_PROVIDER=fake`) for the
offline deterministic stub flow; content is clearly marked as demo. A configured real provider that is
unavailable never silently degrades to demo output: the run pauses, retries from saved traces, and only
publishes a backlog once generation and consolidation succeed. `/api/v1/settings/providers` reports the
active providers and whether they are fake.

## Local role demo (without Docker)

Use Python 3.11+ and Node.js. In the first terminal, install the backend and run it with local SQLite,
in-process jobs and fake providers:

```bash
cd backend
python -m pip install -e ".[dev]"
mkdir -p data
export DATABASE_URL=sqlite:///./data/dev.db
export UPLOADS_DIR=./data/uploads
export USE_CELERY=false
export LLM_PROVIDER=fake
export EMBEDDING_PROVIDER=fake
export CHROMA_HOST=
export AUTH_SESSION_SECRET=local-demo-session-secret-change-me
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

In a second terminal, start the frontend:

```bash
cd frontend
npm install
BACKEND_URL=http://127.0.0.1:8000 npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173` and sign in with the Administrator credentials from the root `.env`.
Use the Account menu’s **Manage user accounts** page to create Product Owner and Developer accounts.
Users sign in with their email and password; their role is determined by their account. Product
Owners can create and manage projects, then use **Manage developers and access** to select which
Developers may view each owned project. Keep the same backend environment variables when restarting
the server so local sessions and data remain consistent.

## Docs

- `docs/BLUEPRINT.md` - product blueprint (source of truth)
- `docs/ARCHITECTURE.md` - architecture, data model, API, repo map, roadmap, risks

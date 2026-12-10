# Spec2Backlog

Spec2Backlog turns a client's functional specification (DOCX or text-based PDF) into a structured,
reviewable backlog: epics, features, user stories, acceptance criteria, questions, and test cases.
Backlog items remain traceable to the source sections that produced them.

The application is a human-in-the-loop prototype. It prepares the specification automatically, but
waits for a Product Owner to approve the context before generation and to review the resulting
backlog before approval or export. Integrations that are not implemented return HTTP 501 and are
marked as unavailable in the UI rather than pretending to work.

## Architecture

### Docker Compose

```text
Browser
  |  React SPA; same-origin requests to /api/v1
  v
Nginx frontend (:5173 -> container :80)
  |-- serves the built UI and falls back to index.html for client routes
  |-- proxies /api/* ----------------------------+
                                                  v
                                             FastAPI (:8000)
                                          /       |       \
                                  PostgreSQL    Chroma    Redis broker
                                      ^                     |
                                      |                     v
                                      +---------------- Celery worker
                                                        |
                                                        +--> LLM / embedding providers

FastAPI sends new-account passwords through Gmail SMTP (smtp.gmail.com:587).
```

The backend enforces authentication and project permissions. The browser only calls the
same-origin `/api/v1` path; Nginx resolves the Docker-only hostname `backend`. PostgreSQL stores
canonical application records, Chroma stores the similarity index, Redis queues generation work,
and Celery executes it.

### Local development

```text
Browser -> Vite (:5173, HMR) -> FastAPI (:8000)
                                |-- SQLite
                                |-- in-process generation thread
                                |-- in-memory vector store
                                +-- optional external providers
```

The local configuration can replace the database, job runner, vector store, or AI providers without
changing application code.

| Component | Responsibility |
|---|---|
| React + TypeScript | Login, project workflows, account/access management, and live progress. TanStack Query fetches and invalidates server data. |
| Nginx | Serves the production UI, proxies `/api/` to `backend:8000`, and provides SPA fallback routing. |
| FastAPI | Authenticates users, authorizes project access, validates requests, and orchestrates pipeline stages. |
| PostgreSQL / SQLite | Stores users, projects, documents, sections, backlog, questions, traces, and events. |
| Redis + Celery | Executes asynchronous generation jobs in Compose; local development can use an in-process runner. |
| Chroma / in-memory vectors | Similarity index for section retrieval. |
| Provider adapters | Connect supported LLM and embedding providers, including explicit fake/demo providers. |
| Filesystem / Gmail SMTP | Stores uploaded documents and sends generated account passwords. |

## Requirements

### Docker Compose (recommended)

- Docker Engine/Desktop with the Docker Compose v2 plugin.
- Network access to pull container images and Node/Python dependencies on the first build.
- An LLM provider key for real generation, or use the explicit fake provider for an offline demo.
- A Google App Password and outbound SMTP access on port 587 if administrators need to email new
  account credentials.

### Local development

- Python 3.11 or newer.
- Node.js 22 or newer and npm.
- PostgreSQL/Redis/Chroma are not required for the local demo; it uses SQLite, in-process jobs, and
  in-memory vectors.

## Run the full stack with Docker Compose

From the repository root, copy the examples if the local files do not already exist:

```bash
cp -n backend/.env.example backend/.env
cp -n frontend/.env.example frontend/.env
```

Edit `backend/.env` before starting:

1. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` for the first Administrator account.
2. For a demo without AI credentials, set `LLM_PROVIDER=fake` and `EMBEDDING_PROVIDER=fake`.
   Fake output is deterministic demo content, not real AI-generated analysis.
3. Configure `MAIL_SERVICE_OWNER` and `MAIL_SERVICE_PASSWORD` if Administrators will create user
   accounts. Use a Google App Password, not a regular Gmail password. The backend sends email via
   Gmail SMTP and needs outbound TCP port 587.
4. For real generation, select a provider and set its API key and model in `backend/.env`; see
   [Configuration](#configuration).

Start in the foreground and follow logs:

```bash
docker compose up --build
```

Or start in the background:

```bash
docker compose up --build --detach
docker compose ps
docker compose logs -f backend frontend celery-worker
```

Open:

- Frontend: <http://localhost:5173>
- FastAPI interactive API docs: <http://localhost:8000/docs>
- Backend health endpoint: <http://localhost:8000/api/v1/health>

The initial Administrator is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` on first startup when
both are set. Changing `ADMIN_PASSWORD` later does not reset an existing account.

Administrators can create Product Owner and Developer accounts from **Manage user accounts**.
Account creation generates a password and emails it to the new user; if email is not configured or
cannot be delivered, account creation fails. Administrators can change an account's user type or
delete it, but cannot edit its email or password. Product Owners create projects and assign
Developers to them. Developers can see only projects they have been assigned.

### Compose services and common commands

| Service | Purpose | Local address / storage |
|---|---|---|
| `frontend` | Multi-stage Node build served by Nginx; proxies `/api/` to `backend` | `http://localhost:5173` |
| `backend` | FastAPI API; source is mounted for backend reload during development | `http://localhost:8000` |
| `celery-worker` | Runs asynchronous generation jobs | Internal service |
| `db` | PostgreSQL application database | Named volume `pgdata` |
| `redis` | Celery broker and result backend | Internal service |
| `chroma` | Vector store | Named volume `chromadata`, host port 8001 |

```bash
docker compose ps                         # container status
docker compose logs -f backend            # backend logs
docker compose logs -f frontend           # Nginx/frontend logs
docker compose up --build --detach frontend  # rebuild the static frontend image
docker compose down                       # stop containers; keep named volumes
```

The Compose frontend is a production-style static build, not a Vite hot-reload server. Rebuild its
image after frontend source changes. The backend source is mounted into its container and Uvicorn
runs with reload enabled. The Docker PostgreSQL and Chroma named volumes persist data across
container restarts; `docker compose down -v` deletes those volumes and their data.

The browser calls the same-origin path `/api/v1`. Nginx resolves the Docker-only hostname
`backend:8000` and proxies API requests; do not put that internal hostname into a browser-facing
URL. The frontend setting is in [`frontend/.env`](frontend/.env), with a template in
[`frontend/.env.example`](frontend/.env.example). `VITE_API_BASE_URL` is the browser API path;
`BACKEND_URL` sets the local Vite development proxy target. The Docker proxy is configured in
[`frontend/nginx.conf`](frontend/nginx.conf).

After changing environment values in `backend/.env`, recreate the services that consume them, for
example:

```bash
docker compose up --detach --force-recreate backend celery-worker
```

## Run locally with hot reload

This mode is useful for frontend iteration. Start the backend and frontend in separate terminals.
The backend reads `backend/.env`, but environment variables exported in the shell override its
values. The following settings select local SQLite, in-process jobs, and fake providers:

**Terminal 1 — backend:**

```bash
cd backend
python3 -m venv venv
. venv/bin/activate
python -m pip install -e ".[dev]"

DATA_DIR="$HOME/.local/share/spec2backlog"
mkdir -p "$DATA_DIR/uploads"
export DATABASE_URL="sqlite:///$DATA_DIR/dev.db"
export UPLOADS_DIR="$DATA_DIR/uploads"
export USE_CELERY=false
export LLM_PROVIDER=fake
export EMBEDDING_PROVIDER=fake
export CHROMA_HOST=
export AUTH_SESSION_SECRET=local-demo-session-secret-change-me
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — frontend:**

```bash
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

Open <http://127.0.0.1:5173>. Vite proxies `/api/` to the backend. The local demo secret above is
for development only; use a unique, long `AUTH_SESSION_SECRET` outside local development. Keep
the same database, upload directory, and session secret when restarting if you want to retain
local data and sessions.

## Configuration

The full list of backend settings and provider examples is in
[`backend/.env.example`](backend/.env.example). Important
settings:

| Variable | Purpose |
|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Create the initial Administrator when both are set. |
| `AUTH_SESSION_SECRET` | Signs session cookies. If unset, a random secret is generated at startup and sessions do not survive backend restarts. |
| `DATABASE_URL` | SQLAlchemy database URL. Compose uses PostgreSQL; local development can override it with SQLite. |
| `UPLOADS_DIR` | Directory for uploaded specification files. |
| `USE_CELERY` | Enables the Celery/Redis generation worker; use `false` for local in-process generation. |
| `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` | Redis addresses for background jobs. Compose uses the `redis` service name. |
| `CHROMA_HOST`, `CHROMA_PORT` | Chroma address. An empty host selects the in-memory vector store. Compose uses `chroma:8000`. |
| `LLM_PROVIDER`, `LLM_MODEL` | Generation provider/model: `ollama`, `gemini`, `groq`, `openai_compat`, or explicitly `fake`. |
| `LLM_FALLBACK_PROVIDER` | Optional provider-level fallback, such as `gemini`. |
| `OLLAMA_API_KEY`, `OLLAMA_BASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `LLM_BASE_URL` | Provider connection settings. `LLM_BASE_URL` is used by `openai_compat`. |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL` | Embeddings provider/model. Supported providers are Gemini and fake. |
| `MAIL_SERVICE_OWNER`, `MAIL_SERVICE_PASSWORD` | Gmail sender and Google App Password for new-account email. SMTP uses `smtp.gmail.com:587`. |

Fake LLM generation is opt-in with `LLM_PROVIDER=fake`. An unavailable configured LLM provider does
not silently publish fake generated content: the run is recorded, retried where appropriate, and can
be resumed from saved traces. Embeddings use the fake implementation when `EMBEDDING_PROVIDER=fake`;
the current provider factory also uses fake embeddings if Gemini is selected without a Gemini key.
Check `GET /api/v1/settings/providers` for configured and active provider information.

Specifications and context sent to a hosted LLM or embedding provider leave the application
environment. Confirm the selected provider's data-handling terms before using confidential client
documents.

## Product workflow

1. **Upload:** A Product Owner uploads a DOCX or PDF. The backend extracts content, records parsing
   warnings/checklist information, and prepares the project.
2. **Structure:** Extracted content becomes a section tree. Sections are classified as
   `requirement`, `context`, `glossary`, `front_matter`, or `ignored`; the Product Owner can review
   and adjust the structure.
3. **Context:** The system finds related sections using vector similarity, explicit references,
   and lexical overlap, and extracts glossary terms. The Product Owner reviews the links and context
   before approving it.
4. **Generation:** After approval, the configured model generates backlog content for requirement
   sections. Results are validated, retried where applicable, consolidated, and checked for quality.
   Pipeline events report progress.
5. **Review and export:** The Product Owner reviews, edits, approves, or rejects backlog items,
   handles questions, checks traceability/coverage, and exports supported formats.

Pipeline states:

```text
uploaded -> parsed -> structured -> linked -> awaiting_context_approval
        -> generating -> generated -> in_review -> approved -> exported
        (+ failed with a recorded reason)
```

Generation is gated on the first human approval; export approval is a separate checkpoint. Only
sections with role `requirement` are generated, and disabled links are excluded from generation
context.

Generation progress is persisted as run events and exposed through event history and an SSE stream.
Provider and task retries use configurable backoff; saved traces allow failed runs to resume without
regenerating completed sections.

## Data model and persistence

The SQL database is the source of truth; Chroma is a similarity index, not the canonical record
store.

| Models | Stored information |
|---|---|
| `User`, `ProjectAccess` | Accounts, roles, active state, and Developer-to-project access. |
| `Project`, `Document` | Project ownership/status and uploaded document versions, paths, and parsing results. |
| `Section`, `Link`, `GlossaryTerm` | Source structure, roles, relationships, and extracted terminology. |
| `ContextPack` | Snapshot of section context and rendered prompt input. |
| `BacklogItem`, `Question` | Generated backlog content, traceability, review status, and questions. |
| `GenerationTrace`, `RunEvent`, `ReviewEvent` | Model attempts, pipeline progress, errors, and review history. |

Compose persists PostgreSQL and Chroma data in named volumes (`pgdata`, `chromadata`). Uploaded
documents are stored under `UPLOADS_DIR`. Local SQLite uses WAL mode; tests use isolated temporary
databases and fake providers. Tables are currently created from SQLAlchemy metadata at startup;
Alembic migrations are not yet the schema lifecycle mechanism.

## Roles

- **Administrator:** manages Product Owner and Developer accounts. Initial admin credentials come
  from `backend/.env`; later accounts receive a generated password by email.
- **Product Owner:** creates and manages owned projects, prepares context, runs generation, reviews
  backlogs, exports results, and assigns Developers access to owned projects.
- **Developer:** reads projects explicitly assigned by a Product Owner. Developers do not own or
  manage projects.

Authentication uses an HttpOnly session cookie. The API enforces role and project access; the
frontend's route visibility is not the security boundary.

## API and developer checks

All application endpoints are under `/api/v1`; interactive docs are at `/docs`.

| Area | Main endpoints |
|---|---|
| Authentication/accounts | `/auth/login`, `/auth/logout`, `/auth/me`, `/admin/users` |
| Projects/access | `/projects`, `/projects/{id}`, `/projects/{id}/developers` |
| Document structure/context | `/projects/{id}/document`, `/sections`, `/links`, `/sections/{id}/context` |
| Pipeline/events | `/projects/{id}/pipeline/*`, `/projects/{id}/events`, `/events/history` |
| Backlog/review | `/projects/{id}/backlog`, `/items/{id}`, `/items/{id}/trace`, `/backlog/approve` |
| Questions/assistant | `/projects/{id}/questions`, `/questions/{id}`, `/projects/{id}/ask` |
| Traceability/export | `/projects/{id}/coverage`, `/projects/{id}/export?format=xlsx|docx|csv` |
| Status/settings | `/health`, `/settings/providers` |

Run backend tests and lint from the repository root:

```bash
make test
make lint
```

Build and type-check the frontend:

```bash
cd frontend
npm ci
npm run build
```

The backend tests use isolated SQLite test data and fake providers. Docker Compose builds the
production-style frontend image as part of its build.

## Repository map

```text
.
├── backend/
│   ├── app/
│   │   ├── main.py        FastAPI application entry point
│   │   ├── create_owner.py creates a Product Owner account
│   │   ├── api/v1/       FastAPI route modules
│   │   ├── assets/       backend-served assets
│   │   ├── core/         config, auth, database, email, events, jobs
│   │   ├── domain/       SQLAlchemy models, enums, and schemas
│   │   ├── providers/    LLM and embedding adapters
│   │   └── modules/      assistant, context, evaluation, export,
│   │                     generation, ingestion, knowledge, review,
│   │                     structure, versions
│   ├── tests/            backend regression and pipeline tests
│   ├── .dockerignore
│   ├── .env.example      backend settings template
│   ├── Dockerfile
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── api/, auth/, hooks/, lib/
│   │   ├── components/   shared UI and product workflow
│   │   └── pages/        login, projects, and user management
│   ├── public/           static logos and assets
│   ├── .dockerignore
│   ├── .env.example      browser API path and local Vite proxy target
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── vite.config.ts
│   └── package.json
├── samples/               example specifications
├── docker-compose.yml
├── Makefile
└── README.md              setup, workflow, architecture, and API overview
```

Backend modules are grouped by responsibility: `ingestion` parses DOCX/PDF, `structure` builds
section trees, `knowledge` handles embeddings and retrieval, `context` assembles prompt context,
`generation` creates and validates backlog content, `review` manages decisions and edits, and
`export` handles XLSX/DOCX/CSV output. `assistant`, `versions`, and `evaluation` contain Q&A and
prototype or incomplete capabilities.

## Current limitations

- Scanned-PDF OCR is a stub; PDFs need an extractable text layer.
- Jira and Azure DevOps exports, spec-version impact analysis, and golden-backlog evaluation return
  HTTP 501 until implemented.
- Database tables are currently created from SQLAlchemy metadata at application startup; Alembic
  migrations are not yet the schema-management path.
- The default Compose database credentials, cookie settings, and service exposure are for local
  development. Review secrets, HTTPS, network exposure, backups, and provider data policies before
  any production deployment.

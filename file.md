# Spec2Backlog: Technical Architecture, Tools, and Pipeline

## 1. Purpose and scope

Spec2Backlog turns a functional specification (`.docx` or text-based `.pdf`) into an analyst-reviewable backlog with traceability to source sections. The current backlog hierarchy is **epic → feature → user story → test case**. Generation also produces prioritized open questions.

This overview reflects the current implementation in `backend/app` and `frontend/src`, plus the package manifests, Docker Compose file, Makefile, and `.env.example`. The checked-in architecture/blueprint documents have not caught up with every recent implementation change; where they differ, the source code is the more current reference.

## 2. System context

```text
Browser (React/Vite)
    | HTTP JSON + SSE through Vite /api proxy
    v
FastAPI backend (:8000)
    |                 |                  |
    | SQLAlchemy      | Celery tasks     | HTTP model APIs
    v                 v                  v
PostgreSQL/SQLite   Redis broker      Ollama / Gemini / Groq /
                    Celery worker     OpenAI-compatible endpoint
    |
    +-- RunEvent journal read by SSE
    +-- uploaded files in UPLOADS_DIR

FastAPI and worker --> Chroma vector server (or in-memory cosine index)
```

In Compose, the services are PostgreSQL 16, Redis 7, Chroma, FastAPI, a Celery worker, and a Node 22/Vite frontend. The backend is exposed at port 8000, the frontend at 5173, Chroma at host port 8001, PostgreSQL at 5432, and Redis at 6379. The frontend proxies `/api` to the backend.

## 3. Technology and developer tools

### Backend and data

- **Python 3.11+** (`python:3.12-slim` in the backend image).
- **FastAPI + Uvicorn** for REST endpoints and interactive OpenAPI docs at `/docs`.
- **Pydantic v2 + pydantic-settings** for request/output validation and environment-based configuration.
- **SQLAlchemy 2** for persistence; **psycopg** for PostgreSQL.
- **PostgreSQL** in the Compose setup; **SQLite** is the default local database and test database.
- **Celery + Redis** for background generation. An in-process thread runner is available for tests/local debugging and as a fallback if Celery submission fails.
- **ChromaDB** for persistent vector search when configured; otherwise an in-memory cosine-similarity store is used.
- **httpx** for provider HTTP calls; **python-multipart** for file uploads.
- **python-docx** and **pdfplumber** for document extraction; **openpyxl** for Excel; optional **Docling** extra is declared for planned OCR work.
- **Alembic** is a dependency, but runtime startup still uses SQLAlchemy `create_all`; migrations are not yet wired in.

### Frontend

- **React 18**, **TypeScript 5**, **Vite 5**, and **React Router 6**.
- **TanStack Query 5** for server-state fetching, caching, mutation, and invalidation.
- **Framer Motion** for transitions and motion; **d3-force** for the section-link graph.
- Native browser `EventSource` for Server-Sent Events (SSE).

### Operational commands

| Command | Purpose |
|---|---|
| `make up` | Build and start the Compose stack |
| `make down` | Stop the Compose stack |
| `make test` | Run backend pytest suite |
| `make lint` | Run Ruff on backend app/tests |
| `make demo` | Upload the sample DOCX through the API |
| `cd frontend && npm run dev` | Run Vite locally |
| `cd frontend && npm run build` | Run TypeScript checking, then create the Vite production build |

Primary configuration and tooling files: [backend/pyproject.toml](backend/pyproject.toml), [frontend/package.json](frontend/package.json), [docker-compose.yml](docker-compose.yml), [Makefile](Makefile), [frontend/vite.config.ts](frontend/vite.config.ts), and [.env.example](.env.example). Copy `.env.example` to `.env` for Compose; do not commit real credentials.

## 4. Code organization

### Backend

| Area | Responsibility |
|---|---|
| [backend/app/main.py](backend/app/main.py) | FastAPI app, CORS, router registration, DB table creation, startup recovery of stale generation runs |
| [backend/app/api/v1/](backend/app/api/v1/) | HTTP boundary: projects, document, structure, context, pipeline, events, backlog, questions, export, assistant, versions, provider settings |
| [backend/app/core/](backend/app/core/) | Settings, database/session management, SQLite schema guard, event journal, Celery app/tasks, job dispatch/recovery |
| [backend/app/domain/](backend/app/domain/) | SQLAlchemy models, enums, Pydantic API schemas |
| [backend/app/providers/](backend/app/providers/) | LLM/embedding adapters, HTTP retry logic, errors, provider selection, failover |
| [backend/app/modules/ingestion/](backend/app/modules/ingestion/) | DOCX/PDF parsing, pivot format, quality signals, ingestion orchestration |
| [backend/app/modules/structure/](backend/app/modules/structure/) | Heading tree construction, lineage, heuristic section roles |
| [backend/app/modules/knowledge/](backend/app/modules/knowledge/) | Embeddings, vector store, hybrid retrieval, graph pruning, glossary extraction |
| [backend/app/modules/context/](backend/app/modules/context/) | Prompt context assembly and rough token budgeting |
| [backend/app/modules/generation/](backend/app/modules/generation/) | Versioned prompts, output schemas, per-section generation, global consolidation, quality scoring |
| [backend/app/modules/review/](backend/app/modules/review/) | Item edits/decisions, one-item regeneration, review audit rows |
| [backend/app/modules/export/](backend/app/modules/export/) | Export payload, CSV/XLSX/DOCX output, traceability, Jira/Azure stubs |
| [backend/app/modules/assistant/](backend/app/modules/assistant/) | Extractive specification Q&A with citations |
| [backend/app/modules/versions/](backend/app/modules/versions/) | Basic section diff helper; impact workflow is not implemented |

### Frontend

- [frontend/src/App.tsx](frontend/src/App.tsx): routes, shared run-stream provider, header, toast provider.
- [frontend/src/pages/Projects.tsx](frontend/src/pages/Projects.tsx): project list and upload.
- [frontend/src/pages/Project.tsx](frontend/src/pages/Project.tsx): project data queries, user actions, tab routing.
- [frontend/src/components/product/PipelineTab.tsx](frontend/src/components/product/PipelineTab.tsx): five-step wizard and document/structure/context/generation views.
- [frontend/src/components/product/ContextPanel.tsx](frontend/src/components/product/ContextPanel.tsx): section details, linked context, exact prompt preview, extra instructions.
- [frontend/src/components/product/BacklogTab.tsx](frontend/src/components/product/BacklogTab.tsx): hierarchy, filters, review actions, XLSX/DOCX download.
- [frontend/src/components/product/ActivityDrawer.tsx](frontend/src/components/product/ActivityDrawer.tsx): run activity journal. The current project tabs are Pipeline, Backlog, Open questions, and Ask; activity is a drawer rather than a History tab.
- [frontend/src/api/client.ts](frontend/src/api/client.ts): typed REST client.
- [frontend/src/hooks/useRunStream.ts](frontend/src/hooks/useRunStream.ts): shared SSE connection, reconnect, event reduction, and event-history replay.

## 5. End-to-end pipeline

```text
POST /api/v1/projects (multipart upload)
  -> parse DOCX/PDF into PivotDocument
  -> quality stats, warnings, checklist, preview
  -> construct section tree and assign heuristic roles
  -> embed candidate sections and create/prune hybrid links
  -> extract glossary terms and persist
  -> awaiting_context_approval
  -> human reviews roles, manual context, links, prompt
  -> approve-context + generate
  -> Celery task (or in-process fallback)
       -> per-requirement-leaf JSON generation and trace
       -> LLM consolidation into epics/features
       -> quality scoring
  -> generated
  -> human edits/approves backlog
  -> approved
  -> export approved content as XLSX, DOCX, or CSV
  -> exported
```

### Stage 1: upload and parse

`POST /api/v1/projects` accepts `.docx` and `.pdf`, creates a project, saves the uploaded file under `UPLOADS_DIR`, and runs preparation in a threadpool before returning. Unsupported file extensions return HTTP 415.

- DOCX parsing walks paragraphs and tables in document order. It reads Word heading styles and numbered headings, skips table-of-contents lines, and flattens table rows to delimited text.
- PDF parsing uses `pdfplumber`. Text lines are classified as headings based on font size and line length. A page with no text layer produces a warning; OCR is not currently invoked.
- Both parsers produce a `PivotDocument` of `heading`, `paragraph`, `list`, and `table` blocks.
- Quality processing stores block counts, a preview, skipped lines, warnings, and a checklist based on expected chapter-name keywords.

Implementation: [backend/app/api/v1/projects.py](backend/app/api/v1/projects.py), [backend/app/modules/ingestion/service.py](backend/app/modules/ingestion/service.py), [backend/app/modules/ingestion/pivot.py](backend/app/modules/ingestion/pivot.py), [backend/app/modules/ingestion/quality.py](backend/app/modules/ingestion/quality.py), and [backend/app/modules/ingestion/parsers/](backend/app/modules/ingestion/parsers/).

### Stage 2: section tree and analyst edits

Headings become tree nodes; text following a heading is accumulated under that node. Each section stores number, title, body, depth, document position, parent, lineage, source, role, and optional extra instructions. Role inference is title-keyword based:

- glossary-like headings → `glossary`
- context/objectives/scope-like headings → `context`
- front matter headings → `front_matter`
- non-empty leaves otherwise → `requirement`
- remaining empty/non-leaf nodes → `ignored`

The UI can change roles and save per-section generation instructions. It also supports adding/editing/deleting analyst-authored manual context; manual context is attached to the document outline and included in global context for prompts.

Implementation: [backend/app/modules/structure/tree.py](backend/app/modules/structure/tree.py), [backend/app/modules/structure/classifier.py](backend/app/modules/structure/classifier.py), and [backend/app/api/v1/structure.py](backend/app/api/v1/structure.py).

### Stage 3: retrieval and prompt context

Knowledge preparation embeds `title + section text`, upserts vectors, and computes:

1. vector neighbours (`SIMILAR_TOP_K`, `SIMILAR_MIN_SCORE`);
2. explicit numbered references such as `see §4.1`;
3. lexical overlap (`LEXICAL_MIN_SCORE`).

Links are deduplicated by section pair, higher-priority reference/manual/similarity signals beat lexical edges, weak edges are removed, and graph degree is capped by `GRAPH_MAX_LINKS_PER_NODE`. The context builder includes enabled direct links, all sections assigned `context`, glossary entries, lineage, and the selected requirement text. Global and linked supporting sections are truncated/dropped using a simple chars/4 token estimate and `CONTEXT_MAX_TOKENS` / `MAX_LEAF_TOKENS`. The prompt preview is generated from the same builder used for generation. Extra instructions are appended to that section's prompt.

Manual link creation and enable/disable operations are available. Disabled links are omitted from the context prompt. Current retrieval uses direct links only; no multi-hop traversal is implemented. A chunking helper exists, but it is not called by current link preparation, which embeds full candidate section text.

Implementation: [backend/app/modules/knowledge/retriever.py](backend/app/modules/knowledge/retriever.py), [backend/app/modules/knowledge/vector_store.py](backend/app/modules/knowledge/vector_store.py), [backend/app/modules/knowledge/chunker.py](backend/app/modules/knowledge/chunker.py), [backend/app/modules/knowledge/glossary.py](backend/app/modules/knowledge/glossary.py), and [backend/app/modules/context/builder.py](backend/app/modules/context/builder.py).

### Stage 4: context approval and per-section generation

Preparation stops at `awaiting_context_approval`. The UI's primary action calls the context-approval endpoint, then starts generation. The generation endpoint rejects unapproved projects, concurrent generation, or a project with no requirement sections.

Each `requirement` leaf is processed sequentially:

- Build a prompt from the system template and section-specific context.
- Request JSON from the selected LLM.
- Validate/coerce the response with Pydantic models.
- Retry the leaf once after a provider or validation exception.
- Persist a `GenerationTrace` with prompt, parsed response, related links, context IDs, attempts, duration, error, and item counts.

The story schema includes persona, goal, benefit, description, business rules, acceptance criteria, MoSCoW priority, estimate, dependencies, nested tests, feature hint, source evidence, and ambiguity flag. Questions have `Blocking`, `Important`, or `Minor` priority.

Prompt files are versioned in [backend/app/modules/generation/prompts/](backend/app/modules/generation/prompts/). Validation and output models are in [backend/app/modules/generation/schema.py](backend/app/modules/generation/schema.py).

### Stage 5: global consolidation and quality

After all leaves succeed, the second LLM pass groups stories into thematic epics and features, harmonizes persona aliases, and may rewrite story title/persona/goal/benefit without changing scope. Application code first merges near-identical normalized titles, limits acceptance criteria to five, validates that every story reference is assigned once, and attaches any omitted references to an additional-scope feature. Tests are nested under stories, and generated keys use `EP-*`, `FT-*`, `US-*`, and `TC-*`.

Quality scoring checks at least three acceptance criteria, one or more tests, at least two source-evidence points, absence of an ambiguity flag, and whether each test appears to match at least one acceptance criterion's “Then” outcome. The resulting confidence is stored per story.

If a provider failure is retryable, the backlog is not published as a partial result. On resume, successful section traces are reused and pending/failed leaves are processed again before consolidation is retried.

Implementation: [backend/app/modules/generation/consolidator.py](backend/app/modules/generation/consolidator.py), [backend/app/modules/generation/quality.py](backend/app/modules/generation/quality.py), and [backend/app/modules/generation/service.py](backend/app/modules/generation/service.py).

### Stage 6: review, traceability, and output

Review supports edit, approve, reject, and item-level regeneration with analyst instructions. Review changes create `ReviewEvent` audit rows. Coverage maps each requirement section to its stories and tests.

- XLSX creates separate sheets for epics, features, stories, acceptance criteria, test cases, traceability, open questions, and validation history.
- DOCX produces a formatted backlog document with summary, hierarchy, tests, traceability matrix, open questions, and validation report.
- CSV is a flat export.
- Export payload includes only approved/edited stories and open questions; successful export sets project state to `exported`.
- Jira and Azure DevOps are deliberate HTTP 501 stubs.

Implementation: [backend/app/modules/review/service.py](backend/app/modules/review/service.py), [backend/app/modules/export/payload.py](backend/app/modules/export/payload.py), [backend/app/modules/export/excel.py](backend/app/modules/export/excel.py), [backend/app/modules/export/word.py](backend/app/modules/export/word.py), [backend/app/modules/export/csv.py](backend/app/modules/export/csv.py), and [backend/app/api/v1/export.py](backend/app/api/v1/export.py).

## 6. Job execution, retries, and events

### Celery path

With `USE_CELERY=true`, `start_generation` submits `generation.generate_project` to the configured Celery queue. The worker uses a fresh SQLAlchemy session. Celery is configured for JSON payloads, late acknowledgements, one prefetched task per worker, and tracked task state. Compose starts the worker with concurrency 2 on the `generation` queue.

The Celery task retries retryable provider failures and database `OperationalError`/`InterfaceError` exceptions with bounded exponential backoff. `CELERY_TASK_MAX_RETRIES`, `CELERY_RETRY_BACKOFF_SECONDS`, and `CELERY_RETRY_MAX_BACKOFF_SECONDS` control retry behavior. Resume logic reuses successful `GenerationTrace` rows rather than regenerating completed leaves.

If Celery submission itself fails, the API logs/emits a warning and falls back to an in-process daemon thread. Set `USE_CELERY=false` for local tests/debugging. On API startup, `recover_stale_runs()` checks projects left in `generating` and restarts interrupted work where no active/queued Celery task is found. `POST /projects/{id}/pipeline/recover` is also available.

Implementation: [backend/app/core/celery_app.py](backend/app/core/celery_app.py), [backend/app/core/tasks.py](backend/app/core/tasks.py), [backend/app/core/jobs.py](backend/app/core/jobs.py), and [backend/app/main.py](backend/app/main.py).

### Event path

Each `emit()` writes one `RunEvent` through its own short-lived DB session. The SSE endpoint polls persisted events, supports `Last-Event-ID` replay, and sends heartbeat frames. The frontend uses one shared run-stream provider, reconnects with backoff, deduplicates event IDs, reduces events into UI state, and can replay stored history. This allows Celery workers and the API process to share progress through the database rather than process memory.

Implementation: [backend/app/core/events.py](backend/app/core/events.py), [backend/app/api/v1/events.py](backend/app/api/v1/events.py), [frontend/src/hooks/useRunStream.ts](frontend/src/hooks/useRunStream.ts), and [frontend/src/lib/runState.ts](frontend/src/lib/runState.ts).

## 7. Data model and state

Primary SQLAlchemy entities in [backend/app/domain/models.py](backend/app/domain/models.py):

- `Project`: name, lifecycle status, error, checklist, context approval.
- `Document`: uploaded file path/version, parse stats, block data, skipped lines, warnings.
- `Section`: parent/lineage, source (`document` or `manual`), role, body, extra instructions.
- `Link`: source/target, kind, score, reason, enabled flag.
- `GlossaryTerm`, `ContextPack`.
- `BacklogItem`: kind (`epic`, `feature`, `story`, `test`), parent, source sections, body, status, confidence.
- `Question`: source section, priority, answer, status.
- `GenerationTrace`, `RunEvent`, `ReviewEvent`.

Lifecycle states: `uploaded → parsed → structured → linked → awaiting_context_approval → generating → generated → in_review → approved → exported`, with `failed` and an error reason for terminal pipeline failures.

## 8. API surface

All routes are under `/api/v1`; FastAPI OpenAPI docs are at `/docs`.

| Capability | Routes |
|---|---|
| Health/providers | `GET /health`; `GET /settings/providers` |
| Projects | `POST /projects` (upload + prepare); `GET /projects`; `GET/DELETE /projects/{id}` |
| Document | `GET /projects/{id}/document` |
| Sections/context | `GET /projects/{id}/sections`; `PATCH /sections/{id}`; `GET /sections/{id}/context` |
| Manual context | `POST /projects/{id}/manual-context`; `PATCH/DELETE /sections/{id}/manual-context` |
| Links | `GET/POST /projects/{id}/links`; `PATCH/DELETE /links/{id}` |
| Pipeline | `POST /projects/{id}/pipeline/prepare`, `approve-context`, `generate`, `retry-failed`, `recover`; `GET /projects/{id}/pipeline/status` |
| Events | `GET /projects/{id}/events` (SSE); `GET /projects/{id}/events/history` |
| Backlog/review | `GET /projects/{id}/backlog`; `PATCH /items/{id}`; `POST /items/{id}/regenerate`; `GET /items/{id}/trace`; `POST /projects/{id}/backlog/approve` |
| Questions/assistant | `GET /projects/{id}/questions`; `PATCH /questions/{id}`; `POST /projects/{id}/ask` |
| Coverage/export | `GET /projects/{id}/coverage`; `GET /projects/{id}/export?format=xlsx\|docx\|csv\|jira\|azure` |
| Versions | `POST /projects/{id}/versions` currently returns HTTP 501 |

## 9. Provider and runtime configuration

Configuration is loaded by Pydantic Settings from environment variables / `.env`; `.env.example` documents the current options.

### LLMs

- `LLM_PROVIDER`: `ollama`, `gemini`, `groq`, `openai_compat`, or `fake`.
- `LLM_MODEL`, `LLM_BASE_URL`, `OLLAMA_BASE_URL`, `OLLAMA_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`.
- `LLM_FALLBACK_PROVIDER` can select a secondary provider. `FallbackLLM` switches to it on primary failure and keeps using it for the rest of that run.
- Ollama, Groq, and generic compatible endpoints use the OpenAI `/chat/completions` JSON response path in [backend/app/providers/llm/openai_compat.py](backend/app/providers/llm/openai_compat.py).
- Gemini supports a model fallback and request throttling/backoff in [backend/app/providers/llm/gemini.py](backend/app/providers/llm/gemini.py) and [backend/app/providers/gemini_http.py](backend/app/providers/gemini_http.py).
- `LLM_TIMEOUT_SECONDS`, `LLM_MAX_RETRIES`, `LLM_RETRY_BASE_SECONDS`, and `LLM_RETRY_MAX_SECONDS` tune compatible-provider calls.

An unavailable configured real LLM raises a visible provider configuration error; it does not silently substitute generated demo output. Fake LLM output is an explicit choice with `LLM_PROVIDER=fake`. Embeddings support `EMBEDDING_PROVIDER=gemini|fake`; the embedder factory uses the fake embedder when Gemini credentials are absent. Provider state is reported by `/api/v1/settings/providers`.

### Storage, retrieval, and jobs

- `DATABASE_URL`, `UPLOADS_DIR`
- `CHROMA_HOST`, `CHROMA_PORT`
- `SIMILAR_TOP_K`, `SIMILAR_MIN_SCORE`, `LEXICAL_MIN_SCORE`, `GRAPH_MAX_LINKS_PER_NODE`, `GRAPH_MIN_LINK_SCORE`
- `MAX_LEAF_TOKENS`, `CONTEXT_MAX_TOKENS`, `DEMO_DELAY_MS`
- `USE_CELERY`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`, `CELERY_QUEUE`, and Celery retry settings
- `GEMINI_MIN_INTERVAL_SECONDS`, `GEMINI_MAX_RETRIES`, `GEMINI_RETRY_BASE_SECONDS`, `GEMINI_RETRY_MAX_SECONDS`

## 10. Known gaps and documentation status

- No authentication/authorization is implemented. [docs/USER_MANAGEMENT_PROPOSITION.md](docs/USER_MANAGEMENT_PROPOSITION.md) is a proposal, not active code; `/admin/*` redirects to the home page.
- OCR for scanned PDFs, semantic reranking, Jira export, Azure DevOps export, and full version-impact analysis are not implemented. The version API returns HTTP 501.
- PDF headings rely on font-size heuristics; tables are flattened during extraction.
- Role classification, glossary parsing, lexical matching, and token estimation are heuristic.
- Vector link discovery calculates lexical overlap across candidate pairs; very large documents may make this stage expensive.
- Context links are direct-only. The chunking helper is currently not wired into the retrieval call; the selected requirement text is passed into the prompt as-is.
- The database schema is created at startup. SQLite has a development-only stale-schema backup guard; production Alembic migrations are still needed.
- `docs/ARCHITECTURE.md` and `docs/BLUEPRINT.md` still describe older details such as in-process-only generation and an epic/story/test hierarchy. Current code has Celery/Redis support, a feature layer, DOCX export, manual context, and recovery endpoints.

## 11. Tests and verification entry points

Backend tests are under [backend/tests/](backend/tests/). The pipeline suite covers upload/preparation, context gating, two-pass hierarchy generation, manual context and instructions, graph pruning, Q&A citations, exports, provider retries/fallback safety, event streaming, failed-run retries, and resume-from-traces. SQLite schema-guard tests are in `test_schema.py`.

Use `make test` for pytest and `make lint` for Ruff. The frontend build command runs `tsc` before `vite build`. These are documented verification commands; this architecture write-up does not claim that they were run as part of this documentation update.

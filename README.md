# InfraMind 2.0

InfraMind turns a plain-English application description into a **verified engineering blueprint**: architecture topology, MongoDB schema, API contracts, workflows, tests, decisions and a MERN scaffold. You then evolve it in an IDE-style workspace with deterministic change-impact analysis, a compiler with six validation suites, and an immutable revision history.

## Monorepo layout

| Package | Path | What it is |
| --- | --- | --- |
| `@inframind/engine` | `shared/` | Plain ESM JavaScript used by both server and client: the Blueprint v3 schema (zod), dependency graph, patch engine, compiler (6 suites, 37 rules), diff, impact analysis, exporters (OpenAPI 3.1, Mongoose, Mermaid, workflow definitions, MERN scaffold), contract-driven mock API, workflow simulator and four built-in demos. |
| `@inframind/server` | `server/` | Express 5 + Mongoose 9 API: cookie auth, projects, immutable revisions, staged AI generation streamed over SSE, change requests, compiler endpoint. |
| `@inframind/client` | `client/` | React 18 + Vite 6, plain JavaScript: landing, auth, dashboard, spec editor, a generation screen that draws the blueprint as it is found, and the workspace. Modules, cables, moving data and flowcharts live in `client/src/components/flow`. |

## Quick start

Requirements: Node 20.10+ (22 recommended) and MongoDB 6+ (local, Docker or Atlas).

```bash
docker run -d --name mongo -p 27017:27017 mongo:7   # or use your own MongoDB
npm install                                          # installs all workspaces
cp server/.env.example server/.env                   # then edit (see below)
npm run dev:server                                   # API on http://localhost:5000
npm run dev:client                                   # app on http://localhost:5173
```

The four demos (`/demo/commerceflow`, `/demo/slotwise`, `/demo/learnsphere`, `/demo/pulseboard`) run entirely in the browser and make **zero AI calls**, so you can explore the product without an API key.

### Server environment (`server/.env`)

| Variable | Default | Notes |
| --- | --- | --- |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/inframind` | The only data store. |
| `JWT_SECRET` | *(ephemeral in dev)* | **Required in production**, at least 32 characters. |
| `CLIENT_ORIGIN` / `APP_URL` | `http://localhost:5173` | CORS origin and links in password-reset mails. |
| `OPENROUTER_API_KEY` | *(empty)* | Enables AI generation and AI change proposals. Without it those features say so clearly; nothing is faked. |
| `OPENROUTER_MODEL` | `openai/gpt-4o-mini` | Any OpenRouter model that can return JSON. |
| `OPENROUTER_MODELS` | *(empty)* | Comma-separated extra models people can choose from, shown with an approximate cost. |
| `OPENROUTER_MAX_RETRIES` | 3 | How often a busy provider is asked again, with growing pauses. |
| `AI_CORRECTIONS` | 2 | How often the model may correct an answer with the wrong structure. |
| `GENERATION_TIMEOUT_MIN` | 20 | The longest one generation may take. |
| `ACCESS_TOKEN_TTL_MIN`, `REFRESH_TOKEN_TTL_DAYS` | 15, 14 | Session lifetimes. |
| `GENERATIONS_PER_HOUR` | 12 | Per-user generation rate limit. |

The client reads optional `VITE_API_URL` (empty means same origin, proxied to `:5000` in dev).

## Why MongoDB only

Blueprints are deeply nested and their shape varies a lot between projects (a booking system and a learning platform share almost nothing beyond the top-level collections). Storing each revision as one document keeps reads to a single query, needs no migrations when the blueprint schema grows, and lets the engine validate shape with zod instead of the database. Everything else (users, sessions, runs, activity) is small and document-shaped too, so one database is simpler to run.

Collections:

- `users`, `sessions` (hashed refresh tokens, TTL), `password_resets` (TTL)
- `projects`: metadata, draft specification, head version pointer, cached stats and compiler summary
- `revisions`: **immutable** snapshots, unique on `(project, version)`; restoring creates a new version
- `generation_runs`: stages and logs of each AI generation, replayed to late SSE subscribers
- `change_requests`: proposed patch operations with their diff, impact and compiler before/after
- `activities`: the activity feed (TTL 180 days)

- `idempotency_keys`: answers of requests that must happen once (TTL 24 hours)

### Saving safely

Inserting revision `head + 1` *is* the save: the unique index on `(project, version)` lets exactly one of several simultaneous saves win, and the others are told the blueprint moved on. The project's head pointer and the change request are updated afterwards. If the server stops in between, the next read finds the newer revision and finishes the job, so no multi-document transactions are needed and a standalone MongoDB works.

`POST` routes that create something accept an `Idempotency-Key` header. Sending the same request again with the same key returns the first answer instead of doing the work twice.

## How generation works

`POST /api/projects/:id/generations` starts a detached run with eight real stages: requirement analysis, domain identification, component discovery, database modeling, API contract generation, architecture construction, consistency validation and blueprint compilation. Each AI stage is validated with zod, and the model gets a limited number of chances to correct an answer. A busy provider is asked again after a pause. Progress streams over `GET …/generations/:runId/events` (SSE). If a stage fails, the run fails with that stage and message: **InfraMind never substitutes a made-up blueprint.**

Every finished stage is saved. A failed or stopped run can be continued from there, and a run whose server stopped is picked up by the next one, without paying for finished stages again. Tokens and cost are recorded per stage.

## Security

- Changing requests from other websites are refused (`Sec-Fetch-Site` and `Origin` checks) on top of `SameSite` cookies.
- Refresh tokens are stored hashed and replaced on every use. Using an old one again ends that whole sign-in.
- Descriptions are fenced off as data in prompts, and API keys, passwords and tokens in them are removed before anything is sent to the model, logged or exported.
- Request bodies are limited to 200 KB (2 MB for imports and changes).

## Pages in a project

- **Overview**: the whole system with its health, what to do next, requirements, decisions, risks, recent versions and roadmap.
- **System map, Data, API, Flows**: the design. "Follow a request" plays one request across the map, endpoints show their route and can be tried against an in-browser mock, and flows play as animated flowcharts.
- **Checks**: 37 fixed rules in six groups, with suggested fixes you preview before applying, and a coverage view that says how much of the blueprint the rules can vouch for.
- **Try a change**: describe a change (AI), pick items, or write JSON. Shows what breaks, which fields, data, requests, flows, screens and tests are involved, and draws the path between them, before anything is saved.
- **Files and Versions**: generated files with a zip download, and the version history with compare and bring back.

Shortcuts: `Ctrl/⌘ K` search, `Alt 1` to `Alt 9` pages, `Ctrl B` all items, `Esc` close details, `N` new blueprint (home).

### Look and motion

The interface is a patch bench: every part of a system is a graphite module, and coloured cables join them. A cable's colour and stripe say what travels through it (requests, data, events, sign-in, transfers), pink marks what you picked, and amber marks what a change reaches.

- **Tokens** for colour, type, spacing and timing are in `client/src/styles/tokens.css`. Both themes are defined there.
- **Drawings** use `SystemDrawing` in `components/Bench.jsx`, with `Module` and `Cable` from `components/flow`.
- **Motion**: page content arrives with plain CSS, so it never waits for a script. Springs come from `components/Motion.jsx` (the `motion` library, loaded separately) and are kept for things people touch. Everything follows the reduced motion setting.

## Tests and builds

```bash
npm test                      # engine (node:test), server (real MongoDB + fake OpenRouter), client (vitest)
npm run lint                  # client ESLint
npm run build                 # client production build
```

The server tests include ten people accepting changes at once, servers that stop half-way, requests sent twice, and AI answers that are late, wrong or missing. Server tests use `MONGODB_TEST_URI` (default `mongodb://127.0.0.1:27017/inframind_test`). CI (`.github/workflows/ci.yml`) runs everything against a `mongo:7` service container.

## API overview

All routes are under `/api` and use HttpOnly cookies (`im_access`, `im_refresh`).

- Auth: `POST auth/signup|signin|refresh|signout|forgot-password|reset-password|change-password`, `GET|PATCH|DELETE auth/me`
- Projects: `GET|POST projects`, `POST projects/from-template|import`, `GET|PATCH|DELETE projects/:id`, `POST projects/:id/duplicate`
- Revisions: `GET projects/:id/revisions`, `GET …/revisions/:v`, `POST …/revisions/:v/restore`
- Generation: `POST projects/:id/generations`, `GET …/:runId`, `GET …/:runId/events` (SSE), `POST …/:runId/cancel|resume`
- Changes: `GET|POST projects/:id/changes` (`mode: ai | manual | repair`), `GET …/:cid`, `POST …/:cid/accept|reject`
- `GET projects/:id/compile`, `ALL projects/:id/mock/*` (contract mock), `GET dashboard`, `GET activity`, `GET ai/estimate`, `GET health`

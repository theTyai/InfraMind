# InfraMind 2.0

InfraMind turns a plain-English application description into a **verified engineering blueprint**: architecture topology, MongoDB schema, API contracts, workflows, high-level and low-level design, tests, decisions and a MERN scaffold. You then evolve it in an IDE-style workspace with deterministic change-impact analysis, a compiler with seven validation suites, and an immutable revision history.

## Monorepo layout

| Package | Path | What it is |
| --- | --- | --- |
| `@inframind/engine` | `shared/` | Plain ESM JavaScript used by both server and client: the Blueprint v3 schema (zod), dependency graph, patch engine, compiler (7 suites, 43 rules), diff, impact analysis, design views (HLD, modules, class, sequence and state diagrams), exporters (OpenAPI 3.1, Mongoose, Mermaid, workflow definitions, MERN scaffold), contract-driven mock API, workflow simulator and four built-in demos. |
| `@inframind/server` | `server/` | Express 5 + Mongoose 9 API: cookie auth, projects, immutable revisions, staged AI generation streamed over SSE, change requests, compiler endpoint. |
| `@inframind/client` | `client/` | React 18 + Vite 6, plain JavaScript: landing, auth, dashboard, spec editor, a generation screen that draws the blueprint as it is found, and the workspace. Modules, cables, the moving signal and flowcharts live in `client/src/components/flow`. |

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

`POST /api/projects/:id/generations` starts a detached run with nine real stages: requirement analysis, domain identification, component discovery, database modeling, API contract generation, architecture construction, implementation design, consistency validation and blueprint compilation. Each AI stage is validated with zod, and the model gets a limited number of chances to correct an answer. A busy provider is asked again after a pause. Progress streams over `GET …/generations/:runId/events` (SSE). If a stage fails, the run fails with that stage and message: **InfraMind never substitutes a made-up blueprint.**

Every finished stage is saved. A failed or stopped run can be continued from there, and a run whose server stopped is picked up by the next one, without paying for finished stages again. Tokens and cost are recorded per stage.

## Security

- Changing requests from other websites are refused (`Sec-Fetch-Site` and `Origin` checks) on top of `SameSite` cookies.
- Refresh tokens are stored hashed and replaced on every use. Using an old one again ends that whole sign-in.
- Descriptions are fenced off as data in prompts, and API keys, passwords and tokens in them are removed before anything is sent to the model, logged or exported.
- Request bodies are limited to 200 KB (2 MB for imports and changes).

## Pages in a project

- **Overview**: the whole system with its health, what to do next, requirements, decisions, risks, recent versions and roadmap.
- **System map**: the system at five levels (context, containers, components, deployment, data flow). Drag parts, search, look inside a part, follow one request, export as PNG, SVG or Mermaid.
- **High-level design**: one document of thirteen sections with contents, clickable diagrams and links into the code.
- **Modules, class, sequence and state diagrams**: the low-level design. Each part's files and functions, with steps, rules, errors, concurrency and rollback. Sequences play for the main run and for every failure.
- **Data, API contracts, Workflows**: endpoints show their route and their code, and can be tried against an in-browser mock. Workflows play as animated flowcharts.
- **Testing**: the tests that are in the code with the result of the last recorded run, the ones still to write, and what no test reaches.
- **Compiler**: 43 fixed rules in seven groups, with suggested fixes you preview before applying, and a coverage view that says how much of the blueprint the rules can vouch for.
- **Change impact**: describe a change (AI), pick items, or write JSON. Shows what breaks, which fields, data, requests, flows, screens and tests are involved, which modules and design documents change, and draws the path between them. It also shows which files, functions and tests the change rewrites, before anything is saved.
- **Implementation**: the project written from the blueprint. Files with their purpose and status, the path from a design item to its document, file, function and test, coverage, checks, open decisions and what changed since an earlier version.
- **Files and Versions**: generated files with a zip download, and the version history with compare and bring back.

Shortcuts: `Ctrl/⌘ K` search, `Alt 1` to `Alt 9` pages, `Ctrl B` side panel, `Ctrl J` problems, `Alt W` close tab, `Esc` close details, `N` new blueprint (home).

### Design documents

HLD and LLD are views of the one blueprint (`shared/src/design`), so they always match the version you are looking at. Every statement is labelled:

- **Specified**: written in the blueprint.
- **Inferred**: worked out from it by a fixed rule.
- **Recommended**: a suggestion, for example detail written by the AI.
- **Not yet defined**: the blueprint does not say.

Only written module detail (`modules` in the blueprint) can fall behind. Each written module keeps a fingerprint of the items it describes. When one of them changes, the detail is marked out of date until someone reviews it or has it written again. Older blueprints have no `modules` and work without changes.

Every document can be read or seen as its source, exported and printed.

### Generated code

`buildImplementation(blueprint)` in `shared/src/implementation` writes a working Express and React project from the blueprint. The same blueprint always gives the same files.

- **Status**: a file is only called "Build verified" or "Tests passed" when a recorded run covers exactly that file and what it imports. Run `npm run verify` in a downloaded project and load `.inframind/verification.json` on the Checks page. InfraMind never runs generated code on its server.
- **Open decisions**: where the blueprint leaves something open, the code has a careful stand-in and the page lists it. The AI can suggest one function at a time, which is checked before you see it.
- **Your changes** are stored apart from the blueprint and are never written over. When a new version changes the same file, both are kept and you put them together.

After changing the generator, run `node shared/tools/verify-demos.mjs <empty folder>` to build and test the demo projects again and record the result.

### Look and motion

The interface is built like a quiet code editor, dark by default with a light theme. Drawings are slate line work, and a connection's dash pattern says what travels through it (requests, data, events, sign-in, transfers). Blue means live or picked. Green, amber and red are only used for results and for what a change reaches.

- **Tokens** for colour, type, spacing and timing are in `client/src/styles/tokens.css`. Both themes are defined there.
- **Drawings** use `SystemDrawing` in `components/Bench.jsx`, with `Module` and `Cable` from `components/flow`.
- **Motion**: a signal sweeps through every system drawing by itself, timed in `lib/sweep.js` and drawn with plain CSS. The landing page sections play on their own (`useSteps` and `useEvery` in `lib/motion.js`) until someone takes over. Springs come from `components/Motion.jsx` (the `motion` library, loaded separately). Nothing moves off screen, and everything stops with the pause button or the system's reduced motion setting.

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

# Backend

NestJS 12 on Express, serving everything under `/api`, with Drizzle over a `pg` pool.

API reference: Swagger UI at <http://localhost:3030/api/docs> outside production.

## Layout

```
src/
  main.ts, app.setup.ts   bootstrap; configureApp() is shared with the e2e tests
  migrate.ts              applies drizzle/ to DATABASE_URL; deploys run it before main.ts
  app.module.ts           every module is imported here
  config/                 env schema, validated once at boot
  common/                 decorators, error handling, request id
  infra/database/         pool, shared columns, relations.ts
  infra/engine/           EngineClient: the only code that calls DTCC Engine
  infra/gateway/          GatewayClient: the only code that calls APISIX's Admin API
  infra/model/            ModelClient: the only code that calls a language model
  infra/sandbox/          SandboxClient: the only code that calls the code sandbox
  infra/storage/          PackageStorage: the packages of completed jobs
  infra/valkey/           ValkeyModule: the Valkey client
  docs/                   OpenAPI document and Swagger UI
  modules/<name>/         controller → service → repository, plus table and module
drizzle/                  migrations, from `pnpm db:generate`
scripts/                  db:seed
test/                     e2e specs and their helpers
```

## A request, end to end

1. **Request id**: every request gets one, returned in `X-Request-Id` and in any error body.
2. **AuthGuard** (global): every route is admin-only unless it declares `@Roles(…)` or `@Public()`.
3. **Validation pipe** (global): each `@Body`/`@Query`/`@Param` declared with `{ schema }` is parsed with its contract. A failure is a 400 `VALIDATION_FAILED` listing each issue.
4. **Handler → service → repository.**
5. **Serializer** (global): the response is parsed with the handler's `@Serialize(schema)`, which drops anything the contract doesn't declare.
6. **Exception filter**: whatever is thrown becomes `{ error: ErrorBody }`. A unique or foreign-key violation becomes a 409 and an unreachable database a 503, without the service catching anything. Anything else is a 500, logged under the request id.

## Auth

- Login and register set two HttpOnly cookies: a 15-minute access token (a stateless JWT) and a refresh token for the session, which lasts 30 days and slides forward on every refresh. The refresh token is not rotated.
- The guard reads `Authorization: Bearer` first, then the cookie, and never touches the database.
- Every route is admin-only unless it declares `@Roles("user")`, for any logged-in user, or `@Public()`, for anyone. Admins pass every role check.

## Accounts

- `users` is the user record, which other modules read; it has no routes. `accounts` holds every route on a user: `AccountsController` for the caller (`PATCH /users/me`) and `AccountsAdminController` for admins (`/admin/users`). `AccountsService` is the only place a user's status, tier or existence changes.
- Each user has a status, `pending`, `active` or `disabled`, and a tier, `default` or `elevated`. Signing up makes a `pending` user, logged in at once; a user an admin creates starts `active`. Only `active` users can submit jobs or create API keys. A deploy's `node dist/migrate.js` creates the first admin from `ADMIN_EMAIL` and `ADMIN_PASSWORD` while there is no active admin. Tiers are not used yet: the frontend neither shows nor sets them, so every user it makes stays on `default`.
- Admins change them with `PUT /admin/users/:id/status` (approve, reject, disable, enable; nothing goes back to `pending`) and `PUT /admin/users/:id/tier`. The tier survives disable and enable. `PATCH /admin/users/:id` edits only name and email.
- Disabling revokes the user's API keys and ends their sessions, and login answers 403 `ACCOUNT_DISABLED` once the password matches. An access token already issued keeps working until it expires, up to 15 minutes. Enabling again restores no keys.
- Admins can't change their own status or delete themselves, and the last active admin can't be disabled or deleted.

## Database

- `compose.yaml` runs Postgres 18. `pnpm db:push` syncs the `*.table.ts` files into it.
- Deploys apply the migrations in `drizzle/` with `node dist/migrate.js`, before the backend starts. `pnpm db:generate` writes the migration for a table change; `test/e2e/migrations.e2e-spec.ts` fails while one is missing, since it migrates an empty database and expects push to find nothing left to do. A generated migration is reviewed like code: a rename can come out as a drop and an add.
- `pnpm db:seed` adds the active `admin@example.com`, `ada@example.com` (elevated tier) and `alan@example.com`, the pending `katherine@example.com` and the disabled `charles@example.com`, all with the password `password`.
- The app boots without a reachable database or Valkey; `/api/health/ready` answers 503 until both are up.

## Valkey

- `compose.yaml` runs Valkey 9, which `VALKEY_URL` in `.env.example` points at. `ValkeyModule` provides the client, `Valkey` from `iovalkey`: import the module and inject it with `@InjectValkey() valkey: Valkey`.
- It holds short-lived state that may be lost, such as the hourly job counts: there is no volume, so a new container starts empty.
- Without it, the app still boots and reconnects on its own, but isn't ready (503 `Valkey unavailable`). A command fails at once while Valkey is unreachable, and one in flight when the connection drops fails too, rather than be resent after the reconnect.

## DTCC Engine

DTCC Engine runs Datasets as jobs. `/api/datasets` lists them without a login, and `/api/jobs` submits, follows and downloads a user's jobs. The browser never calls the engine: its one shared token gives access to every job, so only the backend holds it.

- **Configuration:** `ENGINE_URL` and `ENGINE_API_TOKEN`. Left empty, the backend still boots, warns once, and answers the engine routes with 503; health is unaffected. `GET /api/health/engine`, without a login, answers whether the engine is reachable (`ok` or `unavailable`), which readiness leaves out. To run both locally, start `pnpm dev:engine` and set `ENGINE_URL=http://127.0.0.1:8000` and `ENGINE_API_TOKEN=local-dev-engine-token` in `.env`.
- **Failures:** `EngineClient` logs why a call failed and throws `EngineUnavailableError`, a 503 unless the caller catches it. The engine's rejections of a job's parameters become a 400.
- **Hourly limit:** each user can submit `JOB_LIMIT_PER_HOUR` jobs (10 by default) per clock hour of the backend's clock, admins included. Past it, `POST /api/jobs` answers 429 `TOO_MANY_REQUESTS` with the minutes until the next hour, and nothing reaches the engine. Every job the engine accepted counts, including one whose queuing it couldn't confirm; a submission refused before or by the engine, or that never reached it, doesn't. `JobLimit` keeps the counts in Valkey (`job-limit:<userId>:<hour>`), so without Valkey submissions answer 503.
- **Artifact formats:** each Dataset lists, per product, the formats of an extra file a job can add to its package (`artifactFormats`, from Core's export capabilities in the engine's catalog; empty from an engine on an older Core). A job's optional `artifactFormat` is stored with it and sent to the engine as `artifact_format` only when set, since an older engine rejects the field. The backend checks only that it's a format name, not that the Dataset offers it.
- **Jobs update when they are read.** The engine never notifies and lists no jobs, so each job row keeps the engine's id for it, and reading an unfinished job (`GET /api/jobs/:id` or the list) asks the engine first. While the engine is down, a read answers the last stored state.
- **A job is `completed` once its package is stored.** The read that sees the engine finish downloads the package into `PACKAGE_STORAGE_DIR` first (`.data/packages` by default), so a completed job's download never depends on the engine. The engine deletes its copy after 30 days, so a job nobody reads for that long is lost. Will switch to object storage later.
- **A job's artifact:** `GET /api/jobs/:id/artifact` serves the extra file in a completed job's package, the manifest's `derived` artifact, with its format's media type; a format the backend doesn't know goes out as `application/octet-stream`. `PackageStorage` reads it out of the stored ZIP with yauzl, without unpacking the rest; a package without one answers 404. `GET /api/jobs/:id/artifact/metadata` gives what the map needs from the manifest: an image's corners in longitude and latitude, and its legend.

## The agent

A chat where a user asks in plain language and a language model answers. `POST /api/chats` starts a chat with its first question and `POST /api/chats/:id/questions` takes the next ones; the answer is written in the background and watched on a stream. `GET /api/chats/:id/turns` returns a chat's latest fifty turns, oldest first, each with its question and its answer; a last turn with no answer is still being answered.

- **Kept chats:** a chat belongs to its user and to the project its first question was asked in, or to none, and is titled with that question. `GET /api/chats` pages through the chats, the one asked in last first, and takes `projectId` for one project's. `PATCH /api/chats/:id` renames a chat; `DELETE /api/chats/:id` removes it with its turns, and nothing else. A deleted project leaves its chats with no project and the project's name as text, which a chat says with `projectDeleted`: they can be read, and a question to one answers 403.
- **Configuration:** `MODEL_PROVIDER` (only `bedrock`), `MODEL_ID` and `MODEL_THINKING_LEVEL`, with `AWS_REGION` and `AWS_BEARER_TOKEN_BEDROCK` for Amazon Bedrock. The agent is available when these name a model: the backend sends the model nothing until a question is asked. Left empty or set wrong, the backend still boots and warns once, `GET /api/chats/availability` answers `false`, and a question answers 503. Settings that name a model that does not answer, such as a wrong key, show only when a question is asked: its answer ends unfinished.
- **A turn** is one question and everything done to answer it: a row in `chat_turns` (`queued`, `running`, `done` or `failed`) with the question, where it was asked (`context`), and the answer with its offers once the turn has ended. An answer has no ending of its own: a `done` turn's is finished and a `failed` turn's is unfinished, with the text it had, which can be none. A check keeps the two together, so a turn has an answer exactly when it has ended. Each question is stored as a queued turn, the first in the same transaction as its chat, and the route answers with the turn; it never waits for the model. A chat has one unfinished turn at a time, which a partial unique index enforces, so a second question meanwhile answers 409.
- **Turns run in this process**, driven by a BullMQ queue on Valkey with a connection of its own. Postgres is the source of truth: a task carries only the turn's id, and turns that have not ended are added again a second after boot and every minute, so a Valkey that lost everything loses no turn. A turn cut off by a restart starts again from the stored chat, three starts at most. A start that breaks off on an error that is not the model's, such as a database error, puts the turn back to `queued` and throws, and the queue starts it again after 2 seconds, then after 4 (the task's `attempts` and `backoff`); the third start to break off ends the turn as `failed`. `chat_turns.attempts` counts every start, a restart's too, and alone decides when a turn is given up: a task the queue gives up earlier leaves its turn for the next sweep.
- **The stream:** `GET /api/chats/turns/:id/stream` sends server-sent events as `chatStreamEventSchema` describes them. What a running turn has produced is kept in this process's memory (`TurnStreams`) until a minute after it ends, so every connect gets the answer from its start and then what follows. A comment line is sent after 20 seconds of silence, which keeps a proxy from closing the response. The answer stored on the turn is the only lasting copy.
- **Tools:** between requests the model can call tools (`modules/chats/tools`), each a class listed in `tools.ts`. The answer is what the model writes in its last step: what it writes before calling a tool is kept with that step's calls for the model to read again, and the streams are told to drop it (`start-over`). `run_dataset` starts an ordinary job on an area of the version that was open, through `JobsService`, and the turn waits for it by reading it.
- **Steps and tool calls:** a request to the model that called tools is a step: a row in `chat_steps` with what the model wrote before its calls, and a row in `chat_tool_calls` for each call with its result, at its `position` among the step's calls. Neither is ever shown: the turns route returns questions and answers only. A step's row is stored together with the first of its calls to have results, so a chat holds no step without a call. The model reads a turn again as its question, then each step in the order it was stored, as its text and its calls in the order it made them followed by their results, then the answer. A call that ran a job keeps the job, what it holds in a few words and the area it was run on (`job_id`, `job_about`, `area_id`); a job or an area that is deleted empties its column and leaves the call.
- **Offers:** a tool's result can carry offers, the buttons an answer shows (`offerSchema`: show a result on the map, download a job's package or its file). `run_dataset` offers what its job's file allows; the turn stores with its answer what its calls offered, and the model never sees them, so it cannot make one. A job keeps no area, so the chat keeps the area each result was run on with its tool call. `add_layer` adds a result as a layer of that area, in the open version only, shows the area if it was hidden, and adds no second layer for a result that is one; the answer then offers the map for that result no more. `update_layer` shows or hides one layer, named by its result or by a name no other layer of the area has. `offer_result` puts the buttons of a result that exists already on the answer, for a request such as "give me the file"; it makes nothing. A result whose area was deleted is still the chat's, with no area: `run_code` reads it and keeps a file made from it with no area, `offer_result` offers its downloads and not the map, and `add_layer` refuses it.
- **Areas and place names:** `find_place` looks a name up through `GeocodingClient` (`infra/geocoding`), a Nominatim server's search, anywhere; `GEOCODING_URL` names the server and defaults to the public one. An area's size is what the workspace shows for it in Sweden, that of its EPSG:3006 bounds, and its size on the ground elsewhere (`common/geo/metres.ts`); the 250 m box is measured on the ground. A place whose box would cross the date line or lie beyond 85 degrees is left out. It gives the model the places the name can mean, a point as a box of 250 m, and creates nothing. `create_area` creates an area in the open version from a box in degrees or from the user's saved area of a name, through `AreasService`, and refuses one above 25 km²; the `tool-finished` event then carries `createdAreaId`, which a workspace watching the answer opens; it is sent to the streams open at that moment and left out of a replay. A name that several saved areas or several areas of the version have is refused. `update_area` renames an area of the open version and shows or hides it.
- **Runs are reused:** before it starts a job, `run_dataset` looks for a job of the same user with the same Dataset, parameters and format, in any chat. A completed one is used and a running one is joined, unless the model asks for a fresh run. One turn starts at most three jobs, kept on the turn (`started_jobs`). A turn that starts again goes back to the jobs its earlier start left, whatever became of them; a reused job is not counted.
- **Code over results:** `run_code` runs a Python script the model wrote in a code sandbox, Amazon Bedrock AgentCore Code Interpreter, through `SandboxClient` (`infra/sandbox`). The backend writes the files of the results the call names into the session, as `<name>.<format>`, and hands the model what the script printed; nothing in the backend reads a result's contents. A call may name the chat's own results and the layers of the open area; `add_layer` and `offer_result` take the same results, and `ChatResults` (`tools/chat-results.ts`) is the one place that decides which. A turn has one session, started at its first call and stopped when the turn ends, so files stay between calls. The sandbox has no internet: `pyproj` is installed from package files under `PACKAGE_STORAGE_DIR/sandbox-packages` (`scripts/fetch-sandbox-packages.sh` fetches them), and is not available when they are missing. The sandbox is on when `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are both set, and runs in `AWS_REGION`; it signs with that key and nothing else (with `AWS_SESSION_TOKEN` for a temporary one), and the key can be another account's than the model's. With either half missing it is off, whatever else could sign a request, and the tool tells the model that working on results is not available. With a key that does not work the backend still boots and the tool tells the model the sandbox is not reachable. After a script the backend flushes the files the script left open, so what it wrote is on disk before a file is read back; a file that is still empty is not kept, and none of a call's files is kept when one of them could not be flushed. One call sends at most 100 MB of result files, one at a time. A shutdown waits up to ten seconds for running turns to stop their sessions; one that is not stopped ends by itself after two hours. Scripts and what they print are kept with the chat's tool calls and never sent to the browser.
- **Files the agent makes:** a script's `outputs` (a geojson, csv, pdf or png it wrote, each with a title) are read back from the session and kept as agent results (`modules/agent-results`): a row in `agent_results` with the chat, the result it was made from and that result's area, and a file under `PACKAGE_STORAGE_DIR/agent-results`, apart from the job packages. An agent result's id works where a result's does: `run_code` can read it and `add_layer` can add it. A layer shows either a job or an agent result (`layers.job_id` or `layers.agent_result_id`, exactly one); only a geojson agent result goes on the map, so `LayersService` refuses any other as a layer with 400, for the layers route and `add_layer` alike. `GET /agent-results` lists the caller's and `GET /agent-results/:id/file` downloads one. An agent result outlives its chat: a deleted chat empties its `chat_id`, as a deleted project does a chat's `project_id`, and the file stays.
- **How a turn ends:** a step's request to the model is given up when nothing has arrived from the model for 60 seconds, counted first from when the request is sent. A step that keeps producing is not cut off; its output token limit bounds its length. A request that fails or is given up ends the turn as `failed`, its answer unfinished with the text it has, and so does a turn at ten steps. A failed request never starts the turn again, which would repeat its tools and their cost; what can be sent again, the model client has sent again by then. One start of a turn waits up to 60 minutes for jobs, over all its steps, then ends unfinished and leaves them running. Tool calls are stored only together with their results, so a chat never holds a call without one and always takes the next question; a call that is done is stored before the wait for another call's job begins and the waiting calls after it, so a restart during that wait does not repeat what it did: the turn that starts again reads the step with the calls it had stored. A tool checks that its turn was not stopped just before it changes anything. These limits are constants in `chats.constants.ts`.
- **The model client** (`infra/model`) runs one request to the model and streams what it produces; the loop between requests is `TurnRunner`'s. What it does not pass on, thinking and the fragments of a tool call, it reports as `progress`, so the loop can tell a model at work from a silent one. A request that fails throws, and so does one that is stopped. The AWS SDK's standard retry sends a request again, three attempts in all with seconds of backoff between them, inside the step's first 60 seconds, when it was throttled or the service failed before any of the answer arrived; a request the service rejects as invalid and a stream that breaks off are not sent again. Each request's token counts are stored on the turn with its provider and model.

## Tests

- **Unit** (`src/**/*.spec.ts`): next to the code, no database.
- **E2E** (`test/e2e/*.e2e-spec.ts`): Supertest against the real app, built by `createTestApp()` exactly as `main.ts` builds it. Needs Docker.
  - One Valkey container per run, shared by every file, so keys must carry something unique to the test, such as a user id. The client connects in the background and fails commands until it has, so a file whose first command needs Valkey calls `waitForValkey(app)` after `createTestApp()`.
  - One Postgres container per run. The schema is pushed once into a template database, and each file clones its own copy, so files run in parallel. Tests inside a file share it: call `truncateAllTables()` in `beforeEach`.
  - `authHeader("admin")` signs a token for a user that doesn't exist. The guard never looks users up, so access tests need no rows. When the row matters, create the user through `UsersService` and pass its id: `authHeader("user", { userId })`.
  - `.env` is ignored; `JWT_SECRET` is random per run.
  - DTCC Engine is a stub (`test/helpers/stub-engine.ts`): a local HTTP server answering with the engine's shapes, set by each test. Config is read when `app.module.ts` is imported, so a file starts the stub and sets `ENGINE_URL` before importing `createTestApp` (`jobs.e2e-spec.ts`). Other files run with no engine configured.
  - The model is scripted (`test/helpers/scripted-model.ts`): `createTestApp({}, (builder) => builder.overrideProvider(MODEL_CLIENT).useValue(model.client))`, and each test queues what the next request answers, or that it fails (`chats.e2e-spec.ts`). No test calls a real model. The code sandbox is a fake behind `SandboxClient` (`test/helpers/fake-sandbox.ts`), overridden the same way (`chat-code.e2e-spec.ts`). `openStream()` in `test/helpers/event-stream.ts` reads a turn's stream while it is still open. A turn here first reads a job it waits for after 250 ms, not a second (`test/setup-env.ts`), since the stub engine's jobs end when a test says so, and the queue starts a turn again 50 ms after a start that broke off, not 2 seconds.
  - APISIX's Admin API is a stub too (`test/helpers/stub-gateway.ts`), set up the same way (`keys.e2e-spec.ts`). Without it, the backend runs with no gateway, as other files do.
  - Vitest clears every mock's calls before each test, so a spy set in `beforeAll` has no calls left by the time a test reads it.

## Commands

From the repo root:

| Command                                                 | Purpose                                        |
| ------------------------------------------------------- | ---------------------------------------------- |
| `pnpm dev:backend`                                      | Backend in watch mode (builds contracts first) |
| `pnpm db:push` / `pnpm db:seed` / `pnpm db:reset`       | Sync tables / seed / recreate and do both      |
| `pnpm --filter backend test:watch`                      | Unit tests in watch mode                       |
| `pnpm test:e2e`                                         | All e2e tests                                  |
| `pnpm --filter backend test:e2e users`                  | E2E files whose name matches `users`           |
| `pnpm --filter backend exec vitest --project e2e users` | The same, in watch mode                        |

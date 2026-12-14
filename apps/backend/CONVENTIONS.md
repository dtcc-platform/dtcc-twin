# Backend conventions

## Rules

### Modules

- A module is `src/modules/<name>/` with `.controller.ts`, `.service.ts`, `.repository.ts`, `.table.ts` and `.module.ts` by default, can also include other files as needed. Only repositories touch the database.
- Other modules use a module's exported service, never its repository (`UsersModule` exports `UsersService`).
- Dependencies point one way: a module never imports a module that depends on it, and `forwardRef` is not the fix. When a change must reach several modules, the operation lives in a module above them, as `accounts` sits above `users` and `auth`.
- `users` is the user record that every module reads, and has no routes. Every route on a user is in `accounts`, and only `AccountsService` changes a user's status, tier or existence, because those reach every module that depends on the user.
- Side effects that remove access (sessions, gateway keys) are explicit calls in a fixed order, the gateway before the database: a failure then leaves access as it was, and a retry finishes the job. Side effects that can happen later, such as emails or audit entries, go through events.

### Routes

- Every handler declares `@Serialize(schema)` for its response, `@FileResponse(...mediaTypes)` when it returns a `StreamableFile`, `@EventStreamResponse(schema)` when it streams server-sent events, or `@HttpCode(HttpStatus.NO_CONTENT)` and no body. Every `@Body`, `@Query` and `@Param` takes `{ schema }` from `@repo/contracts`. `test/e2e/contract-coverage.e2e-spec.ts` enforces both.
- A handler that streams events is an `@Sse()` route returning `toEventStream(events, schema)`, which checks each event against the schema and sends the heartbeat; a check that refuses with an error goes in a guard, since with an interceptor in the chain (the global serializer is one) Nest opens the stream before an async handler is done. The stream only shows work that runs elsewhere, so a client that disconnects stops nothing (`chats.controller.ts`).
- Routes about the caller use `me` or no id at all (`PATCH /users/me`, `/settings`) and take the user from `@CurrentUser()`, never from the URL. Declare static segments such as `me` before `:id`.
- A route lives in the module that owns the last noun in its path: `/admin/users/:id/status` in `accounts`, `/auth/sessions` in `auth`.
- A module's routes for the caller and its admin routes on other users' data are separate controllers in `<name>.controller.ts`: `<Name>Controller`, and `<Name>AdminController` on `admin/<resource>`. A module gets an admin controller only when admins need routes of their own.

### Data

- Tables use `snakeCase.table`, ``id: uuid().primaryKey().default(sql`uuidv7()`)`` and `...timestamps`. Foreign keys state their `onDelete` and get an index.
- Every table is listed in `src/infra/database/relations.ts`, even one without relations.
- Repositories return contract types, not rows: map each row and turn dates into ISO strings. Secrets such as `passwordHash` leave the repository only through a method made for them.
- Queries on user-owned rows filter by the owner, so another user's row is simply not found (see `items.repository.ts`).
- An empty PATCH changes nothing and answers the current record; Drizzle rejects an empty `SET`, so repositories return early.
- Stored timestamps are written and compared with the database clock (``sql`now()` ``), not `new Date()`.
- No TypeScript `enum` (lint): use a zod enum from contracts.

### Migrations

- A migration merged into `develop` is final: never edit or delete it. A later change gets a migration of its own.
- Until then, a branch's own migrations are drafts. Each commit carries the migration for its table changes, so `pnpm check` passes. Before the merge request, delete the branch's own migrations and run `pnpm db:generate` once, so the merge request adds a single migration.

### Errors

- Don't catch database errors; the exception filter already maps them to 409 and 503.
- Throw Nest's HTTP exceptions (`NotFoundException`, …). Add `withErrorCode()` only when a client must tell apart two failures with the same status; the code goes in the contracts' `errorCodeSchema` first.

### Config

- Read configuration through `ConfigService` only; lint forbids `process.env` outside `src/config/`. Constructors inject `ConfigService<Env, true>`; elsewhere annotate with `EnvConfigService`.

### Tests

- Each route covers its success path, validation failure, access (401/403) and not found where it applies.

## Recipes

### Add a module

1. Write its contracts ([contracts recipe](../../packages/contracts/CONVENTIONS.md#recipe-contracts-for-a-new-module)).
2. Write `test/e2e/<name>.e2e-spec.ts` for the first route and watch it fail. `items.e2e-spec.ts` shows the setup, including two users for ownership checks.
3. Add `<name>.table.ts`, list it in `relations.ts`, and run `pnpm db:push`. Before review, run `pnpm db:generate` for its migration.
4. Add the repository, service and controller. `items` shows a user-owned resource; `accounts` shows admin CRUD in a separate admin controller.
5. Add `<name>.module.ts` and import it in `app.module.ts`.
6. Repeat 2 and 4 route by route. Seed a few rows in `scripts/seed-data.ts` if they help development.

### Add a tool for the agent

A tool is an ability the model can call that is not a Dataset; a new Dataset reaches the agent through the catalogue with no change here.

1. Write `src/modules/chats/tools/<name>.tool.spec.ts` first: success, a refused call, invalid input.
2. Add `<name>.tool.ts`: an injectable class implementing `Tool`, with a name, a description that says when to use it, a zod input, a label and `execute`. It calls the service of the module that owns the data and gets the user and the open version from its context, never from its input. It throws Nest's HTTP exceptions to refuse; the message goes back to the model.
3. Add the class to `toolClasses` in `tools.ts`.

### Add a column

1. Add it to the table and run `pnpm db:push`. Before review, run `pnpm db:generate` for its migration.
2. Add it to the contract, then to the repository's row mapping.

### Add an environment variable

1. Declare it in `src/config/env.schema.ts` and add the same line to `.env.example`.
2. Read it with `config.get("NAME", { infer: true })`.

### Change who can call a route

1. Add `@Roles(…)` or `@Public()` to the handler, or to the controller for all of its routes.
2. Cover the new access rule in the module's e2e spec.

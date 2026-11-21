# 01 — Project skeleton

- Owner: shira chen
- Status: in progress
- Related SPEC sections: 2.2, 2.5, 5.3, 5.4, 5.5, 6, 7, 8, 10, 11, 12 (D24, D25, D26, D31–D39, D42)

## Goal

A runnable, tested Express and TypeScript (`strict`) foundation that the two later features build on: the folder structure by layer, `app.ts` and `server.ts`, the MongoDB connection, validated environment variables, custom error classes with one central error handler, the Zod validation middleware, the `authenticate` and role-guard middleware, a public `GET /health` endpoint, and the Jest test setup.

Register/login, movies and reviews are **not** part of this feature. Swagger generation, refresh tokens and a generic base controller are not part of it either (all three are [Open] in SPEC section 14).

## Requirements

Each line points to the SPEC decision it implements. Lines marked **(new)** are assumptions that SPEC does not state; they were approved by the team in the planning review.

1. Layers `routes` → `controllers` → `services` → `repositories` → `models`; folders by layer (D32, D33).
2. Controllers handle HTTP only. Role checks are middleware. Ownership checks will live in services (D34). No ownership logic exists yet.
3. Custom error classes thrown by code, converted by **one** central error-handling middleware (D34, D24). Response format `{ "error": { "code", "message", "details?" } }`, with `details` only for validation errors (SPEC 5.3).
4. Status codes follow SPEC 5.4 (D25): 400 validation, 401 missing/invalid/expired token, 403 role not allowed, 404 not found, 409 conflict, 500 unexpected.
5. Error codes **(new)**: `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INTERNAL_ERROR`.
6. `app.ts` builds the Express app with no port and no database. `server.ts` connects to MongoDB and listens (D34).
7. Services get repositories through constructors, wired in one place, `src/container.ts` (D34). The container is empty in this feature because no service exists yet.
8. Zod validates body, path and query at the API boundary. Unknown fields in a **body** are rejected with 400 (D31, D39, SPEC 5.5). Unknown **query** parameters are **not** rejected in this feature; the movies feature decides that.
9. JWT access token sent as `Authorization: Bearer <token>`, payload `sub` and `role`, secret from `JWT_SECRET`, no database lookup per request (D26, SPEC 6). The Bearer scheme is confirmed by the team (it was [Proposed] in SPEC 6).
10. Environment variables use Node's native `--env-file` support, no `dotenv` (SPEC 11). The app fails fast when a required variable is missing or invalid.
11. Express **4** (the lecturer's slides use Express 4 types, SPEC 11) with an `asyncHandler` wrapper, because Express 4 does not forward rejected promises to the error handler. **(new)**
12. Logging is `console.error` only, no logging library. **(new)**
13. Jest with `ts-jest`, `supertest` and `mongodb-memory-server` (D35, D36).
14. `GET /health` is a public infrastructure endpoint. It has a small controller and **no service or repository**, because it has no business rule and no data. This is an approved exception to the "do not skip layers" rule in CLAUDE.md section 3, recorded in `SPEC.md` (decision D42) and in `CLAUDE.md` before any code is written. **(new)**
15. Unknown routes return 404, a malformed JSON body returns 400, and a request body over the size limit returns 400 `VALIDATION_ERROR` with the message "Request body too large". No new status code is added to SPEC 5.4. **(new)**
16. No test-only seam in `app.ts` (no `extraRoutes` option). Middleware is tested with small test-local Express apps; `createApp()` is tested as it is.
17. `package-lock.json` is committed, so both team members install the same versions. **(new)**

### Environment variables

| Variable | Required | Default | Rule |
|---|---|---|---|
| `PORT` | no | `3000` **(new)** | integer 1–65535 |
| `NODE_ENV` | no | `development` | one of `development`, `test`, `production` |
| `MONGODB_URI` | yes | none | non-empty string |
| `JWT_SECRET` | yes | none | **at least 32 characters, in every environment including tests** (tests use a long test secret) |
| `JWT_EXPIRES_IN` | no | `1h` | a number plus a unit (`ms`, `s`, `m`, `h`, `d`, `w`, `y`), for example `1h`, `30m`, `7d` (SPEC 6: 1 hour, configurable). A bare number such as `3600` is rejected, because `jsonwebtoken` reads a bare string as milliseconds. This is stricter than "accepted by the JWT library" on purpose. |

`.env.example` lists all five with placeholder values and never contains a real secret. The placeholder for `JWT_SECRET` is `change-me` (9 characters) with a comment that it must be replaced by a random value of at least 32 characters. It is **deliberately shorter than 32 characters**, so the environment validation rejects it and the app refuses to start until the placeholder is replaced. A copied `.env.example` can therefore never run with a guessable secret. `.env` stays ignored by `.gitignore`.

### `.gitignore` check

The existing `.gitignore` was read. It already ignores `.env` and `.env.*` (with `!.env.example` kept), `dist`, `node_modules/` and `coverage`. Nothing has to be added for this feature. `package-lock.json` is not ignored, which is what we want.

## API contract

Only one endpoint exists in this feature.

| Method and path | Who | Success | Notes |
|---|---|---|---|
| `GET /health` | anyone, no token | `200` with `{ "status": "ok" }` | Does not touch the database. It reports that the process is up, not that MongoDB is reachable. |

Every other path returns the standard 404 error. Error responses always use the SPEC 5.3 format, for example:

```json
{ "error": { "code": "NOT_FOUND", "message": "Route not found" } }
```

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Validation failed",
             "details": [ { "field": "title", "message": "Required" } ] } }
```

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request body too large" } }
```

## Design

### Folder layout

```
src/
  app.ts                 createApp(): builds the Express app, no listen, no DB
  server.ts              loads env, connects DB, listens
  container.ts           the single place that wires repositories into services (empty for now)
  config/
    env.ts               parseEnv(raw) and env = parseEnv(process.env), fails fast
    database.ts          connectDatabase(uri), disconnectDatabase()
  routes/
    index.ts             mounts routers on the app
    health.routes.ts
  controllers/
    health.controller.ts
  services/              (.gitkeep)
  repositories/          (.gitkeep)
  models/                (.gitkeep)
  middlewares/
    authenticate.ts
    requireRole.ts
    validate.ts
    errorHandler.ts
    notFound.ts
  errors/
    AppError.ts          base class and the five subclasses
    index.ts
  utils/
    asyncHandler.ts
  types/
    express.d.ts         adds req.user to Express.Request
    auth.ts              ROLES, Role and AuthUser (shared by authenticate, requireRole and later features)
tests/
  setup/
    env.ts               sets test environment variables (Jest setupFiles)
    mongo.ts             start/stop helpers for mongodb-memory-server and the test connect helper
                         (passes runtimeAdapters: { os }, see Plan review finding 12)
  unit/
  integration/
  api/
```

### Environment parsing (`src/config/env.ts`)

- `parseEnv(raw)` is an **exported pure function**. It validates the five variables with Zod, applies the defaults and returns a typed object. On failure it throws an `Error` whose message lists every invalid variable (names only, never the values, so a secret is not leaked into logs).
- `export const env = parseEnv(process.env)` runs once when the module is first imported. A missing or invalid variable therefore stops the app at start-up.
- The failure tests call `parseEnv` with their own objects and never touch `process.env`.
- An empty or whitespace-only value counts as **not set**: defaults apply, and a required variable is reported as missing. So a line like `PORT=` in a `.env` file gives the default. **(new)**
- The error has the form `Invalid environment variables: JWT_SECRET must be at least 32 characters; PORT must be an integer from 1 to 65535`. All messages are written by hand in the schema, so no Zod default text can include a received value.
- `MONGODB_URI` is only checked for being non-empty (no scheme check), as in the table above.
- A test reads `.env.example` and checks that it lists exactly the five variables, that `parseEnv` rejects it as it is **only** because of `JWT_SECRET`, and that it is accepted once the placeholder is replaced. So the file cannot drift away from the validation rules.
- Consequence: any test that imports a module that imports `config/env.ts` needs a valid environment first. `tests/setup/env.ts` (Jest `setupFiles`) sets one, with a test secret of at least 32 characters.

### Error classes (`src/errors/`)

`AppError extends Error` with `statusCode`, `code`, `message` and optional `details`. Subclasses:

| Class | Status | Code |
|---|---|---|
| `ValidationError` | 400 | `VALIDATION_ERROR` |
| `UnauthorizedError` | 401 | `UNAUTHORIZED` |
| `ForbiddenError` | 403 | `FORBIDDEN` |
| `NotFoundError` | 404 | `NOT_FOUND` |
| `ConflictError` | 409 | `CONFLICT` |

`details` is only accepted by `ValidationError`: `Array<{ field: string; message: string }>`.

### Middleware

- **`errorHandler`** (the only place that builds error responses):
  - `AppError` → its status and the error format.
  - A malformed JSON body (`express.json()` error with `type === 'entity.parse.failed'`) → 400 `VALIDATION_ERROR`, message "Malformed JSON body".
  - A body over the size limit (`type === 'entity.too.large'`) → 400 `VALIDATION_ERROR`, message "Request body too large". The default `express.json()` limit (100 kb) is kept.
  - Anything else → 500 `INTERNAL_ERROR` with the generic message "Internal server error". The real error is written with `console.error`. No stack trace and no original message in the response.
  - If headers were already sent, it passes the error to Express's default handler.
- **`notFound`**: runs after all routes and calls `next(new NotFoundError("Route not found"))`.
- **`asyncHandler(fn)`**: wraps an async handler so a rejected promise goes to `next(err)`.
- **`validate({ body?, params?, query? })`**: runs each given Zod schema, replaces the request value with the parsed result, and on failure calls `next(new ValidationError(details))`. `details[].field` is the dotted Zod issue path with no source prefix (confirmed by the team). Body schemas are written strict (`z.strictObject` in Zod 4, the same as `.strict()`), so unknown fields fail with 400; each unknown key is reported as its own detail with the message "Unknown field". When the whole value is invalid and Zod gives no path (for example a body that is an array), `field` is the source name (`body`, `params` or `query`). The problems of all sources are reported together in one `ValidationError`, and the request is only changed when every source is valid. Query schemas are not strict, so an unknown query parameter is not rejected (and is dropped from the parsed query). Malformed ids (path parameters) are also 400, using a shared object-id schema added when the first id route exists.
- **`authenticate`**: reads `Authorization`. No header, a scheme other than `Bearer`, an empty token, a bad signature, an expired token, or a payload without a valid `sub` and a `role` of `user` or `admin` → `UnauthorizedError`. The token is verified with `algorithms: ['HS256']` pinned **(new)**. On success it sets `req.user = { id, role }` (only those two values; other claims are ignored). It never queries the database (SPEC 6). It reads the secret from `env.JWT_SECRET`.
  - Every failure gives the same `401 UNAUTHORIZED` with the one generic message "Authentication required". The reason (missing header, wrong scheme, bad signature, expired, wrong algorithm, bad claims) is never exposed, and the library's error message is never echoed.
  - The scheme `Bearer` is matched in any letter case (HTTP schemes are case-insensitive) **(new)**. Exactly one token is allowed.
  - A token must carry `exp` **(new)**: SPEC 6 gives every token a lifetime, and a token without `exp` would never expire. Tokens with an `nbf` in the future are rejected by the library check. `sub` must be a non-empty string and `role` exactly `user` or `admin`.
  - Algorithm pinning is covered by tests for HS384 and HS512 (right secret) and for `alg: none`, with and without a signature part. A mutation check showed that widening the list, or dropping the `algorithms` option (library default accepts HS384 and HS512), makes the tests fail.
- **`requireRole(...roles)`**: no `req.user` → `UnauthorizedError` (fails closed). A role not in the list, or a role value it does not know → `ForbiddenError` with the generic message "Forbidden"; it never says which role would be needed. Otherwise `next()`. Calling `requireRole()` with no role throws when the route is set up, so a route can never silently allow nobody **(new)**.
- **Typing of `req.user`**: a global `Express.Request` augmentation in `src/types/express.d.ts`, with the types in `src/types/auth.ts`. Plain `ts-node` (used by `npm run dev` through nodemon) does not load `.d.ts` files from `include`, and fails with `TS2339: Property 'user' does not exist`. So `tsconfig.json` has `"ts-node": { "files": true }`. This was checked with the real nodemon and ts-node command, with a negative control that reproduced the error without the option. Trade-off: ts-node loads all included files at start-up (slightly slower start); the alternatives were an augmentation inside a `.ts` module (order-dependent: fails under ts-node in any file that reads `req.user` without importing it) and no augmentation with a typed accessor on `res.locals` (untyped `any`, less idiomatic).

### Health endpoint

`health.routes.ts` maps `GET /health` to `health.controller.ts`, which answers `200 { "status": "ok" }`. There is no service, no repository and no database call.

### Wiring in `createApp()`

`express.json()` → routes (`/health`) → `notFound` → `errorHandler`. The order matters: `errorHandler` is last.

### Database

`connectDatabase(uri, options?)` calls `mongoose.connect(uri, options)` and rejects on failure. The optional second parameter is Mongoose `ConnectOptions`. There is **no default workaround** in production code. `disconnectDatabase()` closes the connection. `server.ts` calls `connectDatabase(env.MONGODB_URI)` with no options, and on failure logs with `console.error` and exits with a non-zero code. Graceful shutdown is out of scope.

### Tooling

TypeScript with `strict: true`, CommonJS output to `dist/` (the package has no `"type": "module"` and `module` is `node16`, so `.ts` files compile to CommonJS; checked by building a small file and loading it with `require()`).

Two TypeScript config files:
- `tsconfig.json`: used by the editor, `ts-jest` and type-checking. It includes `src` and `tests`, with `isolatedModules: true` and `rootDir: "."` (needed with `module: node16` under `ts-jest`). It also has `"ts-node": { "files": true }` so that `ts-node` (nodemon, `npm run dev`) loads `src/types/express.d.ts`; without it `req.user` does not type-check under `ts-node`.
- `tsconfig.build.json`: extends the first one, `rootDir: "src"`, includes only `src`. It is used by the build script so that tests are not compiled into `dist/` and the output is `dist/server.js`.

Scripts (final names are set in the implementation and written into the README and CLAUDE.md section 9 only after they have actually run): dev (nodemon with ts-node and `--env-file`), build, start, test, lint. ESLint flat config with `typescript-eslint`.

A `typecheck` script (`tsc --noEmit`) is added **in task 3**, together with the first TypeScript files, and not in task 2. Reason it exists: `ts-jest` runs with `isolatedModules: true`, so it does not type-check the tests; `typecheck` does, for `src` and `tests`. Reason it comes in task 3: with no `.ts` file yet, `tsc` fails with `TS18003: No inputs were found` (checked), and no commit should contain a script that is known to fail.

### Dependencies (approved list; installed only in the implementation step)

| Package | Type | Reason | Source |
|---|---|---|---|
| `express` (v4) | prod | HTTP framework | Lecturer |
| `mongoose` | prod | MongoDB access | Lecturer |
| `zod` | prod | Validation and environment parsing | Lecturer |
| `jsonwebtoken` | prod | Verify JWTs in `authenticate` (signing is added with login) | **Not in SPEC 11**; the lecturer names JWT but no library. Approved by the team |
| `typescript` | dev | Strict-mode compiler | Lecturer |
| `ts-node` | dev | Run TypeScript in dev; Jest loads `jest.config.ts` through it | Lecturer |
| `nodemon` | dev | Restart on change | Lecturer |
| `jest`, `ts-jest` | dev | Test runner and TypeScript transform | Lecturer |
| `eslint` | dev | Linting | Lecturer |
| `typescript-eslint`, `@eslint/js` | dev | ESLint needs them to lint TypeScript | **Not in SPEC 11**. Approved by the team |
| `supertest` | dev | HTTP tests | Supporting library, SPEC 11 [Proposed], approved |
| `mongodb-memory-server` | dev | In-memory MongoDB for integration tests (D36) | Supporting library, SPEC 11 [Proposed], approved |
| `@types/node`, `@types/express` (v4), `@types/jest`, `@types/supertest`, `@types/jsonwebtoken` | dev | Type definitions required by `strict` | **Not in SPEC 11**. Approved by the team |

Not in this feature: `bcrypt` (comes with register/login), `swagger-ui-express` (Swagger method is [Open]), `dotenv`, any logging library, any DI library, any async-error library, CORS or security middleware.

## Test plan (write these first)

Order is top-down: API first, then the middleware, then the environment and the database. Each cycle starts with a failing test. Whether a test was really seen failing first is recorded only if it happened (SPEC 8, CLAUDE.md section 7).

### API tests (`tests/api/`, `supertest` against the real `createApp()`, no database)

1. `GET /health` → `200` and body `{ "status": "ok" }`.
2. `GET /health` works with no `Authorization` header and with the database not connected.
3. `GET /does-not-exist` → `404` and `{ error: { code: "NOT_FOUND", message } }`.
4. `POST /health` → `404` standard error. **(new)** SPEC has no `405`, so a route that exists with another method is treated like an unknown route.
5. `POST` with a malformed JSON body to any path → `400` and `code: "VALIDATION_ERROR"`, message "Malformed JSON body" (the JSON parser runs before routing, so this tests the real app).
6. `POST` with a body over 100 kb → `400`, `code: "VALIDATION_ERROR"`, message "Request body too large".
7. Error responses never contain a `stack` field.

### Unit tests (`tests/unit/`, no database)

Middleware tests mount the **real** middleware in a small Express app created inside the test file, and call it with `supertest`. This checks real Express behavior without adding anything to `app.ts`. They are filed as unit tests because they use no database (confirmed by the team). Pure functions use plain calls.

- `errors`: each class has the right `statusCode` and `code`; `ValidationError` keeps `details`; each is `instanceof AppError` and `instanceof Error`.
- `errorHandler` (test-local app): each `AppError` subclass produces its status and the exact format; `details` appears only for validation errors; an unknown thrown `Error` gives `500` with `INTERNAL_ERROR`, a generic message and no stack, and calls `console.error` (spied); malformed JSON gives `400`; an oversized body gives `400` with "Request body too large"; when headers were already sent the error is passed on.
- `asyncHandler` (test-local app): a rejected promise reaches `errorHandler`; a normal response is unaffected.
- `validate` (test-local app): valid body passes and is available parsed; missing required field → `400` with `details`; unknown field → `400`; wrong type → `400`; invalid params and invalid query → `400`; a query with an extra unknown parameter is **not** rejected.
- `authenticate` (test-local app, tokens signed in the test with the test secret): valid token sets `req.user`; no header, wrong scheme, empty token, garbage token, wrong secret, expired token, token signed with another algorithm, token without `sub`, token with an invalid `role` → all `401` in the standard format; no database call.
- `requireRole` (test-local app): no user → `401`; `user` on an admin route → `403`; `admin` on an admin route → `200`; a route allowing both roles accepts both.
- `parseEnv` (called with plain objects, `process.env` untouched): all variables valid; defaults applied (`PORT`, `NODE_ENV`, `JWT_EXPIRES_IN`); missing `MONGODB_URI` throws; missing `JWT_SECRET` throws; `JWT_SECRET` of 31 characters throws and 32 characters passes; invalid `PORT` throws; invalid `NODE_ENV` throws; the error message names the variable and does not contain the secret value.

### Integration tests (`tests/integration/`, `mongodb-memory-server`)

- Tests connect through the helper in `tests/setup/mongo.ts`, which calls `connectDatabase(uri, { runtimeAdapters: { os } })`. A comment in the helper explains why: Jest blocks the driver's dynamic `import('os')`, the driver swallows the rejection and sends empty client metadata, and `mongod` rejects it (finding 12).
- `connectDatabase` connects to the in-memory server and the connection is ready; `disconnectDatabase` closes it.
- `connectDatabase` rejects for an unreachable URI (with a short server-selection timeout so the test is fast).
- The `beforeAll` that starts `mongodb-memory-server` has its own 120 s timeout (`MONGO_START_TIMEOUT_MS` in the helper). Measured: with the binary cached the suite takes about 1 s; with an empty cache the first run downloads the binary and exceeded Jest's 5 s default hook timeout. No global `testTimeout`, so all other tests keep the 5 s default.

SPEC section 8 defines integration tests as repository tests. No repository exists yet, so the database connection is the only integration test in this feature (confirmed by the team).

## Tasks

One commit per TDD cycle (test and implementation together), in this order. Nothing is committed or pushed until the team approves each commit. The documentation commit comes **first**, because `SPEC.md` is the source of truth and `GET /health` must be recorded there before it is implemented.

- [ ] 1. **Docs commit (before any code), small and separate.** `docs:`
  - `SPEC.md`: (a) in section 4.2 change the genre reference "(4.5)" to "(4.6)"; (b) add `GET /health` (anyone, `200` with `{ "status": "ok" }`) to the endpoints table in section 5.1; (c) add decision **D42** to the Decision Log: public `GET /health`, handled by a controller without service or repository; infrastructure endpoints are an exception to the "do not skip layers" rule (CLAUDE.md section 3) because the endpoint has no business rule and no data; rejected: routing it through an empty service and repository.
  - `CLAUDE.md` section 3: add one line stating that infrastructure endpoints such as `/health` are an exception to the "do not skip layers" rule.
  - This plan file is part of this commit (docs/features/README.md convention).
- [x] 2. Tooling: `package.json`, **`package-lock.json` (committed)**, `tsconfig.json`, `tsconfig.build.json`, `jest.config.ts`, `eslint.config.mjs`, `nodemon.json`, `.env.example`, folder structure with `.gitkeep`; install the approved dependencies. `chore:`
- [x] 3. Error classes, `errorHandler`, `notFound`, `asyncHandler`; `createApp()` with the 404, malformed-JSON and oversized-body API tests; add the `typecheck` script (`"tsc --noEmit"`) and run it for real, reporting the output. `feat:`
- [x] 4. `GET /health`: API tests, route, controller. `feat:`
- [x] 5. `validate` middleware with its tests, and the finding 13 decision in `errorHandler` (4xx-status errors → generic 400). `feat:`
- [x] 6. `parseEnv` and `env` with their tests; `tests/setup/env.ts` (registered in `jest.config.ts` as `setupFiles`). `feat:`
- [x] 7. `authenticate` and `requireRole` with their tests (plus `src/types/auth.ts`, `src/types/express.d.ts` and the `ts-node.files` option). `feat:`
- [x] 8. Database connection and `server.ts`, with the integration tests. `feat:`
- [x] 9. Minimal real run commands in `README.md` and in CLAUDE.md section 9, **only after** the commands have really been run. The full README comes later. `docs:`
- [x] 10. Review before committing (CLAUDE.md section 5): findings only, reported to the team. Nothing is written into `REVIEW_LOG.md` in this step. (Done by the AI agent; the team decided which findings to fix. The `REVIEW_LOG.md` entry is still to be written.)

## Plan review

Self-review of this plan against the assignment, `SPEC.md` and `CLAUDE.md`. These are findings only. The decisions the team took after the first review (`JWT_SECRET` minimum 32 characters always, oversized body → 400, health-check decision ID D42, test classification, validation `field` format) are part of the requirements above.

### Assignment (`docs/assignment.pdf`) compared with SPEC.md

The PDF is one page. It was read on 2026-11-20 and compared with SPEC sections 1–3.

- **No conflict found.** The functional list, the technical list (Node.js, Express, TypeScript, MongoDB with Mongoose, separation of concerns, REST with Swagger, JWT, Unit/Integration/API tests with TDD, Git and GitHub), the deliverables (repository with code, README with installation, run and architecture, automated tests and Swagger, sample data with at least 10 movies and 30 reviews, a video of the tests and Swagger) and the closing note about unspecified details all match SPEC sections 2.1–2.4.
- **No missing requirement found** in SPEC.
- **Observation, not a conflict:** the PDF lists the movie's "genre" in the singular; SPEC stores a list of genres (D6). The PDF says the fields can include "among others", so this is allowed, but it is a design choice the team should be able to explain.
- **Observation:** the PDF asks for a video that shows the tests running. Nothing in the skeleton affects this, but the test commands must work from a clean checkout.

### Gaps and risks in this plan

1. **SPEC section 10 vs 7.** The skeleton is described in SPEC section 7 (architecture), and section 10 only has one sentence on it. Task 1 also fixes the "(4.5)" reference that should be "(4.6)". *Status: resolved in task 1.*
2. **`config/env.ts` validates at import.** Any test that imports it needs the environment set first. This is handled by `tests/setup/env.ts`, but a forgotten setup shows up as a confusing failure at import time. The `parseEnv` tests avoid it by never importing the validated `env` value. *Status: mitigated by `tests/setup/env.ts`; still worth knowing when a new test imports `env`.*
3. **Library versions are not fixed.** Zod 3 and Zod 4 differ in some APIs (for example `.strict()` versus `z.strictObject`). The Zod, `mongoose` and `jsonwebtoken` versions are chosen at install time and recorded in the Result section. *Status: resolved; the installed versions are in the Result section.*
4. **`ts-node` and a very new Node.** Node v26.13.0 is installed locally. `ts-node` and `ts-jest` are not verified on this version. If it breaks, that is a risk for the dev script and for `jest.config.ts`. The README must state the Node version that was really used. If a library does not work, the work stops and the options are reported; no library is swapped without a decision. *Status: resolved. `npm test`, `typecheck`, `lint` and `build` pass on Node 22.23.5, 24.22.3 and 26.13.0; `npm run dev` was checked by hand by the author. The README states the versions.*
5. **`mongodb-memory-server` downloads a MongoDB binary on first run.** This needs network access and has not been verified on this machine. It also adds time to the first test run. *Status: resolved. Measured: the first run with an empty cache took 85 s (binary 72-77 MB); with a cached binary the integration suite takes about 1 s. The `beforeAll` hook has a 120 s timeout.*
6. **The skeleton does not test the permission matrix.** That matrix needs real routes. `authenticate` and `requireRole` are covered here only with test-local apps. The matrix tests belong to the movies and reviews features, and nothing in this feature may claim otherwise. *Status: still open by design; it belongs to the movies and reviews features.*
7. **`GET /health` does not check MongoDB.** It only shows that the process answers. This is intended, but the name could suggest more. The endpoint table says so explicitly. *Status: unchanged by design; stated in the API table and in the README.*
8. **CLAUDE.md is changed by this feature.** The changes are in section 3 (the D42 layer exception and the Code style subsection), section 6 (the commit message rule) and section 9 (the real commands). CLAUDE.md is below `SPEC.md` in the order of authority; each change records a rule the team asked for, so no conflict arises. The teammate reviewing the PR should check these changes explicitly.
9. **Not decided and not in this feature:** whether unknown query parameters are rejected (the movies feature decides), CORS, `helmet` and rate limiting (not in SPEC and would need new dependencies), graceful shutdown, request logging. *Status: still open. (The `X-Powered-By` header was disabled in the review fixes; `helmet` stays out of scope.)*
10. **Commands in README and CLAUDE.md section 9** may only be written after they have actually run (task 9). `npm run dev` and `npm start` need a reachable MongoDB; if none is available they are reported as not verified. *Status: resolved. The author checked `npm run dev` and `npm run build && npm start` by hand with a real `.env` and a local MongoDB; the other scripts were run by the agent.*
11. **Poppler was installed on this machine** (`brew install poppler`, outside the repository) so that the assignment PDF could be read. It is not a project dependency and is not part of the repository.

12. **Mongoose cannot connect inside Jest without a workaround (found while installing, decided by the team).**
    - *Symptom:* `MongooseServerSelectionError: Missing required sub-document 'driver' in the client metadata document` when a Jest test calls `mongoose.connect`.
    - *Cause:* the MongoDB driver loads Node's `os` module with a dynamic `import('os')` (`node_modules/mongodb/lib/runtime_adapters.js`). Jest runs CommonJS code in a VM sandbox that blocks dynamic `import()` unless Node runs with `--experimental-vm-modules`. The driver's runtime promise rejects with "A dynamic import callback was invoked without --experimental-vm-modules", the driver swallows that rejection, and it sends an empty `client` metadata object (`{}` was observed inside Jest). `mongod` rejects the handshake.
    - *Evidence:* versions at the time: mongodb driver 7.8.0 (via mongoose 9.12.2), jest 30.5.2, ts-jest 29.4.15, mongod 8.2.6 (mongodb-memory-server 11.3.0). The same test failed identically on Node 22.23.5, 24.22.3 and 26.13.0. A plain Node script (no Jest) connected to both mongodb-memory-server and a local `mongod`. With `--experimental-vm-modules`, or with the driver option `runtimeAdapters: { os }`, the Jest test connected. BSON serialization (including `Map` round trips) and the driver's `LimitedSizeDocument` behaved correctly inside Jest, so they are not the cause.
    - *Ruled out:* a Node 26 problem, a library bug in mongoose or mongodb-memory-server alone, a BSON problem, a database problem.
    - *Decision:* `connectDatabase(uri, options?)` takes optional `ConnectOptions` and has no default workaround. Only the test helper in `tests/setup/mongo.ts` passes `runtimeAdapters: { os }`, with a comment. Production code (`server.ts`) is unchanged. Rejected: running Jest with the experimental `--experimental-vm-modules` flag (experimental flag and a warning on every run), putting the workaround into production code, and changing any library.
    - *Caveat:* `runtimeAdapters` is marked `@experimental` by the driver. A driver update could change it; the integration tests would show that.

13. **Errors that Express itself creates with a 4xx status were reported as 500 (decided in task 5, see below).** `errorHandler` only maps `AppError` and the two body-parser errors (`entity.parse.failed`, `entity.too.large`). Any other error is treated as unexpected and becomes `500 INTERNAL_ERROR`. This includes errors Express and its libraries create with a 4xx status, for example a malformed percent-encoded path (such as `/movies/%E0%A4%A`), which is a client error. Other examples from the probe: an unsupported `Content-Encoding` (`status 415`).
    - *Decision (task 5, team answer "B: generic 400"):* in `errorHandler`, after the `AppError` and body-parser cases, any error whose `status` or `statusCode` is an integer from 400 to 499 becomes `400 VALIDATION_ERROR` with the fixed message "Bad request". It is not logged as an error, and the original message is not echoed because it can contain the client's input. Errors without such a status, with a 5xx status, with a non-integer or string status stay `500 INTERNAL_ERROR`. No new status code and no new error code are introduced. This **extends** `SPEC.md` section 5.4, which lists only validation failures, malformed ids, invalid query parameters and unknown body fields; it is recorded in `SPEC.md` as D43 (and as D44 for the malformed and oversized JSON body cases). A 415 becomes 400, consistent with the oversized body decision (413 → 400).
    - *Rejected:* keeping the 500 (client mistakes reported and logged as server errors); keeping the original status (adds 415 and similar codes that SPEC 5.4 does not have, so it needs a SPEC change); matching only the percent-decode message (depends on Express's message text).
    - *Tested:* in `tests/unit/errorHandler.test.ts` with plain errors (`status`/`statusCode` 400, 415, 404, 499 → 400; 500, 399, `"400"`, `NaN`, `400.5` → 500) with the real Express percent-decode error through a test-local app that has a route with a parameter, and with the real body-parser error for an unsupported `Content-Encoding` (status 415) through a test-local app with `express.json()`. A real route with parameters arrives with the movies feature.
14. **`server.ts` did not handle a listen error (low severity; found in the task 10 review, fixed).** If `listen` failed, for example with `EADDRINUSE` when the port is taken, Node printed a raw stack trace. The exit code was already 1 (checked); only the clear message was missing. Fixed in commit `a759fc9`: `server.ts` prints one clear line and exits with code 1. The message functions in `src/utils/startupMessages.ts` are covered by unit tests; the exit codes and the real start-up were checked by hand with the port taken and with an unreachable URI.

### Open questions

None open. All questions raised in the planning review were answered by the team.

## Result

Status stays "in progress" until the review is recorded in `REVIEW_LOG.md` and the pull request is merged.

**Delivered (tasks 1-10):** the folder structure by layer; `createApp()` and `server.ts`; validated environment (`parseEnv`, `env`); custom error classes and the central `errorHandler` (with `notFound` and `asyncHandler`); the `validate`, `authenticate` and `requireRole` middleware; public `GET /health`; the database connection helpers; the Jest setup with `mongodb-memory-server`; a minimal README and CLAUDE.md section 9. There is no seed command, no Swagger and no endpoint other than `GET /health`.

**Verification**
- After the review fixes: 11 test suites, 168 tests. `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` all exit 0 on Node 22.23.5, 24.22.3 and 26.13.0. `node_modules` was installed on Node 26.13.0; a clean install on 22 or 24 was not tried.
- Coverage (run once, outside the repository): 100% of statements and lines and 98.9% of branches over the files that the tests load. `server.ts` is not loaded by any test.
- The first test run with an empty `mongodb-memory-server` cache took 85 s (the download); runs with a cached binary take about 1 s for the integration suite.
- Installed versions: express 4.22.3, mongoose 9.12.2, zod 4.6.7, jsonwebtoken 9.0.3, typescript 6.0.3, ts-node 10.9.2, nodemon 3.1.14, jest 30.5.2, ts-jest 29.4.15, eslint 10.15.0, typescript-eslint 8.73.0, supertest 7.3.2, mongodb-memory-server 11.3.0.

**Checked by hand**
- By the author: `npm run dev`, and `npm run build && npm start`, with a real `.env` and a local MongoDB; `GET /health` returned `200 {"status":"ok"}`.
- By the AI agent: the built server started with the variables passed in the shell and answered `GET /health`; it exited with code 1 with a clear line when the port was taken and when the MongoDB URI was unreachable (a fake password in the URI did not appear in the output); an invalid environment exits with code 1; `npm start` without a `.env` fails with `node: .env: not found`.

**Review (task 10):** done by the AI agent, which also wrote most of the code, so it is not independent; the teammate's pull request review is still needed. Fixed after the review: the `X-Powered-By` header (`c63eb62`), the listen error and the start-up messages (`a759fc9`), the `.gitkeep` files (`60dd152`), extra coverage tests (`1651129`). Not fixed by decision: the stack trace printed for an invalid environment, `--env-file-if-exists`, and the process notes (earlier commits carry a `Co-Authored-By` trailer; the message of `eea5819` has the older SPEC wording).

**Not verified:** Windows and Linux; `npm audit`; a clean `npm install` on Node 22 or 24.

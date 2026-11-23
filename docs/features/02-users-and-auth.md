# 02 — Users, registration and login

- Owner: Person A (roniY)
- Status: in progress
- Related SPEC sections: 3, 4.1, 5.1, 5.3, 5.4, 5.5, 6, 7, 8, 11, 14 (D1, D5, D16, D23–D28, D31–D39)

## Goal

Users can register and log in. Registration creates a `user` and returns it; login checks the email and password and returns a JWT access token that the existing `authenticate` middleware (feature 01) accepts.

Not part of this feature: the movie and review routes, so the full permission matrix is tested in features 03 (movies) and the reviews feature. Creating the first admin stays in the seed (SPEC 9, Person B). No refresh token, no `GET /auth/me`, no user editing or deletion (SPEC 5.1, 14, 15).

## Decisions taken before this plan (2026-11-23, roniY)

- **Source of truth.** A Hebrew decisions document (`Movie_Reviews_Complete_Decisions_HE.docx`, outside the repository) contradicts `SPEC.md` on auth: refresh token with a 15-minute access token, passwords 12–128, Argon2, a `{ data }` wrapper on every response, an `/api` prefix, and a database lookup of the user on every request. Decision: **follow `SPEC.md`**. The document is background only. The partner should be told, because the document says it was meant for her.
- **Password hashing: `bcrypt`** (SPEC 11 [Proposed], now approved). New production dependency.
- **Scope:** User model, repository, service, controller, routes, token signing, tests. No separate admin script.
- **Login response body:** `{ "accessToken": "<jwt>" }` only. This resolves the [Open] item in SPEC 5.1 and section 14.
- **Plan review answers (Q1–Q4, same day):** usernames are unique **ignoring letter case** but stored as entered; password length is measured in **UTF-8 bytes**; Zod request schemas live in **`src/validators/`**; the new assumptions N1–N6 are **approved**.

## Requirements

1. `POST /auth/register` and `POST /auth/login`, public (SPEC 5.1, D4).
2. Registration always creates `role: "user"`. Sending `role` (or any other unknown field) gives `400` (D5, D31).
3. User fields as in SPEC 4.1: `username` unique **ignoring letter case** (Q1; stored and shown as entered), 3–30 characters, `[A-Za-z0-9_]`; `email` unique, valid format, stored lowercase; `passwordHash` with bcrypt, never returned; `role` `user | admin`, default `user`; `createdAt`, `updatedAt` (timestamps).
4. Password: 8–72 **UTF-8 bytes** (Q2; the same as characters for plain English text), no composition rules, **not trimmed** (D28, SPEC 5.5). The error message says "must be 8 to 72 bytes" so a user with non-English characters understands why.
5. Register returns `201` with the user and no token (D27). Login returns `200` with `{ accessToken }` (decision above).
6. Duplicate email or username gives `409` (SPEC 5.4). This also holds for two simultaneous registrations: the unique indexes are the real guarantee.
7. Wrong email or wrong password gives `401` with one generic message, so the response does not reveal whether the email exists (SPEC 5.4).
8. Token: HS256, `sub` = user id, `role`, `exp` from `JWT_EXPIRES_IN` (default `1h`), secret `JWT_SECRET` (SPEC 6). Exactly what `authenticate` already accepts.
9. Layers: routes → controller → `AuthService` → `UserRepository` → `User` model. Only the repository uses Mongoose. The service gets its dependencies through the constructor, wired in `src/container.ts` (D34).
10. The README states that a role changed directly in the database applies only after the next login (SPEC 6, 13).

### New assumptions (not in SPEC; approved by roniY on 2026-11-23)

- **(new) N1** Email is trimmed before it is lowercased and validated. Maximum length 254.
- **(new) N2** bcrypt cost factor **10**, a constant in code (no new environment variable).
- **(new) N3** On login with an unknown email the service still runs one bcrypt comparison (against a fixed dummy hash), so the response time does not reveal whether the email exists.
- **(new) N4** Login body validation is loose on purpose: `email` and `password` are required non-empty strings, but the registration rules (length, format) are **not** applied. A wrong value gives `401`, not `400`, so login never reveals the password policy and still works if the policy changes later. Unknown fields still give `400`.
- **(new) N5** Duplicate messages name the field: "Email is already registered", "Username is already taken". Registration necessarily reveals that an email exists; SPEC 5.4 already lists this as `409`. Only login must stay generic.
- **(new) N6** `src/container.ts` is created now. Plan 01 lists it in the folder layout, but it was never committed (checked: the file does not exist on `main`).

## API contract

### `POST /auth/register`

Request (strict, unknown fields → 400):

```json
{ "username": "movie_fan", "email": "Fan@Example.com", "password": "correct horse" }
```

`201`:

```json
{ "id": "6740...", "username": "movie_fan", "email": "fan@example.com", "role": "user",
  "createdAt": "2026-11-23T10:00:00.000Z", "updatedAt": "2026-11-23T10:00:00.000Z" }
```

Errors: `400 VALIDATION_ERROR` with `details`; `409 CONFLICT` for a taken email or username.

### `POST /auth/login`

Request (strict): `{ "email": "fan@example.com", "password": "correct horse" }`

`200`: `{ "accessToken": "<jwt>" }`

Errors: `400` for a missing field, a non-string value or an unknown field; `401 UNAUTHORIZED` with the message "Invalid email or password" for an unknown email or a wrong password.

## Design

| File | Content |
|---|---|
| `src/models/user.model.ts` | Mongoose schema; unique index on `email`; unique index on `username` with collation `{ locale: 'en', strength: 2 }` (ignores letter case, Q1); `timestamps: true`; `role` enum from `ROLES` |
| `src/repositories/user.repository.ts` | `UserRepository` class: `create`, `findByEmail`, `findByUsername`. Returns a plain `UserRecord` (`id` as string, never a Mongoose document). Turns a MongoDB duplicate-key error (code 11000) into a `DuplicateKeyError` with the field name |
| `src/services/auth.service.ts` | `AuthService(userRepository, passwordHasher, tokenSigner)`: `register`, `login`. Ownership of all rules above. Converts `DuplicateKeyError` to `ConflictError` |
| `src/utils/password.ts` | `passwordHasher = { hash, compare }` on top of `bcrypt`, cost 10 |
| `src/utils/token.ts` | `signAccessToken({ id, role })`: `jwt.sign({ role }, env.JWT_SECRET, { algorithm: 'HS256', subject: id, expiresIn: env.JWT_EXPIRES_IN })` |
| `src/validators/auth.schemas.ts` (Q3) | Zod `registerBodySchema`, `loginBodySchema` (`z.strictObject`) |
| `src/controllers/auth.controller.ts` | HTTP only: calls the service, sends `201` or `200`. *(Changed in task 5: `toPublicUser` lives in `AuthService`, which returns a `PublicUser`, so no caller ever receives the hash. It is an allowlist of fields.)* |
| `src/routes/auth.routes.ts` | `POST /auth/register`, `POST /auth/login` with `validate(...)` and `asyncHandler` |
| `src/container.ts` | Builds `UserRepository`, `AuthService`, the auth controller (N6) |
| `src/routes/index.ts` | Mounts the auth router |

Why the hasher and the signer are injected: the `AuthService` unit tests can then check the rules (for example N3) without real bcrypt and without the secret. The real ones are tested on their own.

Duplicate handling: the service checks email and username first (clear message), and the unique index still catches a race; both paths end as `ConflictError`.

## Test plan (write these first)

API and integration tests need MongoDB: they use the existing `tests/setup/mongo.ts` helpers and empty the users collection between tests.

### API tests (`tests/api/auth.test.ts`)

- register: `201` with exactly `id, username, email, role, createdAt, updatedAt`; no `passwordHash`, no token; `role` is `user`; email stored lowercase.
- register with `role: "admin"` → `400`, detail `{ field: "role", message: "Unknown field" }`, and no user is created.
- register validation: missing each field; bad email; username 2 and 31 characters, with `-` or a space; password 7 and 73 bytes → `400`. Boundaries 3/30 and 8/72 → `201`. A password of 37 Hebrew letters (74 bytes) → `400`; 36 Hebrew letters (72 bytes) → `201`. Password with leading spaces is kept as entered (login with the same spaces works, without them fails).
- register duplicates: same email in another letter case → `409`; same username → `409`; same username in another letter case → `409` (Q1). The stored username keeps its original case.
- login: `200` with exactly `{ accessToken }`; the token verifies with the test secret, HS256, `sub` = the user id, `role: "user"`, `exp - iat` = 3600.
- login with the email in another letter case → `200`.
- login wrong password and unknown email → both `401` with the identical body.
- login with an admin user (inserted through the repository) → token `role: "admin"`.
- login validation: missing field, non-string, unknown field → `400`.
- the token from login passes the real `authenticate` middleware (test-local app, as in feature 01).

### Integration tests (`tests/integration/user.repository.test.ts`)

- `create` stores the user and returns a `UserRecord` with string `id` and timestamps.
- `findByEmail` and `findByUsername` find and return `null` when absent.
- the unique indexes exist: a second `create` with the same email, the same username, or the same username in another letter case throws `DuplicateKeyError` with the right field. `findByUsername` also ignores letter case.

### Unit tests

- `AuthService` with fakes: register hashes the password and never passes it on in plain text; lowercases the email; duplicate email/username → `ConflictError`; `DuplicateKeyError` from the repository → `ConflictError`; login unknown email → `UnauthorizedError` **and** a comparison still ran (N3); wrong password → `UnauthorizedError`; success → the signer is called with `{ id, role }`.
- `passwordHasher`: hash differs from the password and starts with `$2`; `compare` is true for the right password and false for a wrong one.
- `signAccessToken`: HS256, `sub`, `role`, `exp`; round trip through `authenticate`.

## Tasks

One commit per TDD cycle. Nothing is committed or pushed until roniY asks.

- [x] 1. `docs:` this plan; `SPEC.md`: bcrypt confirmed in section 11; the login response body recorded (section 5.1, section 14, new decision D45); usernames unique ignoring case (section 4.1, new decision D46); password length in UTF-8 bytes (section 5.5, D28 amended).
- [x] 2. `chore:` install `bcrypt` and `@types/bcrypt`.
- [x] 3. `feat:` User model and repository with the integration tests.
- [x] 4. `feat:` password hasher and token signer with unit tests.
- [x] 5. `feat:` register: API tests, schemas, controller, service, container, routes; service unit tests.
- [x] 6. `feat:` login: same order.
- [x] 7. `docs:` README (auth endpoints, role change after re-login).
- [x] 8. Review before committing (CLAUDE.md section 5), findings only; then `REVIEW_LOG.md` (Review 2).

## Plan review

Self-review by the AI agent on 2026-11-23, against `SPEC.md`, `CLAUDE.md` and the code on `main` (`7c763ac`). Findings only; the answers are recorded under each item.

1. **Username letter case is not defined in SPEC 4.1.** As planned, `Movie_Fan` and `movie_fan` would be two different users, which is confusing on reviews. Option: a case-insensitive unique index (MongoDB collation, strength 2) while the name is stored as entered. *Status: resolved — case-insensitive (Q1).*
2. **"8–72 characters" vs bcrypt's 72 *bytes*.** A password of 72 non-ASCII characters (for example Hebrew, 2 bytes each in UTF-8) is up to 144 bytes; bcrypt silently ignores everything after byte 72. Option: check the length in UTF-8 bytes (8–72 bytes), with a clear message. *Status: resolved — UTF-8 bytes (Q2); SPEC 5.5 and D28 updated in task 1.*
3. **Where Zod schemas live is not decided.** Folders are by layer, and `validate.ts` is middleware, but no folder holds schemas. Options: `src/validators/` (one file per resource) or inside each routes file. *Status: resolved — `src/validators/` (Q3).*
4. **Unique indexes are built in the background.** Without waiting for them, a duplicate test could pass a second insert before the index exists. The integration and API tests must await `User.init()` (or `syncIndexes`) before running. *Status: added to the test setup.*
5. **NoSQL injection on login.** A body like `{ "email": { "$gt": "" } }` must be rejected before it reaches a query. The strict Zod schema requires strings, so it gives `400`. *Status: test added.*
6. **`jsonwebtoken` types.** `expiresIn` is typed as the `ms` package's `StringValue`, not `string`. `env.JWT_EXPIRES_IN` is already validated by its regex, so a narrow type assertion in `token.ts`, with a comment, is enough. No new dependency. *Status: noted for task 4.*
7. **N4 (loose login validation)** does not conflict with SPEC 5.5: the input is still validated with Zod at the boundary; only the registration rules are not repeated. *Status: approved with N1–N6.*
8. **Registration reveals that an email exists** (`409`). This is what SPEC 5.4 specifies; only login is generic. *Status: accepted, no change.*
9. **The partner's area.** Only `src/routes/index.ts` and the new `src/container.ts` are shared files. Reviews will add to both later. *Status: mention in the pull request.*
10. **No conflict with the assignment found.** The assignment asks for "user management with a permissions system" and JWT; this feature covers identity, and features 03 and reviews cover permissions on real routes.

### Open questions

None. Q1–Q4 were answered by roniY on 2026-11-23 (see the top of this plan).

## Result

Status stays "in progress" until the pull request is reviewed by the partner and merged.

**Delivered (tasks 1-8):** the `User` model (unique email, username unique ignoring letter case), `UserRepository` with `DuplicateKeyError`, the bcrypt password hasher, the access token signer, `AuthService` (register, login), the auth controller, routes and Zod schemas in `src/validators/`, `src/container.ts`, and the README section on the API and authentication.

**Verification (Node 22.23.1 on Windows only):** 17 test suites, 268 tests. `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` all exit 0 at `3b520f5`. Other Node versions and other operating systems were not tried for this feature.

**Order of work:** the integration tests (task 3), the hasher and signer tests (task 4) and the API tests (tasks 5 and 6) were written first and seen failing. The `AuthService` unit tests were written after the service. One register API test first passed without any route (it only checked what the response must not contain); a status check was added so it failed like the others.

**Changed from the plan:** `toPublicUser` lives in `AuthService` instead of the controller (see the Design table). bcrypt was installed with npm 10.9.8, which drops the `libc` fields that npm 11 wrote into `package-lock.json`; they were restored so the lockfile only adds the new packages.

**Review (task 8):** Review 2 in `REVIEW_LOG.md`, done by the AI agent, which also wrote the code, so it is not independent. Fixed: finding 1 (`3b520f5`, a login password longer than 72 bytes was accepted). Not fixed by decision of roniY: findings 2-7.

**Not verified:** `npm run dev` and `npm start` with a real MongoDB were not run for this feature, so register and login were not tried by hand against a running server.

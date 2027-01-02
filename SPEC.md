# SPEC — Movie Reviews API

> **Status:** DRAFT for team review. Nothing here is implemented yet.
> **Source of truth order:** (1) the original assignment document (`docs/assignment.pdf`), (2) this file, (3) `CLAUDE.md`, (4) feature plans in `docs/features/`.
> If this file ever contradicts the assignment, the assignment wins and this file must be fixed.

## How to read this document

Every statement is tagged so that requirements, decisions and suggestions are never confused:

| Tag | Meaning |
|---|---|
| **[Assignment]** | Written explicitly in the assignment. Mandatory. |
| **[Decision D#]** | Agreed by the team during design (see the Decision Log). |
| **[Proposed]** | A suggestion that has **not** been confirmed. Do not treat it as a constraint. |
| **[Open]** | Not decided yet. Listed again in section 14. |

---

## 1. Project summary

A REST API for a movie database with user reviews, built with Node.js, Express, TypeScript and MongoDB (Mongoose). Users can register and log in; everyone can browse movies and reviews; admins manage the movie catalog; logged-in users write reviews. Each movie exposes its review count and average rating.

This is a back-end only project. There is no front end in this assignment.

## 2. Assignment requirements (explicit)

### 2.1 Functional **[Assignment]**
- Movie management: add, edit, delete, search and show movie details. A movie includes at least: name, release year, genre, director, actors and description.
- Review management: add, edit, delete and show reviews of movies, including a numeric rating and free text.
- Movie details must show the number of reviews written for that movie.
- Movie rating: calculate and show the average rating and the number of reviews.
- User management: a permissions system.

### 2.2 Technical **[Assignment]**
- Backend: Node.js, Express, TypeScript.
- Database: MongoDB through Mongoose.
- Architecture: separation of concerns between the different parts of the code.
- API: REST, documented with Swagger.
- User management with JWT.
- Testing: Unit, Integration and API tests, applying TDD principles.
- Version control: Git and GitHub.
- Orderly project structure, error handling, data validation, separation between system components.

### 2.3 Deliverables **[Assignment]**
1. A GitHub repository link containing:
   1. Full source code.
   2. `README.md` with installation instructions, run instructions and a description of the architecture.
   3. Automated tests and Swagger documentation.
   4. Sample data with **at least 10 movies and 30 reviews**.
2. A video showing the tests being run and the Swagger documentation.

### 2.4 Left open on purpose **[Assignment]**
The lecturer states that many details are deliberately left open (for example which operations require authentication, and whether the creating user's id is stored with a movie). The decisions below fill those gaps.

### 2.5 Course technology constraint **[Decision]**
Stay with the technologies the lecturer requires and teaches. Any additional dependency needs explicit team approval (see section 11).

---

## 3. Roles and permissions

**[Decision D1, D2, D3, D4, D16]**

Roles: `user` (default for every registration) and `admin`.

| Operation | Anonymous | `user` | `admin` |
|---|---|---|---|
| Register, log in | ✅ | ✅ | ✅ |
| List / search / view movies | ✅ | ✅ | ✅ |
| List reviews of a movie | ✅ | ✅ | ✅ |
| Create / edit / delete a movie | ❌ | ❌ | ✅ |
| Create a review | ❌ | ✅ | ✅ |
| Edit a review | ❌ | author only | author only |
| Delete a review | ❌ | author only | author **or any admin** |

Rules:
- A user may write **at most one review per movie**.
- An admin may **delete** another user's review (moderation) but may **not edit** it, because editing would put words in another person's mouth.
- Registration always creates a `user`. There is **no** API to create or promote admins. The first admin is created manually by the team (seed script / environment variables).

## 4. Data model

**[Decision D5–D13, D29, D30]**

General rule **[Decision]**: every collection has `createdAt` and `updatedAt` (Mongoose `timestamps: true`). They are never accepted from the client.

### 4.1 User
| Field | Notes |
|---|---|
| `id` | auto (`_id`), exposed as `id` |
| `username` | unique **ignoring letter case** (stored and shown as entered, D46), 3–30 chars, letters/digits/underscore, shown on reviews |
| `email` | unique, valid format, stored lowercase, used to log in |
| `passwordHash` | bcrypt; never returned by the API |
| `role` | `user` \| `admin`, default `user` |

### 4.2 Movie
| Field | Notes |
|---|---|
| `id` | auto, exposed as `id` |
| `title` | required, 1–200 chars, no leading/trailing spaces |
| `titleNormalized` | internal; lowercase, trimmed, collapsed spaces, punctuation removed; never accepted from the client |
| `releaseYear` | required integer, 1888 up to (current year + 5) |
| `genres` | required array, at least 1, no duplicates, every value from the genre enum (4.6) |
| `director` | required string, 1–100 chars; leading and trailing spaces removed and repeated inner spaces collapsed to one (letter case is kept as entered) |
| `cast` | required array of strings, at least 1, at most 50, each 1–100 chars; every name is cleaned like `director`; two names in the same `cast` that are equal when letter case is ignored are rejected with `400` |
| `description` | required, 1–2000 chars |
| `ratingSum`, `reviewCount` | internal counters maintained by the system (see 4.4); never accepted from the client |
| `createdBy` | reference to the admin who added it (audit only; not used for permissions) |

The average rating is **derived** (`ratingSum / reviewCount`) and **not stored**. API responses expose `averageRating` (rounded for display, `null` when there are no reviews) and `reviewCount`.
**[Decision D50]** `averageRating` is rounded to one decimal. `ratingSum`, `titleNormalized` and `createdBy` are not part of API responses.

### 4.3 Review
| Field | Notes |
|---|---|
| `id` | auto, exposed as `id` |
| `movie` | reference to Movie |
| `user` | reference to User |
| `rating` | required integer 1–5 |
| `text` | required, 1–2000 chars |

Unique index on `(movie, user)` enforces one review per user per movie.
**[Decision D52]** After creation `movie` and `user` cannot change; only `rating` and `text` are editable.
**[Decision D51, waiting for Roni]** A review in a response is `{ "id", "movieId", "author": { "id", "username" }, "rating", "text", "createdAt", "updatedAt" }`.

### 4.4 Rating counters
**[Decision D12, D13]**
- Counters (`ratingSum`, `reviewCount`) live on the movie and are updated with atomic `$inc`:
  - create review: `ratingSum += rating`, `reviewCount += 1`
  - delete review: `ratingSum -= rating`, `reviewCount -= 1`
  - edit review: `ratingSum += (newRating − oldRating)`, `reviewCount` unchanged
- Deleting a movie deletes all its reviews (cascade), so no counter update is needed.
- **No MongoDB transactions.** Consistency is protected by integration tests (counters always equal the values recomputed from the reviews after add/edit/delete sequences, after the seed, and after cascade delete) and by a small `recompute` function used by the seed and the tests.
- Transactions are documented as a future extension (section 15).

### 4.5 Duplicate movies
**[Decision D8]** Unique index on `(titleNormalized, releaseYear)`. A duplicate create or an edit that collides returns `409`. The index is the real guarantee (it also covers two simultaneous requests). Known limitation: misspellings or a different year are not detected (no fuzzy matching).

### 4.6 Genre enum (closed list, defined in code)
**[Decision D6, D30]**
`Action`, `Adventure`, `Animation`, `Comedy`, `Crime`, `Documentary`, `Drama`, `Family`, `Fantasy`, `History`, `Horror`, `Music`, `Mystery`, `Romance`, `Sci-Fi`, `Thriller`, `War`, `Western`

Director and cast are plain strings (no separate Person entity). Names are stored as entered after removing extra spaces (no lowercase storage, so names display correctly), and duplicate names inside one movie's `cast` are rejected ignoring case. Searching by director or actor ignores letter case, so `nolan` and `NOLAN` match the same person. Known limitation: different spellings of the same person (for example "Chris" and "Christopher") still count as different people.

---

## 5. API contract

**[Decision D14–D19, D23–D25]**

### 5.1 Endpoints

| Method and path | Who | Success |
|---|---|---|
| `POST /auth/register` | anyone | `201`, returns the created user (no password hash, no token) |
| `POST /auth/login` | anyone | `200`, returns a JWT access token |
| `GET /movies` | anyone | `200` list with `data` and `meta` |
| `GET /movies/:id` | anyone | `200` movie including `averageRating` and `reviewCount` |
| `POST /movies` | admin | `201` |
| `PATCH /movies/:id` | admin | `200` |
| `DELETE /movies/:id` | admin | `204` (also deletes its reviews) |
| `GET /movies/:movieId/reviews` | anyone | `200` list with `data` and `meta`, newest first by default |
| `POST /movies/:movieId/reviews` | any logged-in user (including admin) | `201` |
| `PATCH /reviews/:id` | the review author | `200` |
| `DELETE /reviews/:id` | the author or an admin | `204` |
| `GET /health` | anyone, no token | `200` with `{ "status": "ok" }` (infrastructure; does not touch the database; see D42) |

Not included (decided): `GET /auth/me`, `GET /reviews/:id`, any endpoint to promote or delete users.
Updates use `PATCH` (partial update). The lecturer's slides mention `PUT`; `PATCH` was chosen because partial updates are more convenient. The team should be ready to explain this choice.

`POST /auth/login` returns `{ "accessToken": "<jwt>" }` (D45). The default sort order of `GET /movies` is in D47.

### 5.2 Search, sort and pagination for `GET /movies`

**[Decision D17, D18, D19, D47, D48, D49]**

| Parameter | Behavior |
|---|---|
| `title` | partial match, case-insensitive |
| `director` | partial match, case-insensitive |
| `actor` | partial, case-insensitive; matches if any cast member matches |
| `description` | partial match (keyword) |
| `genre` | exact value from the genre enum; matches if the movie's genres contain it; invalid value gives `400` |
| `year` | exact release year |
| `sort` | one of `title`, `releaseYear`, `director`, `averageRating`, `reviewCount`, `createdAt` |
| `order` | `asc` or `desc`; default `asc` when `sort` is sent |
| `page`, `limit` | default `1` and `10`; maximum `limit` is `100` |

- Without `sort` the newest movies come first (`createdAt`, `desc`).
- An unknown query parameter gives `400`.
- Filters combine with AND. User input is escaped before it is used in text matching.
- No sorting by `cast`, `genres` or `description`.
- Every sort ends with a secondary sort by `id` so pagination is stable.
- `averageRating` is `null` for movies without reviews. When sorting by `averageRating` they are last, for both `asc` and `desc`.
- `averageRating` sorting is computed in an aggregation over the movies collection (no join with reviews), using the counters.
- Reviews of a movie use the same `page` and `limit`, newest first by default.

### 5.3 Response shapes
**[Decision D23, D24]**
- A single resource is returned directly.
- Lists are wrapped: `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }`.
- Errors: `{ "error": { "code": "...", "message": "...", "details": [{ "field": "...", "message": "..." }] } }`; `details` only for validation errors.

### 5.4 Status codes
**[Decision D25, D57]**

| Situation | Code |
|---|---|
| Created | `201` |
| Read, update | `200` |
| Delete succeeded | `204` (no body) |
| Validation failed, malformed id, invalid query parameter, unknown field in a request body, malformed or oversized JSON body, other malformed requests rejected by Express (D43, D44) | `400` |
| Missing, invalid or expired token; wrong login; on `POST` and `PATCH` of a review, a valid token whose user no longer exists (D57) | `401` |
| Authenticated but not allowed (role or ownership) | `403` |
| Resource not found | `404` |
| Duplicate: existing movie, existing review, email or username already taken | `409` |
| Unexpected error | `500` |

- A wrong login always returns the same generic message (it does not reveal whether the email exists).
- Acting on someone else's resource returns `403`, not `404`.

### 5.5 Validation rules
**[Decision D28, D29, D31]**
- Field limits are listed in section 4. Passwords: 8–72 bytes in UTF-8 (bcrypt reads only the first 72 bytes; for plain English text bytes and characters are the same), no composition rules, not trimmed (D28).
- Names of the director and of cast members are cleaned before saving (spaces at the ends removed, repeated inner spaces collapsed). Duplicate cast names within one movie (case-insensitive) are rejected with `400`.
- **Unknown fields in a request body are rejected with `400`** (no silent stripping), in particular fields such as `role`, `ratingSum`, `reviewCount`, `createdBy`, `createdAt`.
- `PATCH` requires at least one valid field, and every provided value must still satisfy the rules above.
- Validation is done with Zod at the API boundary (body, path parameters, query parameters). Mongoose schemas stay as a safety net (required fields, enums, unique indexes) without duplicating every rule.

## 6. Authentication
**[Decision D26, D27, D57]**
- One JWT **access token** only. **[Open]** A refresh token is not included (see section 14).
- Lifetime: 1 hour, configurable by environment variable.
- Token payload: user id (`sub`) and `role`. The server trusts the signed token and does not query the database on every request. Consequence: a role changed directly in the database applies only after the user logs in again (to be noted in the README).
- **Exception (D57):** creating and editing a review look up the caller, because the response contains the `username`. If the user of a valid token no longer exists, the answer is `401` and nothing is saved or changed. Deleting a review and the movie routes still trust the token alone.
- Secret: `JWT_SECRET` from the environment. Never committed. `.env.example` documents the variables.
- Token is sent as `Authorization: Bearer <token>`. **[Decision]**
- Registration returns the user; login returns the token (two separate steps).

---

## 7. Architecture

**[Decision D32, D33, D34]**

Four layers; a request goes through them in this order:

`routes` → `controllers` → `services` → `repositories` → `models` (Mongoose)

| Layer | Responsibility |
|---|---|
| routes | map URL and method to a controller; attach middleware |
| controllers | HTTP only: read the request, call a service, build the response |
| services | business rules: ownership checks, counter updates, duplicate handling, cascade delete |
| repositories | the only layer that talks to Mongoose; thin wrappers |
| models | Mongoose schemas |

- **Folders are organized by layer** (not by feature).
- Authentication and role checks are middleware (`authenticate`, role guard). **Ownership checks live in the service**, because they need the stored resource.
- Errors: custom error classes (for example not found, forbidden, conflict) thrown from services, converted to the agreed JSON format and status code by **one central error-handling middleware**.
- `app.ts` builds the Express app (testable without opening a port); `server.ts` connects to the database and listens.
- **Dependency injection by constructor, wired manually in one place, no DI library.** Services receive their repositories as constructor arguments, so unit tests can pass fakes. This will be piloted in the first feature; if it proves too heavy, the team may switch to `jest.mock` early.
- The design leaves room for later course topics (an LLM client injected into a service, embeddings), but none of that is in scope now.

## 8. Testing strategy

**[Decision D35–D38]**
- Jest with `ts-jest`; `supertest` for API tests.
- Integration and API tests run against `mongodb-memory-server`. **Note:** the lecturer installs a local MongoDB; this is the one deviation from the lecturer's setup and can be revisited (alternative: a separate local test database).

| Type | What it covers | How |
|---|---|---|
| Unit | service logic (ownership, counters, duplicates), pure functions (title normalization, average calculation), middleware | fake repositories, no database |
| Integration | repositories against MongoDB: filtering, sorting, pagination, unique indexes, `$inc` counters, cascade delete, and the counter-consistency tests | in-memory MongoDB |
| API | complete HTTP flows: permission matrix (anonymous, user, admin, owner), status codes, error format, validation | `supertest` against the app |

- Work order for every feature (the lecturer's top-down TDD): define the API contract, write failing API tests, then build route, controller and service step by step, add service unit tests, make everything pass, refactor.
- **One commit per TDD cycle** (test and implementation together). Because the history will not show test-first by itself, record real facts (for example which tests failed first) in the PR description or `REVIEW_LOG.md`, and **only if it actually happened**.
- Mandatory consistency tests: counters equal the recomputed values after add/edit/delete sequences; after the seed; after cascade delete.

## 9. Sample data (seed)
**[Decision D40]**
- `npm run seed` reads JSON data files and inserts through the services, so normalization, validation and counters use the same logic as the API.
- At least 10 movies and 30 reviews **[Assignment]**; one admin plus about 6 users (a user can review a movie only once, so 30 reviews on 10 movies need at least 3 distinct users).
- Admin credentials come from environment variables with defaults in `.env.example`.
- The script clears the collections and reinserts, so it can be run repeatedly; it refuses to run in production.
- Real, well-known films with factual data; descriptions and reviews are written by the team as sample data (not copied from other sources). The team reviews the data before it is committed.

## 10. Git and team workflow
**[Decision D41]**
- GitHub Flow: a branch per task, commits, a pull request, merge to `main`, delete the branch. Nobody commits directly to `main`.
- Every pull request is reviewed by the other team member before merging; real reviews are logged in `REVIEW_LOG.md`.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`).
- **[Proposed]** Branch names: `feature/<name>`, `fix/<name>`, `docs/<name>`.
- Division of work: one person first builds the project skeleton (Express, TypeScript, database connection, error and auth middleware) in a pull request that the other reviews. After that: **Person A** — users, register/login, movies. **Person B** — reviews, rating counters, seed data. Names are assigned by the team.
- Agent-assisted work: planning before implementation, a feature plan file in `docs/features/`, incremental implementation, a review that reports findings before any fix, and documentation of real decisions only.

## 11. Technology stack and dependencies

- **Lecturer's stack (required/taught):** Node.js, Express (the lecturer's slides use Express 4 types; verify the version at install time), TypeScript in `strict` mode, MongoDB with Mongoose, JWT, Jest with `ts-jest`, ESLint, `nodemon` with `ts-node`, Zod, Git and GitHub. Environment variables use Node's native `.env` support (as in the lecture), not `dotenv`.
- **Supporting libraries not named by the lecturer:** `supertest` (API tests) and `mongodb-memory-server` (tests) — approved in feature 01; `bcrypt` (password hashing) — approved on 2026-11-23 for feature 02. **[Proposed]** `swagger-ui-express` (serving Swagger); the team confirms it with the Swagger decision.
- Any other dependency requires explicit approval before it is added.

---

## 12. Decision Log

Alternatives that were considered and not chosen are listed with the reason.

| ID | Decision | Rationale and rejected alternatives |
|---|---|---|
| D1 | Roles `user` and `admin` | Demonstrates a real permission system. Rejected: only logged-in vs anonymous (too weak for "permissions system"). |
| D2 | **Only admins create, edit and delete movies** (changed from an earlier decision that let any logged-in user create movies and the creator edit them) | Simpler authorization; ownership checks remain only for reviews. |
| D3 | Reviews: any logged-in user creates; only the author edits; author or admin deletes; one review per user per movie | Editing another person's words is misattribution; deletion is moderation. One review per user prevents rating inflation. |
| D4 | Anonymous read access for movies, reviews and ratings | Like real movie sites; easier demo. |
| D5 | Email and password login, `username` for display, bcrypt; registration creates `user`; first admin created manually | A public way to become admin would defeat the permission system. |
| D6 | Genres: array of values from a closed enum | Consistent filtering. Rejected: free text (spelling variants). |
| D7 | Director and cast are plain strings, with filtering. **Amended:** names are cleaned (trim, collapse spaces) and duplicate cast names within a movie are rejected ignoring case | Simplest option meeting the assignment. Rejected: separate Person entities (more collections and tests than required); storing names in lowercase only (names would be displayed in lowercase and the original spelling could not be restored); extra normalized name fields (more fields to maintain for little gain, since searching is partial and case-insensitive anyway). |
| D8 | Unique index on `(titleNormalized, releaseYear)` | The index covers simultaneous requests. Rejected: code-only check (race condition), admin-only creation as the only protection, fuzzy matching (over-engineering). |
| D9 | Store `createdBy` on movies as audit data | Cheap; addresses the lecturer's remark on storing the creating user. |
| D10 | Review: integer rating 1–5, required text up to 2000 chars, automatic `id` | Simple validation and display. |
| D11 | Deleting a movie deletes its reviews | No orphan reviews; admin-only action. Rejected: blocking deletion, soft delete (more complexity). |
| D12 | Store `ratingSum` and `reviewCount` on the movie; derive the average | Faster reads (the lecturer called read-time computation inefficient); no floating-point drift from a stored average. Rejected: aggregation on every read. |
| D13 | Atomic `$inc` without transactions, protected by tests and a `recompute` function | Transactions need a replica set, which complicates local setup, tests and the demo. Transactions remain a documented extension. |
| D14 | Review routes: create and list under the movie, edit and delete by review id | Common pattern. Rejected: fully nested, fully flat. |
| D15 | `PATCH` for updates | Partial updates. |
| D16 | Admins may also write reviews; no `GET /auth/me`; no `GET /reviews/:id` | Keeps scope small. |
| D17 | Separate search parameters combined with AND | Clear in Swagger and tests. Rejected: single free-text `$text` search (whole words only). |
| D18 | Sort fields as listed; `averageRating` is `null` without reviews; secondary sort by `id`; no sort by `cast` or `genres` | Sorting by arrays is ambiguous; filtering covers the real use. `null` is more honest than `0`. |
| D19 | `page`/`limit` pagination with `meta` | Cursor pagination is unnecessary at this size. |
| D23 | Single resource returned directly; lists wrapped in `data` and `meta` | No unnecessary wrapper. |
| D24 | Custom JSON error format | Simple. Rejected: RFC 7807 (heavier, no added value). |
| D25 | Status code mapping in section 5.4 | Standard; generic login error; `403` for other people's resources. |
| D26 | Single access token, 1 hour, `sub` and `role` in the token | Fewer moving parts. Refresh token deferred. |
| D27 | Register returns the user; login returns the token | Clear two-step flow. |
| D28 | Email, username and password rules. **Amended (2026-11-23):** password length is counted in UTF-8 bytes (8–72) | Length over composition rules for passwords; 72 is the bcrypt limit, and bcrypt counts bytes, so a password with non-English characters counted in characters could be silently cut. Rejected: counting characters (silent truncation); Argon2 (no 72-byte limit, but SPEC already chose bcrypt). |
| D29 | Movie field limits in section 4.2 | Protects the database; gives clear test cases. |
| D30 | Genre list of 18 values | See 4.6. |
| D31 | Unknown request fields are rejected with `400` | Explicit feedback; blocks attempts to set internal fields. |
| D32 | Four layers with repositories | Maps cleanly to unit, integration and API tests. Alternative (three layers) blurs unit vs integration. |
| D33 | Folders by layer | Matches the lecturer's structure. Work is divided by responsibility rather than by folder. |
| D34 | Role checks in middleware, ownership in services, custom errors with one central handler, `app.ts`/`server.ts` split, manual constructor DI | Testability without extra libraries. Alternative: `jest.mock`, kept as a fallback. |
| D35 | Jest, `ts-jest`, `supertest` | The lecturer's tooling. |
| D36 | `mongodb-memory-server` for integration and API tests | Runs without installing or starting a database. Deviation from the lecturer's local MongoDB; revisitable. |
| D37 | Unit / Integration / API split as in section 8 | Maps to the three types the assignment requires. |
| D38 | One commit per TDD cycle | Cleaner history. Trade-off: history alone does not prove test-first. |
| D39 | Zod for validation, Mongoose schemas as a safety net | Used in the lecturer's material; one schema gives validation and types. |
| D40 | Seed through services, resettable, admin from environment | Consistent counters. |
| D41 | GitHub Flow, mutual PR review, Conventional Commits, division A/B | The lecturer's workflow. |
| D42 | Public `GET /health`, handled by a small controller **without a service or repository**; infrastructure endpoints such as `/health` are an exception to the "do not skip layers" rule (CLAUDE.md section 3) | The endpoint has no business rule and no data, so a service and a repository would be empty code with no behavior to test. It does not check the database; it only shows that the process answers. Rejected: routing it through an empty service and repository. |
| D43 | Errors that Express or a library creates with a 4xx `status` or `statusCode` (for example a malformed percent-encoded path, or an unsupported `Content-Encoding`) become `400 VALIDATION_ERROR` with the fixed message "Bad request" and are not logged. Other unexpected errors stay `500`. Errors thrown on purpose by the API (`AppError`) keep their own status | These are client mistakes, not server errors. The fixed message does not echo the original one, which can contain the client's input. This extends section 5.4, which lists only validation failures, malformed ids, invalid query parameters and unknown body fields; no new status or error code is needed (a `415` becomes `400`, like a malformed or oversized request body, see D44). Rejected: keeping `500` (client mistakes reported and logged as server errors); keeping the original status (adds codes such as `415` that section 5.4 does not have); matching only the percent-decode message (depends on Express's message text). |
| D44 | A request body that is not valid JSON gives `400 VALIDATION_ERROR` with the message "Malformed JSON body". A request body over the size limit (the Express default of 100 kb) gives `400 VALIDATION_ERROR` with the message "Request body too large" | Both are client mistakes. This extends section 5.4, which lists only validation failures, malformed ids, invalid query parameters and unknown body fields. No new status code is added. Rejected: `413` for the oversized body (a status code that section 5.4 does not have). |
| D45 | `POST /auth/login` returns only `{ "accessToken": "<jwt>" }` | Simplest shape; the lifetime is inside the token (`exp`), and the user's details are not needed after login (no front end). Rejected: adding `tokenType` and `expiresIn`; adding the user object. |
| D46 | Usernames are unique ignoring letter case, and stored as entered | `Movie_Fan` and `movie_fan` would look like the same person on reviews. Implemented with a case-insensitive unique index (MongoDB collation). Rejected: case-sensitive uniqueness (look-alike users); storing usernames in lowercase (the display would lose the user's spelling). |
| D47 | `GET /movies` is sorted by `createdAt`, `desc`, by default. When `sort` is sent without `order`, the order is `asc` | Newest first, like the list of reviews. |
| D48 | Movies without reviews are last when sorting by `averageRating`, for both `asc` and `desc` | A movie without a rating is neither the best nor the worst. Rejected: MongoDB's own order, which puts `null` first in `asc`. |
| D49 | An unknown query parameter of `GET /movies` gives `400` | A misspelled filter (`?titel=x`) would otherwise return the full list and look like a real result. Consistent with D31. Rejected: ignoring it. |
| D50 | `averageRating` is rounded to one decimal, and sorting uses the exact value. `createdBy`, `ratingSum` and `titleNormalized` are not in responses | One decimal is enough for display. The other fields are internal or audit data, and the endpoint is public. |
| D51 | **Waiting for Roni.** A review response is `{ id, movieId, author: { id, username }, rating, text, createdAt, updatedAt }` | The author's name is what a reader needs, and the id identifies the author. Rejected: flat `userId` and `username`; the id only. |
| D52 | A review's `movie` and `user` never change; `PATCH` accepts only `rating` and `text` | Rejected: moving a review to another movie (two counters to correct). |
| D53 | The change to the counters is computed from the document returned by the atomic write itself: the document before the edit, or the deleted document | Two simultaneous requests each get the real previous value. Rejected: reading first and then writing (the counters drift); transactions (D13); recomputing after every write (reads all reviews and can still write a stale total). |
| D54 | Creating a review checks the movie, inserts, then increments the counters. If the movie is gone at the increment, the new review is deleted and the answer is `404`. Deleting a movie deletes the movie first, then its reviews | No orphan reviews when both happen at once. Accepted limits: counters can be briefly behind; a crash between the two writes can leave them wrong until `recompute`, or leave invisible orphan reviews. Rejected: checking only before the insert; incrementing before the insert; deleting the reviews first; soft delete. |
| D55 | Changing the counters does not change the movie's `updatedAt` | `updatedAt` keeps meaning that the movie was edited. Rejected: every review changes it. |
| D56 | `GET /movies/:movieId/reviews` accepts only `page` and `limit`; any other parameter, including `sort` and `order`, gives `400` | Newest first is the only order needed. Consistent with D49. Rejected: sorting by rating or date; ignoring unknown parameters. |
| D57 | `POST` and `PATCH` of a review look up the caller before writing. If the user of a valid token no longer exists, the answer is `401` and nothing is saved or changed. An exception to sections 5.4 and 6 | The response needs the `username`, and an old token (for example after the seed cleared the users) must not create a review without an author. Rejected: trusting the token and saving it; `404` or `500`; checking the user on every authenticated request. |

Numbering follows the questions of the design discussion. The details of search fields and sort tie-breaking that were discussed as separate questions are part of D17 and D18, so the log has no separate entries for them.

## 13. Known limitations (accepted)
- Duplicate detection does not catch misspelled titles or a different year.
- Different spellings of a director or actor (beyond extra spaces and letter case) count as different people. Duplicate names are only detected inside a single movie's `cast`, not across movies.
- A role changed directly in the database applies only after the next login.
- A crash between the two writes of a review operation could leave counters inconsistent (mitigated by tests and `recompute`).
- A crash or database error after a movie is deleted and before its reviews are deleted leaves reviews of a movie that no longer exists (D54). No route lists them, but they can still be edited or deleted by id. Repeating `DELETE /movies/:id` gives `404` and does not remove them, and `recompute` does not either.

## 14. Open decisions

| Topic | Notes |
|---|---|
| Swagger generation method | Wait for the lecture on Swagger; align with the lecturer's method. |
| Refresh token | Not needed by this assignment. Add only if required; would add a field on the user and `refresh`/`logout` endpoints. |
| Generic base controller | The lecturer shows one; decide when implementing whether it reduces duplication here. |
| Express version | Verify at install time. |
| Test database | Keep `mongodb-memory-server` or switch to a local MongoDB. |
| Supporting libraries in section 11 | `swagger-ui-express` still to confirm with the Swagger decision. |

## 15. Future extensions (out of scope now)
Refresh tokens; MongoDB transactions; endpoints to manage or promote users; `GET /auth/me`; `GET /reviews/:id`; fuzzy duplicate detection; cursor pagination; separate Person entities; soft delete; LLM review summaries and semantic search (later course topics).

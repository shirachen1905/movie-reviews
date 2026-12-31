# 03 — Movies

- Owner: Person A (roniY)
- Status: in progress
- Related SPEC sections: 3, 4.2, 4.4–4.6, 5.1–5.5, 7, 8, 14 (D2, D4, D6–D9, D11, D12, D15, D17–D19, D23–D25, D29–D34)

## Goal

Everyone can list, search and view movies. Admins can create, edit and delete them. Every movie response shows `averageRating` and `reviewCount`.

Not part of this feature:

- Reviews, and changing the rating counters (`$inc`): the reviews feature, Person B. This feature creates the counters with the value 0 and reads them.
- Deleting a movie's reviews together with the movie (D11): there is no Review model yet. See plan review finding 1.
- The first admin: the seed (SPEC 9). Tests sign an admin token directly.
- Swagger.

## Decisions (2027-01-01, roniY)

roniY accepted the recommendations below. Q1–Q3 are recorded in `SPEC.md` as D47–D49, and N1 and N2 as D50.

| # | Question | Decision |
|---|---|---|
| Q1 | Default sort of `GET /movies` ([Open] in SPEC 14) | `createdAt`, `desc` (newest first, like the reviews list). When only `sort` is sent, `order` is `asc`. |
| Q2 | Where do unrated movies appear when sorting by `averageRating`? ([Open] in SPEC 14) | Last, for both `asc` and `desc`. |
| Q3 | Unknown query parameters, for example `?titel=x` (left to this feature by plan 01) | Reject with `400`. A typo would otherwise return the full list and look like a real result. |
| Q4 | One pull request or two? | Two: part A (model, create, view, edit, delete), then part B (list and search). Person B needs only part A to start the reviews. |

## New assumptions (accepted together with the recommendations)

- **(new) N1** `averageRating` is rounded to one decimal. Sorting uses the exact value.
- **(new) N2** `createdBy`, `ratingSum` and `titleNormalized` are not in responses. (SPEC 4.2 proposes this for the last two; `createdBy` is audit data and the endpoint is public.)
- **(new) N3** `title` and `description` are trimmed before the length check. Inner spaces are kept as entered.
- **(new) N4** Title normalization: Unicode NFC, lowercase, remove punctuation (`\p{P}`), collapse spaces, trim. Letters of every language are kept. If nothing is left (a title such as `!!!`), the trimmed lowercase title is used, so `!!!` and `???` are not duplicates.
- **(new) N5** Text filters are trimmed and must be 1–200 characters without control characters; an empty filter (`?title=`) gives `400`.
- **(new) N6** `limit` above 100 gives `400`; it is not lowered silently. `page` is at most 1,000,000 (finding 5).
- **(new) N7** `year` in the query follows the same range as `releaseYear`.
- **(new) N8** A page after the last one gives `200` with an empty `data`. With no results `totalPages` is `0`.
- **(new) N9** Sorting by `title` and `director` ignores letter case.

## Requirements

1. The endpoints and permissions below (SPEC 3, 5.1). Reading needs no token.
2. Movie fields and limits exactly as in SPEC 4.2; genres from the list in SPEC 4.6.
3. `director` and `cast` names are cleaned (trim, collapse inner spaces). Cast names that are equal ignoring letter case, after cleaning, give `400`. Duplicate genres give `400`.
4. Unknown body fields give `400`, in particular `titleNormalized`, `ratingSum`, `reviewCount`, `averageRating`, `createdBy`, `createdAt`, `updatedAt` (D31).
5. `PATCH` needs at least one field. Only the sent fields change. A new `title` also updates `titleNormalized`.
6. The same normalized title and year gives `409` on create and on edit. The unique index is the guarantee, also for simultaneous requests (D8).
7. `createdBy` is the id from the admin's token, never from the body (D9).
8. Filters, sort and pagination as in SPEC 5.2. User text is escaped before it is used in a regular expression.
9. Only the repository uses Mongoose. No new dependency.

## API contract

A movie in a response:

```json
{ "id": "6740...", "title": "Arrival", "releaseYear": 2016, "genres": ["Drama", "Sci-Fi"],
  "director": "Denis Villeneuve", "cast": ["Amy Adams", "Jeremy Renner"], "description": "...",
  "averageRating": null, "reviewCount": 0,
  "createdAt": "2026-12-31T10:00:00.000Z", "updatedAt": "2026-12-31T10:00:00.000Z" }
```

| Endpoint | Who | Success | Errors |
|---|---|---|---|
| `POST /movies` | admin | `201` movie | `400`, `401`, `403`, `409` |
| `GET /movies/:id` | anyone | `200` movie | `400` malformed id, `404` |
| `PATCH /movies/:id` | admin | `200` movie | `400`, `401`, `403`, `404`, `409` |
| `DELETE /movies/:id` | admin | `204`, no body | `400`, `401`, `403`, `404` |
| `GET /movies` | anyone | `200` `{ data, meta }` | `400` invalid query |

- Request body of `POST`: `title`, `releaseYear`, `genres`, `director`, `cast`, `description`, all required.
- The middleware order is `authenticate`, `requireRole('admin')`, `validate`: a caller without permission gets `401` or `403`, not validation details.
- `409` message: "A movie with this title and release year already exists". `404` message: "Movie not found".

## Design

| File | Content |
|---|---|
| `src/types/movie.ts` | `GENRES`, `Genre`, the sort fields |
| `src/utils/text.ts` | Pure functions: `normalizeTitle`, `cleanName`, `escapeRegex` |
| `src/utils/rating.ts` | Pure function `averageRating(ratingSum, reviewCount)`: `null` or one decimal |
| `src/models/movie.model.ts` | Schema with `timestamps`; `ratingSum` and `reviewCount` default 0; `createdBy` references `User`; unique index on `(titleNormalized, releaseYear)` |
| `src/repositories/movie.repository.ts` | `create`, `findById`, `update`, `delete` (part A), `search` (part B). Returns a plain `MovieRecord` |
| `src/services/movie.service.ts` | `create`, `getById`, `update`, `delete`, `list`. Computes `titleNormalized`, maps to a `PublicMovie` (an allowlist, like `toPublicUser`), turns a missing movie into `NotFoundError` and `DuplicateKeyError` into `ConflictError` |
| `src/utils/pagination.ts` | `toPage`: the `{ data, meta }` shape. Shared with the reviews feature |
| `src/models/collation.ts` | `CASE_INSENSITIVE`, moved out of `user.model.ts` because movies use it for sorting too |
| `src/validators/common.schemas.ts` | `idParamsSchema` (24 hex characters), pagination schema. Shared with the reviews feature |
| `src/validators/movie.schemas.ts` | Body schemas for create and update, query schema |
| `src/controllers/movie.controller.ts` | HTTP only |
| `src/routes/movie.routes.ts` | The five routes |
| `src/container.ts`, `src/routes/index.ts` | Wiring (shared files, one small addition each) |

Notes:

- **Update** uses `findOneAndUpdate` with `$set` of the sent fields only. It must never save a whole document: that could overwrite a counter that a review changed at the same moment.
- **Duplicates** rely on the index alone, with no check first: there is only one possible duplicate message, so a check would add a query and no information.
- **`releaseYear` maximum** is computed when a request is validated, not when the server starts, so it stays right after New Year.
- **Search** is one aggregation (`$match`, computed average, `$sort`, `$skip`, `$limit`) and one `countDocuments` with the same filter. When sorting by `averageRating`, a computed "is unrated" key comes first (Q2). Every sort ends with `_id`.

## Test plan (write these first)

### API tests (`tests/api/movies.test.ts`)

Part A:

- Permission matrix for `POST`, `PATCH` and `DELETE`: no token `401`, `user` `403`, `admin` succeeds. `GET` works without a token. A `403` changes nothing in the database.
- Create: `201` with exactly the contract fields, `averageRating: null`, `reviewCount: 0`. The stored `createdBy` is the admin's id.
- Validation: every missing field; the limits on both sides (title 200/201, description 2000/2001, director and cast name 100/101, cast 50/51, `releaseYear` 1887/1888 and current year +5/+6); text of spaces only; non-integer year; empty, unknown and duplicate genres; empty cast; duplicate cast in another letter case or with extra spaces; every forbidden field.
- Names are cleaned in the response.
- Duplicates: the same title with other letter case, spaces or punctuation and the same year gives `409`; another year gives `201`. Two simultaneous creates give one `201` and one `409`.
- `GET`, `PATCH` and `DELETE` with a malformed id give `400`, with an absent id `404`.
- `PATCH`: one field changes and the others stay; empty body `400`; a collision with another movie `409`; saving a movie's own title again `200`; counters are unchanged.
- `DELETE`: `204` with an empty body, then `404`.

Part B:

- Each filter, partial and in another letter case. `genre` is exact and an unknown one gives `400`. Combined filters use AND.
- Regular expression characters are literal: `?title=.*` does not return everything.
- `?title[$ne]=x` and `?title=a&title=b` give `400`; a null character (`%00`) gives `400`, not `500`.
- Pagination: defaults, `meta` values, last page, a page after the last; `page=0`, `limit=0`, `limit=101`, `page=1.5`, `page=abc` give `400`.
- Sorting: every field in both directions; unrated movies as decided in Q2; unknown `sort` or `order` gives `400`.

### Integration tests (`tests/integration/movie.repository.test.ts`)

- The unique index rejects a duplicate on create and on update.
- `update` does not touch counters that changed after the movie was read.
- `search` has no integration test of its own: the API tests of part B check it against MongoDB, including the order of movies with equal sort values.

### Unit tests

- `normalizeTitle` (including Hebrew, accents and punctuation-only titles), `cleanName`, `escapeRegex`, `averageRating`.
- `MovieService` with a fake repository: `NotFoundError`, `ConflictError`, `titleNormalized` updated only when `title` is sent, `createdBy` from the caller, other errors passed through.

## Tasks

One commit per TDD cycle. Nothing is committed or pushed until roniY asks.

Part A, branch `feature/movies`:

- [x] 1. `docs:` this plan, and the decisions in `SPEC.md`.
- [x] 2. `feat:` text and rating functions with unit tests.
- [x] 3. `feat:` Movie model and repository with integration tests.
- [x] 4. `feat:` `POST /movies`.
- [x] 5. `feat:` `GET /movies/:id`.
- [x] 6. `feat:` `PATCH /movies/:id`.
- [x] 7. `feat:` `DELETE /movies/:id`.
- [ ] 8. `docs:` README; review (findings only), `REVIEW_LOG.md`, pull request.

Part B, branch `feature/movies-search` (after part A is merged):

- [x] 9. `feat:` `GET /movies` with pagination and the default sort.
- [x] 10. `feat:` filters.
- [x] 11. `feat:` sorting.
- [ ] 12. `docs:` README; review, `REVIEW_LOG.md`, pull request.

## Plan review

Self-review by the AI agent that wrote the plan, on 2026-12-31, against `SPEC.md`, `CLAUDE.md` and the code at `61b264b`.

1. **Cascade delete cannot be done here.** SPEC 4.4 requires `DELETE /movies/:id` to delete the movie's reviews, but the Review model belongs to the reviews feature. That feature must add the cascade to `MovieService.delete`, with its test. *Status: must be mentioned in the pull request so it is not forgotten.*
2. **This feature depends on `feature/auth`** (`container.ts`, the token signer). Its branch must start from `main` after that pull request is merged, or from `feature/auth` until then. *Status: resolved. Pull request #3 is merged (`b2926f5`), and `feature/movies` starts from it.*
3. **The Hebrew decisions document contradicts `SPEC.md` here too:** it has one free-text search and no pagination or client sorting. Plan 02 decided that `SPEC.md` wins, so this plan follows `SPEC.md`. *Status: the partner should be told.*
4. **Punctuation is removed, not replaced by a space** (SPEC 4.2), so `Spider-Man` and `Spider Man` do not count as duplicates. *Status: follows SPEC; a small known limitation.*
5. **Two inputs would cause a `500` without a rule:** a very large `page` (the skip value overflows) and a null character in a text filter (not allowed in a MongoDB regular expression). *Status: covered by N5 and N6, with tests.*

## Result

### Part A (create, view, edit, delete) — 2027-01-01

**Delivered:** tasks 2–7, as in the Design table, and the README part of task 8. It was written before roniY accepted the recommendations and was not changed after. Tasks 4–7 are one commit, not four: the four endpoints were built together.

**Order of work:** all the tests of part A were written first and failed because the modules did not exist. The 94 API tests were also run with the code in place but the routes not mounted: all 94 failed. With the routes mounted they passed.

**Verification (Node 22.24.0 on Linux, mongod 8.3.18):** 22 test suites, 395 tests (268 before this feature). `npm run typecheck`, `npm run lint` and `npm run build` exit 0. Not run on Windows or on another Node version.

**Mutation check:** four deliberate breaks were each caught by at least one test: no unique index, no role check, title not normalized again on edit, cast duplicates compared with letter case.

**Checked against a running server** (`dist/server.js` with a real MongoDB): register, login, `403` as a user, then as an admin (role changed directly in the database) create, duplicate `409`, edit, view, delete, `404`.

**Still open:** the code review of task 8 and its `REVIEW_LOG.md` entry; the cascade delete (finding 1).

### Part B (list and search) — 2027-01-01

**Delivered:** tasks 9–11 and the README part of task 12.

**Order of work:** the 55 API tests of `GET /movies` and the unit tests of `escapeRegex` and `toPage` were written first and failed. The `MovieService.list` unit test was written after the service. Listing, filters and sorting were built together, not in three cycles.

**Verification (Node 22.24.0 on Linux, mongod 8.3.18):** 24 test suites, 457 tests. `npm run typecheck`, `npm run lint` and `npm run build` exit 0. Not run on Windows.

**Mutation check:** six deliberate breaks were each caught: no escaping of the search text, unrated movies not last, no sort by id at the end, sorting with letter case, unknown parameters ignored, control characters allowed.

**Still open:** the code review and its `REVIEW_LOG.md` entry.

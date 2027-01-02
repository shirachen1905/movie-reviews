# 04 — Reviews

- Owner: Person B (shirachen1905)
- Status: in progress
- Related SPEC sections: 3, 4.3, 4.4, 5.1–5.5, 6, 7, 8, 13 (D3, D10–D14, D19, D23–D25, D31–D34, D39)

## Goal
Everyone can read a movie's reviews. Logged-in users write one review per movie, authors edit theirs, authors and admins delete. The movie's `ratingSum` and `reviewCount` stay correct, and deleting a movie deletes its reviews.

Not part of this feature: seed, Swagger, refresh tokens, cleanup of movie or auth code (Roni's).

## Decisions (2027-01-02, Person B)

Recorded in `SPEC.md` as D51–D57.

| # | Decision | Status | Alternatives rejected |
|---|---|---|---|
| D51 | Review response: `{ id, movieId, author: { id, username }, rating, text, createdAt, updatedAt }`, built in one function. Confirms the [Proposed] author in SPEC 4.3 | **Accepted by Person B, waiting for Roni** | Flat `userId`/`username`; id only |
| D52 | `movie` and `user` never change. `PATCH` accepts only `rating` and `text`. Confirms the [Proposed] item in SPEC 4.3 | Accepted | Moving a review to another movie (two counters to fix) |
| D53 | The counter delta comes from the document returned by the atomic write itself: edit uses the *before* document of `findOneAndUpdate`, delete uses the document of `findOneAndDelete` | Accepted with the plan | Read, then write (two edits compute from the same old rating and drift); transactions (against D13); recompute after every write (reads all reviews, and can still write a stale total) |
| D54 | Create: check the movie, insert, `$inc`. If `$inc` matches no movie, delete the new review and answer `404`. Cascade deletes the movie first, then its reviews. The limits under "Simultaneous requests" are accepted | Accepted | Check only before insert (leaves orphans); `$inc` before insert (a duplicate needs an undo); reviews deleted first (a late insert survives); soft delete (rejected by D11) |
| D55 | Counter updates do not change the movie's `updatedAt` | Accepted | Every review bumps it (it would stop meaning "the movie was edited") |
| D56 | The list accepts only `page` and `limit`; anything else, including `sort` and `order`, gives `400` | Accepted | Sorting by rating or date (not asked for); ignoring unknown parameters (against D49's reasoning) |
| D57 | `POST` and `PATCH` look up the caller's username before writing. If the user of a valid token no longer exists (for example an old token after the seed cleared the users), the answer is `401` and nothing is saved or changed. An exception to SPEC 5.4 and 6 | Accepted | Trust the token and save a review without an author; answer `404` or `500`; check the user on every authenticated request (against SPEC 6) |

D58 and D59 are left for the seed feature.

## New assumptions
- **(new) N1** `text` is trimmed before the 1–2000 check (as plan 03 N3).
- **(new) N2** Usernames are read by the review repository with one `$in` query on the author ids: one per list page, and for one id in `POST` and `PATCH`. Rejected: `populate` (returns `null` and loses the author id if a user is missing); `$lookup` (more code); a method on `UserRepository` (edits Roni's code). In the list, an author who no longer exists is shown with `username: null`; only a direct database change can cause this.
- **(new) N3** `recompute(movieId)` is a service method for the seed, tests and repair. It is not safe while reviews are being written. Rejected: recomputing all movies in one pipeline; an HTTP endpoint (not asked for).
## Requirements
1. Permissions as SPEC 3. An admin may delete but not edit another user's review (`403`).
2. `rating`: integer 1–5. `text`: 1–2000 characters. Both required on create; `PATCH` needs at least one.
3. Unknown body fields give `400`, including `movie`, `movieId`, `user`, `author`, `createdAt`, `updatedAt` (D31).
4. One review per user per movie, by the unique index `(movie, user)`; a second gives `409`.
5. Counters change only with atomic `$inc`, without transactions (D12, D13).
6. Deleting a movie deletes its reviews (D11).
7. A token of a deleted user cannot create or edit a review (D57).
8. Only repositories use Mongoose. No new dependency.

## API contract

| Endpoint | Who | Success | Errors |
|---|---|---|---|
| `GET /movies/:movieId/reviews` | anyone | `200` `{ data, meta }`, newest first | `400`, `404` movie |
| `POST /movies/:movieId/reviews` | user, admin | `201` review | `400`, `401`, `404` movie, `409` |
| `PATCH /reviews/:id` | author | `200` review | `400`, `401`, `403`, `404` |
| `DELETE /reviews/:id` | author, admin | `204`, no body | `400`, `401`, `403`, `404` |

- `401`: no token or an invalid one; on `POST` and `PATCH` also a valid token whose user no longer exists (D57). The message is the default "Authentication required".
- Other messages: "Movie not found", "Review not found", "You have already reviewed this movie", default "Forbidden".
- Order: `authenticate`, `validate`, then the service. So an invalid body for a missing movie or review gives `400`.
- A movie with no reviews gives `200` with empty `data` and `totalPages: 0`.
- Query parameters on `POST`, `PATCH` and `DELETE` are ignored, as on the movie routes. `400` for unknown parameters applies to the list.

## Design

### Where `author.username` comes from
The token holds only the user id and role (SPEC 6), so the username is read from the users collection with `ReviewRepository.findUsernames(ids)` (N2).

- `POST`: the service looks up the caller's id **before** the insert. No user: `401`, nothing saved. Otherwise the same username goes into the response.
- `PATCH`: after the `404` and `403` checks the caller is known to be the author. The service looks up that id **before** the update. No user: `401`, nothing changed.
- `GET` list: one lookup for all author ids of the page.
- `DELETE` returns no body and needs no lookup.

`toPublicReview(review, username)` in the service is the only place that builds the response (D51).

### New files
| File | Content |
|---|---|
| `src/models/review.model.ts` | `movie`, `user` (refs), `rating`, `text`, timestamps. Unique index `{movie, user}`; list index `{movie, createdAt: -1, _id: -1}` |
| `src/repositories/review.repository.ts` | `create`, `findById`, `listByMovie`, `update`, `delete`, `deleteByMovie`, `totalsForMovie`, `findUsernames`. Returns plain records |
| `src/services/review.service.ts` | `list`, `create`, `update`, `delete`, `recompute`. Ownership checks, counters, error mapping, `toPublicReview` |
| `src/controllers/review.controller.ts` | HTTP only |
| `src/routes/review.routes.ts` | The four routes |
| `src/validators/review.schemas.ts` | Create and update bodies (`z.strictObject`), list query |

### Changes to existing files (only these)
| File | Change |
|---|---|
| `src/repositories/movie.repository.ts` | Add `addToCounters(id, {ratingSum, reviewCount}): Promise<boolean>` (`$inc`, `timestamps: false`, false if no movie) and `setCounters(id, totals)` |
| `src/services/movie.service.ts` | Constructor also takes `Pick<ReviewRepository, 'deleteByMovie'>`; `delete` calls it after the movie is deleted |
| `tests/unit/movie.service.test.ts` | Pass the fake review repository |
| `src/validators/common.schemas.ts` | Add `movieIdParamsSchema`, built from `idParamsSchema.shape.id` |
| `src/container.ts`, `src/routes/index.ts` | Wiring |

### Reused
`asyncHandler`, `validate`, `authenticate`, `toPage`/`PageRequest` (`utils/pagination.ts`), `paginationFields` and `idParamsSchema` (`validators/common.schemas.ts`), `UnauthorizedError`/`NotFoundError`/`ForbiddenError`/`ConflictError`, `DuplicateKeyError`/`duplicateKeyField`, `MovieRepository.findById` (movie existence), `tests/setup/mongo.ts`, `signAccessToken`.

### Flows
- **List:** movie exists, else `404`; find by movie, sort `createdAt` desc then `_id` desc, skip, limit; count; one username lookup.
- **Create:** caller's username, else `401`; movie exists, else `404`; insert (`DuplicateKeyError` → `409`); `addToCounters(+rating, +1)`; if false, delete the review and `404`.
- **Update:** `findById` → `404`; not the author → `403`; caller's username, else `401`; atomic update → `null` means `404`; if `newRating − beforeRating ≠ 0`, `$inc` it.
- **Delete:** `findById` → `404`; not author and not admin → `403`; atomic delete → `null` means `404`; `$inc` minus the **deleted** document's rating, −1.
- The ownership check before the write is safe because the author never changes (D52).
- **Returning the edited review:** the update returns the *before* document, so the repository sets `updatedAt` itself in the `$set` (with `timestamps: false`) and returns the before-values merged with the changes. The response then equals what is stored.
- `totalsForMovie` is an aggregation, which does not cast strings: convert the id to `ObjectId`.

### Simultaneous requests
| Case | Result |
|---|---|
| Two creates, same user and movie | Index lets one through (`201`, `409`); only the winner increments |
| Two edits of one review | Each gets its real predecessor, so the deltas add up to the final rating |
| Two deletes | One gets the document and decrements; the other gets `404` |
| Edit and delete | Edit first: delete subtracts the new rating. Delete first: edit gets `404` |
| Movie deleted during create | Insert before the cascade: the cascade removes it. Insert after: `$inc` matches nothing and the review is removed. No orphans |

Accepted limits (D54): between the two writes, a reader can see counters that are briefly behind. A crash or database error there leaves them wrong until `recompute` (SPEC 13); a retried create then gets `409`. A crash between the movie delete and the cascade leaves invisible orphan reviews.

## Test plan (write these first)

Callers of `POST` and `PATCH` must exist in the database, so the tests create real users and sign tokens for their ids.

### API tests (`tests/api/reviews.test.ts`)
- Permission matrix: anonymous, user, author, other user, admin for all four endpoints; bad token `401`. A `403` changes neither review nor counters.
- Deleted user: a valid token of a user who is not in the database gets `401` on `POST` (no review stored, counters unchanged) and on `PATCH` of that user's review (review and counters unchanged).
- `author.username` is correct in `POST`, `PATCH` and list responses.
- Validation: missing fields; `rating` 0, 1, 5, 6, 4.5, `"5"`, `null`; `text` empty, spaces only, 2000, 2001, not a string; `PATCH {}`; each forbidden field.
- `400` malformed `movieId` or `id`; `404` absent movie (list, create) and review (edit, delete).
- `409` second review; same user on another movie `201`; another user on the same movie `201`; after deleting, a new review `201`.
- Response has exactly the D51 fields, with no email or password hash.
- List: only this movie's reviews, newest first, defaults, `meta`, last page, page after last, `page=0`, `limit=101`, `page=abc`, `?sort=rating`, `?foo=1`.
- `GET /movies/:id` shows the right `averageRating` and `reviewCount` after add, edit, delete; the movie's `updatedAt` is unchanged (D55).
- `DELETE /movies/:id` removes that movie's reviews and no others.

### Integration tests
- `review.repository.test.ts`: unique index; `update` returns the old rating and stores the returned `updatedAt`; second `delete` returns `null`; order with equal `createdAt`; `deleteByMovie`; `totalsForMovie`, also with no reviews; `findUsernames`, also with an id that has no user.
- `review.consistency.test.ts` (real service and repositories): counters equal `totalsForMovie` after mixed add/edit/delete; parallel creates by one user; parallel edits; parallel deletes; edit with delete; movie deleted between the existence check and the insert (forced by a wrapper, so it is deterministic); `recompute` repairs broken counters.

### Unit tests (`review.service.test.ts`, fake repositories)
- `401`, `403`, `404`, `409` mapping; admin delete allowed, admin edit refused; other errors passed through.
- Missing user: `create` and `update` throw `UnauthorizedError` and never call the write or `addToCounters`.
- Delta comes from the write's result: `findById` returns another rating than `update`/`delete`, and the `$inc` must follow the latter.
- `addToCounters` false → review removed and `404`.
- `MovieService.delete` cascades, and does not when the movie is missing.

## Tasks (one commit each, only when the owner asks)
- [x] 1. `docs:` this plan; approved decisions in `SPEC.md`.
- [x] 2. `feat:` Review model, `create`, `findById`, `findUsernames`, unique index.
- [x] 3. `feat:` `addToCounters` and `POST` (matrix, validation, `401` for a deleted user, `404`, `409`, deleted movie).
- [x] 4. `feat:` `GET` list with usernames and pagination.
- [x] 5. `feat:` `PATCH`.
- [x] 6. `feat:` `DELETE`.
- [x] 7. `feat:` cascade delete.
- [x] 8. `feat:` `recompute` and the consistency tests.
- [ ] 9. `docs:` README; review (findings only), summary under Result, pull request.

Each code commit needs `npm test`, `typecheck`, `lint`, `build` passing. At the end, a mutation check as in plan 03 (delta from the first read, no compensation, no cascade, no unique index, no user lookup).

## Plan review
Self-review by the AI agent that wrote the plan, on 2027-01-02, against `SPEC.md`, `CLAUDE.md` and the code at `fc86098`. The owner then reviewed it.

1. SPEC 4.3 leaves immutability and the author fields [Proposed]. *D51 (waiting for Roni), D52.*
2. SPEC says "newest first **by default**" but defines no `sort` for reviews. *D56.*
3. SPEC 4.4 does not cover concurrent edit/delete or a movie deleted during create. *D53, D54.*
4. SPEC 4.4 says a cascade needs no counter update; true. It does not give the order of the two deletes. *D54.*
5. SPEC 4.4 does not say whether `recompute` is safe under writes. It is not. *N3.*
6. SPEC 5.4 does not say what the list of a missing movie returns. *`404`, as the feature request asks.*
7. SPEC 8 mentions consistency after the seed. *Left to the seed feature.*
8. Parallel-request tests may not really interleave. *The unit and forced-order tests are the real guarantee.*
9. The second index (list order) is not in SPEC. *Small design detail; no new dependency.*
10. Found by the owner: `POST` and `PATCH` return a username that the token does not hold. *N2, D57.*
11. SPEC 6 says the server trusts the token without a database query, and SPEC 5.4 lists `401` only for a missing, invalid or expired token. The user lookup on `POST` and `PATCH` is a narrow exception to both. `DELETE` and the movie routes still trust the token alone. *D57; `SPEC.md` 5.4 and 6 are updated with it.*

## Notes for the final review
- `npm audit` (report only, 2027-01-02). Production (`--omit=dev`): 2 moderate (`mongodb`, and `mongoose` which depends on it), none high or critical. With development dependencies: 26 (4 critical, 1 high, 21 moderate), from packages under `mongodb-memory-server`, `jest` and `nodemon`. `npm install` also listed 4 packages with install scripts not covered by `allowScripts`. The owner asked not to update packages in this branch.

## Result

### 2027-01-02

**Delivered:** tasks 2–8, as in the Design section, and the README part of task 9. Done earlier than planned: `ReviewRepository.delete` and the first consistency test (both in task 3). Each of tasks 2–8 is one commit.

**Order of work:** the tests of each task were written first and seen failing. In tasks 3–7 the API tests failed on behavior, before their route or logic existed (task 2 failed only on a missing module). Service and repository tests failed against empty stubs. In task 8 the mixed-sequence, cascade and parallel-create tests failed only because the stub reported zero totals: the counters were already correct.

**Verification (Node 26.13.0):** 28 test suites, 615 tests. `npm run typecheck`, `npm run lint` and `npm run build` exit 0. Not run on another Node version or operating system, and not against a running server.

**Mutation check:** each deliberate break was caught by at least one test: counter change taken from the first read (edit, and delete), no removal of a review of a deleted movie, no cascade, no unique index, no user lookup, and `recompute` changing `updatedAt`.

**Review of the branch (2027-01-02, at `3111178`):** by Claude Sonnet 5.6, the AI agent that also wrote the code, so it is not independent. The decisions are the owner's. No high-severity finding; 12 medium and low findings.

Fixed (documentation only):
- The README said the server never looks the user up, without the D57 exception.
- The README test description and folder layout did not include the reviews.
- SPEC section 13 did not list the orphan-review limit.
- This Result section was empty.

Deferred:
- Nothing can run `recompute` yet (no script, no endpoint): to the seed feature.
- `npm audit` (see the notes above): to a separate dependency branch.
- The SPEC header still says nothing is implemented: to the final documentation update.

Will not be fixed:
- No code change for orphan reviews left when the cascade fails after the movie is deleted (accepted in D54, now in SPEC 13). No test covers an orphan review.
- D53–D56 are recorded only in the SPEC decision log, not in sections 4.4 and 5.2.
- Small points with no effect on API behavior: `ReviewedMovieStore` is declared differently from the other store types; the review repository imports `CounterDelta` from the movie repository and uses it for totals too; `movieNotFound` is written in two services; one API test signs a token it already has; `totalsForMovie` with a malformed id throws a database library error, not `NotFoundError` (found by reading the code, not by running it).

Also checked, with no finding: layer boundaries, input validation and ownership checks, environment variables and secrets (pattern search of the branch diff), and code style. Not checked: the branch against `docs/assignment.pdf`.

**Still open:** D51 waits for Roni; the pull request and Roni's review.

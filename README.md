# movie-reviews

A RESTful backend API for a movie review system, built with Node.js, Express, TypeScript, and MongoDB.

**Status:** the project skeleton, users (register and login), movies (management, listing and search) and reviews are done. Swagger and sample data are planned (see [SPEC.md](SPEC.md)).

## Requirements

- Node.js. Developed on 26.13.0, where `node_modules` was installed. `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` also pass on 22.23.5 and 24.22.3. There is no `engines` field, and no other version was checked.
- A running MongoDB to start the server (the tests do not need one, see Test).

## Install

```bash
npm install
```

## Configure

Create a real `.env` from the template and edit it. Never commit `.env` (it is in `.gitignore`).

```bash
cp .env.example .env
```

| Variable | Notes |
|---|---|
| `PORT` | Optional, default `3000`. |
| `NODE_ENV` | `development`, `test` or `production`. |
| `MONGODB_URI` | Connection string of your MongoDB. |
| `JWT_SECRET` | At least 32 characters. The placeholder in `.env.example` is deliberately too short, so the server refuses to start until you replace it. |
| `JWT_EXPIRES_IN` | A number and a unit, for example `1h`. |

The server validates these at start-up and stops with a clear error if one is missing or invalid.

## Run

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server with `nodemon` and `ts-node`, reading `.env`. |
| `npm run build` | Compiles `src` to `dist`. |
| `npm start` | Runs the compiled server (`dist/server.js`), reading `.env`. Run `npm run build` first. |

The server connects to MongoDB first and then listens. If the connection fails it prints a short error and exits with code 1.

Check that it is up: `curl http://localhost:3000/health` returns `{"status":"ok"}`. This only shows that the process answers; it does not check the database.

`npm run dev` and `npm start` need a real `.env` (the scripts use `--env-file=.env`) and a reachable MongoDB.

## API

| Method and path | Who | Success |
|---|---|---|
| `GET /health` | anyone | `200` `{ "status": "ok" }` |
| `POST /auth/register` | anyone | `201` with the new user (`id`, `username`, `email`, `role`, `createdAt`, `updatedAt`) |
| `POST /auth/login` | anyone | `200` `{ "accessToken": "<jwt>" }` |
| `GET /movies` | anyone | `200` `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }` |
| `GET /movies/:id` | anyone | `200` with the movie, including `averageRating` and `reviewCount` |
| `POST /movies` | admin | `201` with the movie |
| `PATCH /movies/:id` | admin | `200` with the movie; send only the fields to change |
| `DELETE /movies/:id` | admin | `204`; also deletes the movie's reviews |
| `GET /movies/:movieId/reviews` | anyone | `200` `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }` |
| `POST /movies/:movieId/reviews` | any logged-in user | `201` with the review |
| `PATCH /reviews/:id` | the author | `200` with the review; send only the fields to change |
| `DELETE /reviews/:id` | the author or an admin | `204` |

Register body: `{ "username", "email", "password" }`. Rules: `username` 3–30 English letters, digits or `_`, unique ignoring letter case; `email` valid, stored lowercase, unique; `password` 8–72 bytes in UTF-8 (the same as characters for English text), used exactly as typed. Any other field, including `role`, is rejected with `400`. A taken email or username gives `409`.

Login body: `{ "email", "password" }`. A wrong email or password gives `401` with one generic message.

Movie body: `{ "title", "releaseYear", "genres", "director", "cast", "description" }`, all required on create. `genres` is a list of values from the closed list in [SPEC.md](SPEC.md) section 4.6, and `cast` is a list of names. The limits are in SPEC section 4.2. The same title (ignoring letter case, punctuation and extra spaces) in the same year gives `409`. `averageRating` is rounded to one decimal and is `null` while there are no reviews.

`GET /movies` query parameters, all optional and combined with AND:

| Parameter | Meaning |
|---|---|
| `title`, `director`, `actor`, `description` | Text that must appear in the field, ignoring letter case |
| `genre` | Exact value from the genre list |
| `year` | Exact release year |
| `sort` | `title`, `releaseYear`, `director`, `averageRating`, `reviewCount` or `createdAt`. Default: newest first |
| `order` | `asc` (default when `sort` is sent) or `desc` |
| `page`, `limit` | Default `1` and `10`; `limit` is at most `100` |

An unknown parameter or an invalid value gives `400`. Movies without reviews are last when sorting by `averageRating`, in both directions. Example: `/movies?genre=Drama&sort=averageRating&order=desc`.

Review body: `{ "rating", "text" }`, both required on create. `rating` is a whole number from 1 to 5, and `text` has 1–2000 characters after trimming. Any other field is rejected with `400`. A user may review a movie once; a second review gives `409`. Only the author may edit, not even an admin.

A review in a response is `{ "id", "movieId", "author": { "id", "username" }, "rating", "text", "createdAt", "updatedAt" }`.

`GET /movies/:movieId/reviews` returns the newest reviews first. Its only query parameters are `page` and `limit`, with the same defaults and limit as `GET /movies`; anything else gives `400`. A movie that does not exist gives `404`.

Adding, editing or deleting a review updates the movie's `reviewCount` and `averageRating`. If the user of a valid token no longer exists, creating or editing a review gives `401`.

### Authentication

- Send the token as `Authorization: Bearer <token>`. It is valid for `JWT_EXPIRES_IN` (default 1 hour). There is no refresh token: log in again.
- Registration always creates a `user`. There is no API to create or promote an admin. The first admin is created outside the API (the seed command, still to come).
- The token carries the user id and role, and the server does not look the user up on each request. The one exception is creating or editing a review: the server looks up the author's username, and answers `401` if the user no longer exists. **A role changed directly in the database applies only after the user logs in again.**

## Test

```bash
npm test             # all tests (Jest, ts-jest, supertest)
npm run typecheck    # tsc --noEmit, includes the tests
npm run lint         # ESLint
```

Integration tests and the auth, movies and reviews API tests use `mongodb-memory-server`, so no local MongoDB is needed. **The first run downloads a mongod binary (about 75 MB) and can take over a minute** (85 seconds on the first run here). Later runs take about 1 second for that suite.

## Architecture

Layers, with folders organized by layer:

```
routes  ->  controllers  ->  services  ->  repositories  ->  models
```

- **routes** map URLs to controllers.
- **controllers** handle HTTP only.
- **services** hold business rules and ownership checks.
- **repositories** are the only layer that uses Mongoose.
- **models** are the Mongoose schemas.

Authentication and role checks are middleware. Errors are custom classes thrown from services and converted by one central error-handling middleware to `{ "error": { "code", "message", "details?" } }`. Input is validated at the API boundary with Zod.

Folder layout as it exists now:

```
src/
  app.ts            builds the Express app (no port, no database)
  server.ts         connects to MongoDB, then listens
  config/           env.ts (validated environment), database.ts
  container.ts      wires repositories into services and services into controllers
  routes/           index.ts, health.routes.ts, auth.routes.ts, movie.routes.ts, review.routes.ts
  controllers/      health.controller.ts, auth.controller.ts, movie.controller.ts, review.controller.ts
  services/         auth.service.ts (register, login), movie.service.ts, review.service.ts
  repositories/     user.repository.ts, movie.repository.ts, review.repository.ts, DuplicateKeyError.ts
  models/           user.model.ts, movie.model.ts, review.model.ts, collation.ts
  validators/       Zod request schemas (auth, movie, review, common)
  middlewares/      authenticate, requireRole, validate, errorHandler, notFound
  errors/           custom error classes
  types/            auth types, genre list, Express request typing
  utils/            asyncHandler, password (bcrypt), token (JWT signing), text (title and name cleaning, search escaping), rating, pagination
tests/
  api/              HTTP tests with supertest (the auth, movies and reviews tests use mongodb-memory-server)
  unit/             middleware, config, error, service and utility tests
  integration/      tests against mongodb-memory-server
  setup/            test environment and MongoDB helper
```

## Not available yet

There is no seed command and no Swagger UI, so there is no admin user yet.

**Planned:** sample data (at least 10 movies and 30 reviews, with the first admin), and Swagger documentation.

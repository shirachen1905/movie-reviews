# movie-reviews

A RESTful backend API for a movie review system, built with Node.js, Express, TypeScript, and MongoDB.

**Status:** the project skeleton and users (register and login) are done. Movies, reviews, Swagger and sample data are planned (see [SPEC.md](SPEC.md)).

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

Register body: `{ "username", "email", "password" }`. Rules: `username` 3–30 English letters, digits or `_`, unique ignoring letter case; `email` valid, stored lowercase, unique; `password` 8–72 bytes in UTF-8 (the same as characters for English text), used exactly as typed. Any other field, including `role`, is rejected with `400`. A taken email or username gives `409`.

Login body: `{ "email", "password" }`. A wrong email or password gives `401` with one generic message.

### Authentication

- Send the token as `Authorization: Bearer <token>`. It is valid for `JWT_EXPIRES_IN` (default 1 hour). There is no refresh token: log in again.
- Registration always creates a `user`. There is no API to create or promote an admin. The first admin is created outside the API (the seed command, still to come).
- The token carries the user id and role, and the server does not look the user up on each request. **A role changed directly in the database applies only after the user logs in again.**

## Test

```bash
npm test             # all tests (Jest, ts-jest, supertest)
npm run typecheck    # tsc --noEmit, includes the tests
npm run lint         # ESLint
```

Integration tests and the auth API tests use `mongodb-memory-server`, so no local MongoDB is needed. **The first run downloads a mongod binary (about 75 MB) and can take over a minute** (85 seconds on the first run here). Later runs take about 1 second for that suite.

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
  routes/           index.ts, health.routes.ts, auth.routes.ts
  controllers/      health.controller.ts, auth.controller.ts
  services/         auth.service.ts (register, login)
  repositories/     user.repository.ts, DuplicateKeyError.ts
  models/           user.model.ts
  validators/       Zod request schemas (auth.schemas.ts)
  middlewares/      authenticate, requireRole, validate, errorHandler, notFound
  errors/           custom error classes
  types/            auth types, Express request typing
  utils/            asyncHandler, password (bcrypt), token (JWT signing)
tests/
  api/              HTTP tests with supertest (the auth tests use mongodb-memory-server)
  unit/             middleware, config, error, service and utility tests
  integration/      tests against mongodb-memory-server
  setup/            test environment and MongoDB helper
```

## Not available yet

There is no seed command and no Swagger UI, so there is no admin user yet.

**Planned:** movies, reviews with rating counters, sample data (at least 10 movies and 30 reviews, with the first admin), and Swagger documentation.

# movie-reviews

A RESTful backend API for a movie review system, built with Node.js, Express, TypeScript, and MongoDB.

**Status:** project skeleton only. The only endpoint so far is `GET /health`. Register, login, movies, reviews, Swagger and sample data are planned (see [SPEC.md](SPEC.md)).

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

## Test

```bash
npm test             # all tests (Jest, ts-jest, supertest)
npm run typecheck    # tsc --noEmit, includes the tests
npm run lint         # ESLint
```

Integration tests use `mongodb-memory-server`, so no local MongoDB is needed. **The first run downloads a mongod binary (about 75 MB) and can take over a minute** (85 seconds on the first run here). Later runs take about 1 second for that suite.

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
  routes/           index.ts, health.routes.ts
  controllers/      health.controller.ts
  services/         (empty so far)
  repositories/     (empty so far)
  models/           (empty so far)
  middlewares/      authenticate, requireRole, validate, errorHandler, notFound
  errors/           custom error classes
  types/            auth types, Express request typing
  utils/            asyncHandler
tests/
  api/              HTTP tests with supertest, no database
  unit/             middleware, config and error tests
  integration/      tests against mongodb-memory-server
  setup/            test environment and MongoDB helper
```

## Not available yet

There is no seed command, no Swagger UI and no endpoint other than `GET /health`.

**Planned:** users with register and login, movies, reviews with rating counters, sample data (at least 10 movies and 30 reviews), and Swagger documentation.

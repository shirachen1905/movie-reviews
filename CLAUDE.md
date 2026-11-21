# CLAUDE.md — Instructions for AI agents working on this repository

This repository is a two-person Full Stack course assignment: a Movie Reviews REST API. The work is graded on the working application **and** on the quality of the development process (documentation, Git history, reviews, review logs). Work like a careful senior engineer who must be able to explain every change to the team.

## 1. Source of truth (highest first)

1. The original assignment document: `docs/assignment.pdf`.
2. `SPEC.md` — agreed requirements, decisions and their rationale.
3. This file.
4. Feature plans in `docs/features/`.

If two of them disagree, the higher one wins. Tell the team about the conflict instead of choosing silently.

Do not invent requirements. Do not turn a suggestion into a mandatory rule. Items marked **[Proposed]** or **[Open]** in `SPEC.md` are not decided: ask before relying on them. Do not change `SPEC.md` without the team's approval, except to record a decision the team has just made.

## 2. Technology constraint

Use only the technologies required and taught by the lecturer: Node.js, Express, TypeScript (`strict`), MongoDB with Mongoose, JWT, Jest with `ts-jest`, ESLint, Zod, Swagger, Git and GitHub. The full list and the proposed supporting libraries are in `SPEC.md`, section 11.

**Never add a new dependency, tool or framework without explicit approval from the team.** When a new library seems useful, explain why, give the alternatives and wait for the decision.

## 3. Architecture rules

- Layers: `routes` → `controllers` → `services` → `repositories` → `models`. Folders are organized **by layer**.
- Controllers handle HTTP only. Business rules live in services. Only repositories use Mongoose. Do not skip layers. Exception (SPEC D42): infrastructure endpoints such as `GET /health` have no business rule and no data, so they use a controller without a service or repository.
- Authentication and role checks are middleware. Ownership checks are in services.
- Errors are custom error classes thrown from services and converted by **one** central error-handling middleware to the agreed format. Do not build error responses by hand in controllers.
- Services get their repositories through the constructor (manual dependency injection, no DI library). The wiring happens in one place.
- `app.ts` builds the Express app; `server.ts` connects to the database and starts listening.
- Validate input at the API boundary with Zod (body, path and query parameters). Reject unknown fields with `400`.
- Never trust fields the client must not set (`role`, `ratingSum`, `reviewCount`, `createdBy`, `createdAt`, `updatedAt`, `titleNormalized`).
- Keep it simple. Prefer clear, boring solutions over abstractions that the assignment does not need.

### Code style

One consistent style for the whole codebase, in source code **and** in tests:

- Define functions as const arrow functions: `const name = (...) => { ... };`. Do not use `function` declarations or `function` expressions.
- Always end statements with a semicolon, including these `const` declarations.
- Exceptions: class constructors and methods, and cases where the language really requires `function` (none exist in the project today). Express error middleware must keep its four parameters (`error, req, res, next`).
- ESLint enforces the function style for **declarations** (`func-style`) and for **callbacks** (`prefer-arrow-callback`), and it enforces semicolons (`semi`).
- ESLint does not catch a function expression assigned to a const (`const a = function () {}`). That is checked in code review.

## 4. Working method

For every feature:

1. **Plan first.** Create a plan file in `docs/features/` (see its README) before writing code. The plan must be saved so that the work can be resumed after a restart.
2. **Review the plan** for gaps and contradictions with `SPEC.md` before implementing. Record what was found.
3. **TDD, top-down:** define the API contract, write failing API tests, then build route, controller and service step by step, add unit tests, make everything pass, then refactor.
4. **Layer by layer.** Test every layer before moving on. Keep changes small and incremental.
5. **Run the tests** and read the result. Run them again after every fix.
6. **Review before committing** (section 5). Findings first, fixes after.
7. **Commit** (section 6) and open a pull request.

Ask the team a question when a decision is genuinely theirs. Otherwise follow `SPEC.md`.

## 5. Code review protocol

Before each commit, review the work and report **findings only — do not change anything yet**. Check at least:

- architecture and layer boundaries
- error handling and status codes
- tests (coverage of the permission matrix, edge cases, counter consistency)
- unnecessary coupling
- environment variables and secrets
- missing documentation
- security issues (authorization, input validation, password and token handling)

Then the team decides which findings to fix. Fix them in a separate step. Record every real review in `REVIEW_LOG.md` (findings, decisions, fix reference).

## 6. Git rules

- GitHub Flow: one branch per task (`feature/...`, `fix/...`, `docs/...`), a pull request, review by the other team member, merge, delete the branch.
- **Never commit directly to `main`. Never force-push.**
- Conventional Commits: `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`.
- One commit per TDD cycle: the test and the code that makes it pass go together.
- Commit and push only when the team asks. Keep each commit focused and the message meaningful.
- Commit messages: a short Conventional Commit subject and a body of at most a few lines saying what changed and why. Details belong in the feature plan and `REVIEW_LOG.md`. State only what really happened (for example, tests written first).
- Never commit secrets: no `.env`, keys or credentials. Keep `.env.example` up to date instead.

## 7. Integrity rules

- **Never claim that tests, builds, linters or reviews were run unless they were actually run.** Report real output, including failures.
- Never fabricate entries in `REVIEW_LOG.md` or in commit and pull request descriptions. If the red-then-green sequence of a TDD cycle really happened, it may be documented; otherwise do not say so.
- Document real decisions with their rationale. Keep `SPEC.md` accurate.
- If something cannot be verified, say so plainly.

## 8. Language

- All files, code, identifiers, commit messages and documentation are in **English**.

## 9. Commands

These are the scripts in `package.json`. Each was run for real when this section was written (Node 26.13.0); `dev` and `start` were checked by hand by the author with a real `.env` and a local MongoDB. A seed command does not exist yet; do not invent it. Add it here when it exists.

| Command | Purpose |
|---|---|
| `npm install` | Install dependencies. |
| `npm run dev` | Start with `nodemon` and `ts-node`, reading `.env`. Needs a real `.env` and a reachable MongoDB. |
| `npm run build` | Compile `src` to `dist` (`tsconfig.build.json`). |
| `npm start` | Run `dist/server.js`, reading `.env`. Needs a real `.env` (the script uses `--env-file=.env`) and a reachable MongoDB. Run `npm run build` first. |
| `npm test` | Jest. The first run downloads a mongod binary (about 75 MB) for `mongodb-memory-server`. |
| `npm run typecheck` | `tsc --noEmit`, includes `tests`. |
| `npm run lint` | ESLint. |

Before every commit that changes code or tests, `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` must all pass. Documentation-only commits do not need them.

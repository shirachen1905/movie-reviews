# REVIEW_LOG

A record of **real** code reviews performed on this project. An entry is added only after a review actually happened. Nothing here is a template example presented as history.

## Rules

1. Review first, fix later. A review reports findings only; the team then decides what to fix.
2. Log reviews done by a team member and reviews done by an AI agent. Say which one.
3. Link each finding to its outcome (the fix commit, or the reason it was not fixed).
4. Never edit past entries to hide a mistake. Add a follow-up entry instead.

## Severity scale

| Severity | Meaning |
|---|---|
| high | Wrong behavior, security problem or broken requirement |
| medium | Weak design, missing test or error handling |
| low | Style, naming or documentation |

## Decision values

`fix` (will be fixed), `fixed` (fixed, with commit), `wontfix` (rejected, with reason), `defer` (postponed, with reason).

## Entry template

Copy this block for each review.

```
### Review N — <short title>

- Date:
- Reviewer: <name> (team member | AI agent)
- Scope: <pull request / commit range / files>
- Checklist: architecture, error handling, tests, coupling, environment variables, documentation, security

| # | Severity | Location | Finding | Decision | Resolution |
|---|---|---|---|---|---|
| 1 | | | | | |

Notes:
```

## Reviews

### Review 1 — Project skeleton (feature 01), before the pull request

- Date: 2026-11-21
- Reviewer: Claude Sonnet 5.5 (AI agent, through Claude Code). The decisions below were made by shira chen.
- Scope: branch `feature/project-skeleton`, the 15 commits after `649c643` up to and including `dbf612a` (the tree that was reviewed). The tree was clean at the time.
- Checklist: architecture, error handling, tests, coupling, environment variables, documentation, security

| # | Severity | Location | Finding | Decision | Resolution |
|---|---|---|---|---|---|
| 1 | medium | `src/server.ts:5-18` | The start-up behavior had no automated test: exit code 1 on a failed connection and the promise that the URI and credentials are never printed were checked only by hand. | fixed | `a759fc9` fix: handle the listen error and test the start-up messages. The messages are now built by pure functions in `src/utils/startupMessages.ts`, covered by unit tests (written first, seen failing). The exit codes and the real start-up are still checked by hand only, as agreed. |
| 2 | low | `src/server.ts:15` | Plan gap 14: a listen error such as `EADDRINUSE` printed a raw stack trace. The exit code was already 1 (checked); the plan wording that suggested otherwise was corrected. | fixed | `a759fc9` (same commit as finding 1). Checked by hand with the port taken: one clear line, exit code 1. |
| 3 | low | `src/app.ts:8` | Responses carried `X-Powered-By: Express`. | fixed | `c63eb62` fix: do not send the X-Powered-By header. API test written first and seen failing. |
| 4 | low | `docs/features/01-project-skeleton.md` | The plan was stale: Status, Result, gap 8 (said "one line in section 3") and gaps 3, 4, 5 and 10 worded as open risks although resolved. | fixed | `3d4a806` docs: fill in the feature 01 result and update the plan and README. Status was left "in progress" until this review is recorded and the pull request is merged. |
| 5 | low | `README.md`, Requirements | Said only Node 26.13.0 was verified, although the four checks also pass on 22.23.5 and 24.22.3. | fixed | `3d4a806` (same commit as finding 4). |
| 6 | low | `src/config/env.ts:63`, `src/server.ts:2` | An invalid environment gives a clear message but also prints a Node stack trace (exit code 1). | wontfix | Not fixed by decision of shira chen. The message for an invalid environment is already clear (it names the variable and the rule, never the value); only a Node stack trace is added to it, and exit code 1 was verified. |
| N1 | low | `tests/api`, `tests/integration`, `tests/unit` | `.gitkeep` files in folders that now contain tests. | fixed | `60dd152` chore: remove .gitkeep files from non-empty test folders. The three `.gitkeep` files in the empty `src` folders stay. |
| N2 | low | `authenticate.ts:22`, `errorHandler.ts:15`, `AppError.ts:41-47` | Three small coverage gaps: a JWT with a string payload, a thrown non-object error, the default messages of the error classes. | fixed | `1651129` test: cover string payload, non-object errors and default messages. These cover existing behavior, so they were not seen failing first. A mutation check showed that the string-payload test cannot detect removal of the guard (a string payload is rejected a few lines later anyway); the other two mutations were detected. |
| N3 | low | `package.json` `start`, `nodemon.json` | `--env-file=.env` fails with `node: .env: not found` when no `.env` exists. `--env-file-if-exists` would relax it but raises the minimum Node version. | wontfix | Not changed by decision of shira chen. `--env-file-if-exists` would raise the minimum Node version, and the review itself did not recommend it without a decision. The behavior is documented in the README and in CLAUDE.md section 9. |
| N4 | low | `src/config/env.ts` | `NODE_ENV` accepts only three values, `MONGODB_URI` is not checked for a scheme, `JWT_SECRET` has only a length check. | wontfix | Not a finding: this is what the plan specifies. Listed for the record, nothing changed. |

Process notes (not code findings, nothing changed):

| # | Item | Decision | Reason |
|---|---|---|---|
| P1 | The message of `eea5819` (feat: map 4xx errors created by Express to a generic 400) says that `SPEC.md` is unchanged because section 5.4 "already maps malformed input to 400". That overstated SPEC 5.4. | wontfix | The commit is already on `origin/feature/project-skeleton`; rewriting its message needs a force-push. `a9deba2` (docs: record Bearer decision, D43 and D44 in SPEC) corrected the record: D43 and D44 extend section 5.4. |

Areas checked with no finding:
- Layer boundaries and coupling: Mongoose is imported only in `src/config/database.ts`; `authenticate` is proven by a test not to load it; `/health` is the approved D42 exception.
- Error handling: one central handler, the status and error codes of SPEC 5.4, no stack trace or library message in responses.
- Authentication: HS256 pinned, `exp` required, `sub` and `role` validated, one generic 401, `requireRole` fails closed, no secret in the code.
- Secrets: a scan of the tracked files found only a fake password in `tests/unit/env.test.ts`; no `.env` file in the history except `.env.example`; `.env` is ignored.

Not verified:
- Windows and Linux.
- `npm audit` and dependency vulnerabilities (not run).
- A clean install (`npm install` from an empty `node_modules`) on Node 22 or 24. `node_modules` was installed on Node 26.13.0.
- Automated tests of the exit codes and of the real start-up of `server.ts` (checked by hand only).

Evidence of the checks that were run: at `dbf612a`, `npm test` (147 tests), `typecheck`, `lint` and `build` exited 0 on Node 22.23.5, 24.22.3 and 26.13.0. After the fixes, at `1651129`, the same four commands exited 0 on all three versions with 168 tests (the later commit `3d4a806` changed only documentation).

Notes:
- The review and the fixes are in this branch. This entry is recorded in this commit.
- The earlier review of pull request #1 (initial specification) is not part of this entry.

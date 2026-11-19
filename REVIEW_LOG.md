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

No reviews have been performed yet.

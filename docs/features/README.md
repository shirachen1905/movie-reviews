# Feature plans

Every feature gets a plan file here **before** implementation starts. The plan survives restarts of the AI agent, tells a teammate exactly what was intended, and leaves a record of the tasks that were completed.

## Convention

- One file per feature: `NN-short-name.md` (for example `01-project-skeleton.md`).
- Written before coding, reviewed for gaps, then updated as the work progresses.
- The plan must follow `SPEC.md`. If it needs something `SPEC.md` does not cover, raise it with the team first.
- Commit the plan together with, or before, the first commit of the feature.

## Template

```
# NN — Feature name

- Owner:
- Status: planned | in progress | done
- Related SPEC sections:

## Goal
What this feature delivers, in a few sentences.

## Requirements
What must be true when it is done. Reference the SPEC decisions (D#). Mark anything that is a new assumption.

## API contract
Endpoints, request and response shapes, status codes, permissions.

## Design
Which layers are touched, which files, new error cases, new indexes.

## Test plan (write these first)
- API tests:
- Integration tests:
- Unit tests:

## Tasks
- [ ] ...

## Plan review
Gaps, contradictions or risks found before implementation, and how they were resolved.

## Result
What was actually done, what was tested and how it was verified. Fill in after completion, with real results only.
```

# TADSS28 · Isolation

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1194, Q41.1195, Q41.1196. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1194 Q41.1195
  Q41.1196`

## Outcome

Two tenants under one manager account on every platform cannot see, change, spend for or stop each other, by any procedure, job,
function or notification.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 919 to 956; docs/THREAT_MODEL.md rows `CF-8 (TADSS…)`
- packages/server/test/isolation-inputs/{types,schedule,advertising-tads}.ts, isolation-jobs/{README.md,advertising-tads.ts},
  isolation/part-14.test.ts
- packages/server/test/advertising/attacks/, sim/world.ts; after your own first pass the `Deviations:` of the reports

## Owns

- packages/server/test/isolation-inputs/advertising-tads.ts, isolation-jobs/advertising-tads.ts, isolation/part-41.test.ts
- any file of the track, to mend a defect with its test
- docs/THREAT_MODEL.md: the rows of this track

## Do not change

- Frozen contract tests.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Every procedure, staff procedure, job and definer function of the track with the ids of another tenant: connection, account, plan,
  change, file, page, route. Every job of tenant A with an id of B does nothing and **sends nothing** (count the simulator's
  requests).
- Fingerprint of B's rows and of the platform's truth before and after.
- Every attack case not yet run is run here.
- A finding left open is written as docs/HOWTO.md, "Close a security finding", says; an open high one means `STATUS: BLOCKED`.
- A closed workspace (contract section 8): the two jobs that settle, with the ids of another tenant, open and closed, and a job of each other name sent into it by hand: nothing of anybody else moves, and there nothing leaves but a pause and the reads of its own last days.
- Every stage and plan once more with the ids of another tenant: `advertising.stop` and `disconnect` in a workspace without the
  feature reach nothing of anybody else.

## Done when

- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- `node autobuild/steps/tads-checks.mjs attacks --all` passes
- the report has a table `Probed:` with attack, result, test, severity
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/isolation/part-41.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS28` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`, `Probed:`

## Review

By an agent that did not see the work, on Fable at high effort. Isolation: ten attacks of your own before you read the table. A
reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the isolation proof of the track. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS28 | second look at the isolation proof of the track (independent review done on Opus at high) | `git log --oneline --grep '^TADSS28'` |
```

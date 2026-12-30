# TADSS29a · KAD2: histories through the real pipeline

- Mark: needs TADK and TADH. Exactly: `packages/ads/test/kad1/{history,pipeline}.ts` and its checks; `createSimPlatform`. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1191. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1191`

## Outcome

1,000 generated stories of a tenant run through the real claim, record, jobs, tables and watchdog, and no month passes its limit and
no managed spending the money received.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/test/kad1/{history,pipeline,worker}.ts and the checks of Q41.129; tools/kpi/ads-kernel.mjs
- tools/kpi/{lib,limits,limits-child,suite}.*; packages/db/src/testing.ts (`createFromScratchTemplate`)
- packages/server/test/advertising/sim/

## Owns

- tools/kpi/ads-server.mjs, tools/kpi/ads-server-run.ts, packages/server/test/advertising/histories/*.json,
  packages/server/test/advertising/histories.test.ts
- any file of the track, to mend a defect
- docs/HOWTO.md: "Read a failing KAD2 history"

## Do not change

- `packages/ads/**`. The generator is imported by relative path; if the import check refuses, report it and copy nothing.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `--only KAD2 [--histories n] [--seed n] [--plant <name>|all] [--gate]`; one scratch database per child, 4 children, every child
  and database removed also after a failure; at most 45 minutes. The shares of Q41.1191 and each crash point must occur, else the
  run fails.
- The planted run has a size of its own: at most 100 histories per fault, it stops at the first detection, 30 minutes in all; the
  fault's histories are chosen by seed so that the state it needs occurs.
- The proofs run on simulated days in scratch databases with the row of `platform.ads_test_clock` (TADSS05a).
- The seven planted faults of the spec, and one from NOTES: `meta_object_rate` (613/1487632 given to `noteRate`): found as a pause
  that comes too late.
- Accounts in two months, end days moved at Google, unlisted TikTok spending and Meta's object limits occur in the histories (print
  the counts).
- A failing history is shrunk, printed, kept in `histories/` and run by `pnpm test`. A defect is mended in the product, never in the
  check.
- After Part A of the bindings this is the first whole run: the histories also have LinkedIn's `open_group`, a stop between two
  steps, objects made differently, a budget nobody can read, held accounts and creates of 19 requests (print the counts). Four more
  planted faults: a stop not read again before `open_group`; our empty LinkedIn group given as without cost; an object made
  differently not counted; `sameId` taken as a source.

**Replan of 25 December 2026** (it wins over the lines above):

- The histories also have two caps of one day, two accounts whose split changes, starts and stops in between, payments after a pause for lack of money, spending served in countries with a platform's
  fee, and waits of more than an hour before a raise (print the counts). Seven more planted faults: a cap set from the live counter; a pause `cap_full` that never ends; a raising cap that does not see what the other account's cap leaves; a pause for money written with the basis `runner`; the fee taken off twice or not at
  all in `shareLeft` (the truth `billed` passes the money received); the fee booked against prepaid money; a raise sent on a verdict
  older than 60 minutes. Sizes, times and the earlier faults stay as they are.
- **For TADR** (`tools/kpi/ads-bindings.mjs` runs on it): the run file exports a history, its invariants and the crash points by name; `Provides:` lists them.

## Done when

- `node tools/kpi/ads-server.mjs --only KAD2 --gate`: 0 violations, the seed and shares printed
- `… --plant all --histories 100 --gate`: every fault found, within 30 minutes
- `histories.test.ts` runs the kept ones in under 5 s each
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/histories.test.ts` passes, and so do the other
  commands of the plan for this step: `node autobuild/steps/tads-checks.mjs proof KAD2`, `node autobuild/steps/tads-checks.mjs proof
  KAD2-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS29a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Killed processes (TADSS29b).

## Review

By an agent that did not see the work, on Opus at high effort. Plant a fault of your own and see whether it is found. A reviewer
does not run the full `pnpm verify` (contract section 1).

**On `opus`/`high`; owed on Fable when code changed** (contract section 2). The review report has the line `Fable owed:`: `none`, or, when
the step changed product code below limits/, changes/, core/, watch/, sync/, accounts/ or plans/, the names of these files and this line at
the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS29a | second look at the proof KAD2 (independent review done on Opus at high) | `git log --oneline --grep '^TADSS29a'` |
```

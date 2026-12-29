# TS9CS11 · Acceptance: the suites and the full verify

## Outcome

Every suite the track must pass has passed on the final code, the whole verify last. The report says plainly what passed, what ran over its own limit and what is not verified.

## Read

- autobuild/steps/TS9C-common.md, sections 1 and 3, and section 2 item 7
- `Not measured:` in autobuild/reports/TS9CS10.md, `Not checked:` in TS9CS09.md, `Suite times:` in TS9CS07.md

## Owns

- what the commands write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json; docs/DECISIONS.md and autobuild/FINDINGS.md (added lines)

## Do not change

- all code, tests, tools and documents. This step repairs nothing.

## Run in this order, one at a time, each to its end, in the background with polls under ten minutes

1. `git fetch --unshallow origin 2>/dev/null; pg_ctlcluster 16 main start; pnpm db:setup` (a shallow clone fails `frozen:reviewed`)
2. `pnpm accept:run --only test:rollups,test:replica,frozen:reviewed,e2e-gate:reviewed --strict` (it exits 1 too when a suite ends on its limit: see 3), then `node tools/checks/findings.mjs --closed TS9CS11`
3. `pnpm accept:run --only kpi:k1,kpi:k2,test:legacy,check:selftest`. If one of them, or `test:rollups` or `test:replica`, ends on its limit (`timedOut` in docs/acceptance/suites.json) and its output shows no failing test, run its command directly to its end (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:legacy`, `pnpm check:selftest`, `pnpm test:rollups`, `pnpm test:replica`), write both times under `Over its limit:` and add the finding for the keeper, with `TS9C-11-<n>` and the suite's id in one line of autobuild/FINDINGS.md. For each of the six the gate takes a pass that is newer than the last change of code; for one that ended on its limit and has its finding it runs the command to its end itself; anything else fails. `test:rollups` and `test:replica` get no second try there: when such a run fails, the gate wants a new record of the suite.
   If the sandbox refuses the standby (`test:replica` exits 3): the line `TS9CS11: the local standby could not run in this sandbox` in docs/DECISIONS.md, and it stands under `Not verified:`.
4. `pnpm accept:run --only test:e2e --strict` (about 35 minutes; it starts and stops its own servers)
5. the full `pnpm verify` as the **last** command, exactly as the common file shows: the gate reads `.tmp/verify/vitest.json` and `.tmp/ts9c-verify.log`. Never as suite `verify` of `accept:run`, which stops at 1,000 s. After it run no `node tools/verify.mjs --only ...`: it empties `.tmp/verify`, and the gate then finds no record.

**On a retry**, or after the container was replaced: suites in docs/acceptance/suites.json that are newer than the last change of code are kept. The record of the full verify lives in `.tmp`; when it is gone, only step 5 is run again.

A suite that fails on a test the track cannot touch: run that test alone; if it passes, run the suite once more and say so. A red test of the track, a K1 or K2 miss, a red browser suite: `STATUS: BLOCKED`.

## Done when

- the line `Verify: exit 0`, and `Whole suite:` with files, tests, failures and time of that run
- the lines `K1:`, `K2:`, `Browser suite:`, `Over its limit:` (or none), `Not verified:` (what TS9CS09 and TS9CS10 left open included)
- `Deploy: nothing` (no migration, no variable a process needs, no start-up check), corrected if the code says otherwise
- docs/acceptance/suites.json has passes of `frozen:reviewed`, `e2e-gate:reviewed` and `test:e2e` that are newer than the last change of code, and as new a pass of `test:rollups` and `test:replica`, or their end on the limit with its finding (3)
- one line `- TS9CS11: ...` in docs/DECISIONS.md: the full `pnpm verify` ran to its end in this step, with its exit code and time; the gate checked its record and did not repeat it
- no server is running

## Out of scope

- Documents (TS9CS12). The merge of main and the pull request (closing).

# TS9BS18 · Acceptance: the suites and the full verify

## Outcome

Every suite the track must pass has passed on the final code, the whole verify last. The report says plainly what passed, what ran over its own limit and what is not verified.

## Read

- autobuild/steps/TS9B-common.md, sections 1 and 4
- autobuild/reports/TS9BS17.md (`Not measured:`), `Not checked:` in TS9BS16.md, `Suite times:` in TS9BS13.md

## Owns

- what the commands write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json; docs/DECISIONS.md and autobuild/FINDINGS.md (added lines)

## Do not change

- all code, tests, tools and documents. This step repairs nothing.

## Run in this order, one at a time, each to its end, in the background with polls under ten minutes

1. `git fetch --unshallow origin 2>/dev/null; pg_ctlcluster 16 main start; pnpm db:setup` (a shallow clone fails `frozen:reviewed`)
2. `K4_STEP=TS9BS18 pnpm accept:run --only test:rollups,frozen:reviewed,e2e-gate:reviewed,kpi:k4 --strict`
3. `pnpm accept:run --only kpi:k1,kpi:k2,test:legacy,check:selftest`. These four were near their limits before the track. If one ends on its limit (`timedOut` in docs/acceptance/suites.json) run its command directly to its end (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:legacy`, `pnpm check:selftest`), write both times under `Over its limit:`, and see that `autobuild/FINDINGS.md` has the finding for the keeper with a
   TS9B id and the suite's name. The gate runs it in full again itself. It is not called accepted. No limit is changed.
4. `pnpm accept:run --only test:e2e --strict` (about 35 minutes; it starts and stops its own servers)
5. the full `pnpm verify` as the **last** command, exactly as the common file shows: the gate reads `.tmp/verify/vitest.json` and `.tmp/ts9b-verify.log`; any later verify command would empty the first. Never as suite `verify` of `accept:run`: that stops at 1,000 s.

**On a retry**, or after the container was replaced: suites in docs/acceptance/suites.json that are newer than the last change of code are kept (`ts9b-checks.mjs suites TS9BS18 <ids>` names the others). The record of the full verify lives in `.tmp`; when it is gone, only step 5 is run again.

A suite that fails on a test the track cannot touch: run that test alone; if it passes, run the suite once more and say so. A red test of the track, a K1, K2 or K4 miss, a red browser suite: `STATUS: BLOCKED`.

## Done when

- the line `Verify: exit 0`, and `Whole suite:` with files, tests, failures and time of that run
- the lines `K1:`, `K2:`, `K4:`, `Over its limit:` (or none), `Before (main):`, `Not verified:` (what TS9BS16 and TS9BS17 left open included)
- `Deploy: migration 3200 (tenant, additive, three new tables and four functions); no new variable; nothing runs until the feature totals.rollups is on, except one daily read per tenant`, corrected if the code says otherwise
- `node autobuild/steps/ts9b-checks.mjs fullrun TS9BS18`, `scope TS9BS18`, `suites TS9BS18 test:rollups test:e2e frozen:reviewed e2e-gate:reviewed kpi:k4` and `suites-in-full TS9BS18 kpi:k1 kpi:k2 test:legacy check:selftest` pass
- one line `- TS9BS18: ...` in docs/DECISIONS.md: the full `pnpm verify` ran to its end in this step, with its exit code and time; the gate checked its record and did not repeat it
- no server is running

## Out of scope

- Documents (TS9BS19). The merge of main and the pull request (closing).

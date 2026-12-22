# TS6BS15 · Acceptance: run and record

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

The track's acceptance is measured and written down from the files. You run everything once; the gate then reads the records and does not repeat the long runs. This step **repairs nothing**: when a suite fails, write `STATUS: BLOCKED` with its name and reading. In this order:

1. **Suites.** Two entries at the end of `tools/accept/suites.json`. `migrate-all`, `"step": "TS6BS09"`, command `ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/targets.slow.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts` (KDB3). `hosts`, `"step": "TS6BS12"`, command
   `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts` (KDB4, KDB10). Without the leading `ERP_SLOW_TESTS=1` vitest leaves the slow files out **without a word** and the suite would look passed: the check requires it, and that each path exists.
   Each timeout is at least 1.5 times the measured wall time.
2. **Room in the time budget.** The caps (12,600 s core, 16,200 s with the extras) are never raised, no suite is dropped, `minPassed` is not changed. Main's list is at the cap: lower the timeouts of suites that run far under theirs (first the `S09x:check` extras, about a minute each) by at least what the new suites take; run each suite you lower and keep its timeout at least 1.5 times its measured wall time. The measurements go into the report and one docs/DECISIONS.md line.
3. `node autobuild/steps/ts6b-checks.mjs frozen` (fetches the full history when the clone is shallow; the suite `frozen:reviewed` needs it).
4. **Strict run**, over an hour, in the background and waited for: `K4_STEP=TS6BS15 pnpm accept:run --only migrate-all,hosts,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e --strict`, then `node tools/accept/run.mjs --floor`. The suite `test:split` is not in it (the spec does not ask for it, and it is a second full run); the gate runs `pnpm test:split` over this track's folders instead.
5. **Not worse than main**, once: note main's readings (`git show origin/main:autobuild/kpi.json`), then `K3_STEP=TS6BS15 K5_STEP=TS6BS15 K6_STEP=TS6BS15 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and after (a K3 reading without a ready record index is "not measured"). A KPI you could not measure gets main's entry back in autobuild/kpi.json, and the report says so.
6. **docs/KPI_LOG.md**, one row each with step `TS6BS15`: `KDB3` (databases `ok` of 12, the gate's exit with one behind, wall time), `KDB4` (seconds for `local` and for the stand-in, under 60), `KDB10` (credentials found: 0; commands and calls searched).
7. The full `pnpm verify` as the **last** command: the gate reads its record `.tmp/verify/vitest.json`, and any other verify command empties that folder. Do not run the suite `verify` through `pnpm accept:run`: it stops at 1,000 s and records a failure of time only. One docs/DECISIONS.md line says that the full run was made once by the builder and that the gate read its record.

## Read

- autobuild/CHAIN.md "A track is finished when", "Room in the acceptance time budget"; autobuild/SPEC.md "KPIs of this track" (the step ids of its outline are void: autobuild/plan.json holds)
- tools/accept/run.mjs lines 1 to 60, the last entries of tools/accept/suites.json; docs/HOWTO.md "Check that K3's record index is ready"; the last rows of docs/KPI_LOG.md

## Owns

- tools/accept/suites.json, docs/acceptance/** and autobuild/kpi.json (written by the commands), docs/KPI_LOG.md and docs/DECISIONS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, tools/db/**, tools/neon-mock/**, tools/kpi/**, tools/checks/**, tools/accept/run.mjs, tools/accept/test/**, package.json, vitest.config.ts, playwright.config.ts

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `pnpm verify` exits 0: one full run to its end (it can take 12 to 23 minutes: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`; `node autobuild/steps/ts6b-checks.mjs fullrun TS6BS15` prints ok
- `node autobuild/steps/ts6b-checks.mjs suites` prints ok: both suites, every suite of items 4 and 5 recorded as `pass` after the last commit (K3, K5, K6 and K7: any reading, a miss is reported), the caps
- `node tools/checks/kpi-log.mjs KDB3`, `KDB4` and `KDB10` each exit 0; `node tools/accept/run.mjs --floor` exits 0
- the report gives every reading of the KPI table with target and verdict, K3 and K5 to K7 against main's, the timeouts measured and changed, and which live checks were not run (Neon: `pnpm test:live neon`)

## Out of scope

Repairs of any kind; the documents (TS6BS16). Unset `NEON_API_KEY` in every command: nothing is created at a real host.

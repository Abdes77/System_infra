# TS7ES12 · Acceptance: run and record

## Outcome
The track is measured once and written down from the files. This step repairs nothing. A suite that fails is run once more alone; if it fails again: `STATUS: BLOCKED` with its name, both readings and the failing test. Not so K1 or K2 cut off by its limit alone (item 2). In this order:

1. **Room.** No suite is added or dropped and no command or `minPassed` changes: the new tests lie in folders and files that suite `regions-guard` already runs (packages/db/test/regions, packages/server/test/regions, packages/server/test/isolation/regions.test.ts, two files of packages/jobs/test, tools/regions/test), so its time grows. The rule: a limit is at least 1.5 times the **slowest recorded run**, not the last one: the largest of your runs, every version of docs/acceptance/suites.json (`git log --full-history`), autobuild/reports/keeper-budget-table.md and the lines of docs/DECISIONS.md. The caps that tools/accept/test/accept.test.ts holds (core 12,600 s, all 16,200 s) are never raised.
   - Read today's figures first. After the merge of main 2efc83bb8f: core 12,594 of 12,600 s, all 15,849 of 16,200 s; `regions-guard` 88 s in the core list, slowest run 58.4 s; `check:selftest` is a core suite again and stays one. Then measure (`pnpm accept:run --only regions-guard`) and set its limit.
   - Too little room: lower suites with something to spare by the same rule and run each one you lower. On 31 December about 45 s in all, of which the 6 s of room above are no part: `blocks:chat` 30 (slowest 4.9), `api-keys:safety` 50 (27.1), `portal:containment` 25 (11.8), `signin:routes` 20 (8.6).
   - Still too little: a suite stands outside the core list (`"extras": true`), with its own command and its reading in docs/acceptance/suites.json. Never `regions-guard` or another suite that proves isolation, sign-in, permission or money while another one fits: take `workflow-format`, then `blocks:chat`, whose tests `pnpm verify` runs. Add its step to the list of extras in accept.test.ts, nothing else there, and write the line `Outside the core list: <suite>, <command>, <seconds> s, <why>` into the report, the docs/DECISIONS.md line and the "ready" message.
   - Limits of others that are under the rule today (`kpi:k1`, `kpi:k2`, `kpi:k4`, `test:e2e`, `test:pwa` of item 2; the keeper's table says the whole does not fit) stay as they are: that is CACC-1, which the owner has answered (docs/DECISIONS.md, 26 December 2026): a faster machine, once he approves a price. Until it is there the rule of item 2 holds. Name them in the report. Wait for nobody.
2. **Strict run**, in the background and waited for: `K4_STEP=TS7ES12 pnpm accept:run --only regions-guard,regions-signup,regions-messages,registry,hosting,test:replica,standby,rehearse:standby,kpi:k1,kpi:k2,kpi:k4,frozen:reviewed,e2e-gate:reviewed,test:e2e,test:pwa --strict`, then `node tools/accept/run.mjs --floor`. (`git fetch --unshallow origin` first when the clone is shallow.) `kpi:k1` or `kpi:k2` with `timedOut` in docs/acceptance/suites.json, which K1 probably is (240 s, and 236.8 s on 31 December before this track's cases): no limit is raised and nothing is left out; run `pnpm kpi:k1 --gate` (or k2) to its end, alone: exit 0 and 0 leaks, the line `K1: 0 leaks, <s> s, not met on time` in the report, and go on. The gate asks for `pass`; the orchestrator replans that one line (ORCHESTRATOR_NOTES, "K1 or K2 cut off by its limit alone"). A leak or a failed case is `BLOCKED`.
3. **The full measure**, alone and in the background (about 20 minutes): `KPI_STEP=TS7ES12 pnpm kpi:regions --gate --log`, output in `.tmp/ts7e-kpi-regions.log`. It writes the rows KRG4, KRG5, KRG7, KRG10, KRG11. Add the rows KRG2, KRG3 and KRG6 by hand from their runs.
4. `pnpm test:e2e:regions` once.
5. **Not worse than main**: `K3_STEP=TS7ES12 pnpm kpi:k3 --gate` alone, with `node tools/kpi/k3-ready.mjs` before and after (without exit 0: "not measured"), and `K5_STEP=TS7ES12 K6_STEP=TS7ES12 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7`. One line per KPI, starting `K3: `, `K5: `, `K6: `, `K7: `: reading, main's (`git show origin/main:autobuild/kpi.json`), and `not worse than main`, `worse than main` or `not measured: <reason>`. A KPI not measured keeps main's entry.
6. `pnpm test:split packages/server/test/isolation packages/server/test/regions packages/db/test/regions` once.
7. The full `pnpm verify` as the **last** command, then at once `mkdir -p .tmp/ts7e-accept && cp .tmp/verify/vitest.json .tmp/ts7e-accept/vitest.json`: the gate runs twice, before and after the review, and its own `tools/verify.mjs` commands empty .tmp/verify, so it reads the copy, which must be of a run later than the last commit that changed more than this step's own files. `node autobuild/steps/ts7e-batch.mjs whole .tmp/ts7e-accept/vitest.json` exits 0 (no test newly skipped, no file left out). From that file a line `Test time: <s>`: the seconds of this track's new test files, and the slowest three. Only exit 0 counts, also when a red is time alone: nothing heavy beside the run, a fresh `erp_test`, then once more; red again: `STATUS: BLOCKED` with both runs, and the orchestrator asks for another machine.

## Read
- autobuild/CHAIN.md "A track is finished when" and "Room in the acceptance time budget"; autobuild/SPEC.md "KPIs of this track"
- tools/accept/run.mjs lines 1 to 60, tools/accept/suites.json, autobuild/reports/keeper-budget-table.md; docs/HOWTO.md "Check that K3's record index is ready"; the last rows of docs/KPI_LOG.md

## Owns
- tools/accept/suites.json (timeouts, and `extras` as item 1 says); tools/accept/test/accept.test.ts (the list of extras' steps and its comment, only when a suite moves); docs/acceptance/** and autobuild/kpi.json (written by the commands); docs/KPI_LOG.md, docs/DECISIONS.md (added lines)

## Do not change
- packages/**, apps/**, e2e/**, tools/** but these two files, package.json, the configurations

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES12: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No hosted service is touched. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- `pnpm verify` exits 0 as item 7 says, and the report has the line `Verify: exit 0 in <seconds> s`
- docs/acceptance/suites.json has every suite of item 2 as `pass` (K1 and K2 as item 2 says), later than the last commit that changed more than this step's own files; `node tools/accept/run.mjs --floor` and `pnpm test tools/accept/test` exit 0
- docs/KPI_LOG.md has a row with step `TS7ES12` for each of KRG2 to KRG7, KRG10 and KRG11 (older rows of TS7B do not count)
- K3, K5, K6 and K7 are not worse than main's by the gate's margins, or `not measured`
- the report has every KPI with target and verdict, each timeout measured and changed with the slowest recorded run behind it, each suite outside the core list, and what was not verified (nothing hosted: Vercel, Neon, a real distance between regions; nothing with TS6B)
- no process of yours is left running

## Out of scope
Repairs of any kind; the documents (TS7ES13).

## For the reviewer

- `git diff` of tools/accept/** and its test: only time limits by the rule of 1.5 times the slowest recorded run, and at most the named suites moved to the extras, each said openly in the report with its command and reading. No suite, assertion, `minPassed` or cap changed; no suite about isolation, sign-in, permissions or money left the core list.
- Every KPI row of the report against its file in .tmp or docs/acceptance/suites.json: the number, the target, and whether it was really measured on this head. A run missed on time is said as such.
- Run no suite again unless a reading contradicts its file.

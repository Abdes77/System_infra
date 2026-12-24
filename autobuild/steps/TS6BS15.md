# TS6BS15 · Acceptance: run and record

## Outcome

The track's acceptance is measured and written down from the files. You run everything once; the gate then reads the records and does not repeat the long runs. This step **repairs nothing**: when a suite fails, write `STATUS: BLOCKED` with its name and reading. In this order:

1. **Suites.** Two entries at the end of `tools/accept/suites.json`. `migrate-all`, `"step": "TS6BS09"`, command `ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/targets.slow.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts packages/db/test/generated/registry.slow.test.ts` (KDB3). `hosts`, `"step": "TS6BS12"`, command
   `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts` (KDB4, KDB10). Without the leading `ERP_SLOW_TESTS=1` vitest leaves the slow files out **without a word** and the suite would look passed: the check requires it, and that each path exists.
   Each timeout is at least 1.5 times the measured wall time.
2. **Room in the time budget** (after the merge of T11F's final head: 100 suites, 12,580 s core, 15,875 s with the extras; read `node tools/accept/run.mjs --check` again after TS7B, these figures win over those below), only by the rule of autobuild/CHAIN.md, "Room in the acceptance time budget": the caps (12,600 s core, 16,200 s with the extras) are never raised, no suite is dropped, `minPassed` is not changed; room is made by lowering timeouts of suites that run far under theirs, each one run again and kept at least 1.5 times its measured wall time. At a909c34c5 the 97 suites stand at 12,585 s core and 16,195 s with the extras, so **both** sums are full: compute them first. The two new suites carry no `extras`, so they count in both, and the room must come from suites without `extras` (what is taken there counts for both sums; the `S09x` extras help only the second).
   By the readings in docs/acceptance/suites.json the widest are `kpi:k1:selftest` (300 s for 54), `kpi:jobs` (600 for 304), `rehearse:split` (600 for 278), `kpi:fleet` (130 for 19), `kpi:ai` (120 for 20), `kpi:billing` (370 for 199), `connectors:leak` (80 for 20). Take only what the new suites need. The measurements go into the report and one docs/DECISIONS.md line.
   **`tools/accept/run.mjs` has no `--help` and no dry run: every call but `--floor` and `--check` starts a real run** and writes its readings into docs/acceptance/ and autobuild/kpi.json, without `--only` a run of every core suite, for hours; an option it does not know does not stop it. Read its options in its first 17 lines, and start it only with an `--only` list you mean. Measure a suite by `--only <id>`; a reading you did not mean to write is put back with `git checkout`.
3. `node autobuild/steps/ts6b-checks.mjs frozen` (fetches the full history when the clone is shallow), then the suite itself: `pnpm accept:run --only frozen:reviewed --strict`. T11F's archive is in this branch, so nothing may be missing. 
4. **Strict run**, over an hour, in the background and waited for: `K4_STEP=TS6BS15 pnpm accept:run --only migrate-all,hosts,kpi:k1,kpi:k2,kpi:k4,e2e-gate:reviewed,test:e2e --strict`, then `node tools/accept/run.mjs --floor`. The suite `test:split` is not in it (the spec does not ask for it, and it is a second full run); the gate runs `node autobuild/steps/ts6b-checks.mjs split` instead, over the test folders and files this track writes or changes, with their normal limits; every failure counts. `packages/db/test/contract/sql-isolation.test.ts` fails by time in split mode on main too (autobuild/FINDINGS.md, TS6A-F5: four cases over 5 s). This track does not change it and does not run it in split mode; it runs with its normal limits inside `pnpm verify`. The step report and the text of the pull request say so in these words: "packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)".
5. **Not worse than before this track**, once: note the readings this step starts from (`git show HEAD:autobuild/kpi.json`: those of main at b97228fce, with T11F's and this track's own since), then `K3_STEP=TS6BS15 K5_STEP=TS6BS15 K6_STEP=TS6BS15 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`, with `node tools/kpi/k3-ready.mjs` before and after (a K3 reading without a ready record index is "not measured"). A KPI you could not measure gets that entry back in autobuild/kpi.json, and the report says so.
6. **docs/KPI_LOG.md**, one row each with step `TS6BS15`: `KDB3` (databases `ok` of 12, the gate's exit with one behind, wall time), `KDB4` (seconds for `local` and for the stand-in, under 60), `KDB10` (credentials found: 0; commands and calls searched).
7. The full `pnpm verify` as the **last** command: the gate reads its record `.tmp/verify/vitest.json`, and any other `tools/verify.mjs` command empties that folder (the gate's own check `static` does not). Do not run the suite `verify` through `pnpm accept:run`: it stops at 1,000 s and records a failure of time only. One docs/DECISIONS.md line says that the full run was made once by the builder and that the gate read its record.

## Read

- autobuild/CHAIN.md "A track is finished when", "Room in the acceptance time budget"; autobuild/SPEC.md "KPIs of this track" (the step ids of its outline are void: autobuild/plan.json holds)
- tools/accept/run.mjs lines 1 to 60, the last entries of tools/accept/suites.json; docs/HOWTO.md "Check that K3's record index is ready"; the last rows of docs/KPI_LOG.md

## Owns

- tools/accept/suites.json, docs/acceptance/** and autobuild/kpi.json (written by the commands), docs/KPI_LOG.md and docs/DECISIONS.md (added lines)

## Do not change

- packages/**, apps/**, e2e/**, tools/db/**, tools/neon-mock/**, tools/kpi/**, tools/checks/**, tools/accept/run.mjs, tools/accept/test/**, package.json, vitest.config.ts, playwright.config.ts

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`; `node autobuild/steps/ts6b-checks.mjs fullrun TS6BS15` prints ok
- `node autobuild/steps/ts6b-checks.mjs suites` prints ok: both suites, every suite of items 4 and 5 recorded as `pass` after the last commit (K3, K5, K6 and K7: `pass` or `missed`, a miss is reported; a command that failed is no reading), the caps
- `node tools/checks/kpi-log.mjs KDB3`, `KDB4` and `KDB10` each exit 0; `node tools/accept/run.mjs --floor` exits 0
- the report gives every reading of the KPI table with target and verdict, K3 and K5 to K7 against those of item 5, the timeouts measured and changed, which live checks were not run (Neon: `pnpm test:live neon`), and the sentence of item 4 on split mode

## Out of scope

Repairs of any kind; the documents (TS6BS16). Unset `NEON_API_KEY` in every command: nothing is created at a real host.

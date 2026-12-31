STATUS: DONE

# TINB4S10a: acceptance run of the track, the browser suite read on GitHub

This step takes over the readings of TINB4S10 and measured nothing again. Every reading below was taken by TINB4S10 on 31 December 2026 and is quoted as measured; "here" beside a reading means that step's run. Only the first table under "Done when" is this step's own.

**What was missed:** the local `pnpm test:e2e` (no complete green local run), KINB1 on the stored record, and the times of the full verify, K1, K2 and the first K5 run. K3 and K5 read slower than main's figures, inside their targets. The browser suite is proven by GitHub's jobs on the same code instead (board orders 1186 and 1255).

**What this step did not do:** item 5 of its brief, the two corrections of `autobuild/steps/TINB4-common.md`. The first attempt made them and the gate restored the file, because a builder may not edit a brief. The file is as it was, still wrong in both places; the text is under "Plan changes needed" for the orchestrator. No "Done when" check reads it.

Changed by this step, no code, test, tool or configuration:

- `docs/KPI_LOG.md` (TINB4S10's 20 rows, and main's K1 at f2e9848e3e), `autobuild/kpi.json` and `docs/acceptance/suites.json` (from `autobuild/failed/TINB4S10.patch`, unchanged; `test:e2e` stays `fail`).
- `docs/DECISIONS.md`: the line of the merge of ac70546ee completed, one line added.
- `autobuild/reports/TINB4mergemain8.review.md`: copied, `cmp` finds no difference. It is a PASS with two SHOULD, both about main's K1 left out by the merge; the row and the completed line answer them.

Verify runs: GitHub run 52972691710
Verify: every job green, GitHub run 52972691710 on 03f784fbbd890d649bef3bff68a4e52de17bbc8b

## Done when

Run by this step: the gate's commands that measure nothing (the first table). The gate itself repeats the measurements.

| Check of the gate | Run by this step |
| --- | --- |
| GitHub's jobs on the commit of the `Verify:` line | exit 0: the run's head is 03f784fbbd, conclusion `success`; `browser (1)`, `browser (2)`, `browser (3)`, `second-factor`, `e2e` and `verify` each `success`; the tree differs from that commit only in `docs/` and `autobuild/` |
| The labelled set of KINB10 | exit 0: `35 4492d683a20df7de` |
| `git diff --stat $(git merge-base origin/main HEAD) -- e2e` | prints nothing |
| `frozen.mjs --reviewed`, `findings.mjs --schema` | exit 0 each |
| The 20 review reports; the `Verify:` line | present |

`node tools/verify.mjs --only check` after the edits: exit 0, 147.4 s.

As TINB4S10 measured them:

| Item | Result |
| --- | --- |
| Full verify | Not run locally, on the chain session's instruction. The GitHub run above was read here with `gh api`: head commit as named, conclusion `success`, every job `success`; `migrate` and `deploy` skipped, as they are on a pull request. The eight test jobs' logs add up to 174,976 tests passed, 0 failed, 92 skipped; 3,841 test files passed, 42 skipped. There is no line `exit 0 in <n> s`, because no local run was made |
| `pnpm kpi:k1 --gate` | exit 0, 372 s: target met; 372 s, over the suite's 240 s: missed on time, complete run passed |
| `pnpm kpi:k2 --gate` | exit 0, 113 s: target met; 113 s, over the suite's 100 s: missed on time, complete run passed |
| Acceptance command of item 1, `--strict`, still with `test:e2e` in it | **exit 1**: `fail 2400 s test:e2e`; pass: `check:selftest` 32.9 s, `kpi:k4` 290.9 s, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:ai` 30.8 s. `test:e2e --strict` again: exit 1, stopped at 2,400 s. `test:e2e` is not in this step's command: GitHub's jobs take its place |
| Command of item 2 | exit 0 (it is not `--strict`), but `kpi:k5` was stopped at its 60 s in it. Again with `--only kpi:k5 --strict`: exit 0, 55.8 s |
| Each of K3, K5, K6, K7 not worse than main | K6 and K7 yes. K3 and K5 read a little slower than main's figures, inside their targets; see Readings |
| KINB10, KINB11, KINB14, KINB13 | exit 0 each |
| KINB1 | measured; missed in 4 of 6 runs |
| `git diff --stat $(git merge-base origin/main HEAD) -- e2e` | prints nothing (merge base ac70546ee, main's head at that time) |
| `node tools/checks/frozen.mjs --reviewed`, `findings.mjs --schema` | exit 0 each; 54 frozen files. The track's four findings (F-TINB4-1, -2, -12, -13) are medium and closed; none is open at high |
| Review reports of item 6 | all 20 exist and are not empty |

`node tools/verify.mjs --only check` after the readings: exit 0.

### The browser suite

| Run | Result |
| --- | --- |
| `accept:run`, first | stopped at 2,400 s; test 261 of 275 had passed when it was cut |
| `accept:run`, second | stopped at 2,400 s; test 255 had passed near the cut |
| `pnpm test:e2e`, no suite limit | exit 1, 2,544 s: 274 passed, 1 failed |
| `pnpm test:e2e e2e/admin/tenants.spec.ts`, twice | exit 0 each, 4 passed |
| GitHub, three parts | 75, 109 and 91 passed (275), 0 failed; `second-factor` green |

- `accept:run` keeps only the end of the output, so for the two stopped runs it is not known whether an earlier test had failed.
- The failed test is "support sees no create button, the API refuses it, and "Sign in as" opens the workspace" (line 71): the row of `acme` was not on the staff's list of tenants within 5 s, although the list had loaded. TINB4S10 did not find the cause; order 1255 names it: the test looks for `acme` on the first page of the staff's list (20 rows), and the whole suite makes more than 20 workspaces before it. GitHub's three parts each start with a new database. It is main's own fault, TBLK1 repairs it. This track changes nothing in `apps/admin` or `e2e`; its only file in `packages/server-admin/src` is `lifecycle/export-columns.ts`.
- The suite has 275 tests now. The last recorded pass was 266 tests in 2,331 s, so it had little room before.

How it counts: by order 1186 a local run stopped by its 2,400 s is not run again, and the three browser jobs of GitHub, green on the same head, prove the tests. The local reading is **missed on time**, never a pass, and no limit was raised. The one red test of the complete run is recorded under order 1255.

## Readings (rows in `docs/KPI_LOG.md`)

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks, 4,980 cases; tables 167 of 167, procedures 369 of 369, jobs 85 of 85 | 0 leaks, all covered | met; over the suite's time |
| K2 | 100 %, 26,541 of 26,541 | 100 % | met; over the suite's time |
| K3 | list p95 51 ms, total 755.8 ms, index ready (3 of 3 fields) | 300 ms, 1,000 ms | met. Main in a copy on this machine: 47.2 and 630.6 ms (one run each); main's recorded 25.7 and 488 ms |
| K4 | 0 failed of 6,139; again 0 failed of 6,617; 0 jobs lost or run twice | 0 failed of at least 5,000 | met; see F-TINB4-S10-3 on its latency |
| K5 | signup 9.35 s, provisioning 1.57 s | 60 s, 5 s | met; main's recorded 8.17 and 1.58 s |
| K6 | navigation p95 86.7 ms, shell 341.97 kB | 150 ms, 350 kB | met; main's recorded 93.7 ms and 342.12 kB |
| K7 | 70 of 70 | 100 % | met |
| `kpi:ai` | KX1 31 of 31, KX2 28 of 28, KX7 12 of 12 | all | met |
| KINB10 | n=35 (18 qualified, 17 not), 97.1 % | 95 % | met |
| KINB11 | 100 assessments, 0 member values overwritten, 0 duplicate leads | 0 and 0 | met |
| KINB13 | 30 of 30 and 300 of 300 people one lead | all | met |
| KINB14 | 200 people, 160 of 160 groups one lead, 300 leads merged; 0 weak and 0 closed pairs merged; 780 merge runs | all | met |
| KINB1 | stored p95 5,824, 5,990, 4,970, 5,118, 5,386, 4,499 ms; 0 lost, duplicate or in a wrong tenant; answer p95 at most 25.3 ms | 5 s; 150 ms | **missed** in 4 of 6 on the stored record; met on the answer |

- K1 against main's recorded 164 tables, 360 procedures and 83 jobs: 3, 9 and 2 more, as the brief asks. No count is below the last merge's.
- KINB10: TINB4S06 reported n=25; its set was 35 already at the merge of 24 December. The one that disagrees is `remodeling.renter`.
- K4 applied tenant 3630 to 3639 and 3734 under load.
- K3: with one run each the 20 % on the grouped total cannot be told from noise. No repeat was made.
- KINB1: the first and the last two runs are in the tree, the three between in a copy with `DEFAULT_MAX_PASSES` at 1000. The test no longer stops at 200 passes, so the copy is not needed any more. Main in turn with the last two: 5,095 and 4,772 ms (missed 1 of 2), `inbox.ingest` p50 103 and 95 ms against 106 and 84 ms here. These pairs show no slowing by the track.

## Item 8: time of the full verify

- This run was split over GitHub's machines: static 357 s; tests 1 to 8 took 1,253, 996, 742, 1,393, 1,037, 1,110, 1,139 and 850 s (8,520 s together). That is not one time to hold against 1,000 s.
- Last complete local run: 4,867 s on 069ba9b5d9. Over 1,000 s, so **missed** on time. TINB4S01's baseline: 1,622 s (1,654 s in its first run).
- There is no `.tmp/tinb4-verify-TINB4S10.json`. The track's 40 new test files were run by themselves instead: 808 passed, 203 s, 275 s of file time. Slowest: `inbox/ai/cannot-answer` 23.7 s, `inbox/leads/job` 20.0, `inbox/leads/forged-sender` 18.8, `inbox/leads/unconfirmed-facts` 17.3, `procedures/inbox-leads` 17.0, `inbox/leads/merge` 16.7, `inbox/ai/lost-turn` 13.3, `inbox/unsent-meeting` 12.5, `inbox/ai/emergency` 12.0, `inbox/inbound-storage` 10.8 (all under `packages/server/test`).

## Requirements

Named by file; what each test asserts was not reviewed again here. All of them ran green in the GitHub run.

- QINB.60: `packages/server/test/crm-template.test.ts`, `packages/config/test/templates/crm-leads-upgrade.test.ts`
- QINB.61: `templates/crm/inbox/lead-map.json`; the check `no-crm-code`; `packages/permissions/test/matrix/part-36.test.ts` checks against the map
- QINB.62: `packages/server/test/inbox/leads/binding.test.ts`
- QINB.63: `packages/db/test/inbox-leads-tables.test.ts`
- QINB.64: `packages/server/test/inbox/leads/settings.test.ts`
- QINB.65: `packages/server/test/inbox/leads/match.test.ts`
- QINB.66: `packages/server/test/inbox/leads/merge.test.ts` (KINB14)
- QINB.67: `leads.test.ts`, `rules.test.ts`, `lead-fields.test.ts`, `kpi.test.ts` (KINB10) in `packages/server/test/inbox/leads`
- QINB.68: `job.test.ts`, `write.test.ts` (KINB11) in the same folder
- QINB.69: `packages/server/test/procedures/inbox-leads.test.ts`
- QINB.70: `packages/server/test/isolation/inbox.test.ts` (`TINB4 attack 1` to `17`), `part-36.test.ts`; K1 and K2
- QINB.71: the empty `e2e` diff; the rows of `THIRD_PARTY.md`

## Unproven

- That K3 is not worse than main: one run each, 51 and 755.8 ms against main's 47.2 and 630.6 ms, not repeated. K5's signup (9.35 s against main's recorded 8.17 s) was not compared with main on the same machine.
- The slow answers of K4 (F-TINB4-S10-3) were not compared with main, so whether this track adds to them is not known.
- The cause of F-TINB4-S10-2 is taken from order 1255; it was not reproduced here.
- For the two stopped local browser runs it is not known whether an earlier test had failed.

FINDINGS:
- F-TINB4-S10-1: `pnpm test:e2e` no longer fits its 2,400 s on this machine: stopped twice at the limit, 2,544 s when complete, with 275 tests. Missed on time (order 1186); GitHub's browser jobs are green.
- F-TINB4-S10-2: `e2e/admin/tenants.spec.ts:65`, red in the one complete run (the row of `acme` not on the staff's list), passes alone twice and on GitHub. Cause (order 1255): `acme` is looked for on the first page of the staff's list, and the suite makes more than 20 workspaces before it. Main's own fault, outside this track; TBLK1 repairs it.
- F-TINB4-S10-3: `kpi:k4` passes with very slow answers: latency p50 18,133 and 24,853 ms, p95 23,744 and 26,274 ms. The highest p50 found among the 13 rows before it in `docs/KPI_LOG.md` is 8,410 ms. In the second run main's release was already at p50 6,281 and p95 14,189 ms before the switch, so the machine was behind before this track's code served; whether the track adds to it was not measured (`tools/kpi/k4-compare.mjs` would tell). K4 has no latency target.
- F-TINB4-S10-4: KINB1 over 5 s in 4 of 6 runs, and in 1 of 2 on main at the same hour. The merge report of 24 December had 2,695 ms, on another container.
- F-TINB4-S10-5: `kpi:k1` (372 s of 240), `kpi:k2` (113 s of 100) and the first `kpi:k5` (stopped at 60 s; 55.8 s the second time) are over or at the time of their suites.
- F-TINB4-S10-6: `node tools/checks/report.mjs --extras` exits 1: `docs/BUILD_REPORT.md` says other results than `docs/acceptance/suites.json` for `test:e2e` (the `fail` recorded by TINB4S10) and for `test:pwa` (not run or changed here). It is not part of `pnpm check`. TINB4S11 has to write the result of `test:e2e` as it is.

For the orchestrator: `autobuild/FABLE_OWED.TINB4.md` has no `| <id> |` row for TINB4S06, S06b, S06c, S06d, S08e, S08f, S08g, S08h and S08i. The other eleven steps of item 6 have one.

Deviations:
- The full `pnpm verify` was not run by this step: its brief starts no measurement, and nothing under test changed since the GitHub run.
- Item 5 of the brief was not done: the brief names `autobuild/steps/TINB4-common.md`, but rule 11 of `autobuild/RULES.md` and the gate forbid a builder to change it.
- Of TINB4S10:
  - The full verify ran on GitHub and not here, on the chain session's instruction (`TINB4-common.md` section 1, last part).
  - The test database was built anew before K1; the later readings used the same one.
  - More than the brief asked: K4 a second time, the browser suite without its limit, KINB1 and K3 on a copy of main.

Skipped: none; no live check belongs to this step.

NOT FROM BLOCKS: none; the step has no screen.

Existing code: nothing was built, so nothing was searched (rule 14).

Plan changes needed:
- `autobuild/steps/TINB4-common.md`, for the orchestrator. Both corrected texts are ready in commit 9d418ecf76f7fcb4205578d756a0acba7a76a1ab (`git show 9d418ecf76f7fcb4205578d756a0acba7a76a1ab -- autobuild/steps/TINB4-common.md`):
  - Section 6, the paragraph "Since main was merged in (24 December) the full form ends in ...": KINB1 no longer stops at 200 passes, it ran to its end in the tree, so no copy with another `DEFAULT_MAX_PASSES` is needed.
  - Section 7, last line, "Free migration: tenant `3639`": it is used by `3639_inbox_identity_keys_lead_idx.sql`; none of `3630` to `3639` is free.
- TINB4S11 reads that file whole: until it is corrected, neither statement holds. TINB4S11 is a documents step, so neither stops it.
- TINB4S11: the placeholders `TINB4S10-READING` can be filled from the tables above, `test:e2e` as missed on time and proven by GitHub's jobs.

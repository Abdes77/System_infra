STATUS: DONE

# TS7AS12: acceptance of track TS7A (attempt 2)

Measured on the tree of this branch with main `4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5` merged. No code, test, check or tool changed; the only file under `tools/` is `tools/accept/suites.json`.

Attempt 1 passed every check of its gate except one: K6 navigation p95 was 89.7 ms on the branch against 61.8 ms on main (limit 82.25 ms). This attempt measured both sides once more, as section 3 of the brief says.

## Done when

1. **The checks of this step exit 0.** Run in this attempt:

| Command or check | Result |
| --- | --- |
| `pnpm verify` | second run exit 0 in 1155 s (first run red on one test, `TS7A-F2`) |
| the gate's check of `tools/accept/suites.json` (none removed, no `minPassed` changed, none raised, each changed timeout at least 1.5 times a dated pass) | `suites ok` |
| `pnpm test tools/accept` | 36 tests passed |
| `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` | `autobuild/kpi.json ok` |
| the gate's check of KSB1 to KSB3 in `kpi.json` | `KSB1 to KSB3 pass` |
| the gate's check of K5 to K7 against `kpi-start.json` | `K5 to K7 at target and not worse than on main` |
| no private cluster left (`pgrep`, `.tmp/standby`) | none, folder empty |

The other checks (`accept:run` with `test:e2e`, K1 to K5, K7, the rehearsal, KSB4 and KSB5 tests) passed in the gate of attempt 1 (`autobuild/logs/TS7AS12.build.1.log`) and were not repeated here; the gate runs them again.

2. **The two `Verify` lines are below; no file says that the suite `verify` passed.** The entry `verify` of `docs/acceptance/suites.json` is as main left it.
3. **`tools/accept/suites.json` has `standby` and `rehearse:standby`;** see `Budget:`.
4. **`docs/KPI_LOG.md` has the rows** under `## Track TS7A`; `autobuild/kpi.json` has KSB1 to KSB3, K1, K2 and K4 passing.
5. **The worktree is removed** (`git worktree list` shows the repository only). `git status` shows only owned files and `autobuild/state.json`, which the orchestrator writes. `git diff --numstat docs/*.md`: 0 lines removed.

Budget: core 12,155 s of 12,600 s, core and extras 16,200 s of 16,200 s. No cap, `minPassed` or suite removed.

| Suite | Timeout, old to new | Measured, s (23 December 2026) |
| --- | --- | --- |
| `records:slow` | 150 to 40 | 22.2 |
| `kpi:rollout` | 180 to 60 | 33.4 |
| `kpi:billing` | 420 to 370 | 202.4 |
| `standby` (new, core) | 150 | 76.3, 81.2, 64.2 |
| `rehearse:standby` (new, core) | 130 | 71.4, 75.6, 63.8 |

Suites:
- `standby`: pass, 64.2 s (gate of attempt 1; before that 76.3 s and 81.2 s)
- `rehearse:standby`: pass, 63.8 s (gate; before 71.4 s and 75.6 s)
- `check:selftest`: pass, 26.8 s (gate; before 43.8 s)
- `frozen:reviewed`: pass, 3.7 s (gate; before 1 s)
- `e2e-gate:reviewed`: pass, 0 s
- `records:slow`: pass, 22.2 s
- `kpi:rollout`: pass, 33.4 s
- `kpi:billing`: pass, 202.4 s
- `test:e2e`: run by the gate (in the gate of attempt 1: pass, 2001.9 s of 2,400 s, 190 passed)

Verify: exit 0 in 1155 s, 59619 tests passed, 0 failed, 48 skipped

Verify time: missed, 1155 s of 1,000 s, main's own, track TVSP2

All full runs of this step (1,546 test files, 26 skipped):

| Run | Result | Time |
| --- | --- | --- |
| attempt 1, builder | exit 0, 59,619 passed | 1,683 s |
| attempt 1, gate | exit 0, 59,619 passed | 1,150 s |
| attempt 2, first | exit 1, 59,618 passed, 1 failed (`TS7A-F2`) | 1,108 s |
| attempt 2, second | exit 0, 59,619 passed | 1,155 s |

KSB1: lag p95 0 s, max 0 s over 14 samples; target met (gate: the same)

KSB2: disaster switch, scripted stages 1.5 s; sign-in ok; known record ok; 0 of 120 acknowledged writes older than `dataUpTo` lost; target met (gate, now in `kpi.json`: 1.1 s, 0 of 112)

KSB3: planned switch back, pause 0.3 s, 0 of 67 acknowledged writes lost; target met (gate: 0.2 s, 0 of 65)

KSB4: every table listed or skipped with a reason, every listed table has a key; 10 of 10 tests; target met

KSB5: 0 secrets in output; 88 of 88 tests; target met

K1: 0 leaks over 2,510 cases; tables 96 of 96, procedures 225 of 225, jobs 49 of 49; target met

K2: 100 %, 13,003 of 13,003 matrix cases; target met

K3: not worse. Branch median total 580.9 ms, main 579.6 ms (ratio 1.002), 3 rounds each; gate run list p95 44.4 ms, total 608.5 ms; target met (gate of attempt 1: ratio 0.894, list p95 33.4 ms, total 448.3 ms)

K4: 0 failed of 5,116 requests; 1,535 job events, 0 lost, 0 twice; target met (gate: 0 of 5,109)

K5: not worse. Signup 6.42 s and provisioning 3.17 s; main 7.1 s and 3.29 s; target met (gate: 5.78 s and 1.16 s)

K6: not worse. Second pair, the one that counts: navigation p95 56.8 ms and shell 319.75 kB; main 75.2 ms and 319.71 kB (limits 99 ms and 320.21 kB); target met. Main's K6 entry in `TS7AS12.kpi-start.json` is this second reading.

All K6 readings, navigation p95 in ms:

| When | Branch | Main |
| --- | --- | --- |
| merge of main | 80.3 (merged tree) | |
| attempt 1, builder | 72.3 | 61.8 |
| attempt 1, gate | 89.7 | (61.8) |
| attempt 2, second pair | 56.8 | 75.2 |

The branch changes no navigation code in the client: `apps/client` differs from main only in one toast for `SERVICE_UNAVAILABLE` (`api.ts`, `views/root.tsx`). The spread is the measurement's.

K7: not worse. 100 % (69 of 69 fixture cases); main 100 % (69 of 69); target met

Frozen: `frozen:reviewed` pass (53 frozen files match the manifest and are reviewed), `e2e-gate:reviewed` pass (0 exceptions). This step changes no frozen file.

Reviews: all present in `autobuild/reports/`: `TS7AS03.review.md`, `TS7AS04b.review.md`, `TS7AS06.review.md`, `TS7AS08.review.md`, `TS7AS09.review.md`, `TS7AS11a.review.md`, `TS7AS11b.review.md`, `TS7AS11c.review.md`, `TS7A-merge.review.md`. None is missing.

Fable owed: the three lines are in `autobuild/FABLE_OWED.md`, each marked done on Fable at high on 22 December 2026 in the review of TS7AS11b:
- TS7A TS7AS03, roles and `standby:init`
- TS7A TS7AS06, switch-over database stages
- TS7A TS7AS11, end-to-end security review of the standby

For the chain session:
- **GitHub checks are open.** `verify` and `e2e` on the pull request, on a head that holds the current `main`, have not run.
- **`TS7A-F2`, outside the track, seen once in four full runs.** `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; there is no procedure that removes a policy". `expect(res.data).toEqual(before)` found one plan key more (`pland5711ef702`) in the policy's list. Likely cause, from the diff and not traced further: a test file running beside it added a plan on the shared `default` policy between the two reads. The test is from T06BS04a; the branch changes nothing under `packages/server-admin/test/plans` or `packages/server-admin/src/procedures`. It passed in the other three runs.
- **`TS7A-F1`** (`definer-temp-types.test.ts`, found by the review of TS7AS11c) did not show in any run of this step.
- **`TS7A-F3`, K3 run once over its limit.** In the gate of attempt 1 the first `pnpm kpi:k3 --gate` gave no reading: a tenant transaction ran 5,077 ms of 5,000 ms and was rolled back (it followed the K4 rehearsal). The second run passed (list p95 33.4 ms, total 448.3 ms). Its row "no reading" is kept in `docs/KPI_LOG.md`.
- **The gate's K6 comparison can fail by chance.** It holds one fresh branch reading against main's recorded one, and one tree here reads between about 57 and 90 ms. If it fails on K6 alone, measure both sides again before looking for a cause in the code.
- **Time of `pnpm verify`:** over 1,000 s, main's own, for track TVSP2.

## Deviations

- Attempt 2 did not repeat `accept:run`, K1 to K5, K7 or the rehearsal (DECISIONS "TS7AS12: attempt 2"). Their figures above are from attempt 1.
- In attempt 1 the Claude Code session restarted during `pnpm kpi:k7 --gate`; K7 alone was run again (DECISIONS).
- The room came from `records:slow`, `kpi:rollout` and `kpi:billing`; the brief's first two were not enough (DECISIONS).
- The KPI and suite commands wrote their own rows into `docs/KPI_LOG.md` with their own step ids (S066, S081, S083, T06BS12, T11ES05b) under the `## Track TS7A` heading; no line was removed.
- The main PostgreSQL cluster was already running when this attempt began, so it was left running.
- No existing code was searched for: the step writes no code. No screen is left out. No owner item.

## Skipped

None.

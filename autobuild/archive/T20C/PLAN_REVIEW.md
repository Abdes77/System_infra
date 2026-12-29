# Plan review of track T20C (portal fair use)

One round, 22 December 2026. Two read-only critics, each reading `autobuild/PLANNING.md`, the spec, the
design, the plan and the briefs:

- Completeness and architecture: `opus` at `high`, in place of Fable (owner, 9 December 2026: no agent
  on Fable; the row is owed in `autobuild/FABLE_OWED_T20C.md`).
- Step design, model, effort and cost: `opus` at `high`.

The planning agent checked each finding against the code before applying it. The five steps stay; no
model or review changed.

## Completeness and architecture

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| 1 | MUST | The 402 of a shut tenant and a `TENANT_BUSY` of the gate's settings read escaped the charge | Applied with one change of order. True in the code: the member API charges before `stageRefusal`. T20CS01 moves the shut refusal behind usage and the charge, and the gate charges when its settings read is refused. The charge comes after the settings read, not before it: a portal switched off is known only from that row (`portal_settings.enabled`), and the same decision wants its 404 uncharged. The read is cached 30 s. Tests and two decision lines |
| 2 | SHOULD | Bootstrap, logo and unknown paths of a signed-in visitor count for the tenant only | Kept; decision line, T20CS03's remaining risks, T20CS05's ARCHITECTURE text |
| 3 | SHOULD | `usageStage` skips `/api/rpc/changes/since` on portal hosts too | True (`USAGE_EXEMPT_PATH`). Named in T20CS01, settled in `portal/` and tested in T20CS03; `middleware/**` stays protected |
| 4 | SHOULD | KL3's portal arm: `rate.portal`, seeding, the place cost, no quota pre-check | T20CS01, item 5 |
| 5 | SHOULD | A second `rate.tenant` and `db.concurrent` in the portal's process, not shown by `limits.status` | Decision line; T20CS05's ARCHITECTURE text (words checked by the gate) |
| 6 | SHOULD | Operator texts on `LIMITS_ENFORCE` leave the portal out | T20CS05 changes `.env.example`, RUNBOOK "Tenant limits" and HUMAN_TODO 12.T06C-5; its paths and the `docs` check follow |
| 7 | SHOULD | Tenancy 7.4 and a 429 on the sign-in start | Decision line, cited in T20CS01's review section |
| 8 | SHOULD | A visitor's refused requests still draw on `rate.tenant` | Outcome of T20CS01 narrowed to admitted requests; in T20CS03's remaining risks |

## Step design, model and cost

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| A1 | - | A shallow clone breaks `frozen:reviewed` | The acceptance check unshallows first when needed; limit 900 s |
| A2 | MUST | The verify proof went stale when a review's repair was parked | True: `park` keeps `autobuild/reports`. Runs are kept in one list, `autobuild/reports/T20C-verify.json`; a green run of any step of the track counts when its hash is that of the code |
| A3 | MUST | Red runs left no trace | `verified` fails while a red or died run of the step is not named in a `Finding: T20C-F<n>:` line. The limit is three red runs on the same code, enforced by `verify`: counted per step over all attempts it would also block a repair |
| A4 | MUST | Leaving out the suite `verify` must be said | Decision line (departure from the spec); one line in BUILD_REPORT and in T20CS05's report, checked by `docs` |
| A5 | - | The gate of T20CS04 runs the full verify | `verified T20CS04 --run`, limit 2,400 s; the builder's run is gone |
| A6 | - | `compare` fell back to `HEAD` | Gone: "plan commit not found" |
| A7 | - | `wait` could wait for ever | Each run holds its process id; a dead one is reported as died |
| A8 | - | `kpi:k1` is near its 240 s | T20CS03 times it (`K1 seconds:`); check `k1` and T20CS04's brief handle a stop on time alone; the entry stays a time-out, no limit raised. The rule on room in the budget is about new suites and does not apply |
| A9 | - | KL3 after repairs of T20CS03 | Check `kl3` measures when `portal/` or `limits/` changed |
| A10 | - | Owed reviews and findings could be forgotten | T20CS05's builder writes both files; the `docs` check compares them with the reports |
| A11 | - | Deleted files | `untouched` lists every file of `main` that is gone, `autobuild/archive` aside |
| B1 | - | `compare` was one long command | Four checks: `k3`, `k5`, `k6`, `k7` |
| B2 | - | BLOCKED only for a real miss in T20CS04 | Its brief, "On attempt 2 or later" |
| B3 | - | `kpi:k1` run too often | Out of T20CS02 and out of the builders' "Done when"; the gates of T20CS01 and T20CS03 run it. T20CS03's builder still runs it once, for the seconds A8 asks for |
| B4 | - | A reviewer without changes repeats nothing | `autobuild/steps/T20C-gate.md`, "Reviewers", for all steps |
| B5 | - | `verified` early in the checks | Right after `decisions` in T20CS01 to T20CS03. In T20CS04, where it makes the 20-minute run, after the checks of the step's own files |

## Replan of 23 December 2026 (rescue of T20CS04)

Written by one agent (`opus`) from the failure and the readings. Reasons and
numbers: the `- T20C replan:` lines of `docs/DECISIONS.md`.

| Id | Mark | Finding | What was done |
| --- | --- | --- | --- |
| R1 | MUST | Check `k3` asked the absolute 1,000 ms of any machine; the start itself reads a median of 1,149.1 ms here, the branch 1,113.9 ms | T20CS04a replaces T20CS04. `k3` always records the absolute reading; a missed grouped total passes only when it is not worse and the start misses it in the same run, and is written as missed. The report line may hold the medians of any recorded comparison with this start, because the gate measures after the builder has written |
| R2 | SHOULD | Check `k5` compared a time with another machine's value (10.79 s red, 8.39 s green against 6.11 s) | Kept first; on failure start and branch in turn here, same tolerance. Its limit goes from 900 s to 2,700 s for the seven runs and the install |
| R3 | - | The navigation part of `k6` | Nothing to correct: it has only its absolute target. The spec's "not worse than at the start" is therefore not measured for the navigation; T20CS05 says so |
| R4 | SHOULD | What is known to be missed showed only after the long runs | Check `foreseen` early in the gate; order: own files, short suites, K7, KL3, K5, K6, K3, K1, the full verify (at once when run 9 holds), browser suite. No check dropped; one more asks for the parked rows of `docs/KPI_LOG.md` |
| R5 | SHOULD | `tools/checks/report.mjs --extras` wants `missed` in the first K3 row of BUILD_REPORT while kpi.json says so | T20CS05's brief allows that one KPI row |
| R6 | SHOULD | Three findings of the independent review of T20CS03's sign-in repair | T20CS05 hands them on (FINDINGS, THREAT_MODEL, owed review); checked by `docs` |

## Warnings of `ab.mjs validate`

- The last step is not kind `accept`: deliberate, as in T20A and T20E. The documents step writes up the
  readings of the acceptance gate, so it comes after it.

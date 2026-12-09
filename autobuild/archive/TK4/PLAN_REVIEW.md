# Plan review of track TK4

Three read-only critics reviewed the first plan: completeness (A), step design (S), and cost (C).
The coordinator then decided four points (D1 to D4). This file covers round 1: each finding and
what was done with it. After the changes, `node autobuild/ab.mjs validate` reports 0 errors and
the two warnings answered below.

## Renumbering

The first plan had five steps. The plan now has seven:

| Step | What it does | Old step |
| --- | --- | --- |
| TK4S01 | Measure | first half of old TK4S01 |
| TK4S02 | Reproducing test | second half of old TK4S01 |
| TK4S03 | Repair | old TK4S02 |
| TK4S04 | Ping test, QK4.5 | old TK4S03 |
| TK4S05 | Browser test of the actions block, QK4.6 | new |
| TK4S06 | Acceptance | old TK4S04 |
| TK4S07 | Documents | old TK4S05 |

In the findings, "the measure step", "the test step", "the repair" and "acceptance" mean these
new ids. `autobuild/SPEC.md` gains QK4.6, the step outline follows this table, and the K4 and KJ
rows of its KPI table are made precise.

## Coordinator decisions

| # | Decision | Result |
| --- | --- | --- |
| D1 | Retry ladder | Applied. `max_attempts` stays 4. The session rule below records how Fable is replaced. The TK4S06 brief says: if a K4 or KJ target is missed, a request fails, or a product test fails, report `STATUS: BLOCKED` at once with the per-run readings, and never run it again. |
| D2 | Flaky `e2e/blocks-actions.spec.ts:61` | Applied as TK4S05 (QK4.6), on opus at medium, before acceptance, with an opus review at medium. Its check is `pnpm test:e2e e2e/blocks-actions.spec.ts --repeat-each 10` (`test:e2e` already passes `--trace off`); a failed run is remembered for the same spec file (marker under `.tmp/`). Further checks: `node tools/checks/e2e-gate.mjs`, a grep for the wait on `records.create`, no `waitForTimeout`, retries, `test.slow`, polling or new timeout, and no other file changed. `autobuild/SPEC.md` is updated, which also settles S11. |
| D3 | Split the measure step from the test step | Applied. TK4S01 measures, with no review and verify skipped; a check proves the tree has no code change. TK4S02 writes the test, with an opus review at high. |
| D4 | Acceptance without review | Applied. TK4S06 has `review: null` (explained in its `why`). The brief no longer allows correcting a test. All of `packages/**` is protected, which includes `packages/jobs/test` and `packages/db/test`. |

## Cost critic (C)

| # | Result |
| --- | --- |
| C2 | Applied. TK4S02's report needs a `Feasibility:` line: the per-tenant drain ceiling under design 2.5 with a fetch cadence that does not wait while work is ready, set against the test's rate, window and p95, with the margin. A check requires the line, and the "For the reviewer" section asks the reviewer to check the arithmetic. |
| C5 | Applied. "For the reviewer" sections: the TK4S02 reviewer checks the numbers against TK4S01's report and its `docs/KPI_LOG.md` rows and does not measure again; the TK4S03 reviewer runs only the reproducing test and `pnpm test packages/db/test packages/jobs/test`, because the gate runs K4 and KJ again. |
| C6 | Applied. The TK4S03 builder runs the reproducing test three times, the fast tests, and K4 at most twice (`K4_NOTE="builder trial"`). The five runs in a row belong to the gate. |
| C7 | Applied. The repair's check that ran `pnpm test` again is dropped (verify covers it). TK4S06 has `skip_verify: true`: its freshness check requires a fresh `pass` of suite `verify` from its own acceptance run. |
| C8 | Applied. In TK4S03 and TK4S06, each K4 run puts a hash of the code (the diff of `apps packages tools e2e` against the base commit plus untracked files, without `tools/accept/suites.json`) into `K4_NOTE`. A separate check fails if any row of that hash says `target missed`, and needs five rows of it with `target met`. The ping loop of TK4S04 leaves a marker named after the hash of `packages/db` when a run fails, and the check fails while that marker exists; TK4S05 does the same for its spec. |
| C9 | Applied. TK4S07 quotes the last five `| TK4S06 | K4 |` rows and the K4 entry of `autobuild/kpi.json`; a check confirms the rows are in the section word for word. |
| C12 / S13 | Applied. TK4S03 reads the `kpi:jobs` duration from its KJ1 row. Above 540 s, the check requires the `kpi:jobs` suite timeout in `tools/accept/suites.json` to be at least 900 s, with a TK4S03 DECISIONS line; the brief says to raise it when the run takes more than 500 s. `tools/accept/suites.json` is therefore left unprotected in TK4S03. |
| C13 | Recorded in the session rule below. |

## Step-design critic (S)

| # | Result |
| --- | --- |
| S1 | Applied. The fixture `packages/jobs/test/fixtures/tenant-drain.ts` is mandatory in TK4S02 (`test -f` check). The plan generator also refuses any protected path that does not exist when its step runs: every protected path exists now, or is created by TK4S02 before the steps that protect it. |
| S2 / A3 | Applied. TK4S02 runs `pnpm typecheck && pnpm lint && pnpm check` and `pnpm test --exclude '**/tenant-drain.test.ts'`. The brief says verify fails on this one file only, and tells the reviewer to run the step's checks rather than keep verify green. |
| S3 | Applied. TK4S03, TK4S04 and TK4S06 check that the test and fixture exist, have no uncommitted diff, and were changed only by commits whose subject starts `TK4S02: `. |
| S4 | Applied. The skip regex is now `\.(skip\|skipIf\|runIf\|todo\|fails\|only)\b\|\bctx\.skip\(`. TK4S03's three runs require `Tests +N passed` with N ≥ 1, and no `skipped` or `todo`. |
| S5 / A11 | Applied. "Not worse" means: KJ1 0 lost and 0 twice; KJ2 and KJ3 meet their target, and each p95 is at most the worst p95 of the unchanged code plus 0.25 s. The worst p95 is taken from rows `T02AS18` and `T02A` and from TK4S01's two baseline runs. TK4S03 writes the rule in its reviewed DECISIONS line, and the same check runs in TK4S03 and TK4S06. |
| S6 / C10 / A13 | Applied. The test is designed for at most 45 s of wall time, with the margin stated in the report. Every check runs it under `timeout 120`, and TK4S03 also runs it beside four busy CPU loops. |
| S8 / A7 | Applied, with one difference. The TK4S03 protect list adds `tools/rehearse/{lib,build,hosted-restore,recovery,restore,load,proxy}.mjs`, `tools/rehearse/migrations`, every `tools/kpi` file and test except `k4.mjs` and `k4.test.ts`, `packages/records`, `packages/server`, and every app path except the two worker entries. `upgrade.mjs`, `worker.ts` and `tools/rehearse/test/jobs.test.ts` must stay byte for byte unless a line starts `- TK4S03: K4 counting changed:`. `git diff --numstat` must show no deleted line in `tools/kpi/test/k4.test.ts`. The difference: `tools/rehearse/test/jobs.test.ts` is not protected, but held by the zero-diff rule. Protecting it would make the counting change the spec allows impossible. |
| S9 | Applied with the BLOCKED option. If TK4S01's `Cause:` is a K4 miscount, TK4S02 reports `STATUS: BLOCKED` with the numbers. A second, optional frozen test under `tools/rehearse/test/` was not added: an optional protected path that may not exist empties the protection hash (S1). |
| S10 / A15 | Applied. The TK4S03 brief names the Polling column of ARCHITECTURE 20.4, the `batchSize: 1` literal type, the fact that `burstWhenBatchFull` is ignored at batch 1, and requires a DECISIONS line for a changed value. TK4S07 adds the architecture line, and its "not verified" part says that `drain.ts` takes jobs with `queue.fetch` one at a time and is not changed by the work options (a check requires `drain.ts` in the section). |
| S12 | Applied. The RUNBOOK lines go under `## Run the job workers`. |
| S14 | Answered below. |

## Completeness critic (A)

| # | Result |
| --- | --- |
| A1 | Applied. Phase 2 of the test is a backlog: several hundred queued jobs of the busy tenant, and the second tenant's p95 wait at most 3 s while they drain. It also asserts the peak handlers per tenant (at most `perTenant`, plus one only with the pg-boss race documented) and per worker (at most `perWorker`). |
| A2 | Applied. TK4S03 forbids `useListenNotify` and queue notify (decision 016), with a grep check. It states the pg-boss 12.41.0 facts for the builder to check: polling at least 500 ms, `burstWhenBatchFull` ignored at batch 1, and `burstWhenReadyExceeds` reading a cached ready count from monitor stats written only by supervising processes. |
| A4 | Applied. Neither test file may name `superviseIntervalSeconds`, `stopGraceMs`, `expireInSeconds`, `retryDelay`, `retryLimit`, `pollingIntervalSeconds`, `localConcurrency`, `groupConcurrency` or `useListenNotify`, and `scratchQueue()` takes no arguments (grep check). |
| A5 | Applied. A batch above 1 is allowed only with `perJobResults`, its own 20 s and 30 s limits, and a test. `POOL_MAX` 4 changes only with a DECISIONS line (check). |
| A6 | Applied, as a separate idle phase. Phase 3 of the test counts the worker's `interactive` fetches while idle (in-process, since `pg_stat_statements` is not loaded on this machine) and asserts no more than today's 8 loops at one fetch per 0.5 s each. It is a phase of its own rather than part of the backlog phase, because a worker is not idle while a backlog drains. |
| A8 | Applied. The K4 row names `queue empty after <n> s` (from `jobs.settleMs`); TK4S03's check needs at most 45 s in each of the five runs. |
| A9 | Applied. TK4S01 reports `Failed requests:` per run, with their cause. TK4S03 and TK4S06 say: report the failure lines and their cause, and never run again until green (TK4S06 reports BLOCKED). |
| A10 | Applied. TK4S03 runs `pnpm test:e2e e2e/jobs.spec.ts e2e/members.spec.ts e2e/admin/operations.spec.ts`, and the KJ check vs the baseline. |
| A14 | Applied. `Latency:` gives p50 and p95 before build B is built, while it is built, and after the switch. A `Queries:` line keeps the SQL. The baseline K4 runs go on until one loses jobs, six at most; a check enforces 3 to 6 rows, at least one missed unless there are six. |

Declined: none outright. S8 and S9 are applied with the differences given in their rows.

## Session rule (Fable)

- Any build attempt or rescue retry that `ab.mjs` prints on `fable` is started on `opus` at
  `high` instead. Fable builds nothing.
- Any third review try printed on `fable` is started on `opus` at `high`, except TK4S03's
  review, where Fable is allowed.
- The one planned Fable review is TK4S03's, at `high`. It is an independent review, because the
  step touches the queue's claim path (tenant isolation of the queue) and may change how K4
  counts.
- While Fable is at its usage limit, that review runs on `opus` at `high`. The step then gets a
  line in `autobuild/FABLE_OWED.md`: the step id, what Fable was to do, and the step's commits.
  After the reset, before the track closes, the owed review is done on `fable` at `high` as a
  second look (`autobuild/CHAIN.md`, "When Fable is at its usage limit").
- If that second look changes code, it then re-runs TK4S03's checks before its line is marked
  done (C13): the reproducing test three times, `KJ_STEP=TK4S03 pnpm kpi:jobs --gate` with the
  KJ rule, and the five-run K4 loop with its code-hash check.

## Validator warnings, answered

- **"no step of kind harden".** The track is itself a reliability repair. TK4S03 carries the
  hardening: an independent Fable review, the frozen test with its fairness, backlog and idle
  phases, KJ1 to KJ3, three browser specs, and K4 five times in a row. A separate harden pass
  over a single repair would only repeat the review.
- **"the last step should be kind accept".** `autobuild/CHAIN.md` (track session step 3) orders
  the acceptance run first and the documents after it. The documents quote the acceptance
  readings, so TK4S07 (docs) follows TK4S06 (accept).

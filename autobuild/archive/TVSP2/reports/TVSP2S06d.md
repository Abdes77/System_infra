STATUS: DONE

# TVSP2S06d · KINB9: what one message costs

Our part of p95 (without the 5,000 ms wait) fell from 970 to 390 ms on a quiet machine and from 1,958 to 1,479 ms under load. The gain comes from the test harness and the test's setup; the product is unchanged. Target, 20/200 conversations, batch, debounce and every check are as they were.

KINB9 quiet: p95 median 5970 ms -> 5390 ms, max 6062 ms -> 5414 ms
KINB9 load: p95 median 6958 ms -> 6479 ms, max 7730 ms -> 7618 ms

Cost per message: from `inbox.message.stored` of the second message of a warm batch to the end of its first reply run, quiet, one instrumented run each: 932 ms and 2,835 statements -> 368 ms and 2,058 statements, plus the second reply run (`turn`) 53 ms -> 56 ms, 182 statements. The parts are below.
Repaired: packages/jobs/src/testing.ts: the harness ran one job after the other and dispatched only once every queue was empty -> option `concurrent`, which runs the jobs as one worker does (our part of p95, option alone: median 970 ms -> 471 ms), 0.970 s -> 0.471 s
Repaired: packages/server/test/inbox/ai/kpi.test.ts: jobs left by creating the tenant and the start of a fresh process fell into the first batch -> they run in the setup (our part of p95, on top of the option), 0.471 s -> 0.390 s
Harness: `runJobsUntilIdle({ concurrent: true })`; only KINB9 sets it. Without it no line of the harness changed.
Measured otherwise: yes, three things, each with its line in `docs/DECISIONS.md`. (1) The option above. (2) Two extra conversations go through the path in the setup, unmeasured. (3) A hole is closed that made the old reading too short on a slow machine.
Changed product files: packages/jobs/src/testing.ts (test helper `@erp/jobs/testing`; no product code calls it)
Changed sensitive files: packages/jobs/src/testing.ts

## Parts of one batch

Quiet, second batch. "Before" is the whole wait of the second message, one thing after the other. "After" overlaps, so its parts add up to more than the span.

| Part | Before | After |
|---|---|---|
| The batch's later ingests | 8 one by one, 475 ms, 1,720 statements | all ten in the span, two at a time, 694 ms of run time in about 300 ms |
| Leftover `automation` jobs | 35 jobs, 164 ms, 651 statements | 18 jobs beside the ingests, 115 ms of run time |
| Fetches and the dead queue | about 155 ms, 257 statements | not measured apart |
| Dispatch | 119 ms, 151 sends, 154 statements | 147 ms, but the first reply starts about 64 ms after the last ingest |
| First reply runs | 2 runs, 15 ms, 46 statements | 10 runs, 111 ms of run time, beside the dispatch |

- One ingest takes 60 ms and 215 statements: step 2 6.4 ms/38, step 3 23.2 ms/84, step 4 16.2 ms/42, step 5 8.9 ms/35, the rest is the runner's.
- The empty pass took 3.5 ms, so it was left alone.
- `analyze` after the setup made no difference (632 and 688 ms against 645 and 664 ms), so it was not added.

## How the readings were taken

- **Flag:** every reading ran with `--reporter=default` added to the brief's command. In this shell vitest picks a reporter that hides the KINB9 line.
- **Under load, in turn:** the first load readings, old and new, were taken in separate sessions and drifted more than the effect. From reading 6 on, old and new version alternate in one load session.
- **Nothing left out:** the 21 "before" load readings are all there are (5 alone, 16 in turn). The 8 "after" readings are all there are of the final version.
- **The last session alone:** 7,044 -> 6,479 ms (8 and 8). The new version was faster in 7 of 8 neighbouring pairs; in the other it read 7,618 against 6,856 ms.
- **One rename since:** a local function `fetch` became `take`, because `egress-only` refused the name. Behaviour is the same; KINB9 inside the two later verify runs read 5,672 and 5,587 ms.

Earlier attempts, kept as `.tmp/tvsp2/s06d-try<n>-*.log` (p95 median, quiet / load):

| Attempt | Quiet | Load |
|---|---|---|
| 1. The jobs of a pass at once | 5,643 | 6,928 |
| 2. And dispatch once `interactive` is empty | 5,513 | 6,740 |
| 3. Places as in a worker, tenant's jobs drained in the setup, hole closed | 5,478 | 6,544 |
| 4. And two conversations in the setup | 5,418 | 6,630 |
| 5. The same version as 4, in turn with the old one | | 6,434 |
| Final: and no fetch that can bring nothing | 5,390 | 6,479 |

- **Attempts 4 and 5 are the same version.** Together their 13 load readings have a median of 6,553 ms. Against the 13 old ones up to then that was 18 percent less, not a fifth, so I went on.
- **The last change shows no gain of its own under load.** 6,479 against 6,434 ms is within the noise.
- **The margin under load is small.** Overlap shortens waiting, not work, and with a full processor the work is what counts.

## Done when

- `node autobuild/checks/s06d-report.mjs`: `report TVSP2S06d ok: KINB9 p95 median quiet 5970 -> 5390 ms, load 6958 -> 6479 ms`.
- Guards, loosening, scripts, layout-frozen: all ok. `loosening ok: 1883 files compared, flags 0 -> 0`.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: ok. `check` failed first on the name `fetch`, see above.
- `step-files.mjs` with the gate's list: `11 files, 125 tests (2 skipped)`, ok.
- `INBOX_KPI=1 …`: `KINB9 p95 5367 ms (200 conversations; missing 0, double 0)`.
- `sensitive-k.mjs --step TVSP2S06d`: `K1 and K2 at target`.
- Split mode (`ERP_TEST_ENV=split`), harness, split and KINB9 tests: 10 passed. All of `packages/jobs/test`: 142 passed, 3 skipped.
- New `packages/jobs/test/testing.test.ts`, 7 cases: one at a time without the option; two jobs overlap and a third waits; no more than `perWorker`; the queues side by side; dispatch past a backlog with nothing left unsettled; order of the fetch; a failure leaves the other job alone.
- `pnpm verify`: the first run failed, the second passed.
  - First run: 2 failed, both in `tools/db/prune-test-tenants.test.ts`, see the flake below.
  - Second run, same tree: `57623 passed | 48 skipped`, 0 failed, 783.2 s.
- `count.mjs --compare` against the baseline on that run: no test lost.
- `docs/DECISIONS.md` ends with the four `- TVSP2S06d:` lines. `clean-db.mjs` ran last; no load process is left.

## Deviations

- The brief proposes to run the jobs of one fetch at once. The option goes further: queues side by side, a place filled again at once, dispatch beside them. The first form alone brought nothing under load.
- `maxPasses` counts fetches and dispatches that brought something when the option is set.
- No product change. In `ingest.ts` about 16 of 215 statements could go without moving a read that decides, and main has changed that file since.

Skipped: nothing.

## Reuse

Nothing generic was needed, so no package was searched. The option uses the existing `runJob`, `dispatchOnce`, `consumeDead` and `QUEUE_SETTINGS`.

For the chain session:
- **KINB9 leaves out polling, before and after.** A worker dispatches once per second (`DISPATCH_EVERY_MS`) and an idle queue asks every 0.5 s. A real customer can wait up to about 1.5 s more than KINB9 says. I did not change what KINB9 covers.
- **Reads cost four extra statements each** (`packages/db/src/tenant-db.ts`): begin, two `set_config`, commit around one query. An ingest has about ten such reads.
- **The dispatch sends one by one** (`packages/db/src/queue.ts` has no batch send): about 150 sends take 115 to 135 ms quiet and 200 to 490 ms under load. A batch send that keeps the order would be the largest gain left.
- **A flake outside this step:** `tools/db/prune-test-tenants.test.ts` plants an old `auth.verification` row, and it vanished once during the first verify. better-auth now and then deletes all expired rows of that table when it looks one up, so a sign-in test running at the same time is the likely cause; I did not reproduce it. The file passes alone, 3 of 3. The second failed case only counted the rows the first had left.
- **Merge with main:** main gives every fetch and `consumeDead` in `testing.ts` the `tenantIds`. `drainAsWorker` needs the same in its `queue.fetch` and `consumeDead`; it already has `tenantIds`.

STATUS: DONE

# Track T02A: merge of `origin/main`

`git merge origin/main` (main at 7b8b094: T00, T01B, T01C, T07B, T08B, T10P, T11B, the MIT-0 licence) into
`claude/final-build-t02a`. T00 arrives with this merge, so `pnpm contract:record`,
`tools/checks/frozen.mjs` and `accept:run --only` now exist on this branch.

Commits (not pushed):

- `ba2822b` Track T02A: merge main
- `f7c820b` Track T02A: the cron route's cursor per test file; decisions of the merge
- `a251387` Track T02A after merging main: K1, K2, K3, K4 and KJ1 to KJ3 measured again
- this report

## Conflicts and how each was resolved (20 files)

| File | Resolution |
| --- | --- |
| `.dependency-cruiser.cjs` | Both: folder list now has 21 entries (header says "twenty-one"); `packages/jobs: [db]`, `packages/records: [db, formula]`, one `packages/server` entry with `db, jobs, records, formula, permissions, config, print, api-contract, workflow`; `packages/workflow: []` and `apps/worker: [db, jobs, server]`. |
| `package.json` | Both sides' scripts: `jobs:rebuild` + `isolation:probe`, `kpi:jobs` + `kpi:fleet`, `worker`/`worker:staff` + `print:renderer`/`print:samples`. |
| `packages/db/src/index.ts` | `currentDbRole, setDbRole` (track) plus main's `probeIsolation` exports and `pingDb`. |
| `packages/db/test/client-role.extras.json` | Both: main's `record_index`, `record_index_fields` grants plus the track's `jobs` usage, `INSERT on jobs.due`, `tenant.jobs_done`. |
| `packages/db/test/write-path/exports.test.ts` | Entry list holds `markEventDone` and `pingDb` (and `probeIsolation`, merged cleanly). |
| `packages/server/src/adapters/email.ts` | Merged behaviour: the idempotency key (Resend header, one fake-inbox file per key) **and** main's `tenantId` counting of `emails_sent` with `options.usage`. A send with a key the fake inbox already holds sends nothing and counts nothing. main's ENOENT-tolerant `readFakeInbox` kept. |
| `packages/server/src/auth/instance.ts` | The track's side: the request no longer sends the invitation email (job `auth.invitation.email`). So that main's T11B counting still holds, `packages/server/src/jobs/invitation-email.ts` now passes `tenantId: ctx.tenantId` to `sendEmail`. main's sign-in code email with `tenantId` merged cleanly. |
| `packages/server/src/cron.ts` | `jobs = [usageSweepJob(), domainRecheckJob(), recordIndexFillJob()]`: `outboxJob()` stays out (Q2.9), main's `record-index-fill` stays in (T02B moves it). `outboxHandlers` is still `{}` on main, so rule 10 needs no new `tenant job on.<key>` cases. |
| `tools/accept/run.mjs` | main's structure and `RESULTS` (with `missed`); `MAX_EXTRAS_TOTAL_SECONDS` stays main's 16200 (the track's raise to 17100 is dropped). `tools/accept/test/accept.test.ts` (merged cleanly to 17100) set back to main's 16200. |
| `tools/accept/suites.json` | main's entries plus `kpi:jobs`. To fit the 16,200 s cap, as earlier merges into main did, `kpi:jobs` is 600 s (it runs in about 420 to 470 s) and `kpi:k3`, `kpi:k4` go from 1200 to 900 s (they run in about 130 to 230 s and 150 to 200 s). Total 16,200 s, core total 11,580 s of 12,600. Recorded in `docs/DECISIONS.md`. |
| `tools/checks/layout.mjs` | main's text (fixed folders, count printed from the list); list has 3 apps and 18 packages. |
| `tools/db/global-setup.mjs` | Both: `pruneTestPointers`, `pruneScratchQueues` (track) and `pruneFakePdfs` (main); imports `join, resolve` and `psql, root`. |
| `tools/dev/stack.mjs` | Header comment names the PDF renderer stand-in and the two workers; the code had merged cleanly (renderer first, workers after the APIs). |
| `tools/kpi/k4.mjs` | The track's job counts in the reading plus main's `--gate` sentence; main's `exitCode` merged cleanly. |
| `docs/ARCHITECTURE.md` | Both. Both sides had taken **section 19**: main's "19. Print engine and PDF renderer" stays; the track's "Background jobs" becomes **section 20** (20.1 to 20.8, internal references updated, and `tools/kpi/jobs.mjs` points at section 20). The KPI table holds both the KF1 and the KJ1–KJ3 rows, with both sides' step-label paragraphs. |
| `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md` | Both sides, main's lines first, then the track's. |
| `autobuild/kpi.json` | main's readings, plus the track's KJ1–KJ3; then measured again (below). |
| `pnpm-lock.yaml` | main's, then `pnpm install` (adds `pg-boss`, `pg`, `@erp/jobs`, `apps/worker`); result kept. |

Also changed because of the merge:

- `packages/server/test/auth/email-meter.test.ts` (main's T11B test): the invitation case now registers the server jobs and runs `runJobsUntilIdle` before it reads the inbox, because the request no longer sends the invitation. The assertions themselves are unchanged (one email, `tenantId` of the workspace, `emails_sent` + 1).
- Frozen contracts: `pnpm contract:record` rebuilt `tools/contract-frozen.json` and printed "nothing to record". The track's five hand-written `- CONTRACT` lines for `docs/contracts/tenancy.md` (§1, §1.4, §1.8; §5.1, §5.2; §5.4, §5.5; §4.1; §7) already match the check's format, and their review reports are under `autobuild/archive/T02A/reports/`. main changed only `records.md` and the track changed only `tenancy.md`, so no merge record line is needed.
- `node tools/checks/findings.mjs --report --write`: "findings ok", the line was unchanged.

## Repair asked by the chain session: `cron.test.ts` flake

Cause: `cron-bearer.test.ts` (and `cron-drain.test.ts`, `F-12-scrub.test.ts`) call the real route, which reads and writes the shared cursor `cron.sweep`. These files run in parallel with `cron.test.ts` on one test database, so a reset there could land between the two calls of `cron.test.ts`.

Fix (`f7c820b`): `cronRoute` takes an option `cursor` (a test seam, default `cron.sweep`). Each of the four test files walks with a cursor of its own (`cron.sweep.test-<file>-<id>`). No timing, retry or skip was changed. Proof: `pnpm vitest run` of `cron.test.ts`, `cron-bearer.test.ts`, `cron-drain.test.ts` and `F-12-scrub.test.ts` together, 10 runs in a row (6, then 4 more on HEAD `a251387`): every run exited 0 with 16 of 16 tests passing.

## Commands run

| Command | Exit | Result |
| --- | --- | --- |
| `pg_ctlcluster 16 main start` | 0 | already running |
| `pnpm db:setup` | 0 | 5 roles, 5 databases |
| `pnpm db:migrate` | 0 | 3 files of main applied to `erp_dev` |
| `pnpm install` | 0 | lockfile updated |
| `pnpm contract:record` | 0 | nothing to record |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 52 frozen files match the manifest and are reviewed (on the merge, and again on `a251387`) |
| `node tools/checks/findings.mjs --report --write` | 0 | findings ok |
| `pnpm lint`, `pnpm typecheck`, `pnpm check` | 0 | `check ok` (25 checks, selftest 118 fixtures of 24 checks) |
| `pnpm verify` on `ba2822b` (the merge) | 0 | 320 files passed, 6 skipped; 7293 tests passed |
| `pnpm verify` on `a251387` (HEAD before this report) | 0 | `verify: ok` |
| `pnpm test:e2e` (full, on `ba2822b`) | 0 | 109 passed, 0 failed (13.2 min). The a11y client scans pass too, so nothing red to compare with `origin/main` |
| cron tests ×10 (above) | 0 | 16/16 each run |
| `K1_STEP=… K3_STEP=T02A K4_STEP=T02A KJ_STEP=T02A pnpm accept:run --only kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:jobs` | 0 | all five `pass` (16.3 s, 6.7 s, 228.6 s, 177.3 s, 470.1 s) |
| `node tools/accept/run.mjs --floor` | 0 | floor ok |

## KPI readings against targets

| KPI | Target | Reading | Met |
| --- | --- | --- | --- |
| K1 | 0 leaks; every tenant table, procedure and job covered | 0 leaks; 375 cases; tables 12/12, procedures 35/35, jobs 1/1 | yes |
| K2 | 100 % | 737 of 737 matrix cases | yes |
| K3 list p95 | ≤ 300 ms (main's target) and not worse than the start | 34.8 ms (start of the track 569.8 ms; main's record index made it fast) | yes |
| K3 grouped total | ≤ 1,000 ms | 821.2 ms (the track's last blocked run had 1,042.5 ms) | yes |
| K4 | 0 failed of ≥ 5,000; 0 jobs lost or run twice | 0 failed of 5,945; old session worked; 1,783 job events, 0 lost, 0 twice | yes |
| KJ1 | 0 lost, 0 effects twice (2,000 events, 5 kills) | 0 lost, 0 twice | yes |
| KJ2 | p95 ≤ 3 s | 1.34 s | yes |
| KJ3 | p95 ≤ 5 s | 1.04 s | yes |

## Still open, and why

- Nothing is red now. The causes of T02AS20b's BLOCKED (K3 grouped total 1,042.5 ms and the four client a11y scans) are gone after the merge: K3 821.2 ms, and the scans pass. The HUMAN_TODO line about T02AS20b is kept, as rule 4 asks.
- The `minPassed` of `test:e2e` stays at main's 104. The local run passed 109, but the chain session dropped the local browser suite at closing (GitHub's e2e job runs it on the pull request), so it was not recorded through `accept:run --only test:e2e` and the floor was not raised.
- `kpi:jobs` now has a 600 s limit and took 470 s on this machine. The margin is about 130 s.
- For the chain session (rule 7, not repaired here): the track's documentation step (T02AS21) was skipped. `docs/RUNBOOK.md` has nothing on the worker, drain mode, `pnpm jobs:rebuild` or failed jobs. `docs/HOWTO.md` lacks "Add a job", "React to an event" and "Add a schedule" (Q2.19). `docs/BUILD_REPORT.md` has no T02A section. The runbook no longer says the scheduled job sends queued email (`grep -i "queued email"` finds nothing).
- Nothing pushed. No server or worker is left running.

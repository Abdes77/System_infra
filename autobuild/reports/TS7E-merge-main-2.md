STATUS: BLOCKED
# main (f91b68c12) merged into TS7E

The merge is made and proven by parts (below). Missing before it counts: an independent review, because `queueDatabases` and what is built on it is tenant isolation, and a full `pnpm verify`, which this step was told not to run. Not pushed.

Commits: `7ff1a1ae6` the merge (1e8676ba1 with f91b68c12); `13ec69582`, `b7086bc75`, `ee0c79ada`, `1f1c6251c` tests and their record in docs/DECISIONS.md; then the commit of this report (finding TS7E-F7, two comments broken into lines).

## Conflicts
23 files: the 19 of the forecast, and four more of pull request 222.

| File | Resolution |
| --- | --- |
| FINDINGS, ARCHITECTURE, DECISIONS, KPI_LOG, THREAT_MODEL | the added lines of both sides, main's first; compared line by line, what is missing is rewritten on purpose |
| docs/contracts/tenancy.md | §3: our row of `provision_tenant` and the region rows, then main's three; 06820b61, the forecast's hash |
| docs/DECISIONS.md, one old record line | main's merge line 164b3f1a names our parent 8582b69c, so ours (6b2ee369) became a change record. The form of such a line takes no review name with a hyphen, so it names TS7BS12's review and tells of `TS7E-merge-main-1.review.md` in its reason, as the line before it |
| tools/contract-frozen.json | `pnpm contract:record` |
| db `contract.ts`, `platform-api.ts`, `exports.test.ts`; server `isolation-inputs/platform-api.ts`, `portal/app.ts`, `advance-support.ts` (test); `tools/jobs/rebuild.ts` | both sides |
| db `registry.ts` | main's ages, shared reads and `unusable`; our `regions.set(...)`, `region`, `onUnopened` |
| db `queue.ts`; jobs `lane.ts`, `worker.ts`, `drain.ts`, `schedules.ts`; server `feed/expire-job.ts` | main's lanes, list and sleep; the region asked by functions of `@erp/db/queue`. Ours went: `relistMs`, the walk with `localDispatchIds` (only the readiness facts still use it) |
| server-admin `lifecycle/delete.ts`, `auto.ts`, `procedures/delete.ts` | pull request 222's `mayDelete` with our refusal in it |

Accept: main changed no limit since 8a8fd3a7b, so `tools/accept/suites.json` is this branch's, unchanged. docs/acceptance/suites.json has all 93 entries of main unchanged, and nine of ours. Core 12,590 of 12,600 s, all 15,915 of 16,200 s. Against main two limits are higher since before this merge: `kpi:k1` 360 (240) and `records:index-plan` 91 (80); with main's own limits everywhere the core list would be 12,664 s, over the cap.

## Changes of meaning (product lines neither side had)
| Where | What |
| --- | --- |
| packages/db/src/queue.ts:809, 860 | `databasesWhere`, `queueDatabases({ role })`: only databases of the deployment's region, before a credential is read; `admin` all; unfit `APP_REGION` none; `main` without a row only in the control plane |
| queue.ts:883 | `queueDatabasesUnlisted`: without a list `main` in the control plane; in a region only what the process knows to be its own, one line `regions.list_failed` |
| queue.ts:901, 919, 926 | `namedQueueDatabases`, `queueUrlInEnvironment`, `servesQueueDatabase`: the worker's, drain's and schedules' questions, so that `region-sweeps` is unchanged |
| db `region-sweep.ts` | `servesNone`, `listFailed`, `servesDatabase` exported for queue.ts |
| jobs `lane.ts`, `servesCursor` | `jobs.serves:worker` per region (`.na`). **Not as the forecast has it:** `jobs.serves:staff` stays one, because the staff worker serves every region |
| jobs `worker.ts`, `say` | an unfit process writes no note: the value would stand in the cursor's name |
| jobs `drain.ts:232` | the last list is kept per role and region |
| jobs `schedules.ts:173, 214` | a database of another region gets no job and does not wake; asked before the claim, so a schedule stays due while nobody can tell. Without `database_tenants` the walk is `sweepLocalTenants` |
| server-admin `lifecycle/delete.ts:604` | `other_region` is an answer of `mayDelete`, so each of its three looks asks it; before, once |
| `lifecycle/auto.ts:133, 242` | main's new count of the untold and `skippedAloud` leave other regions' tenants out |

**One thing main promised is gone.** Main: a worker that starts while the platform gives no list opens `main` and runs its jobs. Here it opens `main`, and TS7B's region guard (role `client`: no database before a first list told its region) refuses each job's tenant data. The job fails that attempt and waits for its retry (5 attempts, 3 for `pdf`). This branch was so before the merge. The guard stays, being the tenancy rule. The two cases of main say it now.

## Tests changed
No limit, skip or exception was touched.
- jobs `registry-databases.test.ts` (`registry-drain`, `registry-down`): as above. **This is the one change that asks less than main's test did.**
- jobs `schedules.test.ts`: the fallback is `sweep_region_tenants`, and `sweep_tenants` is never called. `region-databases.test.ts`: main's options and log lines.
- db `touch.test.ts`: the guard's one list is counted; the case without a list writes as `erp_admin`, since a client's write is refused before it; the rebuild line names its scope. `dispatch.test.ts`: `main` is retired, not renamed (3114). `registry-env.test.ts`: the registry is asked for a `dispatch` credential. `env.test.ts`: what `openQueue` says without a URL moved to `queue-databases.test.ts`, with a platform that answers.
- server-admin `other-region.test.ts`: pull request 222's seams, and the count of the untold.

New: db `regions/queue-databases.test.ts`; four cases in jobs `region-databases.test.ts` and `region-loops.test.ts`. Each filter was taken out once and put back; red cases among the four region files: registry filter 2, environment filter 10, fallback `main` 9, one note for all regions 1, unfit note 1, unfit list 2, one last list 1, schedules 1, waking 1. In `other-region.test.ts`: `mayDelete` 3, the untold count 1. The region condition of `skippedAloud` has no test.

## Commands
| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile`, `db:setup`, `db:migrate` | 0 each | 3020 to 3023 applied |
| `verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 each | on the final code |
| `node tools/checks/frozen.mjs`, `--reviewed` | 0, 0 | 54 files; `--reviewed` only since the merge is committed, it asks nothing more |
| `pnpm test packages/jobs/test`, server cron-drain, index-fill, totals-sync, one-reporter, latency | 1, then 0 | first run (the jobs folder alone) red on `registry-drain`, `registry-down`; last: 31 files, 314 passed |
| `pnpm test` db regions, registry, database-tenants, queue*, exports, lifecycle, logs | 1 | 7 red, the tests listed above; 421 passed. After the repair regions and registry: 23 files, 305 passed |
| `pnpm test:contract packages/db/test packages/server/test/isolation` | 1, then 0 | first: `env.test.ts` (repaired) and `migrate.test.ts` "builds an index concurrently ...", 5,000 ms limit, while another test run went beside it; that file alone: 17 passed. Again whole, some of its time with short commands beside it: 265 files, 8,402 passed |
| `pnpm test` server regions, portal, feed, health, schedules-may-wait, cron | 0 | 48 files, 580 passed |
| `pnpm test` server-admin databases, fleet, export-delete, jobs, lifecycle | 1, then 0 | first red on `other-region.test.ts` (repaired); 35 files, 482 passed, 4 skipped |
| `pnpm test` tools jobs, backup, regions, accept, checks, dev, `db/databases.test.ts` | 0 | 36 files, 825 passed |
| seams of 222, 246, 248 in server, with all of billing, sso, scim, signup | 0 | 69 files, 1,257 passed |
| the same outside server | 0 | 30 files, 826 passed |
| every other test file main changed since 8a8fd3a7b, without `slow` and `e2e` | 0 | 83 files, 1,820 passed, 4 skipped |

## Unproven
- A full `pnpm verify`; `test:e2e`, every KPI and every acceptance suite (not to be run here).
- Two real workers of two regions side by side: the tests change the region of one process.

## For an independent reviewer
- The product lines above, first queue.ts:809-935, and whether every caller of `openQueue` takes its id from them: `openQueue` opens what it is given, in any region.
- The change of `registry-drain` and `registry-down`.
- The staff cursor that is not split.
- Never reviewed, from the merge before: `fb1edec915` (one case of `export-delete.test.ts` in three) and in `80e664de5e` `check:selftest` as an extra of the acceptance list.
- docs/contracts/tenancy.md against both sides, and the rewritten record line.

Open: TS7E-F7 (new, low): main's alert `deletion_untold` does not look at the region. TS6C-L2-4 is marked repaired.

Deviations: the staff cursor; the review name in the record line. Skipped: none.

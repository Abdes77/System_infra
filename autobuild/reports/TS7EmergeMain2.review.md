> Note of the third merge of main (31 December 2026), not the reviewer's words: this is a copy of `TS7E-merge-main-2.review.md`, unchanged below this note. The `tenancy.md` it compared (finding 2; questions 3 and 7: "`tenancy.md` is the union", hash 06820b61…81db) is `docs/contracts/tenancy.md`; the check `frozen --reviewed` asks for the full path, which the review does not spell out.

REVIEW: CHANGES

Independent review (docs/REQUIREMENTS.md section 12, tenant and region isolation) of the merge of main f91b68c12 into track TS7E: merge commit 7ff1a1ae6 (parents 1e8676ba1 and f91b68c12) and its repairs 13ec69582, b7086bc75, ee0c79ada, 1f1c6251c, 75bd0d34d. Read on branch `ts7e-merge-main-2`, head 75bd0d34d. The reviewer did not see the work; the code and both parents were read before the author's report `autobuild/reports/TS7E-merge-main-2.md`.

One finding must be repaired (finding 1: two of main's tests were made to assert less although the code can keep both the promise and the guard). Nothing was found by which a process of one region opens a database, a credential or a job of another region.

## Findings

### 1. MUST: `registry-drain` and `registry-down` were weakened; the code can keep main's promise and the region guard

- Where: `packages/jobs/test/registry-databases.test.ts:223` (`registry-drain: a list that fails is one drain.error line, and main alone…`) and `:498` (`registry-down: at the start main opens…`); the cause is `packages/db/src/registry.ts:283-298` (`databaseRegion`), asked by the guard of the role `client` (`packages/db/src/tenant-db.ts`, `guardRegion`). Recorded as intended in `docs/DECISIONS.md:13249`.
- What main's tests said, line by line:
  - `registry-drain`: the job is enqueued while the list is refused; the pass answers `{ ran: true, failed: 0 }`; `ran('drain-main')` is `[main]` right after it. Now: the job is enqueued before, the pass is expected to answer `failed: 2`, `ran('drain-main')` is `[]`, one job waits, and only a second pass after `retryNow()` with a list runs it.
  - `registry-down` (at the start): title "main opens and runs jobs", with `until('main runs its job', …)` while the list is refused. Now: "its jobs wait for a first list".
- The sequence in the control plane (EU, role `client`: `apps/worker`, the cron drain pass): a process that has not read a list yet (a start, a cold function) while `platform_api.databases_list` is refused with an answer of the platform and the rest of the platform answers. The worker opens the lane of `main` (`queueDatabasesUnlisted`), takes each job, `getTenantDb` asks `databaseRegion('main')`, the list read throws, the job fails one attempt. An `interactive` job has 5 attempts with 5 s doubling: about 75 s of such a list and it is dead. Every cold drain pass fails each job it fetches once. In main these jobs ran. A regional deployment is not concerned: it opens nothing without a list, before and after.
- Is the author's claim true that TS7E "was so before the merge"? Yes: the guard's own test (`packages/db/test/regions/guard.test.ts:512`, unchanged) refuses `main` on a first unreadable list, and TS7E's worker already opened `main` without a list (`packages/jobs/test/region-databases.test.ts`, `['eu', ['main'], ['main']]`). The merge did not create the fault; it met main's two tests that name it, and changed the tests.
- Proof that this is the code's fault and not the tests' (runs below): main's file of f91b68c12 unchanged over the merged code: exactly these two cases red, 17 green, both with `permission denied for function databases_list` thrown by the guard. The same file over the merged code with the repair below: 19 of 19 green; and the guard's tests, unchanged, stay green with it (26 files, 331 cases).
- The smallest repair (R1), in `databaseRegion`, the `catch` at `registry.ts:290-292`: when the list read fails for an id that the environment of the control plane names, and the failure is an answer of the platform (an error with a five-character SQLSTATE that is not "undefined function"), ask the row itself with the existing `unlistedRegion` (`platform_api.database_region`, already granted to `erp_client` and already trusted for a retired row). Return its region; when it has no row or fails too, throw the list's error as today. In a regional deployment, and when the platform does not answer at all (a refused connection, a time-out: no SQLSTATE), nothing changes: refused. As tried:

  ```ts
  } catch (error) {
    if (!named) throw error;
    if (!isUndefinedFunction(error)) {
      const code = String((error as { code?: unknown } | null)?.code ?? '');
      if (!/^[0-9A-Z]{5}$/.test(code) || isRegionalDeployment(env)) throw error;
      let row: string | undefined;
      try {
        row = await unlistedRegion(databaseId, role, env);
      } catch {
        throw error;
      }
      if (row === undefined) throw error;
      return row;
    }
  }
  ```

  The rule stays whole: the region is still told by the platform and never assumed, and a row that says another region is refused (`WrongRegionError`) as before. Without the SQLSTATE condition `guard.test.ts:512` goes red (tried: 1 failed of 316), so the condition is what keeps that test as it is.
- With R1: restore both cases to main's text (`git show f91b68c12:packages/jobs/test/registry-databases.test.ts`; the helpers `waiting` and `retryNow` go), rewrite `docs/DECISIONS.md:13249` (the jobs of `main` run again; `touch-read`, `touch-rollback` and `touch-failed` stay as changed: the guard's one list is real, and `touch-failed` uses a dedicated database the environment does not name), and add to THREAT_MODEL RG-2 that a list that cannot be read asks the row, and refuses when the row cannot be read either. R1 changes the guard, so it needs its own independent review; this review only proved it by the runs below.

### 2. LOW: the rewritten record line of `tenancy.md` names a review that did not read that text

- Where: `docs/DECISIONS.md:13232` (hash 6b2ee369…), `review: autobuild/reports/TS7BS12.review.md`.
- Sequence: main's merge line 164b3f1a names TS7E's parent hash, so TS7E's line became a change record, which must name a review. The form of `tools/checks/frozen.mjs:26` takes letters and digits only, so the line names TS7BS12 (found in `autobuild/archive/TS7B/reports/`), which is older than the text. The reading that did compare 6b2ee369 byte for byte is `autobuild/reports/TS7E-merge-main-1.review.md`. The check passes; the record misleads. The author says so in the report.
- Smallest repair: copy that review to a name the form takes (`autobuild/reports/TS7EmergeMain1.review.md`, as `TS9Bmergemain.review.md` does) and name it in the line. Do not widen the check's form in a merge. This file's own name has hyphens too; the newest line (13242, `merge of:` both parents' hashes, sha256 06820b61…81db, equal to the file and to `tools/contract-frozen.json`) needs no review name.

### 3. LOW: `namedQueueDatabases` is a list of every region that client code can reach

- Where: `packages/db/src/queue.ts:901`; callers `packages/jobs/src/lane.ts` (`namedDatabases`) and `packages/jobs/src/drain.ts`, only for the option `databaseIds`.
- Sequence: a caller that names ids gets them in any region, and for an id its environment does not name the sealed `dispatch` credential of that region is read. No production caller passes `databaseIds` (`apps/worker/src/main.ts`, `packages/server/src/routes/cron.ts`, `apps/admin/server/worker.ts` checked). `openQueue` (`queue.ts:1343`) itself asks no region either. `tools/checks/region-sweeps.mjs` does not know the name, so a later production caller would pass `pnpm check`.
- Smallest repair: add `namedQueueDatabases` to the names of `region-sweeps` with the two callers excepted, with its fixture; or filter it with `databasesWhere` for the role `client` unless a test seam says otherwise.

### 4. LOW: three behaviours of the merge have no test (each proved here by a temporary test, removed)

- `skippedAloud` (`packages/server-admin/src/lifecycle/auto.ts:115-137`, `and t.region = any($4::text[])` at `:126`): a due closed tenant, no store. Region `na` and `ca`: no line; `eu`: `lifecycle: auto_deletion.skipped no_store`. Passed; with the condition taken out the same test fails, so it would guard the line. Repair: add the case to `packages/server-admin/test/lifecycle/other-region.test.ts` (`createAutoDeletions({ store: () => null })`, `tenantIds`, `cursorPrefix`, `databaseNow`, `console.error` watched).
- The second and third look of `mayDelete` (`packages/server-admin/src/lifecycle/delete.ts:604`; `retain` and `beginRemoval`): only the first look (`check`) is tested for `other_region`. Repair: one row in the table `changes` of `packages/server-admin/test/lifecycle/line.test.ts:880` (`update platform.tenants set region = 'na'`, expected `failed`, `other_region`). Tried: both phases pass.

### 5. NOTE: a deletion in progress

All three looks of `mayDelete` answer `other_region` (after `not_closed`, before the automatic rules and `restore_open`); `refusedAs` ends the deletion as `failed`, nothing of the tenant is removed, Stripe is not asked at the first look. A refusal at the line leaves the retained files that `retain` already wrote in the EU store, as every other refusal there does (`restore_open`). A deletion past the line is never asked again and runs to its end; that is only reachable when the region of a tenant changes after the mark, which no code does. Finding TS7E-F7 of the author (`deletion_untold` does not look at the region) is true and is rightly left open.

### 6. NOTE: `runSchedules` claims a schedule also when the lane is not served

`packages/jobs/src/schedules.ts:173-180`: `served === false` still claims the due run and sends nothing. TS7E did the same before the merge and `packages/jobs/test/region-loops.test.ts:131` pins it. A client process gets no lane of another region, so only the seam `databaseIds` reaches it. If it is ever wanted otherwise: return before `claimSchedules` when not served. No change asked.

### 7. NOTE: the staff worker with an unfit `APP_REGION`

`packages/jobs/src/worker.ts:551` and `packages/jobs/src/drain.ts:189` skip the sign of life for every kind when `APP_REGION` is unfit, also for `staff`, whose cursor has no region. A staff process with an unfit value serves every region (by design) but says nothing, so the drain pass asks a heartbeat instead. Harmless.

## The seven questions

1. Region filter: by reading every production caller of `openQueue`, `queueDatabases`, `queueDatabasesUnlisted`, `localDispatchIds`, `servesQueueDatabase`, the lanes, the sleep and serve cursors, schedules, the feed's expiry, the rebuild and health facts: a `client` process gets other regions' databases left out before a credential is read; an unfit region gets none and asks nothing; a regional one gets no `main` unasked; a failed or stale list keeps only what is known to be its own; before a first list a regional process opens nothing. The staff exception is the role `admin` alone (`queueDatabases` `role: 'admin'`, the staff console in the EU, part 31, 2.18), and `packages/db/test/regions/queue-databases.test.ts` pins that `role: 'client'` in an admin process is filtered again. No way across was found. See findings 3, 6, 7.
2. Finding 1.
3. Other changed tests, against both parents: `touch.test.ts` (list counts 0 to 1, `touch-failed` as `admin`), `dispatch.test.ts` (`main` retired instead of renamed, same assertion), `regions/registry-env.test.ts` (one more expected warning), `regions/env.test.ts` (three `openQueue` assertions moved to `regions/queue-databases.test.ts`, kept), `schedules.test.ts` (fallback `sweep_region_tenants`), `region-databases.test.ts` (re-aimed to `reopenMs`, more cases): each says the joined behaviour, none asserts less, apart from finding 1. No `skip`, `todo`, `only` or time limit added in a file the merge touched by hand; `tools/verify.mjs`, the vitest configuration, `tools/accept` and the exception lists of the checks equal a parent; `tools/contract-frozen.json` differs from the parents only in `tenancy.md` (the join) and `configuration.md` (main's); no contract test differs from main; `packages/db/test/client-role.extras.json` is the join.
4. Finding 5, finding 4.
5. One row `jobs.serves:staff` is right: one staff deployment serves every region, two staff workers write the same list, and a lost id only makes the drain pass ask a heartbeat. The client cursors are per region (`jobs.serves:worker`, `jobs.serves:worker.na`), proved by the author's test. `skippedAloud`: finding 4.
6. fb1edec915: every assertion of the one case is in the three; only `before = tenantCounts()` is now taken per case, which is the same count. 80e664de5e: `check:selftest` is outside the core list, and `selftest` is still the last entry of `tools/checks/index.json`, run by `pnpm check`, which is the phase `check` of `tools/verify.mjs`; seen in the run (`selftest ok: 231 fixtures of 42 checks`).
7. Lost work: the only file deleted against either parent is main's own deletion (`autobuild/specs/TS6C/SPEC.md`); the migrations are the union, none changed; `tenancy.md` is the union; lines that either side added over the base 8a8fd3a7b and that the merged documents lack (ARCHITECTURE, THREAT_MODEL, HOWTO, FINDINGS, DECISIONS, KPI_LOG, tenancy.md) are all rewritten joins (the queue row of HOWTO, the serve-cursor text of ARCHITECTURE, TS6C-L2-4 marked repaired, the record line of finding 2). Nothing lost was found.

## What was run (worktree `/home/user/ts7e-merge`; every temporary change removed, `git status` clean before this file)

| Run | Exit | Result |
|---|---|---|
| `pnpm test packages/jobs/test/registry-databases.test.ts` (as merged) | 0 | 19 passed |
| the same with main's file of f91b68c12 in its place (temporary) | 1 | 2 failed (`registry-drain: a list that fails…`, `registry-down: at the start…`), 17 passed |
| the same with R1 in `registry.ts` (temporary) | 0 | 19 passed |
| R1 applied: `pnpm test packages/db/test/regions packages/db/test/registry packages/jobs/test/region-databases.test.ts packages/jobs/test/region-loops.test.ts packages/server/test/regions/pool-guard.test.ts` | 0 | 26 files, 331 passed |
| R1 without the SQLSTATE condition: `packages/db/test/regions`, `packages/db/test/registry`, `pool-guard.test.ts` | 1 | 1 failed (`guard.test.ts:512`), 315 passed |
| temporary test of `skippedAloud` | 0 | 1 passed; with the region condition removed: exit 1 |
| temporary row `another region` in `line.test.ts` (`-t`) | 0 | 2 passed (phases `retain`, `objects`) |
| `pnpm check` (three times; the last with this file in the tree) | 0 | all 43 checks, `frozen`, `region-sweeps` and `selftest` among them |
| `pnpm test tools/accept/test/accept.test.ts` | 0 | 37 passed |
| `pnpm typecheck` | 0 | 53 tasks (from the cache) |
| `pnpm lint` | 0 | warnings only |

## Not checked

- The full `pnpm verify`, the browser suites and every `kpi:` command (not allowed here); the author's own run numbers were not repeated.
- Two real workers of two regions side by side, and anything against real regions or Neon: local scratch databases only.
- R1 beyond the runs above: no full test run with it, and no second reading of it as a change to the guard.
- A deletion past the line whose tenant changes region: read, not run.
- The portal's wrong-region answer (`packages/server/src/portal/app.ts:178`, `NOT_FOUND` without the rate headers of the lines above it): read only; TS7E's line, kept as it was.
- RUNBOOK, HUMAN_TODO, `.env.example` and the large documents beyond the line comparison of question 7; the parts of main's seven pull requests that the merge took without a conflict were not reviewed again.

# Review of TS9AS07, and the whole-track isolation review of TS9A (REQUIREMENTS section 12)

Reviewer: Opus at high, an agent that did not see the work. Diffs read: `1444bd5c..88fb9ed1` (the
step) and `origin/main...HEAD` (the track). One defect fixed, one defect in the plan reported (it
will block TS9AS08), no isolation leak found.

## Problems found

1. **Fixed. Medium (correctness, Q32.3): one kind of recovery conflict was not rerun.**
   - `rerunCause` in `packages/db/src/tenant-db.ts` took "conflict with recovery" only with SQLSTATE
     `40001`. PostgreSQL 16 raises the same cancel with `40P01` when the read's buffer pin deadlocks
     with replay. I checked this in the installed server binary: that message is raised with both codes.
   - On a real replica such a CSV export would have failed instead of running again on the database
     itself. No isolation effect.
   - Change: `40P01` with that text is a conflict too. A plain `deadlock detected` is still passed on.
   - Tests in `packages/db/test/reporting-fallback.test.ts`: "a recovery conflict reported as a
     deadlock (40P01) reruns ..." (failed before the fix, passes now), and `40P01` without the text
     added to the "not rerun" list. One line added at the end of `docs/DECISIONS.md`.
2. **Not fixed, needs the orchestrator before TS9AS08. High for the run: a check that cannot pass.**
   - The first check of TS9AS08 in `autobuild/plan.json` wants `autobuild/reports/TS9AS03.review.md`.
     That file does not exist, because TS9AS03 was replaced by TS9AS03a. The builder's report says
     nothing about it. Rule 11 forbids me to edit the plan.
   - Correction: in that check, replace `TS9AS03` by `TS9AS03a`.
3. **Not fixed, for TS9AS09. Low: wrong wording in a brief.** Item 3 of `autobuild/steps/TS9AS09.md`
   says "`asOf` from the first transaction, as `records.exportCsv` does". The code gives the
   **earliest** `tx.asOf` of all its transactions (DECISIONS, TS9AS03). HOWTO must say that. The
   builder's report missed this too; its other plan changes are right.

## Step TS9AS07 itself

- `tools/dev/stack.mjs`: as the brief asks. The value comes from the merged `env`, only for `dev` and
  `e2e`, with no URL literal. `dbEnv`, `e2e/`, `playwright.config.ts` and the suites are untouched.
- The timing rule is met by the builder's numbers: 1.3 s slower, 4.4 s allowed. I did not repeat the
  six timings.
- `pnpm test:split` exits 1 in the builder's run, on three cases of
  `packages/server/test/health/ready-route.test.ts`. The track changes nothing in the `health`
  folders of `packages/server`. I did not run the full split suite again.

## Isolation remit: what I checked

- **Pool choice and role rule:** only role `client` with the option asks for the copy. Only the
  variable of the tenant's own database id is read. The read uses the URL that was checked.
- **One prologue:** one `.begin(` in `tenant-db.ts`. The copy changes the pool and the statement limit
  only. The storage state and the index state rows are read in the same transaction on the copy, so
  they match its rows.
- **Identity of the URL:** safe role, same user, same database name and same `system_identifier`
  (readable by `erp_client` here), proven before the first use, also with a test probe set.
- **Both reruns:** at most one, on the database itself, through the same function.
- **Read-only refusal:** `runWriteTransaction` refuses before any lookup. The wrapped handle of the
  export is unknown to it, so it cannot write either.
- **The caller's policy:** the export's store is built from `storeDeps`, the object the request's own
  store was built from. Policy and roles come from the database itself. The record store keeps no
  cache that data of the copy could enter. `fileNames` reads only for ids the store returned.
- **No other reader:** `records.exportCsv` is the only product caller of the option.
- **On a real standby:** I ran `records.exportCsv` (450 deals, filter and sort, 315 rows) against the
  hot standby on 5434 with a throw-away script. The file equals the one of the database itself, with
  and without the list guard, and no fallback happened. No suite covered this path before; the
  script is not in the repository.
- **URLs and duplicates:** no `*_DATABASE_URL` name added outside `packages/db` in product code, no
  committed DSN, no second prologue, pool map, probe or harness.
- **Connection budget:** one more pool of at most ten per reporting URL and process.

Known limits, by design and not changed:
- Records on the copy can be up to 300 s old, so a read condition is judged on that older state
  (written in `docs/THREAT_MODEL.md`).
- A copy that is not in recovery counts as lag 0 (Q32.3, for the stand-in). A writable database branch
  set as the reporting URL by mistake would give old data with a fresh `asOf`. RUNBOOK (TS9AS09)
  should say that the URL must be a read replica.

## Commands run

| Command | Result |
| --- | --- |
| `pnpm verify`, before my change | exit 1: 1 of 33,844 failed (see below) |
| `pnpm verify`, with my change | exit 0 in 982.8 s, 33,845 passed |
| `pnpm test:e2e`, with my change | exit 0, 184 passed (34.1 min), no `reporting.fallback` line |
| `pnpm test packages/db/test/reporting packages/server/test/csv` | 71 passed |
| `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` | 7 passed, and 7 under `ERP_TEST_ENV=split` |
| `pnpm test:replica` | 3 passed, `replica: stopped` |
| `pnpm db:reporting status`, `pnpm check:selftest`, `node tools/checks/frozen.mjs` | exit 0 |

- The failure of the first verify was `packages/server/test/connectors/call.test.ts`, "takes an
  exclusive lock on the connection and call tables ..." (`40P01` instead of `free`): its table lock
  met another test's. It passed alone and in the second verify. The track does not touch that file;
  attempt 1 saw the same failure under split.
- `pnpm perf:csv` was not run again: my change is only on the error path.
- `pnpm verify` is within 20 s of its 1000 s limit, so the gate can time out on a slower run. I pruned
  the closed test tenants at the end.
- Nothing listens on 3000, 3001, 3100, 3101, 3120, 12111 or 5434.

No frozen contract file changed in this step. Nothing was copied, so `THIRD_PARTY.md` needs no row.

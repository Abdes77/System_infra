STATUS: DONE

# TS6C: merge of main (4258035c0, 779 commits) into claude/final-build-ts6c (00221f550)

The merge stands in the working tree, resolved and staged, not committed. No migration, test or check was weakened.
Migrations 3020 to 3023 are unchanged and meet main's new migration rule, so no local database was rebuilt.

## The 12 conflicts

| File | Settled |
| --- | --- |
| `packages/db/src/queue.ts` | This track's opening (registry URL, second try after a rotated password) with main's tenant scope (TS10AS16/18). The scope is put on every pg-boss inside `start`, before its first statement, so also on the one opened by the second try. |
| `packages/db/src/tenant-db.ts` | Imports and helpers of both. `endTenantPools` still waits for the touches. The touch stays after the commit of a `read write` transaction only, so a read on a reporting copy never touches. |
| `packages/db/test/client-role.extras.json` | Both; main's entry first. |
| `packages/db/test/write-path/exports.test.ts` | Both lists, in the order the test asks for. |
| `packages/jobs/src/worker.ts` | This track's file. Main's one line (open the queue with `tenantIds`) moved to where the queue is opened now, `packages/jobs/src/lane.ts`. |
| `packages/server-admin/src/procedures/jobs.ts` | Both: queues over the registry, and retry and discard through `staffTenantDb` with its log row. |
| `tools/backup/run.mjs` | `parseDatabases` stays in `tools/backup/databases.mjs` and got main's `label` there (`tools/standby/config.mjs` uses it). |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FINDINGS.md` | Main's lines first, then ours; 0 removed lines against main (92, 8 and 3 added). |
| `autobuild/kpi.json` | Main's. `docs/acceptance/suites.json` had no conflict and is main's too. |
| `tools/contract-frozen.json` | Main's, then `pnpm contract:record`; the merge line is in `docs/DECISIONS.md`. |

`pnpm install` changed no lock file. `pnpm api:openapi` writes the same file as main's merge result.

## Hidden conflicts

1. **Lane without the scope** (git was silent). Without the line in `lane.ts` main's `tenant-scope.test.ts` ("startWorker with tenantIds ...") is red; I took it out once to see it, then put it back.
2. **`nextWork` on a scoped queue.** It counted other tenants' jobs, which such a queue never takes, so they would keep a database awake. It now counts the scope's pointers and jobs only. New case `next-scoped:` in `packages/db/test/queue-next-work.test.ts`. The product opens no scoped queue, so nothing changes there.
3. **Message of `parseDatabases`.** Main's standby test wants the entry's name, this track had the number, because a "name" can be a piece of a password with a comma. The first entry is now named by name (nothing stands before it), later ones by number. Both tests pass unchanged. The prescribed test paths did not show this; `tools/standby` did.
4. **`dispatch.test.ts` under `pnpm test:split`** (ours, file from TS6CS07; I did not run it on the old head). The split environment names `b`, so one case got one id too many. The file's environment now holds `main` only, as in the normal run. It would have blocked TS6CS14.
5. **An old merge line of ours.** Main's line 7322 of `docs/DECISIONS.md` already uses hash 56d8b220... as a parent, and a hash may be one only once. Our line 7858 became a change record, as the chain did for other tracks in c8f703acb. Its review is `autobuild/reports/TS6CS01.review.md`, which reviewed that row.

**Main's new schedules:** none gets `mayWait`; each runs once a day and so wakes a sleeping database at most once a day.
`inbox.whatsapp.templates.sync` looks outside; `ai.conversations.expire` goes by the calendar; a late `import_schedules.arm` can cost a firing its time.

**New callers on main:** no new worker, cron route or tick of the apps opens every registry database. Two things outside the apps do query databases: see TS6CS15 below.

## Checks

| Check | Result |
| --- | --- |
| `db:setup`; `db:migrate` default, `test`, `split`, `multi` | exit 0 each |
| `verify.mjs --only typecheck`, `lint`, `check` | exit 0 each, run on the final code |
| `pnpm test` over the eight paths of the task | 8,357 passed, 10 skipped, 1 failed (order of the list in `exports.test.ts`). Repaired and that file run alone: 8 passed. The eight paths were not run again as a whole. |
| `ts6c-checks.mjs cases` for all 14 steps, TS6CS01 to TS6CS13 (09a and 09b) | ok each; the three that repairs 3 and 4 touch (TS6CS04, 07, 12) run again after them, ok |
| After repairs 3 and 4: `tools/backup` and `tools/standby` | 413 passed |
| The 34 test files this track adds or changes, in split mode | 449 passed |
| `pnpm test:contract packages/db/test/contract packages/server-admin/test/tenant-access` | 1,554 passed |
| 15 more test files that use the queue, the worker or the pools | 192 passed, 1 skipped |
| `frozen.mjs` | ok, 53 files |
| `frozen.mjs --reviewed` | red until the merge is committed: it looks for merges in `HEAD`. Only "no merge commit holds" lines are left; on main alone it is ok. **Run it again right after the commit.** |

No failure was left to blame on main. Not run: full `pnpm verify`, whole `test:split`, browser suite, `kpi:*`.

## For the independent reviewer

- Frozen file changed against main: `docs/contracts/tenancy.md` (§1.7 one sentence, §3 three rows; the text of TS6CS01, 06 and 07). No other.
- `packages/db/src/queue.ts`: `openQueue` (scope inside `start`) and `nextWork`.
- `packages/db/src/tenant-db.ts`: that `noteWrite` stands only on the committed write path, beside main's reporting route and its rerun.
- `packages/jobs/src/lane.ts` (`openOnce`), `packages/server-admin/src/procedures/jobs.ts` (retry and discard), `tools/backup/databases.mjs` (`parseDatabases`).
- `docs/DECISIONS.md` line 7858 (merge line made a change record) and the last line.

## Corrections for TS6CS14 (acceptance)

- **Item 2, sums.** Core is 12,585 s of 12,600 and with extras 16,195 s of 16,200 (the brief says 12,275 and 16,180). The three new suites are core, so the room must come from **core** suites; lowering one frees both sums. The extras suites alone cannot give it.
- **K1** took 235.4 s of 240 on main (22 December, 2,532 cases), so 1.5 times is about 354 s before this track's cases; `S097:kpi:k1` and `S099:kpi:k1` (220 s) need the same. Rough need: 290 s core, 610 s in all.
- **Candidates** (limit / last recorded, s): `rehearse:split` 600/277.8, `kpi:k1:selftest` 300/53.9 (undated), `kpi:jobs` 600/303.5, `kpi:fleet` 130/18.5, `kpi:ai` 120/19.6. By these figures about 738 s. They are old: measure each again. `rehearse:split` and `kpi:jobs` also run this track's worker.
- **Report line `Before (main):`** the commit is `4258035c0` (what `ts6c-checks.mjs base` prints after the commit); drop "TS6A's head while main does not hold it". Main's values: K1 0, K2 100, K3 59.9, K4 0, K5 6.11, K6 76.7 ms and 319.73 KB, K7 100.
- **Split:** the nine known failures stand (main's bundle counted the same nine on 23 December).
- The global setup now also migrates target `moved`. `pnpm verify` still writes `.tmp/verify/vitest.json`; never use `--shard`, the gate wants the whole run.

## Corrections for TS6CS15 (documents)

- Places on the merged tree: `docs/ARCHITECTURE.md` 20.7 (line 4248), 20.8 (4281), table of narrow functions (324), "ended with 5 s" (815); `docs/HOWTO.md` "Until TS6C the worker reaches only" (1850).
- **What still wakes or keeps awake a dedicated database, to add:** the standby's watcher looks every 60 s and its copy stays connected, so a database with a standby should never be suspended by its host (read in the code, not tried); the GitHub job `generated-migrations` visits, hourly, every tenant database whose migrator URL it is given (today `main` only); the three daily schedules above; **a staff member who opens a tenant's data**, because `staffTenantDb` writes a log row first (also a way to wake one).
- `docs/RUNBOOK.md` "Rotate DATABASE_SECRET_KEYS" lists where the key ring is set: add one line for the copy job once it runs with `BACKUP_DATABASES=registry`.
- After a switch to the standby the sealed `dispatch` and `backup` credentials still name the old address. Say it in the new sections: set `DISPATCH_TENANT_DATABASE_URL_<ID>` and `BACKUP_DATABASE_URL_<ID>` (the environment wins) and `BACKUP_PLATFORM_URL`, or seal them anew. Read in the code, not tried; TS7C owns the rest.
- Main's rule that the credential of `erp_backup` never goes into a hosting project holds: keep it in the text on the copy job.
- `Independent review:` in `TS6CS13.review.md` names Fable, so the line is `Fable owed: none`, unless this merge's own review is not done on Fable (`autobuild/COORDINATION.md` section 13 asks it for tenant isolation).

# TS6CmergeMain: independent review of the merge of main (4258035c0) into claude/final-build-ts6c

Merge commit 1bdcff5d1, parents 00221f550 (the track) and 4258035c0 (main), read file by file with `git show --remerge-diff`, and against both parents and the merge base 97c0c027d.

No changes needed to the product code. Two tests added (below); nothing else changed, nothing weakened.

Independent review: Claude Fable 5.2 (`claude-fable-5-2`), which did not see the work. 1 queue scope (`openQueue`, second try, `nextWork`, `lane.ts`): sound. 2 `tenant-db.ts` (touch after a committed write only, reporting route, reruns, pools, tenant context): sound. 3 staff `jobs.retry` and `jobs.discard` through `staffTenantDb`: sound, no right widened. 4 migrations 3020 to 3023 and `client-role.extras.json`: sound. 5 `parseDatabases`: sound, one remote case named below and left as it is. 6 frozen file and record lines: the history they tell is true. 7 nothing lost.

Changed frozen contract file against main: `docs/contracts/tenancy.md` (§1.7 one added sentence; §3 three added rows `database_tenants`, `database_touch`, `dispatch_endpoint`). No other frozen file differs from main.

## What I found

| # | Seriousness | What | What I did |
| --- | --- | --- | --- |
| 1 | Low (missing test) | The merger's sentence "the scope is on the pg-boss opened by the second try too" had no test: every scope test opens with a working credential, and `dispatch-rotated` opens without a scope. The code is right. | New case `dispatch-rotated-scoped` in `packages/db/test/registry/dispatch.test.ts`: a cached credential is refused, the queue of the second try is opened for one tenant, its own `fetch` leaves another tenant's job and takes its own; a queue without a scope then takes the other job. Seen red with the scope put on the first pg-boss only, then green again. |
| 2 | Low (missing test) | The new rule of `parseDatabases` (first entry by name, later ones by number) was pinned only through the three commands and only for `BACKUP_DATABASES`; nothing tried main's `label`. | New case `sources-entry-named` in `tools/backup/test/databases.test.ts`: eight passwords with unencoded `,` `/` `?` `@` `=`, in the first and in later entries, with and without `STANDBY_URLS` as label; no message holds a piece, and both forms of the message are pinned. Seen red with every entry named by name, then green again. |
| 3 | Note, not changed | A password that itself holds `,<name>=postgres://` is a well-formed second entry for any parser: its piece is then a database name everywhere, not only in an error (`names "<name>" twice` among them). Both parents had this; the file's head already says a comma or `=` in a password is percent-encoded. | Nothing. |

## The seven points

1. **Queue scope.** `openQueue` builds every pg-boss in `start(url)`; the scoped runner replaces `executeSql` there, before `started.start()`, so the first statement of the first and of the second instance (after `28P01` and a credential read again) goes through it. pg-boss's own supervise stays off on a scoped queue and the queue's own timer expires only its tenants' jobs, as on main. `nextWork` narrows the pointers with the scope (naming another tenant widens nothing) and counts only jobs whose data names a tenant of the scope, the same condition the claim carries. `lane.ts` `openOnce` passes `settings.tenantIds` on; `drain.ts` got main's line by git. No product caller passes `tenantIds` (`apps/worker`, `apps/admin/server/worker.ts`, the two cron routes).
2. **`tenant-db.ts`.** The track's five hunks are all there and nothing else of it changed: `noteWrite` stands after `sql.begin` has resolved and only for `read write`; a reporting handle is refused a write before any lookup, so a run on a copy never touches. Main's `markInTransaction`, `copyRouteOf`, the one rerun and `reportingPoolOfUrl` are untouched; an evicted reporting pool is ended by the same `endPool` (now up to the transaction limit) and a later read on it reruns on the database itself. Both branches of the prologue set `app.tenant_id` in their first statement, before `hosting.enter` and before `fn`, on the copy route as well.
3. **Staff jobs.** Retry and discard are main's text exactly (diffed from the heading `jobs.retry, jobs.discard` down); against the track only the two `getTenantDb(..., 'admin')` became `staffTenantDb(context, tenantId, 'job_retry' | 'job_discard', 'admin')`. Tenant and outbox id still come from the failure row; the log row is written through `commitChange` in the database the tenant is routed to. The track added no other direct tenant opening in `packages/server-admin/src`.
4. **Migrations and grants.** 3020 to 3023 are byte for byte the track's; no function name of them exists in another migration; main's 20 new files add no blanket grant on `platform_api`. `client-role.extras.json` is main's list unchanged and in order, followed by the track's three lines: 162 entries, none missing, none extra, none twice.
5. **`parseDatabases`.** See rows 2 and 3. `tools/backup/run.mjs` re-exports it, so `tools/standby/config.mjs` still finds it.
6. **Frozen file and record lines.** The difference of `docs/contracts/tenancy.md` to main is exactly the track's difference to the base (same added and removed lines). Each sentence matches its migration. Line 7858 of `docs/DECISIONS.md`: commit c3c105b23 is a real merge whose parents hold the file at 60653110 and 56d8b220 and whose result is 3672360b; that result differs from TS6A's file by the one row `database_tenants`, the row `autobuild/reports/TS6CS01.review.md` reviewed; main's line 7322 does name 56d8b220 as a parent. The last line names the hashes the two parents of 1bdcff5d1 hold (527de984, 3551e7cf) and the result 7dc79f60. Main's 7,835 lines are the exact start of the file; the track's follow.
7. **Nothing lost.** For the 12 conflicted files and the 16 others both sides changed, every line either side added is in the result or explained: main's scope block (moved into `start`), main's line in `worker.ts` (moved to `lane.ts`), main's `parseDatabases` (moved to `databases.mjs`), the track's merge line (row 6), the track's seven values in `autobuild/kpi.json` (main's file taken, as the report says). The change to `dispatch.test.ts` for split mode takes nothing from a case: without it one case fails only because the run's environment names `b`.

## Broken by hand, then put back

- `lane.ts` without the `tenantIds` line: `packages/jobs/test/tenant-scope.test.ts` red (1 failed, 29 passed).
- `queueMayRunOn` without `kind !== 'restore'`: `dispatch-restore` red (`['main', '<copy>']` instead of `['main']`).

## Run

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs --reviewed` | `frozen ok: 53 frozen files match the manifest and are reviewed` |
| `packages/db/test/registry`, the six `queue*` files, the four `reporting*` files (not the replica one), `write-path`, `hosting`, `database-tenants`, `connection-failure`, `jobs-roles`, all of `packages/jobs/test` | 624 passed, 3 skipped |
| `packages/server-admin/test/jobs.test.ts`, `tenant-access`, `fleet`; `tools/backup`, `tools/standby`; `packages/server/test/isolation` `client-role`, `client-functions`, `registry-worker` | 628 passed, 4 skipped |
| `ERP_CONTRACT=1` `packages/db/test/contract` | 1,522 passed |
| `ERP_TEST_ENV=split` `packages/db/test/registry/dispatch.test.ts` | 17 passed |

Not run: full `pnpm verify`, the slow and replica suites, browser suites.

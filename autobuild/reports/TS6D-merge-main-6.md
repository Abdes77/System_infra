STATUS: DONE

Merge of `origin/main` 18e051dd6d into the track at dfbf04024f, prepared in a separate worktree on branch `ts6d-merge-6`.
It was resolved by reading, reviewed by reading (`TS6D-merge-main-6.review.md`: no MUST for this merge) and then checked on the track's own tree
on 30 December 2026: "Checks on the merge". **A full `pnpm verify` did not run on the merge alone.**
The merge base is main 5067f0a71 (merge 5); main brings 729 commits, among them the regions of TS7B, the refunds a deletion waits
for (TWS9-F1), shared screens (TAS5), TS9C, TVSP2 and TIMPV. TS6B is not in it: no other name for `databases.read`, `databases.move` or
`moves.*` came, and both sides' permissions stand.

## Conflicts

All 32 are resolved. No side was dropped.

| File | Resolved |
| --- | --- |
| `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `docs/DECISIONS.md` | both sides; in `DECISIONS.md` main's sections first, this track's last |
| `docs/ARCHITECTURE.md` | both sides, our paragraph first: it belongs to the section before main's "The region guard" |
| `autobuild/kpi.json` | main's |
| `tools/contract-frozen.json` | main's, then `pnpm contract:record` |
| `api-contract-admin/src/{contract,index,roles}.ts` and its test, `server-admin/src/{audit,tenant-access}.ts`, `procedures/index.ts` | `moves` and `payments`, the three owner-only names, `move` and `payments_read`/`payments_write` |
| `staff-roles.test.ts`, `tools/seed/platform.test.ts`, `write-path/exports.test.ts`, `client-functions.test.ts`, `billing-stage/matrix.test.ts`, `i18n.test.ts`, `i18n/src/init.ts` | both sides' entries |
| `i18n/locales/{en,ar-XB}.json`, `server/src/emails/locales/en.json` | both; `pnpm i18n:test-language` wrote `ar-XB.json` again |
| `jobs/src/run.ts` | see "Jobs of a closed workspace" |
| `server-admin/src/lifecycle/delete.ts` | main's `refusedIn`, then our `hasOpenMove`, under the lock; the header says both waits |
| `server-admin/src/lifecycle/export.ts`, `export-delete/object-order.test.ts` | the tenant's row with region and database id |
| `server/src/auth/instance.ts` | our `noted` on both hooks of an acceptance (main notes the first one the same way), main's comment |
| `reporting.replica.test.ts`, `webhooks-closing.test.ts`, `accounts.test.ts`, `tools/db/prune-test-tenants.mjs` | both sides' imports and options (`loadDelete`, `among`) |

No migration was renumbered: 3030 is free in main. `pnpm-lock.yaml` is main's; `pnpm install --frozen-lockfile` passed.

## Silent merges corrected

- **A deletion that waits for refunds.** Main sends a deletion back from its line to `retain`, `queued`, until staff end the refund. This
  track counted every deletion past `check` as begun, so `staffTenantDb` would have refused `payments.refunds.open` and `.cancel`,
  `lifecycle.cancel` would have been refused, and the deletion would have waited for ever. `deletionBegunSql` is now false for
  one that waits for refunds and is not past its line; for a move nothing changed. New case in `lifecycle/refunds.test.ts`.
- **The cleanup of a deletion ended while it waits** (`pastCheckSql`): `cancelOperation`, the hourly part and `lifecycle.setRetention` leave a lease
  for one past `check`, so that the tick removes an unfinished retained file.
- **Jobs of a closed workspace.** Jobs that `settles` now run for a closed tenant. A deletion shuts its database with the state of a move's
  window, so such a job would have come back every 30 s without an end. `overtaken` is asked before the wait; a busy
  tenant still waits first, as in main.
- **The notice of a move and the regions** (`hosting/notice-sweep.ts`): `perDeployment`, a cursor per region, and a move whose tenant another
  region serves is passed by (`WrongRegionError`), neither logged nor counted as failed. `regions/loops.test.ts` has the job in its list and one new
  case.

Looked at, nothing to correct: `tenant-db.ts`, `registry.ts`, `reporting.ts` (`reportingCopySees` now passes the region guard, which needs the
client's platform URL; the runner already asks for it), `purge.ts`, `kept-tables.ts` (its sums hold across a move), `rebuild.ts`,
`schedules.ts`, `lane.ts`, `drain.ts`, `dead.ts`, `restore/engine.ts`, `lifecycle/{auto,alert-rules}.ts`, `routes/{sso,handoff}.ts`,
`tenant-payments/events.ts`, `share/store.ts`. The triggers of 3111 and 3114 (region and id of a database are fixed) do not meet
our tests, which change those rows in replica mode. For the files both sides changed, every line each side added is in the merged file or is
part of a resolution above.

## New tables

| Table | Policy |
| --- | --- |
| `shared_screens` | `append` by `created_at`, `sent_at`, `revoked_at`; open while `queued` or while it holds addresses; 100 rows a batch, and `pageRows` 100 in `tenant-tables.ts`, because the policy test compares the two |
| `shared_screen_opens` | `append` by `opened_at` |

## Record lines

- A merge line for `docs/contracts/tenancy.md` (f5ad1ef3…, of 3a0356db… and 14235770…). The old merge line of 3a0356db… is a change line now, with
  `TS6DS01b.review.md`: a line of main names 3c7bd473… as a parent too, and a hash can be a merge parent once.
- Seven lines `TS6D merge of 18e051dd6: …` at the end of `docs/DECISIONS.md`.

## Open, for a decision

- **A move to another region.** Built rule: refused only when the tenant has stored files. With main's regions, a tenant without files that moves
  from `eu` to a database `na` serves is unreachable afterwards (its address is on the EU's project), staff can neither delete, export nor
  restore it (`other_region`), and the command cannot rebuild its queue (`rebuild_failed`). North America is closed and no such database
  exists. Not changed here: Q30.58 and three test files say the opposite. TS6DS14 should decide it; part 31, 2.31 (TS7F) brings the hook.
- Still open from review 5: a job `@settle` of a tenant whose deletion failed past its line comes back every 30 s (TS6DS14).

## Checks on the merge

On 1e66515e8a (the merge with the repair of its review), one after the other, 03:10 to 03:55 UTC:

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | 0 | 8 migrations of main applied to `erp_dev` |
| `pnpm lint` | 0 | 0 errors, 60 warnings |
| `pnpm typecheck` | 0 | 57 packages |
| `pnpm check` | 0 | 46 checks, 257 fixtures of the self-test |
| `frozen.mjs --reviewed` | 0 | 54 frozen files match and are reviewed |
| g1: `packages/jobs/test`, `packages/db/test/{copy,write-path,migrate,hosting,regions,platform,registry,contract}`, `snapshot`, `tenant-tables` | **1** | 23 failed, 3,407 passed, 3 skipped: reds 1 and 2 |
| g2: `packages/server-admin/test/{lifecycle,export-delete,tenant-access,gate,restore,experiments}`, `moves`, `coverage`, `payments-cancel`, `packages/api-contract-admin`, `tools/{seed,db}` | 0 | 2,278 passed |
| g3: `packages/server/test/{hosting,regions,tenant-payments,auth,sso,scim,network,limits,jobs,share,email,billing-stage,assistant,isolation,workflows,background}`, `webhooks-closing`, `packages/i18n` | **1** | 1 failed, 9,862 passed, 2 skipped: red 3 |
| g4: `tools/checks`, `tools/test` | 0 | 863 passed |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 4,666 cases, 157 of 157 tenant tables |
| `pnpm kpi:k2 --gate` | 0 | 100%, 24,545 cases |
| `pnpm test:replica` | 0 | 11 passed |

### The three reds

No product code changed; both repairs are in test files.

1. **`packages/db/test/copy/switch.test.ts`, 22 cases, `WrongRegionError`: the set-up was outdated.** One case put the target `b` into `ca` in the deployment of
   `eu`. Main's client role refuses such a database, and a process keeps a database's region for good (the trigger `databases_region_fixed`), so
   every later case that reads or writes on `b` failed with it, although `b` was in `eu` again. Every refusal came from the reads and writes of the
   test itself after the switch; the switch opens its sides as `migrator`, and the rebuild of the queue is a stand-in there. The case now moves the tenant
   from `na` to `ca` in the deployment of `na`, which serves both (`twoRegions`): the move the rule allows, with all its assertions and one more
   (the route before it). The registry's caches are dropped at both ends of the case. The guard is as main has it.
   What the red does show about the product is known: a move to a region of **another** deployment cannot rebuild its queue there. That is finding 2 of the
   review, which TS6DS14 has to close before the track goes into main. `withCrossRegion` is no way out, it is for provisioning only, and the
   workspace would still be unreachable. `copy/hooks.test.ts` still has its two moves from `eu` to `ca`; they pass, because they never open the target as
   client, and TS6DS14 changes them with the rule.
2. **`packages/db/test/write-path/exports.test.ts`**: `lockMoveDatabases` stood before `localDatabaseIds` in the sorted list. Order only.
3. **`packages/server/test/assistant/permit.test.ts`, F-91**: 224.6 ms against 200 ms beside 343 other files. Alone, twice: 491 of 491, exit 0. The test and the
   code it measures are main's. Recorded as TS6D-F2 in `autobuild/FINDINGS.md`; the test is unchanged.

After the repairs:

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm test packages/db/test/copy packages/db/test/write-path/exports.test.ts` | 0 | 24 files, 707 passed |
| `pnpm test packages/server/test/assistant/permit.test.ts`, twice | 0, 0 | 491 passed each time |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, at the same time | 0, 0, 0 | 57 packages; 0 errors, 60 warnings as before; 46 checks |

`packages/server/test/regions` did not run again: no product code changed since g3.

## Not verified

- **No full `pnpm verify` on the merge alone**; the next step's covers it. Until then these did not run on the merged tree: the build, the browser suites
  (`pnpm test:e2e`, `pnpm test:a11y`) and every test folder the table does not name.
- g1 and g3 did not run again as a whole after the repairs, only the files that were red and all of `packages/db/test/copy`.
- `autobuild/kpi.json` has the reading of the K1 and K2 runs above.

While the merge was prepared, `deploy-build` (one of the scripts of `pnpm check`) ran by mistake near 01:17 to 01:18 UTC on 30 December 2026: it made and dropped a scratch
database of its own on the shared PostgreSQL and touched no other. A time limit missed by another run in those minutes should be judged with that in mind.

To generate: nothing is left. `docs/acceptance/suites.json` is main's; the track's own readings come with TS6DS15.

## Briefs that no longer match

No brief was changed. What report 5 lists still holds unless it is corrected here.

- **Every open brief**: `defineJob` has a fourth `account`, `settles`.
- **11b**: `lockTenant` is at line 499 of `restore/engine.ts`, `checkRestoreGuards` is called at 639; `replay.ts` and `swap.ts` are unchanged. In `check` a deletion
  asks for refunds after the move and the export, and it can end `failed` `other_region`, `refunds_unreadable` or `kept_rows_changed`. "Begun" is decided for a
  wait for refunds (not begun); the brief's question is left for a wait for a move. A move asked to end by a closed tenant must
  not count on staff opening the tenant.
- **11c**: the default part has 24 rules (line 424 of `alert-rules.test.ts`), so two more make 26. `deletion_refunds` is main's new one, and `deletion_stuck` leaves out a
  deletion with `progress.waitingFor`; ours has `progress.waiting`, so it still fires for a move.
- **11d**: matches.
- **12**: the platform rows of `world.ts` start at about line 1072. The sweep of notices is a job of the deployment now; case 9 may add a tenant of another region.
- **13a, 13b**: match. The API process of the load serves region `eu` when `APP_REGION` is unset, as `multi` needs.
- **13c**: two tables more. Main's test projects changed (`node-fresh`, `vitest.config.ts`): measure the copy cases again before splitting.
- **14**: new to look at: the move to another region (above), a deletion that waits for refunds and then for a move, jobs that `settles`, the larger
  `connectors/oauth/{callback,refresh,store}.ts`.
- **15**: matches; every suite it names is still in `tools/accept/suites.json`.
- **16**: "Add a tenant table" is at line 1459 of `docs/HOWTO.md`, the case of `swap.test.ts` at 843. `docs/RUNBOOK.md`: "A dedicated database is asleep" 3334, "Switch to the
  standby (lost region)" 3456, "Automatic deletion of closed tenants" 4102. "Move a tenant" should say that a target is in the tenant's own region.

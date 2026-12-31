STATUS: DONE

Merge of origin/main 6befe96fa into claude/final-build-t11f (HEAD 1d1f93d5e, base 94e5a6a55). All 28 conflicts are resolved and staged; nothing is committed.

**Read first:** `node tools/checks/frozen.mjs --reviewed` exits 1 in the working tree until the merge is committed (see "Commands", last check). On a commit object made from the same staged tree with both parents it exits 0. Run it once more right after the merge commit.

## How each conflict was resolved

Code:
- `apps/admin/server/worker.ts`: three loops with one stop handle: fleet and rollout ticks (off with `FLEET_TICKS=off`), lifecycle ticks (off with `LIFECYCLE_TICKS=off`).
- `packages/server-admin/src/app.ts`: the cron route runs fleet, rollout, lifecycle in that order. The answer always has `rollouts` (main) and has `lifecycle` only when that tick did something (T11F). The local download route stays.
- `packages/server-admin/src/fleet/tick.ts`: main's `TickLoop` replaces T11F's equal `TickHandle`; `withFleetTicks` takes one loop, a list, or null, also a null in the list.
- `packages/server-admin/src/index.ts`: both export lists; T11F's restore guard registration stays at the top.
- `packages/server-admin/src/audit.ts`, `src/procedures/index.ts`: both sides' procedures.
- `packages/server-admin/src/procedures/delete.ts`, `export.ts`: T11F's versions; main's one change in each is carried into `src/lifecycle` (below).
- `packages/server-admin/src/fleet/locales/en.json`: both sides' alert texts.
- `packages/api-contract-admin/src/contract.ts`, `src/index.ts`: groups `lifecycle`, `rollouts` and `changeSets`; one import and one export of each name.
- `packages/db/src/index.ts`: `purgeOrder` and `purgeTenantBatch` beside main's `hostChanges` and `noteHostChange`.
- `tools/rehearse/upgrade.mjs`: main's deletion of the seeded default entities is now the function `deleteSeededEntities`, called after the seed and not with `--archive`.

Tests:
- `api-contract-admin/test/contract.test.ts`, `server-admin/test/gate/gate.test.ts`: both sides' lists and cases.
- `server-admin/test/cron/cron.test.ts`, `cron/parts.test.ts`, `fleet/tick.test.ts`, `fleet/stack.slow.test.ts`, `report/api-report.test.ts`, `server/test/isolation/dispatch-role.test.ts`: both seams, `rolloutTick` and `lifecycleTick`. The lifecycle cron case now proves the order fleet, rollouts, lifecycle.

Documents and data:
- `docs/DECISIONS.md`: main's file, then T11F's 93 lines (one changed, see "For the reviewer" 2), then this merge's lines.
- `docs/ARCHITECTURE.md`: main's text; T11F's deletion paragraph at the end under its own heading.
- `autobuild/FINDINGS.md`: main's file; T11F had only old copies of main's lines.
- `autobuild/CHAIN.md`, `autobuild/CHAIN_LOG.md`: main's.
- `autobuild/kpi.json`: main's, then K1 measured again by the gate below.
- `tools/contract-frozen.json`: main's, then `pnpm contract:record`.
- `pnpm-lock.yaml`, `docs/acceptance/suites.json`, `tools/accept/suites.json`: merged without a conflict; `pnpm install` left the lockfile unchanged; T11F has no entry of its own in either suites file.

Changed without a conflict:
- `lifecycle/delete.ts`, `lifecycle/export.ts`: main's portal names (below).
- `test/export-delete/export-delete.test.ts`: main's portal-name test called a helper T11F had replaced; it now reads the archive through `downloaded`.
- `test/rollouts/tick.test.ts`, `test/rollouts/stack.slow.test.ts`: `lifecycleTick: false`, so they do not claim other files' operations; `tick.test.ts` also gets a case for three loops and for a null loop.
- `packages/server/test/isolation/lifecycle.test.ts`: the K1 export case plants a portal name of A and of B and expects `platform/portal_domains.jsonl`.

## Main's new tables that name a tenant

T11F's export, batch purge and `tenant_fn.purge_order` read the table list from the catalog, so a protected tenant table needs no line there. The tests plant every table through `packages/db/test/tenant-rows.ts`, which main extended.

| Table | Deletion | Export | Isolation |
|---|---|---|---|
| `tenant.imports`, `tenant.import_chunks` (0621) | purge by catalog | `tenant/<table>/…` | K1 table coverage |
| `tenant.legal_entities`, `tenant.currencies`, `tenant.exchange_rates` (1410 to 1412) | purge by catalog | `tenant/<table>/…` | K1 table coverage |
| `platform.portal_domains` (2002) | added to `deleteTenant` in `lifecycle/delete.ts` | added to `PLATFORM_TABLES` in `lifecycle/export.ts` | K1 export case, main's portal cases, export-delete test |
| `platform.rollout_targets` (1115) | kept on purpose, main's rule: history of ids, counts and codes, no foreign key | not exported, as on main | main's `rollouts.test.ts` |

K1 covers 96 of 96 tenant tables. None of the five is a posted financial document, so `RETAINED_ON_DELETION` stays empty. Main's other migrations (0620, 2003, 2004) add only functions. No migration was changed.

**Carried into lifecycle code:** only `platform.portal_domains`, in the deletion and in the export. Main changed nothing else in `tenants.delete` or `tenants.export`.

## Commands

Run after the last code change; only this report and the K1 line of `autobuild/kpi.json` came later.

| Command | Result |
|---|---|
| conflict markers (`grep`), unmerged files | none, 0 |
| `git diff --check` | clean. With `--cached` it names trailing spaces in main's archived `.patch` files; left as main has them |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0, 0, 0 |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 2,542 cases, tables 96 of 96, procedures 225 of 225, jobs 49 of 49 |
| `pnpm kpi:k2 --gate` | exit 0: 13,003 of 13,003 |
| `ERP_SLOW_TESTS=1 pnpm test` on the three lifecycle and fleet paths | exit 0: 20 files, 165 tests |
| `pnpm verify`, first run | exit 1 in 1,487 s: 57,789 passed, 1 failed (below) |
| `pnpm verify`, second run, same code | exit 0 in 1,525.4 s: 1,512 files, 57,790 tests passed, 0 failed |
| `node tools/checks/frozen.mjs` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed`, working tree | exit 1: 8 merge lines "no merge commit holds …"; the check reads merges reachable from HEAD, and main's are not until the commit |
| the same on a commit object of the staged tree with parents 1d1f93d5e and 6befe96fa, in a scratch clone | exit 0: 53 files match and are reviewed |
| `ps -ef \| grep -c "[v]itest"` | 0 |

Beyond the brief, for rule 8:
- `pnpm rehearse:archive`: exit 0, KL5 met, 0 of 5,114 requests failed.
- `pnpm rehearse:upgrade`: exit 0.
- `pnpm rehearse:logs`: exit 0, KL1 met, 0 of 8,525 failed.
- `pnpm rehearse:split`: exit 0, KS1 met; 3 seeded entities deleted and 3 made by step 1415. The upgrade and logs runs took the other branch (0 deleted, 3 made).
- `worker.ts` started with all four combinations of `FLEET_TICKS` and `LIFECYCLE_TICKS`: 3, 1, 2 and 0 loops, clean stop each time.

`rehearse:split` added a line to `docs/KPI_LOG.md` under the step name T11FS14a; it was taken out, because the run was not that step's.

## Tests that failed once

- First verify: `packages/server/test/isolation/cross-cutting.test.ts`, "the preview parameter in production mode does not move a request to B" (line 122: `logoUrl` null in one answer, set in the next). Passed twice alone (23 of 23) and in the second verify. Probable cause, from reading the code and not reproduced: the tenant state is cached for 30 s, the test world sets B's logo without clearing that cache, and the entry expired between the two calls. The merge did not touch that path. Not changed.
- Earlier multi-file run: `packages/server-admin/test/rollouts/permissions.test.ts` hit its 5 s limit once; passed twice alone and in both verifies.
- Main itself: GitHub's `ci` run 51090661037 on 6befe96fa failed in `verify` on `tools/autobuild/coord.test.ts`, "share one board through the branch …" (5 s timeout). It passed here.

## For the reviewer

1. Run `node tools/checks/frozen.mjs --reviewed` after the merge commit.
2. T11F's record line of 21 December for `docs/contracts/tenancy.md` (57463036…) was a merge line. Main's T06C line already names f60de132… as a merge parent, and a hash may be one only once, so it is now a change record with T11FS01's clauses and review, as T14E did. No contract text changed. The merged file has its own merge line of today.
3. Cron-only installs (no staff worker): fleet may use 12 s and rollouts 8 s of the 20 s budget, so in a minute where both use all of it the lifecycle tick gets no time. The staff worker is not affected. Neither track's limits were changed.
4. Deleting a tenant removes its custom and portal names from the database but does not take them off the hosting project. Main has the same gap for both kinds; not changed here.
5. `packages/db/src/dated-parts.ts` (`WRITER_WAITS`) was left alone and still awaits its own review.

Deviations: the state of `frozen --reviewed` before the commit, as above. The clone was shallow, which also fails that check, so `git fetch --unshallow origin` was run; it changed no branch, index entry or stash of this one. The scratch check left one unreferenced commit object in `.git`.

Skipped: nothing.

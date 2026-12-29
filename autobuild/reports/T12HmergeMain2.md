STATUS: DONE

T12H: merge of main 5067f0a71 (merge base 4cdcc8344). Everything is resolved and staged, `MERGE_HEAD` is in place, nothing is committed.

Verify: open, the full verify on this commit decides

## The conflicts

| File | Resolution |
|---|---|
| `docs/DECISIONS.md` | Both sides whole. No line of main is missing; our side lacks only lines that main itself had rewritten. Our lines stand before main's where main began a heading. The line "Repairs 23 (slow cases ...)" was on both sides and stands once, at main's place. Our section "T12HS03" moved down to the next heading: since the merge before, lines of TADB and TPO9 stood under it. New section at the end for this merge. |
| `docs/contracts/tenancy.md` | §1.7: our text, with main's `close_tenant_writes` (migration `1136`) in the list of `erp_admin`; `erp_ops` holds it by the sentence that is there. §2.5: our text and main's sentences on `close_tenant_writes`, with "`EXECUTE` for the same two roles only" instead of "for `erp_admin` only". |
| `tools/contract-frozen.json` | `pnpm contract:record`. It asked for one merge line (tenancy.md), written at the end of `docs/DECISIONS.md`. |
| `packages/db/src/index.ts`, `exports.test.ts` | Both sides' exports. `reachTransaction` joined the pattern of the pool seams. |
| `packages/server/test/intake/sources/kit.ts` | Main's import of `parseUrl` (used twice, imported once). |
| `packages/db/src/migrate.ts` | See below. |
| `packages/db/src/purge.ts` | See below. |
| `tools/standby/fence.mjs` | Main's form: the same four roles as ours. `SWITCH_APPLICATION_ROLES` is used at `fence.mjs:74` and `:105` (`openApplicationRoles`, `endApplicationBackends`) and in `fence.test.ts`; `APPLICATION_ROLES` only there, to build it. `switch.mjs` asks through `openApplicationRoles`, which now names every login role outside `FENCE_ALLOWED`. |

**`migrate.ts`.** `withAdvisoryLock` had no caller left besides the migrator itself (main moved `online.ts` to `withTryLock`), so it is gone. There is one helper, `withTryLock` in `runner-lock.ts`; its body was the same on both sides. Main's `requireLock` moved there too, because `ops-reach.ts` asks it; `migrate.ts` exports all four as before.
- `applyFile` looks at the lock first in its transaction, so what follows the file (`followInFile`) is on the same connection.
- `ensureMetaTables`, `readyInStateB` and `reachPass` take `lockHolder` and compare it inside their own transaction: files' run, generated phase and replay. `online.ts` gives none, because it holds another lock and writes rights under the lock of `ops-reach.ts` alone.
- Before the flip there is one more look. `flipToOps` then takes the lock itself and compares it in its transaction, as before.
- Not covered, as on main: `maintainParts` runs several statements after one look at the lock.

**`purge.ts`.** `closeTenantToChanges`, `closeTenantUnless` and `tenantRowsLeft` are called by the lifecycle tick only (`lifecycle/delete.ts`), and the design gives the batch functions of T11F to `erp_ops`, so all three go by the reach. The first is one statement (`reachStatement`). The others are transactions and use a new internal seam, `reachTransaction` (`tenant-db.ts:516`): a wrong kept reach (42501) or a rotated password runs the transaction once more, but never once `keep` was asked. `off` is `TenantReachOffError`, and nothing was sent.

## What only the two sides together broke

1. **`packages/jobs/src/run.ts`:** main's "wait" for an account that does not pay answers `def`, our `Decision` has `on`. git joined them without a conflict. Such a job would have been queued again on the queue `undefined`. Now `on: def.queue`.
2. **`packages/jobs/src/failed.ts`** (new on main): the hook `failed` of a job opened its tenant as the named role, so in a run by reach it would have been `erp_admin`. It takes `tenantRole` now, from the runner and from the consumer of `dead`. No staff job has such a hook today.
3. **`packages/jobs/test/staff-topics.test.ts`** (new on main) called `rebuildPointers` with `role: 'admin'` and meant the staff topics. Now `topics: 'staff'`; without it one case failed and another would have proved nothing.
4. **`tools/standby/test/switch.test.ts`** (ours): its stand-in for the catalog did not know main's new query of `openApplicationRoles`. It answers that query now; expectations unchanged.
5. **`packages/db/test/migrate/migrate.test.ts`:** the last line of the run is `env main: A`, because main gives the file a database of its own through `env`.
6. **`rows-left.test.ts` and `pools.test.ts`** (main's) stood on `openTenantPool`. The first stands in for `reachTransaction` now. The second also empties the id in `staff_reach.record`, and keeps the reach before the password rotates, so that the transaction itself still meets the old password.

New cases: `lock-lost.test.ts` (2: the pass and the flip after a cut; no write on another connection), `tenant/reach.test.ts` (3 new, 1 wider: closing and the last look in A and B, after a flip, `keep` asked once, both addresses wrong), `jobs/test/reach.test.ts` (2 wider: the hook as `erp_ops`). With `lockHolder` taken out of the pass, the case of the cut run fails; put back, it passes.

## Migrations and tables

- **Numbers:** no collision. Ours are platform `1202`, tenant `0000` and `4534`; main adds platform 0646 to 0648, 1517, 3742 to 3744, 4601 and tenant 0622, 0826, 1124, 1136, 1221, 1510 to 1516, 1518, 3741, 3743, 3744, 4000 to 4006, 4600.
- **Names `erp_admin` without `erp_ops`:** `1136:50` (grant), `1511:20`, `1512:110`, `:165`, `:213`, `1513:26` (each `revoke ... from erp_client, erp_admin`). Right in state A: the migrate run follows in the same transaction, and dev, test, multi, moved and split all end in A. In a database already in state B, `erp_ops` would keep `DELETE` on `period_locks`, `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax`, and `UPDATE` and `DELETE` on `document_renders`, as with 4531 to 4533.
- No function body and no policy of main names `erp_admin` alone (`function-roles.test.ts` passes). The triggers of 1124 name `erp_client` only, and are meant for it.
- New tenant tables: `erp_ops` follows by the pass; the suites of the restore manifest and of the tables outside `tenant` pass without a change.

## New openings of a tenant database by staff or background code

New or changed by main, or work main put behind an opening that was there. "By name" fails once `erp_admin` holds nothing.

| Place | Runs in | Opens | Covered by |
|---|---|---|---|
| `lifecycle/delete.ts:242`, `:454`, `:984`, `:1002`, `:1026`, `:1345`, `:1402` | tick | by the reach | done |
| `lifecycle/delete.ts:730` (`postedDocuments`; also from `posted-asks.ts:44` for `auto.ts` and `notice.ts`) | tick | by name | S04a in general; line not listed; S04c calls automatic deletions platform only |
| `lifecycle/delete.ts:1333` | tick | by name | S04a (moved line) |
| `lifecycle/documents.ts:217`, `:250` | tick | by name | S04a in general; file not listed |
| `lifecycle/documents.ts:190` (`countPosted`), called at `procedures/delete.ts:111` | **request** `tenants.delete` | by name | **none** (S09 says the request only creates the operation) |
| `lifecycle/export.ts:368` (used at `:795`), `lifecycle/retained.ts:119` | tick | by name | S04a (moved lines) |
| `restore/deleted.ts:62` | restore job | by name | S04a in general; file not listed |
| `restore/deleted.ts:828` (`dropDeletedIndex`) | restore job | no role: that of the process | S04a in general; becomes the reach inside the scope |
| `restore/swap.ts:821` (with the new hook `restore/intake.ts` and `outcomes.ts`, `roles.ts`, `review.ts` on handles they are given), `engine.ts:288`, `:628`, `:668`, `:669`, `stage.ts:237`, `count.ts:100`, `access.ts:66` | restore job | by name | S04a (moved lines) |
| `fleet/signin-rules.ts:65`, and `:72` (`tenantDatabaseIds({ role: 'admin' })`) | tick, rule `signin_rule_unmet` | by name | S04a in general; **not in S04c's list of rules that read tenant databases** |
| `config/upgrade.ts:197` (`reusedFieldIssues`) | tick and requests, on the handle given | by the caller | S04a, S10 |
| `packages/jobs/src/failed.ts:54` | worker | by the reach where the job is | done |
| `tools/signin/rules.ts:74`, `:105` | operator's command | by name | **none** |
| `tools/config/hidden-reads.ts:58`, `tools/documents/typed-check.mjs:69` | operator's command | `erp_migrator` | nothing to do |

The other new openings of main are the tenant's own side as `erp_client` (`packages/server/src`: requests, the intake, workflow and formula jobs, sign-in, SSO, Calendly) and are not touched. The list was made from main's diff by the names of the openers, not by running each path.

## Changes the briefs need (not made)

- **T12HS04a:** its line numbers have moved (table above). Add `lifecycle/{documents,posted-asks,notice,auto}.ts`, `restore/deleted.ts`, `fleet/signin-rules.ts`. Two cases: (a) a deletion whose database is `off` must be left out **before** `beginRemoval` (`delete.ts`, phase `objects`), because a `TenantReachOffError` out of `closeTenantUnless` leaves the mark `removalStartedAt`, which only `TenantNotClosedError` takes away; (b) `posted-asks.ts` should count `TenantReachOffError` against the whole database, else each of its tenants is asked and reported.
- **T12HS04c:** automatic deletions and their notices are no longer platform only: they ask the tenant's database for posted documents. `signin_rule_unmet` reads tenant databases, with a cursor over all of them (`todo`), so it belongs to the rules claimed per database.
- **T12HS05:** the fixed list of the migration rule needs `1136`, `1511`, `1512` and `1513`, and the additive migration it speaks of has the tables above to take rights on besides those of 4531 to 4533.
- **T12HS07a, T12HS07b, T12HS12:** `staffTenantDb` now answers `CONFLICT` `deletion_begun` when a failed deletion has closed the tenant to writes (`tenant-access.ts`, `refusalOf`). The runner's log row must give the same answer, and S12 must keep the case when it deletes the file.
- **T12HS09:** `tenants.delete` counts posted documents in the tenant's database before it creates the operation (`posted_documents`, `posted_unreadable`). That needs a task or another place, with the answers unchanged. `tenants.export` has the new refusal `restore_open` (platform only).
- **T12HS12:** the guard's list gets `reachStatement`, `reachTransaction`, `closeTenantToChanges`, `closeTenantUnless`, `tenantRowsLeft`.
- **T12HS15:** `tools/signin/rules.ts` joins the tools of its point 4.
- **T12HS15c:** main runs `jobs:rebuild --staff` after a switch with the variables of the target `admin`; it opens by the reach, so in state B it needs the `OPS_*` of that target.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 | all in state A |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 each | on the final code |
| `node tools/checks/frozen.mjs` | 0 | 54 files |
| `node tools/checks/frozen.mjs --reviewed`, here | 1 | expected before the commit: the merge is no commit yet, and this clone is shallow |
| the same in a scratch clone with full history and this tree as a merge commit (deleted again) | 0 | 54 files, reviewed |
| `vitest run packages/db packages/jobs tools/standby tools/db tools/checks packages/server/test/isolation packages/server-admin/test/restore packages/server/test/intake/sources` | 1 | 433 files: 429 passed, 1 skipped, 3 failed; 15003 tests passed, 3 skipped, 6 failed: points 3, 4 and 5 above |
| the three failed files after the repair, with `packages/db/test/migrate`, `packages/db/test/tenant/reach.test.ts`, `packages/jobs/test/reach.test.ts` | 0 | 15 files, 187 tests |
| `vitest run packages/server-admin/test/{lifecycle,export-delete,tenant-access,fleet,experiments} tools/{jobs,tenant-restore,isolation} packages/server/test/{background,tenant-payments} packages/db/test/migrate` | 0 | 113 files, 2116 tests |
| `ERP_TEST_ENV=split vitest run packages/db/test/{tenant,lifecycle,ops-role,restore} packages/jobs/test` | 0 | 58 files, 843 tests |
| `pnpm test:contract packages/db/test/contract` | 0 | 7 files, 1551 tests |
| `ERP_SLOW_TESTS=1 vitest run tools/standby/test/{fence,pg-local}.slow.test.ts` | 0 | 2 files, 13 tests |

The large run was not repeated as a whole. After it only the three test files, `docs/DECISIONS.md` and this report changed. The suites ran one after another, not in two parts at once: every vitest process of one target uses the same database `erp_test`, and its setup migrates and prunes it.

`autobuild/kpi.json` and `docs/acceptance/suites.json` are main's, byte for byte. `autobuild/state.json` and `autobuild/plan.json` were not touched.

Deviations: `runner-lock.ts`, `ops-reach.ts`, `tenant-db.ts`, `generated/{apply,replay}.ts` and `packages/jobs/src/{run,dead,failed}.ts` were not in conflict and changed for the reasons above. Existing code searched (rule 14): nothing, the work is specific to this platform.

Not verified: a whole `pnpm verify`; the browser suites; the slow switch and setup tests of the standby and the other slow tests; the KPI readings and acceptance suites of the track (not measured again); a run with `OPS_REACH_GATE=open` over the shared databases; state B for main's new code beyond the closing of a tenant and the job hook. The independent review of this merge is open.

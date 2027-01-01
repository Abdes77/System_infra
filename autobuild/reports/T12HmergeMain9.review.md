VERDICT: APPROVED

Independent review of the join of main into track T12H: merges `c2869d855c` (main `4321c84b0e`, 48 conflicts) and `4b9ce65c83` (main `ebd0f9b280`, 2 conflicts), repairs `3e5b39cf11`. I did not see the work. I read both remerge diffs and the repair commit before the author's report, and compared its claims last. No product file, test or check was changed by this review.

Frozen contract file changed by this step: `docs/contracts/tenancy.md` (§1.7 and §2.5 joined, §5.5 (b) changed by the repair). Its manifest `tools/contract-frozen.json` was made anew. No file under `packages/*/test/contract/` differs from main.

## Findings

### MUST

None.

### SHOULD

1. **The package `packages/server-admin` is not green as a whole: `packages/server-admin/test/experiments/walk.test.ts:566-584` ("a walk killed in any of its statements reaches every tenant") fails beside other files.** The author's report says the package was not run whole after the repairs, and names no such red.
   - Evidence: the whole run here (two parts side by side) ended with this case red: `promise resolved "{ units: 130 }" instead of rejecting` at line 580. Alone the file passes (17 of 17).
   - Cause, proven by trial: the case counts the statements of one walk and then kills a walk at each of them. `passesOf` (`packages/server-admin/src/experiments/walk.ts:151-153`) reads every row of `platform.databases`, and `walkTenants` writes one cursor for each database without rows (`walk.ts:203-205`). That table is shared by every test file of a run. With a row of my own (`rev9probe`) present when the case counts and removed before its last round, the case fails with exactly this message; without the row it passes.
   - It is older than this merge (the walk per database is this track's, and is at `b134a8d0cf` already), but main brought three more files that add and remove registry rows in the shared database (`packages/server-admin/test/databases.test.ts`, `packages/server-admin/test/fleet/databases.test.ts`, `packages/db/test/regions/add-database.test.ts`), so it is likelier now. It is no fault of the product.
   - Repair wanted, before the whole `pnpm verify` that is due: the case must not depend on rows of other files, for instance by giving the walk its databases through a seam as the other parts have one, or by counting the statements of the walker's own scopes only. Every statement must still be killed once; nothing of the case may be dropped.

### LATER

2. **A line of the migrate run says something untrue of this track's own file.** In state B the run that applies `4584_queue_figures_ops.sql` ends with "tenant/4584_queue_figures_ops.sql names erp_admin, and <database> is in state B: it takes nothing from erp_admin, but code of it that asks what erp_admin may do finds no right" (seen in my trial; on GitHub it is a `::warning::`). `tellNamedAdmin` (`packages/db/src/migrate.ts:994-1005`) says it for every file that `namesAdmin` matches. 4584 names the login in the list of a policy and asks nothing about the rights of `erp_admin`. Repair wanted: a file whose only mention is the list of logins of a policy gets no such line, or its own true one.
3. **A database made by `pnpm db:create` before `erp_ops` became a required role.** Read, not tried: `stands` (`packages/db/src/create.ts:557-561`) is false for it, so a second `pnpm db:create` of the same id runs the stages again, and `makeRoles` (`create.ts:332-338`) gives a role `erp_ops` that exists there a new password. A process whose environment still names the old address would lose it. No hosted database exists, so nobody is affected today. Repair wanted in T12HS19 (the documents): say which command stores the fifth credential for a database made before, and what the second `db:create` does.
4. **Comment.** `packages/server-admin/src/procedures/jobs.ts:83-85` says the alert `worker_down` names a database the staff side has no connection to. For one this process does not reach it is `database_unreached` now (`fleet/alert-rules.ts:261-265`, `ops/alert-rules.ts:180`).
5. **Lines of other tracks were rewritten in shared documents**, where the rule asks for added lines: three lines of `docs/ARCHITECTURE.md` and the row CF-TS6B-3 of `docs/THREAT_MODEL.md` ("as `erp_admin`" became "by the reach"), and three earlier merge lines of `docs/DECISIONS.md` became change records. Each rewrite is true, and those of `DECISIONS.md` are forced by `tools/checks/frozen.mjs` (a version is a parent once); the report names only the latter. No repair wanted; said for the record.
6. **Two faults that exist in main and are not repaired there** (details are not written here):
   - M-1, area: tests of the tenant restore. Severity: low (a test that can fail beside other files; no fault of the product). It was the second red of the whole run here; alone the file passes (34 of 34).
   - M-2, area: tests of the staff's list of tenants. Severity: low (rows left in the shared test registry).

## What I judged, and how

1. **Every conflict.** By script over all files both sides changed (98 in the first merge, 17 in the second): each line one side added that is not in the joined file, and each line one side removed that is there again. 33 code files had such lines; I read every one. They are comments and signatures both sides changed, imports, code that moved to `packages/db/src/migrator.ts`, and code one side replaced on purpose (`isolationDatabaseIds` and `staffDatabaseIds` in `signin-rules.ts` gave way to main's `servedDatabaseIds`; main's `adminConnections` in `lifecycle/alert-rules.ts` gave way to the reach, which raises an error for a database without a connection; the writes of `jobs.retry` and `jobs.discard` stay staff tasks). No guard and no decision line of either side is lost. `docs/contracts/tenancy.md` compared sentence by sentence: no sentence of either side is missing in either merge. No test file of main is absent, and no conflicted or repaired test has fewer `expect(` than both sides.
   - Main's repairs still bite: `sealedByDeletion` and `sealedOnce` are main's in `lifecycle/delete.ts` and `lifecycle/open-refunds.ts`; the sign-out guard stands first in `apps/admin/src/api.ts`; `editorRights` guards the rollout; the suites of isolation, security and sign-out pass (below).
   - `lifecycle/auto.ts`: main's `leftInOtherRegions` runs only for the host that holds the platform's hour. That is this track's claim design and loses nothing.
2. **Migrations 4583, 4584, 4585, by trial** on two probe databases of my own (`rev9_probe_new`: every file in order; `rev9_probe_mig`: without main's files, changed to state B, then main's files, then 4583 to 4585), with the product's `migrate`, `flipToOps` and `giveBack`, and my own SQL for the rights. 115 checks, 0 failed:
   - The gap is real: in state B without the three files `erp_ops` held `DELETE` on `tenant.invoicing_payments`, the rule answered `replace` for 10 tables where it had answered it for 129, and `erp_ops` read `due.count = 0` with one pointer in the table.
   - With them, in state A, in state B and after give-back, on both databases: `tenant_fn.rule_of_restore` is owned by `erp_migrator`, is no definer function, has `search_path = pg_catalog, pg_temp`, is executable by no app role and not by PUBLIC, asks `staff_reach.staff_role()`, and answers the same for every table of schema `tenant` as a new database in state A (131 `replace`, `invoicing_payments` and `rt_invoice` `compare`). 4583 differs from 3816 in the asked role alone, and from 4581 in `invoicing_payments` alone (`diff`).
   - No role holds `DELETE` or `TRUNCATE` on `tenant.invoicing_payments` in any state. In state B `erp_admin` holds nothing there, the list of the record holds `INSERT, SELECT, UPDATE` for the table, nothing of the list is lost, and `stateBProblems` is empty. `erp_ops` in state B holds exactly what `erp_admin` holds in a new database in state A; the change of state gave it nothing it did not hold before; after give-back `erp_admin` holds exactly what it held in a new database, and `reachDifference` is empty.
   - The policy `due_figures` is for `select`, to `erp_migrator`, and names the three logins. `erp_ops` and `erp_admin` read the true count through `jobs.staff_queue_figures()` where they hold the rights and are refused with 42501 where they do not; neither reads a row of `jobs.due` itself; neither may run `jobs.readiness_figures`; `erp_client` is refused the staff functions.
   - On the local databases `erp_test`, `erp_dev` and `erp_e2e` (new and migrated order of the files): `erp_ops` may execute exactly six functions of `platform_api` and the six `jobs.staff_*`, and holds no right on a table of `platform`, `staff` or `auth`.
   - No path from one tenant to another is added: the three files touch a function of the owner, the list of logins of one policy and one revoke.
3. **Registry, role check, sweep, probe, migrate, queue, lane.** Read in full where the merge touched them. The credential of `ops` is read through `platform_api.database_endpoint`, which answers the row of the login that asks (`session_user`), so only a session of `erp_ops` gets it; it is sealed under the ring of the app roles and opened in the process that asked. A registry that does not answer stays an error (`NoAnswerError` in `role-safety.ts`; in `reach.ts` a database that does not answer is never `off`). In state B nothing falls back to `erp_admin`. The slow suite of leaks forbids all five credentials of a database in every line of the commands and passes.
4. **What the repairs moved to the reach.** `decideSwap` is reached only inside `withTickReach` (`advanceRun`, `failRun`), and a `TenantReachOffError` goes through every catch of the engine. The results pass, the two rules of the queues, the gate of a wave and the queue reader name a database that is not reached and decide nothing about it. `database_unreached` is raised for an active database that no credential opens (slow suite `registry-rows`) and says nothing of one that the registry put out of service (`ops/signal.test.ts`); alerts of a database that leaves the list are closed by `closeAlertsOfOthers`. My own search for openings (role named `admin`, `staffTenantDb`, `openTenantPool`, `queueReader`, `datedPartsStatus`, `rebuildPointers`, in `packages/*/src`, `apps` and `tools`, joined against the track before the merge and against main) found no opening as `erp_admin` that the track did not have before.
5. **Contract.** `docs/contracts/tenancy.md` has the hash of the manifest (`51f68fc8...`). §1.7 and §2.5 hold both sides' sentences; §5.5 (b) names `erp_ops` since migration 4584. Each is true by the trial above. Nothing is loosened but what 4584 does, and that has its record line and its reason. The three record lines of this step are in `docs/DECISIONS.md` (lines 21242 to 21244).
6. **The reds the author names.** The eleven reds of `packages/server-admin` are green in the whole run here. The four time-outs in `export-delete` did not come back. `lifecycle/stack.slow.test.ts` was not run: it was red with the same count before this merge (T12HS17).

## What I ran

| Command | Result |
|---|---|
| `pnpm vitest run packages/server-admin --shard=1/2` and `--shard=2/2`, side by side | 279 files, 4,254 tests: 4,248 passed, 2 failed, 4 skipped. Red: `experiments/walk.test.ts` (finding 1) and `restore/swap.test.ts` (M-1) |
| the two red files, each alone | 17 of 17 and 34 of 34 passed |
| the walk's case alone, with a registry row that leaves during it | red, with the message of the whole run |
| `packages/db/test/{ops-role,restore,registry,hosts,write-path,contract,migrate,role-safety}`, `queue-figures.test.ts`, `isolation-probe.test.ts` | 64 files, 2,298 passed |
| `packages/server/test/{isolation,security}`, the two sign-out suites, `background/config-state.test.ts`, `packages/jobs`, `tools/test/rollout-tick.test.ts`, `tools/checks` | 167 files: 6,465 passed, 3 skipped |
| `ERP_SLOW_TESTS=1`: `import-circles`, `registry/no-leak-commands`, `hosts/create`, `hosts/roles`, `migrate/all`, `server-admin/test/fleet/registry-rows` | 6 files, 129 passed |
| the trial of the migrations (tsx, my own script) | 115 checks, 0 failed; both probe databases dropped |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0, 0, 0 (360 fixtures of 52 checks) |
| `node tools/checks/frozen.mjs`, `node tools/checks/migrations.mjs` | 54 frozen files match; 336 migration files |

At most two vitest processes ran at once. Nothing was committed or pushed.

## What I did not verify

- The whole `pnpm verify`, the split target, the browser suites, the KPIs, a hosted database.
- `packages/db` as a whole (the author ran it); `lifecycle/stack.slow.test.ts`.
- A whole restore of a database in state B through the engine; the rule and the rights were tried there.
- `assertSafeDbRole('ops')` over registry databases beyond its tests: nobody calls it yet.
- Finding 3 is read from the code, not tried.

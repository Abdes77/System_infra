STATUS: DONE

T12H: main merged into `b134a8d0cf` in two merge commits, because main moved on meanwhile: 4321c84b0 as `c2869d855c`, then ebd0f9b28 (which contains it) as `4b9ce65c83`. The repairs are the one commit after them. With main came the tracks TS6B (registry databases), TUI04, T15I, TUP3, the keeper's repairs 14 to 19 and the restore repairs 21.

Verify: open, GitHub or the full verify of the next step decides on this commit. One check is red by design until the review of this merge is written: `node tools/checks/frozen.mjs --reviewed` asks for `autobuild/reports/T12HmergeMain9.review.md` (two records).

## The conflicts

48 files in the first merge, two in the second (`docs/DECISIONS.md`, `tools/contract-frozen.json`).

| File | Resolution |
|---|---|
| `autobuild/FABLE_OWED.md`, `docs/{DECISIONS,RUNBOOK,ARCHITECTURE}.md` | Both sides whole. In `DECISIONS.md` main's lines come first, ours stand at the end, then a new section for this merge. |
| `docs/contracts/tenancy.md` §1.7, §2.5 | Both clauses in one text. Three merge lines of this track became change records, as T15I, TUP5 and TIMPCO did: lines that came with main name the same versions as parents, and a version is a parent once. |
| `tools/contract-frozen.json` | Made anew by `node tools/contract/record.mjs`. |
| `packages/db/src/{generated/apply,migrate}.ts` | Main's run over the databases of the registry, each followed by our pass of the rights and its state. |
| `packages/db/src/{registry,region-sweep,role-safety,queue,isolation-probe}.ts` | Main's checks of the registry databases and its key ring of the queue, for our three kinds (client, admin, ops). |
| `packages/jobs/src/lane.ts` | Main's cursor per region with our reach. |
| `packages/server-admin/src/{config,experiments,fleet,lifecycle,procedures,restore}` | Main's new guard first, our opening by the reach behind it. `decideSwap` (main) is asked through the reach. Alerts know `leftOut` (ours) and `notReached` (main). |
| `apps/admin/src/api.ts`, `tools/{egress-allow.json,db/regions-target.mjs,dev/stack.mjs,e2e/rollout-tick.ts}`, tests | Both. |

- **The run's own files** are as before; `ab.mjs`, `ORCHESTRATOR.md`, `RULES.md` are main's; `git diff --no-renames --stat ebd0f9b280 -- autobuild/archive` prints nothing.
- **Compared by script** with both parents: 102 files were changed by both sides; 191 added lines are not there word for word. I read them all. They are comments and signatures both sides changed, imports, the code that moved to `migrator.ts`, and code one side replaced for a reason: `isolationDatabaseIds` and our list in `signin-rules.ts` (main's `servedDatabaseIds`), `adminConnections` of `lifecycle/alert-rules.ts` (the reach says it), the writes of `jobs.retry` and `jobs.discard` in the request (our staff task).
- **26 paths differ from main that the track had not touched**; each is a repair below or a test of one. None of ours is lost. Of main's, `packages/server-admin/test/own-tenants.ts` stays gone: this track had taken it away, and nothing imports it.

## Broken only by both sides together, repaired

1. **The restore rule asked `erp_admin` again.** Main's `tenant/3816` makes the function anew; on a new database it runs before our 4581, which then forgets `invoicing_payments`: every restore was refused. `tenant/4583` is 3816 with `staff_reach.staff_role()`.
2. **The staff side saw an empty queue as `erp_ops`.** Main's policy `due_figures` (`tenant/3011`) names two logins; another one gets no row and no error. `tenant/4584` names the third, and `queue-figures.ts` reads by the reach.
3. **`erp_ops` kept a right that `1520` takes from `erp_admin` by name** (`delete` on the payments). `tenant/4585` takes it through the staff role. Main's other new tenant migrations name no staff role.
4. **The role `erp_ops` of a registry database:** `pnpm db:create` makes it and stores its credential (`ops`), and the gate before a database goes into service looks at it.
5. **New openings as `erp_admin`** go by the reach: the swap's decision, the results pass of the automations, the queue rules, the gate of a wave, `jobs.overview`. Who does not reach a database says so (`leftOut`): no alert opens or ends by it, no hour is taken.
6. **`pnpm db:migrate --all` and `--database`** name the state of each database, and a database in state B with an unsafe `erp_ops` is a failed one.
7. **Eight circles of imports** through `migrate.ts`, which awaits at its top level. What the files share is in the new `packages/db/src/migrator.ts`.
8. **`closingEnds`** (keeper's repairs 18) leaves its hour to a host that can ask Stripe.
9. **`database_unreached` (critical) opened for a database that is prepared or retired** while an address of it is still in the environment. The look leaves it out, as main's lists do. New cases in `ops/signal.test.ts`.

**Main's expectations that changed with a reason:** an active database that no credential opens raises `database_unreached` and no `worker_down`; the slow test asks for both. `signin_rule_unmet` never says "none" while such a database exists, and logs that each hour.

## New openings of a tenant database by staff or background code

The number of `staffTenantDb(` in `packages/server-admin/src` is the same as before (9), and no `getTenantDb(id, 'admin')` came.

| Where | What | Open step |
|---|---|---|
| `procedures/jobs.ts` (`queueReader`): `jobs.overview`, `jobs.failures`, the look before `retry` and `discard` | a request opens the tenant database, as `erp_ops` or `erp_admin`, and reads ids, counts and failed jobs | T12HS12 |
| `restore/engine.ts`, `tenantEntry(asRequest, ...)` with main's `appliedCheck` | the entry of a request in the tenant's log, still as `erp_admin` | T12HS09b |
| `tools/signin/rules.ts` (main) | a command that opens tenants as `erp_admin` | T12HS15 |
| `fleet/rollouts/waves.ts`, the notices of a rollout | by the reach | none; T12HS10 changes what it runs |

## What the open briefs need (not changed)

- **T12HS09b:** the entry of a request carries a check in the same transaction now (`appliedCheck`); a task has to keep both together.
- **T12HS10:** a rollback runs in the request and its rows have `starter_gone` and notices now.
- **T12HS12:** line 11 ("the queue reads as `erp_dispatch` stay allowed") no longer holds: main gave the staff process no login of the queue. Either these reads become staff tasks, or the refusal lets `queueReader` through.
- **T12HS15:** new uses of `admin` on a tenant database in tests: `packages/server/test/invoicing/support.ts:304,362,488`, `isolation/part-15-invoicing.test.ts:562`, `assistant/card.test.ts:919`, `packages/server-admin/test/rollouts/starter.test.ts:151`, `tenants/reopen-region.test.ts:66`, `restore/guard-payments.test.ts:26`, `fleet/registry-rows.slow.test.ts`, `automations/queue-results.test.ts:365`, `packages/db/test/invoicing-payments-table.test.ts:528`.
- **T12HS15b:** the check of `erp_ops` over the registry's databases exists (`assertSafeDbRole('ops')`); nobody calls it yet.
- **T12HS17:** tenant 4583 to 4585 belong into the list of the track's migrations.
- **T12HS19:** the documents on registry databases name a fifth credential, `ops`; a database made before has none and is reached as `erp_admin` until an operator stores one.
- **A later migration of the restore rule** starts from 4583 (not 3816), and a later policy or grant for the queue names `erp_ops` too.

## Commands

At most two vitest processes at once. Exit codes come from the command itself.

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile`; `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 each | with 4583 to 4585 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` (final files) | 0, 0, 0 | `check` was red once more by a variable my own new test read; the test is corrected |
| `node tools/checks/frozen.mjs` | 0 | 54 files |
| `node tools/checks/frozen.mjs --reviewed` | 1 | only the missing review of this merge |
| `packages/db` (final files) | 0 | 263 files, 5,911 passed, 1 skipped by its own condition |
| `packages/server-admin`, in three parts | 1, 1, 1 | 279 files, 11 tests red, all by both sides together; repaired, those files green since |
| `packages/jobs`, `packages/server/test/{isolation,background,jobs}` | 1 | 147 files, 5,649 passed, 2 failed (`config-state`); repaired, green since |
| `apps/admin`, `tools/{checks,db,dev}` and others | 1 | 127 files, 3,366 passed, 1 failed (`archive-registry`); repaired, green since |
| `tools` | 0 | 278 files |
| the changed tests of `server-admin` and `server`, `tools/checks` | 1 | 50 files, 1,243 passed, 4 ran out of their 5 s in `export-delete` beside the run of `packages/db`; alone all 52 pass |
| split (`ERP_TEST_ENV=split`): restore, `ops-role`, `queue-figures` of `packages/db`; restore, `ops`, `waves`, `archive-keep*`, `lost-files` of `packages/server-admin`; isolation `tenant-restore`, `lifecycle` | 0 | 68 files, 808 |
| slow: registry, hosts, migrate, regions, leaks, archive-drop, `tools/db` | 1 | 41 files, 4 red by counts (a fifth credential, the lines of the states); adapted, green since |
| slow of `packages/server-admin` (`archive`, `delete-all`, `rollouts`, `fleet`, `record-type-moves`, `export-full`, `lifecycle/stack`) with all of `ops`, `fleet`, `rollouts` | 1 | `registry-rows` was red (repair 9 came from it) and is green; only `lifecycle/stack.slow.test.ts` stays red, 8 of 14, as known (T12HS17) |
| `playwright test e2e/a11y/staff-care.spec.ts e2e/admin` | 0 | 43 |

## Not verified

- The whole `pnpm verify` in one run, the whole split run, the KPIs, the rehearsals, the other browser suites, a hosted database.
- `packages/server-admin` in one piece after the last repairs: only the files named above ran again.
- A whole restore of a database in state B; the rule and its functions were tried there, the engine was not.
- The independent review of this merge.

Deviations: two merge commits, as the coordinator asked. Tests were adapted where both sides together change the right answer; each is in the diff of the repairs, and none was skipped. Rule 14: no search, nothing generic was written.

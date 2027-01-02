VERDICT: APPROVED

Independent review of the join of main `2efc83bb8f` into track T12H: merge `d139ddcc9e`, repairs
`c1534cfb0c`. The reviewer did not see the work, read the diffs against both parents before the
author's report, and changed nothing but this file. No MUST. Two SHOULD and five LATER follow; none
of them stops the next step. The unfinished T12HS08b (`e1872c0eaf`) was not judged.

Frozen contract files this merge changed, by full path:

- `/home/user/System_infra/docs/contracts/tenancy.md` (§2.5: both sides' texts in one paragraph, and
  one sentence that neither side had; see S1). Its manifest `tools/contract-frozen.json` was made anew.

Two more frozen files differ from one parent and are that of the other, unchanged by the join:
`packages/blocks/test/contract/hooks.test.tsx` (main's) and
`packages/db/test/contract/platform-api.test.ts` (the track's).

## MUST

None.

## SHOULD

**S1. The new sentence of tenancy.md §2.5 is recorded by a merge line alone.**
`docs/DECISIONS.md:19877` is a merge line (`merge of: 9f1280cb..., 057e429e...`). `docs/HOWTO.md:644`
to `:649` lets a merge line stand without clause and review "because both sides have theirs", and
says "Anything else is a change and needs its own record and review". The merged paragraph holds one
sentence neither parent has: main's "a table on which `erp_admin` holds `INSERT` and `DELETE`" became
"the role that holds the staff side's rights in that database (`staff_reach.staff_role()`: ...)".
The clause and the reason stand in prose at `docs/DECISIONS.md:19878` and `:19879`; the review is this
file. The sentence was read and tried (see "The sentence" below): it is true in both states and
loosens no clause. Repair wanted: one line at the end of `docs/DECISIONS.md` that names
`autobuild/reports/T12HmergeMain8.review.md` as the review of that sentence. The file and its hash
need no change; `node tools/checks/frozen.mjs --reviewed` is green as it is.

**S2. A whole restore run in a database in state B has not run anywhere.**
The author says so, and it is still so. What was tried here is the database side: the rule, a page
and a swap as `erp_ops`, the refusals, the give-back. The engine (`packages/server-admin/src/restore/`)
opens by the reach and asks no privilege of `erp_admin` by name (searched), so nothing known is wrong;
but the repair exists for exactly that run. Repair wanted: one case that runs the engine on a
`scratchInState('B')` database, in the step that owns the restore in state B (T12HS16b names
`rule.test.ts` already).

## LATER

**L1. A file that names `erp_admin` and arrives in a database already in state B leaves `erp_ops`
more than meant, and the rule follows it. The track's own, older than this merge.**
Tried: a new database, the tenant files before 3002, `flipToOps`, then every other file. Against a
new database in state A, `erp_ops` holds `UPDATE, DELETE` on `tenant.experiment_events`
(`packages/db/migrations/tenant/4301_tenant_experiments.sql:141` takes them from `erp_admin` by
name), `DELETE` on `tenant.experiments` (`4305_tenant_experiments_repairs.sql:8`) and every right on
`tenant.restore_stage` (`3810_restore_stage.sql:36`). With 4581 the rule answers `replace` for the two
experiment tables there, `refuse` in state A. `stateBProblems` and `lostRights` report nothing, and a
give-back hands the three to `erp_admin`. 1511 to 1513, 4531 to 4533 and 4105 have their narrowing
files (4535, 4580); these three have none. It needs a flip before the database has all files, which
no command does today (`packages/db/src/ops-reach.ts:1578` does not ask). The stage table gives
nothing more: the swap checks columns and tenant again (`3811_restore_rule.sql:230` to `:270`).
Repair wanted, with the step that builds the flip command: refuse a database with files not applied,
or narrow the three as 4535 does.

**L2. Nothing but a red test keeps a later re-creation of `tenant_fn.rule_of_restore` behind 4581.**
A file of block 38xx would run before 4581 on a new database, be overwritten there, and stay on a
migrated one. `rule.test.ts` catches it on a new database when the new table needs point 2 or 3, and
`docs/HOWTO.md:1668` says it. Repair wanted: a rule in `tools/checks/migrations.mjs` that the last
file by name that re-creates the function is the newest one.

**L3. `apps/admin/src/module-call.ts` (main, TBLK1S07) is a second way from the staff app to the
staff API, and is not in the author's list.** Nothing calls it yet and its catalogue is empty. When it
is wired it must be handed the link of `apps/admin/src/api.ts:85`, or a call that a staff task answers
ends as `CONFLICT task_pending` on the page.

**L4. In state B the migrate run says of 3811 to 3815 "what the file takes from erp_admin was not
taken from erp_ops"** (`packages/db/src/migrate.ts:720`). The five take nothing; 4581 is their
repair. Words only.

**L5. Two faults of main's own, not repaired there; by the rule for a public repository only
number, area and severity stand here.**
- R8-M1: tests of the lifecycle archive; low (a test, no product fault).
- R8-M2: the guard of a tool of the browser tests; low.

## What was judged

**1. The conflicts.** By script over the 46 files both sides changed since `44b7b2e62c`: every line
either side added is in the merge but in `docs/contracts/tenancy.md`, `tools/contract-frozen.json`,
`packages/db/src/role-safety.ts` and `packages/server-admin/src/fleet/locales/en.json`, each read by
hand (one `}` of `lifecycle/delete.ts` is a count of braces, not a line lost). No line a side removed
came back. No path differs from main that the track never touched, none from the track that main
never touched. `git show --remerge-diff` has one edit outside a conflict: `lookAt` takes
`CheckedKind`, which the join needs. The text of `lifecycle_failed` was compared piece by piece: all
eight of main's changes and the track's sentence are in it. No guard, test or decision line is lost.

**2. Migration 4581 and the rule.** It is 3815 word for word but for the role (diffed). Tried in
databases of the reviewer's own:

| Database | Result |
|---|---|
| new, state A | 167 tables: 129 `replace`, 28 `refuse`, 5 `compare`, 5 `leave`; `erp_ops` holds what `erp_admin` holds |
| main's files first, then the track's five (a migrated database of main) | no difference from new: rule, function texts, owners, settings, grants |
| the track's files first, then main's sixteen and 4581, state A | no difference |
| the same in state B | same answers and function texts; the three functions for `erp_ops` alone; `stateBProblems` empty |
| state B with 3811 to 3815 and without 4581 | 119 tables `replace` to `refuse`: the fault the repair names is real |
| flipped after all files, then given back | no difference from new in either state; both roles stage and swap again in A |
| flipped again | no difference |

In every one: `rule_of_restore` and `staff_role()` are owned by `erp_migrator`, no security definer,
`search_path` fixed, `EXECUTE` for nobody but the owner; the three restore functions are security
definer with `search_path = pg_catalog, pg_temp`. In state B, as `erp_admin` and as `erp_client`
every call is `42501` (rule, `staff_role()`, the record read and written, page, swap, clear); as
`erp_ops` the rule and `staff_role()` called directly and the record are `42501`, a page of
`staff_access`, `audit_log`, `payments`, `ads_funds`, `sites` and `pg_class` is `invalid_table`, a row
of another tenant is `wrong_tenant`, a swap of `payments` is `invalid_table`. No app role may create a
temporary table, so nothing can stand before the record. Without the record the rule raises
`STAFF_REACH_NO_RECORD`. Inside one old transaction across a give-back the answer stays `replace`; the
other way round an old snapshot reads A while `erp_admin` has lost its rights, so it refuses. Point 4
can never give more than the role holds itself; points 1 to 3 are by name and the same in both states.

**3. Role check, registry, region sweep, archive, lifecycle isolation test.** `role-safety.ts` is
main's `lookAll` for the track's three kinds; an unsafe role still wins over an error, and a database
that does not answer is an error (`NoAnswerError`), never a pass. `role-check.ts`, joined by git, has
the limit and the signal around the track's check of `erp_ops`. Main's waits in `region-sweep.ts` and
`registry.ts` touch no role; the staff side still returns before them. A question to the registry that
gets no answer is now `NO_ANSWER`: in `reach.ts` only `UnknownDatabaseError`, `SealError`,
`DbEnvError` and a refused login mean "no credential", so it is thrown and never becomes `off` or a
fall-back to `erp_admin`. `archive.ts`: main's new code (`archive-look.ts`, `clearEarlier`, the copy
numbers) reads platform tables and the ops store only; the one tenant read is on the reach. The
isolation test has both imports and all of main's cases.

**4. The author's list.** Searched again: no tenant migration of main names a staff role besides 3811
to 3815; the count of calls that open tenant data per file of `packages/server-admin/src` and
`apps/admin/server` is the same before and after; no new opening by role in `packages/db/src`,
`packages/server-admin/src`, `apps/admin/server`, `packages/jobs/src` or `tools` but `loadDbEnv('admin')`
in `tools/e2e/rollout-tick.ts` and `tools/seed`; no new code that names a staff role (51 places
before, 51 after); `staffTenantDb(` 9 before and 9 after; no new tick, claim, staff job or staff
procedure; `archive_refused` asks two more codes on the platform. `apps/workspace` serves the client
API as `client`. The list lacks L3 only.

**5. The sentence.** True: it says what 4581 does, and the probes of point 2 show the same tables in
both states. It loosens nothing: in state A it is main's sentence, and in state B the role it names
is the only one that may run the functions. §2.5 otherwise holds both sides whole (word diff against
each parent). `frozen.mjs` and `--reviewed`: green, 54 files.

**6. The named reds.**
- `archive.slow.test.ts`, 2 cases: proven by trial. Red here on 31 December at 22:38 UTC with the
  author's signature (five runs for four, `too_recent` for `y2025m11`), green on 1 January at 00:01
  UTC, nothing changed between. The test file is main's, unchanged.
- The 15 cases that ran out of 5 s: both files are green in a run of one process
  (`unconfirmed-facts.test.ts` 39 tests, `marked-notice.test.ts` 6). Load, as the author says.
- `ads-manager-sign-in.test.ts`: green in the same run.
- `stack.slow.test.ts`: not run (known, T12HS17).

The repairs 3 and 4 were read and tried: the guard refuses an address of `erp_ops` that leads
elsewhere, also one with an id; with only part of the `OPS_` addresses set the product cannot open as
`erp_ops`, so the guard is right to skip them. No restore run ends with `database_unreached`
(`engine.ts:1094`, `:1130`), so the changed test of the page loosens nothing.

## What ran

| Command | Result |
|---|---|
| `pnpm verify` | typecheck, lint and check green (17 s, 49 s, 187 s); the tests were stopped by the reviewer's own limit of 40 minutes with 1,743 files passed and none failed |
| the other 2,204 files of `vitest list`, one process | 2,161 passed, 42 skipped by their own conditions, 1 failed: 134,147 tests passed, 3 failed (R8-M1), 80 skipped |
| the failed file again on 1 January, 00:00 UTC | 19 of 19 passed |
| `ERP_TEST_ENV=split`: `packages/db/test/restore`, `ops-role/narrowed`, `ops-role/flip`, isolation `tenant-restore`, `server-admin/test/restore/swap` | 8 files, 118 tests passed |
| `ERP_SLOW_TESTS=1` `archive.slow.test.ts`, twice | 2 of 5 failed on 31 December 22:38 UTC; 5 of 5 passed on 1 January 00:01 UTC |
| `node tools/checks/frozen.mjs`, and `--reviewed` | green, green |
| two probes with `tsx` in 9 databases named `rev8_*`, all dropped | the table of point 2 and L1 |
| one probe of the guard of `rollout-tick.ts` against four sets of addresses | as said under the repairs |

So every test file of the default run ran once and is green, but not in one `pnpm verify`.

## Not verified

- `pnpm verify` in one run to its end; the whole split run; the KPIs; the rehearsals; the browser
  suites; the slow suites other than `archive.slow.test.ts`.
- A whole restore by the engine in state B (S2), and the shared test databases in state B:
  `rule.test.ts` asks the catalog for `erp_admin` there, which the author leaves to T12HS16b.
- The tick of `tools/e2e/rollout-tick.ts` itself; a standby pair; any hosted database.
- The line order of `docs/DECISIONS.md`, `autobuild/FINDINGS.md` and `docs/HOWTO.md` beyond "no line
  lost" and the conflict hunks read.
- T12HS08b.

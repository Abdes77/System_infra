VERDICT: APPROVED

Independent review of the join of main into track T12H: merge `8372ec6540` (main `5a021f0f7d` into `2cb2f80cb4`, 38 conflicts) and repairs `a2930e671e`. I did not see the work. I read the remerge diff and the repair commit before the author's report and compared its claims last. No product file, test or check was changed by this review.

Frozen contract files changed by this step: `docs/contracts/tenancy.md` (§1.7 and §2.5 joined) and `packages/db/test/contract/platform-api.test.ts` (both sides' cases). `tools/contract-frozen.json` was made anew.

## Findings

### MUST

None.

### SHOULD

1. **A check lost some of its reach by accident: `tools/checks/migrations.mjs:191-202`.** The repair added main's five files (3002, 4322, 4502, 4504, 4610) to two lists. They belong into `namedStaffRole` (line 169 ff.) only. The second list, `ruleBeforeStaffRole`, holds the files that made `tenant_fn.rule_of_restore` before 4581, and the comment above it says "Never add a file". None of the five makes that function.
   - Evidence: I copied the fixture `restore-rule-no-staff-role` to a scratch folder. Named `4690_other.sql` the check refuses it. Named `4502_sites.sql` the same text passes: "migrations ok".
   - Nothing is wrong in the product: the five files are merged and cannot change. But a guard does less than it did, and the next session that adds a file will copy the pattern.
   - Repair wanted, with the next commit of the track: take the twelve lines out of `ruleBeforeStaffRole` again, and add a case to `tools/checks/test/migrations-roles.test.ts` that the list holds 3811 to 3816 and nothing else. The author's report says nothing of the second list.
2. **A failed deletion that is given back by a host without the reach loses the events that waited** (`packages/server-admin/src/lifecycle/delete.ts:1172-1200`, `waiting-events.ts:13-32`, `tick.ts:42-44`). By reading, not tried.
   - Step 0 of the tick runs the owed cleanup on every host. `giveBackFailed` opens the workspace and takes `closedHere` out of the cursor in one transaction, and then sends the events by the reach. `sendWaitingEvents` catches every error, `TenantReachOffError` too, and writes one log line. The cleanup then counts as done, so no other host sends them. The comment in `tick.ts` says so; the report does not.
   - Nobody is hit in state A, where a host without the address of `erp_ops` falls to `erp_admin`, and every database is in state A. In state B, with the cron route on a host that has no `OPS_*`, whichever host comes first decides.
   - Repair wanted before any database goes to state B (T12HS09a owns `waiting-events.ts`): ask the reach before the transaction, and let a `TenantReachOffError` leave the cleanup owed (`CleanupOwedError`), so that a host that reaches the database does all of it. With a case in `test/ops/ended-reach.test.ts`.

### LATER

3. **The number 4699 is free, but not without an owner.** No branch on GitHub holds a file or a plan with 4586, 4587 or 4699 but this track's own (and `claude/coord`, which carries this track). `autobuild/specs/TAS7/SPEC.md:4` reserves 4690 to 4699 and says "No migration". So nothing collides today. The report calls 4699 "the last number of that file's block"; it is the last of TAS7's. Wanted: one line on the board, so that TAS7 takes 4690 to 4698 if it ever needs one.
4. **`experiments.stop` of a tenant's test can lose its staff audit row** (`packages/server-admin/src/procedures/experiments.ts:551-564`). Main wrote the row before it read the test again. The task reads first, and when that read fails the task fails and the request records nothing, though the stop stands. `decide` and `undo` are safe: `afterMove` keeps the row. The tenant's own log names the staff member all the same, and so does `staff_task.queued`. It came with T12HS08c, not with this merge. Wanted: `stop` through `afterMove` too.
5. **Comments.** `packages/db/src/env.ts:353` is longer than the lines around it, and `packages/server/src/sites/store.ts:1054` still tells the caller to open the tenant as `'admin'`; the author lists the second.
6. **Faults that exist in main and are not repaired there** (details are not written here):
   - M-1, area: the local test infrastructure of the tenant restore. Severity: medium for tests run side by side, none for the product.
   - M-2, area: a test of `packages/db` that compares times. Severity: low.
   - M-3, area: the command that restores a backup. Severity: low, nothing fails today.

## What I judged, and how

1. **Every conflict.** By script over the 85 files outside `autobuild/` that both sides changed: each line a side added that is not in the joined file. 24 code and test files had such lines and I read each one. They are imports, comments and signatures both sides changed, code that moved (`purgeTenantData`, `sendWaitingEvents`, `staffRowsOf`), and code one side replaced on purpose. Files only one side changed are byte for byte that side's in the merge commit, but for `staff-tasks/kinds/experiments.ts` and `lifecycle/waiting-events.ts`, which the join needed.
   - Main's case of eight refusals and its three cases in `logged.test.ts` stand in `test/staff-tasks/kinds.test.ts` and ask more there: every kind for a tenant B beside A, a deletion under way, a row of the log that cannot be written.
   - `lifecycle/notice.ts` asks for more than main (`gone_at <= created_at`), because here a notice may be told on a host that did not withdraw first. `lifecycle/auto.ts` looks at a day that moved on at every host that gets to the notices. Both are right.
   - The two merge lines of `docs/DECISIONS.md` that became change records keep version, clause, reason and review.
2. **Main's guards still bite.** By trial (below): websites, applies of offers, the proof of a deletion. The suites of sites, experiments, isolation and security pass on the joined code, and so do main's suites of the end of a workspace and of personal layouts in `packages/db` and `packages/server-admin`.
3. **Migrations 4586, 4587, 4699, by trial** on two probe databases of my own (one in state A, one in state B that was given back afterwards), as each login:
   - No staff login writes a yes (`SITE_NO_YES`), `erp_client` clears no version (`SITE_STAFF_ONLY`), the staff login clears it. Nobody writes into tenant A while set to tenant B, or sees a website of it.
   - No login deletes from `experiment_applies`; neither staff login reads `assistant_turns`; an open tenant is not purged (`not_closed_for_deletion`); nobody switches triggers off.
   - `erp_ops` holds in state A and B exactly what `erp_admin` holds in state A: 197 entries over the tables of `tenant` and the functions of the tenant side. In state B `erp_admin` holds none. After give-back both hold the same 197.
   - Both functions keep the owner `erp_migrator`, `security invoker`, `search_path = pg_catalog, pg_temp`, and no right for anybody but the owner. They differ from 4502 and 4504 in the three tests of the role alone (`diff`).
   - 4586 refuses what it does not know for a yes, but for a stop and a clearing it refuses `erp_client` only. That is right as long as no other login holds a right on these tables. None does (`relacl` read).
   - New against migrated: `ops-role/narrowed.test.ts` applies every file after 3001 in state B and compares with a new database; it passed twice here. It shows the gap first (`erp_ops` held all four verbs), so it is no empty proof. The order is right: 4587 runs behind 4322, 4699 behind 4610, and both change nothing in state A.
4. **Registry, role check, sweep, probe, migrate, queue, lane.** Main changed none of them but the role check, which got a time limit. The joined role check asks all three kinds within it. `ops` reads its own names only, and a missing one is an error. A database that does not answer is an error in `reach.ts`, never `off`. In state B nothing falls back to `erp_admin`. A sealed credential that does not open gives a line with the id and the role only. The local stack hands `OPS_*` to the staff API and the staff worker alone, and the website app gets them empty. `foreignDbUrls` names them.
5. **The moves to the reach.** The events of a workspace given back, the question of a deletion past its line, the access phase of a restore and the closing of tests name no role and run inside `withTickReach`. `askAgain` lets a `TenantReachOffError` through, and every other catch around a tenant database in `delete.ts` and `open-refunds.ts` does too, but for finding 2. In the access phase the first failure of the count is swallowed on purpose (access that must end does not wait) and the second try raises it.
   - **The three new staff tasks:** the permission is that of the procedure, the modes are `read`, `write`, `write`, the access `tests_read` and `tests_write`. The runner writes the tenant's row first, then comes the record of the look, then the work. A repeated call gets the answer of its task; a write never runs twice.
   - **My own search for openings** (one or several lines, role named or a variable, `packages/*/src`, `apps`, `tools`) found none beyond the author's table.
6. **Contract.** Compared word by word with both parents: nothing of either side is missing but the words the other side changed on purpose, and nothing is looser. Each changed clause is true by the trial above.
7. **The reds the author names.**
   - "Out of shared memory": the cause he names is right and now proven. It comes from the test infrastructure, not from a product transaction (M-1). One part alone passes: both parts of `packages/server-admin`, one after the other, are green here, and that is how the gates of the track run them.
   - The server has the defaults everywhere: 64 locks for each of 100 connections, in the local cluster and in the image of GitHub's workflow. Nothing in the repository sets another value.
   - The widest product transactions, `tenant_fn.purge_tenant` and the look at what is left of a tenant, hold about 870 locks each, and two in one database share most of them. A hosted database does not run out by them.
   - The time-outs of `packages/db` came from the load: run whole and by itself it is green. My first run had one red (M-2) while I sampled the locks beside it; alone and in a second whole run it passes.

## What I ran

| Command | Result |
|---|---|
| `packages/db` whole, with my sampling of the locks beside it | 289 files: 6,672 passed, 1 failed (`platform/ended-cost`), 1 skipped |
| that file alone | 3 of 3 |
| `packages/db` whole, again, alone | exit 0: 6,673 passed, 1 skipped |
| `packages/server-admin --shard 1/2`, then `--shard 2/2` | exit 0 and 0: 307 files, 5,322 passed, 4 skipped |
| `packages/server/test/{isolation,security,sites,experiments}`, `packages/jobs`, `tools/checks/test` | exit 0: 229 files, 8,340 passed, 3 skipped |
| `pnpm typecheck`, `pnpm check`, `pnpm lint` | 0, 0, 0 (379 fixtures of 52 checks) |
| trial of the three migrations, trial of the locks, trial of the check of finding 1 | as above; every probe database dropped |
| `node tools/checks/frozen.mjs` | 54 files match |

The product files are those of `a2930e671e`; `a0592bbfbb`, which came meanwhile, changes `autobuild/` only.

## Not verified

- Finding 2 by a trial: it needs a test file in the repository.
- The split run, the slow suites, the browser suites, the local stack, the KPIs, the rehearsals, a hosted database, the whole `pnpm verify`.
- `packages/server` outside the folders named above, and `apps/*`.

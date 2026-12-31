STATUS: DONE

T12H: main 2efc83bb8 (bundles 17, 18 and 20 with TIMPS2, TUI16, TUI19, TINB4 and TBLK1; the restore rule, the role checks and the look at archived files) merged into `691034252b`, commit `d139ddcc9e`; the repairs are the commit after it. The work in progress of T12HS08b (`e1872c0eaf`) is in it whole, neither finished nor judged; no test is red because of it.

Verify: open, GitHub or the full verify of the next step decides on this commit. What ran here stands under "Commands".

## The conflicts

| File | Resolution |
|---|---|
| `apps/admin/src/api.ts` | Our comment on the repeated call, main's import of `HealthStateValue`. |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/HOWTO.md` | Both sides whole. In `DECISIONS.md` main's lines come first where they go on with the list before them; our two sections stand at the end, then a new one. The line of `pnpm db:parts` is main's (it now needs the ops store), ours of `pnpm db:ops-reach` stands behind it. |
| `docs/contracts/tenancy.md` §2.5 | Both texts in one paragraph: who may run the functions (ours) and which tables they take (main). **One sentence is new:** main's "a table on which `erp_admin` holds `INSERT` and `DELETE`" names the role that holds the staff side's rights in that database (repair 1). Recorded with a merge line; the reviewer reads that sentence. |
| `tools/contract-frozen.json` | Made anew by `node tools/contract/record.mjs`. |
| `packages/db/src/region-sweep.ts`, `registry.ts` | Both: main's waits with an end (`ListWait`, `PENDING_SHARE_MS`, which replaces `LIST_SHARE_MS`), our `isStaffSide`, `SERVED_KINDS` and `SERVED_STATES`. |
| `packages/db/src/role-safety.ts` | Main's look at all databases side by side (`lookAll`), for our three kinds: `lookAt` takes `ops` too. Our `check()` is gone, as main's was. The merge that git made by itself in `role-check.ts` was read: the time limit covers the check of `erp_ops`. |
| `packages/server-admin/src/fleet/locales/en.json` | Main's longer text of `lifecycle_failed` with our sentence on `snapshot_live_refused`. |
| `packages/server-admin/src/lifecycle/archive.ts` | Two imports. The rest git joined, and it was read as a whole: main's copy numbers, `clearEarlier` and the look at the files use platform tables and the store only; the one read of a tenant stays on the reach, and a database that turns off still ends the slice as `unreached`. |
| `packages/server/test/isolation/lifecycle.test.ts` | Both imports. |

- **The run's own files** (`plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `GITHUB_VERIFY.md`, `steps/`) are as before; `ab.mjs`, `ORCHESTRATOR.md` and `RULES.md` are main's; `git diff --no-renames --stat origin/main -- autobuild/archive` prints nothing.
- **Compared by script** with both parents: 46 files were changed by both sides. All lines both added are there but for four files, each named above (`tenancy.md`, `role-safety.ts`, `en.json`, `contract-frozen.json`). No path differs from main that this track never touched, and none of ours is lost.

## Broken only by both sides together, repaired

1. **In a database in state B no tenant could have been restored.** Main's rule of the restore functions (`tenant/3811` to `3815`) lets a table through when `erp_admin` may write it. In state B that role holds nothing, so the rule refused every table no other point names, and a restore ended as `invalid_table`. The new `tenant/4581_restore_rule_staff_role.sql` makes the function once more, word for word but for the role, which it asks of `staff_reach.staff_role()`. Nothing changes in state A, where every hosted database is. New case in `packages/db/test/ops-role/narrowed.test.ts`: the gap, then the same answers in B as in A for every table, a page and a swap as `erp_ops`, `42501` as `erp_admin`, the record of the rights clean. `rule.test.ts` puts its probe in the place of the new expression and asks that the rule names neither role.
2. **The five files name a staff role,** which `pnpm check` refuses. They are in the list of `tools/checks/migrations.mjs`, with a line in `docs/DECISIONS.md`. The two grants of 3811 are handed on to `erp_ops` in state B by the migrate run itself (same case).
3. **The guard of the browser tests' `tools/e2e/rollout-tick.ts` did not look at the addresses of `erp_ops`.** It says it works on `erp_e2e` only, but in our tree the tick opens a tenant as that role: an address that led elsewhere would have passed. It asks for them too, with cases in `tools/test/rollout-tick.test.ts`.
4. **Main's page of a restore had no words for our code `snapshot_live_refused`** (red in `tenant-restore-start.test.tsx`). It has those of a platform that is not set up correctly. `database_unreached`, the second code the test found, ends no run (`errors.ts`, `engine.ts:1094`), so the test counts it to the codes "that leave the run where it is", beside `swap_busy`.

## Looked at, nothing to repair

- **New tenant migrations** 3630 to 3639 and 3734: new tables, columns and an index; no role named, no right taken. In state B `erp_ops` gets the tables by the default privileges, as in state A.
- **Ticks, alert rules, jobs, claims:** main brought no new tick, no new rule and no job of the staff side; `archive_refused` asks for two more codes, on the platform. The new jobs (`inbox.leads.assess`, `inbox.leads.merge`) run in the queue `automation` as the client.
- **Role check, region sweep, registry:** a question to the registry now ends after 35 s with `NO_ANSWER`. The reach takes it as "does not answer", an error, never as `off`; nothing on our side compares the old code.
- **The deletion:** lost files of posted documents are read by `readDocuments`, on the reach; a `TenantReachOffError` goes through it.
- **Lists:** restore manifest, export columns, `logged.test.ts`, `outside`, `inputs`, surface of the platform functions, queue accounts: green, nothing unlisted. No new staff procedure; `tenants.delete` and `tenantConfig.rollback` have one more optional input each.
- **`apps/workspace`** serves the client API with the role `client`; no staff code.

## New openings of a tenant database by staff or background code

**None in product code.** The number of `staffTenantDb(` in `packages/server-admin/src` is the same as before (9), and no `getTenantDb(id, 'admin')` came. What was open stays with its step (`T12HmergeMain7.md`).

| Where | What | Open step |
|---|---|---|
| `packages/db/src/tenant-db.ts`, `withReportingConnection` | a connection of its own to a reporting copy, in no pool; `client` only | T12HS12: its refusal sits where pools are handed out, so it must stand here too |
| `tools/e2e/rollout-tick.ts` | the rollout tick from outside, by the reach | none needed; T12HS10 changes what it runs |

## What the open briefs need (not changed)

- **T12HS09a:** `tenants.delete` has the input `acceptLostFiles` (a reason, a number). The count stays before `deletionToRun`; the reason belongs into no task row. `staffCall` of `e2e/care-pages.ts` calls `tenants.create` with a plain `fetch` and expects 200: once that may answer `task_pending`, the helper has to follow it (the brief forbids `e2e`).
- **T12HS09b:** (a) with `acceptLostFiles` the request's audit row is written in the transaction of `deletionToRun`, before anything runs, and none at the end: "one audit row for each request" holds, "writes its audit row" at the end does not for this one. (b) A deletion that met lost files answers `CONFLICT` `document_file_missing` or `document_file_altered` with four `fields`: the operation, missing, altered, of how many. (c) A deletion that is taken over loses what an earlier request had accepted.
- **T12HS10:** the staff app has pages for waves and change sets now (`apps/admin/src/routes/waves/`, `change-sets/`), and `e2e/a11y/staff-care.spec.ts` runs a wave and its rollback through `rollout-tick.ts`: one-offs must not show there, and that journey belongs to the check list. `pinToTemplate` of `e2e/db.ts` changes pins in the tenant's database only, so the reported row is wrong until the first upgrade; the journey is green with it.
- **T12HS12:** `withReportingConnection`, above.
- **T12HS15:** new uses of `withConn('admin', ...)` or `inTenant('admin', ...)` on a tenant database: `packages/db/test/restore/placements.test.ts:146,225,327,363,440,492,558`, `packages/db/test/restore/rule.test.ts` (:229 to :404, six places), and in `packages/server/test/` `inbox/leads/{job:367,merge-bookings:163,people-key:75,write:303}`, `inbox/notice-cap:140`, `portal/signout:40`, `procedures/inbox-leads:139,306`.
- **T12HS15b:** `role-safety.ts` is built anew: the databases of the registry go into `lookAll` as looks with their own time limit, and a list that never came must refuse (`onListFailed`, as in `checkClient`).
- **T12HS16b:** `rule.test.ts` asks the catalog for `erp_admin`'s rights (`catalogOf`): right in state A only; in B it asks for the staff role. §2.5 of `tenancy.md` holds for both states already.
- **T12HS17:** tenant `4581` belongs into the list of the track's migrations.
- **A later migration of the rule** starts from 4581, not 3815 (`docs/HOWTO.md` says so). Track TS10B, which owns the rule, has to know: a file of its block 38xx would run before 4581 on a new database and be overwritten, and after it on a migrated one and bring the fault back.

## Commands

At most two vitest processes at once. Exit codes come from the command itself.

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile`; `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 each | twice, the second time with 4581 |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` (final files) | 0, 0, 0 | lint 63 warnings; 346 fixtures of 52 checks. The first `check` was red by the five migrations (repair 2) |
| `node tools/checks/frozen.mjs`, and `--reviewed` | 0, 0 | 54 files. `--reviewed` needs the whole history: this clone was shallow, so I ran `git fetch --unshallow` |
| `packages/db` | 0 | 247 files, 5,657 tests |
| `packages/server/test/{isolation,jobs,background}` | 0 | 115 files, 5,183 |
| `packages/server-admin`, in three parts, all of it | 0, 0, 0 | 50 + 61 + 148 files, 883 + 539 + 2,473; 3 files skipped by their own conditions |
| `apps/admin` | 1 | 58 files, 1,779 passed, 1 failed: repair 4; the file is green since |
| `tools` | 1 | 273 files, 5,889 passed, 1 failed: `ads-manager-sign-in.test.ts` took 5.1 s of its 5 s beside the other run; alone green, twice |
| `packages/jobs`, `packages/server/test/{inbox,online,advertising}`, `procedures/inbox-leads` | 1 | 196 files, 6,614 passed, 15 failed, see below |
| split (`ERP_TEST_ENV=split`): restore and `ops-role` of `packages/db`, restore of `packages/server-admin`, `archive-keep`, `archive-keep-drop`, `lost-files`, isolation `tenant-restore` and `lifecycle` | 0 | 52 files, 648 |
| every changed test file, `tools/checks` and the files that ran out of time, on the final code | 0 | 36 files, 1,104 |
| slow: `archive`, `archive-drop`, `delete-all` | 1 | 17 passed, 2 failed, see below |
| `playwright test e2e/a11y/staff-care.spec.ts e2e/admin` | 0 | 41 |

**The reds:**
- 14 cases of `inbox/leads/unconfirmed-facts.test.ts` and one of `inbox/marked-notice.test.ts` ran out of their 5 s while the tests of `tools` ran beside them. Alone all 45 pass, the longest in 4 s. Main's own code, run on this machine, needs the same (3.5 to 4.0 s), so the join did not make them slower. They have little room.
- 2 cases of `archive.slow.test.ts`: main's own, by the date. The ticks of the test reach into the next month in the last hours of a month. With the test's clock one day back all five pass. Finding T12H-F9.
- `stack.slow.test.ts` is red, as known (8 of 14 cases; T12HS17).

## Not verified

- The whole `pnpm verify` in one run, the whole split run, the KPIs, the rehearsals, the other browser suites.
- Repair 1 end to end: a whole restore run of a database in state B. The rule and the two functions were tried there, the engine was not.
- Whether main alone has the same reds in `archive.slow.test.ts`: by reading, its test does not differ from ours.
- The independent review of this merge.

Deviations: the sentence of the contract that repair 1 makes true stands in the merge commit, one commit before the migration. `git fetch --unshallow` changed no branch. Rule 14: no search, nothing generic was written.

# Review: the names of a deleted workspace leave the hosting (keeper's repairs 19, second piece)

Independent review by an agent that did not see the work, in two rounds on 1 January 2027: the change as first made (commit 89324dbc6d of the branch `local/dom-d1`), then the repairs made after it (commit 7382070527). Subject: the deletion's new phase `names`, the slice answer `hold`, the client's job `domain-release`, migration `2091` with `platform_api.hostnames_leaving`, the alert `deletion_names`. The reviewer looked for ways in which a name stays at the hosting after its row is gone, a deletion is stopped, undone or reported too early, a workspace learns of another's names, or one stuck name holds up others.

This repository is public. Open findings are named by id, area and severity only. The steps, the details and the proposed repairs were given to the coordinator, not written here.

## Verdict

**Ready to merge** (second look, 1 January 2027).

- First round: not ready, one repair short. One finding was medium (K19E2-1): a required suite of the tenant isolation tests was red. Nothing else was above low.
- Second round, after the repairs: K19E2-1 is closed and the suite passes. No finding above low is open. What stays open is left so on purpose (K19E2-5, K19E2-6), is a fault of settings (K19E2-8), concerns tests and one comment (K19E2-10, K19E2-12), or is older than the change and not part of it (K19E2-11).

The heart of the change held in both rounds. In every order of calls that was tried, the rows that name a workspace's domains went only after the hosting was asked and had answered, the note of a connected name was written before that call, an unreachable hosting delayed the last phase and nothing else, and nothing called the workspace deleted before that phase. No cancel, take-over, re-opening or export could begin while the deletion held. The new SQL function answers `erp_client` alone.

## Findings

Final state of each. For a finding that is open, only its area is named here.

| Id | Area | Severity | Final state |
| --- | --- | --- | --- |
| K19E2-1 | The isolation suite of the platform functions, and the test the threat model names for the new function. | medium | closed, with a case of its own; the suite passes |
| K19E2-2 | The job and the hosting's settings in production. | low | closed, with a test; the planted fault fails it |
| K19E2-3 | The order in which the processes of the staff project take this release, and a rollback. | low | closed by a paragraph in `docs/RUNBOOK.md`; code of an earlier release cannot be changed |
| K19E2-4 | The lifecycle tick while several deletions hold: speed of other operations, nothing lost. | low | closed in the code and measured; its test is part of K19E2-12 |
| K19E2-5 | Two runs of the job at the same moment as a new request for a name: availability of that name only. | low | narrowed; what is left is open on purpose |
| K19E2-6 | One older reader of the deletion's phase was not told of the new one; no effect today. | low | open on purpose, recorded in `docs/DECISIONS.md` |
| K19E2-7 | What a deletion that failed keeps after a later one is done. | low | closed, with a test; the planted fault fails it |
| K19E2-8 | Where "production" is decided for the new phase. | low | half closed; the other half is open, a fault of settings only |
| K19E2-9 | Tests of the first round: planted faults that no test caught, and the new test file beside other runs on one database. | low | closed: the four faults planted again all fail a test, and the job can be limited to a test's workspaces |
| K19E2-10 | Documents and comments. | low | closed but for one description of the tick |
| K19E2-11 | Other names of a workspace kept by other providers; older than this change, seen in passing, not verified. | low | open; not part of this work |
| K19E2-12 | Tests of the repairs. | low | open |

## Changed tests

None was weakened, in either round.

First round: `packages/server-admin/test/lifecycle/alert-rules.test.ts` (one rule more in the list, 33 units instead of 32), `packages/server/test/regions/loops.test.ts` (one job more of the deployment), `packages/server/test/isolation/client-functions.test.ts`, `packages/server/test/isolation-inputs/platform-api.ts` and `packages/db/test/client-role.extras.json` (one function more each) only gained entries. `packages/server-admin/test/lifecycle/names.test.ts` was new.

Second round: `packages/server/test/isolation/platform-api.test.ts` gained the name in its pinned list, which is what the pin is for, and a case of its own. In `names.test.ts` one case became stricter (a workspace name and a portal name, four runs against a hosting that does not answer, instead of two workspace names and two runs), five cases were added, and every call of the job is now limited to the test's own workspace, so that two runs on one database do not meet.

## Frozen contract

I reviewed the frozen contract file `docs/contracts/tenancy.md`, in both rounds. It did not change between the first and the second.

It changed by one row in section 3, `hostnames_leaving(region text, limit integer)`. The row is right: the arguments, the five columns of the answer, "`erp_client` only" (the migration takes the right from `public` and from `erp_admin`, the catalog shows no other role, and a test reads the refusal for the staff role), "no procedure calls it" (only the job `domain-release` does), which names it answers (custom workspace names and portal names of closed tenants the region serves, as `sweep_region_tenants` reads the regions, whose deletion is `running` in phase `names`), the order, and `INVALID_LIMIT`. It does not say that a null limit is refused too; neither do the rows beside it. The recorded hash (`a07795ad…`) is equal in the file, in `tools/contract-frozen.json` and in the `CONTRACT` line of `docs/DECISIONS.md`. The change to the contract is justified by the work.

## What was read

First round: `CLAUDE.md`; the whole diff; the whole of `packages/server-admin/src/lifecycle/delete.ts`, `tick.ts`, `names.ts`, the changed parts and the neighbours of `operations.ts`, `alert-rules.ts`, `auto.ts`; `procedures/delete.ts`, `reopen.ts`, `lifecycle.ts`; `packages/server/src/domain-release.ts`, `custom-domains.ts`, `domain-proof.ts`, `adapters/hosting.ts`, `cron.ts`, `routes/cron.ts`, `regions/workspace-host.ts`; migrations `0104`, `2002`, `2090`, `2091`, `3110` (the region functions), `4534`; the wrapper in `packages/db/src/platform-api.ts` and `contract.ts`; the new and changed tests and `delete-support.ts`; the new parts of `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md` (row CF-8 (2091)), `autobuild/FINDINGS.md`, the contract row; `tools/db/global-setup.mjs` before anything was run.

Second round: the whole diff of the repairs: `domain-release.ts`, the changed parts of `delete.ts` and `tick.ts`, the two comments, the new cases of `names.test.ts` and of `platform-api.test.ts`, the new lines of `docs/RUNBOOK.md`, `docs/DECISIONS.md` and `docs/ARCHITECTURE.md`.

## What was run

In a copy of the tree outside the repository, on the shared local test database, named files only, with the copy's global setup switched off (no migration, pruning or rebuild beside the other runs). Each copy was deleted.

First round:
- Pass: `packages/server-admin/test/lifecycle/names.test.ts` (8 cases), `delete`, `procedures`, `settles`, `runners`, `refunds`, `purge-late`, `auto`, `alert-rules`, `tick` (same folder), `packages/server-admin/test/tenants/reopen.test.ts`, `packages/server/test/regions/loops.test.ts`, `packages/server/test/domains/names-end.test.ts`, `packages/server/test/custom-domains-safety.test.ts`, `packages/server/test/isolation/client-functions.test.ts`, `packages/db/test/contract/client-role.test.ts`, `packages/db/test/security/definer-functions.test.ts`.
- Fail: `packages/server/test/isolation/platform-api.test.ts`, one case (K19E2-1).
- `tsc --noEmit` of `packages/server` and `packages/server-admin`, and `biome check` of the changed source files: clean.
- Checks, each alone: `migrations`, `imports`, `db-access`, `staff-jobs`, `job-account`, `runbook`, `env-example`, `frozen`, `findings --report`, `region-sweeps`, `literal-text`, `neutral-words`, `contract`, `markers`, `claude-md`, `layout`, `auth-imports`, `log-tables`, `record-tables`, `personal-tables`, `notify-only`: all pass.
- Throw-away tests (`zz-review-*`, deleted): the job under production settings; the tick with several deletions holding beside a working operation; a deletion that failed while it held and was asked for again; two runs of the job with a new request between them; the table of `settles.test.ts` with the new phase added.

Second round:
- Pass: `names.test.ts` (13 cases), `packages/server/test/isolation/platform-api.test.ts`, `lifecycle/tick.test.ts`, `lifecycle/delete.test.ts`, `lifecycle/settles.test.ts`, `packages/server-admin/test/cron/cron.test.ts`, `cron/parts.test.ts`, `isolation/client-functions.test.ts`.
- `tsc --noEmit` of both packages and `biome check` of the changed files: clean. Checks `frozen`, `runbook`, `findings --report`, `contract`, `imports`, `migrations`: pass.
- Throw-away tests (deleted): the tick with six deletions holding beside a working operation (it now works on that operation at every tick); a deletion that holds, looked at by a process that does not hold.

`pnpm verify` was not run in either round: other runs were using the tree and the database.

In the first round the runs shared the database with another test run, and the job could not be limited to one test's workspaces, so the two could disturb each other (part of K19E2-9); the coordinator was told which files to run again alone. In the second round the job was limited to the review's own workspaces. The deletions that planted faults left holding were finished afterwards; none is left holding.

## What was planted

In a copy of the tree (deleted each time), one fault at a time, each run against `names.test.ts` (some also against `delete.test.ts` or `reopen.test.ts`).

First round, 13 faults. Nine failed a test: the note left out; the note written after the call to the hosting; the row removed although the hosting failed; the wait for a request that may be under way removed; the attempts not reset when the deletion holds; the holding answered as an ordinary wait; the wrong hosting project for a workspace name; the start of the waiting not kept; the names not cleared from the finished operation. Four passed every test (K19E2-9).

Second round. Those four again: all fail a test now. Of the entries of the new phase in four lists of phases, the two that can change what happens fail a test; the other two alone pass, and cannot change what happens to a deletion that was not cancelled. Six faults on the repairs: three fail a test (the refusal in production without a token, the clearing of an earlier operation, the time stamp of a portal name after an error); three pass every test (K19E2-12). Which they are was given to the coordinator.

## What was not looked at

- `pnpm verify`, the browser suites and the other packages' tests.
- Any call to a hosting provider or a hosted database; the provider's real answers (status codes of a removal it refuses) are taken from the adapter's code.
- The move of a workspace between databases or regions beside the new phase: that a move refuses such a workspace was read from the comments of `operations.ts`, not traced.
- A restore of the platform database made while a deletion holds.
- The staff app: it has no screen for an operation's progress; staff read the names through the procedure `lifecycle.operations`.
- The processes of an earlier release were not run beside this one; K19E2-3 is from reading the code of both.
- The names other providers keep for a workspace (K19E2-11) were seen in passing only.
- In the second round, only the delta and what it touches.

## After the review (written by the builder, not by the reviewer)

The reviewer did not see these last changes: a deletion that holds for its names goes on holding whichever process looks at it, as it did in the first round (K19E2-8); a deletion that goes on without waiting for names says so in the log; the test of the tick puts the holding deletions first in the order of the claims and fails when the repair of K19E2-4 is taken out (K19E2-12, in part); the description of the tick is corrected (K19E2-10).

A fourth change came after those (added here on 1 January 2027): since the repair of K19E2-4 the first operation of a tick needed more time than before, so that a short tick began none. The builder's own run found it; the first look of a tick needs again what it needed before this work.

## Third look, by another reviewer (1 January 2027)

By a reviewer who saw neither the work nor the two rounds above. Subject: the changes made after the second round (commit ec6e936a08), how the deletion came out of the two merges with chain F's bundle 23 (7414a61783, 55bf76188e), and a move of a workspace beside a deletion that holds for its names. Head: 64bd5a68af.

### Verdict

**Ready to merge.** No finding is above low, and none needs a repair before landing.

### The change to the tick

When the first due operation of a tick only holds for its domains, the tick passes it by and gives the next one its turn, at most 20 such looks; the first look of a tick again needs no more time than the tick itself has, as before this work, and each later look needs what a slice needs after the parts' reserve.

### The three points

1. **The changes after the second round.** All four hold.
   - A deletion in `names` stays held whichever process looks at it. The fault planted against it fails a test.
   - A deletion that goes on without waiting says so in the log, and the runbook names the line.
   - The test of the tick can fail now: with the loop cut to one look it does.
   - The loop: the parts keep their reserve; no operation is claimed twice in a tick; none is starved for good, since a look moves a holder to the back of the order; nothing is claimed and then left leased without a word; a failed claim is counted and the tick goes on; the summary names the last operation looked at.
   - Three notes are open: K19E3-3, K19E3-4, K19E3-5.
2. **The merges.** The lifecycle source files (`delete.ts`, `operations.ts`, `auto.ts`, `reopen.ts`, `alert-rules.ts`, `tick.ts`) are the automatic three-way merge in both commits, recomputed and compared: nobody edited them by hand. Resolved by hand were documents, `kpi.json`, three test files and the manifest of frozen files; the merged `docs/contracts/tenancy.md` has its own line in `docs/DECISIONS.md` with the right hash.
   - The end of writes added to `deleteTenant` is reached only after `names` and changes nothing for a tenant its deletion closed.
   - No cancel statement reaches a deletion in `names`: each asks for a waiting operation, for an export, or for a deletion that has removed nothing. That includes `extended`, the other withdrawals of the hourly part, the change of retention and the take-over.
   - A reopening is refused.
   - The changed day of deletion is read only before the line.
   - One reader that came with the merge does not know the new phase (K19E3-2); it has no effect today.
3. **A move.** No move of a workspace between databases or regions is built on this branch: the refusal that comments and the design (part 30, 2.21) speak of has no code, neither at a move's start nor later (K19E3-1). What the code does have:
   - the tenant's own database refuses a deletion at its line for a tenant that somebody else holds closed (`packages/db/migrations/tenant/3002_deletion_proof.sql`, `packages/db/src/purge.ts`, `lifecycle/delete.ts`), so such a deletion never reaches `names`;
   - a restore (`restore/engine.ts`) and a reopening (`procedures/reopen.ts`) refuse a tenant whose deletion began, `names` included.

### Findings

Open findings by id, area and severity only; the steps and the proposed repairs were given to the coordinator.

| Id | Area | Severity | State |
| --- | --- | --- | --- |
| K19E3-1 | A move of a workspace beside a deletion past its line: described, not built. Older than this work. | low | open; for the track of the move |
| K19E3-2 | A second reader of the deletion's phase that came with the merge; no effect today. | low | open |
| K19E3-3 | The lease of a holding deletion after a tick that had no room; no effect. | information | open |
| K19E3-4 | Speed of other operations while very many deletions hold at once; none is starved. | information | open |
| K19E3-5 | Where the last change to the tick is tested. | low | open |
| K19E3-6 | What the new log line says. | nit | open |

### What was run

In a copy of the tree outside the repository (deleted), on the local test database, named files only, with the copy's global setup switched off.

- Pass, 17 files, 1,444 tests: `packages/server-admin/test/lifecycle/` `names`, `tick`, `delete`, `line`, `auto`, `auto-switch`, `alert-rules`, `settles`, `procedures`; `test/export-delete/delete-cancels`, `test/revenue/deletion`, `test/cron/cron`, `test/cron/parts`, `test/tenants/reopen`; `packages/server/test/isolation/` `lifecycle`, `platform-api`, `client-functions`.
- `tsc --noEmit` of `packages/server-admin`: clean. Checks `frozen`, `contract`, `runbook`, `migrations`, `imports`, `db-access`: pass.
- Both merges recomputed with `git merge-tree` and compared with the recorded commits.
- Two throw-away tests (deleted): a tick that has no room left for a slice meets a holding deletion; the hosting row of a holding deletion is rewritten by the database's owner.

### What was planted

In the copy, one fault at a time.

- The first look of a tick needs slice time again: one test fails, in another file than the tick's own (K19E3-5).
- One look per tick only: fails a case of `names.test.ts`.
- The phase `names` asks the process's own setting again: fails a case of `names.test.ts`.

The deletions that the planted faults left holding were finished afterwards; none is left holding for names.

### What was not looked at

- `pnpm verify`, the browser suites, the tests of other packages.
- Chain F's bundle 23 beyond the files of the deletion.
- The findings of the two rounds above; they were not checked again.
- Any call to a provider or a hosted database.
- Two real processes beside each other; the tick with very many holding deletions (K19E3-4 is from reading).
- The move itself, which does not exist here.

### After the third look (written by the builder, not by the reviewer)

No product code changed. `packages/server-admin/test/lifecycle/tick.test.ts` has a case of its own for the first look of a short tick (K19E3-5); it fails when the change is taken out. `docs/DECISIONS.md` names the second reader (K19E3-2).

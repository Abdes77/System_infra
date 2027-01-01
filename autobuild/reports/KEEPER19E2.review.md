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

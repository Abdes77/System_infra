VERDICT: APPROVED

# TUI01, merge of main (1cc33ca42 and 0753bcb72): review of the server half

Independent review, 24 December 2026. Subject: merge commit `1cc33ca42` (parents `d67d88710`, the branch, and `f1fd90d20`, main) and `0753bcb72`. Half: permission and sign-in code on the server, and lines dropped from main anywhere outside `apps/client`. Reviewed in the worktree `review-a` at `46f9c4acb`; outside `autobuild/` that tree is identical to `520c91500`. Nothing was committed or pushed, no product code was changed. One test was added (`TUI01-merge1-server.tests.patch`, beside this file).

No MUST finding. One SHOULD (a missing test, supplied) and notes.

## Answers to the questions of the task

- **Main's directory (SCIM) rules, device checks and limits are kept whole.** `git diff f1fd90d20 520c91500` of `procedures/members.ts`, `org.ts`, `device.ts` and `connections.ts` has added lines only (12, 24, 12, 12): the import of `registerShellEntries` and the entries. No line of main is gone. `device/check.ts`, `middleware/context.ts`, `middleware/rpc.ts`, `middleware/session.ts`, `shell/navigation.ts` and `context.ts` are main's files, byte for byte. In `device.ts` the branch's old copies of `checkIds`, `readablePolicy` and `byType` are dropped and no import is left over.
- **`me.shell` and `shell.module` answer per tenant and per user.** Entries: the tenant's features and the member's published grants or policy (`shell/answer.ts:75-80`, `shell/rights.ts:21-32`). Locks: the same right, or the billing user signed in by themselves (`rights.ts:39-42`), never in a workspace that is read-only or shut (`locks.ts:76-77`). A support session is never the billing user (`rights.ts:7-9`); it sees what the member's grants give. `shell.module` answers `NOT_FOUND` for everything `me.shell` does not show locked. A session of another workspace gets 401; an API key cannot reach either procedure (`tenantContext` needs a user, and neither is `publicApi`); portal users have their own request path and tables. `payer` is the workspace's own billing user, found through the caller's session (`billing.ts:54-63`), which `billing.status` already tells every member.
- **Nothing of a tenant or user is cached across tenants or users.** `shell/plans.ts` keeps the public plans for five minutes for the process: platform data without anything of a tenant. The module settings reader lives with one request context (`settings-module/resolver.ts:209-234`). `loadAccess` in `locks.ts:111-115` is called with the member's own id; its cache key holds tenant, version, features, role ids and the member's policy shape (main's `loader.ts`).
- **Callers.** `buildMe`: `me.get`, `device.open`, and main's two tests in `test/assistant-files`. `shellOf`: `buildMe` only. `locksOf`: `locksWithPages` and `shell.module`. `payerOf` and `priceView`: `billing.status`, `billing.plans`, `shell.module`. `registerShellEntries`: ten handler files and `shell/answer.ts`. No staff package (`apps/admin`, `server-admin`, `api-contract-admin`, `blocks-staff`) uses any of them or the new contract types; those four trees are identical to main.
- **Lines removed from main outside `apps/client`.** Of the 2,521 files main changed since the merge base, every one the branch did not also change is main's blob. Of the 18 files outside the client that both sides changed, the removed lines are: `docs/ARCHITECTURE.md` 1 (the row of `me.get`, extended by `shell`); `e2e/helpers.ts` 1 (import, now with `expect`); `packages/i18n/src/init.ts` 11 and `test/i18n.test.ts` 1, `packages/blocks/.../tabs/Component.tsx` 2 (each exactly the branch's own change of TUI01S03, compared line by line with `git diff 4af85186c d67d88710`); `test/billing-stage/matrix.test.ts` 1 (the list of reads, extended by `shell.module`). The other twelve have no removed line. `autobuild/kpi.json`, `pnpm-lock.yaml`, `.claude/`, `tools/`, `packages/db`, `packages/permissions`, `packages/records` are identical to main. The other files with removed lines (59 files that only the branch changed: `procedures/billing.ts`, `builder.ts`, `me.ts`, `shell/settings.ts`, seven browser specs, `packages/ui`, `packages/runtime`) are the branch's own steps on code main did not touch since the base; each merged blob equals the branch's.
- **No test of main is dropped outside `apps/client`.** Under `packages/server/test` the diff against main is the branch's eight new files and the one line of `matrix.test.ts`.
- **`packages/server/test/isolation/world.ts`** is main's blob (`1b0e40a86`) at `f1fd90d20`, at `HEAD` and on disk: `fingerprint` is main's whole function.
- **The merger's claims** in `MERGE1.md` about the server, the contract, the runtime, `e2e/helpers.ts`, the lock file and "no test asserting the old menu among main's changes" (main changed five files under `e2e/`; none uses the user menu's old lines) hold. Its line numbers for `org.ts` are inexact (note 4).

## Findings

1. **SHOULD. No test holds `shell.module` to the key that was asked.** `packages/server/src/procedures/shell.ts:32-35`. With the filter on `input.key` removed (planted fault 8) the handler answers the first locked module of the member for any key, and all 40 tests of `shell/module.test.ts` and `shell/locks.test.ts` pass: each of them has one lockable module only. Scenario: a later change breaks the filter; a member who has one locked module asks `shell.module({ key: 'members' })` and is answered that module's plans and payer with 200, where the head of the file promises `NOT_FOUND`. Nothing the member may not know is shown, since the lock is theirs, but the rule "everything else is the same NOT_FOUND" has no test, and a second module sold apart is planned. The patch adds the test: beside a locked module the keys `members`, `settings`, `domain` and `no-such-module` answer 404. It fails with the fault and passes without it (12 of 12).

2. **NOTE (not of the merge; TUI01S02). A workspace on a plan that is not public is told "not in your plan" also when its plan has the module.** `packages/server/src/shell/locks.ts:41-51`: the plan in force is looked up among the public plans only, so for a private plan `inForce` is undefined and the code cannot know what that plan holds. Scenario: a workspace on a custom plan that contains `domains.custom`, with the feature switched off by staff for that workspace: an admin sees "Domain, not in your plan" and the public plans that have it. `docs/DECISIONS.md` (TUI01S02) says that of a module the plan in force holds and staff switched off nothing is said. The same workspace in a trial that leaves the module out is told `plan`, not `trial`. No data is shown; it is a wrong offer. The existing test covers only a private plan that lacks the module (`locks.test.ts:190`).

3. **NOTE. Tests of main that are red on this machine while two test processes run, and are not on the list of known ones.** All pass alone. Each is a time-out of the default 5 s, or a test of the same file that follows a timed-out one and meets what it left behind:
   - `isolation/cross-cutting.test.ts` "signin: 11" and "signin: 12" (5,010 and 5,004 ms; alone 2,949 and 2,804 ms; they call every tenant procedure, 294 with `shell.module`), then "network: 1" (403 for 200).
   - `procedures/reports.test.ts` "compares vars as literal values ..." and `procedures/schedule-calendars.test.ts` "connect, sign in, list, choose ...".
   - `assistant-files/procedures.test.ts` "every file that is not the caller's own free upload ..." and `permissions/harden-t12d.test.ts` "cannot strip or raise anybody ...".
   - `sso/connections.test.ts` "the job ends the tenant's own single sign-on sessions ..." and the two tests after it; `limits/import-job.test.ts` "writes a file in several slices ..." and the one after it.
   None of them touches code the merge changed. The two sign-in cases use more than half of their time alone, so one more parallel process is enough to fail them.

4. **NOTE. `MERGE1.md` names lines of `org.ts` that are not the rules.** It says "100, 138, 148, 157, 185 and 188". The rules are `refuseManagedMoves` at 95-102, the calls at 138, 148 and 178, and the block 185-190; line 157 is the grant read of `org.groupsList`, and 178 (the check before `setGroupMembers`) is not named. The code is right; only the pointer is off.

5. **NOTE. Two reviewers on one PostgreSQL can turn each other's runs red.** The global setup of every `pnpm test` closes every active tenant of `erp_test` that is older than five minutes (`tools/db/prune-test-tenants.mjs:25-43`). Two of my runs reported "closed 184" and "closed 26"; some of those may have been the other reviewer's. I found no failure of mine that this explains (the tenants of my failed files were younger than five minutes when the other process of mine started), but a failure "not found" or 401 in a long run beside another run should be repeated alone before it is believed.

6. **NOTE. One planted fault changed nothing (an equivalent change, no finding).** In `billing.status`, `billingUser ? null : await payerOf(t)` (`billing.ts:80`) can be replaced by `await payerOf(t)` without any change of the answer, because the answer leaves `payer` out for the billing user at `billing.ts:96`. The guard saves one read only.

## Planted faults

One at a time; the file was restored with `git checkout` after each. "Caught" names the test that failed.

| # | Fault | Result |
| --- | --- | --- |
| 1 | `members.ts:434,438`: both `refuseDirectoryManaged` calls of `members.setRoles` removed (as if the branch's side had been taken) | caught: `scim/directory-managed.test.ts` "members.setRoles" and "members.setRoles: what the directory says is put back ..." |
| 2 | `org.ts:178`: `refuseManagedMoves` before `setGroupMembers` removed | caught: same file, "org.membershipSet with groups, and org.groupMembersSet, of user groups" |
| 3 | `org.ts:138`: `refuseDirectoryManaged` before `setMembership` removed | caught: same file, "org.membershipSet, of units" and the groups test |
| 4 | `shell/rights.ts:8`: `&& !ctx.actor.staffId` removed (a support session is the billing user) | caught: `shell/locks.test.ts`, `module.test.ts`, `rights.test.ts` (3 tests) |
| 5 | `shell/answer.ts:78`: `&& holds(ctx, entry.right)` removed (entries without the right) | caught: `shell/entries.test.ts` (all 20 rows and the grants test), `rights.test.ts`, `locks.test.ts`, `numbers.test.ts` |
| 6 | `shell/locks.ts:82`: `maySeeLock` removed (locks told to every member) | caught: `shell/locks.test.ts`, 6 tests |
| 7 | `shell/locks.ts:77`: locks also in a read-only workspace | caught: `shell/locks.test.ts` "is told while a payment is overdue, and no longer once the workspace is read-only or shut" |
| 8 | `procedures/shell.ts:34`: the filter on `input.key` removed | **not caught** by `shell/module.test.ts` and `shell/locks.test.ts` (40 passed). Finding 1. With the added test: caught |
| 9 | `shell/answer.ts:74`: the check of stage `shut` removed | caught: `shell/entries.test.ts` "is absent while the workspace is shut ..." |
| 10 | `billing.ts:80`: `payerOf` asked also for the billing user | no test fails and no answer changes: equivalent (note 6) |
| 10b | `billing.ts:57`: `payerOf` looks up the caller instead of the billing user | caught: `billing/nonpayment.test.ts` "shut tenants still reach billing.status ..." |
| 11 | `connections.ts:125`: the hourly limit of connection tests lifted (main's `takeHourlySlot`, merged without a conflict) | caught: `procedures/connections.test.ts`, 2 tests |
| 12 | `me.ts:101`: `approvals` left out of the answer (the lines the branch moved) | caught: `procedures/approvals.test.ts`, 2 tests |
| 13 | `device/check.ts:110`: ids of types the caller may not read are no longer dropped | caught: `device/open.test.ts` "T13A 2 ..." and the index size test |
| 14 | `middleware/session.ts:102`: an enrolment-only session is refused on the app host only | caught: `isolation/cross-cutting.test.ts` "signin: 12" |
| 15 | `shell/answer.ts:45`: a number also for a page the member does not have | caught: `shell/numbers.test.ts` "names the page ... and gives none for a page the member does not have" |
| 17 | `me.ts:71`: the inbox count read and answered without the feature | caught: `procedures/notifications.test.ts` "answers 404 to every notifications procedure and leaves inbox out of me.get" |
| 27 | `shell/rights.ts:41`: a module without its record type told to members without `customize` | caught: `shell/locks.test.ts` "and the holders of customize are told ..." |
| 29 | `shell/rights.ts:29`: a right on a record type judged by `read` whatever the action | caught: `shell/rights.test.ts` "an action on a record type, held or not", `locks.test.ts` |
| 31 | `members.ts:302`: `directoryManaged` always false | caught: `scim/directory-managed.test.ts` "shows who the directory manages, mapped or not" |
| 32 | `members.ts:395`: open invitations of a removed member are not cancelled | caught: `scim/harden.test.ts` "T12E harden 15" and `sso/harden.test.ts` "T12E harden 10" |

20 real faults, 19 caught by existing tests, 1 caught only by the added test; 1 equivalent change.

## Ran

All in `/tmp/claude-0/s/435450244891/scratchpad/review-a`. At most two of these at a time.

- `pnpm test packages/server/test/shell packages/server/test/scim packages/server/test/device packages/api-contract`: exit 0; 32 files, 450 tests passed.
- `pnpm test packages/server/test/procedures packages/server/test/billing-stage` (beside another run): exit 1; 80 files, 78 passed; 1,163 tests, 1,161 passed, 2 timed out (finding 3).
  - `pnpm test packages/server/test/procedures/reports.test.ts packages/server/test/procedures/schedule-calendars.test.ts` alone: exit 0; 2 files, 39 passed.
- `pnpm test` of `packages/server/test/isolation/` `procedures.test.ts procedures-2.test.ts procedures-valid.test.ts org-units.test.ts billing.test.ts offline.test.ts settings-module.test.ts sso.test.ts staff-access.test.ts cross-cutting.test.ts whole.test.ts resolved-cache.test.ts` (beside another run): exit 1; 12 files, 11 passed; 1,192 tests, 1,189 passed, 3 failed in `cross-cutting.test.ts` (finding 3).
  - `pnpm test packages/server/test/isolation/cross-cutting.test.ts` alone: exit 0, 29 passed; once more with `--reporter=verbose`: exit 0, 29 passed.
- `pnpm test packages/server/test/assistant-files packages/server/test/settings-module packages/server/test/request-path packages/server/test/billing packages/server/test/permissions packages/server/test/staff-access packages/server/test/support` (beside another run): exit 1; 63 files, 61 passed; 721 tests, 719 passed, 2 timed out.
- `pnpm test packages/server/test/sso packages/server/test/auth/signin-pending.test.ts packages/server/test/network packages/server/test/portal/containment.test.ts packages/server/test/api-keys/matrix.test.ts packages/server/test/limits packages/server/test/shell packages/server/test/offline` (beside another run, with the added test): exit 1; 47 files, 45 passed; 816 tests, 811 passed, 5 failed in `sso/connections.test.ts` and `limits/import-job.test.ts`; every test of `shell` passed.
  - `pnpm test packages/server/test/assistant-files/procedures.test.ts packages/server/test/permissions/harden-t12d.test.ts packages/server/test/sso/connections.test.ts packages/server/test/limits/import-job.test.ts` alone: exit 0; 4 files, 102 passed.
- `pnpm test packages/server/test/intake/decide/speed.test.ts --reporter=verbose`, once, alone: exit 0, 1 passed. Readings: CPU 1,623 ms (best of three: 2,261, 1,623 and 1,643 ms), wall 1,545 ms; limit 2 s of CPU time.
- `pnpm test packages/server/test/shell/module.test.ts` with the added test, no fault: exit 0, 12 passed.
- `pnpm test packages/i18n packages/config/test/nav-icons.test.ts packages/runtime/test/nav packages/ui/test/app-shell.test.tsx packages/ui/test/app-shell-marks.test.tsx packages/ui/test/app-shell-menus.test.tsx packages/ui/test/app-shell-navigation.test.tsx`: exit 0; 11 files, 99 passed.
- The 21 fault runs of the table above, each `pnpm test <the files named there>`: exit 1 for 19, exit 0 for faults 8 and 10; fault 8 again with the added test: exit 1.
- `pnpm typecheck` in `packages/server`: exit 0. `pnpm typecheck` in `apps/admin`: exit 0.
- `node tools/checks/run.mjs` (with the added test in the tree): exit 0, every check ok, self-test 201 fixtures of 38 checks.
- `pnpm exec biome check packages/server/test/shell/module.test.ts`: exit 0.
- `git status --short` at the end: only `packages/server/test/shell/module.test.ts`. No process of mine is left.

The folders `packages/server/test/members` and `packages/server/test/org` do not exist; their tests are `procedures/members*.test.ts`, `procedures/org*.test.ts`, `scim/` and `isolation/org-units.test.ts`, which ran.

## Read

Read, not run:

- `git show --remerge-diff 1cc33ca42` for the server, the runtime, `e2e/` and `autobuild/kpi.json`; `git diff f1fd90d20 520c91500` for everything outside `apps/client`; `git diff 4af85186c f1fd90d20` (what main changed since the merge base) for `procedures/members.ts`, `org.ts`, `connections.ts`, `delegation.ts`, `middleware/` (`context.ts`, `runtime.ts`, `tenant-state.ts`, `common.ts`), `packages/config/src/server/`, `auth/members.ts`, the contract of `members`, and main's `apps/client/src/views/shell.tsx` and `router.tsx` for new menu entries (none).
- Whole: `shell/answer.ts`, `locks.ts`, `plans.ts`, `registry.ts`, `rights.ts`, `settings.ts` (diff); `procedures/shell.ts`, `device.ts`, `me.ts` (diff), `billing.ts` (the changed part); `device/check.ts`; `middleware/context.ts`, `rpc.ts`, `session.ts`, `stage.ts`, `allowance.ts`, `workspace.ts`; `settings-module/resolver.ts`; `context.ts` (`accessFor`, `withAccess`); `loader.ts` (`loadAccess`); the contract of `shell` and `me`.
- Tests read: `test/shell/support.ts`, `entries.test.ts`, `registration.test.ts`, `module.test.ts`, the test names of the other shell files, `isolation-inputs/shell.ts`, `billing-stage/matrix.test.ts` (the list of reads), the failed cases of `isolation/cross-cutting.test.ts`, `isolation/world.ts` (`fingerprint`).
- `autobuild/handoff/TUI01/MERGE1.md`, `HANDOVER.md` (diff) and `merge1-review.wip.patch` (a client test; left to the other reviewer).
- The diffs of the seven browser specs, `e2e/a11y/scan.ts`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/SETTINGS.md`, `packages/i18n`, `packages/blocks`, `packages/runtime` and `packages/ui` (removed lines only).

Not run and not judged here: `pnpm verify`, the browser suites (`pnpm test:e2e`), the full `pnpm lint` and `pnpm typecheck`, the other test modes (`test:split`, `test:contract`, `test:legacy`), the server test folders not named above, and everything under `apps/client` (the other reviewer's half).

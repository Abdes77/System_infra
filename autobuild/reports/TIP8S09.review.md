# Review of TIP8S09: Installing with roles

Reviewed: `git diff 7017785ba09e71b61d35fc05b471e7e67e1171a7 3440cfa6296d831c5818c13c39c327a18135621d`. One problem found and repaired. No way was found in which an install gives somebody more than the acting person may give.

## Problems found

1. **The answer could name the wrong people for a role for admins that no longer meets its rule (low to medium, repaired).** `giveToAdmins` looked once, before the first admin, at which roles are `admins_rule`, but each role is judged again for each person when it is given. When the company changed the role in between:
   - inside one run, the later admins got no role and `refused` was empty, though the brief wants such a role "left out and named";
   - after a stop and the same command again, somebody who had got the role in the first run stood in `given` and in `refused`.

   No right was given wrongly: the giving itself always used the newest judgement. The stored answer was wrong for good.
   - Changed: `packages/server/src/industry/roles.ts`. `refused` now comes from the judgement of that person's own turn, leaves out what the command gave them, and names nobody who turns out under the lock to manage members no more.
   - Tests: two cases titled `admins rule:` in `packages/server/test/industry/roles.test.ts`, each in both storages. All four fail with the old code and pass with the new.
   - One line in `docs/DECISIONS.md`, after the others of TIP8S09.

## For the chain session

- TIP8-F09-2 of the builder's report is right and stays open: a key, webhook, sign-on connection or directory map saved between the last look of an install and its commit is not seen. Nothing in this step closes it; TIP8S09c has to decide it.
- With `activate` alone, a rollback between version and roles does not end the command: the pack is still pinned, only in its former place, so the asked roles are given. This follows the brief ("are the layers of this command still pinned?") and each role is still judged by what the acting person covers. TIP4 should know it.

## Frozen files changed by the step

None, and none by this review. `node tools/checks/frozen.mjs`: `frozen ok: 61 frozen files match the manifest`. No path the builder was not allowed to change is in the diff.

## What was checked

- **The hard rule.** Every asked set goes through `Delegation.uncovered` under `withDelegation`, with the acting person's roles, grants and membership read under the lock; only staff skip that judgement, and a signup gives no set. Roles for admins go only through `systemAdminRoles`, which uses `adminsRoleFaults` on the published, effective role.
- **The guard**: before the first row, again in the transaction of the version, again for each asked set, and each time the command is sent. `by` takes exactly one of three forms.
- **Held roles**: judged before the write and again under the lock. `changed` includes the plan's `widened`, so a rule that wakes up with a new type and a condition over a recalculated field both count.
- **The list of places** against the catalog of the test tenant database: every column that holds role ids is in the list or among the exceptions. The three run states that count are the ones that have not ended.
- **Repeating and races**: each state change is made under the lock of the row, in the transaction of its step. The lock order (state row, role assignments, row of the command) is the same in every step I read.
- **`alongside`** in both stores: after the write, in its transaction, never for a refused write. The rest of both functions is moved and not changed.
- **`workflowUpgradeIssues`**: moved with only its import and head comment changed.
- **The table**: protection, checks, `keep`, the row factory, the export's columns, and staff ids replaced in `by_staff` and `asked`.
- **The tests** assert exact answers, rows and held roles in both storages. No stub, no secret, no copied file, so no row in `THIRD_PARTY.md`.

## What was run after the change

- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0.
- The gate's vitest list plus the isolation file: exit 0, 104 files, 2526 passed, none failed or skipped. By title: `install:` 22, `roles:` 33, `admins rule:` 14, `guard:` 18, `again:` 20, `held:` 16, `places:` 9, `two at once:` 4. The slowest case under `industry` took 0.66 s.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 4924 cases, tenant tables 165 of 165.
- `node tools/checks/migrations.mjs`: exit 0. `4801` was not changed, so the three migrate commands were not run again by hand.
- The whole `pnpm verify` was not run again, as the brief asks of the reviewer. The builder's run (exit 0) is from before this change.

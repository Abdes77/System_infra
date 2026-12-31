STATUS: DONE

# TUI04S01c: What a template's own version, or a workflow that was off, no longer covers at an upgrade

Both open points of the S01b review are closed in `workflowUpgradeIssues` (`packages/server-admin/src/config/upgrade-check.ts`), which every upgrade path uses. `upgrade.ts` needed no change. **One related way stays open** (see "Left open"): what one step hands to another is not followed.

The rule now:

- **Run as the triggering user:** the template's own version covers only when it runs as the triggering user itself, and only what it writes, reads or names at the same step (or in the trigger) where the tenant left that part exactly as the template has it.
- **A body that was not enabled before** covers nothing. Run as a role it is judged against nobody. Run as the triggering user, everything is judged but what staff's version covers.
- **Staff's workflow the tenant never patched** is not refused when it is moved or switched on. If the tenant holds only its service role, it is judged as a new workflow is, against that role as it was.

## Done when

1. **Tests that fail before and pass after.** `pnpm vitest run packages/server-admin/test/upgrades`: 67 passed. With the old `upgrade-check.ts` put back: 23 failed, 44 passed.

   | Case | On the function | Through the staff API |
   |---|---|---|
   | staff's mail sent to another address, moved from a role to the triggering user | yes | "TUI04S01c apply: an upgrade that moves ...: a mail of staff's sent to another address" |
   | another value written, the same move | yes | "...: another value written by a step of staff's" |
   | patched while off, switched on by the next version | as a role and as the triggering user | "TUI04S01c apply: a workflow patched while it was off ...", both |
   | the same by a rollback | same function, no separate case | "TUI04S01c rollback: ...", both |

   Each API case also checks that nothing is written for the refused tenant.
2. **Nothing refused too much.** These pass without an issue:
   - a template workflow the tenant never patched, in six changes of what it runs as or of being on (the API cases upgrade or roll back such a tenant beside the refused one)
   - one the tenant only renamed, where its steps are staff's; the exception is one that was off and runs as a role, which the brief judges against nobody
   - one that ran as the triggering user before, with the changed step judged then
3. **Contract.** `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`, exit 0. Changed frozen file: `/home/user/System_infra/docs/contracts/configuration.md`, 10.7 only; record line in `docs/DECISIONS.md`. The two "left open" lines of S01b are answered by a new line; no old line is edited.
4. **Full verify**, `node autobuild/steps/tui04-checks.mjs run TUI04S01c verify`: 2,245 test files and 90,619 tests passed, 34 files and 63 tests skipped, `exit 0 in 3194 s`. No product file changed after it.

Verify: exit 0

The step's other checks, each exit 0: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; `pnpm kpi:k2 --gate` (`K2: 100% (22533 of 22533 matrix cases pass, 0 fail`); `pnpm test` on the workflow and upgrade tests together with the rollout and staff contract tests: 49 files, 541 passed, 2 skipped.

## Faults planted, one at a time, each taken out again

| Fault | Failed tests |
|---|---|
| the template covers a changed step | 12 |
| a changed `next` does not count as a change | 3 |
| the template covers a changed trigger | 2 |
| the template covers although it runs as a role | 1 |
| the template's reads cover at any step | 11 |
| a body that was off covers (everything) | 12 |
| the same, run as a role only | 7 |
| the same, run as the triggering user only | 5 |
| run as a role: the person who saved the record is covered at a changed step | 1 |
| never patched, role held by the tenant: judged against nobody | 1 |
| anything that was off is judged as new | 7 |

## Existing assertions changed (4)

They stated the old rule, that staff's version covers a part the tenant changed. Each now expects one entry more; nothing was taken out.

- `upgrade-check.test.ts`, "what the tenant added while it ran as a role is refused: a trigger name": also `trigger.typeId`, because the tenant changed the trigger.
- `upgrades.test.ts`, "TUI04S01b apply: ...", "TUI04S01b rollback (review): ...", "TUI04S01b apply (review): ...": also staff's notice (`updatedBy`). The tenant hung its own step behind the notice, which changed the notice's `next`, and a patch replaces a step whole.

## Left open (in `docs/DECISIONS.md`)

"A step the tenant left alone is staff's work" does not follow what one step hands to another. Run in a scratch test (deleted), with a template version that moves the workflow to the triggering user; publishing refuses all three:

- (a) Staff's untouched `ai` step reads a field, and the tenant's changed mail sends its saved answer elsewhere: **no issue**.
- (b) Staff's untouched mail takes its address from a record the tenant's changed step makes: refused, but only for the record made. With a `callConnector` answer in its place it would pass; that I read, not ran.
- (c) The tenant opens staff's condition, so staff's untouched update runs for every record: **no issue**.

Closing this would refuse steps the tenant did not touch, which the brief rules out. Smallest closure: staff's version covers only where the tenant's steps are not connected with staff's, or where the tenant changed no step. It needs a template version that holds a workflow, and no shipped template has one. It should be decided before the first such version is published while a tenant has a `workflows.*` key.

"Seen and not followed" of the S01b review: this step met the second point (an unchanged workflow is not judged when only the template's schema changes), and one test narrows the role to get past it. The other two (`upgrades.plan` does not return the workflow issues; no rule for a portal role) were not met. None is changed.

Callers of `workflowUpgradeIssues`, all unchanged: `planTenantUpgrade` (`upgrades.apply`, `upgrades.plan`, rollout planning and waves, `tools/seed`) and `upgradeRollbackCheck` (`upgrades.rollback`, a rollout's rollback). I added no rollout test for the new rule.

Deviations:
- The per-step rule also applies to who saved the record (`updatedBy`) in a run as a role; the brief names only runs as the triggering user. When a template version drops a field with the key `trigger_user`, that name comes to mean the person, and staff's version covered it at a step the tenant had sent elsewhere.
- `docs/THREAT_MODEL.md`: the clause that called both points open now states the rule and the point above.

Existing code searched: none; this is the platform's own permission rule (rule 14). No package added.

Skipped: none.

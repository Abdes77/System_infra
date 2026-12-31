# TUI04S01c · What a template's own version, or a workflow that was off, no longer covers at an upgrade

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work.
Depends on: TUI04S01b. Requirements: QU04.10. Why: `autobuild/reports/TUI04S01b.review.md`, part C: two real ways (medium) for a publisher to get more than his own rights at a template upgrade.

## Outcome

After a template upgrade or a rollback no workflow is live with rights its publisher does not hold, neither through staff's version of a step the tenant changed, nor through a body nobody judged because it was switched off.

## Read

- autobuild/reports/TUI04S01b.review.md (part C, and "Seen and not followed"), autobuild/reports/TUI04S01b.md
- packages/server-admin/src/config/upgrade-check.ts (whole), upgrade.ts (`planTenantUpgrade`, `upgradeRollbackCheck`)
- packages/server-admin/test/upgrades/ (the workflow cases and their helpers); docs/contracts/configuration.md 7.14 and 10.7; docs/HOWTO.md "How to change a frozen contract"

## Owns

- packages/server-admin/src/config/upgrade-check.ts (upgrade.ts only if it must hand more in); packages/server-admin/test/upgrades/
- docs/contracts/configuration.md (10.7 only), tools/contract-frozen.json by `pnpm contract:record`; one clause in docs/THREAT_MODEL.md if its row says otherwise; lines at the end of docs/DECISIONS.md

## Do not change

- **Protected, by path:** what `protect` of this step in autobuild/plan.json lists (the gate restores any change there and the attempt fails). Compare `git status --short` with it before the full verify.
- An existing test's assertion, unless it states the old rule; then it states the new one as strictly, and the report names it.

## Interfaces

- **The template's own version** covers, for a run as the triggering user, only when it runs as the triggering user itself, and only at a step (or trigger) the tenant left exactly as the template has it. Where the tenant's patch changed the step, the tenant's step is judged as his.
- **A body that was not enabled before** covers nothing: nobody judged it. Run as a role it is judged against nobody; run as the triggering user by what that person reads and writes on every record. An `upgrades.rollback` to a version in which such a workflow was on is then refused as well: accepted, the conservative side.
- What staff wrote and the tenant did not touch stays staff's work and is not refused. A template workflow the tenant never patched, switched on by a new template version, upgrades without an issue: prove it.
- The refusal is the one publishing gives (`run_as_exceeds` with the same entries).

## Done when

- tests that fail on the code before and pass after, on `workflowUpgradeIssues` and at least one each through the staff API: a mail step of staff's sent to another address by the tenant, moved from a role to the triggering user; the same with a written value; a workflow patched while it was off and switched on by the next template version, run as a role and run as the triggering user; the same by a rollback
- tests that nothing is refused too much: an untouched template workflow that changes what it runs as; one that is switched on; one that ran as the triggering user before with a step that was judged then
- the changed clause has its record line (`node tools/checks/frozen.mjs` exits 0); the lines "left open" of S01b in docs/DECISIONS.md are answered by a new line (none is edited)
- the full verify, proven as section 6 says (`verified`)

## The reviewer

Plants each fault alone and sees a test turn red: the template's version covers a changed step; it covers although it runs as a role; a body that was off covers (upgrade, rollback). Follows `workflowUpgradeIssues` to every caller, rollouts included.

## Out of scope

- The publish check (`publish-check.ts`), screens, the three points "Seen and not followed" (name them again in the report if this step meets them).

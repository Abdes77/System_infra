# TUI04S01b · A template upgrade gives a workflow no more than its publisher may do

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work.
Depends on: TUI04S03. Requirements: QU04.10. Why: the independent review of the rights change of S01 (`autobuild/reports/TUI04S01.rights-review.md`) found the same gap on the upgrade path.

## Outcome

When a template upgrade makes a workflow run as the person who triggers it, what the body before did **as a role** no longer counts as already allowed. The refusal is the one publishing gives.

## Read

- autobuild/reports/TUI04S01.rights-review.md (findings 2 to 5), autobuild/SPEC.md section 3
- packages/server-admin/src/config/upgrade-check.ts from the branch `runAs?.kind === 'trigger'` to its end; packages/server/src/workflows/publish-check.ts (`triggerWriteIssues`, `workflowWrites`, `workflowReads`)
- packages/server-admin/test/upgrades/ (the workflow cases), packages/server/test/workflows/trigger-reads.test.ts (the last case)
- docs/contracts/configuration.md 7.14 and 10.7; docs/HOWTO.md "How to change a frozen contract"

## Owns

- packages/server-admin/src/config/upgrade-check.ts; packages/server-admin/test/upgrades/; packages/server/test/workflows/trigger-reads.test.ts
- docs/contracts/configuration.md (7.14 and 10.7 only), tools/contract-frozen.json by `pnpm contract:record`; one clause in docs/THREAT_MODEL.md; lines at the end of docs/DECISIONS.md

## Do not change

- **Protected, by path** (the gate restores any change there and the attempt fails): what `protect` of this step in autobuild/plan.json lists, among it packages/server/src, packages/config/src, packages/builder, apps, e2e, the frozen contract tests, the migrations and the other contract documents. Compare `git status --short` with it before the full verify.
- An existing test's assertion, unless it states the old rule; then it states the new one as strictly, and the report names it.

## Interfaces

- In the branch for a run as the triggering user, the body before (`was`) covers writes, reads **and trigger names** only when it ran as the triggering user too. Look at the same question for the template's own body (`staffs`): what staff wrote into the template stays covered as today only where configuration.md 10.7 says so; if the text and the code disagree, the stricter one holds and the report says it.
- Look also at the other direction and at a change from one role to another in the same function; repair only what is proven by a test, and name the rest.
- Finding 3 (an update of a record the run itself created is refused for a conditional reader): stays refused; write it in docs/DECISIONS.md as deliberately conservative, with the reason that a formula or a later step can change what the variable names.
- Finding 4: 7.14 says that an update needs the unconditional read as well.

## Done when

- a test in packages/server-admin/test/upgrades fails on the code before and passes after, for: a tenant-patched workflow that empties a field of the trigger's record and moves from a role to the triggering user; the same with a mailed `{{ subject }}`; the same with a trigger name; and one that ran as the triggering user before still upgrades without an issue
- packages/server/test/workflows/trigger-reads.test.ts has a case for a write that reaches a type through a link rule and one for a `var` target
- the changed contract clauses have their record lines (`node tools/checks/frozen.mjs` exits 0), and the report lists the changed frozen file by its full path
- the full verify, proven as section 6 says (`verified`)

## Out of scope

- The rule at a tenant's publish (`publish-check.ts`): reviewed and right. Anything on screens.

## After the merge of main (24 December 2026)

- The half-built work is commit `08c69182c`; it is in the tree, and its tests passed after the merge. Judge it, finish it, write the report. Main was merged after it (`9d07091e0`): the step's own changes are `git show 08c69182c` and what came after `9d07091e0`; everything else between the base and the build is main's.
- **The reviewer** plants at least these faults and sees a test turn red for each: a workflow that gets more rights than its publisher through an upgrade; through a rollback; through a template of another tenant.
- **The reviewer also reviews the merge** where it touched rights, by `git show 9d07091e0 -- packages/server/src/workflows/publish-check.ts packages/server/src/procedures/workflows.ts packages/config/src/workflow-check.ts`: `publish-check.ts` was joined by hand (main's `serviceRoleIssues` and portal roles that no run can act as, with S01's `rolePersonIssues`). Did a rule of either side get lost, and does anything new on main (the assistant's starts, API keys, webhooks, the portal) hand on who saved a record?

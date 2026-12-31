# TUI04S01e · An upgrade says when a role's own condition starts to pick records by a hidden value

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work.
Depends on: TUI04S01d, TUI04S03b. Requirements: QU04.10. Why: the last line "TUI04S01d second look" of docs/DECISIONS.md and point 2 of part 2 of autobuild/reports/TUI04S01d.third-look.md; the chain session decided on 25 December 2026 that this raises an issue and refuses nothing.

## Outcome

A template upgrade or a rollback after which a role's **own** condition reaches a field hidden from that role, through a computed field (or a number pattern) whose meaning the write changed, still goes through; its result names the role, the workflow, the condition and the field, and says what to do: change the condition, or the role's rights. Staff see it in the console. Nothing is switched off.

## Read

- packages/server-admin/src/config/upgrade-check.ts (whole; `seenIn`, `shownBy`, `schemaGives`, `workflowUpgradeIssues`), upgrade.ts (whole), packages/server-admin/src/procedures/upgrades.ts and rollouts.ts, packages/server-admin/src/fleet/rollouts/
- packages/server/src/workflows/publish-check.ts (`conditionIssues`, `conditionFields`, `serviceRoleIssues`, `roleDefOf`); `coversChangedConditions` and docs/contracts/configuration.md 7.14 (what a publish does and why staff are left out), 7.15, 10.7
- packages/server/src/procedures/workflows.ts (`check`): read only, it belongs to another track
- packages/api-contract-admin/src/contract.ts (`upgrades`, `rollouts`); apps/admin/src/routes/upgrades/ and the rollout screens; docs/HOWTO.md "How to change a frozen contract"; docs/RUNBOOK.md "Rollouts"

## Owns

- packages/server-admin/src/config/, packages/server-admin/src/procedures/upgrades.ts and rollouts.ts, packages/server-admin/src/fleet/rollouts/ (only to hand the notices on), packages/server-admin/test/
- packages/server/src/workflows/publish-check.ts and packages/server/src/index.ts: **only** to export helpers that exist
- packages/api-contract-admin/src/contract.ts: optional output fields only; apps/admin/src/routes/upgrades/ and the rollout screens, tests in apps/admin/test; the `admin` texts of packages/i18n/locales (then `pnpm i18n:test-language`)
- docs/RUNBOOK.md (the upgrade section), docs/contracts/configuration.md (10.7 only), tools/contract-frozen.json by `pnpm contract:record`, docs/THREAT_MODEL.md (its row), lines at the end of docs/DECISIONS.md

## Do not change

- **Protected, by path:** what `protect` of this step in autobuild/plan.json lists. Compare `git status --short` with it before the full verify.
- `workflowUpgradeIssues` refuses exactly what it refuses today: no answer of it changes, nothing moves from a refusal to a notice. `workflows.check` and the rule at publish stay as they are. No migration.

## Interfaces

- A pure function beside `workflowUpgradeIssues`, on the same `before` and `after`. It judges each live, enabled workflow of `after` that runs as a role, whoever wrote the workflow or the role. For each condition the role's rules hold (`when`, and the branches and their conditions, for each action), a field that is hidden from **that same role** on the schema of `after` as the store applies it, and was not so on the schema of `before` with the role as it was, gives one entry: role id, workflow id, record type, action, field of the condition. An entry names the hidden field it reaches only by id. A condition that already named a hidden field before the write gives nothing new; a condition that `workflowUpgradeIssues` refuses is not reported again.
- **First find every place that holds a role's own condition** (role rules, their branches, tag rules, and whether triggers, step conditions or recipients evaluate with values hidden from the role). List each in the report with the function that evaluates it and whether the hidden value can decide there; cover each one that can.
- The third look's case is covered too: a workflow and role of staff's alone, the tenant's part of the schema makes a template field read a hidden one, and the version gives the role a condition on it.
- The notices stand beside the outcome, never in `issues`: in the result of `upgrades.plan` (so that staff see it before they apply), `upgrades.apply`, `upgrades.rollback`, and in a rollout's result wherever its stored form takes one without a migration (else say so in the report). A result without a notice stays exactly as it is.
- **The console** shows for each notice: the role, the workflow (name when it has it, else id), the field, that the upgrade went through, and what to do. An unknown code gives a general text; the server's English is never shown. No value of any record appears anywhere.
- **The workspace's admin:** look for a place where a workspace is shown upgrade issues today. If there is one, the notice stands there too; if not, build no new screen: say so in the report, and TUI04S09b shows it with the workflow's problems.

## Done when

- tests, the first red on the code before: a role with the condition `total = "x"` unchanged, the version makes `total` read a field hidden from the role: the notice, and the upgrade is written; the same with a changed workflow; the same through two computed fields in a chain; the third look's case; a branch condition
- no notice: the field stays visible; the role may read the hidden field; the condition reached it before too; a disabled workflow; a run as the triggering user; a schema change that does not touch it
- one test through `upgrades.apply` and one through `upgrades.rollback` of the staff API on a real database: written, with the notice; and one of the console's screens with exactly that answer
- the report answers, with a test run or the lines of code: would `workflows.check` say the same of the same condition when an admin opens the workflow afterwards? If the two contradict each other, change neither: write the case down for the chain session
- docs/DECISIONS.md says why an issue and not a refusal (publishing's rule 7.14 leaves staff out on purpose); the changed clause has its record line (`node tools/checks/frozen.mjs` exits 0); the runbook names the notice and the steps
- the full verify, proven as section 6 says (`verified`)

## The reviewer

Plants each fault alone and sees a test turn red: the schema of `before` used for both sides; the role's policy as built instead of as the store applies it; only one level of computed field followed; the branches left out; the notice put among the issues (a refusal). Shows that `workflowUpgradeIssues` answers as before, and follows every changed or newly exported function and every changed output to all its callers and screens.

## Out of scope

- A refusal, or switching a workflow off; the rule at a tenant's publish; `workflows.check`; a new screen for the workspace.

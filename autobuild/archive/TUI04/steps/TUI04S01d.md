# TUI04S01d · A schema that changes under a workflow is judged at an upgrade, and a refused rollback says why

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work.
Depends on: TUI04S01c. Requirements: QU04.10. Why: the last two lines "TUI04S01c second look" of docs/DECISIONS.md; the chain session decided on 24 December 2026 that both are done before the track closes.

## Outcome

1. A template upgrade or a rollback that changes only the schema gives no workflow more than it had: what the new schema makes it read, name or write beyond its holder is refused.
2. When a customer's workflow checks refuse the rollback of an upgrade, staff see in the console which workflow refuses it and why, and what to do instead; the runbook says the same.

## Read

- autobuild/reports/TUI04S01c.second-look.md ("The older way", both halves, and the point on the refused rollback); TUI04S01c.review.md
- packages/server-admin/src/config/upgrade-check.ts (whole), upgrade.ts (`upgradeRollbackCheck`, `rollbackUpgrade`); packages/server/src/workflows/publish-check.ts (`newReadIssues`, `newHiddenNames`, `newFormulaIssues`, `workflowPublishIssues`: how publishing does the same)
- apps/admin/src/routes/upgrades/rollback.tsx and how other screens of apps/admin read `data.issues`; packages/builder/src/workflow-editor/issues.ts (`workflowPublishRefusals`); docs/RUNBOOK.md "Rollouts: rolling back"; docs/contracts/configuration.md 7.15 and 10.7; docs/HOWTO.md "How to change a frozen contract"

## Owns

- packages/server-admin/src/config/upgrade-check.ts, packages/server-admin/test/upgrades/; upgrade.ts only if the check must be handed more
- packages/server/src/workflows/publish-check.ts and packages/server/src/index.ts: **only** to export helpers that exist, or to give one a parameter; the rule at publish and its answers stay as they are
- apps/admin/src/routes/upgrades/, one test file in apps/admin/test; the `admin` texts of packages/i18n/locales (then `pnpm i18n:test-language`)
- docs/RUNBOOK.md (the rollback section), docs/contracts/configuration.md (10.7 only), tools/contract-frozen.json by `pnpm contract:record`, docs/THREAT_MODEL.md (its row), lines at the end of docs/DECISIONS.md

## Do not change

- **Protected, by path:** what `protect` of this step in autobuild/plan.json lists (the gate restores any change there and the attempt fails). Compare `git status --short` with it before the full verify.
- An existing test's assertion, unless it states the old rule; then it states the new one as strictly, and the report names it.

## Interfaces

- **An unchanged workflow the tenant holds** (it or its service role), when the schema differs between `before` and `after`: judged for what the new schema gives it and the old one did not, as publishing judges it (reads beyond the holder, names, formulas; run as a role: who saved the record). The holder is the one the function has today: for a run as a role the role as it was; for a run as the triggering user nobody fixed.
- **A template workflow the tenant holds no entry of:** staff's work stays allowed. It is judged only for what the **tenant's own** part of the schema gives it: what it reads or names in the whole schema of `after`, and neither in the schema of the template layers of `after` alone nor before the write. An untouched workflow in a workspace that changed no schema upgrades without an issue, whatever staff changed: prove it.
- A changed workflow goes on being judged as S01c left it; nothing is reported twice.
- **The console.** The refusal keeps its form (`VALIDATION` with the issues; a rollout lists `workflow_issues`). `RollbackUpgrade` shows its own text for it: that the customer's workflows refuse the way back, each workflow (name when the console has it, else id) with its problem in words, and that a new template version is the way instead. An unknown code gives a general text; the server's English is never shown. The other failures keep their texts.
- **The runbook:** a paragraph "Rollback refused for a customer: why, and what to do instead" with the steps: read the issues, publish a template version that takes the bad change back, upgrade that customer to it.

## Done when

- tests on `workflowUpgradeIssues`, each failing on the code before: a template version that drops a field with the key `trigger_user` under an unchanged tenant workflow, run as a role and as the triggering user; a computed or label field whose new meaning reads more; the second-look case of a template reference the tenant retargeted, under a template workflow he holds no entry of. At least one of them through `upgrades.apply` and one through `upgrades.rollback` of the staff API: refused, nothing written
- tests that nothing is refused too much: a schema change that gives the workflow nothing new; the untouched workspace of above; a disabled workflow
- a test of the real refusal of the staff API's rollback, and one of the console's screen with exactly that shape of answer: the workflow, the reason and the way instead are shown; and the runbook names the codes the screen shows
- the changed clause has its record line (`node tools/checks/frozen.mjs` exits 0); the two second-look lines of docs/DECISIONS.md are answered by a new line (none is edited)
- the full verify, proven as section 6 says (`verified`)

## The reviewer

Plants each fault alone and sees a test turn red: a schema-only change is not judged (tenant's workflow; template's workflow); the comparison with the schema before taken out; the comparison with the template's own schema taken out; the console shows the general text for this refusal. Follows every changed or newly exported function to all its callers, and shows that publishing answers exactly as before.

## Out of scope

- The rule at a tenant's publish, `upgrades.plan`, the time between reading the newest version and the lock in `rollbackUpgrade` (reported to main's owners), any other screen.

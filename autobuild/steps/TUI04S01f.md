# TUI04S01f · The notice of an upgrade also covers API keys and outgoing webhooks that act as a role

Read `autobuild/SPEC.md` section 6 first: how the gate, the one full verify, the report and the reviewer work.
Depends on: TUI04S01e. Requirements: QU04.10. Why: finding TUI04S01e-R1 (permissions, low; `autobuild/reports/TUI04S01e.review.md`); the chain session decided on 25 December 2026 that this track builds it.

**The repository is public.** Until the repair is committed, the steps that show the finding stand in no file, log or report except the test of this step: name only number, area and severity.

## Outcome

The notice of S01e exists so that an upgrade that changes what a role's own condition reads is never silent. An API key or an outgoing webhook that acts as that role is the same case as a workflow that runs as it: `upgrades.plan`, `upgrades.apply`, `upgrades.rollback` and a rollout give the notice for them too, and the console shows it. As before, nothing is refused and nothing is switched off.

## Read

- packages/server-admin/src/config/upgrade-check.ts (`roleConditionNotices` and what it uses), upgrade.ts (whole: who calls it, with what), packages/server-admin/src/procedures/upgrades.ts, packages/server-admin/src/fleet/rollouts/ (only where notices pass)
- packages/server/src/api-keys/store.ts and packages/server/src/procedures/webhooks.ts: which rows act as a role, where a role is judged, what makes a row dead (revoked, expired, off); with which principal each acts and which schema and policy it reads by
- packages/api-contract-admin/src/contract.ts (the notice); apps/admin/src/routes/upgrades/ and the rollout screens; docs/contracts/configuration.md 10.7; docs/RUNBOOK.md (the notice); docs/HOWTO.md "How to change a frozen contract"
- packages/server-admin/test/upgrades/role-condition-notices.test.ts: the shape of the tests

## Owns

- packages/server-admin/src/config/, packages/server-admin/src/procedures/upgrades.ts and rollouts.ts, packages/server-admin/src/fleet/rollouts/ (only to hand the notices on), packages/server-admin/test/
- packages/server/src/api-keys/ and packages/server/src/index.ts: **only** a read-only list of what acts as a role, or an export of a helper that exists
- packages/api-contract-admin/src/contract.ts: the notice's shape, additive and optional; apps/admin/src/routes/upgrades/ and the rollout screens, tests in apps/admin/test; the `admin` texts of packages/i18n/locales (then `pnpm i18n:test-language`)
- docs/RUNBOOK.md, docs/contracts/configuration.md (10.7 only), tools/contract-frozen.json by `pnpm contract:record`, docs/THREAT_MODEL.md (its row), lines at the end of docs/DECISIONS.md and autobuild/FINDINGS.md

## Do not change

- **Protected, by path:** what `protect` of this step in autobuild/plan.json lists. Compare `git status --short` with it before the full verify.
- How a key or a webhook is judged when it is made or used: no answer of either changes. `workflowUpgradeIssues` refuses exactly what it refuses today. No migration. If the walk needs a change of the database's schema, or more than about half a day: `STATUS: BLOCKED` with the reason.

## Interfaces

- `roleConditionNotices` stays pure: its caller reads the live keys and webhooks that act as a role and hands it the role ids with what acts as them. One entry per role condition and acting thing, by the same judgement as for a workflow (no second rule, no copy of it). An entry of a workflow stays byte for byte as it is; one of a key or webhook says which of the two it is, its id and its name.
- **Never in an entry, a log or a test's output:** a key, its hash or its prefix, a webhook's address or its secret.
- The rows are read through `getTenantDb` when they are tenant rows, and by tenant id with no join of platform and tenant schemas when they are not. They are read in the same transaction or moment as the stack that is judged; a tenant's upgrade reads them once, and not at all when no role condition changed its meaning.
- A key or webhook that is revoked, expired or off gives nothing; one that acts as a person, not a role, gives nothing.
- The console shows the entry with its name, that the upgrade went through, and what to do: change the condition, the role's rights, or give the key or webhook another role. An unknown kind gives a general text.

## Done when

- tests, the first red on the code before: a key that acts as the role; an outgoing webhook that acts as the role; each through `upgrades.apply` on a real database (written, with the notice) and one of them through `upgrades.rollback`; the pure function with all three kinds on one role
- no notice: a revoked or expired key; a webhook that is off; another tenant's key with the same role id; a role whose condition kept its meaning
- one test of the console's screen with exactly that answer, for each of the two kinds
- the report says in one sentence that the notice is the guard and that judging at use is left open; that open point stands in autobuild/FINDINGS.md by number (TUI04S01f-F1) and area only
- the record line of the changed clause (`node tools/checks/frozen.mjs` exits 0); the runbook names the two kinds
- the full verify, proven as section 6 says (`verified`)

## The reviewer

Did not see the work. Plants each fault alone and sees a test turn red: keys left out; webhooks left out; a revoked key counted; the tenant id left out of the read; the schema of `before` used for both sides; a notice turned into a refusal. Follows the changed function and the new read to all callers, and reads that no secret, prefix or address can reach an answer or a log.

## Out of scope

- Judging a key or webhook again when it is used, or switching one off; a screen for the workspace.

# TAB4S07a · Staff see the proposals, switch the AI on and off, and decline

## Outcome

Staff list what the AI proposed, of the platform or of one tenant they name; read and set whether it may ask and for how much a month; and decline a proposal. Two alerts tell them when one waits and when the month's amount is used up.

## Read

- autobuild/steps/TAB4-common.md; docs/HOWTO.md, how to add a staff procedure
- packages/server-admin/src/procedures/experiments.ts: `lookInto`, `opened`, `movePlatform`, `recordTenantMove`, `answered`, the exemplar; packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`, `REDACTED_INPUT`)
- packages/api-contract-admin/src/contract.ts, lines 2025 to 2215; packages/api-contract-admin/src/roles.ts
- packages/server-admin/src/fleet/{ads-rules,alert-rules,alerts,text}.ts: a rule in a file of its own

## Owns

- packages/api-contract-admin/src/contract.ts: the groups `experiments.proposals` and `experiments.ai`; packages/server-admin/src/procedures/experiment-proposals.ts and its line in procedures/index.ts
- packages/server-admin/src/procedures/experiments.ts: `export` before `answered`, `featuresOf`, `opened`, `lookInto`, `recordTenantMove`, `actorOf`, `byStaff`, `notFound` (they are private today; no line of them changes); packages/server-admin/src/audit.ts: `experiments.proposals.list` and `experiments.ai.get` in `READ_ONLY_PROCEDURES`
- packages/server-admin/src/experiments/propose/alerts.ts; one entry each in `FLEET_RULES`, packages/server-admin/src/fleet/locales/en.json and tools/checks/experiments-imports.mjs (the new procedure file)
- packages/server-admin/test/experiments/propose/{procedures,alerts}.test.ts; the exact lists of procedures and rules in the existing tests

## Interfaces

- `experiments.proposals.list({ tenantId?, kind?, state?, cursor?, limit? })`, `experiments.read`: newest first by `id` (it sorts by time and never changes), at most 50. Without `tenantId` the platform's only; with it `lookInto` first, one tenant a call. A row: scope, id, kind, subject, state, versions, `reason`, codes, forecast, amounts, testId, testRev, waitsSince, model, costMicroUsd, at, rev. The contract says of `reason`: the AI's own words, plain text.
- `experiments.proposals.decide({ proposalId, tenantId?, rev, decision: 'decline' })`, `experiments.manage`; TAB4S07b adds `start`. Another `rev` is `CONFLICT` `changed_since`. Only `written`, `too_few` and `waits` can be declined. The platform: one transaction of its own with `home.move(…, tx)` and `context.audit.record(tx, { target: 'experiment_proposal:<id>' })`; `movePlatform` cannot serve, it writes the target `experiment:<test id>`, and a proposal may have no test. A tenant: `featuresOf` first, as the existing handlers do (an unknown tenant is `NOT_FOUND`, not a failure), then `opened(…, 'tests_write')`, `tenantHome(db, actorOf(context)).move(…)` as one change, then the staff audit with the target `tenant:<id>` and `detail: { proposalId }`; `recordTenantMove` asks for a test id, so it serves only TAB4S07b's start. `decidedBy` is the staff member.
- `experiments.ai.get()`, `experiments.read`: on, monthMostMicroUsd, rev, the month's use per kind. `experiments.ai.set({ rev, on, monthMostMicroUsd })`, `experiments.manage`, 0 to 10,000,000,000, **in whole cents: a multiple of 10,000**, else `VALIDATION`. Three suites (coverage.test.ts, gate/gate.test.ts, staff-roles/matrix.test.ts) call every procedure with generated input, 1 for a number; without this rule they would really set the shared month's amount to a millionth of a dollar beside the other tests. They are not changed, and the settings row is untouched after them: tested. In no-record-data.test.ts the input of `ai.set` is a refused one.
- A draft cannot be ended: `stop` exists only from `running`, `waits` and `watching` (packages/experiments/src/state.ts), and a check of the table ties `draft` to `started_at`. So declining sets the proposal to `declined` and the draft stays what it is; that it can no longer be started is the work of TAB4S04a, in the start itself, and TAB4S04a puts its own function, which locks the test first and takes the same `tx`, in the place of this decline.
- Alerts, both `info`: `experiment_proposal_waits`, key `experiment_proposal_waits:<proposal id>`, platform proposals in `waits`, params the id and the day; `experiment_ai_month`, key with the month, while `monthIsUsed`. No content, reason or subject in a param or a text.

## Done when

- procedures.test.ts: each procedure with its refusals, an unknown `tenantId` in each that takes one; paging over 120 rows, some written in one millisecond, some changed between two pages: each once
- `TAB4 attack 17: …` `support` reads and can neither decline nor set; a role without `experiments.read` gets neither; a list with `tenantId` leaves the tenant's log row and the record of the look before anything is read; the session of a tenant's owner reaches none of the four
- `ai.set` and `decide` in `platform.staff_audit` hold no content and no reason; list and get stand in `READ_ONLY_PROCEDURES`, as `experiments.list` does; a decline of a proposal without a test has its row in the same transaction: when the audit row fails, nothing is declined
- alerts.test.ts: opens, stays one, resolves; the texts exist in the catalog
- `pnpm test packages/api-contract-admin packages/server-admin/test/{coverage.test.ts,gate,fleet,staff-roles,tenant-access,experiments/propose} packages/server-admin/test/overrides/no-record-data.test.ts apps/admin/test` and `pnpm kpi:k2 --gate` pass
- docs/DECISIONS.md: "two more alert codes than the spec names" (the gate's words); paging by id; the pages come in TAB4S07c
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review: what may each role do, and what of a tenant leaves without the record?

## Out of scope

- Starting a proposal (TAB4S07b), results (TAB4S06b), the pages (TAB4S07c), any new permission.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --attacks '17' packages/api-contract-admin packages/server-admin/test/fleet packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/tenant-access packages/server-admin/test/overrides/no-record-data.test.ts packages/server-admin/test/experiments/propose apps/admin/test`
- `pnpm kpi:k2 --gate`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'two more alert codes than the spec names'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S07a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S07a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`

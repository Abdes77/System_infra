# TAB4S05c · A tenant's proposal becomes a test

## Outcome

What TAB4S04a and TAB4S04b do for the platform holds for a tenant's own things, inside the tenant.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{enter,settle,runner,tenant-store,tenants}.ts
- packages/server/src/experiments/{tenant-store,policy,gates}.ts; packages/server-admin/src/experiments/close.ts: a change in a tenant made by the staff worker

## Owns

- the tenant's half of enter.ts and settle.ts in packages/server-admin/src/experiments/propose/; the tenant's half of tidying and entering in tenants.ts
- packages/server/src/experiments/propose/settled.ts and two lines in `startTenantTest` (packages/server/src/experiments/tenant-store.ts, track TAB1's file; named in the report)
- packages/server-admin/test/experiments/propose/{tenant-home.ts,tenant-stories.test.ts}, more cases in isolation.test.ts; a member that `ProposalHome` lacks, in home.ts and both homes

## Interfaces

- The order of TAB4S04b with `tenantReportOf`, `tenantBaselineOf`, `tenantOff(kind, tenantId, …)`, `lockSubject(tx, subject, tenantId)`, `createTenantTest(db, SYSTEM, input, { by: 'ai' })` (one test per `key`), `startTenantTest(db, SYSTEM, testId, { by: 'ai', rev, now })`. A tenant's kind never confirms (`defineTestKind` refuses it), so the AI never brings a tenant's proposal to `waits`; staff do with a `too_few` one (TAB4S07b), and its answer is `whatToConfirm` without a `run`: no codes, no amounts.
- What the platform does in one transaction with two rows is one `commitChange` here. Where the store owns its change, the proposal is written inside it, by the same two calls as in the platform, with the same checks (`plan_not_by_staff` among them, although no tenant's kind of that family exists today): `proposalForStart` in the function `commitMove` is given (it runs in `validate`), after `startMove`, which throws the gate's refusal, with the `run` that is at hand there (`gateRun` of tenant-store.ts stays private); `proposalStarted` in its `write(tx)`, which may be asynchronous (`where tenant_id = … and id = …`, the row that was found by `test_id`, else by id = the test's `key`; it notes `test_id` when it is empty), not by `home.move`, which takes no transaction in a tenant. `settled.ts` lives in `@erp/server`, because `startTenantTest` runs in the workspace process too, and it touches the tenant's table only.
- **`startTenantTest` makes its own forecast.** When it is null, `by` is the AI and the test has a proposal, the start is refused with `no_forecast`, after the gate's answer, and the row stays `written`. Without a history it is not null but has no days: then the start goes on, because `worthStarting` has decided (TAB4S03d), and no line of the store changes for it.
- **The AI's `on`** is in the platform's database, which the tenant's store never reads: `enterProposal` asks it before the draft and again right before `startTenantTest`. `ai_off` leaves the row `written`. **At the same two moments `tenantNow` (tenants.ts) is read anew**: null, without `experiments.core`, or **its account not open** (`isAccountOpen`, TAB4M2: billing stage `restricted` or `shut`): nothing is made or started, the row stays `written` (the store checks neither feature nor account, its caller does). The first turn after the account is open again goes on with it. A start by staff is not asked for its account (TAB4S07b): staff work for a tenant in every stage, as `experiments.start` does.
- **A trial whose offer switches off `experiments.core`** (found by TAB4M2, confirmed by its review): `tenantNow` takes the features of `tenant_runtime`, which knows no trial, so such a tenant is still asked for. Here `tenantNow` asks `billing_state` in place of `billing_stage` (it answers the stage too, so no second read) and takes them through `jobFeatures(features, billing)` of `@erp/jobs`, as packages/jobs/src/run.ts does, for asking (`askTenant`, `routeNow`) and for both moments above; no second copy of that rule. Nothing is asked, made or started, and the rows go on as for a tenant without the feature.
- **The tidying does not ask for the account**: what is 30 days old is declined in every stage, because it only ends a draft that nothing may start; a running test is never touched by it.
- Creating the draft and noting `test_id` with `test_rev` 1 are two changes. The draft is found again by its `key`, the proposal's id, and checked as in step 6 of TAB4S04b. Declined in between: `home.move` answers null, `enterProposal` ends; the draft stays, and no start gets past `proposalForStart`. `declineProposal` finds a test by its `key` too.
- The rest (from `experiment_applies.undone_at` too, TAB4S04b: decided by the track session for both homes), the 30 days, the tries a day later and the decline are the same functions, never copies. The tenant's turn runs them first (TAB4S05b), before it asks whether anything new may be asked.
- Alerts name no tenant's proposal: `experiment_proposal_waits` is for the platform's. A tenant's `too_few` is seen in the list.

## Done when

- the 18 stories of a tenant pass, unchanged, each through `runProposalTick` (tenant-stories.test.ts, `raw` handed in as in TAB4S04b; the ended test a forecast needs is planted by tenant-home.ts); PS22 is the 30 days of a tenant
- the attacks 1, 2, 14 and 20 over the whole path to a started test, with marks in the version in use, the facts, the answer, the reason and the ref; 14 with the environment and `fetch` stubbed, as in TAB4S05b
- `TAB4 attack 5 (tenant): …` with the decline between the draft and its `test_id`, then `experiments.start` of staff and a pass, `TAB4 attack 6 (tenant): …`, `TAB4 attack 9 (tenant): …` with the AI switched off among its forms, and at each of the two moments the feature taken away, the tenant closed, and its account `restricted` and `shut` (as tenants.test.ts plants them since TAB4M2): no draft or a draft that did not start, the row `written`, and paid again it starts at the next turn, `TAB4 attack 11 (tenant): …`, each as in the brief of TAB4S04a and TAB4S04b
- a tenant on a trial whose offer switches off `experiments.core` is not asked for and starts nothing; the same tenant on a trial whose offer leaves it on, and after the trial, is (tenants.test.ts and at both moments)
- `the first test of a tenant's kind starts by itself`, with `past` by `withPast` (TAB4S03d) and no ended test; without `past`: `too_few`; the past figures of a second tenant change nothing; the sentence about the forecast in `experiments.results` tells the proposal's days
- a start whose forecast cannot be made leaves the row `written`; the same start by staff goes through
- the rest in a tenant: a winner taken back by staff after its test ended, and one taken back by a stop during the watch: no question and no start for 30 days from `undone_at`; the same undo in a second tenant gives this one no rest. The stand-in kind compares `replaces` under its own lock, as in TAB4S04b
- a second tenant with the same kind, the same subject and a test of the same `key` feels nothing: no lock, no row, no report of it
- `pnpm test:split` for the tenant's suites and `pnpm test packages/server-admin/test/experiments packages/server/test/experiments packages/server/test/isolation/experiments.test.ts` pass; `pnpm kpi:k1 --gate` exits 0
- docs/DECISIONS.md: "proposals of a tenant never wait for a confirmation" (the gate's words); that no alert names them; that the rest after a winner taken back holds in a tenant too
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review of a change to tenant isolation. You did not see the work. Which words of a tenant are stored, where, and who reads them; what stays when the tenant is deleted, moved or loses the feature in the middle; is there a write without the tenant in it? The required review of the whole path comes at TAB4S07b.

## Out of scope

- A kind of a tenant that proposes (tracks TAB5, TAB6, TWS6 write them).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests --told 'platform,tenant' --attacks '1,2,14,20,5t,6t,9t,11t' packages/server-admin/test/experiments packages/server/test/experiments packages/server/test/isolation/experiments.test.ts`
- `pnpm test:split packages/server-admin/test/experiments/propose/tenant-store.test.ts packages/server-admin/test/experiments/propose/tenant-stories.test.ts`
- `pnpm kpi:k1 --gate`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'proposals of a tenant never wait for a confirmation'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S05c`
- `node autobuild/steps/tab4-checks.mjs report TAB4S05c 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`

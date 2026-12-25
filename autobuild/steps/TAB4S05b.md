# TAB4S05b · Questions about a tenant's own things

## Outcome

A tenant with the feature gets at most one question a week about its own things, on its own route, with its own words only. What comes back stays in that tenant. A tenant without any test is asked for too.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,money,choose,runner}.ts; packages/db/migrations/tenant/4331_tenant_experiment_proposals.sql
- packages/server-admin/src/experiments/{close,walk}.ts: how the staff worker works in a tenant; packages/server-admin/src/fleet/cursors.ts, `claimPage`
- packages/server/src/experiments/tenant-store.ts (`commitMove`: a change with audit and outbox); packages/server/src/ai/route.ts; packages/server/src/inbox/ai/reply/job.ts, lines 125 to 145: the route read now, and refused when unknown
- packages/server/test/isolation/experiments.test.ts: how attacks between tenants are written

## Owns

- packages/server-admin/src/experiments/propose/{tenant-store.ts,tenants.ts}; the tenant's turn in runner.ts
- packages/server-admin/test/experiments/propose/{tenant-store.test.ts,tenants.test.ts,isolation.test.ts}

## Interfaces

- `tenantHome(db: TenantDb): ProposalHome`: rows of `tenant.experiment_proposals`; each write one `commitChange` with the system actor (`userId` and `staffId` null, `requestId` `experiments.propose`), action `experiments.proposal_<state>`, object kind `experiment_proposal`; audit and outbox hold codes, ids and numbers only. It refuses a kind of scope `platform`. The reader is `{ scope: 'tenant', tenantId, db }`. A tenant has no `due` rows.
- `begin` and `finish` over two databases, each step safe to be the last one before a kill. `begin`: `roomFor('tenant', now)` first, so that without room, or with the AI off, no row is written at all; then the row `asking`; then `reserve`. Refused there all the same (another process took the last dollar in between): the row is closed as `refused`, code `amount_used`, which `mayAsk` does not count as a question. `finish`: `settle`, then the row.
- `nextTenant(now): Promise<string | null>`: without a registered tenant kind that has `propose`, null and no query. Else `claimPage('<prefix>.experiment-proposals.tenants', { everySeconds: 86_400, pageSize: 1, … })` over the active tenants.
- **A pass goes on from tenant to tenant** until one question was asked, or 20 seconds are over, or no tenant is due. One tenant a pass would be under 2,880 a day, and most have nothing to do.
- **The turn of a tenant**, in this order: `platformApi('admin').tenant_runtime(tenantId)` read now; no row or not active: nothing. Then the same `tidy` and `toEnter` as for the platform (lost rows, the 30 days, what is `written`; entering only with `experiments.core`), **before** any question whether something new may be asked: a week, a missing key or an empty month must not hold up what was answered. Then, and only with `experiments.core`: the route `routeOf(runtime.features)` and `stepsModelReady(route)`; a question in the last 7 days; `experiment_off(kind, tenantId)` for each kind; `roomFor`; one subject by `chooseSubjects(home, kinds, now, 1)`; `begin`, the question, `finish`, `afterWritten`.
- One tenant at a time: nothing about it lives longer than its turn. A tenant whose database does not answer in 5 s (`answerOf` in walk.ts) or is gone is passed by and reported with its id and a code.
- Cost is not added to the tenant's own daily number (`countModelUsage` is not called): the platform pays.

## Done when

- `TAB4 attack 1: …` the turns of two tenants interleaved in one process, held by a barrier inside `facts`: each request and each stored row holds only its own planted marks
- `TAB4 attack 2: …` after a refused and a written proposal of a tenant: no planted mark in any text or jsonb column of any table of schema `platform` (walk the catalogue, do not list tables), nor in the other tenant
- `TAB4 attack 14: …` a tenant with `ai.route_eu` and no settings of that route: no request, no cost, no row; a runtime row that cannot be read: the same; with the settings: the request carries `eu`
- `TAB4 attack 20: …` a tenant with the feature, a kind with `propose` and no test at all: one question, and none again for 7 days; 50 tenants with nothing to do and one with a subject: one pass finds it; the pass ends within its time when each tenant is slow
- a tenant without the feature, closed, switched off, or deleted in the middle of its turn: nothing is asked, or the answer is dropped, and nothing of it stays
- a question killed between the two databases (after `asking`, after `reserve`, after `settle`): never asked again, at most one dollar counted; a tenant with a question of yesterday, no key and an empty month: its lost row is closed and its `written` one handed on
- `pnpm test packages/server-admin/test/experiments packages/server/test/isolation/experiments.test.ts` passes, and tenant-store.test.ts also with platform and tenant in different databases (`pnpm test:split`)
- docs/DECISIONS.md: no job in a tenant, and nothing that touches a platform table runs in the client role, with the reasons of the common page; once a day per tenant instead of the hourly tick, and a pass that goes on until one question was asked, so the number of tenants a day is bound by time and not by the number of passes
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review of a change to tenant isolation. Look for: a value that outlives a tenant's turn, a write without the tenant in it, an error or log line with a word of the tenant. The required review of the whole path comes at TAB4S07b.

## Out of scope

- Earlier results in the question (TAB4S03c), the draft test and its start (TAB4S04a, TAB4S04b, TAB4S05c), a tenant's screen or procedure.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --attacks '1,2,14,20' packages/server-admin/test/experiments packages/server/test/isolation/experiments.test.ts`
- `pnpm test:split packages/server-admin/test/experiments/propose/tenant-store.test.ts`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S05b`
- `node autobuild/steps/tab4-checks.mjs report TAB4S05b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`

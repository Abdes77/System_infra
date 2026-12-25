# TAB4S05b · Questions about a tenant's own things

## Outcome

A tenant with the feature gets at most one question a week about its own things, on its own route, with its own words only. What comes back stays in that tenant. A tenant without any test is asked for too.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,money,choose,runner}.ts; packages/db/migrations/tenant/4331_tenant_experiment_proposals.sql
- packages/server-admin/src/experiments/{close,walk}.ts: how the staff worker works in a tenant; packages/server-admin/src/fleet/cursors.ts, `claimPage`
- packages/server/src/experiments/tenant-store.ts (`commitMove`: a change with audit and outbox); packages/server/src/ai/route.ts; packages/server/src/inbox/ai/reply/job.ts, lines 125 to 145: the route read now, and refused when unknown
- packages/server/test/isolation/experiments.test.ts: how attacks between tenants are written

## Owns

- packages/server-admin/src/experiments/propose/{tenant-store.ts,tenants.ts}; the tenant's turn in runner.ts; `export { routeOf } from '../ai/route.ts'` in packages/server/src/experiments/index.ts, because no entry of `@erp/server` that `server-admin` may import has it, and `routeOf` in the exact list in packages/server/test/experiments/kinds.test.ts; a member that `ProposalHome` lacks, in home.ts and both homes
- packages/server-admin/test/experiments/propose/{tenant-store.test.ts,tenants.test.ts,isolation.test.ts}

- the entry of the new `getTenantDb` line in the exact list of packages/server-admin/test/tenant-access/logged.test.ts (`exempt`: the worker, no staff request)

## Interfaces

- `tenantHome(db: TenantDb, actor: Actor = SYSTEM): ProposalHome`: rows of `tenant.experiment_proposals`; each write one `commitChange` with that actor (`SYSTEM`: `userId` and `staffId` null, `requestId` `experiments.propose`; staff procedures hand on their own), action `experiments.proposal_<state>`, for a change without a state `experiments.proposal_changed`, object kind `experiment_proposal`; audit and outbox hold codes, ids and numbers only. It refuses a kind of scope `platform`. The reader is `{ scope: 'tenant', tenantId, db }`. A tenant has no `due` rows: `nextDue` is null, `chosenOn` 0, `addDue` and `dropDue` refuse. `move` with a `tx` is refused (it throws): a caller's transaction would be of the other database or would go round `commitChange`.
- `begin` and `finish` over two databases, each step safe to be the last one before a kill. `begin`: `roomFor('tenant', now)` first, so that without room, or with the AI off, no row is written at all; then the row `asking`; then `reserve`. Refused there all the same (another process took the last dollar in between): the row is closed as `refused`, code `not_asked`, for `amount_used` as for `off`: nothing went out, and `mayAsk` and `lastAsked` do not count it as a question. `finish`, in this order: read the row; when `holder` is another or the lease is over, nothing is settled and nothing written, the dollar stays, null. Then `settle` in the platform's database. Then the row, `where holder = …`. A 23505 there is saved as `refused`, `tried_before`, `sha256` null, inside the same `finish` and without a second `settle`. **Killed between `settle` and the row**: the month holds the true cost, the row stays `asking` and becomes `lost` after its lease; the answer is gone and is not asked for again.
- `nextTenant(now, { cursorPrefix = 'fleet', tenantIds } = {}): Promise<string | null>`, both from `runProposalTick`: without a registered tenant kind that has `propose`, null and no query. Else `claimPage(`${cursorPrefix}.experiment-proposals.tenants`, { now, everySeconds: 86_400, pageSize: 1, tenantIds })` over the active tenants. A null of `claimPage` right after a question only closes the last walk (cursors.ts:158): claim once more before answering null, else the tenant loses that day. Tested: a question on day 0 and the next pass only on day 7, 7 × 24 hours later: it asks (without the second claim it does not); and with a pass a day: none on the days 1 to 6, one on day 7.
- **A pass goes on from tenant to tenant** until one question was asked, or 20 seconds are over, or no tenant is due. One tenant a pass would be under 2,880 a day, and most have nothing to do.
- **The turn of a tenant**, in this order: `platformApi('admin').tenant_runtime(tenantId)` read now; no row or not active: nothing. Then the same `tidy` and `toEnter` as for the platform (lost rows, the 30 days, what is `written`; entering only with `experiments.core`), **before** any question whether something new may be asked: a week, a missing key or an empty month must not hold up what was answered. Then, and only with `experiments.core`: the route `routeOf(runtime.features)` and `stepsModelReady(route)`; `lastAsked()` less than 7 × 24 hours ago: nothing; `roomFor`; one subject by `chooseSubjects(home, kinds, now, 1)`; `current` and `facts` through `answerOf`, and with one of them missing nothing is written or reserved; `begin`, the question, `finish` with that `inUse`, `afterWritten`. **`tenant_runtime` is read again** right before `begin` (still active, still with `experiments.core`, and the route is taken from this read; else nothing is written), again after the answer and before `finish`, and before each `afterWritten`, those of `toEnter` too: `startTenantTest` checks no feature, its caller does, and a question may last 480 s. Changed after the answer: `finish` gets `refused`, code `off`, without content and reason, the money is settled and `afterWritten` is not called; a tenant that is gone gets no row, only its money is settled. The four failures and `not_asked` as in TAB4S05d, by the same function. Whether testing is off for a kind here, `chooseSubjects` asks with the home's tenant.
- One tenant at a time: nothing about it lives longer than its turn. A tenant whose database does not answer in 5 s (`answerOf` in walk.ts) or is gone is passed by and reported with its id and a code.
- Cost is not added to the tenant's own daily number (`countModelUsage` is not called): the platform pays.

## Done when

- `TAB4 attack 1: …` the turns of two tenants interleaved in one process, held by a barrier inside `facts`: each request and each stored row holds only its own planted marks
- `TAB4 attack 2: …` after a refused and a written proposal of a tenant: no planted mark in any text or jsonb column of any table of schema `platform` (walk the catalogue, do not list tables), nor in the other tenant
- `TAB4 attack 14: …` a tenant with `ai.route_eu` and no settings of that route: no request, no cost, no row; a runtime row that cannot be read: the same; with the settings: the request goes to the EU address and none to the default one, also when the default route has no key at all. **`modelHooks.languageModel` stays unset in this case**, because `stepsModelReady` answers true for every route while it is set: the environment and `fetch` are stubbed, as packages/server/test/inbox/ai/route.test.ts does (`standIn`, `configure`, `stubFetch`)
- `TAB4 attack 20: …` a tenant with the feature, a kind with `propose` and no test at all: one question, and none again for 7 days; 50 tenants with nothing to do and one with a subject: one pass finds it, also when a `written` row of a tenant before it throws; the pass ends within its time when each tenant is slow
- a tenant without the feature, closed, switched off, or deleted in the middle of its turn, the feature also taken away while the model is held: nothing is asked, or the answer is dropped, `afterWritten` is not called, and no content and no reason of it stays; `ai.route_eu` granted while `facts` is read: the request goes over the EU route; the AI switched off between `roomFor` and `reserve`: `not_asked`, and the tenant may be asked the next day
- tenant-store.test.ts: a question killed between the two databases (after `asking`, after `reserve`, after `settle`): never asked again, at most one dollar counted, and after `settle` the true cost, the row `lost`; a `finish` whose holder lost its lease changes neither database; a repeat that reaches the unique index: `tried_before`, settled once; a tenant with a question of yesterday, no key and an empty month: its lost row is closed and its `written` one handed on
- `pnpm test packages/server-admin/test/experiments packages/server/test/isolation/experiments.test.ts` passes, and tenant-store.test.ts also with platform and tenant in different databases (`pnpm test:split`)
- docs/DECISIONS.md: "no job of a tenant asks the model" (the gate's words), and nothing that touches a platform table runs in the client role, with the reasons of the common page; once a day per tenant instead of the hourly tick, and a pass that goes on until one question was asked, so the number of tenants a day is bound by time and not by the number of passes
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review of a change to tenant isolation. Look for: a value that outlives a tenant's turn, a write without the tenant in it, an error or log line with a word of the tenant. The required review of the whole path comes at TAB4S07b.

## Out of scope

- Earlier results in the question (TAB4S03c), the draft test and its start (TAB4S04a, TAB4S04b, TAB4S05c), a tenant's screen or procedure.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --attacks '1,2,14,20' packages/server-admin/test/experiments packages/server-admin/test/tenant-access/logged.test.ts packages/server/test/isolation/experiments.test.ts`
- `pnpm test:split packages/server-admin/test/experiments/propose/tenant-store.test.ts`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'no job of a tenant asks the model'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S05b`
- `node autobuild/steps/tab4-checks.mjs report TAB4S05b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`

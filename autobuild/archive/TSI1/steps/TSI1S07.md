# TSI1S07 · Results, retention, the queue

## Outcome

Once a day a tenant's finished units get their figures and its totals are computed again, which also repairs what a kill left out. Units and totals older than 180 days go.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md sections B, C, D
- packages/server/src/automations/ (`registry.ts`, `totals.ts`, `note.ts`), packages/server/src/knowledge/automation-run.ts (`results`)
- packages/server/src/jobs/lifecycle-sweep.ts, packages/server/src/jobs/index.ts; docs/HOWTO.md, "Add a job", "Add a schedule", "Add a feature key"
- packages/server-admin/src/fleet/tick.ts (`sweepPart`), src/fleet/cursors.ts (`updateCursor`), src/fleet/health.ts lines 1 to 45, src/procedures/jobs.ts lines 60 to 83 (`jobsQueueOf`); packages/jobs/src/schedules.ts lines 120 to 160 (`queue.send`)
- packages/server/test/background/lifecycle-sweep.test.ts, packages/server/test/isolation-jobs/lifecycle.ts and README.md

## Owns

- packages/config/src/features.ts: `automations.trials` and `automations.replay`, both "off unless granted"
- packages/server/src/automations/: `results-job.ts`, `retention.ts`; one line in packages/server/src/jobs/index.ts; a call in packages/server/src/jobs/lifecycle-sweep.ts
- packages/server-admin/src/automations/queue-results.ts, its call in `part.ts`; `sweepPart` in packages/server-admin/src/fleet/tick.ts
- packages/server/test/automations/results-job.test.ts, packages/server/test/background/lifecycle-sweep.test.ts (added cases), packages/server/test/isolation-jobs/automations.ts and an addition to lifecycle.ts, packages/server-admin/test/automations/queue-results.test.ts, packages/server-admin/test/fleet/tick.test.ts (added cases)

## Do not change

- packages/automations/**, packages/db/migrations/**, packages/server/test/automations/knowledge-extract-requests.*, request-text.ts

## Rules

1. Job `automations.results`, queue `bulk`, feature `automations.trials`, a daily schedule (`everySeconds: 86400`) of the same name. The feature is off, so today it runs for nobody.
2. A run works at most 5 seconds. For each registered automation: at most 200 units, oldest first, whose figure (never a grade) is finished by time (`began_at + after`), not older than 180 days and not there yet; `server.results(db, units)`; the answers are written with `ctx.commit` or `commitChange` in one change
   (action `automations.results`, audit: key and counts; event `automations.results.written`), only where the figure is still missing. A unit the automation gave no answer for gets `value: null`, so that it is not asked for ever. An answer for a unit that was not handed in is dropped. **A figure of type `ratio` is stored as `min(value, 10)`** (design 5.4: "cut off at 10 inside the tenant"), here once for every automation; `raw` stays as it is. Every write of a unit sets `updated_at = now()`. A full batch: `again`.
3. Then `putTotals` for the UTC day of `began_at` of every unit of this key whose **`updated_at`** lies in the last 15 days (the ones it just wrote are among them). Not "the last 15 days" of `began_at`: a page read again after 60 days adds to a row whose day is 60 days back. This repairs a total that a kill left out, also of an old day, and a late `noteQuiet`.
4. An automation whose `results` throws is logged by key and code; the next one goes on; the job fails at its end, so that the queue tries again.
5. **Hourly from the tick**: `queue-results.ts` queues the job for tenants that have a total with `trial_id` not zero, `counted > 0` and `due_at` in the past: at most 200 tenants a minute, a pass once an hour, its position in a cursor `<prefix>.automations.results`. `jobsQueueOf(database).send('bulk', { v: 1, job, tenantId, ref: null, n: 0 })`; nothing when
   `dispatchConfigured()` is false. In TSI1 no such total exists; TSI3 adds "of an open trial".
6. Retention, tenant: `lifecycle.sweep` deletes units with `began_at` older than 180 days in batches of 1,000 within its own budget, as a change of its own (action `automations.units.expire`), after the logs; a run that finds nothing writes nothing. Platform: `sweepPart` deletes totals with `day` older than 180 days in batches of 10,000 while time is left.
7. Tenant deletion and `RESTORE_OUTSIDE` were done in S03; here the test of a deleted tenant gets units, totals and switches at once and finds nothing left.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/automations/results-job.test.ts packages/server/test/background/lifecycle-sweep.test.ts packages/server/test/jobs/registry.test.ts packages/server-admin/test/automations/queue-results.test.ts packages/server-admin/test/fleet/tick.test.ts packages/server-admin/test/export-delete/export-delete.test.ts` passes; the folders around them and `packages/server/test/isolation/jobs.test.ts` **(gate)**
- the tests hold: 336 hours pass on an injected clock and `kept_facts` appears with the expected number, twice the same result when the job runs twice, a job killed between the figures and the totals and the next one repairs it, a unit that began 60 days ago and ran again yesterday without its totals written (the day 60 days back is right afterwards, and its total holds no `dueAt` in the past), one page of 60 facts against a mean of 0.5 (stored as 10, `raw` 60), 450 due units in three runs, one automation that throws, 401 tenants in three passes of the tick and none twice within the hour
- the isolation case `tenant job automations.results: …` exists; a tenant without the feature gets no run
- `node autobuild/steps/tsi1-checks.mjs split packages/server/test/automations/results-job.test.ts packages/server/test/automations/totals.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

Count the queries of one run for a tenant with 10 automations and 100,000 units, and of one tick with 5,000 tenants. Can the job write a figure for a unit whose day is then not computed again? Can retention delete a unit while the job works on it, and is that harmless? The Review F of TSI1S10 reads `results-job.ts`, `retention.ts` and `queue-results.ts` once more, for tenant isolation.

## Out of scope

- Grades, trials, staff limits; screens.

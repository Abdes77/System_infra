# TADVS05A · [free] Starting runs from events

- Mark: free. Tests write the events themselves. The switch for all tenants and the comparison with real senders are TADVS05B;
  until then one tenant is switched off by its key, and the key is on for nobody.
- Requirements: Q41.2003, 2004 (whose rights), 2005, 2006, 2009, the event half of 2031. Print them: `node
  autobuild/steps/tadv-checks.mjs req Q41.2003 Q41.2004 Q41.2005 Q41.2006 Q41.2009 Q41.2031`

## Outcome

An event of the list starts each published workflow of its tenant that waits for it, once, with only the listed inputs, whatever
is killed or delivered twice.

## Read

- autobuild/steps/TADV-contract.md; packages/workflow/src/events.ts
- packages/server/src/jobs/workflows-trigger.ts (the pattern) and packages/server/src/workflows/{triggers.ts lines 1 to 110,
  runs.ts, index.ts, testing.ts}
- packages/server/src/workflows/hooks.ts: `keptInputs`, `fitsRunInput`
- packages/server/test/workflows/triggers.test.ts lines 1 to 200, exactly-once.test.ts lines 1 to 130, runs.test.ts lines 455 to
  500 (the stages), integrate.test.ts lines 415 to 450 (the seams)
- packages/server/test/isolation-jobs/README.md and workflows.ts; docs/HOWTO.md, "Add a job"
- packages/server/test/advertising/reach/cases.ts and cases/starts.json

## Owns

- packages/server/src/jobs/workflows-event-trigger.ts (new); packages/server/src/workflows/{runs,triggers,index,testing}.ts
- packages/server/test/advertising/reach/starting.test.ts, event-once.test.ts (new)
- packages/server/test/isolation-jobs/advertising-tadv.ts (new); packages/server/test/workflows/integrate.test.ts (the new seam
  joins its list)

## Do not change

- packages/server/src/jobs/workflows-trigger.ts; packages/server/test/advertising/reach/cases/**.

## Interfaces and what is settled

- `StartTrigger` gets `{ kind: 'event'; outboxId: string; input: Record<string, Json> }`; `triggerKeyOf` gives `evt:<outboxId>`;
  the run keeps `input`, its columns `type_id`, `record_id`, `event` stay null.
- `triggers.ts`: the tenant's entry of the index gets a second map by topic, built in the same pass over the same configuration.
  Export `eventTriggersOf(tenantId, topic)`.
- The job file exports `WORKFLOWS_EVENT_TRIGGER_JOB = 'workflows.event-trigger'`, `eventInput(def, payload)` (pure: listed members
  that are text, by input name, cut at 200 code points), `whereHolds(where, input)` (pure: every named input is there and equals
  one of the values), `eventTriggerJobHooks` (the seam, written only in `testing.ts`, with `setEventTriggerRuntime`) and
  `registerWorkflowsEventTriggerJob()`: queue `automation`, feature `core` as a literal, `onEvent` for each exact topic. TADVS09A
  imports these names.
- Order in the job: event of the list, else return; `workflows.core` and the topic's feature on, else return; workflows of the
  topic; `where`; none left, return: up to here nothing is written. Then one `ctx.commit` with
  `startRun(ctx.db, tx, …, { runtime })` per match, `startedBy: null`, `depth: 1`. Audit action `workflow.run.start`, object
  `{ kind: 'event', id: event.id }`, detail `{ topic, started, skipped }`: **no input and no payload** in audit or events. Events
  as the record trigger writes them.
- A payload that is no object is an event without inputs. The tenant is only ever the job's.
- A key switched off after publishing is caught twice: by the job, and by `startRun` (`feature_off`) for another key the body
  needs.

## Done when

- `starting.test.ts`: every case of `starts.json` through `runJobsUntilIdle`; after a case with marks, no mark in `workflow_runs`,
  `workflow_step_runs`, `audit_log*`, the events the job wrote, or a log line; a condition and a template read `input.<name>`; the
  run has the role's rights and `startedBy` null; the index is built once per version for both maps; a running run whose key goes
  off ends as with any missing key
- `event-once.test.ts`: a crash before the commit, inside it after `startRun`, and after it; the same job twice at the same moment
  on two connections: each gives one run and one audit row
- the isolation entry: events of A naming B's and C's ids start nothing in B or C;
  `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs` and `pnpm kpi:k1 --gate` pass
- `pnpm test packages/server/test/workflows` passes
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach
  packages/server/test/workflows/integrate.test.ts` passes
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS05A`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- The switch for all tenants, real senders' payloads, the proof that no step reaches advertising (TADVS05B). Load (TADVS09A, 09B).

## Review

By an agent that did not see the work, on Opus at high effort. Write three crash points of your own; look for a payload member
that reaches a run, an audit row or a log; for a way that an event of one tenant reads another's configuration through the index.

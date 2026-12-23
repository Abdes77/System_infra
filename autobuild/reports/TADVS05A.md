STATUS: DONE

# TADVS05A: starting runs from events

- **`starting.test.ts`** (81 tests), passed:
  - All 74 cases of `starts.json` go through `runJobsUntilIdle`, each in a tenant of its own. Each checks the runs (input, key
    `evt:<id>`, role, `startedBy` null, depth 1, no record columns), the one audit row, the events, the month's counters and, for
    `writesNothing`, that no row was added.
  - Marks: searched in `workflow_runs`, `workflow_step_runs`, `workflow_definitions`, `workflow_usage`, both audit tables, both
    outbox tables (all but the event's own row) and everything logged meanwhile. The test also checks that the event's own row does
    hold the mark, so the search would find it.
  - A condition, a field value and an email template read `input.<name>`. A role that may create companies does so; a role that may
    only read them ends `forbidden` on the same event. `startedBy` is null in both.
  - The configuration is gone through once per version for both maps, and once more after a publish.
  - With only `advertising.workflows` off while runs wait, the event run ends `feature_off` at the step after the wait; the record,
    schedule and webhook runs end `done`.
  - A publish between the match and the start: the eight `changed-*` cases, published for real right after the job asked the index.
- **`event-once.test.ts`** (6 tests), passed: a crash before the commit; inside it after `startRun`, by an error and by ending the
  database connection; after the commit, before the queue heard of it; two jobs at the same moment, where the second is seen waiting
  for the first one's connection (`pg_blocking_pids`). Each leaves one run, one audit row, one event and one run counted. A sixth
  test shows that the trigger key alone refuses a second run when nothing records the job as done; that delivery writes a second
  audit row, with `duplicate`.
- **The tests notice a fault.** Five faults were put into the code one at a time and taken out again: no `where` check in
  `startRun`, no `topic` check there, no topic key in `needed`, the whole payload as input, an index built every time. Each made
  tests fail that cover it.
- **Isolation**: `pnpm kpi:k1 --gate` exit 0: `K1: 0 leaks (2511 cases, 0 failed; … tenant jobs covered 50 of 50)`. A, B and C all
  wait for the same events with the keys on; A's events naming ids of B and C change nothing in B or C.
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/server/test/workflows
  packages/server/test/jobs`: 38 files, 566 passed, 2 skipped (the same two as in TADVS03, in files of `test/workflows`);
  `tadv-checks tests: ok`
- `tadv-checks free: ok`; `tadv-checks scope: ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- `node autobuild/steps/tadv-checks.mjs save TADVS05A`, on the final code:

Verify: exit 0 in 1724 s (1557 test files, 59540 tests)

**This was the second full run; the first was red** (1572 s, one test): `tools/db/prune-test-tenants.test.ts`, case (d), ran over its
120 s limit. It is known from three earlier tracks and passed alone 3 of 3 times. It deletes every closed tenant of the shared local
database, about 2,500 then, and my repeated runs had added to them. Before the second run I made two changes, neither to that test:
the new tests now delete their tenants and plan whole, and I emptied the closed tenants out of the local test database with the
project's own `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (2,591 deleted). So the green run does not show that the case
holds on a full database. Written down as `TADV-F1` in `autobuild/FINDINGS.md`.

Rule 14: nothing to search for: our own engine, tenant isolation and jobs. Used what exists: `defineJob`, `onEvent`, `ctx.commit`,
`startRun`, the trigger index, `runtimeReader`; in tests `runJobsUntilIdle`, `runJob`, `crmWorkspace`, `overrideFeatures`.

Deviations:
- `event-input.ts` also exports `eventDefOf(topic)`: both jobs need the lookup, and the one in `@erp/workflow` is internal to it.
- One more test file, `packages/server/test/advertising/reach/starts.ts`: helpers that both new test files share.
- The isolation entry: an event of A that names B's ids does start A's own waiting workflow, and that run's input holds the text of
  the event. The job looks no id up. What is held is that nothing starts or changes in B or C, and that the job's audit rows and
  events hold no id of theirs.
- Case (b) "the connection is lost" was unstable under load in its first form: it read the answer to the kill before that had come
  back. It now waits for it; 8 of 8 runs passed under the same load.
- An earlier K1 run overlapped with the planted faults and was thrown away; the one above ran alone on the final product code.
  Afterwards only the clean-up in the test helper `starts.ts` changed.
- `docs/ARCHITECTURE.md` still says "The six jobs" of workflows. It is left to TADVS10A, which owns that text.

Provides:
- `packages/server/src/jobs/workflows-event-trigger.ts`: `WORKFLOWS_EVENT_TRIGGER_JOB = 'workflows.event-trigger'`;
  `eventTriggerJobHooks: { runtime: RuntimeReader | null }`; `registerWorkflowsEventTriggerJob(): void`.
- `packages/server/src/workflows/event-input.ts`: `eventDefOf(topic: string): WorkflowEventDef | undefined`;
  `eventInput(def: WorkflowEventDef, payload: unknown): Record<string, Json>`; `whereHolds(where, input): boolean`.
- `packages/server/src/workflows/triggers.ts`: `eventTriggersOf(tenantId, topic): Promise<EventTriggerEntry[]>`;
  `EventTriggerEntry { workflowId; trigger }`; `EventTrigger`.
- `packages/server/src/workflows/runs.ts`: `StartTrigger` with `{ kind: 'event'; topic; outboxId; input }`, key `evt:<outboxId>`.
- `packages/server/src/workflows/testing.ts`: `setEventTriggerRuntime(reader: RuntimeReader | null): void`.
- For tests, `packages/server/test/advertising/reach/starts.ts`: `smallTenant`, `dropSmallTenants`, `publishWorkflows`,
  `eventWorkflow`, `setState`, `patchedRuntime`, `writeEventOf`, `pointAgain`, `written`, `added`, `startRows`, `useRuns`.
- For TADVS05B: the switch for all goes into `runEventTrigger` after the check of the keys and before `eventTriggersOf`.

Size: about 250 + 1,240

Skipped: none. The step has no live check.

For the chain session: `docs/WORKFLOWS.md`, "Feature keys", says that a run whose key is off when a step starts fails with
`feature_off`. The code asks only `workflows.core` and the key of the step's type and, from this step on, the topic's key for a run
an event started. A webhook run goes on after `workflows.incoming` went off, and a schedule run after `workflows.schedule` went off
(the first half is shown by the brief, both by the code in `workflows-step.ts`). The difference is older than this track and was left
as it is, as the brief says. Either the text or the code needs a decision.

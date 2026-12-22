# TADVS09A · [free] KAD20: every event once, with killed workers

- Mark: free. The events are outbox rows that the tool writes.
- Requirements: Q41.2032. Print it: `node autobuild/steps/tadv-checks.mjs req Q41.2032 Q41.2006`

## Outcome

One command proves with real processes that 10,000 events of 100 tenants each start their runs once, in the right tenant, while
the workers are killed a hundred times; and it proves that it would notice if they did not.

## Read

- autobuild/steps/TADV-contract.md
- tools/kpi/jobs.mjs and tools/kpi/jobs-worker.ts (the pattern: database, children, kills, reading, log row); tools/kpi/lib.mjs
  lines 1 to 80; tools/kpi/test/jobs.test.ts
- packages/server/src/jobs/workflows-event-trigger.ts and the test packages/server/test/advertising/reach/event-once.test.ts
- packages/server/src/jobs/index.ts (`registerServerJobs`); packages/jobs/src/registry.ts lines 165 to 210;
  packages/jobs/src/run.ts lines 120 to 175 (what "done" means)
- packages/config/src/server/index.ts (`commitVersion`: a published configuration without the CRM template)

## Owns

- tools/kpi/ads-reach.mjs, tools/kpi/ads-reach-worker.ts, tools/kpi/test/ads-reach.test.ts (new)
- docs/KPI_LOG.md and autobuild/kpi.json, written by the tool

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts. Product code, unless the measurement finds a defect:
  then mend it at the cause, with a test in packages/server/test/advertising/reach/, and say so. No switch for a fault in product
  code.

## Interfaces and what is settled

- `node tools/kpi/ads-reach.mjs --only KAD20 [--events <n>] [--seed <n>] [--plant <name>|all]
  [--gate]`. It uses the database target `jobs` as `kpi:jobs` does (dropped, made, migrated). `--only KAD21` and its `--part` come
  with TADVS09B: leave one clear place for it.
- 100 tenants: 80 with one or two event workflows of one `condition` step, some with `where`; 20 without one. Topics and payloads
  are drawn from the seed; events are written through `commitChange`, 5 % are delivered again after they were done and 5 % run
  twice at the same moment. Two workers; one of them is killed with SIGKILL at a time drawn from the seed, at least 100 kills that
  hit a process with work open (count as `jobs.mjs` does), and started again.
- The expected runs come from an oracle in the tool that reads the event and the workflow list, not from the job's code. Counts:
  runs missing, runs double, runs in another tenant, runs with an `input` other than expected, and **runs that no audit row of
  their own event names as started, or that two name**. Each must be 0.
- **Why the last count (a gap in the spec).** The unique trigger key hides the fault `commit_after_start`: a run started outside
  the job's commit is found again after a kill as `duplicate`, so there is never a second run. What shows it is a run whose
  event's audit row does not name it.
- Planted faults, in the worker file of the tool only: it defines the job `workflows.event-trigger` itself before
  `registerServerJobs()`, which then leaves the name alone. `key_without_event`: the trigger key is made without the event's id
  (runs missing). `commit_after_start`: `startRun` with `tx: null`, then the job's commit (the audit count). A planted run uses at
  most 1,000 events and stops at the first detection once its kills are counted; it records no reading. `--plant all --gate` exits
  0 only when every fault was found.
- **A planted fault must be hit, not hoped for.** The planted job of `commit_after_start` sleeps 30 to 200 ms, drawn from the
  seed, between its two commits (as the probes of `jobs-worker.ts` do), and the tool kills inside that time. The planted run
  counts the kills that landed there and is refused as no measurement below 5; it goes on until it has them, whatever it found
  before.
- Repeatable: the seed is in the reading; `--seed` gives the same events, workflows and kill times.

## Done when

- `node autobuild/steps/tadv-checks.mjs proof KAD20 TADVS09A` and `proof KAD20-planted TADVS09A` pass (in the background, before
  `save`; each under 45 minutes)
- `ads-reach.test.ts`: the oracle and the reading as pure functions, with one made-up case per count that fails; a run with too
  few kills or events is refused as no measurement
- autobuild/kpi.json has KAD20 with seed, events, kills and the five counts; docs/KPI_LOG.md has its row
- `node autobuild/steps/tadv-checks.mjs tests tools/kpi/test/ads-reach.test.ts` passes
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS09A`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`
- no process and no open port is left behind

## Out of scope

- 5,000 tenants (TADVS09B). The switch for all tenants (TADVS05B).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Plant a third fault of your own (for example a `where` that is ignored) in a copy of the worker and see
it found; check that a kill hits open work.

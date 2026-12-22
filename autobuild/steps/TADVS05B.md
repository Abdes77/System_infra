# TADVS05B · [needs TADS] The trigger obeys the switch and fits the real senders

- Mark: needs TADS (its events, its tables).
- Requirements: Q41.2002 (payloads), 2004 (no step reaches advertising), 2006 (the unpaid stop), 2030. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2002 Q41.2004 Q41.2006 Q41.2030`

## Outcome

While events are switched off for all, no advertising event starts a run; what the real senders write is what the list offers; and
it is proven that a workflow can react to advertising but never act on it.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec"
- packages/server/src/jobs/workflows-event-trigger.ts; packages/server/src/advertising/reach/off.ts;
  packages/workflow/src/events.ts
- packages/server/src/advertising/events.ts and the functions that publish each event; a test of TADS that publishes them
- packages/server/src/workflows/steps/index.ts; packages/server/src/connectors/registry.ts and the advertising connectors (which
  operations they declare)

## Owns

- packages/server/src/jobs/workflows-event-trigger.ts
- packages/server/test/advertising/reach/{switch,payloads,no-way-back}.test.ts (new)
- docs/WORKFLOWS.md, section "`event`": who sends which topic today, and the unpaid stop
- packages/config/src/features.ts: the words "and not to be granted yet …" of `advertising.workflows` go, and with them the line
  in docs/RUNBOOK.md: from this step on there is a switch for all

## Do not change

- TADS's code. packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts. The list of topics and inputs: TADVS01B
  compared it with the senders, and a difference it found is settled in this brief before it starts. One found only now is
  `STATUS: BLOCKED` with the sender and the member.

## Interfaces and what is settled

- The job asks `reachOff()` after the tenant's keys and before it reads the workflows, for topics that start with `advertising.`;
  off: nothing is written and nothing is made up for later. A read that fails lets the job fail and run again.
- `payloads.test.ts`: for each sender in `main`, the real change is made and the event's payload read from the outbox: its members
  are the listed ones and no others that hold anything but an id or a code; for a sender not in `main` the test names the topic in
  its title and proves that no code writes it, so the test fails, and must be completed, on the day a sender arrives.
- `no-way-back.test.ts` tests what a run can reach: (1) no file of `packages/server/src/workflows/**` and no
  `packages/server/src/jobs/workflows-*.ts` imports from `advertising/` directly, but `reach/off.ts`; (2) no import chain that
  starts at a step runner (`workflows/steps/**`) or at `connectors/call.ts` reaches a module that defines `proposeChanges`,
  `decideChanges`, `undoChange`, `savePlan`, `launchPlan`, `endPlan`, `startAdvertising`, `stopAdvertising`, `setAccountLimits`,
  `applyChange` or `sendWire` (the test finds the modules by the definitions and fails when it finds none for a name); (3) of all
  registered types (`connectorTypes()` of `connectors/registry.ts`) those whose key ends in `_ads` are at least the five of TADH,
  and each has no operations; (4) no step type has a feature `advertising.*`.
- A chain into `advertising/` that ends elsewhere is allowed. One is known when TADY is in `main`: `middleware/tenant-state.ts` →
  `billing/index.ts` → `billing/events.ts` → `advertising/funds/events.ts` (TADVS01B checked it).
- The unpaid stop: a tenant in stage `restricted` whose advertising stops gets the event and no run (`read_only`); the
  notification of TADS is written all the same. `docs/WORKFLOWS.md` says it in one sentence.

## Done when

- `switch.test.ts`: off, an event of each topic writes nothing and stays without a run after switching on again; a record workflow
  and a webhook workflow of the same tenant still start; the state is read at most once in 30 seconds for 200 events; all through
  the seam of `reach/off.ts`, never by changing the shared row
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/workflow/test/corpus.test.ts
  packages/server/test/workflows packages/server/test/isolation/jobs.test.ts` passes
- `proof KAD20 TADVS05B` passes (the job changed; the tool's database needs the row `all`)
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS05B`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- The report (TADVS06, 07).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Look for a path from a workflow to a change of advertising that `no-way-back.test.ts` does not see (a
record the server reacts to, a connection, a script).

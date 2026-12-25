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
- packages/config/src/features.ts: the words "and not to be granted yet …" of `advertising.workflows` go, and with them the paragraph
  in docs/RUNBOOK.md that starts "**`advertising.workflows` is not to be granted": from this step on there is a switch for all. **In its
  place** stands what stays true: the key is not granted while a build older than TADVS03 still serves or is the target of a
  rollback, because such a build cannot read the tenant's configuration once it holds a workflow of kind `event`

## Do not change

- TADS's code. packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts. The list of topics and inputs: TADVS01B
  compared it with the senders, and a difference it found is settled in this brief before it starts. One found only now is
  `STATUS: BLOCKED` with the sender and the member.

## Interfaces and what is settled

- The job asks `reachOff()` after the tenant's keys and before it reads the workflows, for topics that start with `advertising.`;
  off: nothing is written and nothing is made up for later. A read that fails lets the job fail and run again.
- The job's `account` is `'drops'` (contract section 3): check that TADVS01B wrote it, or write it here when the form came to `main`
  since; else the report says so. The runner then ends the job in a restricted or shut account without calling it, so nothing is
  written at all there; the job's own answer `read_only` stays for the stage that changes in between.
- **The four senders of TADS were planned and not built on 25 December 2026** (TADSS27 `events.ts`, 19d, 15b and 23): take what
  TADVS01B found. `advertising.started` has `only` null when all platforms are meant: a null is no input, so a `where` on `only` never
  holds then; the document says it and `payloads.test.ts` has both. `advertising.stopped` of an account names no account.
- **A tenant that loses `advertising.core`** is stopped by TADS with the cause `feature_off`. The job asks for `workflows.core` and
  `advertising.workflows` and not for `advertising.core`: a workflow that waits for the stop still starts, with its role's rights.
  That is wanted (somebody must hear of it); the document says it and a test holds it.
- `payloads.test.ts`: for each sender in `main`, the real change is made and the event's payload read from the outbox: its members
  are the listed ones and no others that hold anything but an id or a code; for a sender not in `main` the test names the topic in
  its title and proves that no code writes it, so the test fails, and must be completed, on the day a sender arrives.
- `no-way-back.test.ts` tests what a run can reach: (1) no file of `packages/server/src/workflows/**` and no
  `packages/server/src/jobs/workflows-*.ts` imports from `advertising/` directly, but `reach/off.ts`; (2) no import chain that
  starts at a step runner (`workflows/steps/**`) or at `connectors/call.ts` reaches a module that defines `proposeChanges`,
  `decideChanges`, `undoChange`, `savePlan`, `launchPlan`, `endPlan`, `startAdvertising`, `stopAdvertising`, `setAccountLimits`,
  `applyChange` or `sendWire`, or one of TADS's plan of 25 December 2026: `setBudget`, `stopIn`, `pauseCampaign`, `callWire` (the test
  finds the modules by the definitions and fails when it finds none for a name; a name TADVS01B found to be another is the other one);
  (3) of all
  registered types (`connectorTypes()` of `connectors/registry.ts`) those whose key ends in `_ads` are at least the five of TADH,
  and each has no operations; (4) no step type has a feature `advertising.*`.
- A chain into `advertising/` that ends elsewhere is allowed. One is known when TADY is in `main`: `middleware/tenant-state.ts` →
  `billing/index.ts` → `billing/events.ts` → `advertising/funds/events.ts` (read again on its branch on 25 December 2026; TADVS01B
  checks it).
- The unpaid stop: a tenant in stage `restricted` whose advertising stops gets the event and no run (`read_only`); the
  notification of TADS is written all the same. `docs/WORKFLOWS.md` says it in one sentence.

## Done when

- `switch.test.ts`: off, an event of each topic writes nothing and stays without a run after switching on again; a record workflow
  and a webhook workflow of the same tenant still start; the state is read at most once in 30 seconds for 200 events; all through
  the seam of `reach/off.ts`, never by changing the shared row
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/workflow/test/corpus.test.ts
  packages/server/test/workflows packages/server/test/isolation/jobs.test.ts` passes
- `proof KAD20 TADVS05B` passes (the job changed; the tool's database is migrated from empty: the row `all` comes from 4117, else mode
  `seed` of tools/kpi/ads-reach-worker.ts writes it). When it ends with "the work ended after … kills that count", that is the fault
  TADV-F4 of the tool, which TADVS09C repairs: no reading was taken, so start it again and name each try in the report. A count
  that is not 0 is never run away.
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS05B`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- The report (TADVS06, 07).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Look for a path from a workflow to a change of advertising that `no-way-back.test.ts` does not see (a
record the server reacts to, a connection, a script).

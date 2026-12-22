# TADVS04 · [free] Checking, publishing and showing an event workflow

- Mark: free.
- Requirements: Q41.2008, 2009, and `runAs` of Q41.2004. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2004 Q41.2008 Q41.2009`

## Outcome

The editor's check, saving a draft and publishing say the same about an event workflow: it runs as a role, its key is on, its
formulas name inputs that exist. A published one shows in the lists with its kind.

## Read

- autobuild/steps/TADV-contract.md
- packages/config/src/format/stack.ts lines 408 to 446; packages/server/src/procedures/workflows.ts lines 155 to 228 and 590 to
  625
- packages/server/src/workflows/publish-check.ts lines 290 to 320 and 385 to 410; packages/server/src/config-edit-rules.ts lines
  295 to 325
- docs/contracts/configuration.md clause 4.2, the item "at a live workflow" (line 73); docs/HOWTO.md, "How to change a frozen
  contract"
- packages/config/test/workflow-check.test.ts lines 195 to 235;
  packages/server/test/workflows/{check-procedure,publish-check}.test.ts (first 80 lines);
  packages/server/test/procedures/workflows.test.ts (how `workflows.list` and `runs` are tested)
- packages/server/test/advertising/reach/cases.ts and cases/event-workflows.json (`stackCodes`)

## Owns

- the two conditions of `run_as_required` with their comments; packages/config/test/workflow-check.test.ts (added)
- packages/server/test/advertising/reach/publish.test.ts (new)
- docs/contracts/configuration.md: the words "(a `schedule` or `webhook` trigger whose `runAs` is not a role)" become "(a
  `schedule`, `webhook` or `event` trigger …)"; tools/contract-frozen.json by `pnpm contract:record`; its record line in
  docs/DECISIONS.md

## Do not change

- packages/server/test/advertising/reach/cases/**. Files under `packages/*/test/contract/`.
- `publish-check.ts`, `config-edit-rules.ts`: they read kinds generally and need no change; a test proves it. If one does need a
  change, make it and say why.

## Interfaces and what is settled

- **Differs from the spec**, which expects no frozen clause to change: clause 4.2 of the frozen contract names the kinds of
  `run_as_required`. The record line names the clause, the reason (part 41, Q41.2004) and the review
  `autobuild/reports/TADVS04.review.md`.
- An event workflow whose key `advertising.workflows` is off is refused as a webhook workflow is without `workflows.incoming`:
  `feature_off` at `ops.<index>` when a draft is written, the key in `features` of `workflows.check`.
- `workflows.list` and `workflows.runs` answer `triggerKind: 'event'`; for the run a row is written by the test, because nothing
  starts one yet.

## Done when

- `publish.test.ts`: `stackCodes` of every case; for every trigger kind, `stackIssues` and `workflows.check` agree on
  `run_as_required`; a published event workflow; one with the key off, with a role that is gone, with a formula on an input the
  topic does not have, by a person who does not hold all of the role (`run_as_exceeds`); an event workflow with a `notify` step
  that names the trigger's record is refused; the list and the runs show the kind; switching the key off leaves the other
  workflows of the tenant as they were
- `pnpm test packages/config packages/server/test/workflows packages/server/test/procedures/workflows.test.ts` passes
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach/publish.test.ts
  packages/config/test/workflow-check.test.ts` passes
- `node tools/checks/frozen.mjs` passes
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS04`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- Starting runs (TADVS05A).

## Review

By an agent that did not see the work, on Opus at high effort. The review report lists the changed frozen file by its full path,
`docs/contracts/configuration.md`, and says whether the new words are what the code does. Look for a way to publish an event
workflow that runs as a person.

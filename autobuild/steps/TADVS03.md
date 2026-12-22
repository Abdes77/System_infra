# TADVS03 · [free] The kind `event` in the format, checked, published and shown

- Mark: free. The topics are data of this track; no sender is needed and none is claimed. (The spec's TADVS04 is part of this
  step.)
- Requirements: Q41.2001 to 2004, 2008, and publishing in 2009. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2001
  Q41.2002 Q41.2003 Q41.2004 Q41.2008 Q41.2009`

## Outcome

A workflow whose trigger is an event of a closed list can be written, checked, published and listed, with its inputs typed for
formulas; the editor's check, saving and publishing say the same about it. Another module offers an event later by adding one
entry.

## Read

- autobuild/steps/TADV-contract.md (section 4: the list, word for word)
- packages/workflow/src/{types,schema,scope,trigger,refs,limits,index}.ts; tree.ts lines 1 to 80
- packages/workflow/test/{exports,corpus,schema,scope,refs}.test.ts, simulate.test.ts lines 255 to 280, gen.ts lines 85 to 150
- packages/config/src/workflow-check.ts lines 65 to 150; packages/config/src/format/stack.ts lines 408 to 446;
  packages/config/test/workflow-check.test.ts lines 195 to 285; packages/config/test/gen.ts lines 270 to 310
- packages/server/src/procedures/workflows.ts lines 155 to 228 and 590 to 625; packages/server/src/workflows/publish-check.ts
  lines 290 to 320 and 385 to 410; packages/server/src/config-edit-rules.ts lines 295 to 325
- packages/builder/src/workflow-editor/list.ts and its test; packages/api-contract/src/contract/workflows.ts line 58;
  packages/api-contract/test/contract.test.ts lines 200 to 285
- docs/WORKFLOWS.md: lines 1 to 62, "`webhook`", "What a formula can name", "Limits", "Feature keys";
  docs/contracts/configuration.md line 73; docs/HOWTO.md, "How to change a frozen contract"
- packages/server/test/advertising/reach/cases.ts and cases/event-workflows.json;
  packages/server/test/workflows/{check-procedure,publish-check}.test.ts lines 1 to 80

## Owns

- packages/workflow/src/events.ts (new) and the files of `src` above; packages/workflow/test/**: the exact lists, gen, corpus
  files `trigger-event.*.json`, events.test.ts (new)
- packages/config/src/features.ts (one entry at the end), workflow-check.ts (comment only, if at all), format/stack.ts (the
  condition of `run_as_required`); packages/config/test/{workflow-check.test,gen}.ts
- packages/server/src/procedures/workflows.ts (the same condition)
- packages/api-contract/src/contract/workflows.ts (one value), packages/api-contract/test/contract.test.ts (the exact list of
  feature keys and its title: one entry at the end)
- packages/builder/src/workflow-editor/list.ts and its test (one case)
- packages/server/test/advertising/reach/format.test.ts, publish.test.ts (new); docs/WORKFLOWS.md
- docs/contracts/configuration.md, clause 4.2: "(a `schedule` or `webhook` trigger whose `runAs` is not a role)" becomes "(a
  `schedule`, `webhook` or `event` trigger …)"; tools/contract-frozen.json by `pnpm contract:record`; its record line in
  docs/DECISIONS.md

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts (TADVS01A): they are the specification.
- packages/workflow/src/editor/**: no starter and no offer (Q41.2001 says why). Files under `packages/*/test/contract/`.
- `publish-check.ts`, `config-edit-rules.ts`: they read kinds generally and need no change; a test proves it. If one does need a
  change, make it and say why.

## Interfaces and what is settled

```ts
// events.ts; exported from index.ts: WORKFLOW_EVENTS and the two types
export interface WorkflowEventInput { name: string; member: string } // name in the workflow, member of the payload
export interface WorkflowEventDef { topic: string; feature: string; inputs: readonly WorkflowEventInput[] }
export const WORKFLOW_EVENTS: readonly WorkflowEventDef[];
```

- `Trigger` gets `{ kind: 'event'; topic: string; where?: Record<string, string[]> }`. Strict; `where`, when given, has 1 to 5
  names of the topic, each with 1 to 20 different texts of 1 to 200 characters (code points). `WORKFLOW_LIMITS` gets
  `eventWhereNames: 5`, `eventWhereValues: 20`, `eventInputChars: 200`.
- `triggerScope` answers `input` with the topic's names, all `text`: `membersEnv` of `packages/config` then types them without a
  change. `workflowFeatureUnits` adds the topic's feature; an unknown topic adds nothing and never throws.
- `advertising.workflows` in `FEATURES`: "Workflows started by an event of the workspace's advertising; off unless granted, and
  not to be granted yet: no switch stops them for all workspaces at once". TADVS05B takes the second half away. The key is this
  track's own (design 8.3) and names no other: a run needs `workflows.core` and this key only (Q41.2005). Other tracks add their
  keys at the end of the same list: at a merge both sides stay.
- **Names, for later tracks too:** an input's name is lower case with `_`, its member is as the sender writes it. A test checks
  every name against `^[a-z][a-z0-9_]{0,39}$`; docs/DECISIONS.md gets the rule as a line; the report has the line
  `For the chain session:` with the rule and the table of section 4, for `NOTES.md` section 8, because the table in Q41.2002 still
  shows the members as names.
- **Differs from the spec**, which expects no frozen clause to change: clause 4.2 names the kinds of `run_as_required`. The record
  line names the clause, the reason (part 41, Q41.2004) and the review `autobuild/reports/TADVS03.review.md`.
- An event workflow whose key is off is refused as a webhook workflow is without `workflows.incoming`: `feature_off` at
  `ops.<index>` when a draft is written, the key in `features` of `workflows.check`. `workflows.list` and `workflows.runs` answer
  `triggerKind: 'event'`.
- The builder's list gets facts `{ kind: 'event', topic, inputNames }`. **Differs from the spec:** that list holds facts, not
  text, and no screen draws it yet, so no catalog text is added; the report says it under `Screen:`.
- `docs/WORKFLOWS.md`: a section "`event`" (members, the table of topics and inputs, `where`, that a value is cut at 200
  characters, a missing one is empty, `runAs` is a role, an event nobody sends never comes, a topic is never taken off the list
  because a published body must stay readable), an example by its corpus marker, five kinds instead of four, limits, feature keys,
  scope; and when to take the `record` trigger instead: whenever the workflow works on a record.

## Done when

- `format.test.ts`: every case of `event-workflows.json` gives exactly its `issues`; `events.test.ts`: topics and names unique,
  each `input.<name>` parses and types as text, names of `Object.prototype` are refused; that each feature is a key of `FEATURES`
  is tested in packages/config/test
- corpus: at least two valid and four refused files; the generators draw the kind; the exact lists hold 17 values and 15 types
- `publish.test.ts`: `stackCodes` of every case; for every trigger kind `stackIssues` and `workflows.check` agree on
  `run_as_required`; a published event workflow; one with the key off, with a role that is gone, with a formula on an input the
  topic does not have, by a person who does not hold all of the role (`run_as_exceeds`), with a `notify` step that names the
  trigger's record: refused; the lists show the kind
- `node autobuild/steps/tadv-checks.mjs tests` passes with, in one run, packages/server/test/advertising/reach packages/workflow
  packages/config packages/builder packages/api-contract packages/server/test/workflows
  packages/server/test/procedures/workflows.test.ts packages/server/test/ai/builder-help.test.ts
- `C free`, `C scope`, the three `--only` phases pass (`check` holds the frozen files and the contract); last `C save TADVS03`;
  the report has `Verify: exit 0 in <s> s`, `Rule 14:`, `Provides:`, `Screen:`, `For the chain session:`

## Out of scope

- Starting a run (TADVS05A).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Every `switch` and list over trigger kinds in the repository
(`grep -rn "'webhook'" packages apps tools`); a body saved today reads as before; what an old build does with a body of the new
kind; a way to publish an event workflow that runs as a person. **The review report lists the changed frozen file by its full
path, `docs/contracts/configuration.md`,** and says whether the new words are what the code does.

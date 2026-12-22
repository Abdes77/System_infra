# TADVS03 · [free] The kind `event` in the workflow format

- Mark: free. The topics are data of this track; no sender is needed and none is claimed.
- Requirements: Q41.2001 to 2004 (what a workflow gets and may name). Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2001 Q41.2002 Q41.2003 Q41.2004`

## Outcome

A workflow can be written whose trigger is an event of a closed list, with its inputs typed for formulas, everywhere the format is
read. Another module offers an event later by adding one line to the list.

## Read

- autobuild/steps/TADV-contract.md (section 4: the list, word for word)
- packages/workflow/src/{types,schema,scope,trigger,refs,limits,index}.ts; tree.ts lines 1 to 80
- packages/workflow/test/{exports,corpus,schema,scope,refs}.test.ts, simulate.test.ts lines 255 to 280, gen.ts lines 85 to 150
- packages/config/src/workflow-check.ts lines 65 to 150; packages/config/test/workflow-check.test.ts lines 195 to 285;
  packages/config/test/gen.ts lines 270 to 310
- packages/builder/src/workflow-editor/list.ts and its test; packages/api-contract/src/contract/workflows.ts line 58
- docs/WORKFLOWS.md: lines 1 to 62, "`webhook`", "What a formula can name", "Limits", "Feature keys"
- packages/server/test/advertising/reach/cases.ts and cases/event-workflows.json

## Owns

- packages/workflow/src/events.ts (new) and the files of `src` above (not `src/editor/`); packages/workflow/test/**: the exact
  lists, gen, corpus files `trigger-event.*.json`, events.test.ts (new)
- packages/config/src/features.ts (one entry at the end); packages/config/src/workflow-check.ts (comment only, if at all);
  packages/config/test/{workflow-check.test,gen}.ts
- packages/api-contract/src/contract/workflows.ts (one value); packages/builder/src/workflow-editor/list.ts and its test (one
  case)
- packages/server/test/advertising/reach/format.test.ts (new); docs/WORKFLOWS.md

## Do not change

- packages/server/test/advertising/reach/cases/** (TADVS01A): they are the specification.
- packages/workflow/src/editor/**: no starter and no offer (Q41.2001 says why).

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
  change.
- `workflowFeatureUnits` adds the topic's feature; an unknown topic adds nothing and never throws.
- `advertising.workflows` in `FEATURES`: "Workflows started by an event of the workspace's advertising; off unless granted". It is
  a key of this track (design 8.3) and names no other: a run needs `workflows.core` and this key only (Q41.2005). Other tracks add
  their own keys at the end of the same list: at a merge both sides stay.
- The builder's list gets facts `{ kind: 'event', topic, inputNames }`. **Differs from the spec:** that list holds facts, not
  text, and no screen draws it yet, so no catalog text is added; the report says it under `Screen:`.
- `docs/WORKFLOWS.md`: a section "`event`" (members, the table of topics and inputs, `where`, that a value is cut at 200
  characters, a missing one is empty, `runAs` is a role, an event nobody sends never comes, a topic is never taken off the list
  because a published body must stay readable), an example in the document by its corpus marker, five kinds instead of four,
  limits, feature keys, scope; and when to take the `record` trigger instead: whenever the workflow works on a record.

## Done when

- `format.test.ts`: every case of `event-workflows.json` gives exactly its `issues` (`stackCodes` are TADVS04's)
- `events.test.ts`: topics and names unique, names match the pattern, each `input.<name>` parses and types as text; each feature
  is a key of `FEATURES` is checked in `packages/config/test`; `Object.prototype` names are refused
- corpus: at least two valid and four refused files; the generators draw the kind; the exact lists hold 17 values and 15 types
- `pnpm test packages/workflow packages/config packages/builder packages/api-contract
  packages/server/test/ai/builder-help.test.ts` passes; `pnpm check:contract` passes
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach/format.test.ts packages/workflow/test` passes
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS03`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`, `Screen:`

## Out of scope

- `run_as_required` (TADVS04). Starting a run (TADVS05A).

## Review

By an agent that did not see the work, on Opus at high effort. Every `switch` and list over trigger kinds in the repository
(`grep -rn "'webhook'" packages apps tools`); a body saved today reads as before; what an old build does with a body of the new
kind.

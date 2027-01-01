# TBLK3S07 · In the builder

## Outcome

Whoever builds pages chooses "Run an operation" for an event, finds the operation by module and name, says for each value where it comes from, and sees what is still missing and what the workspace's plan does not hold.

## Read

- autobuild/SPEC.md Q60.46; docs/design/part-60.md section 4.4 (the sentence on `ActionEditor.tsx`), 4.5
- packages/builder/src/forms/{ActionEditor,OperandEditor,context,parts}.tsx, forms/index.ts; page-editor/{BlockPanel.tsx,lookups.ts}; puck/config.tsx lines 99 to 256; puck/PuckEditor.tsx lines 52 to 111 and 170 to 172 (`lookups`, `features`); puck/env.tsx lines 17 to 24; src/context.tsx
- how main offers "Run a workflow", the pattern for this step: workflow-editor/RunWorkflowFields.tsx (`useOfferedWorkflows`, `firstRunAction`, `EVENTS_WITH_ID`), workflow-editor/block-types.ts (`eventScopeOf`), `EventScope` and `useEventScope` in forms/context.tsx
- packages/builder/test/forms/{action-editor.test.tsx,helpers.tsx}; e2e/builder-page.spec.ts
- packages/module-registry/src/catalogue.ts; `blockEvents` of `@erp/blocks` (TBLK3S06); packages/i18n/src/key-namespaces.ts

## Owns

- packages/builder/src/forms/{OperationAction.tsx,EventList.tsx} (new), ActionEditor.tsx, context.tsx (one optional member of `EventScope`, such as the feature keys that are on), index.ts; workflow-editor/block-types.ts (`eventScopeOf` fills it) and, in RunWorkflowFields.tsx, only the word `export` before `EVENTS_WITH_ID` if it is used; page-editor/{BlockPanel.tsx,lookups.ts}; puck/config.tsx; package.json; tests packages/builder/test/forms/{operation-action,event-list}.test.tsx (new), action-editor.test.tsx, the tests of the page editor and puck that name the event list
- packages/i18n/locales/{en,ar-XB}.json, `builder.forms.action.*`; docs/DECISIONS.md; pnpm-lock.yaml

## Interfaces

**One event list.** BlockPanel.tsx and puck/config.tsx draw the same list twice today. `EventList` takes its place in both, with the texts, names and markup they have now (each action inside its `EventScopeProvider`, which BlockPanel.tsx fills from the node and puck/config.tsx from the chosen item, `ChosenBlockScope`), and shows `blockEvents(def, settings)`: names from settings appear and go as the settings change. An action bound to a name that is gone stays in the document and is shown as "no longer offered" with *Remove*, never dropped in silence. In Puck the field `on` is made once per type, without settings: whether a type can have events at all is asked of one function beside `EventList` (`events` or `eventsOf` is there), and the settings of the chosen block come from Puck's selected item. The gate looks that neither file reads `def.events` or `def.eventsOf` itself.

**`runOperation` in the action editor**
- Offered when the workspace has `blocks.general`; else only where a stored action has it, with a line that the feature is off (the server refuses to store a new one in a draft: TBLK3S08). The other seven stay as they are, in their order: the six always, `runWorkflow` where a workflow can be run (`useOfferedWorkflows`), as main has it. `ACTION_DOS` stays the list of these seven, because the test of main compares the choices with it; `runOperation` is offered beside it. Whether the workspace has the key comes the way `workflowsOn` comes: from `features` through `eventScopeOf`; outside an event (no `EventScope`) it is not offered.
- The catalogue comes by a dynamic import when the editor first needs it, never with the builder's first load. Choice in two steps, module and operation, with their labels in the person's language (`useNamespacesOf`), sorted by label, with search only if the list needs it. A retired operation is not offered; a stored one that is retired or unknown is shown by its name with "not available".
- One whose feature the workspace has not is shown with "not in this plan" and can be chosen: a page may be prepared. The question it will ask first (the title of `confirm`) stands below the choice, read only: the page cannot change it.
- **Args**, in their order, each with label, help and one of: *a value* (a control that fits the field: text, number, yes or no, money, a choice's own options; for a field that takes several, one entry; not for an object), *a variable*, *a member of the event*, *ask the person* (`ask`; a starting value may stand beside it), *nothing*. Nothing for a required arg says "the person will be asked". Changing the operation keeps the args both have.
- **What is missing** stands in one list above the args: no operation chosen; the arg of the row (`idArg`) neither bound nor asked; a version that the event does not carry (the events whose payload is a record: `EVENTS_WITH_ID`; `open` of the calendar and of `inboxLeads` has an `id` and no version); a page or a variable of `then` not chosen. It warns; saving a draft stays possible, as with the other actions.
- **`then`**: nothing, or one of the four actions, edited by the parts that are there; the same component, not a copy. Its operands offer *a member of the answer* only for an operation with `result: 'row'` (`id`, `version` or a name typed); for every other result there is no such choice, because `then` never reads the event that was pressed (TBLK3S02b).
- What it writes is what `actionSchema` accepts, without empty members.

Blocks first: it is a part of the builder, which stays coded (design part 60, "May stay hand-coded"); no screen is added.

## Done when

- `pnpm test packages/builder`: choosing, binding each way, asking, the states above, `then`; every action the editor can make passes `actionSchema` (random walks over the controls, in a few seconds); an action of each kind of today is written to the same bytes as before; the event list in both editors, with a test block that has `eventsOf`; keyboard and screen reader names; `ar-XB`
- the tests "offers exactly the six actions when there is no workflow to run" and those of "Run a workflow" stay unchanged; the first gets its pair for a workspace with `blocks.general`, with and without a workflow to run
- `then` of an operation with and without `result: 'row'`
- `tblk3.sh static`, `tests` and `shell` (the first load), then `pnpm test:e2e e2e/builder-page.spec.ts` exit 0; that suite is not changed

**Existing code first** (builder rule 14): the operand editor, pickers and parts of `packages/builder/src/forms`, and `Command` of `@erp/ui` for a list with search; no search outside. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/builder packages/i18n packages/blocks packages/blocks-staff packages/runtime packages/site packages/ui apps/admin apps/client apps/portal apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load. The builder is not in it; parts of packages/ui and packages/blocks are.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S08 holds it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. Can the editor lose or change something in a stored page that the person did not touch (an unknown operation, a member of a later version, an event that is gone)? Does it promise anything the run does not do? Would a person who has never seen it understand each word?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- Pickers for ids of people, roles and rows (TBLK5); a picker of views and settings (TBLK4, TBLK5); anything about how `runWorkflow` is offered.

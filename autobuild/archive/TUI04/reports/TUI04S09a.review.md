# Review of TUI04S09a · A button runs a workflow

Verify: exit 0

I changed product files after the builder's full verify, so its result does not cover the code as it is now. I did not run the full verify (rule of the chain since 29 December) and did not check the builder's line about it.

## Found and repaired

1. **Medium: a workspace without the feature was offered "Run a workflow".** The brief says such a workspace sees what it saw. The code relied on its draft holding no workflow, but the draft keeps its workflows when `workflows.core` is switched off, and the server then answers "not found". The builder's test of both editors ran without that feature and passed.
   - Now it is offered only with `workflows.core` on (`EventScope.workflowsOn`, set by `eventScopeOf` from the builder's features in `BlockPanel` and in `EventsField` of Puck).
   - A stored action stays, under its name, with the sentence of a workflow that is off.
   - Tests: "offers nothing in a workspace without workflows, though its draft holds some", and "does not offer it in a workspace without workflows" in the tree and in the visual editor. The session of the both-editors tests now has `workflows.core`.
2. **Low: the record's value could be a number, a yes or no, or an amount.** `packages/runtime/src/actions.ts:131-135` uses only a text and treats the rest as no record, so such a button could never work. The value is now a text only. A stored value of another type is shown as "none is chosen yet" and is not rewritten. Test: "takes only a text for the value of a record: nothing else names one".
3. **Low: two rules had no test.** Breaking either one left all tests green.
   - A block with its own record type leaves out the other types of the page: "leaves out the other record types of the page for a block that names its own".
   - The first choice is a workflow that is on: "starts with a workflow that is on, also when one that is off comes first".

Two lines were added at the end of `docs/DECISIONS.md`. No frozen contract file and no path of the "do not change" lists was changed.

## Open, not repaired

- **Medium: "Run a workflow" cannot be changed to another action in the list.** I ran it in both editors: after choosing "Open a page", the draft still holds the `runWorkflow` action. The new action has an empty page id, which the draft refuses. The person has to remove the action and add one. The cause was there before this step and concerns every kind of action (the builder's report names it too). The existing tests of the action editor expect the empty id, and the brief keeps other kinds of action unchanged, so I left it. Repair: start a page action with the first page, as "Add an action" now does, and keep the other kinds on screen until they are complete.

## The three questions about the form

1. Opened and left untouched, it sends nothing; there is no save button, each change is written as it is made.
2. An untouched stored action is not changed: the tests for a removed workflow, one that does not fit, a feature that is off and a value of another type each assert that nothing was emitted.
3. A missing `recordId` means no record. The form says so when the workflow needs one. I did not test what the server answers then.

State kept on the client: only the half-typed record, inside the component.

## What I ran

- `pnpm test packages/builder/test packages/i18n`: 68 files, 1,106 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. After typecheck and lint only `docs/DECISIONS.md` changed.
- 15 planted faults, one at a time, all taken out. 13 turned a test red at once; the other two are finding 3 and turn one red now. They covered the feature gate (list, sentence, Puck), the text-only value, the first choice, the preset by event and by parameter, the preset after a change of workflow, the half-typed variable, the block's own type, blocks in slots, the page handed on in each editor, and the first page of "Add an action".
- 390 px: the rendered markup of the final code with a 120-character workflow name and four states of the record, in Chromium with the CSS of the existing `apps/client/dist`: `scrollWidth 390, clientWidth 390` each time. This was by hand; no automated test holds it.
- Not run: `pnpm test:e2e`, `pnpm test:a11y`.

## What I read

The diff; `button.ts`, `list.ts`, `OperandEditor.tsx`, `lookups.ts`, `PuckEditor.tsx`, `PageEditor.tsx`; the callers of `lookupsOf`, `ActionEditor`, `BlockPanel` and `eventScopeOf`; the action and operand schemas of `@erp/config`; `actions.ts` and the start of a workflow in `OpenPageProvider.tsx`; the events and `typeId` settings of the blocks. No built-in block uses the `action` widget in its settings, so the event editors are the only place of the action editor today. No file was copied from elsewhere and no package was added.

## The full verify (written by the track session)

First run on the final code, 4,755 s: exit 1; 143,179 passed, 1 failed, 86 skipped. The one red: `packages/server/test/sites/door/counters.test.ts`, "has its part once in a window of the site, also when its counter began in the window before", `AssertionError: expected 201 to be 167`. Cause: the test read the clock of the run and crosses midnight UTC between 22:30 and 23:00; alone it was green at 23:14 UTC. It could not be set aside, because it imports `packages/config/src/index.ts`, which this track changed (two more exports). So the file is now main's repaired one, byte for byte as in main's commit 8197ac1880 (`Date` stands at noon; one more case for midnight; nothing loosened), and the full verify ran again.
Second run: exit 0 in 4575 s; Tests  143181 passed | 86 skipped (143267).

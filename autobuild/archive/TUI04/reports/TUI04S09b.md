STATUS: DONE

TUI04S09b, both briefs (S09b, the refusal; S09c, what will be refused, said before publishing).

Verify: GitHub 9136c7e3c20fc53940c41ba273fdddcface181f9

Attempt 2. Attempt 1 failed the gate on `publish-refusal.test.tsx` (11 tests of 12). That check stops at the first short file: `draft-problems.test.tsx` was short too (3 of 4). Comparing the briefs with the tests gave these gaps, now covered:

- A `feature_off` that a card says was said a second time by the note of the section "Workflows" (`RefusedNote`), and a problem of another object with a code the note did not know (`type_changed` at a field) was called a wrong form of the workflow there, with the general line not drawn. A defect in the code of attempt 1: the new test was red first, then `isPublishRefusal` (`right-words.ts`) was repaired. It now looks at the object the problem stands at as well as the code.
- The refusal and the draft's problems for somebody who may not edit workflows (no button): claimed in the report of attempt 1, not tested.
- The way to the workflow by keyboard from "Versions", after a refused rollback.
- The real editor of data sources in place of the probe section that stood for it.
- Two draft problems of a workflow that read the same; a problem of a workflow the draft no longer has.

Checks run on the final code:

- `node autobuild/steps/tui04-checks.mjs tests packages/builder/test packages/i18n -- packages/builder/test/workflow-editor/publish-refusal.test.tsx=12 packages/builder/test/workflow-editor/draft-problems.test.tsx=4 packages/builder/test/workflow-editor/hidden-notice.test.tsx=8`: exit 0, "publish-refusal.test.tsx 14, draft-problems.test.tsx 6, hidden-notice.test.tsx 11"
- `npx vitest run packages/builder/test packages/i18n`: Test Files 71 passed (71), Tests 1137 passed (1137)
- `npx vitest run packages/server/test/workflows/publish-refusal-reader.test.ts apps/client/test/page-data-builder apps/client/test/builder-access`: Test Files 3 passed (3), Tests 26 passed (26)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

## Done when, S09b

- Eight shapes in words: `publish-refusal.test.tsx`, "says each missing right in words, by name, and no path, code or id"
- Two refused workflows and another object's problem: "says two workflows in cards and another object’s problem in the line, each once"; other object alone: "draws the line for another object’s problem alone, also in the workflows section"
- Each problem once, whatever its code: "says a function that is off in the card, and a field’s old type in the line, with no note beside them"
- `too_many_active`: "says the limit of workflows that may be on"; unreadable: "says a general sentence for what cannot be read"
- Refused rollback: "has the same cards, the rest in its line, and nothing after it succeeds"; "after a refused publish shows its cards once, and they go with a rollback that succeeds"
- Cards kept by a reload and gone after the next success: "is kept by a reload and goes with the next success"
- A data source refused by its own editor (`onRefused`): "has no card for a data source its own editor was refused, though the refusal names a workflow" (the real section "Data sources"; also after going to "Workflows")
- Server's own message read by the screen: `publish-refusal-reader.test.ts` green
- `role="alert"`, focus on the heading, keyboard to the workflow from another section: "is announced, takes the focus, and leads to the workflow by keyboard from any section" (from "Data"); after a rollback: "is announced, and leads from "Versions" to the workflow by keyboard"
- Who may not edit workflows: "offers no way to the workflow to who may publish but not edit workflows"
- No path, code or id in our sentences: asserted in the first test; `test/store/publish-issue-text.test.ts` unchanged and green
- 390 px: "wraps a long name at 390 px". happy-dom has no layout, so this asserts the wrapping classes (`min-w-0`, `break-words`), not a measured scroll width

## Done when, S09c

- Draft problems of two workflows and another object, each once: `draft-problems.test.tsx`, "are said by name in their own list, and the rest in the general one, each once"; "leave no general list when nothing else is wrong"; "say a sentence once when two problems of a workflow read the same"; "stay in the general list for a workflow the draft no longer has"
- Who may not edit workflows: "are read, without a way to the page, by who may not edit workflows"
- The rename: `hidden-notice.test.tsx`, "says on the page, after a rename and before \"Publish\", that the role reads what is hidden"; body: "says what the server answers for a body that names something hidden" (the check is a stand-in); "counts a computed field over a hidden one", "counts the link field of a via"
- No notice: "says nothing to who sees the field, a field only the draft has included"; "says nothing for a record type the answer lacks, or after a failed read"; "asks nothing and says nothing for" a run as the person, staff, without `config.publish`, a role without conditions
- The notice names no field, type or value: asserted in the rename test
- Keyboard from a problem to its workflow: `draft-problems.test.tsx`, "lead to their workflow by keyboard, from another section, also at 390 px" (390 px as above: classes, not measured)

States per screen: loading: none of its own (the cards are drawn from data already held; the notice says nothing until it has an answer). Empty: nothing is drawn. Error: the refusal itself; a failed read gives no notice. No permission: no "Open the workflow" without `config.edit.workflows`, no notice without `config.publish`. Read-only: the cards only read.

`git diff --stat` of the four builder files:

```
 packages/builder/src/Builder.tsx                  | 27 +++++++++++++++++---
 packages/builder/src/context.tsx                  |  4 +++
 packages/builder/src/store.ts                     | 19 +++++++++++---
 packages/builder/src/versions/VersionsSection.tsx | 31 +++++++++++++++++------
 4 files changed, 66 insertions(+), 15 deletions(-)
```

The 15 removed lines are the ones the added code replaces: the two conditions of the builder's two lists, the two `describeError` calls of the store, and the one of the rollback with its import.

NOT FROM BLOCKS: the workflow editor, refusals: the builder itself draws no block (docs/design/part-60.md section 2)
NOT FROM BLOCKS: the workflow editor, what will be refused: the builder itself draws no block (docs/design/part-60.md section 2)

Existing code: no search and no package (platform-specific screens). Used `workflowPublishRefusals`, `workflowValidationIssues`, `workflowDraftIssuesById`, `issueText`, `stepLabels`, `describeError`, `liveRoleDef`, `conditionFields`, `grantCatalogKey` and the `Alert` of `@erp/ui`.

Deviations:
- `store.ts` changed for two things: parting the general line, and `forgetRefusal()` (without it a rollback that succeeds left the cards of an earlier refusal).
- `Builder.tsx` has more than the one line: `openWorkflow` and its state, the two new components, and the condition under which the general line is drawn in the section `workflows`.
- `workflowEditor:issue.missing_ref` changed, so the tests of the editor that expect the old sentence expect the new one (inputs, recipients, run-as, step-tree, steps-connector, steps-messages, steps-records, trigger-form). Only the text.
- `refused.test.tsx`: the case "a refusal of the publish check" expects the card, as the brief says.
- The open workflow now stays open across a change of section (it lives in the builder's context).
- `too_many_active` names the limit in words, without its number (the builder is not given it).
- The `when` of a `via` branch is read by the notice, but a stored role cannot hold one (`accessRule` in `packages/config/src/format/schema.ts`), so no test covers it.
- `versions.test.tsx` is unchanged; the rollback's tests are in `publish-refusal.test.tsx`.
- `autobuild/state.json` and `autobuild/FINDINGS.md` were already modified when attempt 2 started and were not touched by it.

Skipped: none. No browser test (S10); no browser seconds added.

## The full verify (written by the track session)

- Attempt 1's code: exit 1 in 4,352 s, one red: `packages/ads-wire-google/test/media.test.ts` (stack overflow of its helper, board 1043 and 1052; chain D repairs it).
- Attempt 2's code: exit 1 in 4,094 s, three files red, each green alone: the same one; `packages/server-admin/test/revenue/deletion.test.ts` (rows another test left) and `packages/server/test/sites/door/review-order41.test.ts` (a name another test left in a shared rule). Main has repaired the last two by their cause (pull request 292), so main 79c123d8e2 was merged under the step (0b6426b4de) and the run done again. The step's own code is commit ac98d4b71c.
- Merged with main e7da8fba17 (autobuild/reports/TUI04merge5.md): GitHub's run 52686888464 on 9136c7e3c2, every job green, browser suite included.
- Attempt 3 was counted by the gate for the merge alone: main holds the run files of TUI08 under this track's names (`autobuild/SPEC.md`), and this track kept its own. No agent worked in attempt 3 and no code changed.

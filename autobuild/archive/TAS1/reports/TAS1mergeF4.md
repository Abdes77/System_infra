STATUS: DONE

**Ruling of the track session (1 January 2027): A.** `once` stays. `rules.test.ts` names the row with its reason and is strict both ways: no other row may differ, and a name no longer needed fails. Where the text below says "open" or "red", it is the state before this ruling.

Repair of the merge 1cd195411d (track TAS1 with main 20ffb91152). The export and the finding are done. The red evidence test is gone, but the repair makes another test red, and every way past that is one the order forbids. One ruling is needed.

## 1. `personal.pages.create`: open

What stands in the tree: the row in `packages/server/src/assistant/rules/personal.ts` says `repeat: 'once'`, with its reason. **One test is red by it**: `packages/server/test/assistant/rules.test.ts`, "repeat by command id exactly when the input takes one". It was not changed. The review of the merge also says not to use `once`.

Why a lookup in `evidence.ts` (the repair the order and the review expected) cannot be built inside the limits:
- `tools/checks/personal-tables.mjs`, rule 5: nothing in `packages/server/src/ai/` may import personal code, not even a type. So `evidence.ts` cannot call `personal/pages.ts`. Passing the lookup in by a registry would only hide the import from the check.
- A `PersonalUser` from the proposal's user id needs a maker. `personalCaller` needs a whole request, which the clean-up of turns (`turns/end.ts`) and the evidence itself do not have. A new maker needs a new line in the check's list.
- The log of commands cannot hold it. Two tests of main (`pages.test.ts`, `pages-attacks.test.ts`) and the decision of TUP3S03 forbid it: the log would tell of a colleague's page.

What happens to a page that was made and then deleted:
- With `command`: `createOwnPage` makes a new page by design (contract, TUP3S03). By reading, a press or the next call of the turn would do so for up to 13 days after a killed call, and so would a first call that stalls and wakes late. A lookup does not help: the deleted page leaves no row.
- With `once`: nothing runs it again. It is shown `unknown` after two minutes. The price: after a killed call a page that was saved is not said to be saved.
- Support sessions and previews are refused before anything runs. Of an erased user nothing is made again by a repeat.
- `update` runs once. A repeat of `remove` finds no page, takes no other, and ends `unknown`.

The ruling, one of:
- A (recommended): keep `once`, and let `rules.test.ts` name this one row with its reason. `command` is defined as "the same one again returns the first result", which this procedure does not promise.
- B: keep `command`, and allow a new maker, its importer and the way from `ai/` in `personal-tables`, with an independent review. A second page after a deletion stays possible.

## 2. Export: done

`packages/server-admin/src/lifecycle/export.ts` leaves out proposals whose procedure is `personal.*`; a proposal without a procedure stays. Comments corrected. New case in `export-delete.test.ts`, red without the repair (4 rows, not 2).

Other roads, by reading:
- Audit rows of a proposal name the procedure: `hiddenFromTenant` leaves them out already.
- Events `ai.action_*` hold the user's id and the ids of the proposal, its conversation and its turn, no procedure. The stored parts of `ai_messages` hold the proposal's id alone. Both stay, so an id without its row can be noticed.
- The words of the conversation stay, as before.

## 3. Finding: done

`autobuild/FINDINGS.md`, TAS1-V7.

## What ran

- `action-confirm.test.ts`: 108 passed, 4 of them new (own pages: create twice, update, remove).
- `packages/server/test/assistant`, `test/ai`, `test/personal`, `packages/server-admin/test/logs`: 120 files, 4841 passed, 1 failed (the one above).
- `packages/server-admin/test/export-delete`: 6 files, 55 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final tree.
- Not run: the whole `pnpm verify`, browser suites.

Deviations: no lookup in `evidence.ts`, for the reasons above.
Skipped: none.
Rule 14: no search; platform-specific code.

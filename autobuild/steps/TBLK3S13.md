# TBLK3S13 · Documents

## Outcome

Somebody who has never heard of this track lets a button run a module's operation by following one page, and the documents say what is built.

## Read

- docs/ARCHITECTURE.md "Blocks first: the action that runs an operation (track TBLK3)"; docs/HOWTO.md "Blocks first: before you code a screen or add a block", "Name a module's view or operation"; docs/BLOCKS.md sections "Definition" (its lines on `events`, which name seven actions, and on `leads`) and "Tests", and the block `button`; docs/BUILD_REPORT.md, the last track's section as the pattern
- packages/module-registry/src/{operation.ts,modules/members-operations.ts}; packages/blocks/src/actions/settings.ts; packages/permissions/test/matrix/part-60-operations-cases.ts; e2e/fixtures/gallery/operations.json
- the report TBLK3S12; the `Plan changes needed:` of TBLK3S11

## Owns

- docs/HOWTO.md: a new section `## Let a button run a module's operation` right after "Name a module's view or operation"; one line in "Blocks first" that names it. The line of TBLK3S08 at the end of "Name a module's view or operation" (what counts as held) stays. In that section only the sentences on operations that this track made untrue are corrected: that operations get their buttons later and no page uses a name, that no text may have a `{{…}}` (the title and text of `confirm` get `name`, TBLK3S04), and the example of `members.remove`, which now exists. What it says of views belongs to TBLK2
- docs/BLOCKS.md: `eventsOf`, `can` (beside `leads`: which says what), `BlockAction` and `ActionBar` in "Definition" (or beside it), the eighth action, the block `button`
- docs/BUILD_REPORT.md: a new section `## Final build, track TBLK3` at the end; docs/DECISIONS.md only new lines at the end; your report

## What it says

**HOWTO**, as numbered steps somebody follows from nothing to a passing check: declare the operation (args with `names`, `row`, when `confirm` is due and when `quiet` is allowed, `errors`, `refresh`, `result` with `resultAt` and `redirectHosts`); its texts; `pnpm modules:catalogue`; its line in the cases of the matrix; the button on a page, in JSON and in the builder; the feature `blocks.general` (off: a draft cannot gain the action, the browser draws no button and starts nothing; the procedure itself is checked by its own feature and grant only, so never say that the server refuses to run it); what the person is asked and why the page cannot change it; what happens after a lost answer and why a procedure with `commandId` is better. Every name and path is copied from the code. Try the steps with a made-up operation in a scratch clone and take it away again; say in the report what you did and what it showed.

**BUILD_REPORT**: what is there now, that people notice nothing while `blocks.general` is off, the table of TBLK3S12, what is not met or not verified, what the owner has to do (nothing).

**The report** ends with `For the chain session:`, one line each: for TBLK2's steps 9 to 16: `readAgain` asks a view again under `moduleViewKey`, and an operation names the views it changes in `refresh`; `OperationsProvider` and the `modules` that data/modules.ts and TBLK4 give; `RuntimeShared.ours` and the key at TBLK4's `StandardPage` (`pageOf` of TBLK3S02a reads both); `names: 'person'` and `'invitation'` beside the views of members, and `view` of `OperationRunOptions`, which a block of TBLK5 and TBLK6 gives with its row; the files of plan.json, "Shared files"; the `FABLE_OWED` lines, if there are any.

Plain words, short sentences, no history of the track.

## Done when

- both titles stand exactly once in their files; nothing that other tracks wrote is removed or rewritten, but for the sentences named under "Owns"
- `node tools/verify.mjs --only check` exits 0; `bash autobuild/steps/tblk3.sh whole TBLK3S11` exits 0: it proves that no code file differs from the code of the green whole run, so typecheck, lint and every test stand as they are
- the report has `Tried:` and `For the chain session:`

This step carries no whole run; the one of the closing, on the head that lands, holds it.

## For the reviewer

You did not see the work. **You are also the one who checks the acceptance**, which had no review: compare every figure and verdict of the table in autobuild/reports/TBLK3S12.md, and its copy in docs/BUILD_REPORT.md, with docs/acceptance/suites.json and autobuild/kpi.json, "not worse" with the readings of main (`git show origin/main:autobuild/kpi.json`), and judge each entry of `Not verified:`; your report has the line `Acceptance compared:`. Then follow the HOWTO section yourself in a scratch clone, word by word, until `module-catalogue` and the matrix pass for a made-up operation, then delete the clone. Compare every name in the three documents with the code. Repair the documents, not the code; a fault in the code goes into your report.

## Out of scope

- Code, tests, checks; docs/ARCHITECTURE.md but for a wrong name; the documents of other tracks.

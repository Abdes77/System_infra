STATUS: DONE

# TUP1S10: acceptance and the documents

The documents say what the track built, each sentence written from the code. The whole run, the browser suite and the measures were **not** run in this phase: by the brief the track session runs them after the review, and this report claims no result of them.

## Done when

- `node autobuild/steps/tup1-checks.mjs docs`: `tup1 docs: documents of TUP1`, exit 0. `.. owed`: `the independent review stands in autobuild/FABLE_OWED.md`, exit 0.
- `node autobuild/steps/tup1-checks.mjs surface TUP1S10`: `5 path(s) changed by TUP1S10, none it must not touch`, exit 0 (before this report was written; autobuild/state.json is the orchestrator's). `.. surface track`: `157 path(s) changed by the track, none it must not touch; no test loosened, no new environment read`, exit 0.
- `node autobuild/steps/tup1-checks.mjs reviewed --control TUP1S01 .. TUP1S09` with TUP1S06a: all ten `reviewed by an agent that ran tests, planted faults and followed the callers`, exit 0.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`. `node tools/checks/e2e-gate.mjs --reviewed`: `e2e-gate ok: 0 recorded exceptions are reviewed`.
- `node tools/verify.mjs --only typecheck`: `ok in 8.8 s`. `--only lint`: `ok in 20.8 s`. `--only check`: `ok in 115.7 s`, on the final text. Typecheck and lint ran before the last edits, which touched the two Markdown files docs/ARCHITECTURE.md and docs/HOWTO.md alone.
- `pnpm test packages/api-contract/test/contract.test.ts packages/server/test/assistant/rules.test.ts`: `Tests 49 passed (49)`, exit 0. The first of two runs printed vitest's note `close timed out after 10000ms` after the tests had passed; no vitest process was left.
- Beside the brief, the files named under `Requirements:` in one command: `Test Files 18 passed (18)`, `Tests 293 passed (293)`, exit 0.
- Open until after the review, run by the track session: `whole TUP1S10 TUP1S10`, `measured`, `readings TUP1S10 ..`.

Rule 14: nothing generic was built, so nothing was searched, added or copied. The new section links to that of TUP5 in place of telling it again.

Documents: docs/ARCHITECTURE.md (new section "Order and hiding over the role (track TUP1)", 84 lines; a row for `personal_layouts` in the table of tenant tables, which had none; corrected in "The personal layer (track TUP5)": the parts are no longer all empty, `markPersonal` and the next change take `gone_since` off, the change feed names a user's own arrangement too, the archive and the restore name `personal_layouts` and the feed rows; corrected in "The menu, the user menu, Settings": `own` is passed now); docs/HOWTO.md (new section "Let users order one more list of a block"; corrected in "Where other parts plug in": `personalMenu` passes `own`); autobuild/UI_DEFERRED.md (the two rows of TUP1 in "Part 47"); docs/DECISIONS.md (three lines `- TUP1S10:`). docs/HUMAN_TODO.md: none, nothing needs the owner. autobuild/FINDINGS.md: no new line.

`resetUser` was already corrected by TUP1S06a. The paragraphs of the TUP5 section that were corrected were wrapped anew, so their diff looks larger than the change of words.

Requirements: Q47.101 to Q47.111, each with the cases that prove it, all run green here:

| Id | Test |
| --- | --- |
| Q47.101 | `lists 1` to `9` (packages/config/test/personal-lists.test.ts); `registry 1` to `4` (packages/blocks/test/personal-lists.test.ts) |
| Q47.102 | `nav 1` to `8`, `page 1` to `8`, `hostile 1` to `6` (packages/config/test/personal-apply.test.ts); `follows 1` to `5` (personal-follows.test.ts) |
| Q47.103 | `own 1` to `9` (personal-apply.test.ts); `never wider 1`, `5`, `6` (personal-never-widens.test.ts); `issues 3`, `6`, `7` (personal-ops.test.ts) |
| Q47.104 | `cut 3` to `7` (personal-ops.test.ts); `load 2`, `load 3` (packages/server/test/personal/layout-part.test.ts); `path 6` (layout-path.test.ts) |
| Q47.105 | `ops 1` to `13`, `repeat 1` to `5`, `issues 1` to `8`, `cut 1`, `cut 2` (personal-ops.test.ts) |
| Q47.106 | `stay 1` to `16` (personal-ops.test.ts); `never wider 4`; `attack row 7 1` to `7 3` (layout.test.ts) |
| Q47.107 | `table 1` to `6` (packages/db/test/personal-layouts-table.test.ts); `store 1` to `9`, `limits 1` to `7` (layout-part.test.ts) |
| Q47.108 | `change 1` to `8`, `undo 1` to `6`, `reset 1` to `5`, `race 1`, `race 2`, `guard 1` to `4` (layout.test.ts); the matrix with rows/TUP1.ts (matrix.test.ts) |
| Q47.109 | `admin reset 1` to `9` (admin-reset.test.ts); `feed 3` (layout-feed.test.ts) |
| Q47.110 | `load 1` to `6`, `forget 1` to `6` (layout-part.test.ts); `root 1` to `5`, `menu 1` to `6`, `drawn 1` to `6`, `unchanged 1` to `6` (packages/runtime/test/personal/personal.test.tsx); `code 1` to `6` (code.test.tsx); `client 1` to `14` (apps/client/test/personal-layout.test.tsx); `feed 1`, `feed 2` (layout-feed.test.ts) |
| Q47.111 | `sections 1` to `8` (personal-apply.test.ts); `ops 7` to `9`, `issues 4` (personal-ops.test.ts); `follows 3` |

Not from the spec: from the DECISIONS lines of the track, each with its reason there:

- No browser test with two users and a drawer (TUP1S08); `path 1` to `6` over HTTP and the drawn cases stand in its place.
- A `list` with a `viewId` has nothing to arrange (TUP1S01).
- An input the schema refuses is `BAD_REQUEST`, not `VALIDATION`; so is an operation behind an id a later one places (TUP1S06).
- An own field's section follows the field before it, so a `place` may put a field of the app in front of own ones, or answer `not_here` (TUP1S03).
- An own page in the menu is an item without a label, and nothing is drawn for it before TUP3 (TUP1S02).
- The code that lays a layer is a lazily loaded file, so a start may wait up to 3 s for it (TUP1S07).
- `personal_layouts` and the feed rows of a member's own change are in no archive (TUP1S05).
- No entry in `MOVE_POLICIES`: that file is not in the tree.
- `personal.admin.reset` was a step of its own (TUP1S06a), and the documents are this step, not part of TUP1S09.

Screens owed: three, for the chain session to place: "Arrange" on the menu and on a page; the admin's button "put back this person's arrangement"; the user's own home page, for which there is no setting and no procedure yet (`landingPageOf` already takes it as `own`, which nobody passes). No screen was built here, as the brief says.

Wrong in the code: none found.

Deviations:

- The new section has 84 lines; the brief says at most about 80.
- Board order 1186 is not named in docs/DECISIONS.md: no local browser suite of this step was run, so none was stopped by its time.
- No separate line for the finished measures in docs/KPI_LOG.md: the measures write it when the track session runs them.

Skipped: none that needs an account; no entry in docs/HUMAN_TODO.md.

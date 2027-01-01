# TBLK2S16 · Documents

## Outcome

Somebody who builds a module can show its data in a block after reading one page of docs/HOWTO.md, and the design of what was built is written down.

## Read

- the report TBLK2S14 (`Trial:`) and S15; docs/HOWTO.md "Name a module's view or operation" (TBLK1), "Tell the assistant about a new procedure"; docs/ARCHITECTURE.md "Blocks first: the check and the names (track TBLK1)"; docs/BUILD_REPORT.md, the last track's section
- packages/server/src/module-views, packages/server-admin/src/module-views, packages/server/test/module-views/{inputs,view-cases}.ts; packages/blocks/src/rows.ts

## Owns

- docs/HOWTO.md (new section `## Show a module's data in a block`), docs/ARCHITECTURE.md (new section `## A module's data as a source of blocks (track TBLK2)`), docs/BUILD_REPORT.md (new section `## Final build, track TBLK2`), docs/SETTINGS.md or docs/BLOCKS.md only where a sentence is wrong now, docs/DECISIONS.md (lines appended)

### Added after TBLK2S05

- The HOWTO says: set `hiddenWith` of `join` when a joined value tells what a field of the record holds; `join` is `{ columns, read, hiddenWith? }`; the assistant's row of a `recordView` takes `grounds: toldGrounds`.

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.
- `recordView` also has `except` (records a view gives nobody) and `join.hiddenIf` (a joined column hidden for a reason no column tells): autobuild/reports/TBLK2.merge-1.md and TBLK2.merge-1.review.md.
- The HOWTO names `except`, `hiddenIf`, `lookups` of `sqlView`, and the staff's makers of `packages/server-admin/src/module-views`.

### Added after TBLK2S07

- Write that rows of a view go at once after a refusal, as those of records.

## Do not change

- code, tests, tools; a sentence of another track, but where it is no longer true; docs/contracts/**; docs/design/part-60.md

## What the section of docs/HOWTO.md holds, as steps with exact names

1. which maker for what (table of the four), and the twin rule: a view has its twin's feature, grant and narrowing, and calls the same function
2. the places a view needs, in order, each with its file and the check or test that finds it missing; the staff ones apart, with `effect`, permission and `READ_ONLY_PROCEDURES`
3. what may be marked `sort` and `filter`, and the index that goes with it: `notNull`, `order`, when the cursor is a row comparison, and how a test proves it with `explain`; the order of a list without a sortable column (`order`, `whole`); what a joined or added column may not be
4. the attack cases: the one call of `viewCases`, the rows of the matrix, the twin comparison, a review by an agent that did not see the work
5. reading it in a block: `useRows(source)`, `useModuleRow`, `DataNeed`; what a block sees when the view is not for this person
6. how to measure it (`node tools/perf/module-views.mjs`)

DECISIONS lines: the audit view leaves out `detail`; `unreadOnly` left out; the id's direction in `sqlView`; `truncated`; the seats' twin; `people.all` gives what `people.list` gives to the same question and no further page (the whole list is `members.all`); a hidden default sort is never applied.

## Done when

- each of the three titles stands exactly once; every path, name and command in them exists (check each with `ls` or `grep`)
- lines are only added in docs/DECISIONS.md and docs/BUILD_REPORT.md
- docs/BUILD_REPORT.md gives the figures of S15, what other tracks can use now, and what is not built
- `node tools/verify.mjs --only check` passes
- the report has `For the chain session:` (what TBLK3, TBLK5, TBLK11 and TUI02 must know) at the first column

## Commands

- `node tools/verify.mjs --only check`; `grep`, `ls`. You do not run `pnpm verify`: no code is changed, and the gate compares the code with that of the whole run of S14.

## For the reviewer

You did not see the work. Add a small view of your own by the text alone, for a table and for a function; where you had to look into the code, the text is repaired. Then take the view away. Is every sentence true of the code as it is? You never run the full verify; no code file may differ when you end.

## Out of scope

- Pages (TBLK5), operations (TBLK3), the staff app (TBLK11).

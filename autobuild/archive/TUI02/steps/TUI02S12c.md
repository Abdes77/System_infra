# TUI02S12c · The button "Who can see this?" on a record, and every page opens only for whom it is meant

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. One step with one whole run in place of two (orders 1031, item 2, and 1214). Both parts answer one question: is it there for whom it is meant, and for nobody else? They have their own briefs, and **each of them holds in full**, every "Done when" item included:

| Part, in this order | Brief |
| --- | --- |
| The button on a record (QU02.8) | `autobuild/steps/TUI02S12b.md` |
| The three pages on the real router (QU02.7, QU02.9, QU02.10) | `autobuild/steps/TUI02S15a.md` |

Only this differs from them: there is one report, `autobuild/reports/TUI02S12c.md`, with one line `Verify: GitHub` (section 8 of `autobuild/steps/TUI02-DESIGN.md`); the first load is held to **2.7 kB** over main for both; the button's part may change `views/shell.tsx`, by the one prop; and what is said below under "The code since the briefs were written".

## Outcome

An admin presses "Who can see this?" on a record and is on the list of people; nobody else sees the button. Check access, Network and Audit log open for whom they are meant and for nobody else, proven by one test on the client's real router.

## Read

- the two briefs above and what they name under "Read"; autobuild/steps/TUI02-DESIGN.md (sections 3, 4, 6 to 9)
- the lines `Deviations:` and `Review items:` of autobuild/reports/TUI02S11a.md and TUI02S13a.md

## Owns

- what the two briefs own, together, and packages/runtime/test/record-access.test.tsx (new); nothing else

## The code since the briefs were written

- `detail/Actions.tsx` draws up to three buttons (Edit, Delete, PDF), and its condition for drawing nothing names all three: yours is the fourth in both. It gets `type` and `row`, so the ids are there and `Component.tsx` should need no change.
- `readingRuntime` in `AnswerScreen.tsx` names the reads one by one, so `recordAccess` stays out of an answer and of a shared screen without a change there (the file is protected). A printed page is drawn from each block's `print`, never from its component. Both are proven in packages/runtime/test/record-access.test.tsx, which the brief asks for without naming a file; helpers: `packages/runtime/test/render/helpers.tsx`, `answer-screen.test.tsx`, `packages/runtime/test/print/print.test.tsx`.
- `packages/blocks/src/index.ts` gives out the hook and the types, not the button: what it gives out can end up in the first load.
- The pages are those of TUI02S11a and TUI02S13a; the rows of `network` and `audit-log` are in `shell-of.ts` since TUI02S13a. The first part changes `shell.tsx`, so the second is built and proven after it.
- Pressing the button calls `access.viewers`, and one call keeps the roles and units of every member of `nordic` for 30 s. The button's test changes no role; the waits TUI02S11a put into `access-explain.spec.ts` and `access-rules.spec.ts` stay as they are.

## Blocks first

Nothing new is chosen. The report says `Blocks first: part of the existing block detail`; the three pages are code for the reasons their own briefs give.

## Done when

- every "Done when" item of TUI02S12b.md and of TUI02S15a.md is met; the report goes through them under a heading for each part
- `pnpm test packages/blocks packages/runtime apps/client/test packages/builder/test/preview` and `pnpm test apps/client/test/access-pages-open.test.tsx apps/client/test/page-data-chunks.test.tsx apps/client/test/shell-entries.test.tsx packages/server/test/shell` pass
- `PICTURES_DIR=.tmp/gate-pictures pnpm test:e2e e2e/access-explain.spec.ts e2e/crm.spec.ts e2e/network.spec.ts e2e/audit-log.spec.ts e2e/access-closed.spec.ts` passes, and `node autobuild/steps/tui02-checks.mjs pictures record-button`; you looked at the stored pictures
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 2.7 0.7` pass (the smaller number holds once main has the first part; it wins over the numbers in the two briefs); the line `First load:` says the reading before and after, 0.2 kB or less of the step's own is the aim
- broken on purpose, one at a time, and put back: the three of TUI02S15a.md, and the client's condition for passing `onRecordAccess`; each makes a test red
- `Broken on purpose:` and `Entries:` stand in the report, and `Browser seconds: access-explain.spec.ts …` and `Browser seconds: crm.spec.ts …`, each on a line of its own, with the seconds of the other two files too
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- what the two briefs put out of scope; `views/shell.tsx` beyond the one prop.

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs; in `packages/blocks`, `packages/runtime` and `packages/builder` anything but the files the button's brief owns and the new test, existing tests included. A test there that has to change for the button goes into the report with its reason, not into the diff.
**Reviewer** (an agent that saw nothing of the building): take the two parts one after another, each against its own brief. First everywhere a record is drawn without the button's right (another member, the preview, the portal, an answer, a shared screen, print), then each page without the grant, without the feature, and the network page with a kept list; no call may leave the browser there. The review report has a heading for each part with what was checked, "nothing found" included. Changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").

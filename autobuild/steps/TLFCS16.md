# TLFCS16 · Documents

## Outcome

Someone who has never seen this track finds in the documents how the catalogue works, how to renew it, what was measured, and how a later track adds a kind of change.

## Read

- the reports and review reports of TLFCS01 to TLFCS15 (autobuild/reports/), autobuild/plan.json (titles), autobuild/kpi.json (`KLF13`, `KLF13b`, `K1`, `K2`, `K4`)
- docs/ARCHITECTURE.md, its last section (length and tone); docs/BUILD_REPORT.md, section `## Final build, track TADT`; docs/HOWTO.md "Read an exchange rate or a legal entity"; docs/THREAT_MODEL.md rows `CF-8`; docs/RUNBOOK.md, its last two headings
- packages/server/src/finder/catalogue/index.ts, tools/finder/places-import.mjs (usage), packages/server-admin/src/finder/kinds.ts

## What to write

Rule 4 of `autobuild/CHAIN.md`: "a track adds its own section or lines and does not rewrite what other tracks wrote." Only what the code does; every path, command and name is checked against the repository.

1. **docs/ARCHITECTURE.md**, last section `## The catalogue of businesses (track TLFC)`: files and format, the index in parts, squares, the row in use, reading and memory, order by salt and cursor, `count` as an upper limit, shared reading of the file store and why it cannot reach a tenant's file, the platform's record and undo, Norway's register, the import and its crashes. At most 90 lines.
2. **docs/HOWTO.md**, at the end: `## Read the catalogue of businesses` (reader, an empty page with a `next`, errors, the invented catalogue in tests) and `## Add a change that staff can undo` (`noteFinderChange`, one line in `kinds.ts`, permission, tests); one row each for `pnpm finder:import` and `node tools/kpi/finder-catalogue.mjs` in the table under "Commands".
3. **docs/RUNBOOK.md**, at the end: `## The catalogue of businesses`: import by hand, read the report and its `ATTENTION:` lines, activate, go back to the one before, clean, what `catalogue_missing` means.
4. **docs/THREAT_MODEL.md**: the row for `readShared` from TLFCS07's report. The row for the functions is there since TLFCS05.
5. **docs/BUILD_REPORT.md**, last track section `## Final build, track TLFC`: one paragraph; the step table `| Step | Title | Status |`; `| Command | Result |` with the readings of TLFCS15; the fill rates per country with the word `release` or `sample, not a measurement of the release`; `Not verified:`; `Left to the chain session:`.
6. **docs/README.md**: only if it lists the files of docs/research one by one, a line for `finder-places.md`.
7. **docs/DECISIONS.md**: nothing is rewritten; add a decision that a report names under `Deviations:` and that has no line yet.

A step that is blocked or skipped is given as that, and its readings as `not measured`. Never copy a reading older than TLFCS15.

## Owns

- the documents named above, added sections and lines only

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that leaves a row in `platform.finder_catalogues` or
  `platform.finder_changes` holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) while it runs, or
  works in a transaction that is rolled back.
- Decisions: lines `- <step id>: ...` at the end of docs/DECISIONS.md under the heading `## Final build, track TLFC` (add the
  heading at the end of the file if it is missing). No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- None. The track session merges `main`, runs the closing suites and reports.

## Commands

`node tools/verify.mjs --only lint`, `node tools/verify.mjs --only check`, `node tools/checks/findings.mjs --report`,
`git diff --numstat HEAD -- docs` (second column 0 for every file, apart from table lines you extended). No full `pnpm verify`: no code changes.

## Done when

- the sections exist under exactly these headings, at the end of their files
- a script in the report (not kept) checked that every path in the new text exists and every `pnpm` command is in package.json
- the figures equal `autobuild/kpi.json` and TLFCS15's report
- `lint`, `check` and `findings --report` exit 0; no line of another track was removed or changed
- the report has `For the chain session:` with the line for `autobuild/UI_DEFERRED.md` (staff page of the catalogue and of the changes, with its four procedures) and the `Deploy:` line of TLFCS15

## For the reviewer

You did not see the work. Take ten statements of the new text at random and find each in the code. Follow the runbook's steps as somebody who has only that page. If you changed a file, run the commands above again.

## Out of scope

- docs/design, docs/plan, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, CLAUDE.md, any code.

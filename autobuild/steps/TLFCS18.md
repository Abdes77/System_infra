# TLFCS18 · Documents

## Outcome

Someone who has never seen this track finds in the documents how the catalogue works, how to renew it, what was measured, and how a later track adds a kind of change.

## Read

- autobuild/reports/TLFCS17.md (it collects what the other reports leave open), the section `For docs/THREAT_MODEL.md:` of autobuild/reports/TLFCS07.md, autobuild/plan.json (titles only), autobuild/kpi.json (`KLF13`, `KLF13b`, `K1`, `K2`, `K4`), docs/acceptance/suites.json (entry `test:e2e`). No other report
- These files are large: read only the lines named. docs/ARCHITECTURE.md from line 7801 (length and tone); docs/BUILD_REPORT.md from 4494 (`## Final build, track TADT`); docs/HOWTO.md 473 to 480 and 1535 to 1544; docs/THREAT_MODEL.md 228 to 230; docs/RUNBOOK.md from 2235. If a merge moved them, `grep -n` the heading
- packages/server/src/finder/catalogue/index.ts, tools/finder/places-import.mjs (usage), packages/server-admin/src/finder/kinds.ts

## What to write

Rule 4 of `autobuild/CHAIN.md`: "a track adds its own section or lines and does not rewrite what other tracks wrote." Only what the code does; every path, command and name is checked against the repository.

1. **docs/ARCHITECTURE.md**, last section `## The catalogue of businesses (track TLFC)`: files and format, the index with its region, postal and city parts, squares, the memory of an import, the row in use, reading and memory, order by salt and cursor, `count` as an upper limit, shared reading of the file store and why it cannot reach a tenant's file, the platform's record and undo, Norway's register, the import and its crashes. At most 90 lines.
2. **docs/HOWTO.md**, at the end: `## Read the catalogue of businesses` (reader, an empty page with a `next`, errors, the invented catalogue in tests) and `## Add a change that staff can undo` (`noteFinderChange`, one line in `kinds.ts`, permission, tests); one row each for `pnpm finder:import` and `node tools/kpi/finder-catalogue.mjs` in the table under "Commands".
3. **docs/RUNBOOK.md**, at the end: `## The catalogue of businesses`: import by hand, read the report and its `ATTENTION:` lines, activate, go back to the one before, clean, what `catalogue_missing` means.
4. **docs/THREAT_MODEL.md**: the row for `readShared` from TLFCS07's report. The row for the functions is there since TLFCS05.
5. **docs/BUILD_REPORT.md**, last track section `## Final build, track TLFC`: one paragraph; the step table `| Step | Title | Status |`; `| Command | Result |` with the readings of TLFCS17; the fill rates per country with the word `release` or `sample, not a measurement of the release`; `Not verified:`; `Left to the chain session:`.
6. **docs/README.md**: only if it lists the files of docs/research one by one, a line for `finder-places.md`.
7. **docs/DECISIONS.md**: nothing is rewritten; add a decision that TLFCS17's report lists as missing.

A step that is blocked or skipped is given as that, and its readings as `not measured`. Never copy a reading older than TLFCS17.

## Owns

- the documents named above, added sections and lines only

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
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
- the figures equal `autobuild/kpi.json` and TLFCS17's report
- `lint`, `check` and `findings --report` exit 0; no line of another track was removed or changed
- the report has `For the chain session:` with the line for `autobuild/UI_DEFERRED.md` (staff page of the catalogue and of the changes, with its four procedures) and the `Deploy:` line of TLFCS17

## For the reviewer

You did not see the work. Take ten statements of the new text at random and find each in the code. Follow the runbook's steps as somebody who has only that page. If you changed a file, run the commands above again.

## Out of scope

- docs/design, docs/plan, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, CLAUDE.md, any code.

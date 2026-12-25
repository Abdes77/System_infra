Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S17a · Documents: architecture section, decisions D1 to D7, owner's list, block guide, and the lines the track session writes

## Outcome

The documents say what stands in the code after this track, and nothing that does not (`autobuild/CHAIN.md` rule 4: add your own section and lines, rewrite no other track's). No screen is made or changed in this step.

1. **`docs/ARCHITECTURE.md`**: a new section `## Setting up the company and bringing data in (track TUI06)` at the end: the pages and their conditions; `parts/FormDrawer`; the amount field and `MoneyValue`, `hasMoneyRates` and why nothing is asked without use; `convertMoney`; the running import (`packages/runtime/src/data/import-jobs.ts` and `use-import-jobs.ts`: when the first is loaded, whose cache it is after somebody else signed in, where it is kept, when it is emptied, the pace of reading, that created and updated are known only at the end); the block `datasource.table`; the data source editor, `@erp/builder/operation-inputs`, "Try it"; the imports page, `reasons.ts` and its test; connected accounts and what a return address may claim; the silent paths of QU06.17; `"sideEffects": false` of `@erp/blocks` and the test that keeps it true (`tools/bundle/test/import-effects.ts`); `TABLE_HEAD_CLASS`; that a rate set again without a note keeps its note.
2. **`docs/DECISIONS.md`**, at its end: `- TUI06 D1: …` to `- TUI06 D6: …`, the six of the spec's section 8 in its words, and `- TUI06S17a: …`.
3. **`docs/HUMAN_TODO.md`**: one entry in the form of its neighbours, marked TUI06: which feature keys to put in the plans for customers to see these screens (`money.entities`, `money.currencies`, `money.packs`, `records.csv`, `datasources.core`, `imports.scheduled`, with `connectors.core` and a connector), that they start off, how to see it worked; Claude does it at go-live, it is no owner work. That connecting an outside account was tried with a stand-in only and is checked with the first real connector. No secret.
4. **`docs/BUILD_REPORT.md`** (the whole of `test:e2e` stands there as "not run whole locally", orders 124 and 132, with the own specs and their seconds): `## Final build, track TUI06` with the readings of `docs/acceptance/suites.json` and `autobuild/kpi.json` (K1, K2, K6, own browser specs, test:a11y, seconds, import timing, browser seconds) and what stays open (menu entries as TUI06S15c found them; the suite `verify` left out and why).
5. **`docs/BLOCKS.md`**: read it once more against the code: `convertMoney` in four blocks, `datasource.table`, `hasMoneyRates`, no sentence that calls a built thing missing. `docs/HOWTO.md`: one short entry only if a later builder needs it (a settings page with `FormDrawer`).
6. **Lines for the track session.** A builder may not write these files (RULES 11 and "Environment"), so the report holds the exact lines, each at the start of a line, for the track session to apply at closing:
   - `UI_DEFERRED:` one per row of the spec's section 6 (14 rows: 37, 64, 65, 66, 67, 68, 69, 104, 105, 106, 107, 206, 273, 331): the row's own text to find it by, since numbers move, and what to write ("built by TUI06, <step>", with the spec's reservations: **67: not built by TUI06 but by TUI08** (order 109; look on `origin/main` whether it is there and say which of the two holds), the same for the staff part of 66 but for the metric's name; 104 without a currency rule, 206 shows what the API knows, 273 not tried with a real vendor);
   - `FINDINGS:` four table rows in the form of `autobuild/FINDINGS.md` (D6): whose rights a run had; whether an outside account can renew itself; a source's raw answer; a list of one's own imports, and the counts created and updated of a running or cancelled import (D5). More, if the reports name faults outside the track;
   - `OPEN_QUESTIONS:` one for D1 (who may try a draft's data source), in the form of `docs/OPEN_QUESTIONS.md`, with the default that is built;
   - `FABLE_OWED:` the row for `autobuild/FABLE_OWED.md` that TUI06S07 wrote (client-side memory of an import by tenant and user, reviewed on Opus at high), in the form of its neighbours;
   - `For the track session:` the menu entries (from TUI06S15c), order 101 of the board, the line `Deploy:` for the "ready" message (nothing: no migration, no variable), and the risks at the merge (`Builder.tsx`, `context.tsx`, `page-editor`).

## Read

- `autobuild/SPEC.md` sections 6 to 9; `autobuild/reports/TUI06S01a.md` to `S16a.md`; `docs/acceptance/suites.json`, `autobuild/kpi.json`
- The end of `docs/ARCHITECTURE.md` (form of the last sections), `docs/BUILD_REPORT.md` (last track), `docs/HUMAN_TODO.md` (entries 11.x), `docs/BLOCKS.md`, `autobuild/UI_DEFERRED.md` and `autobuild/FINDINGS.md` (read only)

## Owns

- The documents of points 1 to 5; `autobuild/reports/TUI06S17a.md`

## Do not change

- Product code, tests, `docs/acceptance`, `docs/OPEN_QUESTIONS.md`, `docs/plan`, `docs/design`, `autobuild/UI_DEFERRED.md`, `autobuild/FINDINGS.md`; any other track's line.

## Done when

- Every fact of the new section was read in the code (file and name exist: `grep` each one you write); every number stands in a report or a reading.
- `docs/DECISIONS.md` has D1 to D7 and your line; `docs/HUMAN_TODO.md` and `docs/BUILD_REPORT.md` have their entries.
- The report has 14 `UI_DEFERRED:`, at least 4 `FINDINGS:`, 1 `OPEN_QUESTIONS:`, 1 `FABLE_OWED:` and 1 `For the track session:` line, each complete enough to be pasted.
- `pnpm check`, `node tools/checks/report.mjs --extras`, `owner-docs.mjs` and `findings.mjs --schema` exit 0; at most four lines of other text were removed in any shared document.

## Working notes

- Plain sentences, short; say what is, not what was planned. No git. Under `autobuild/` you write only `autobuild/reports/TUI06S17a.md` (first line `STATUS: DONE`).
- Reviewer: hold every stated fact against the code and every number against its reading (`docs/acceptance/suites.json`, `autobuild/kpi.json`, the reports); change documents only. Run the plan's checks; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- **Reviewer (order 231)**: RUN the step's own tests and TRY TO BREAK them: at least one planted fault in the step's code that a test must catch, taken out again (`git diff` proves it). Follow every new or changed function, hook, procedure and setting to ALL its callers and readers. End the review report with two lists: "Ran" (commands and results) and "Read" (files). A review that ran nothing does not count.

## Out of scope

- Archiving the plan, the "ready" message, applying the lines of point 6 (the track session does).

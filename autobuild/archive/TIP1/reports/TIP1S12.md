STATUS: DONE

TIP1S12, the check neutral-words. `pnpm check` now fails on an industry's word in code, catalogs, templates and tables; today's right places are listed one by one.

## Done when

- `node tools/checks/neutral-words.mjs` exits 0: `neutral-words ok: 2669 files, 15 exceptions`.
  Check time: 1.2 s
- tools/checks/index.json holds `"neutral-words"` directly before `"selftest"`.
- The 12 fixtures stand; `node tools/checks/selftest.mjs`: `selftest ok: 231 fixtures of 42 checks`.
  Selftest time: before 27.6 s (219 fixtures), after 21.8 s (231 fixtures); the difference is noise of this machine, both inside 60 s.
- tools/checks/test/neutral-words.test.ts: 31 tests passed, nothing skipped; the brief's vitest command over it and packages/industry-packs: `779 tests passed, every label counted` (`passes:` 14, `found:` at least 12).
- `pnpm verify`: 115,208 passed, 63 skipped, `verify: pnpm test ok`.
Verify: exit 0
Verify time: 3411 s

One verify run of mine was stopped by me after about 35 s, on the orchestrator's word, to make the repair below; it is not one of the two runs. The run above is the only full run, started after the repair; nothing changed during or after it except this report.

## Repair from the orchestrator (the brief was at fault)

"Files that are not UTF-8 are not read" let one broken byte exempt a whole file, its path included, in silence. Now a file of an area that is not valid UTF-8 fails with `<file>: not valid UTF-8`, counts as a file of its area, and its path and text (decoded without `fatal`) are still searched. Taken out of the known limits in the header comment and in DECISIONS, with a `found:` test. The orchestrator's case set afterwards: `316 passed, 0 failed, 46 notes`.

Exceptions:

| File (tools/checks/neutral-words-allow.json) | Words: places | Reason |
| --- | --- | --- |
| packages/ads-text/src/rules/words.en.json | dealer 6, car 1 | forbidden phrases of advertising platforms: the phrase is the content of the list |
| packages/ai-evals/src/calibration/probes.ts | tyre 2, bike 1 | invented examples of an evaluation |
| packages/ai-evals/src/testing/demo.ts | tyre 2 | invented examples of an evaluation |
| packages/intake/dictionaries/sv.json | registreringsnummer 1 | header for a company's registration number |
| packages/intake/src/shapes.ts | bil 5, car 1 | "bil" is short for billion; "car" is in a comment the tokeniser reads as text |
| packages/knowledge/src/rank.ts | dealer 1 | a word list for ranking |
| packages/server/src/adapters/pdf.ts | trailer 1 | the trailer of a PDF file |
| packages/server/src/finder/catalogue/categories.json | vehicle 10, dealer 11, car 9, truck 5, automobile 4, motorcycle 4, boat 3, fuel 3, workshop 3, båt 2, garage 2, marina 2, tyre 2, bike 1, bilar 1, bilhandlare 1, fordon 1, trailer 1, verkstad 1, vin 1 | catalogue of kinds of businesses: the trades' names are its content |
| packages/server/src/intake/ai-map-request.ts | bil 5, car 1, boat 2, vessel 2 | billion; a comment read as text; an invented example in an instruction to a model |
| packages/site/src/parts/{area,contact,hero,legal}/sample.ts (4 entries) | workshop 1 each | sample texts of a website |
| templates/crm/intake/profiles/google-contacts.json | mileage 4 | column names of another system's export |
| templates/crm/intake/profiles/outlook-contacts.json | car 4, mileage 4 | column names of another system's export |

Slips: none. No name or file in packages/industry-packs/src holds an industry's word, so nothing was renamed, and no product file was changed.

For the reviewer (the brief asks for a judgment): packages/server/src/intake/ai-map-request.ts, lines 167-168, the invented example with a table "Boats 7" and the type `vessel`, which every company's import sends to the model. It is excused as the brief's table says; please write down whether it may stay.

Rule 14: nothing generic, no search (a platform check of our own words, on tools/checks/lib.mjs).

Deviations:
- A file that is not valid UTF-8 fails instead of being skipped (see the repair above).
- `templates/crm/intake/fixtures/` is not read (as the brief says; a deviation from the spec, recorded in DECISIONS).
- Settled beside the brief (DECISIONS): a combining mark is part of an identifier; a dollar-quoted SQL body is read as SQL; escapes are decoded in every quoted SQL text; `.json` is read string by string without parsing; a number too high in an exception prints only the exception line.
- autobuild/state.json shows as changed in the working tree; this step did not touch it.

Skipped: none.

Files: tools/checks/neutral-words.mjs, neutral-words.json, neutral-words-allow.json, fixtures/neutral-words/ (12 cases), test/neutral-words.test.ts, index.json; docs/DECISIONS.md (4 lines).

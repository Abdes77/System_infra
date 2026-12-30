STATUS: DONE

# TIP1S14 · Integration, acceptance and documents

Verify: exit 0 in 6224.8 s, 141109 tests passed, 0 failed
E2E: exit 0, 234 passed
KIP1: 0 broken packs accepted of 200, 0 good packs refused, 0 refused with another answer than expected (target 0, 0, 0): met. 40 from attempts, 80 from vehicles, 55 from boats, 25 from services; 3 good packs.
KIP2: 0 places with an industry word that no exception names (target 0): met. 3226 files, 19 exceptions.
Merge of main: c235e15c79f8198316a0d669dd5bc975fbd083ed
Copied files: none
Deploy: nothing (no variable, migration, job or start-up check; `git grep -n '@erp/industry-packs' -- apps packages ':!packages/industry-packs'` prints nothing)
Frozen contracts: none changed
Rule 14: nothing generic, no search.

## Done when

1. Readings. `INDUSTRY_STEP=TIP1S14 node tools/kpi/industry.mjs --only KIP1,KIP2 --gate`: both `target met`, exit 0. `autobuild/kpi.json` has `TIP1-KIP1` and `TIP1-KIP2` with `pass: true`, value 0; `docs/KPI_LOG.md` has a row of each for TIP1S14.
2. Sections, rows and items. docs/ARCHITECTURE.md: row in section 1, line and paragraph in section 2, "Industry packs: the format (track TIP1)" (92 lines), KPI rows KIP1 and KIP2 in section 17. docs/HOWTO.md: the four sections. docs/HUMAN_TODO.md: "Part 48" with TIP1-1 and TIP1-2. docs/BUILD_REPORT.md: "Final build, track TIP1". docs/DECISIONS.md: `TIP1S14:` lines at the end. `git diff --numstat 3fb1488b3 -- <the five documents>` (as committed in ef7c485d1): 101/0, 67/0, 11/0, 28/0, 11/0 (no line removed).
3. `pnpm test:e2e` (in the background): last line `TIP1S14 e2e exit 0`, `234 passed (36.3m)`.
4. `pnpm verify` (in the background, once): last line `TIP1S14 verify exit 0`; `Test Files 3163 passed | 37 skipped (3200)`, `Tests 141109 passed | 84 skipped (141193)`; `.tmp/verify/vitest.json` has `success: true`, 0 failed. No verify run of any kind after it.

The step's other checks: `pnpm lint` exit 0 (warnings and infos only), `pnpm check` ok, `neutral-words` and `owner-docs` ok. The commands the HOWTO sections name were run: `pnpm test packages/industry-packs` (897 passed), `node tools/checks/neutral-words.mjs`, `node tools/kpi/industry.mjs` with `--list`, `--gate`, `--no-write` and `--quick`.

## The documents and the independent reading

After the first writing an independent reading compared the documents with the code, and the orchestrator sent its points. Each was checked against the code; the documents were corrected during the browser run (no browser test reads them), and lint, check and the full verify came after the corrections. Corrected: the KIP1 paragraph of "Add a pack" (`pnpm verify` runs the same 200 packs in `tools/kpi/test/industry-packs.test.ts`); "retire, never remove" (`required`, `main`); BT-1 and BT-2 (ISO 10087 clause 4) and VEH-5 ("the DVLA format"); what `packObjects` leaves out and which schemes are not seen; how to act on a red `neutral-words`.

Deviations:
- The brief's sentence that `pnpm verify` does not run KIP1's packs is wrong; the HOWTO says what holds.
- docs/HUMAN_TODO.md: "Part 48" stands before "Part 49", so also before "Part 50".
- No row of pack-facts.md has `confirmed: false`; TIP1-2 names VEH-1, VEH-2, VEH-3, VEH-5, BT-1 and BT-2.
- The section `post_kinds` is not built (`packages/posts` exists), as the brief says.
- During the step a commit `ef7c485d1` ("WIP, not reviewed: TIP1S14, documents and hand-over") appeared on the branch with these documents and `autobuild/handoff/TIP1.md`. This step did not commit and did not write that file.
- docs/design/part-48.md: the differences are those already in docs/DECISIONS.md (the `TIP1S*` lines).
- The verify run took 6224.8 s, longer than the earlier steps' runs.

Skipped: none (TIP1-1 and TIP1-2 in docs/HUMAN_TODO.md are reading work, not live checks).

For the chain session:
- **`neutral-words` runs again after the closing merge** (`node tools/checks/neutral-words.mjs`): `main` can bring a word or move a number of places in the allow file. It will refuse words of branches not merged yet (seen: final-build-tws11, packages/knowledge/src/profile; final-build-tadm-e and tadm-c, packages/server/src/advertising/managed/trades.json; final-build-tada-d, packages/server/src/advertising/planner). Each adds an exception with file, words, numbers and reason (docs/HOWTO.md, "Add a pack", "When `neutral-words` is red"). The hits on tadm-e, tadm-c and tada-d were seen with `git grep`; for tws11 this step's short word search showed no certain hit, it is the reading's finding.
- **autobuild/specs/TIP1/ stays where it is until the track closes.**
- **post_kinds:** left to a step of its own. A pack writes the plain key of a kind and the section's file puts `pack.<pack>.` in front before `checkPostKind` is asked; first the step adds the pack's key to `PackRefs` and allows the import of `@erp/posts` (`test/imports.test.ts`, `.dependency-cruiser.cjs`, the grep of the gates).
- **Not confirmed:** parts of VEH-1, VEH-2, VEH-3, VEH-5, BT-1, BT-2 (TIP1-2). ISO 3779 and ISO 10087 were not read by this track; TIP9S03 and packages/units/src/check-digit.ts name clause 4 of ISO 10087:2006 (14 characters, no check digit).
- **TIP2:** take a retired field out of `required` and a retired identifier out of `main`; `checkPack` accepts both left in. Settle TIP1-F14-C1 first. `packObjects` carries no `group`, `unitOf`, `required` or `retired`.
- **TIP8:** words: `wordsFor`, `resolveWords`, `wordsIn`, `defineWord`, `wordFormFault`; refuse at publishing every text with a use that is not `known` (also `$t( words:`, which i18next would replace); resolve a text once; count lengths in code points (`[...text].length`). `packObjects` answers `rev` 1 always: publishing raises it for a changed object. `extensible` is the object form, `class` the key of the type's field; the options of that field must hold retired classes too, else `stackIssues` answers `invalid_formula`; run `stackIssues` (at most 100 formulas on a type). `MODULES_BY_CONSENT` is the list signup links and the staff's installing refuse.
- **TIP9:** check digit of a vehicle number at position 9; who it binds is in the report of TIP1S09; an older right number can fail, so a wrong digit warns and never refuses. No check digit for hull numbers; `bt_hull` has `check: null`. A European hull number is stored with its country code, an American one has 12 characters without "US-". On a Swedish personal plate O and 0, I and 1 count as the same.
- **TIP11:** `ai.about` is data under its own heading; it can hide an instruction in Unicode tag characters, and names can hold code-like text: judge both before a model reads them.
- **TIP12:** in a layer a retired field or option looks like a live one: ask the pack. packages/ui/src/layout/nav-icons.ts is read by `neutral-words` and has an exception with exact counts: a new icon name there needs the count raised, a new file of its own an exception.
- **TIP13:** `helperKind` of src/sections/helpers.ts, which says what a part of a section is, is not exported; exporting it only adds. Take retired entries out of `required` and `main`. A step that lets a company write packs has to judge the known gaps of `looksLikeAddress` and of links (docs/DECISIONS.md, TIP1S03, TIP1S11). The format cannot say: equipment or options per class, words per class, names of headings, the Swedish mil.

Findings of all steps:
- **TIP1-F1** (TIP1-F03-1): `packages/server/test/scim/harden.test.ts:409`, "T12E harden 10", `expected 401 to be 429`; red once in TIP1S03, 16 of 16 alone, green in its later runs and here. For the keeper.
- **TIP1-F2** (TIP1-F03-2): `packages/records/test/rollup/store-answer.test.ts:468`, "memory-separate", `Test timed out in 5000ms`; red once in TIP1S03, 47 of 47 alone, green later and here. For the keeper.
- **TIP1-F14-C1** (not repaired; this step changes no code): the measure `count`. `checkPack` demands a text of 1 to 20 characters as `measureUnit`; `measureUnitFits` of `@erp/units` accepts only `null` for it. Run on the sample pack: `measureUnit: null` gives `checkPack` `[{"path":"unit.classes[0].measureUnit","code":"format"}]` and `measureUnitFits('count', null)` `true`; `"x"` and `"cycles"` give `checkPack` `[]` and `measureUnitFits` `false`. No class that counts satisfies both; no shipped pack counts. To be settled before TIP2.
- No test failed in this step's browser run or full verify.

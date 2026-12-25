STATUS: DONE

# TIP9S08: acceptance and documents

Added lines only in `docs/ARCHITECTURE.md`, `docs/HOWTO.md` and `docs/DECISIONS.md`. No code was changed.

Verify: exit 0

KPI: TIP9-K1 = 0 states, days and identifiers judged wrongly over 100,000 generated cases (20,000 moves, 30,000 identifiers, 50,000 holding histories); 20,000 cost lists on top, also 0.
KPI: TIP9-K2 = the shared suite passes on the stand-in, 180 cases of 180 (the block has 181 tests with "at least 60 cases").

Deploy: nothing

For the chain session: see `docs/DECISIONS.md`, track TIP9, `### What the neighbours take from TIP9` (lines for TIP2, TIP3, TIP7 and chains C, D, A).

## Done when

1. KPI run. `pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs && pnpm vitest run packages/units --reporter=json --outputFile=.tmp/tip9-kpi.json`: exit 0; 19 files, 782 tests, 782 passed, 0 failed, 0 skipped. `TIP9-K1 ... counted 20,000` (states), `counted 30,000` (identifiers), `counted 50,000` (holdings) and `counted 20,000` (costs) passed. `TIP9-K2 shared suite on the stand-in`: 181 of 181. The JSON file was removed afterwards.
2. One full `pnpm verify`, in the background, run to its end: exit 0 after 51 minutes. 54 of 54 tasks; test files 2707 passed, 34 skipped; tests 116458 passed, 63 skipped (none of the skipped ones is in `packages/units`, see point 1).
3. `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 54 frozen files match the manifest and are reviewed", exit 0. `node tools/checks/e2e-gate.mjs --reviewed`: "e2e-gate ok: 0 recorded exceptions are reviewed", exit 0.
4. Documents: ARCHITECTURE has the table row, `units         -> (none)`, one import bullet and the last section `## The pure rules of a unit (track TIP9)`; HOWTO has the last section `## Use the rules of a unit, and test without the unit record`; DECISIONS has the lines and the subsection at the end of the track's section. `git diff docs | grep -c '^-[^-]'` = 0. A script over `src/index.ts` and `src/testing/index.ts`: 106 exports, none missing from the ARCHITECTURE section.
5. Requirements (all in `packages/units`, passed in run 1):
   - Q48.901 types: `test/surface.test.ts` "names exactly these values and types in its export clauses"; `test/types/parts.ts` (compiled by the typecheck of `pnpm verify`).
   - Q48.902 states: `test/states.test.ts` "canMove: all 81 pairs for both askers"; `test/states-rules.test.ts` "a pack only takes away".
   - Q48.903 identifiers and check digits: `test/identifiers.test.ts` "lets 64 code points pass and refuses 65", `TIP9-K1 identifiers`; `test/check-digit.test.ts` "checkDigit iso3779", "checkDigit iso10087".
   - Q48.904 holdings: `test/holdings.test.ts` `TIP9-K1 holdings`; `test/holdings-cases.test.ts` "a change of hands"; `test/holdings-arrival.test.ts` "answers every combination by exactly one row".
   - Q48.905 readings: `test/readings.test.ts` "judgeReading", "is never read as a floating-point number".
   - Q48.906 costs and margin: `test/costs.test.ts` "totalsOf"; `test/margin.test.ts` "answers every combination of the three readers", "marginOf"; `test/costs-generated.test.ts`.
   - Q48.907 stand-in and suite: `test/testing/pretended.test.ts` `TIP9-K2 shared suite on the stand-in`; `test/testing/stand-in.test.ts`; `test/testing/faults.test.ts`.
   - Q48.908 mirrored fields: `test/side-fields.test.ts` "is the table of D16, in its order", "each price is absent without its own field".

Existing code (rules 14 and 15): nothing built, nothing searched. The copied arithmetic of S03 has its row in `THIRD_PARTY.md` (`packages/units/src/check-digit.ts`, `vin-check-digit` 1.0.1, MIT) and its copyright notice in the file; a search of `packages/units` for n8n finds nothing.

Deviations:
- The HOWTO section also says that the list of words in `test/surface.test.ts` follows a new kind of cost: the brief's "one line and a word" alone would leave that test failing.
- DECISIONS got, beside the lines the brief names, two for things no step had written: the outlook starting from the total (TIP9S07a repair) and the stand-in's defaults for left-out options.
- `autobuild/state.json` was already modified when the step began; I did not touch it.
- One of my shell waits for the verify run ended at its time limit. It was only a wait loop; the verify run itself went to its end.

Skipped: none.

Not verified:
- `pnpm test:e2e` was not run by this step (the gate runs it).
- No real server implements `UnitsApi` yet, so the suite has run on the stand-in only.
- No app or package imports `@erp/units` yet; the steps in the new HOWTO section were not tried from a consuming package.

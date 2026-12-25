STATUS: DONE

# TIP1S13 · Measuring

KIP1: broken packs accepted of 200: 0; good packs refused: 0; refused with another answer than expected: 0 (40 from attempts, 80 from vehicles, 55 from boats, 25 from services; 3 good packs).
KIP2: places with an industry word that no exception names: 0 (2672 files, 15 exceptions).
Found: none. No broken pack is accepted and no good one refused; `packages/industry-packs` and the check are unchanged.

Verify: exit 0
Verify time: 3426 s

## Done when

1. Both commands exit 0 and write their readings.
   `INDUSTRY_STEP=TIP1S13 node tools/kpi/industry.mjs --only KIP1 --gate` and the same with `KIP2`: each printed `target met`, exit 0.
   `autobuild/kpi.json` has `TIP1-KIP1` and `TIP1-KIP2` with `pass: true`, value 0; `docs/KPI_LOG.md` has one row each for step TIP1S13.
   `node tools/kpi/industry.mjs --only KIP1,KIP2 --gate --no-write`: exit 0, both `target met`.
2. Tests.
   The step's vitest check over `industry-packs.test.ts`, `industry-files.test.ts` and `packages/industry-packs/`: `920 tests passed, every label counted`.
   In `industry-packs.test.ts`: `set:` 4, `judge:` 8, `guard:` 2, `words:` 8, nothing skipped. `industry-files.test.ts` finds both files.
3. The report has the lines `KIP1:`, `KIP2:` and `Found:` (above).
4. `pnpm verify`: the last line of `.tmp/tip1s13-verify.log` is `TIP1S13 verify exit 0`; `Test Files 2664 passed | 34 skipped`, `Tests 115381 passed | 63 skipped`.

The step's other checks (typecheck, lint, check, the script over `brokenPacks` and `judgePacks`) exit 0.

## Verify runs

A first `pnpm verify` was started and stopped by me after about two minutes, at the orchestrator's request, to make four corrections. I ended only the process tree of that run. It does not count as one of the two runs. The run reported above is the only full run that counts.

## Corrections after the independent reading

- `set: all entries are different` now also compares what the entries hold (pack, before, refs), with a cycle, an accessor and a throwing proxy written as words.
- A new `judge:` case: a check that refuses a good pack only against itself gives every good pack refused (3).
- Two `guard:` cases: `measure` throws with 199 entries and when one of the three packs is missing. They replace the modules with `vi.doMock`; the shape of the files is unchanged.
- The check that refuses everything with `format` now expects exactly 200 wrong reasons.
- The DECISIONS line on names and the KIP2 error text for another exit code with a place are corrected.

## Deviations

- The name of a broken pack holds the code besides `from`, place and kind of change. This goes beyond the brief: the kind of change shows only 40 characters of the value, so two appended fields would read alike.
- A draft row of `boats` (`unit` taken out, with refs) was replaced because its expected answer was wrong by the rules: the answer is `missing_member` at `unit`, and the types come from the given modules, so there is no `unknown_type`.
- The tests have 8 `judge:` cases and 2 `guard:` cases, above the minimum counts.

## Skipped

None.

Rule 14: nothing generic, no search.

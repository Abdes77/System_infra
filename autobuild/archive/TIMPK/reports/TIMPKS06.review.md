# TIMPKS06 · Review

## Problem found and corrected

1. **Medium, wrong time without an issue (P5).** `isDateFormat` compared only the day after its round trip, so it took patterns whose
   time `date-fns` reads as another one: under `yyyy-MM-dd Hmm` the cell `… 203` (02:03) reads as 20:03, under `yyyy-MM-dd hmm a`
   `… 100 PM` as 22:00. TIMPKS07 asks only this function before it parses, so the wrong instant would have been imported silently.
   - `packages/intake/src/date-format.ts`: the fixed instant is 01:01:01 on the same day (was 14:05:09), and what was read, written
     again with the pattern, must be the same text. `HHmm`, `HHmmss`, `hhmm a` and `H:m:s` stay accepted.
   - `packages/intake/test/date-format.test.ts`: 4 patterns refused and 3 accepted, added. No earlier case changed.
   - `docs/DECISIONS.md`: one line. This is stricter than P5's words (a day given back), in the direction P5 is there for.

## Checked without a finding

- Date patterns, with a throwaway test (removed): 60,000 generated patterns against 72 instants found the fault above (116 of 43,481
  accepted patterns misread at least one instant). After the change, 20,000 patterns: 12,240 accepted, none misread, none threw,
  nothing on the console.
- `loadOrder` and `reference_cycle`, with a throwaway test (removed): 4,000 random graphs of 2 to 7 objects, with self references and
  unknown objects, against a separately written model: levels, last level, the reported objects and their paths, no difference.
- By reading: P1's limits and strictness in `planSchema` against the brief and design 14.3; each of the 19 codes in `planIssues`, its
  path, level and order, and what is left out when a type, table or object is missing; P8 (Maps and Sets only); the table of transforms
  and field types against the design's sentence, and that the test writes it out itself.
- `goodPlan()` has three objects and all fourteen kinds; the tests assert whole issue lists, not only that a code occurs.
- The builder's deviations and lines in `docs/DECISIONS.md`: each is sound.
- No stubs, no weakened tests, no secrets, nothing copied, no new dependency, no frozen contract file changed.

## Checks

All of the step's checks were run after the change and exit 0: typecheck, lint, check, `pnpm test packages/intake/` (1,071 tests), the
label checks (`plan.test.ts` 368, `date-format.test.ts` 91), the browser bundle, the file list, the line of the builder's report. The
full `pnpm verify` was not run again, as the brief tells the reviewer; the builder's `Verify: exit 0` is from before this change.

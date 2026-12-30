# Review of TIP1S16 · Finish of the words

One weak test found and corrected. No mistake found in the code; no file under `src/` was changed.

## Found and changed

1. **Low: a test that could not fail.** `finish long: no form of a good pack has more than 40 characters`
   still passed when `wordFormFault` no longer looked at the form with its capital: its random forms almost
   never came near the limit of 40. Every second form now has 36 to 40 signs after its first letter
   (`packages/industry-packs/test/words.test.ts`). With the same line of `define.ts` taken out the property
   now fails (three runs of three); with the real code it passes (three runs of three). The other test of
   this label, with fixed cases, already caught that mistake, so the behaviour itself was covered.

## Checked, nothing to change

- **Mutations.** 18 changes to `define.ts`, `capital.ts` and `resolve.ts`, one at a time, against both test
  files; every file was put back and compared. 15 made at least one test fail; that includes the one of
  finding 1, which only the fixed cases caught. Of the other three:
  - `lt` without the runtime's rule changes nothing: for every code point `capital` gives the same in `lt`
    as by the plain rule. The brief asks for `lt` in the list, so it stays.
  - One only added an unused constant, so it changed nothing and proves nothing.
  - For the language without its cut at 100 characters the run failed without a test named in the output;
    I did not look into why. The test `finish language: keys that cannot be read and a text without an end
    are no harm` has cases for this cut.
- **Code against the brief:** the list of control signs, the order of the faults, the order in which a form
  is looked for, the tags without case, own members only, the kept places of the next dot and bracket.
- **Time:** both functions grew no faster than the text for 25,000, 100,000 and 400,000 places, for openings
  with and without a last bracket and for white space.
- **Tests of TIP1S02:** none taken out. The changed lines are those the report names. Its first deviation
  (one placeholder inside another) is right: the outer text changes although only the inner place is known.
- **Decisions:** seven lines `- TIP1S16:`; the lines of TIP1S02 are unedited.
- **Frozen contract files:** none changed. **Copied files:** none, so no row in `THIRD_PARTY.md`.
- **Paths the builder could not change:** none is in the step's changes.

## Commands

- After the correction all 13 checks of the step in `autobuild/plan.json` exit 0 (typecheck, lint, check, 78
  tests with every label counted, the browser bundle, the exports, the cases, the report and log lines).
- `tsc --noEmit` for the package, run directly: exit 0.
- The full `pnpm verify` was not run again, as the brief tells the reviewer. The builder's log ends with
  `TIP1S16 verify exit 0`; it is from before the correction of the test.

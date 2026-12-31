# Review of TPO9S04 "States, and time"

No fault found in the code or the tests; neither was changed. Two lines were added to `docs/DECISIONS.md`.

## Found

1. Low, changed. The reasons why a repeat by the machine is no move, and why a removal still looks after `again` or `give_up`, stood only in the brief, which TPO2 does not read. Line added for TPO2.
2. Low, changed. That `instantOf` throws outside the years 0000 to 9999 was a choice of the builder and stood only in his report (builders' rule 1). Line added; TPO9S06, S07 and S08 use the function.
3. Note, not changed. `NEEDS_YES_HOURS` is `as const` but not frozen at run time, unlike the objects of `src/limits.ts`. The type refuses a write, and the lists in `src/states.ts` are not frozen either.

## Checked

- `nextTarget` against the table read by a throwaway script out of the brief itself: 31 arrows of 221 pairs, no difference. Unknown names, `constructor` and `__proto__` among them, answer null.
- `postState` against a second version written from the eight lines, for all 8,192 sets of states with `now` and `later`: no difference.
- `instantOf(msOf(...))` round trip for 200,000 random instants: no difference.
- `needsYesMark` at exactly 24 and 72 hours, and one millisecond before each: tested.
- The tests: the table is written by hand, the searches and the cases for each line and each answer are there, nothing skipped or weakened.
- The lines in `docs/DECISIONS.md` against both tables of the brief, and the answer names against `src/wire.ts`.
- Exports are exactly the four named; `time.ts` is not exported by the entry; no edit outside the owned paths, no copied file, no frozen contract file.

## Commands, after the change

- `node autobuild/steps/tpo9-checks.mjs step TPO9S04`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `npx vitest run packages/posts`: 10 files, 636 tests passed, 2.38 s
- Full `pnpm verify`: not run, because the brief leaves it to TPO9S02 and TPO9S10.

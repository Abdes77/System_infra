# TIP1S06 review

No fault found in the behaviour. Two gaps in the tests were closed; no source file was changed.

## Found and changed

1. **Minor, missing tests** (`packages/industry-packs/test/versions.test.ts`). The code was right, but nothing proved it:
   - a class whose `measure` and `measureUnit` become `null` (`changed: a class that is measured no more`);
   - the path of a thing that is gone when its old key is unusual: `constructor`, a key with a dot, a key of 5,000 signs that is cut (`gone: a key of any form is told, a long one cut`).

## Checked

- `versionIssues` against each row and each "never an issue" of the brief, by reading and with a script of further cases: swapped keys, two fields under one new id's key, a measure to and from null, a unit that is gone or a list, entries that are lists, `toString` and `valueOf` as ids and keys. No throw, no wrong answer.
- Look-ups go through `Map`, `Set` or `Object.hasOwn`; the work is linear.
- `module_needs_consent` in `modules` and in role sets; `duplicate` still stands beside it for a module named twice, as TIP1S05 rules.
- `shownText`: one linear character class; every text of a pack goes through it.
- The tests: whole answers are compared, nothing is skipped or loosened; `market` was replaced by `nowhere` only where an unknown module was meant.

## Deviations of the builder, accepted

- `src/check/rules.ts`: no `unknown_role` for a role of a module that needs consent. Needed for "no other code there"; a test shows it.
- `src/check/index.ts`: `format` at `@before` is taken before the 1,000 other issues.
- A `before` that holds an id or key twice is `format` at `@before`, and U+2800 shows nothing. Both go beyond the brief and stand in `docs/DECISIONS.md`.

No frozen contract file was changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands

All eight checks of the step ended with 0 after the change; 727 tests of the package pass. The full `pnpm verify` was not run again, as the brief says for the reviewer; the builder's log ends with `TIP1S06 verify exit 0`, from before the two added tests.

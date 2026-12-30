# TIP1S05 · review

No changes needed.

Checked:

- **The diff against the brief**, all of `src/check`, `src/path.ts`, `src/lists.ts`, `src/sections/issues.ts`, `src/sections/helpers.ts`, the export lines, the DECISIONS lines and nearly all of the tests. No path the builder was told to leave alone is in the diff, and no frozen contract file.
- **Stage 1:** reads only through descriptors, each read of a foreign object in a `try`; budget, levels, holes, `__proto__`, symbols, accessors, cycles and lying proxies.
- **Stages 2 and 3, by a scratch script** (not kept): each member and entry of the sample replaced by eleven JSON values, and each member removed, with `refs`. No throw. I read the full list of accepted changes and the answers for a removed member, `1` and `["x"]`: each has the code and place the brief names. The answers for the other values were only searched for wrongly accepted ones.
- **Keys such as `constructor`, `toString`, `valueOf`, `__proto__`** as members of the pack, a name, a word, `ai.avoid`, the states and the section `suppliers`: always unknown or `format` at their own path.
- **Large broken input** (up to 240,000 wrong entries in `suppliers`, 90,000 wrong public fields, texts of 400,000 to 900,000 characters made to be slow): at most 116 ms each, no throw.
- **Closed forms and addresses:** from the rule in `address.ts`, neither a UUID nor a language tag of the good form can read as an address, so their absence from `closedValues` does no harm.
- **The deviations of the build report:** each is justified. `cutName` beside `memberPath` is needed because a test of TIP1S03 pins the uncut answer.

Known, no fault today:

- The cut of long names does not reach a path that another package's check writes (`checkedBy`, the `inner` path in `refusal`). No section uses `checkedBy` yet. The first step that adds one should see that such a check does not return very long names.
- `versionIssues` answers `[]` until TIP1S06, as the brief says, so a plain `before` that is no pack passes without a word.

Run: every check of the step, in its order; all exit 0 (648 tests of the package, every label counted). The full `pnpm verify` was not run, as the brief says; the log of the builder ends in `TIP1S05 verify exit 0`, and no code changed since.

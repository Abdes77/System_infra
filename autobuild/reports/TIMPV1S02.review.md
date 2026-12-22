# Review of TIMPV1S02

One problem found and fixed, in a test. No source file changed.

## Problems found

1. **MUST, for S06: `define.test.ts` failed as soon as a built-in source exists.** It imports `index.ts` and asserted that the registry starts empty (`expect(intakeSources()).toEqual([])`). S06 adds Pipedrive's import line to `index.ts`, and its brief protects S02's tests, so S06 could not have passed. Tried with a source registered in `index.ts` for the time of the run: 3 of 27 tests failed before the change; with it all 148 tests of the four files passed. Changed: the test takes the list as it was before and expects exactly `[...builtIn, first, second]`. That is as strict as before: order, content and "nothing else" are still asserted. The temporary source is removed again.

## Notes, nothing changed

- For S04: `joinFields` cleans and makes unique the `column` only. Keys, labels, option labels and notices pass through as given, so `askSource` has to clean them (V3).
- `readAnswer` took about 0.5 s for the widest 4 MB answer tried (1.4 million empty arrays), measured once here. It counts in the slice's time.

## Checked

- Types against design section 4, part 40 section 14.1, the brief's additions and V1, V6, V7, V8; every number of `SOURCE_LIMITS`.
- `defineIntakeSource`: each refusal of the brief, with the key in the message; nothing is registered after a refusal.
- `uniqueColumns`: 300,000 random lists of colliding names: always unique, never empty, given names kept, a second pass changes nothing.
- `cellOf`: 300,000 random texts with U+0000, broken halves and backslashes inside an array: always valid JSON, well formed, without U+0000. The number format: 300,000 random doubles read back equal, without an exponent.
- `isoTime`, `choiceCell`, `nextWait` and `readAnswer` read against the brief, with their edge cases (hour, day, spread, 64 and 65 levels, empty 204 and 304).
- `answer.ts` imports only types. The grep for clock, random number, database, `callConnector` and `@erp/intake` finds nothing.
- 10 `- TIMPV1S02:` lines in `docs/DECISIONS.md`. The deviations in the step's report are reasonable and recorded.
- No file copied, no dependency added, no frozen contract file changed.

## Commands, after the change

- `pnpm exec vitest run packages/server/test/intake/sources`: 4 files, 148 tests pass.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: not run again. The gate note asks for none after a change only under `packages/server/test/intake/sources`; the step's own full run is from before this change.

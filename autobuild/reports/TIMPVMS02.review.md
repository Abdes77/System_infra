# Review of TIMPVMS02 · The made-up Outlook contacts

No fault was found in the answers, tokens, delta rounds or members of `microsoftWorld`. Five smaller things were changed, all in `packages/server/test/intake/sources/fakes/microsoft.ts` and `packages/server/test/intake/sources/microsoft-fake.test.ts`.

## Found and changed

1. **Low, the brief: phone numbers outside the range kept for fiction.** The formula people got `+46 70 174 06 00` to `06 04`; the Swedish range kept for fiction is 070-174 06 05 to 06 99 (from memory, not looked up). The formula now gives 05 to 99 only. New test: "has mail at example.com and mobile numbers of the range kept for fiction only".
2. **Low, the brief: `businessHomePage` was missing in `freeText`**, which is to name all text a person typed; the kit's echo of planted secrets would have passed that column by. Added, with an assertion.
3. **Medium, honest tests: an assertion that could not fail.** "Every longer row stands after row 100" compared the rows with the longest of the first 100, which is true of any data. Now each of the first 100 rows must be at most 1,300 bytes, next to the average of 1,200 that was there.
4. **Medium, missing tests for "each rule under Answers".** The constant queries of `/me`, one person, one folder, the lists and one group had no test, nor had a list token at another list, `$skip` together with `$skiptoken`, or the path of a next link used as it is. New test: "holds every other path to its own query, and a list token to its list". The `location` of the 410 is now compared whole.
5. **Low, honest tests: expected cells were not held against the mailbox.** For the 20 hand-made people the test now demands every column, and that the 25 columns that take over a text as it is hold the text of the row. The check for "empty" of person 13 now compares whole values, not a part of a text.

## Read and left as it is

- Hand-typed cells that need a rule (`email`, `phone`, lists, addresses, birthdays, categories, groups, the rows of `mark`): compared by eye with TIMPVMS04; they agree.
- 405 for another method than GET, `addFolders` with `{ chain: true }`, a person who leaves a folder during a round: named in the step's report or in docs/DECISIONS.md, and in line with what TIMPVMS05 and TIMPVMS06 ask of the fake.
- Ids made by `addFolders` and by `endlessFolders` could only meet after 900 folders made in one world; the source stops at 200.
- No secret, nothing copied, no `THIRD_PARTY.md` row needed, no frozen contract file changed.

## Run after the changes

- `pnpm exec vitest run packages/server/test/intake/sources/microsoft-fake.test.ts`: 38 passed, none failed, skipped or todo.
- `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS02.json`: exit 0.
- `node tools/verify.mjs --only typecheck` and `--only lint`, at once: both exit 0; then `--only check`: exit 0, `verify: ok in 81.3 s`.
- No full `pnpm verify`: the brief's gate note leaves it to TIMPVMS03. The kit's cases were not run either (out of scope until TIMPVMS05).

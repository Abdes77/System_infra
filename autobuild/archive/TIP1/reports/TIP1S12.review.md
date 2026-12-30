# Review of TIP1S12, the check neutral-words

## Problems found and repaired

1. **Medium, correctness: SQL texts with a backslash.** The SQL scanner took a backslash for an escape in every quoted text. In PostgreSQL that holds only in `E'…'`. After `like 'x' escape '\'` or `'c:\'` the scanner was out of step: it reported words in comments (false alarm), read names as texts, so `car2` was not cut at its digit there, and could take code for a comment. No migration of today has such a text. Now only `E'…'` reads `\'` as a quote. Test: `ends a plain SQL text at its quote, also after a backslash`.
2. **Low, correctness: a very long text in a JSON file crashed the check** with `RangeError: Maximum call stack size exceeded` (seen with a text of 16 MB). The expressions for JSON and SQL texts no longer go through an alternation for each character. Test: `found: a word after a zero character, and in a very long JSON text`.
3. **Low, correctness: `\0` was read as the digit 0**, so `'x\0car'` passed, though the brief says an escape counts as a space. Now it does. Same test as 2.

Changed: `tools/checks/neutral-words.mjs`, `tools/checks/test/neutral-words.test.ts`, two lines in `docs/DECISIONS.md`. No path the builder was barred from and no frozen contract file was changed.

## The judgment the brief asks for

The invented example in `packages/server/src/intake/ai-map-request.ts` (lines 167-168: a table "Boats 7", the type `vessel`) **may stay**. Only the model reads it, no user sees it; the text says its names are invented and never part of the answer; and a type in an answer is looked up among the offered types only (`ai-map-types.ts`, line 129), so a copied `vessel` is not taken where a company has no such type. This was judged by reading the code, not by an evaluation with a model. The exception covers exactly its present number of places.

## Checked, no change needed

- The list and the 15 exceptions match the brief; `neutral-words` stands before `selftest`; the 12 fixtures are there.
- A separate plain search with the same list over the areas, comments included and the files with an exception left out, found only "test drive(s)" in two comments: the check misses nothing that search can see.
- The rule that a file that is not UTF-8 fails (a deviation from the brief) is sound, tested and recorded.
- Slips: none found.

## Commands

After the repairs every check of the step in `autobuild/plan.json` exits 0, among them:

- typecheck, lint and `check` (`node tools/verify.mjs --only …`)
- `node tools/checks/neutral-words.mjs`: `2669 files, 15 exceptions`, 1.2 s
- the vitest command: `781 tests passed, every label counted` (33 in `neutral-words.test.ts`)
- `node tools/checks/selftest.mjs`: `231 fixtures of 42 checks`, 22 s

The full `pnpm verify` was not run again, as the brief tells the reviewer. The `Verify: exit 0` in the builder's report and its log are therefore from before these repairs.

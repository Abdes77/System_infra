# Review: TSHO18S01, the package and its documents

Verify: exit 0 (the step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another, after the last change; no whole `pnpm verify`, as the brief says).

Five problems in the code and one gap in the test documents, all repaired inside `packages/market`. The new tests for problems 1 to 5 fail on the reviewed source (6 failures) and pass now.

## Found and changed

1. **Serious: a small input could hold the server for about 11 seconds.** Bringing a long run of combining marks to NFC costs the square of its length. The checks for exact strings (country, hash, decimal) cleaned the string before they looked at its pattern, and these have no length limit of their own, so 120,000 units inside the total of 131,072 went to `normalize`: 11.5 s measured for that call alone. Now the pattern is checked first (`src/docs.ts`, `exact`).
2. **Medium: the same cost in free text.** A `condition` of 40,000 units, allowed by the raw limit, took 1.3 s. At most four code points become one in NFC, so a text of more than four times its limit after the invisible characters are gone is now `too_long` before NFC; the answer is the same as before. That input now takes 9 ms; the worst that still reaches NFC (16,000 marks in `condition`) takes about 0.2 s. `cleanText` is now made of two halves, `visible` and `compose`, in `src/form.ts`; neither is exported from the index. A test guards the number four.
3. **Medium: an empty string was not `empty` everywhere.** The brief gives `empty` for every empty string; a day, `tax`, `how` and `measure` answered `bad_form` and a currency `unknown_currency`. All answer `empty` now.
4. **Minor: an object that inherits members could pass as plain.** One made from an object without a prototype was accepted, and its inherited members were dropped without a word. It is `wrong_type` now; `Object.prototype` of another realm still counts as plain.
5. **Minor: a wrong path.** A list entry whose getter throws was reported at the list; the path now names the entry.
6. **Minor, tests: `wantedDoc` never made a wanted list without a maker**, so the round trip never saw one, nor would the later steps that use it. It does now, and then names at least one class.

One assertion that could not fail (`toBeDefined` in "refuses what is no plain object") was dropped; the exact assertion beside it covers the same values and more.

## Checked, nothing to change

- Members, types and limits against the brief; strict at every depth; `__proto__`, symbols and extra members of a list; paths cut to 40 characters; at most 100 issues; no value in an issue.
- `bytesOf`: order by code unit, -0, no `undefined`, the limit of 65,536 bytes. It writes any object, so only what a parser gave back should be hashed (the builder's report says so).
- `cleanText` twice is once; `normName`; the days; the exported surface; the bundle (8,903 of 40,000 bytes).
- The four places in `.dependency-cruiser.cjs`, `layout.mjs`, the lockfile (`pnpm install --frozen-lockfile` exits 0). No path the builder was not allowed to change was touched, by the step or by this review.
- Nothing copied, `THIRD_PARTY.md` rightly untouched; no secret; no stub. No frozen contract file changed.

## Tests

`pnpm test packages/market/test/`: 6 files, 250 tests, all pass.

## For later steps

- `cleanText` and `normName` have no limit of their own: S02 to S04 must limit the length of a string before they call them on input from outside.

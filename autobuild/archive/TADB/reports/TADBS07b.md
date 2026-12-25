STATUS: DONE

# TADBS07b · Keywords and changes to what runs

Built in `packages/ads-wire-microsoft`:
- `src/keywords.ts`: `createKeywords`, `addNegativeKeywords`, `KEYWORD_NOTES`.
- `src/change.ts`: `setStatus`, `setBudget`, `setEndDay`, `setBid`, `CHANGE_NOTES`.
- `test/keywords.test.ts` (52 tests) and `test/change.test.ts` (102 tests).

No fixture was changed, so `CORRECTIONS.md` has no new row.

Verify: exit 0
Verify time: 1725 s

There was one full `pnpm verify` run and it was green (`verify: ok in 1724.8 s`; 57676 tests passed, 48 skipped). There were no earlier red runs.

## Done when

- **`runFixtures` passes for every operation of this step, with `accountOf`.** Both test files call `runFixtures(<op>, <op>, accountOf)` for all six operations. `pnpm test packages/ads-wire-microsoft` gave `Test Files 19 passed (19)`, `Tests 2092 passed (2092)`.
- **`setStatus` for four kinds and three states.** `it.each(CASES)` in `change.test.ts` runs 12 cases and checks method, address, body and `accountOf`.
- **`setEndDay` with one, three and 1,000 ad groups.** `it.each([1, 3, 1000])`, each under 262,144 bytes. A further test uses 1,000 ids of 19 digits, also under the limit.
- **Each per-item operation with an error in the middle.** "keeps the order around an error in the middle" (`createKeywords`) and "names the word in the middle" (`addNegativeKeywords`).
- **Gate checks**, run again after the last edit:
  - `tadb-checks.mjs changed`: `tadb changed ok`
  - `tadb-checks.mjs fixtures createKeywords addNegativeKeywords setStatus setBudget setEndDay setBid`: `tadb fixtures ok`
  - `tadb-checks.mjs tests keywords.test.ts:10 change.test.ts:22`: `2092 tests passed`, `tadb tests ok`
  - `tadb-checks.mjs wire`: `tadb wire ok`
  - `tadb-checks.mjs scope` and `scope frozen`: `tadb scope ok`
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** each exit 0. The full verify ran the three again, also green.
- **Report has `Rule 14:` and `Verify: exit 0`:** both are in this file.

Rule 14: Nothing new was searched for, added or copied. The brief rules out a vendor SDK, and the generic parts already exist in the package: the request builder and refusals (`request.ts`), error reading and the "is it done" rule (`errors.ts`), amounts (`money.ts`), and `biddingScheme` (`create.ts`). No new dependency and no `THIRD_PARTY.md` row. One Microsoft page (`addnegativekeywordstoentities`) was read to check the shape of its answer.

## Repairs and changes in earlier files of `src`

No fault was found. These are small changes so that the new files reuse code instead of repeating it:
- `src/create.ts`: `amount` and `NO_END` are now exported. Their behaviour is unchanged.
- `src/errors.ts`: the rule "does an outer entry name an error itself" moved out of `nestedError` into the exported `hasOwnCode`. `keywords.ts` uses it, and the existing error tests still pass.

Deviations:
- The two changes above are outside "Owns".
- Choices the brief did not cover (both in `docs/DECISIONS.md`):
  - A `NestedPartialErrors` entry that names neither the campaign nor a word is outcome `unknown` for every word without an error of its own.
  - A list of ids whose length differs from the request puts the whole answer in error. This also holds when the campaign itself was refused.
  - A match type or status that is not known is refused (`not_supported`).

Skipped: none. The step has no live check of its own. The unconfirmed points are named in the notes of the four changes, for the track's later live check: the shape of the answer of a change that went well, and whether a left-out `TargetCpa` stays.

UI deferred: none. This step has no screen.

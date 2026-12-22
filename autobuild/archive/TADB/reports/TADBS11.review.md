# TADBS11: review

Two problems found, both repaired in `packages/ads-wire-microsoft/src/results.ts`. `src` changed after the builder's full
`pnpm verify`; as the brief says, the full run was not repeated here and belongs to TADBS14b.

## Found and changed

1. **Low to medium, personal data: the beginning of a value or hash could stay in an error's message.** An `ErrorCode` is shortened to
   100 characters. Where Microsoft gives no `Message`, `errors.ts` writes "Microsoft gave no message for the error <code>."; the
   beginning of an e-mail address or hash at the end of the shortened code was cut out of `code`, but not out of that message.
   Reproduced with a probe (39 characters of a hash stayed). Now the message quotes the cleaned code, and a message that was itself
   shortened is still treated as shortened. Two tests in `test/results.test.ts`: "leave no beginning in a message that quotes a
   shortened code" and "leave no beginning in a shortened message that also quotes the code". Each fails without its part of the repair.
2. **Low, note: goals that were not made by this wire.** `listConversions` also lists goals without `IsEnhancedConversionsEnabled`,
   for which a result with only hashes counts nothing. The note did not say so; now it does, and the test of the notes looks for it.

## Checked, no fault found

- **An error on the wrong entry:** `build` and `parse` share `plan`; index by place in the list that was sent; missing or impossible
  index, gaps, faults, `{}` and an empty list.
- **Plain values:** the request carries hashes only, and refusals never quote an input. What a caller puts into `msclkid` or
  a goal name goes out as it is, within the brief's limits (the builder's report says it).
- **`MAX_RESULTS`:** the longest entry (name, amount, click id, both hashes), 350 fit and 400 do not; control characters and half pairs are refused.
- Order of the refusals, both limits of the time, value and currency, click id form, hashing rules, fields of the goal: against the brief and the
  research document. Microsoft's own pages were not opened: no fixture was changed, so there is no new row in `CORRECTIONS.md`.
- The small changes to `src/request.ts` and `src/media.ts` keep their behaviour. No stub, no weakened test, nothing copied.

## Run after the repair

- Package tests: 2895 passed (`tadb-checks.mjs tests results.test.ts:24 hash.test.ts:10`).
- `tadb-checks.mjs`: `fixtures listConversions createConversion sendResults`, `changed`, `wire`, `scope`, `scope frozen`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.

Frozen contract files changed: none.

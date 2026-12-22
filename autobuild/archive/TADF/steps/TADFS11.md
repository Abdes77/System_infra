# TADFS11 · Results

## Outcome

The wire sends customers won, qualified and lost to Meta. E-mail and phone leave only as hashes. One bad result never
spoils the others, and each input gets its own answer in input order.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 726 listConversions createConversion sendResults`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of listConversions, createConversion, sendResults

## Owns

- src/{results,hash}.ts and their tests; `MAX_RESULTS` in src/constants.ts and its test, if the measurement gives another number
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)

## Do not change

- the runner (`test/conformance.test.ts`, `test/conformance/{run,context}.ts`), `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Builder rule 14: this step holds generic code. One short search (installed packages, then npm) before you
write it; the only dependency allowed stays `@noble/hashes`; `Rule 14:` says what was searched and used.

- Age, value, keys and click ids: points 11 and 12 of the common file's section 2. Time comes from `ctx.now`.
- **`maxResults` is measured:** the test `results-size:` builds the longest entry with every optional field filled
  (longest key, ready `fbc`, both hashes, lead id, currency, longest value), reckons how many fit 262,144 bytes, rounds
  down to a multiple of 50 and compares with `MAX_RESULTS`. `Measured maxResults:` gives bytes per entry, how many fit
  and the constant. TADFS12 names this test in `WIRE_NOTES`.
- What cannot be proven is said, not claimed: see point 12.
- `lead_id` goes out as a bare number with every digit (`bareNumber` of `src/json.ts`), 15 to 17 digits; another length is
  a bad lead id.
- `fbc` wants the instant the `fbclid` was first seen; the contract has only `at`, so `at` it is (a note in TADFS12).

## Tags

- `results-table:` each row of the table with name, `action_source` and value; `lead_id` with 17 digits stands in the body text without quotes, every digit right, not hashed
- `results-value:` decimal text in whole units: USD 12.50, JPY 1250, HUF, JOD with three digits, also when the result's currency is not the account's; 0 counts as no value
- `results-age:` one second under 7 days minus 1 hour is sent, exactly that age is `too_old`; the future is `in_future`
- `results-refused:` a bad currency, value, time or lead id, and no identifier, refuse only that result; refused ones are not in the body and stand in the output in input order; all refused gives empty `data`; phones without `+` are not hashed
- `results-throws:` only a broken key and more than `maxResults` throw
- `results-hash:` Meta's two examples come out; trimmed, lower case; `fbc` is built, a ready one kept, letters unchanged
- `results-plain:` for 500 invented people no plain e-mail or phone digits stand in address, header, body or error, also when placed in key, click id or lead id of their own result, or repeated by Meta in an error
- `results-size:` as the rule above; one more than `maxResults` throws
- `results-whole-error:` an error of the request goes to every sent result with outcome `unknown`; 6200 and 6202 are `conflict`
- `results-count:` `events_received` missing or different from the number sent: every sent result `unknown`

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s11`, `node autobuild/steps/tadf-checks.mjs open s11` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: listConversions, createConversion, sendResults are built and all their fixtures pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`, `Measured maxResults:`

## Out of scope

- Whether a result may be sent (TADC); batches and repeats (TADC).

## For the reviewer

- Nothing plain leaves: write your own people with spaces, capitals, plus signs and non-Latin letters, and try key, click id, lead id and error text.
- Can one bad result stop or change another, or make Meta refuse the whole request?

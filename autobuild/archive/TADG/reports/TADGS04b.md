STATUS: DONE

# TADGS04b · The request frame, reading answers, errors, `accountOf`

## Done when

`pnpm test packages/ads-wire-google`: `Test Files 14 passed (14)`, `Tests 962 passed (962)`; the five new files alone: 228 passed.

1. **Every fixture of `test/fixtures/errors/` gives its answer through `errorOf`.** `test/errors.test.ts` runs all 76, one test per file, with `toEqual`:
   119 tests passed. It also checks every row of `ERROR_CLASSES`, the statuses without a known code, several errors, waiting times, odd bodies and partial failures.
2. **`operation` with a made-up operation.** `test/operation.test.ts`, 15 passed: check (throws in `build`, `unknown` in `parse`), refusal (the same whatever came
   back, also for a missing response), error, `onError` (keeps, replaces, gets the JSON or null), unreadable answers, a throwing `check`, `refuse`, `read` and `onError`.
3. **`accountOf` throws when any one id in a body with ten is exchanged.** `test/account-of.test.ts`, 65 passed: each of ten places with four other numbers, as
   text and as bytes; `https://example.com/customers/5/x` and six other texts do not count. Every `build` fixture that exists gives its account.
4. **No credential, only the placeholder; no text of an input in a `TypeError`.** `test/request.test.ts`, 12 passed ("hold the placeholder and no credential", "refuses
   ids and paths in another form and never quotes them"); `accountOf`: "quote nothing of the request". Read errors name only the member: `test/read.test.ts`, 17 passed.
5. **`pnpm verify` ran to its end**, once; nothing changed after it except this report. `Test Files 1396 passed | 26 skipped`, `Tests 51400 passed | 46 skipped`.

Verify: exit 0 in 1466 s

- That is a little over the 1,000 to 1,400 s the brief calls normal. No limit was raised.
- `packages/server/test/limits/import-start.test.ts`, run alone before verify, passed (9 tests).

## What the next steps need to know

- `read` and `onError` of an operation give a `WireAnswer<O>` (`{ ok: true, value }` or `{ ok: false, error }`), not the bare value. The briefs from TADGS05 on do not
  say which; `createAd`, `linkCampaignAssets` and `createKeywords` need it, because a partial failure comes with status 200.
- `read.ts` also exports `isObject(value)` and `member(o, key)` (own member, absent or null: undefined). `listAt` gives `unknown[]`: check an entry with `isObject`.
- `failuresOf` gives one entry with `index: null` when a partial failure cannot be read. It must not be taken for success.
- `adsPost` and `dataPost` take only paths of one word and one verb (`/assets:mutate`, `:createCustomerClient`), and `accountOf` only such addresses.
- `accountOf` wants the body as `JSON.stringify` writes it. A body put together by hand with spaces throws.

## Choices (in `docs/DECISIONS.md`)

- A status that leaves open what happened (5xx, 408, 499, one without a row) wins over the vendor's code for class and outcome. Otherwise the code wins, as in the fixtures.
- Statuses the spec does not name: 405, 411, 413, 414, 415, 431 are `invalid`; 408 is `transient`; any other is `unknown`.
- `unknownError` has the code `unreadable_answer`.
- `accountOf` is stricter than the brief: no query, user, port or other spelling in the address, no member that stands twice, and `Customers/5/…`,
  `/customers/5/…` and `customers%2F5` count as an account too.
- A date in `retry-after` gives no waiting time, because the wire has no clock.

## Limits

- 71 of the 76 error fixtures have `confirmed: false` (TADGS03b), so `errorOf` is proven against our reading of Google's pages, not against live answers.
- There is no `build` fixture for Data Manager yet, so `dataPost` and its side of `accountOf` are tested only with bodies of this step's own.
- `accountOf` reads resource names and operating accounts, as Q41.608 says. A bare number in a body member such as `customerId` is not looked at.
- With several errors the deciding one gives the outcome, as the brief says: a policy error before an `internalError` in one answer is `not_applied`.

Deviations:

- The index of a failure is that of the first path element whatever its name, not only `operations` or `mutateOperations`: OP14 says so, and the fixtures write
  `mutate_operations`.
- `API_VERSION` and the path form are checked in `accountOf` more strictly than "the number after `/customers/`" (see above).

Fixture corrections: none.

Skipped: none. The live check of the unconfirmed shapes is `TADG-1`, which Q41.627 gives to a later step.

## Existing code

No package was searched for: the step is specific to this package. JSON, UTF-8 and addresses come from the language (`JSON`, `TextDecoder`, `URL`), ids and queries from
`ids.ts` and `gaql.ts`. Codes and paths were compared with Google's two definition documents in `.tmp/tadg/`, downloaded by an earlier step. Neither `google-ads-api` nor
`@google-ads/datamanager` was opened. Nothing was copied, no dependency added.

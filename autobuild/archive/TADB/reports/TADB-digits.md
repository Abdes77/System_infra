STATUS: DONE

# TADB digits: the currency of the context and its digits in the Microsoft wire

## Done when

- **Tests seen red first.** `pnpm test packages/ads-wire-microsoft/test/currency.test.ts`, before `src` changed:
  `Tests 350 failed | 36 passed (386)`. For example, `builds nothing for "USD" with 0 digits`, `"JPY" with 2`, `"KWD" with 2` and
  `"ABC" with 2` failed at all nine operations, and `reads no amount and no success for ...` failed for the same pairs. Green before and
  after: the right pairs of the whole table, and the 22 operations without an amount.
  The server test: without the JSON file `ENOENT ... currencies.json`; with HUF set to 2 and IQD taken out `Tests 2 failed (2)`
  (`expected [ 'IQD' ] to deeply equal []`, `- "HUF": 0, + "HUF": 2`).
- `pnpm test packages/ads-wire-microsoft`: `Test Files 27 passed (27)`, `Tests 4503 passed (4503)`.
- `pnpm test packages/server/test/advertising/wire-microsoft-currencies.test.ts`: `Tests 2 passed (2)`.
- `node tools/verify.mjs --only typecheck`: exit 0 (182.9 s). `--only lint`: exit 0 (69.9 s). `--only check`: exit 0,
  `check ok: layout, pins, licences, imports, ...` (133.0 s).
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 54 frozen files match the manifest and are reviewed`.
- `src/wire.ts` equals `autobuild/specs/part-41/wire.ts.txt` byte for byte (`cmp`).
- The full `pnpm verify` was not run, as asked.

## What was built

1. `src/vendor/currencies.json`: the 176 codes of `CURRENCY_CODES` with the digits of `currencyDigits`, compared both ways by the new
   server test. It reads the file as text, as `transport/reach.test.ts` does; no check was changed.
2. `src/money.ts`: one check. An unknown currency is refused with `field: currency`, wrong digits with `field: currencyDigits`.
3. All 31 operations were looked through. Nine have an amount: `createCampaign`, `setBudget`, `setBid`, `sendResults`, `listObjects`,
   `getObject`, `findByMarker`, `submitReport`, `downloadReport`. Their `build` throws `bad_currency` before anything else. The other 22 are
   unchanged, and a test proves it for other digits; a campaign can still be paused with a wrong pair.
4. `parse`, see the choices below.
5. Notes, research document, `docs/ARCHITECTURE.md` 6m, `docs/HUMAN_TODO.md` TADB-2, nine lines in `docs/DECISIONS.md`.

## Choices

- **Point 3.** The operation decides, not its input: `sendResults` throws for the whole call also when no entry has a value, and so does
  `setBid` without a target.
- **Point 4.** With a wrong pair the answer never depends on what Microsoft said. Reads: `invalid`, `bad_currency`, `not_applied`, also where
  Microsoft found nothing. Changes: the same with outcome `unknown`, for a success and for a refusal. `sendResults`: `ok: true`, and every
  input has that error with outcome `unknown`, those without consent too. The price: a definite refusal of Microsoft's also reads as `unknown`.

## Existing tests changed

They used pairs no currency has (USD with 0, 1, 3, 4 digits), which are now refused. The amounts and assertions stay; the pairs are real.

- `create.test.ts`: JPY for 0 digits, KWD for 3.
- `hardening.test.ts`, spending of a report: JPY, USD, KWD.
- `results.test.ts`, longest entry: JPY, USD, KWD, CLF. One digit fell away, because no currency has it.
- `results.test.ts`: a context with NaN digits or `usd` gave `currency_mismatch` per entry; now the call throws `bad_currency`. A result in
  `usd` under a good context is still `currency_mismatch`.

No fixture held a wrong pair for an operation with an amount, so none changed and `CORRECTIONS.md` has no new row.

## Deviations:

- **Tax quotes only partly checked here.** The insertion order page was read again and has the sentence word for word. The help articles 52032
  and 52094 gave an error page to a fetch, so their words, the one on Alaska, Hawaii and Washington State too, are taken from the
  assignment. The research document says so.
- The first run of the package, before any change, had one timeout (`places-file.test.ts`, "that is too large says so", 5 s) on a busy
  machine. It passed in all later runs; nothing was changed for it.
- Rule 14: the table is our own data from `@erp/money`; no search and no new package.

## Skipped:

- Nothing to run live. The question on tax for a prepaid managed account is `docs/HUMAN_TODO.md`, TADB-2.

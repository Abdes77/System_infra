STATUS: DONE

# TADL2S09a: the wire refuses digits that do not fit the currency

`W` is `packages/ads-wire-linkedin`. `digitsOf(ctx)` in `W/src/currencies.ts` is the only place of the wire that takes `currencyDigits` out of a context (a test holds this). It answers with the digits of the table, or throws a `TypeError` for another number and for a currency the table does not know.

## Where it is asked

| Operation | Before it is sent | When its answer is read |
| --- | --- | --- |
| `setBudget`, `setBid` (also the 0 of a bid without a price), `createAdGroup` (both amounts), `setGroupTotal` | `money()` | the answer holds no money |
| `sendResults`, when a result to be sent has a value and a currency | `worthOf()`; `TypeError` for the whole batch | the same call: class `unknown`, never "arrived" |
| `listObjects`, `getObject`, `findByMarker` for a campaign or an ad group | `readable()` | `readable()`, before the JSON is read |
| `readFigures`, every level | first line | first line, so an answer without a row is not "nothing spent" |

**How `parse` fails with a wrong pair:** the throw is caught by the frame `parsing`, so the caller gets `{ ok: false }` with class `unknown`, code `unreadable`, outcome `unknown`, and no number. `parse` itself does not throw; `parse-never-throws.test.ts` is unchanged. LinkedIn's own refusal (401 and so on) keeps its class.

**Without money, never looking at the pair:** the other 26 operations and extras (the list `NO_MONEY` of the test), reading an **ad**, and a batch of results without a value.

**An account in a currency the table does not know:** as before, `listAccounts`, `manager.findAccounts` and `getAccount` return it like any other, with its code as LinkedIn wrote it, and the other accounts of the page stay. Any three capital letters pass. A currency of another form ("dollar") makes the whole page unreadable, also as before.

**LinkedIn's own decimals:** no page found that gives decimals for a currency, so there is no second table. Read on 25 December 2026 on learn.microsoft.com: supported currencies, currency codes, ad budget pricing, and create and manage campaigns (its last 2,300 characters were not read). They say "a real number string", and every sample is in USD. So how LinkedIn writes COP, IDR and CLP, which it bills in, is **not confirmed**: a budget it sent as "1500.50" would be read as null, and a cost is rounded up.

## Done when

1. **Tests first and red.** See `Red first:` below.
2. **Right and wrong pairs.** `W/test/currencies.test.ts`, 75 tests: USD, JPY, KWD, HUF, IQD, and EUR (2), KRW (0), BHD (3), CLF and UYW (4) work at every money operation, written and read. Refused at each: every other number from 0 to 10, a missing one, null, fractions, negative ones, NaN, Infinity and texts; and with every number the 20 wrong currencies (`XYZ`, `XXX`, `usd`, `''`, `__proto__`, undefined and so on).
3. **The whole table against `@erp/money`.** `packages/server/test/advertising/platforms/linkedin/currencies.test.ts` puts all 17,576 codes of three letters with 0 to 10 digits to `setBudget` and compares both ways; a second test shows that a missing code, an extra one and another number are found.
4. **A planted fault is found, for each money operation.** In the test each operation is run without its check, in each direction. By hand as well: 15 changes of the source, each taking the check out of one place (each of the four writing operations, `money()` itself, `sendResults`, both directions of the three object readings and of the figures, and the table's answer for an unknown currency). Each was red at the operation it belongs to; the clean source was green again.
5. **Tests.** `pnpm test packages/ads-wire-linkedin`: 32 files, 2133 tests passed. `pnpm test packages/server/test/advertising/platforms/linkedin`: 8 files, 1470 tests passed.
6. **Gate.** `tadl2-checks.mjs scope`, `free` and `fixtures TADL2S09a`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Every operation is named: the test compares its two lists with the operations the code has and with the fixture folders, so a new one in neither list fails.

Red first: 22 of the 77 new tests failed before the repair, among them all 9 "is refused before it is sent, and gives no number" and the comparison with `@erp/money`:

```
× setBudget is refused before it is sent, and gives no number
AssertionError: expected [ …(320) ] to deeply equal []
+   "setBudget, \"USD\" with 0: sent",
+   "setBudget, \"USD\" with 1: sent",
× a value of a result is not left out in silence for a currency in small letters
AssertionError: "usd" with 2: expected 'sent' to be 'TypeError'
× only one file of the wire takes the digits out of the context
AssertionError: expected [ 'amounts.ts', 'figures.ts', …(3) ] to deeply equal [ 'currencies.ts', 'wire.ts' ]
× the wire takes the currencies and the digits of @erp/money, and no other
AssertionError: expected [ …(17576) ] to deeply equal []
Tests  22 failed | 55 passed (77)
```

After that run one new test was corrected: for a context without a currency it gave the result no currency either, and such a result has no value to send. It now gives USD.

Verify: exit 0 in 3348 s

One full `pnpm verify`, after the last change of code, tests and `docs/DECISIONS.md`: 2372 test files passed, 34 skipped; 98489 tests passed, 63 skipped. `packages/server/test/inbox/ai/kpi.test.ts` passed, so nothing was added to `autobuild/FINDINGS.md`.

## Existing tests changed

Only `W/test/figures.test.ts`, where the context was USD with other digits:
- Its table: rows with 0 digits now read in JPY and with 3 in KWD; the expected numbers are the same.
- Its two rows with 10 digits: no currency has 10. They are 4 digits in CLF now, so **their amounts and expected numbers changed too** (`1.2345` and 36 zeros: 12345; with a 7 behind them 12346 up, 12345 down). They still test that a long fraction is cut without losing a rest.
- Its 2,000 generated costs: the same amounts, and where the digits were 1, which no currency has, they are 2.

Rule 14: no search for code: the table must equal `@erp/money`, which stands in the repository and may not be imported by a wire. Its codes are written anew in groups by digits; no third-party file copied, no dependency added.

Provides: `digitsOf(ctx: WireContext): number` in `W/src/currencies.ts`, inside the wire only; the package exports what it did before.

Deviations: three, each with a line in `docs/DECISIONS.md`.
- The brief names accounts among the answers with money. LinkedIn's hold a currency and never an amount (`cap` is always null), so the account operations do not look at the pair; a test holds that `cap` is null.
- The check is asked where an amount is, not by the operation's name alone: reading an ad, and a batch without values, pass with any pair.
- The table has SLL (0 digits), withdrawn: `DIGITS_NOT_TWO` has it, `CURRENCY_CODES` does not, and the brief names both.

For the reviewer and for S11 and S13: the check stops no pause, but it can stop the **reading back** of one. By Q41.1519 the core reads back with `getObject` unless a step names another `readBack`, and for a group or a LinkedIn campaign with a wrong pair that is refused. `readState` looks at no currency; the line in `docs/DECISIONS.md` asks S11 to use it.

Not from this step: `autobuild/reports/TADL2S09.fable2.md` appeared in the tree while the full verify ran. It was not read or changed.

Types in tests: checked with a config below `.tmp/` (removed again) for the three test files: no error. Afterwards only one line of `figures.test.ts` changed.

Skipped: none; the brief asks for no live check. That LinkedIn takes and gives COP, IDR and CLP as we write them can only be seen live.

Size: 40 lines in the new `currencies.ts`, 41 added in four files of `src`; 528 of new tests, 11 added in `figures.test.ts`.

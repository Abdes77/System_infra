STATUS: DONE

# TADFS04b: Money and time

`packages/ads-wire-meta/src/money.ts` and `src/time.ts` with `test/money.test.ts` and `test/time.test.ts`. No operation is
built, so `open.json` and `src/registry.ts` are unchanged. The conformance runner was not touched.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s04b` -> `tadf-checks cases s04b: ok` (990 tests of the package pass)
- The full verify ran twice on the same code. The first run ended with exit 1: `1 failed | 51730 passed`, in
  `packages/server-admin/test/plans/billing-policies.test.ts`, outside the package. It compares the whole list of plans before
  and after, and a plan `fresh...` that is not its own appeared in between. Alone it passes (9 of 9). Line TADF-04b-1 in
  `autobuild/FINDINGS.md`. The second run: `Test Files 1414 passed | 26 skipped`, `Tests 51731 passed | 46 skipped`,
  `verify: ok in 1545.9 s`, `TADF-EXIT 0`. After it only the count in that line of `FINDINGS.md` and this report were written.

Verify: exit 0

- The lines `Rule 14:`, `Copied files:`, `Fixture corrections:` and `Shared ground changed:` are below.
- Also run: `tadf-checks.mjs scope TADFS04b`, `drift TADFS04b` and `package` -> `ok`; the two test files through `tsc` -> no error.

Checked once besides the tests, with scripts that are not in the repository:
- `dayStart` and `dayEnd` for every day from 20 December 2026 to 1 January 2028 against Python's `zoneinfo`: 161,784 pairs of
  zone and day. All are equal except 85 winter days of `America/Havana`. That is a difference of the zone data, not of the
  code: the machine has tzdata 2026f, where Cuba keeps summer time in the winter of 2026/27, and Node 22.24 has 2026e.
  27 old names (`Europe/Kiev` and like) are not in Python's list and were not compared there.
- all 14 `build` fixtures of `setEndDay` and `createAdGroup`: start and end come out as the fixture says.

Rule 14: searched the installed packages (`luxon`, `@date-fns/tz`, `rrule-temporal`, `big.js`, `decimal.js-light`: here only
through other packages, or in `packages/ui`) and npm (`date-fns-tz` 3.2.0, `@date-fns/tz` 1.5.0, `currency.js` 2.0.4,
`dinero.js` 2.0.2, all MIT; `@js-temporal/polyfill` 0.5.1, ISC). None used: the only dependency allowed is `@noble/hashes`.
The engine does the generic part: `BigInt` for the amounts, `Intl.DateTimeFormat` for the zones. Our own `packages/money` and
`packages/formula` have similar routines, but this package may import no `@erp/` package.

Copied files: none

Fixture corrections: none

Shared ground changed: none (both modules are this step's own)

Deviations:
- `fromMeta` has a fourth, optional argument `'up' | 'exact'` (default `exact`). PKR has no digits with us and two at Meta, so
  an `amount_spent` of an account in PKR could otherwise hardly ever be read. For spending only.
- `fromMeta` and `fromDecimalText` take `unknown`: what comes out of Meta's JSON can be handed in as it is.
- `time.ts` also exports `readInstant(text)`: milliseconds, also from Meta's `+0000` form. `localDay` needs it, and
  the times of leads and results will.
- Q41.711 says 00:00:00 and 23:59:59. Where the clock leaps over midnight that second does not exist: Santiago's 5 September
  2027 starts at `01:00:00-0300`, and Nuuk's 27 March 2027 ends at `22:59:59-0200`. Where 23:59:59 comes twice, the end is the
  later one. These choices are in `docs/DECISIONS.md`.

For the build steps:
- A start is sent only when `startDay > localDay(ctx.now, ctx.timeZone)`; call `checkDay(startDay)` first.
- `toDecimalText` gives `"0"` or `"0.00"` when nothing is left; the cap (TADFS08) must replace it, as 0 means "no cap" at Meta.
- `fromMeta` gives 0 for `"0"`; for a budget the caller turns that into null.
- An unknown currency throws when writing and gives null when reading, so one odd account does not spoil a list.
- `digits` is believed as given: a `ctx.currencyDigits` that does not belong to `ctx.currency` gives a wrong amount.
- The days are as right as the zone data of the Node that runs them (see Havana above).

Skipped: none

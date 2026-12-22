# TADFS04b: review

No changes needed.

## What was checked

- **Amounts.** Twenty amounts in USD, JPY, HUF, TWD and JOD, other than those in the tests except for the largest ones, worked
  out by hand from the offsets on Meta's page (`.tmp/meta-pages/currencies.txt`: USD and JOD 100, the other three 1), and
  compared with `toMeta` and `toDecimalText`: all equal. Among them the largest safe amount in JPY, TWD and JOD, and amounts
  that lose a rest (TWD 29999 -> 299, JOD 1009 -> 100, JOD 29 -> 2).
- **Floating point and rounding.** Every amount is reckoned in `BigInt`; the only conversion back to a number is behind the
  check for the largest safe one. What is sent is only ever rounded down. `up` exists only in `fromDecimalText` and `fromMeta`,
  which read.
- **Days.** `dayStart` and `dayEnd` compared with a separate scan of the calendar in steps of 15 minutes: all 455 zones of
  the table, 20 December 2026 to 5 January 2028, 172,871 pairs of zone and day, no difference. This scan uses the same zone
  data of Node, so it proves the search, not the data.
- **Edges.** 31 December 9999 and the year 50 are right; the year 0 throws in `dayStart`; `T24:00:00Z` is the next day;
  milliseconds before 1970 fall on the right day. The tests pass with the machine in `Asia/Kolkata` and in `America/Santiago`.
- **Fixtures.** The amounts and instants in the `build` fixtures of `setBudget`, `setBid`, `setAccountCap`, `setEndDay` and
  `createAdGroup` were read beside the rules of the two modules; no contradiction seen. They were not run through the code here:
  the operations are not built yet.
- **Tests.** Each tag of the brief has tests that prove its sentence; none is empty or mocks what it proves.
- **Scope.** Only the step's own files, the lines at the end of `docs/DECISIONS.md` and one line in `autobuild/FINDINGS.md`,
  which `TADF-common.md` asks for. No dependency, no secret, no frozen contract file. The extra argument of `fromMeta` and the
  export `readInstant` are named in the builder's report and in `docs/DECISIONS.md`.

## Commands

- `pnpm test packages/ads-wire-meta`: 990 passed, twice (the two machine zones above)
- `tadf-checks.mjs cases s04b`, `scope TADFS04b`, `drift TADFS04b`, `package`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. Typecheck took 0.5 s, so it was most likely
  answered from the cache.
- No full `pnpm verify`, as `TADF-common.md` says for reviewers. The builder's `Verify: exit 0` was not repeated.

## For later steps, no fault of this one

- `currencyDigits` of the context is believed as given; one that does not belong to the currency gives a wrong amount.
- The search for the first second of a day expects that the clock does not show a new day and then go back to the old one. No
  zone of the table does so in the days scanned; St. John's did until 2011.

Copied files: none found

Fixture corrections: none

Shared ground changed: none

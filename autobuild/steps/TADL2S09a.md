# TADL2S09a · [free] The wire refuses digits that do not fit the currency (money)

- **[free]** One package and one server test. Ordered by the chain session, 24 December 2026 (board orders 477 and 494, point 3): the same rule for all five wires.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1586 Q41.1508`

## Outcome

No request leaves the LinkedIn wire, and no answer is read by it, with a number of digits that is not the currency's. Today `setBudget` with 3,000 minor units of USD
writes "30.00" with 2 digits, but "3000" with 0 (100 times too large); `minorUp("11.50", 0)` reads 12 (spending 100 times too small).

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/ads-wire-linkedin/src/{amounts,bids,changes,create,figures,group-budget,objects,results,adapter}.ts, and their tests
- packages/ads-wire-meta/src/money.ts (`digitsOf`, `checkDigits`): the same idea, but it lets an unknown currency through; packages/money/src/currencies.ts
- `.dependency-cruiser.cjs`: a wire imports nothing of ours, and that stays so

## Owns

- packages/ads-wire-linkedin/src/ (a new `currencies.ts`; `amounts.ts` and the files that call it), its tests and fixtures where money is
- packages/server/test/advertising/platforms/linkedin/currencies.test.ts

## Do not change

- packages/ads-wire-linkedin/src/wire.ts; packages/money; every other wire; `.dependency-cruiser.cjs`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- The table stands inside the wire and holds the digits of `@erp/money` (`CURRENCY_CODES` with `DIGITS_NOT_TWO`), **not plain ISO 4217** (order 508): `@erp/money` follows
  Node 22's CLDR on purpose (HUF, IDR, COP, PKR, ALL and others 0 where ISO prints 2; IQD 0 against 3), and our minor units are counted with it. If LinkedIn's pages show that it
  writes such a currency with other decimals, that is a separate table inside the wire, with page and date; no page: say so in the report. Written in the smallest
  readable form; copy no third-party file.
- One function, called by every place that writes or reads money: a pair of `currency` and `currencyDigits` that does not fit is a `TypeError`; **a currency the table
  does not know is a `TypeError` too**, for writing and for reading. No default and no guess.
- For reading, the throw comes out of `build` where it can: a request whose answer holds money (accounts, objects, figures and whatever else you find) is refused
  before it is sent. `parse` with a wrong pair never gives a number: say in the report which way it fails, in keeping with the rule that `parse` never throws for a
  broken **answer** (`parse-never-throws.test.ts` stays as it is).
- An operation without money does not look at the pair: pausing (`setStatus`), `deleteDraft`, `readState` and the like must work with any context, because a pause must never
  be stopped by this check. A test names every operation and extra as "money" or "no money"; a new one that is in neither list fails it.
- An account of LinkedIn's answer in a currency the table does not know: `listAccounts`, `manager.findAccounts` and discovery must not lose the other accounts. Keep what the wire
  does today with such an account, and say in the report what that is.

## Done when

- **Tests first and red:** the report quotes the failing output of the new tests before the repair
- for USD, JPY, KWD, HUF, IQD and one more of each number of digits: the right pair works at every money operation; each wrong one from 0 to 10, a missing one, a fraction and a negative
  one is refused at every money operation, in both directions; an unknown code, lower case, an empty text: refused
- `currencies.test.ts` in the server compares the whole table with `@erp/money`, both ways: a code or a number that only one of them has fails
- a planted fault (the check taken out of one operation) is found, for each money operation
- `pnpm test packages/ads-wire-linkedin` and `pnpm test packages/server/test/advertising/platforms/linkedin` pass; no existing expectation changed except a context that held a wrong
  pair, each named in the report
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Red first:`) and the three `--only` phases pass; last, builder only, the full `pnpm verify` ends with exit 0 and
  the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The binding's own case of a wrong pair (S13). The other wires.

## Review

By an agent that did not see the work, Opus, high. Money. Look for a path from `currencyDigits` to a number that misses the check, and for a pause the check could stop.

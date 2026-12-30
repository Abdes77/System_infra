# TADRS02e · [free] What every wire must hold about money

## Outcome

One test function for all five wires finds a wire that sends or reads an amount with the wrong number of decimals, and a split of spending by country that loses or invents money. Later a test (TADRS05b) runs it over every registered binding: none is registered whose wire lacks its repair.

## Read

- `autobuild/handoff/TADR/MERGE-30DEC.md`: what the wires in this checkout have since the merge of `main`; it wins over an older number or name below
- `autobuild/steps/TADR-common.md`; the last four lines of `docs/DECISIONS.md` that begin `- Chain E (25 December 2026, the wires` and `fees and tax` (`grep -n "a currency's digits): four" docs/DECISIONS.md`)
- `packages/money/src/currencies.ts` lines 185 to 255; `PS/kit.ts`, `PS/fixtures.ts`, `PS/toy/`; `P/by-country.ts`

## Owns

- `PS/money-checks.ts`, `PS/money-checks.test.ts`, `PS/toy/**`

## Interfaces and what is settled

```ts
export interface CurrencyProbe {
  /** An operation that sends an amount, and one input for it; one that reads an amount, with an answer that holds one. */
  sends: readonly { operation: string; ctx: WireContext; input: unknown }[];
  reads: readonly { operation: string; ctx: WireContext; input: unknown; response: WireResponse; amountOf(value: unknown): number | null }[];
}
/** Every pair of a code and 0 to 4 digits, over every probe. */
export function currencyProblems(operations: SpeakerKit['operations'], probe: CurrencyProbe): string[];
/** Rows, the account's own figure of each day, and what the platform's split made of them. */
export function countryProblems(rows: readonly CountrySpend[], account: readonly { day: string; spendMinor: number }[], split: readonly DaySpend[]): string[];
```

- **By behaviour, not by comparing tables**: each wire keeps its table under a name of its own, and only what is sent and read counts. For every code of `CURRENCY_CODES` and digits 0 to 4: with digits other than `currencyDigits(code)` `build` must throw a `TypeError` and `parse` must give no amount (an error, or null, never a number); with the right digits it builds, **or** throws because the platform does not take this
  currency, and then it reads none either. The same for codes nobody knows: `XXX`, `ABC`, `usd`, `''`, and one that a prototype has (`constructor`).
- That a wire refuses *every* pair would pass this: so at least `USD`, `EUR` and `JPY` must build with their digits, and a currency the wire takes in `sends` it must read in `reads`.
- **One shared test, run where it can hold.** On 25 December 2026 none of the five wires in `main` has its whole repair, so the test runs over the toy (a good one, and four broken: no check, a table with HUF 2, one that checks when sending alone, one that refuses all) and **lists** the five wires with what is found, without failing for it: `console.info` of one line for each platform. TADRS05b makes it a test that fails for
  every wire in the list of `platforms/index.ts`; each wire's own repair is that wire's track.
- `countryProblems`: for each day the known countries' amounts are those of the rows; `unassignedMinor` is the rows that are not known plus what the account's figure has more than all rows; never below 0; **an amount the platform itself names as belonging to no country** is one of the rows that are not known and is counted once, not again as the difference to the account's figure; more rows than the figure: `differs` when the surplus is larger than one minor unit for each row, and nothing taken off; a day in either list is there once.
- The fee and the tax are cases of `PS/cases/spending.json` (TADRS01c); nothing is built for them here.

## Done when

- `PS/money-checks.test.ts`: good toy none; each broken one found by its own sentence; a split that drops the row without a country, one that counts the platform's own unassigned amount twice, one that spreads the rest over the countries, one that goes below 0 are found
- the five lines about the wires in `main` stand in the report (`Wires today:`), with codes and digits
- the test ends in under 5 s; `C quick PS/`, `C types`, `C free`, `C scope TADRS02e` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Wires today:`

## Out of scope

- Repairing a wire. Any table of fees or taxes (TADS).

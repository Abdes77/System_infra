// The currencies a payment can be taken in, and what Stripe takes at least and at most for one, in
// whole minor units. All of them have two digits in `@erp/money` and at Stripe
// (`adapters/stripe-decimals.ts`), so our minor unit is also Stripe's; a currency where the two
// differ has to cross through `toStripe` and `fromStripe` before it may stand here. The table is
// written from memory of Stripe's page "Minimum and maximum charge amounts"; it is compared with
// the page at the live check (docs/HUMAN_TODO.md, 12.TWS9-1).
export const MINIMUM_MINOR: ReadonlyMap<string, number> = new Map([
  ['AUD', 50],
  ['CAD', 50],
  ['CHF', 50],
  ['CZK', 1500],
  ['DKK', 250],
  ['EUR', 50],
  ['GBP', 30],
  ['NOK', 300],
  ['NZD', 50],
  ['PLN', 200],
  ['SEK', 300],
  ['USD', 50],
]);

/** The largest payment, in every currency of the table. */
export const MAXIMUM_MINOR = 99_999_999;

/** The sum of the lines; null when it leaves the whole numbers a program can hold exactly. */
export function sumOfLines(
  lines: readonly { quantity: number; unitMinor: number }[],
): number | null {
  let sum = 0;
  for (const { quantity, unitMinor } of lines) {
    const amount = quantity * unitMinor;
    sum += amount;
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(sum)) return null;
  }
  return sum;
}

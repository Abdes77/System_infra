// Fixed cases of `grni.ts` (design part 17, D12 and section 4.1, rule 3). Each expected value is
// derived by hand. Quantities are scaled by 10^6, amounts are minor units of the base currency.
// `matching-run.ts` runs every case in happy-dom and in node.
import type { BasicsCase } from './math-cases.ts';

const Q = 1_000_000n;

/** 3 received for 1000, nothing invoiced, an invoice line of 1 at 340. */
function g(o: Record<string, bigint>): Record<string, bigint> {
  return {
    receivedQty: 3n * Q,
    receivedValue: 1000n,
    invoicedBefore: 0n,
    clearedBefore: 0n,
    qty: 1n * Q,
    netBase: 340n,
    ...o,
  };
}

function cleared(clearedAfter: bigint, grni: bigint, variance: bigint): { value: unknown } {
  return { value: { clearedAfter, grni, variance } };
}

export const GRNI_CASES: readonly BasicsCase[] = [
  // Thirds that round, the last invoice clearing the rest.
  {
    why: 'the first third of 1000 clears 333 (333.33 rounded), variance 340 - 333 = 7',
    fn: 'grniClearing',
    args: [g({})],
    expected: cleared(333n, 333n, 7n),
  },
  {
    why: 'the second third clears 667 - 333 = 334 (666.67 rounded up), variance 330 - 334 = -4',
    fn: 'grniClearing',
    args: [g({ invoicedBefore: 1n * Q, clearedBefore: 333n, netBase: 330n })],
    expected: cleared(667n, 334n, -4n),
  },
  {
    why: 'the last third clears the whole rest 1000 - 667 = 333, no rounding dust',
    fn: 'grniClearing',
    args: [g({ invoicedBefore: 2n * Q, clearedBefore: 667n, netBase: 333n })],
    expected: cleared(1000n, 333n, 0n),
  },
  {
    why: 'two thirds in one line clear 667, variance 680 - 667 = 13',
    fn: 'grniClearing',
    args: [g({ qty: 2n * Q, netBase: 680n })],
    expected: cleared(667n, 667n, 13n),
  },
  // Exact halves round away from zero.
  {
    why: 'half of a received value of 1 is 0.5, rounded away from zero to 1',
    fn: 'grniClearing',
    args: [g({ receivedQty: 2n * Q, receivedValue: 1n, netBase: 0n })],
    expected: cleared(1n, 1n, -1n),
  },
  {
    why: 'half of a received value of 5 is 2.5, rounded away from zero to 3',
    fn: 'grniClearing',
    args: [g({ receivedQty: 2n * Q, receivedValue: 5n, netBase: 3n })],
    expected: cleared(3n, 3n, 0n),
  },
  // Credits.
  {
    why: 'a credit of 2 back to 0 invoiced clears 0, so grni -667 and variance -680 + 667 = -13',
    fn: 'grniClearing',
    args: [g({ invoicedBefore: 2n * Q, clearedBefore: 667n, qty: -2n * Q, netBase: -680n })],
    expected: cleared(0n, -667n, -13n),
  },
  {
    why: 'a partial credit of 1 on 3 invoiced goes back to 667, grni -333, variance -7',
    fn: 'grniClearing',
    args: [g({ invoicedBefore: 3n * Q, clearedBefore: 1000n, qty: -1n * Q, netBase: -340n })],
    expected: cleared(667n, -333n, -7n),
  },
  // Values that are 0 or move.
  {
    why: 'a zero received value clears nothing, the whole net amount is variance',
    fn: 'grniClearing',
    args: [g({ receivedValue: 0n, qty: 2n * Q, netBase: 50n })],
    expected: cleared(0n, 0n, 50n),
  },
  {
    why: 'a later cheaper receipt moved the average: 3 of 4 for 1000 is 750 after 900, grni -150',
    fn: 'grniClearing',
    args: [
      g({
        receivedQty: 4n * Q,
        receivedValue: 1000n,
        invoicedBefore: 2n * Q,
        clearedBefore: 900n,
        netBase: 250n,
      }),
    ],
    expected: cleared(750n, -150n, 400n),
  },
  {
    why: 'nothing invoiced is checked first: 0 of 0 received clears 0, not the received value 5',
    fn: 'grniClearing',
    args: [g({ receivedQty: 0n, receivedValue: 5n, qty: 0n, netBase: 0n })],
    expected: cleared(0n, 0n, 0n),
  },
  // Re-averaging after a receipt reversal (qty 0n, netBase 0n).
  {
    why: 're-average after a reversal: 2 invoiced of 4 for 1000 moves 900 cleared to 500',
    fn: 'grniClearing',
    args: [
      g({
        receivedQty: 4n * Q,
        receivedValue: 1000n,
        invoicedBefore: 2n * Q,
        clearedBefore: 900n,
        qty: 0n,
        netBase: 0n,
      }),
    ],
    expected: cleared(500n, -400n, 400n),
  },
  {
    why: 're-average after a reversal down to the 2 invoiced: clears the whole rest 400, grni -267',
    fn: 'grniClearing',
    args: [
      g({
        receivedQty: 2n * Q,
        receivedValue: 400n,
        invoicedBefore: 2n * Q,
        clearedBefore: 667n,
        qty: 0n,
        netBase: 0n,
      }),
    ],
    expected: cleared(400n, -267n, 267n),
  },
  {
    why: 're-average after reversing a cheap receipt: 1 invoiced of 2 for 900 is 450 after 333',
    fn: 'grniClearing',
    args: [
      g({
        receivedQty: 2n * Q,
        receivedValue: 900n,
        invoicedBefore: 1n * Q,
        clearedBefore: 333n,
        qty: 0n,
        netBase: 0n,
      }),
    ],
    expected: cleared(450n, 117n, -117n),
  },
  // out_of_range bounds.
  {
    why: 'a credit that leaves 6.000001 invoiced on 6 received is still beyond received: out_of_range',
    fn: 'grniClearing',
    args: [g({ receivedQty: 6n * Q, invoicedBefore: 7n * Q, qty: -1n * Q + 1n })],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'one unit beyond the received quantity is out_of_range',
    fn: 'grniClearing',
    args: [g({ qty: 3n * Q + 1n })],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'one unit below 0 invoiced is out_of_range',
    fn: 'grniClearing',
    args: [g({ qty: -1n })],
    expected: { throws: 'out_of_range' },
  },
];

// Fixed cases of `match.ts` (design part 17, D11 and section 4.1, rule 2). Each expected value is
// derived by hand. Quantities are scaled by 10^6, prices are minor units, percentages are strings.
// `matching-run.ts` runs every case in happy-dom and in node.
import type { BasicsCase } from './math-cases.ts';

const Q = 1_000_000n;

/** 10 ordered, nothing cancelled, 6 received, nothing invoiced. */
const L = { ordered: 10n * Q, cancelled: 0n, received: 6n * Q, invoiced: 0n };
/** 10 ordered, 2 cancelled, 6 received, nothing invoiced: two-way limit 8. */
const C = { ordered: 10n * Q, cancelled: 2n * Q, received: 6n * Q, invoiced: 0n };
/** 3 of the 6 received are invoiced. */
const I = { ...L, invoiced: 3n * Q };
/** 4 of the 6 received are invoiced. */
const I4 = { ...L, invoiced: 4n * Q };
/** Invoiced beyond received (a two-way invoice came before the goods): 7 invoiced, 6 received. */
const O = { ...L, invoiced: 7n * Q };

/** A three-way, non-stock line of 6 at 1000 on the order and on the invoice, no tolerance. */
function mk(o: Record<string, unknown>): Record<string, unknown> {
  return {
    policy: 'three_way',
    stock: false,
    line: L,
    qty: 6n * Q,
    orderUnitPrice: 1000n,
    orderDiscount: null,
    unitPrice: 1000n,
    discount: null,
    quantityTolerance: '0',
    priceTolerance: '0',
    ...o,
  };
}

function ok(
  issue: null | 'quantity' | 'price',
  line: object,
  invoiced: bigint,
): { value: unknown } {
  return { value: { ok: true, issue, after: { ...line, invoiced } } };
}

export const MATCH_CASES: readonly BasicsCase[] = [
  // Quantity against the limit of each policy.
  {
    why: 'three_way: invoicing exactly the received 6 at the order price matches',
    fn: 'matchLine',
    args: [mk({})],
    expected: ok(null, L, 6n * Q),
  },
  {
    why: 'three_way: 7 invoiced against 6 received is a quantity issue on a non-stock line',
    fn: 'matchLine',
    args: [mk({ qty: 7n * Q })],
    expected: ok('quantity', L, 7n * Q),
  },
  {
    why: 'two_way: 7 invoiced against 10 ordered matches although only 6 were received',
    fn: 'matchLine',
    args: [mk({ policy: 'two_way', qty: 7n * Q })],
    expected: ok(null, L, 7n * Q),
  },
  {
    why: 'two_way: the limit is ordered - cancelled, so 8 of 10 ordered with 2 cancelled matches',
    fn: 'matchLine',
    args: [mk({ policy: 'two_way', line: C, qty: 8n * Q })],
    expected: ok(null, C, 8n * Q),
  },
  {
    why: 'two_way: one unit (10^-6) beyond ordered - cancelled is a quantity issue',
    fn: 'matchLine',
    args: [mk({ policy: 'two_way', line: C, qty: 8n * Q + 1n })],
    expected: ok('quantity', C, 8n * Q + 1n),
  },
  // Quantity tolerance edges: 6 × 1.2 = 7.2; 6 × 1.000001 = 6.000006.
  {
    why: 'quantity tolerance 20 %: 7.2 against 6 received is exactly at the edge and matches',
    fn: 'matchLine',
    args: [mk({ qty: 7_200_000n, quantityTolerance: '20' })],
    expected: ok(null, L, 7_200_000n),
  },
  {
    why: 'quantity tolerance 20 %: 7.200001 is one unit beyond the edge, a quantity issue',
    fn: 'matchLine',
    args: [mk({ qty: 7_200_001n, quantityTolerance: '20' })],
    expected: ok('quantity', L, 7_200_001n),
  },
  {
    why: 'quantity tolerance 0.0001 %: 6.000006 against 6 is exactly at the edge and matches',
    fn: 'matchLine',
    args: [mk({ qty: 6_000_006n, quantityTolerance: '0.0001' })],
    expected: ok(null, L, 6_000_006n),
  },
  {
    why: 'quantity tolerance 0.0001 %: 6.000007 is one unit beyond, a quantity issue',
    fn: 'matchLine',
    args: [mk({ qty: 6_000_007n, quantityTolerance: '0.0001' })],
    expected: ok('quantity', L, 6_000_007n),
  },
  {
    why: 'three_way: the invoiced quantity after the line counts, 3 invoiced + 4 is beyond 6 received',
    fn: 'matchLine',
    args: [mk({ line: I, qty: 4n * Q })],
    expected: ok('quantity', I, 7n * Q),
  },
  // not_received on stock lines, under either policy.
  {
    why: 'stock line, three_way: one unit beyond received is refused not_received, available 6',
    fn: 'matchLine',
    args: [mk({ stock: true, qty: 6n * Q + 1n })],
    expected: { value: { ok: false, code: 'not_received', available: 6n * Q } },
  },
  {
    why: 'stock line, two_way: beyond received is refused not_received too, although within ordered',
    fn: 'matchLine',
    args: [mk({ stock: true, policy: 'two_way', qty: 6n * Q + 1n })],
    expected: { value: { ok: false, code: 'not_received', available: 6n * Q } },
  },
  {
    why: 'stock line with 4 of 6 invoiced: 3 more is refused not_received, available 2',
    fn: 'matchLine',
    args: [mk({ stock: true, line: I4, qty: 3n * Q })],
    expected: { value: { ok: false, code: 'not_received', available: 2n * Q } },
  },
  {
    why: 'stock line: invoicing exactly what was received matches',
    fn: 'matchLine',
    args: [mk({ stock: true })],
    expected: ok(null, L, 6n * Q),
  },
  // Price tolerance edges: 1 % of 1000 is 10.
  {
    why: 'price tolerance 1 %: 1010 against 1000 is exactly at the edge and matches',
    fn: 'matchLine',
    args: [mk({ unitPrice: 1010n, priceTolerance: '1' })],
    expected: ok(null, L, 6n * Q),
  },
  {
    why: 'price tolerance 1 %: 1011 against 1000 is one unit beyond, a price issue',
    fn: 'matchLine',
    args: [mk({ unitPrice: 1011n, priceTolerance: '1' })],
    expected: ok('price', L, 6n * Q),
  },
  {
    why: 'price tolerance 1 %: 990 below 1000 is exactly at the edge and matches',
    fn: 'matchLine',
    args: [mk({ unitPrice: 990n, priceTolerance: '1' })],
    expected: ok(null, L, 6n * Q),
  },
  {
    why: 'price tolerance 1 %: 989 below 1000 is one unit beyond, a price issue (a lower price too)',
    fn: 'matchLine',
    args: [mk({ unitPrice: 989n, priceTolerance: '1' })],
    expected: ok('price', L, 6n * Q),
  },
  // Discounts on either side: the net unit prices are compared.
  {
    why: 'invoice discount: 1250 less 20 % is net 1000, equal to the order, matches',
    fn: 'matchLine',
    args: [mk({ unitPrice: 1250n, discount: '20' })],
    expected: ok(null, L, 6n * Q),
  },
  {
    why: 'invoice discount: 1250 less 19.9999 % is net 1000.00125, above 1000 by a fraction: price',
    fn: 'matchLine',
    args: [mk({ unitPrice: 1250n, discount: '19.9999' })],
    expected: ok('price', L, 6n * Q),
  },
  {
    why: 'order discount: 1250 less 20 % on the order against 1000 on the invoice matches',
    fn: 'matchLine',
    args: [mk({ orderUnitPrice: 1250n, orderDiscount: '20' })],
    expected: ok(null, L, 6n * Q),
  },
  {
    why: 'both discounts, 1 %: order 2000 less 50 % (1000), invoice 1100 less 10 % (990) at the edge',
    fn: 'matchLine',
    args: [
      mk({
        orderUnitPrice: 2000n,
        orderDiscount: '50',
        unitPrice: 1100n,
        discount: '10',
        priceTolerance: '1',
      }),
    ],
    expected: ok(null, L, 6n * Q),
  },
  {
    why: 'both discounts, 1 %: invoice 1100 less 10.0001 % (989.9989) is beyond the edge: price',
    fn: 'matchLine',
    args: [
      mk({
        orderUnitPrice: 2000n,
        orderDiscount: '50',
        unitPrice: 1100n,
        discount: '10.0001',
        priceTolerance: '1',
      }),
    ],
    expected: ok('price', L, 6n * Q),
  },
  // Free order lines.
  {
    why: 'a free order line charged 1 is a price issue even with a 100 % price tolerance',
    fn: 'matchLine',
    args: [mk({ orderUnitPrice: 0n, unitPrice: 1n, priceTolerance: '100' })],
    expected: ok('price', L, 6n * Q),
  },
  {
    why: 'a free order line invoiced free matches',
    fn: 'matchLine',
    args: [mk({ orderUnitPrice: 0n, unitPrice: 0n })],
    expected: ok(null, L, 6n * Q),
  },
  // The quantity issue wins.
  {
    why: 'three_way: quantity and price both off, the quantity issue wins',
    fn: 'matchLine',
    args: [mk({ qty: 7n * Q, unitPrice: 2000n })],
    expected: ok('quantity', L, 7n * Q),
  },
  {
    why: 'two_way: the same 7 at 2000 is within ordered, so only the price issue remains',
    fn: 'matchLine',
    args: [mk({ policy: 'two_way', qty: 7n * Q, unitPrice: 2000n })],
    expected: ok('price', L, 7n * Q),
  },
  // Credits.
  {
    why: 'a credit of 2 on 3 invoiced leaves 1 and raises no issue, even at another price',
    fn: 'matchLine',
    args: [mk({ line: I, qty: -2n * Q, unitPrice: 5000n })],
    expected: ok(null, I, 1n * Q),
  },
  {
    why: 'a credit of 5 on 3 invoiced on a stock line is clamped at 0, the excess is not applied',
    fn: 'matchLine',
    args: [mk({ stock: true, line: I, qty: -5n * Q })],
    expected: ok(null, I, 0n),
  },
  {
    why: 'three_way: a credit of 1 on a stock line invoiced 7 beyond 6 received is accepted',
    fn: 'matchLine',
    args: [mk({ stock: true, line: O, qty: -1n * Q })],
    expected: ok(null, O, 6n * Q),
  },
  {
    why: 'two_way: a credit of 0.5 on a stock line invoiced 7 beyond 6 received is accepted at 6.5',
    fn: 'matchLine',
    args: [mk({ stock: true, policy: 'two_way', line: O, qty: -500_000n })],
    expected: ok(null, O, 6_500_000n),
  },
  {
    why: 'three_way: a zero quantity on a stock line invoiced beyond received is accepted, quantity issue',
    fn: 'matchLine',
    args: [mk({ stock: true, line: O, qty: 0n })],
    expected: ok('quantity', O, 7n * Q),
  },
  {
    why: 'two_way: a zero quantity on a stock line invoiced 7 of 10 ordered is accepted and matches',
    fn: 'matchLine',
    args: [mk({ stock: true, policy: 'two_way', line: O, qty: 0n })],
    expected: ok(null, O, 7n * Q),
  },
  // Bad settings throw, for every line.
  {
    why: 'a quantity tolerance that is not a number throws not_a_number',
    fn: 'matchLine',
    args: [mk({ quantityTolerance: 'x' })],
    expected: { throws: 'not_a_number' },
  },
  {
    why: 'a price tolerance of 101 % throws out_of_range even on a credit',
    fn: 'matchLine',
    args: [mk({ line: I, qty: -1n * Q, priceTolerance: '101' })],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'an order discount with five decimals throws too_precise',
    fn: 'matchLine',
    args: [mk({ orderDiscount: '12.34567' })],
    expected: { throws: 'too_precise' },
  },
  {
    why: 'an invoice discount of 101 % throws out_of_range',
    fn: 'matchLine',
    args: [mk({ discount: '101' })],
    expected: { throws: 'out_of_range' },
  },
  // matchStateOf.
  {
    why: 'matchStateOf of no line is unmatched',
    fn: 'matchStateOf',
    args: [[]],
    expected: { value: 'unmatched' },
  },
  {
    why: 'matchStateOf with no linked line is unmatched',
    fn: 'matchStateOf',
    args: [
      [
        { linked: false, issue: null },
        { linked: false, issue: null },
      ],
    ],
    expected: { value: 'unmatched' },
  },
  {
    why: 'matchStateOf with a linked line without issue and an unlinked line is matched',
    fn: 'matchStateOf',
    args: [
      [
        { linked: true, issue: null },
        { linked: false, issue: null },
      ],
    ],
    expected: { value: 'matched' },
  },
  {
    why: 'matchStateOf with a linked line with a price issue is variance',
    fn: 'matchStateOf',
    args: [
      [
        { linked: true, issue: 'price' },
        { linked: false, issue: null },
      ],
    ],
    expected: { value: 'variance' },
  },
  {
    why: 'matchStateOf with one of two linked lines with a quantity issue is variance',
    fn: 'matchStateOf',
    args: [
      [
        { linked: true, issue: null },
        { linked: true, issue: 'quantity' },
      ],
    ],
    expected: { value: 'variance' },
  },
];

import { lineNet } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import {
  afterCancel,
  afterClose,
  afterReceipt,
  afterReversal,
  type Counters,
  lineQty,
  type OrderLine,
  openLines,
  orderLineNet,
  orderStates,
  orderTotals,
  placeIssues,
  type ReceiptLine,
  receiptIssues,
  reversalIssues,
  sameLines,
} from '../../src/purchasing/rules.ts';

const sek = (amount: number) => ({ amount, currency: 'SEK' });
const line = (id: string, over: Partial<OrderLine> = {}): OrderLine => ({
  id,
  description: 'Bolt',
  quantity: 10,
  unitPrice: sek(100),
  discountPercent: null,
  received: null,
  invoiced: null,
  cancelled: null,
  ...over,
});
const receipt = (id: string, orderLineId: string | null, quantity: number | null): ReceiptLine => ({
  id,
  orderLineId,
  quantity,
});
const header = { currency: 'SEK', orderDate: '2026-12-23' };
const withCounters = (l: OrderLine, c: Counters | undefined): OrderLine =>
  c === undefined ? l : { ...l, received: c.received, cancelled: c.cancelled };

/** The quantities that are no quantity, with the code each gives. */
const BAD: [number | null, string][] = [
  [null, 'quantity_positive'],
  [0, 'quantity_positive'],
  [-1, 'quantity_positive'],
  [Number.NaN, 'not_a_number'],
  [Number.POSITIVE_INFINITY, 'not_a_number'],
  [1.0000001, 'too_precise'],
  [1e12, 'out_of_range'],
];

describe('orderLineNet', () => {
  it('answers the net, rounded half away from zero as lineNet does', () => {
    const l = line('a', { quantity: 0.5, unitPrice: sek(5), discountPercent: null });
    expect(orderLineNet(l, 'SEK')).toEqual({ net: sek(3), issue: null });
    const d = line('a', { quantity: 3, unitPrice: sek(333), discountPercent: 12.5 });
    expect(orderLineNet(d, 'SEK').net?.amount).toBe(
      lineNet({ quantity: 3, unitPrice: 333, discountPercent: 12.5 }),
    );
  });

  it('answers the first issue in the stated order', () => {
    const issue = (over: Partial<OrderLine>, currency: string | null = 'SEK') =>
      orderLineNet(line('a', over), currency);
    const no = (field: string, code: string) => ({ net: null, issue: { field, code } });
    expect(issue({ quantity: null, unitPrice: null })).toEqual(no('quantity', 'quantity_positive'));
    expect(issue({ unitPrice: null })).toEqual(no('unit_price', 'required'));
    expect(issue({ discountPercent: 101 }, 'EUR')).toEqual(no('unit_price', 'currency_mix'));
    expect(issue({}, null)).toEqual(no('unit_price', 'currency_mix'));
    expect(issue({ unitPrice: sek(Number.NaN) })).toEqual(no('unit_price', 'out_of_range'));
    for (const d of [-0.1, 100.5, Number.NaN]) {
      expect(issue({ discountPercent: d })).toEqual(no('discount_percent', 'out_of_range'));
    }
    expect(issue({ discountPercent: 1.00001 })).toEqual(no('discount_percent', 'too_precise'));
    expect(issue({ quantity: 1000, unitPrice: sek(Number.MAX_SAFE_INTEGER) })).toEqual(
      no('quantity', 'out_of_range'),
    );
  });
});

describe('orderTotals', () => {
  it('sums the nets there are', () => {
    const lines = [line('a'), line('b', { unitPrice: null })];
    expect(orderTotals(header, lines)).toEqual({
      lines: [
        { id: 'a', net: sek(1000), issue: null },
        { id: 'b', net: null, issue: 'required' },
      ],
      netTotal: sek(1000),
      issues: [{ path: 'lines.b.unit_price', code: 'required' }],
    });
    expect(orderTotals(header, [])).toEqual({ lines: [], netTotal: sek(0), issues: [] });
  });

  it('has no total without a currency or past the safe range', () => {
    expect(orderTotals({ currency: null }, [line('a')]).netTotal).toBeNull();
    const big = line('a', { quantity: 1, unitPrice: sek(Number.MAX_SAFE_INTEGER) });
    const got = orderTotals(header, [big, { ...big, id: 'b' }]);
    expect(got.netTotal).toBeNull();
    expect(got.issues).toEqual([{ path: 'net_total', code: 'out_of_range' }]);
  });
});

describe('placeIssues', () => {
  it('answers none for a good order', () => {
    expect(placeIssues(header, [line('a')])).toEqual([]);
  });

  it('answers the header issues', () => {
    expect(placeIssues({ currency: null, orderDate: null }, [])).toEqual([
      { path: 'lines', code: 'no_lines' },
      { path: 'order_date', code: 'order_date_required' },
      { path: 'currency', code: 'currency_required' },
    ]);
  });

  it('says no currency_mix when the currency is none', () => {
    expect(
      placeIssues({ ...header, currency: 'ZZZ' }, [line('a', { discountPercent: 200 })]),
    ).toEqual([
      { path: 'currency', code: 'currency_required' },
      { path: 'lines.a.discount_percent', code: 'out_of_range' },
    ]);
  });

  it('answers every line in order, and the total', () => {
    const big = { quantity: 1, unitPrice: sek(Number.MAX_SAFE_INTEGER) };
    const lines = [
      line('a', { description: '  ', quantity: 0 }),
      line('b', big),
      line('c', big),
      line('d', { description: null, unitPrice: { amount: 1, currency: 'EUR' } }),
    ];
    expect(placeIssues(header, lines)).toEqual([
      { path: 'lines.a.description', code: 'required' },
      { path: 'lines.a.quantity', code: 'quantity_positive' },
      { path: 'lines.d.description', code: 'required' },
      { path: 'lines.d.unit_price', code: 'currency_mix' },
      { path: 'net_total', code: 'out_of_range' },
    ]);
  });
});

describe('lineQty', () => {
  it('reads an empty counter as 0', () => {
    expect(lineQty(line('a', { quantity: 1.5, received: 0.5 }))).toEqual({
      ordered: 1_500_000n,
      cancelled: 0n,
      received: 500_000n,
      invoiced: 0n,
    });
  });
});

describe('openLines', () => {
  it('names the lines with something open, and how much, from their counters', () => {
    expect(
      openLines([
        line('a', { quantity: 10, received: 2.5, cancelled: 1 }),
        line('b', { quantity: 4, received: 4 }),
        line('c', { quantity: 4, cancelled: 4 }),
        line('d', { quantity: 0.3, received: 0.1 }),
      ]),
    ).toEqual([
      { id: 'a', quantity: 6.5 },
      { id: 'd', quantity: 0.2 },
    ]);
  });
});

describe('sameLines', () => {
  const lines = [receipt('a', 'x', 1.5), receipt('b', 'y', 999_999_999.999999)];
  const seen = [
    { id: 'B', orderLineId: 'Y', quantity: '999999999.999999' },
    { id: 'a', orderLineId: 'x', quantity: '1.500000' },
  ];

  it('takes the lines in any order, by exact quantity', () => {
    expect(sameLines(seen, lines)).toBe(true);
    const more = { id: 'a', orderLineId: 'x', quantity: '1.500001' };
    expect(sameLines([more, ...seen.slice(0, 1)], lines)).toBe(false);
  });

  it('refuses one that receives another line of the order, or none', () => {
    const [b, a] = seen as [(typeof seen)[0], (typeof seen)[0]];
    expect(sameLines([b, { ...a, orderLineId: 'y' }], lines)).toBe(false);
    expect(sameLines([a], [receipt('a', null, 1.5)])).toBe(false);
  });

  it('refuses one missing, added, replaced, named twice or without a quantity', () => {
    const [b, a] = seen as [(typeof seen)[0], (typeof seen)[0]];
    expect(sameLines([a], lines)).toBe(false);
    expect(sameLines([...seen, { id: 'c', orderLineId: 'z', quantity: '1' }], lines)).toBe(false);
    expect(sameLines([a, { ...b, id: 'c' }], lines)).toBe(false);
    expect(sameLines([a, { ...a, id: 'A' }], lines)).toBe(false);
    expect(sameLines([a], [receipt('a', 'x', null)])).toBe(false);
    expect(sameLines([a, a], [receipt('a', 'x', 1.5)])).toBe(false);
  });
});

describe('receipts', () => {
  const lines = [line('a'), line('b', { quantity: 5, received: 2 })];

  it('answers none and the new counters', () => {
    const incoming = [receipt('r1', 'a', 4), receipt('r2', 'b', 3)];
    expect(receiptIssues('2026-12-23', incoming, lines)).toEqual([]);
    expect(afterReceipt(lines, incoming)).toEqual(
      new Map([
        ['a', { received: 4, cancelled: 0, open: 6 }],
        ['b', { received: 5, cancelled: 0, open: 0 }],
      ]),
    );
  });

  it('answers every refusal, two in one call both', () => {
    expect(receiptIssues(null, [], lines)).toEqual([
      { path: 'receipt_date', code: 'receipt_date_required' },
      { path: 'lines', code: 'no_lines' },
    ]);
    const incoming = [
      receipt('r1', null, 1),
      receipt('r2', 'x', 1),
      receipt('r3', 'a', 11),
      receipt('r4', 'a', 1),
      receipt('r5', 'b', 0),
    ];
    expect(receiptIssues('2026-12-23', incoming, lines)).toEqual([
      { path: 'lines.r1.order_line', code: 'order_line_mismatch' },
      { path: 'lines.r2.order_line', code: 'order_line_mismatch' },
      { path: 'lines.r3.quantity', code: 'over_receipt', available: '10' },
      { path: 'lines.r4.order_line', code: 'duplicate_line' },
      { path: 'lines.r5.quantity', code: 'quantity_positive', available: '3' },
    ]);
  });

  it('leaves exactly 0 after 0.1, 0.2 and 0.3 on 0.6, and refuses a millionth more', () => {
    let order = line('a', { quantity: 0.6 });
    for (const q of [0.1, 0.2, 0.3]) {
      const incoming = [receipt('r', 'a', q)];
      expect(receiptIssues('2026-12-23', incoming, [order])).toEqual([]);
      order = withCounters(order, afterReceipt([order], incoming).get('a'));
    }
    expect(order.received).toBe(0.6);
    expect(orderStates([order])).toMatchObject({ receiptState: 'full', allClosed: true });
    expect(receiptIssues('2026-12-23', [receipt('r', 'a', 0.000001)], [order])).toEqual([
      { path: 'lines.r.quantity', code: 'over_receipt', available: '0' },
    ]);
    expect(
      receiptIssues('2026-12-23', [receipt('r', 'a', 0.500001)], [line('a', { quantity: 0.5 })]),
    ).toEqual([{ path: 'lines.r.quantity', code: 'over_receipt', available: '0.5' }]);
  });
});

describe('reversals', () => {
  const lines = [line('a', { received: 6, invoiced: 2 }), line('b', { received: 10 })];

  it('refuses what is already invoiced', () => {
    expect(
      reversalIssues(lines, [receipt('r1', 'a', 5), receipt('r2', 'x', 1), receipt('r3', 'b', 1)]),
    ).toEqual([
      { path: 'lines.r1.quantity', code: 'already_invoiced', available: '4' },
      { path: 'lines.r2.order_line', code: 'order_line_mismatch' },
    ]);
    expect(reversalIssues(lines, [receipt('r1', 'a', 4)])).toEqual([]);
  });

  it('says 0, not less, of a line that was invoiced beyond what was received', () => {
    const ahead = line('a', { received: 2, invoiced: 5 });
    expect(reversalIssues([ahead], [receipt('r', 'a', 1)])).toEqual([
      { path: 'lines.r.quantity', code: 'already_invoiced', available: '0' },
    ]);
  });

  it('opens the quantity again on an open order', () => {
    const closedLine = line('a', { received: 6, cancelled: 4 });
    expect(afterReversal([closedLine], [receipt('r', 'a', 6)], false).get('a')).toEqual({
      received: 0,
      cancelled: 4,
      open: 6,
    });
  });

  it('cancels the quantity on a closed order', () => {
    const closedLine = line('a', { received: 6, cancelled: 4 });
    expect(afterReversal([closedLine], [receipt('r', 'a', 2)], true).get('a')).toEqual({
      received: 4,
      cancelled: 6,
      open: 0,
    });
  });
});

describe('quantities that are no quantity', () => {
  it.each(BAD)('%s is answered as %s by all five, without a throw', (quantity, code) => {
    const bad = line('a', { quantity });
    const path = 'lines.a.quantity';
    expect(orderLineNet(bad, 'SEK').issue).toEqual({ field: 'quantity', code });
    expect(orderTotals(header, [bad]).issues).toEqual([{ path, code }]);
    expect(placeIssues(header, [bad])).toEqual([{ path, code }]);
    const incoming = [receipt('r', 'a', quantity)];
    const [got] = receiptIssues('2026-12-23', incoming, [line('a')]);
    expect(got).toEqual(
      code === 'quantity_positive'
        ? { path: 'lines.r.quantity', code, available: '10' }
        : { path: 'lines.r.quantity', code },
    );
    expect(reversalIssues([line('a', { received: 5 })], incoming)).toEqual([
      { path: 'lines.r.quantity', code },
    ]);
  });

  it('does not throw for a stored number no column holds', () => {
    const bad = line('a', { received: Number.NaN });
    const want = [{ path: 'lines.r.quantity', code: 'not_a_number' }];
    expect(receiptIssues('2026-12-23', [receipt('r', 'a', 1)], [bad])).toEqual(want);
    expect(reversalIssues([bad], [receipt('r', 'a', 1)])).toEqual(want);
  });
});

describe('closing and cancelling', () => {
  const lines = [line('a', { received: 4 }), line('b'), line('c', { received: 10 })];

  it('closes a named line, then all', () => {
    const one = afterClose(lines, ['a', 'c']);
    expect(one).toEqual({ changed: new Map([['a', { received: 4, cancelled: 6, open: 0 }]]) });
    if (!('changed' in one)) return;
    expect(orderStates(lines, one.changed).allClosed).toBe(false);
    const next = lines.map((l) => withCounters(l, one.changed.get(l.id)));
    expect(afterClose(next)).toEqual({
      changed: new Map([['b', { received: 0, cancelled: 10, open: 0 }]]),
    });
  });

  it('names the places of unknown lines', () => {
    expect(afterClose(lines, ['x', 'a', 'y'])).toEqual({ unknown: [0, 2] });
  });

  it('is fully received after closing a partly received order', () => {
    const partly = [line('a', { received: 4 })];
    expect(orderStates(partly).receiptState).toBe('partial');
    const closed = afterClose(partly);
    if (!('changed' in closed)) throw new Error('unknown line');
    expect(orderStates(partly, closed.changed)).toEqual({
      receiptState: 'full',
      invoiceState: 'none',
      allClosed: true,
    });
  });

  it('cancels only an order with nothing received or invoiced', () => {
    expect(afterCancel(lines)).toEqual({ refused: 'has_receipts' });
    expect(afterCancel([line('a', { invoiced: 1 })])).toEqual({ refused: 'has_invoices' });
    expect(afterCancel([line('a', { invoiced: 1 }), line('b', { received: 1 })])).toEqual({
      refused: 'has_receipts',
    });
    expect(afterCancel([line('a'), line('b', { quantity: 2.5, cancelled: 1 })])).toEqual({
      changed: new Map([
        ['a', { received: 0, cancelled: 10, open: 0 }],
        ['b', { received: 0, cancelled: 2.5, open: 0 }],
      ]),
    });
  });

  it('changes no argument', () => {
    const before = structuredClone(lines);
    afterClose(lines);
    orderStates(lines, new Map([['a', { received: 1, cancelled: 1, open: 8 }]]));
    afterReceipt(lines, [receipt('r', 'b', 1)]);
    expect(lines).toEqual(before);
  });
});

describe('a run of receipts, reversals and closings', () => {
  it('keeps received + cancelled + open = quantity', () => {
    let seed = 17;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    let lines = [line('a', { quantity: 12.5 }), line('b', { quantity: 0.000009 }), line('c')];
    const posted: ReceiptLine[] = [];
    let closed = false;
    const done = { receipt: 0, reversal: 0, close: 0 };
    const apply = (changed: ReadonlyMap<string, Counters>) => {
      for (const [id, c] of changed) {
        const l = lines.find((x) => x.id === id) as OrderLine;
        const sum = [c.received, c.cancelled, c.open].map((v) => Math.round(v * 1e6));
        expect((sum[0] ?? 0) + (sum[1] ?? 0) + (sum[2] ?? 0)).toBe(
          Math.round((l.quantity ?? 0) * 1e6),
        );
      }
      lines = lines.map((l) => withCounters(l, changed.get(l.id)));
      for (const l of lines) {
        const q = lineQty(l);
        expect(q.received + q.cancelled <= q.ordered).toBe(true);
      }
    };
    // A step that cannot be done is skipped, so what counts is the 200 changes made.
    for (let step = 0; done.receipt + done.reversal + done.close < 200; step++) {
      // A fresh order now and then, so that closings do not end the receipts.
      if (step % 25 === 0) {
        lines = lines.map((l) => ({ ...l, received: null, cancelled: null }));
        posted.length = 0;
        closed = false;
      }
      const kind = random(10);
      if (kind < 6) {
        const target = lines[random(lines.length)] as OrderLine;
        const q = lineQty(target);
        const open = Number(q.ordered - q.cancelled - q.received);
        if (open === 0 || closed) continue;
        const incoming = receipt(`r${step}`, target.id, (1 + random(open)) / 1e6);
        expect(receiptIssues('2026-12-23', [incoming], lines)).toEqual([]);
        apply(afterReceipt(lines, [incoming]));
        posted.push(incoming);
        done.receipt++;
      } else if (kind < 9) {
        if (posted.length === 0) continue;
        const [back] = posted.splice(random(posted.length), 1) as [ReceiptLine];
        expect(reversalIssues(lines, [back])).toEqual([]);
        apply(afterReversal(lines, [back], closed));
        done.reversal++;
      } else {
        const target = lines[random(lines.length)] as OrderLine;
        const result = afterClose(lines, random(2) === 0 ? undefined : [target.id]);
        if (!('changed' in result)) throw new Error('unknown line');
        apply(result.changed);
        closed = orderStates(lines).allClosed;
        done.close++;
      }
    }
    expect(Math.min(done.receipt, done.reversal, done.close)).toBeGreaterThan(5);
  });
});

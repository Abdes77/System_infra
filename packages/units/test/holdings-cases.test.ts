// @vitest-environment node
// One case by name for each rule and decision of the holdings. No function may change its input, so every
// list and object given to one is frozen.
import { describe, expect, it } from 'vitest';
import {
  applyHolding,
  arrivalOf,
  callOffOrder,
  comingIn,
  daysHeld,
  type Holder,
  holderAt,
  holderOf,
  holdingFor,
  holdingsOn,
  inStock,
  inStockSince,
  lastOwnHolding,
  onItsWay,
  orderRefusal,
  stateAfterHolder,
  type UnitHolding,
  UnitRefusal,
  type UnitSalePeriod,
  undoSale,
} from '../src/index.ts';

function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

const ANNA = { typeId: 'person', id: 'anna' };
const BEN = { typeId: 'person', id: 'ben' };
const day = (n: number) => `2026-03-${String(n).padStart(2, '0')}`;
const own = (legalEntityId = 'e1'): Holder => ({ kind: 'own', party: null, legalEntityId });
const customer = (party = ANNA): Holder => ({ kind: 'customer', party, legalEntityId: 'e1' });
const stored: Holder = { kind: 'stored', party: ANNA, legalEntityId: 'e1' };

function holding(
  id: string,
  holder: Holder,
  from: string,
  to: string | null = null,
  receivedOn: string | null = from,
): UnitHolding {
  return { id, unitId: 'u', ...holder, from, to, receivedOn, undone: false };
}

function sale(id: string, holdingId: string, more: Partial<UnitSalePeriod> = {}): UnitSalePeriod {
  return {
    id,
    unitId: 'u',
    holdingId,
    from: day(1),
    to: day(5),
    endReason: 'sold',
    internal: false,
    undone: false,
    soldOn: day(5),
    ...more,
  };
}

/** `applyHolding` on frozen input, for a change that has to be taken. */
function change(
  periods: UnitHolding[],
  onDate: string,
  to: Holder | null,
  id = 'new',
  receivedOn: string | null = null,
) {
  const got = applyHolding(
    frozen(periods),
    frozen({ onDate, to: to && { ...to, id, unitId: 'u', receivedOn } }),
  );
  if (!got.ok) throw new Error(got.reason);
  return got;
}

const refused = (periods: UnitHolding[], onDate: string, to: Holder | null) =>
  applyHolding(frozen(periods), {
    onDate,
    to: to && { ...to, id: 'new', unitId: 'u', receivedOn: null },
  });

function callOff(periods: UnitHolding[], onDate: string, hasCosts: boolean) {
  const got = callOffOrder(frozen(periods), frozen({ onDate, hasCosts, newId: 'again' }));
  if (!got.ok) throw new Error(got.reason);
  return got;
}

function undo(holdings: UnitHolding[], sales: UnitSalePeriod[], id: string) {
  const got = undoSale(frozen(holdings), frozen(sales), id);
  if (!got.ok) throw new Error(got.reason);
  return got;
}

const reasonOf = (holdings: UnitHolding[], sales: UnitSalePeriod[], id: string) => {
  const got = undoSale(frozen(holdings), frozen(sales), id);
  return got.ok ? 'ok' : got.reason;
};

const short = (periods: UnitHolding[]) =>
  periods.map((p) => `${p.id} ${p.from}..${p.to ?? ''}${p.undone ? ' undone' : ''}`);

describe('a change of hands', () => {
  it('opens the first holding, with no party for our own', () => {
    const got = change([], day(1), { ...own(), party: ANNA }, 'a');
    expect(got).toMatchObject({ opened: 'a', closed: null });
    expect(got.periods).toEqual([holding('a', own(), day(1), null, null)]);
  });

  it('ends one and begins the next on the same day', () => {
    const got = change([holding('a', own(), day(1))], day(5), customer(), 'b');
    expect(got).toMatchObject({ opened: 'b', closed: 'a' });
    expect(short(got.periods)).toEqual(['a 2026-03-01..2026-03-05', 'b 2026-03-05..']);
  });

  it('only closes for nobody, and does nothing when nothing is open', () => {
    const closed = change([holding('a', own(), day(1))], day(5), null);
    expect(closed).toMatchObject({ opened: null, closed: 'a' });
    expect(change(closed.periods, day(9), null)).toEqual({
      ok: true,
      periods: closed.periods,
      opened: null,
      closed: null,
    });
  });

  it('takes the same id under another type for another holder', () => {
    const other = customer({ typeId: 'company_record', id: ANNA.id });
    const got = change([holding('a', customer(), day(1))], day(5), other, 'b');
    expect(got).toMatchObject({ opened: 'b', closed: 'a' });
  });

  it('opens a new holding for a named party after one without a party', () => {
    const nobody = holding('a', { kind: 'customer', party: null, legalEntityId: 'e1' }, day(1));
    expect(change([nobody], day(5), customer(), 'b')).toMatchObject({ opened: 'b', closed: 'a' });
  });

  it('allows a gap', () => {
    const periods = [holding('a', own(), day(1), day(5))];
    expect(short(change(periods, day(9), own(), 'b').periods)).toEqual([
      'a 2026-03-01..2026-03-05',
      'b 2026-03-09..',
    ]);
  });

  it('refuses a day before the last holding began, and one before it ended', () => {
    const periods = [holding('a', own(), day(5), day(9))];
    expect(refused(periods, day(4), customer())).toEqual({ ok: false, reason: 'day_before_last' });
    expect(refused(periods, day(8), customer())).toEqual({ ok: false, reason: 'holding_overlap' });
    expect(refused(periods, day(8), null)).toEqual({ ok: false, reason: 'holding_overlap' });
    expect(refused(periods, day(9), customer()).ok).toBe(true);
  });

  it.each([
    ['our own', own(), { ...own(), party: ANNA }],
    ['a customer', customer(), customer()],
  ])('changes nothing for the same holder still open: %s', (_name, held, asked) => {
    const periods = [holding('a', held, day(1))];
    expect(change(periods, day(5), asked)).toEqual({
      ok: true,
      periods,
      opened: null,
      closed: null,
    });
    expect(refused(periods, '2026-02-01', asked)).toEqual({ ok: false, reason: 'day_before_last' });
  });

  it.each([
    ['another kind', stored],
    ['another party', customer(BEN)],
    ['another legal entity', { ...customer(), legalEntityId: 'e2' }],
  ])('takes %s as another holder', (_name, asked) => {
    expect(change([holding('a', customer(), day(1))], day(5), asked).opened).toBe('new');
  });

  it('closes our open holding and opens one of the same holder on the same day', () => {
    const closed = change([holding('a', own(), day(1))], day(5), null);
    const again = change(closed.periods, day(5), own(), 'b');
    expect(short(again.periods)).toEqual(['a 2026-03-01..2026-03-05', 'b 2026-03-05..']);
    // That order, which has no day of receipt, called off: nobody was before it who is not ours.
    expect(short(callOff(again.periods, day(6), false).periods)).toEqual([
      'a 2026-03-01..2026-03-05',
      'b 2026-03-05..2026-03-06',
    ]);
  });

  it('keeps an undone holding and counts it for nothing', () => {
    const periods = [
      holding('a', own(), day(1)),
      { ...holding('b', customer(), day(9)), undone: true },
    ];
    expect(short(change(periods, day(5), stored, 'c').periods)).toEqual([
      'a 2026-03-01..2026-03-05',
      'b 2026-03-09.. undone',
      'c 2026-03-05..',
    ]);
    expect(holderAt(frozen(periods), day(10))?.id).toBe('a');
    expect(holdingsOn(periods, day(10)).map((p) => p.id)).toEqual(['a']);
    expect(holderOf(periods[1] as UnitHolding)).toEqual({ kind: 'unknown' });
    expect(daysHeld(periods[1] as UnitHolding, day(20))).toBe(0);
  });
});

describe('whose it was on a day', () => {
  // Accepted and handed on within one day, then a gap.
  const periods = frozen([
    holding('a', own(), day(1), day(5)),
    holding('b', stored, day(5), day(5)),
    holding('c', customer(), day(5), day(8)),
    holding('d', own(), day(12)),
  ]);

  it.each([
    [day(1), 'a', ['a']],
    [day(5), 'c', ['a', 'b', 'c']],
    [day(8), 'c', ['c']],
    [day(10), null, []],
    [day(30), 'd', ['d']],
    ['2026-02-28', null, []],
  ])('%s', (on, at, held) => {
    expect(holderAt(periods, on)?.id ?? null).toBe(at);
    expect(holdingsOn(periods, on).map((p) => p.id)).toEqual(held);
  });

  it('names the holder', () => {
    expect(holderOf(periods[0] as UnitHolding)).toEqual({ kind: 'own' });
    const theirs = { kind: 'other', ownerTypeId: 'person', ownerId: 'anna' };
    for (const held of [customer(), stored, { ...customer(), kind: 'consigned' as const }]) {
      expect(holderOf(holding('x', held, day(1)))).toEqual(theirs);
    }
    const { party: _party, ...hidden } = holding('x', customer(), day(1));
    for (const none of [null, hidden, { ...hidden, party: null }]) {
      expect(holderOf(none)).toEqual({ kind: 'unknown' });
    }
  });
});

describe('to which holding a cost belongs', () => {
  const periods = frozen([
    holding('a', own(), day(3), day(8)),
    holding('b', customer(), day(8), day(12)),
    holding('c', { kind: 'consigned', party: ANNA, legalEntityId: 'e2' }, day(15), day(20)),
    holding('d', customer(), day(20)),
  ]);
  const code = (run: () => unknown) => {
    try {
      run();
      return 'ok';
    } catch (error) {
      return error instanceof UnitRefusal ? error.code : 'other';
    }
  };

  it.each([
    ['a bill older than the first holding', day(1), 'a'],
    ['one of the day it was ours', day(5), 'a'],
    ['one dated while the buyer holds the unit', day(10), 'a'],
    ['one between two holdings', day(13), 'a'],
    ['one of the second time', day(16), 'c'],
    ['a late one', day(25), 'c'],
  ])('%s', (_name, on, id) => {
    expect(holdingFor(periods, on).id).toBe(id);
  });

  it('takes the named one of ours, and refuses any other', () => {
    expect(holdingFor(periods, day(1), 'c').id).toBe('c');
    expect(code(() => holdingFor(periods, day(10), 'b'))).toBe('holding_unknown');
    expect(code(() => holdingFor(periods, day(10), 'zz'))).toBe('holding_unknown');
    const undone = [{ ...(periods[0] as UnitHolding), undone: true }];
    expect(code(() => holdingFor(undone, day(10), 'a'))).toBe('holding_unknown');
    expect(code(() => holdingFor(undone, day(10)))).toBe('holding_unknown');
    expect(code(() => holdingFor([], day(10)))).toBe('holding_unknown');
  });

  it('takes the holding of the day for a unit that was never ours', () => {
    const theirs = [holding('b', customer(), day(8), day(12)), holding('d', stored, day(15))];
    expect(holdingFor(theirs, day(1)).id).toBe('b');
    expect(holdingFor(theirs, day(13)).id).toBe('b');
    expect(holdingFor(theirs, day(16)).id).toBe('d');
    expect(holdingFor(theirs, day(16), 'b').id).toBe('b');
  });

  it('finds the last of ours, of one legal entity too', () => {
    expect(lastOwnHolding(periods)?.id).toBe('c');
    expect(lastOwnHolding(periods, { legalEntityId: 'e1' })?.id).toBe('a');
    expect(lastOwnHolding(periods, { legalEntityId: 'e3' })).toBeNull();
    expect(lastOwnHolding([])).toBeNull();
  });
});

describe('in stock, on its way, days held', () => {
  it('is in stock when it is our own and here', () => {
    expect(inStock({ holding: 'own', receivedOn: day(1) })).toBe(true);
    expect(inStock({ holding: 'own', receivedOn: null })).toBe(false);
    expect(inStock({ holding: 'consigned', receivedOn: day(1) })).toBe(false);
  });

  it('is in stock since the later of the two days', () => {
    const since = (acquiredOn: string | null, receivedOn: string | null) =>
      inStockSince(frozen({ holding: 'own' as const, acquiredOn, receivedOn }));
    expect(since(day(1), day(4))).toBe(day(4));
    expect(since(day(6), day(2))).toBe(day(6));
    expect(since(null, day(2))).toBe(day(2));
    expect(since(day(1), null)).toBeNull();
    expect(inStockSince({ holding: 'stored', acquiredOn: day(1), receivedOn: day(1) })).toBeNull();
  });

  it('is on its way when it is our own, not here and not handed over', () => {
    const way = { holding: 'own' as const, receivedOn: null, state: 'sold' as const };
    expect(onItsWay(way)).toBe(true);
    expect(onItsWay({ ...way, state: 'delivered' })).toBe(false);
    expect(onItsWay({ ...way, receivedOn: day(1) })).toBe(false);
    expect(onItsWay({ ...way, holding: 'customer' })).toBe(false);
    expect(onItsWay({ ...way, holding: 'consigned' })).toBe(false);
  });

  it('counts days from the later of the first day and the holding’s own day of receipt', () => {
    expect(daysHeld(holding('a', own(), day(1), day(11), day(4)))).toBe(7);
    expect(daysHeld(holding('a', own(), day(6), day(11), day(2)))).toBe(5);
    expect(daysHeld(holding('a', own(), day(3), day(3)))).toBe(0);
    expect(daysHeld(holding('a', own(), day(1), day(11), null))).toBe(0);
    expect(daysHeld(holding('a', own(), day(1), day(11), day(20)))).toBe(0);
    const open = frozen(holding('a', own(), day(1)));
    expect(daysHeld(open)).toBeNull();
    expect(daysHeld(open, day(11))).toBe(10);
    expect(daysHeld(holding('a', own(), day(1), day(5)), day(11))).toBe(4);
  });
});

describe('an order called off', () => {
  const ordered = (owner: Holder, ownerEnd = day(5)) => [
    holding('a', owner, day(1), ownerEnd),
    holding('b', own(), day(5), null, null),
  ];

  it.each([
    ['a customer', customer()],
    ['stored goods', stored],
  ])('without costs gives %s the unit again, as if never ordered', (_name, owner) => {
    const got = callOff(ordered(owner), day(9), false);
    expect(got).toMatchObject({ opened: 'a', closed: 'b' });
    expect(short(got.periods)).toEqual(['a 2026-03-01..', 'b 2026-03-05.. undone']);
  });

  it('with costs ends ours and begins a new holding of the customer, who does not have it here', () => {
    const got = callOff(ordered(customer()), day(9), true);
    expect(got).toMatchObject({ opened: 'again', closed: 'b' });
    expect(short(got.periods)).toEqual([
      'a 2026-03-01..2026-03-05',
      'b 2026-03-05..2026-03-09',
      'again 2026-03-09..',
    ]);
    expect(got.periods[2]).toEqual(holding('again', customer(), day(9), null, null));
  });

  it.each([true, false])('without a customer before only ends ours (costs: %s)', (hasCosts) => {
    const alone = [holding('b', own(), day(5), null, null)];
    const got = callOff(alone, day(9), hasCosts);
    expect(got).toMatchObject({ opened: null, closed: 'b' });
    expect(short(got.periods)).toEqual(['b 2026-03-05..2026-03-09']);
    // A customer whose holding ended earlier does not get it back.
    expect(callOff(ordered(customer(), day(3)), day(9), hasCosts).opened).toBeNull();
    // Nor does an earlier holding of ours.
    expect(callOff(ordered(own('e2')), day(9), hasCosts).opened).toBeNull();
  });

  it.each([
    ['it is here', [holding('a', own(), day(1))]],
    ['it is not ours', [holding('a', customer(), day(1), null, null)]],
    ['ours has ended', [holding('a', own(), day(1), day(5), null)]],
    ['there is nothing', []],
  ])('is refused when %s', (_name, periods) => {
    expect(callOffOrder(frozen(periods), { onDate: day(9), hasCosts: false, newId: 'n' })).toEqual({
      ok: false,
      reason: 'not_on_its_way',
    });
  });

  it('finds the owner of a unit that was passed on before it came', () => {
    const passed = [
      holding('a', customer(), day(1), day(5)),
      holding('b', own(), day(5), day(7), null),
      holding('c', own('e2'), day(7), null, null),
    ];
    const got = callOff(passed, day(9), false);
    expect(got).toMatchObject({ opened: 'again', closed: 'c' });
    expect(short(got.periods)).toEqual([
      'a 2026-03-01..2026-03-05',
      'b 2026-03-05..2026-03-07',
      'c 2026-03-07..2026-03-09',
      'again 2026-03-09..',
    ]);
    expect(got.periods[3]).toEqual(holding('again', customer(), day(9), null, null));
    // Not across a gap, nor across one of ours that had the unit here.
    const gap = [passed[0], holding('b', own(), day(5), day(6), null), passed[2]] as UnitHolding[];
    expect(callOff(gap, day(9), false).opened).toBeNull();
    const here = [passed[0], holding('b', own(), day(5), day(7)), passed[2]] as UnitHolding[];
    expect(callOff(here, day(9), false).opened).toBeNull();
  });

  it('is refused before the day ours began', () => {
    expect(
      callOffOrder(ordered(customer()), { onDate: day(4), hasCosts: false, newId: 'n' }),
    ).toEqual({ ok: false, reason: 'day_before_last' });
  });

  it('lets the sale before it be undone, when it was called off without costs', () => {
    // Sold to Anna, ordered back from her, the order called off.
    const bought = [
      holding('a', own(), day(1), day(3)),
      holding('b', customer(), day(3), day(6)),
      holding('c', own(), day(6), null, null),
    ];
    const off = callOff(bought, day(8), false);
    const got = undo(off.periods, [sale('s', 'a')], 's');
    expect(got.holdingId).toBe('a');
    expect(short(got.holdings)).toEqual([
      'a 2026-03-01..',
      'b 2026-03-03.. undone',
      'c 2026-03-06.. undone',
    ]);
    // With costs the order stays as a holding of ours, and the sale before it is not the last any more.
    expect(reasonOf(callOff(bought, day(8), true).periods, [sale('s', 'a')], 's')).toBe(
      'sale_not_last',
    );
  });
});

describe('a sale undone', () => {
  const sold = [holding('a', own(), day(1), day(5), day(2)), holding('b', customer(), day(5))];

  it('marks the sale and the buyer undone and opens ours again with its first day of receipt', () => {
    const got = undo(sold, [sale('s', 'a')], 's');
    expect(got.holdingId).toBe('a');
    expect(short(got.holdings)).toEqual(['a 2026-03-01..', 'b 2026-03-05.. undone']);
    expect(got.holdings[0]?.receivedOn).toBe(day(2));
    expect(got.sales).toEqual([sale('s', 'a', { undone: true })]);
  });

  it('before it was handed over, without a changed holder', () => {
    const open = [holding('a', own(), day(1))];
    expect(undo(open, [sale('s', 'a')], 's').holdings).toEqual(open);
    const ended = [holding('a', own(), day(1), day(5))];
    expect(short(undo(ended, [sale('s', 'a')], 's').holdings)).toEqual(['a 2026-03-01..']);
  });

  it('after the buyer stored it here', () => {
    const later = [
      holding('a', own(), day(1), day(5)),
      holding('b', customer(), day(5), day(8)),
      holding('c', stored, day(8)),
    ];
    expect(short(undo(later, [sale('s', 'a')], 's').holdings)).toEqual([
      'a 2026-03-01..',
      'b 2026-03-05..2026-03-08 undone',
      'c 2026-03-08.. undone',
    ]);
  });

  it.each([
    ['the period is unknown', sold, [sale('s', 'a')], 'zz'],
    ['it did not end in a sale', sold, [sale('s', 'a', { endReason: 'withdrawn' })], 's'],
    ['it is open', sold, [sale('s', 'a', { endReason: null, to: null })], 's'],
    ['it is undone already', sold, [sale('s', 'a', { undone: true })], 's'],
    ['a later sale of the holding was made', sold, [sale('s', 'a'), sale('t', 'a')], 's'],
    ['it was bought back', [...sold, holding('c', own(), day(9))], [sale('s', 'a')], 's'],
    [
      'somebody else has held it since',
      [...sold, holding('c', customer(BEN), day(9))],
      [sale('s', 'a')],
      's',
    ],
    ['we never held it', [holding('b', customer(), day(5))], [sale('s', 'a')], 's'],
  ])('is sale_not_last when %s', (_name, holdings, sales, id) => {
    expect(reasonOf(holdings, sales, id)).toBe('sale_not_last');
  });

  it.each([null, undefined])('does not take two later holders of party %s for one', (party) => {
    const anon = (id: string, from: number, to: string | null): UnitHolding => ({
      ...holding(id, { kind: 'customer', party: null, legalEntityId: 'e1' }, day(from), to),
      party,
    });
    const two = [holding('a', own(), day(1), day(5)), anon('b', 5, day(8)), anon('c', 8, null)];
    expect(reasonOf(two, [sale('s', 'a')], 's')).toBe('sale_not_last');
    const one = [holding('a', own(), day(1), day(5)), anon('b', 5, null)];
    expect(reasonOf(one, [sale('s', 'a')], 's')).toBe('ok');
  });

  it('does not take the same id under two types for one buyer', () => {
    const later = [
      holding('a', own(), day(1), day(5)),
      holding('b', customer(), day(5), day(8)),
      holding('c', customer({ typeId: 'other_type', id: ANNA.id }), day(8)),
    ];
    expect(reasonOf(later, [sale('s', 'a')], 's')).toBe('sale_not_last');
  });

  it('is internal_sale after a sale to a sister entity that holds the unit already', () => {
    const passed = [holding('a', own(), day(1), day(5)), holding('b', own('e2'), day(5))];
    expect(reasonOf(passed, [sale('s', 'a', { internal: true })], 's')).toBe('internal_sale');
    expect(reasonOf(passed, [sale('s', 'a', { internal: true, endReason: null })], 's')).toBe(
      'internal_sale',
    );
  });
});

describe('a unit that comes in', () => {
  const place = {
    state: 'sold' as const,
    holding: 'own' as const,
    party: null,
    legalEntityId: 'e1',
    receivedOn: day(1),
  };

  it('is the work of `back` while the sold unit is ours and here', () => {
    const undoes = own();
    expect(arrivalOf(frozen(place), frozen({ ...customer(), undoes }))).toBe('already_ours');
  });

  it('is a return with a sale to undo, also when it never left or came back before', () => {
    const asked = frozen({ ...customer(), undoes: customer() });
    expect(arrivalOf({ ...place, receivedOn: null }, asked)).toBe('return');
    expect(arrivalOf({ ...place, holding: 'customer', party: ANNA }, asked)).toBe('return');
    expect(
      arrivalOf(
        { ...place, holding: 'customer', party: ANNA },
        { ...customer(BEN), undoes: customer() },
      ),
    ).toBe('other_holder');
  });

  it('is of another holder when only the kind differs from that of the sold holding', () => {
    const undoes: Holder = { ...stored, kind: 'consigned' };
    const back = { ...place, holding: 'customer' as const, party: ANNA };
    expect(arrivalOf(frozen(back), frozen({ ...undoes, undoes }))).toBe('return');
    expect(arrivalOf(frozen(back), frozen({ ...stored, undoes }))).toBe('other_holder');
  });

  it('keeps its day of receipt unless it was empty', () => {
    expect(comingIn('expected', day(2), day(9))).toEqual({ how: 'arrival', receivedOn: day(2) });
    expect(comingIn('delivered', null, day(9))).toEqual({ how: 'return', receivedOn: day(9) });
  });

  it('is coming still when a customer’s unit that was for sale never came', () => {
    expect(stateAfterHolder('for_sale', 'customer', false)).toBe('expected');
  });

  it('is treated alike for a customer and for stored goods when ordered', () => {
    for (const kind of ['customer', 'stored'] as const) {
      const theirs = { ...place, state: 'received' as const, holding: kind, party: ANNA };
      expect(orderRefusal(frozen(theirs))).toBe('is_here');
      expect(orderRefusal({ ...theirs, receivedOn: null })).toBeNull();
    }
  });
});

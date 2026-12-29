// @vitest-environment node
// The holdings against a second calculation made day by day (test/reference-holdings.ts).
import { describe, expect, it } from 'vitest';
import {
  applyHolding,
  callOffOrder,
  daysHeld,
  type Holder,
  holderAt,
  holdingFor,
  holdingsOn,
  inStockSince,
  lastOwnHolding,
  type UnitHolding,
  UnitRefusal,
  type UnitSalePeriod,
  undoSale,
} from '../src/index.ts';
import { mulberry32 } from './random.ts';
import {
  type RefLog,
  refCallOff,
  refChange,
  refDaysHeld,
  refHoldingFor,
  refHoldings,
  refInStockSince,
  refLastOwn,
  refPaint,
  refUndoSale,
} from './reference-holdings.ts';

const CALENDAR = Array.from({ length: 90 }, (_, i) =>
  new Date(Date.UTC(2026, 0, 15 + i)).toISOString().slice(0, 10),
);
const P1 = { typeId: 'person', id: 'p1' };
const P2 = { typeId: 'person', id: 'p2' };
const own = (legalEntityId: string): Holder => ({ kind: 'own', party: null, legalEntityId });
const HOLDERS: Holder[] = [
  own('e1'),
  own('e1'),
  own('e2'),
  { kind: 'consigned', party: P1, legalEntityId: 'e1' },
  { kind: 'customer', party: P1, legalEntityId: 'e1' },
  { kind: 'customer', party: P2, legalEntityId: 'e1' },
  { kind: 'stored', party: P1, legalEntityId: 'e1' },
];

/** How often each thing happened, so that the histories are known to reach it. */
const seen = new Map<string, number>();
const note = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1);
let histories = 0;

const flat = (h: {
  id: string;
  kind: string;
  party?: { id: string } | null;
  legalEntityId: string;
  from: string;
  to: string | null;
  receivedOn: string | null;
}) => `${h.id} ${h.kind} ${h.party?.id} ${h.legalEntityId} ${h.from} ${h.to} ${h.receivedOn}`;
const ids = (list: readonly { id: string }[]) => list.map((h) => h.id).join();

function history(random: () => number, differences: string[]): void {
  const below = (n: number) => Math.floor(random() * n);
  const pick = <T>(list: readonly T[]) => list[below(list.length)] as T;
  let periods: UnitHolding[] = [];
  let sales: UnitSalePeriod[] = [];
  let log: RefLog = [];
  let now = below(10);
  let next = 0;
  const done: string[] = [];
  const differ = (what: string, got: unknown, want: unknown) => {
    if (got !== want) differences.push(`${done.join('; ')}: ${what} ${got} / ${want}`);
  };
  const sameList = () => {
    differ(
      'holdings',
      periods
        .filter((p) => !p.undone)
        .map(flat)
        .join('|'),
      refHoldings(log).map(flat).join('|'),
    );
  };
  // Mostly on or after today, sometimes before, so that both refusals come.
  const someDay = () => {
    now = Math.min(89, now + pick([0, 0, 0, 1, 3, 7, 12]));
    return CALENDAR[random() < 0.08 ? Math.max(0, now - 1 - below(8)) : now] as string;
  };
  const change = (day: string, holder: Holder | null) => {
    next += 1;
    const receivedOn = random() < 0.5 ? null : (CALENDAR[Math.max(0, now - below(4))] as string);
    const to = holder && { ...holder, id: `h${next}`, receivedOn };
    done.push(
      `${day} ${holder ? `${holder.kind} ${holder.party?.id} ${holder.legalEntityId}` : '-'}`,
    );
    const got = applyHolding(periods, { onDate: day, to: to && { ...to, unitId: 'u' } });
    const want = refChange(log, day, to);
    differ('applyHolding', got.ok ? 'ok' : got.reason, typeof want === 'string' ? want : 'ok');
    if (typeof want === 'string') note(want);
    if (!got.ok || typeof want === 'string') return;
    const before = refHoldings(log).find((h) => h.to === null)?.id ?? null;
    const after = refHoldings(want).find((h) => h.to === null)?.id ?? null;
    differ('opened', got.opened, after === before ? null : after);
    differ('closed', got.closed, after === before ? null : before);
    periods = got.periods;
    log = want;
    sameList();
  };
  const sell = () => {
    const mine = lastOwnHolding(periods);
    if (!mine) return;
    next += 1;
    const sold = random() < 0.85;
    const internal = sold && random() < 0.15;
    sales = [
      ...sales,
      {
        id: `s${next}`,
        unitId: 'u',
        holdingId: mine.id,
        from: mine.from,
        to: CALENDAR[now] as string,
        endReason: sold ? 'sold' : 'withdrawn',
        internal,
        undone: false,
        soldOn: sold ? (CALENDAR[now] as string) : null,
      },
    ];
    log = [...log, { t: 'sale', id: `s${next}`, holdingId: mine.id, sold, internal }];
    done.push(`sale s${next}${internal ? ' internal' : ''}${sold ? '' : ' withdrawn'}`);
    if (internal) change(someDay(), own(mine.legalEntityId === 'e1' ? 'e2' : 'e1'));
    else if (random() < 0.7) change(someDay(), pick(HOLDERS.slice(4)));
  };
  const undo = () => {
    const id =
      sales.length && random() < 0.95 ? (sales.at(-1) as UnitSalePeriod).id : pick(sales)?.id;
    if (id === undefined) return;
    done.push(`undo ${id}`);
    const got = undoSale(periods, sales, id);
    const want = refUndoSale(log, id);
    differ('undoSale', got.ok ? 'ok' : got.reason, typeof want === 'string' ? want : 'ok');
    if (typeof want === 'string') note(`undo ${want}`);
    if (!got.ok || typeof want === 'string') return;
    note('sale undone');
    differ('holdingId', got.holdingId, refLastOwn(want));
    differ('undone period', got.sales.find((s) => s.id === id)?.undone, true);
    differ('periods kept', ids(got.holdings), ids(periods));
    periods = got.holdings;
    sales = got.sales;
    log = want;
    sameList();
  };
  const callOff = () => {
    next += 1;
    const day = someDay();
    const hasCosts = random() < 0.4;
    done.push(`call off ${day}${hasCosts ? ' with costs' : ''}`);
    const got = callOffOrder(periods, { onDate: day, hasCosts, newId: `h${next}` });
    const want = refCallOff(log, day, hasCosts, `h${next}`);
    differ('callOffOrder', got.ok ? 'ok' : got.reason, typeof want === 'string' ? want : 'ok');
    if (typeof want === 'string') note(`call off ${want}`);
    if (!got.ok || typeof want === 'string') return;
    note(hasCosts ? 'called off with costs' : 'called off without costs');
    if (got.opened !== null) note('the owner before has it again');
    const before = refHoldings(log).find((h) => h.to === null)?.id ?? null;
    const after = refHoldings(want).find((h) => h.to === null)?.id ?? null;
    differ('opened', got.opened, after);
    differ('closed', got.closed, before);
    periods = got.periods;
    log = want;
    sameList();
  };

  const changes = 1 + below(8);
  for (let i = 0; i < changes; i += 1) {
    const what = below(20);
    if (what < 8) change(someDay(), pick(HOLDERS));
    else if (what < 9) change(someDay(), null);
    else if (what < 11) {
      // The same holder closed and opened again on one day, as when it is ordered again.
      const open = periods.findLast((p) => !p.undone && p.to === null);
      if (!open) change(someDay(), own('e1'));
      else {
        const day = someDay();
        change(day, null);
        change(day, {
          kind: open.kind,
          party: open.party ?? null,
          legalEntityId: open.legalEntityId,
        });
      }
    } else if (what < 14) sell();
    else if (what < 17) undo();
    else callOff();
  }

  // The questions, asked of the history as it ended.
  const painted = refPaint(log, CALENDAR);
  for (let i = 0; i < 3; i += 1) {
    const at = below(90);
    const day = CALENDAR[at] as string;
    const on = painted[at] as string[];
    differ(`holderAt ${day}`, holderAt(periods, day)?.id ?? null, on.at(-1) ?? null);
    differ(`holdingsOn ${day}`, ids(holdingsOn(periods, day)), on.join());
    const id = random() < 0.3 ? `h${1 + below(next + 1)}` : undefined;
    let found: string | null = null;
    try {
      found = holdingFor(periods, day, id).id;
    } catch (error) {
      if (!(error instanceof UnitRefusal && error.code === 'holding_unknown')) throw error;
    }
    differ(`holdingFor ${day} ${id}`, found, refHoldingFor(log, CALENDAR, day, id));
  }
  for (const entity of [undefined, 'e1', 'e2']) {
    differ(
      `lastOwnHolding ${entity}`,
      lastOwnHolding(periods, { legalEntityId: entity })?.id ?? null,
      refLastOwn(log, entity),
    );
  }
  for (const holding of periods) {
    const until = random() < 0.5 ? undefined : (CALENDAR[below(90)] as string);
    differ(
      `daysHeld ${holding.id} ${until}`,
      daysHeld(holding, until),
      refDaysHeld(log, CALENDAR, holding.id, until),
    );
  }
  const kind = periods.findLast((p) => !p.undone && p.to === null)?.kind ?? 'none';
  const acquiredOn = lastOwnHolding(periods)?.from ?? null;
  const receivedOn = random() < 0.3 ? null : (CALENDAR[below(90)] as string);
  differ(
    'inStockSince',
    inStockSince({ holding: kind, acquiredOn, receivedOn }),
    refInStockSince(CALENDAR, kind, acquiredOn, receivedOn),
  );
}

describe('TIP9-K1 holdings: 50,000 generated histories', () => {
  it.each(Array.from({ length: 50 }, (_, i) => i + 1))('block of seed %i', (seed) => {
    const random = mulberry32(seed);
    const differences: string[] = [];
    for (let i = 0; i < 1000; i += 1) {
      history(random, differences);
      histories += 1;
    }
    expect([differences.length, differences.slice(0, 3)]).toEqual([0, []]);
  });

  it('counted 50,000', () => {
    expect(histories).toBe(50_000);
    const reached = [
      'day_before_last',
      'holding_overlap',
      'sale undone',
      'undo sale_not_last',
      'undo internal_sale',
      'call off not_on_its_way',
      'called off with costs',
      'called off without costs',
      'the owner before has it again',
    ];
    expect(reached.filter((what) => (seen.get(what) ?? 0) < 100)).toEqual([]);
  });
});

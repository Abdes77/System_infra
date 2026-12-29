// Registers the properties of the money model: 2,000 random histories of up to 60 events over three
// months for each. `money-properties.test.ts` (happy-dom) and `money-properties.node.test.ts` (node)
// both call it. The amounts a row is compared with are counted here from the events alone, and the
// bounds and sums are worked out here: nothing but the three public functions comes from `money.ts`.
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyShare, guardView, shareStep } from '../src/money.ts';
import type { GrantFacts, ShareEvent, ShareRefusal, ShareState } from '../src/types.ts';

const SEED = 39_109;
const RUNS = 2_000;
const MONTHS = ['2026-01', '2026-02', '2026-03'] as const;

type Month = (typeof MONTHS)[number];
type Days = Record<string, number>;
type Rows = Partial<Record<Month, ShareState>>;
/** What the accepted events of one row add up to. */
interface Ledger {
  holds: Map<string, { minor: number; state: string }>;
  bookedMinor: number;
}
interface Command {
  month: Month;
  event: ShareEvent;
}
interface History {
  /** The paid days at the start: a month can be paid before it has a row. */
  days: Days;
  commands: Command[];
}
interface Moment {
  event: ShareEvent;
  refused: ShareRefusal | null;
  before: ShareState;
  after: ShareState;
  /** All rows before and after the event, and the paid days of the three months. */
  rowsBefore: ShareState[];
  rows: ShareState[];
  days: Days;
  ledger: { reserved: number; charged: number; booked: number; holds: string[] };
  /** Over all rows, from the events. */
  allCharged: number;
  allBooked: number;
}

// ---------- the histories ----------

const amount = fc.oneof(
  { weight: 30, arbitrary: fc.integer({ min: 0, max: 900 }) },
  { weight: 1, arbitrary: fc.constantFrom(-1, 0.5, Number.NaN, 2 ** 53) },
);
const figure = (max: number) =>
  fc.oneof(
    { weight: 12, arbitrary: fc.integer({ min: 0, max }) },
    { weight: 1, arbitrary: fc.constant(null) },
  );
// Sent with the month's own paid days (0 stays 0) and with what the other rows keep open.
const facts: fc.Arbitrary<GrantFacts> = fc.record({
  paidDays: fc.constantFrom(0, 1, 1, 1, 1, 1),
  budgetMinor: fc.integer({ min: 500, max: 2000 }),
  ceilingMinor: fc.option(fc.integer({ min: 500, max: 2000 })),
  accountsMinor: figure(500),
  receivedMinor: fc.integer({ min: -100, max: 2500 }),
  committedMinor: figure(500),
  othersOpenMinor: fc.constant(0),
});
const approachId = fc.constantFrom('a', 'b', 'c', 'd', 'e');
const type = <T extends ShareEvent['type']>(...names: T[]) => fc.constantFrom(...names);
const paid = (minor: fc.Arbitrary<number>, ...days: number[]) =>
  fc.record({
    type: type('paid'),
    paidDays: fc.constantFrom(...days),
    plannedMinor: minor,
    wantedMinor: minor,
  });
const price = fc.integer({ min: 0, max: 60 });
const often = (weight: number, arbitrary: fc.Arbitrary<ShareEvent>) => ({ weight, arbitrary });
const event: fc.Arbitrary<ShareEvent> = fc.oneof(
  often(4, paid(amount, 0, 14, 31)),
  often(6, fc.record({ type: type('plan', 'month_turned'), plannedMinor: amount })),
  often(8, fc.record({ type: type('want'), wantedMinor: amount })),
  often(24, fc.record({ type: type('grant'), facts })),
  often(32, fc.record({ type: type('hold'), approachId, priceMinor: price, paidDays: fc.nat(0) })),
  often(30, fc.record({ type: type('charge'), approachId })),
  often(16, fc.record({ type: type('release', 'lose'), approachId })),
  often(24, fc.record({ type: type('book'), minor: fc.nat(30) })),
  often(12, fc.record({ type: type('funds_fell', 'budget_fell', 'ceiling_fell'), facts })),
  often(1, fc.record({ type: type('stop', 'close') })),
);
const mostlyJanuary = fc.constantFrom(...MONTHS, MONTHS[0], MONTHS[0], MONTHS[1]);
/** January's money comes first, February's perhaps, and a grant; then anything, mostly there. */
const history: fc.Arbitrary<History> = fc.record({
  days: fc.record({
    '2026-01': fc.constant(31),
    '2026-02': fc.constantFrom(0, 28),
    '2026-03': fc.constantFrom(0, 31),
  }),
  commands: fc
    .tuple(
      paid(fc.integer({ min: 100, max: 600 }), 31),
      fc.option(paid(fc.integer({ min: 100, max: 600 }), 28)),
      fc.record({ type: type('grant'), facts }),
      fc.array(fc.record({ month: mostlyJanuary, event }), { maxLength: 57, size: 'max' }),
    )
    .map(([january, february, grant, rest]) => [
      { month: MONTHS[0], event: january },
      ...(february ? [{ month: MONTHS[1], event: february }] : []),
      { month: MONTHS[0], event: grant },
      ...rest,
    ]),
});

// ---------- counted here, not by the model ----------

const usedOf = (row: ShareState) => row.reservedMinor + row.chargedMinor;
const roomOf = (row: ShareState) => row.grantedMinor - usedOf(row);
const total = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0);
const heldAs = (ledger: Ledger, state: string) =>
  total([...ledger.holds.values()].filter((h) => h.state === state).map((h) => h.minor));

/** The wish of the row with the latest month, whatever its phase. */
const newestOf = (rows: readonly ShareState[]) =>
  [...rows].sort((a, b) => (a.month < b.month ? 1 : -1))[0]?.wantedMinor ?? 0;

/** What these months claim: the highest wish, a month without a row by the newest one. */
function claimedOf(rows: readonly ShareState[], months: readonly string[]): number {
  const wishes = months.map((month) => {
    const row = rows.find((one) => one.month === month);
    return row ? (row.phase === 'closed' ? 0 : row.wantedMinor) : newestOf(rows);
  });
  return Math.max(0, ...wishes);
}

/** What the rows keep open, by design 4.3; months without a row count the newest wish. */
function openOf(rows: readonly ShareState[], days: Days): number {
  const known = rows.map((row) => row.month);
  const absent = Object.keys(days).filter((m) => (days[m] ?? 0) > 0 && !known.includes(m));
  const kept = rows
    .filter((row) => row.phase !== 'closed')
    .map((row) => ((days[row.month] ?? 0) > 0 ? row.plannedMinor : usedOf(row)) - row.bookedMinor);
  return total(kept) + absent.length * newestOf(rows);
}

/** The smaller of the two bounds of design 4.3; NaN when a figure is not known. */
function boundOf(row: ShareState, f: GrantFacts): number {
  if (f.accountsMinor === null || f.committedMinor === null) return Number.NaN;
  const limit = f.ceilingMinor === null ? f.budgetMinor : Math.min(f.budgetMinor, f.ceilingMinor);
  const money = f.receivedMinor + row.bookedMinor - f.othersOpenMinor - f.committedMinor;
  return Math.min(limit - f.accountsMinor, money);
}

/** What an accepted event means for the row's own ledger. */
function count(ledger: Ledger, sent: ShareEvent): void {
  if (sent.type === 'book') ledger.bookedMinor += sent.minor;
  if (!('approachId' in sent)) return;
  const known = ledger.holds.get(sent.approachId);
  if (sent.type === 'hold') {
    if (known?.state === 'reserved') return;
    must(known === undefined || known.state === 'released', 'held again after its end');
    ledger.holds.set(sent.approachId, { minor: sent.priceMinor, state: 'reserved' });
    return;
  }
  const end = { charge: 'charged', release: 'released', lose: 'lost' }[sent.type];
  if (known?.state === end) return;
  must(known?.state === 'reserved', `${sent.type} of what is not held`);
  if (known) known.state = end;
}

function must(holds: boolean, what: string): asserts holds {
  if (!holds) throw new Error(what);
}

const freeze = (row: ShareState): ShareState => {
  for (const hold of row.holds) Object.freeze(hold);
  Object.freeze(row.holds);
  return Object.freeze(row);
};

/** Plays a history as the caller would, then ends every month: holds end, all is closed and booked. */
function play({ days: atStart, commands }: History): Moment[] {
  const rows: Rows = {};
  const ledgers = new Map<Month, Ledger>();
  let days = atStart;
  const moments: Moment[] = [];
  const all = () => MONTHS.flatMap((month) => rows[month] ?? []);

  const send = (month: Month, asked: ShareEvent) => {
    const before = rows[month] ?? freeze(emptyShare(month));
    rows[month] = before;
    const ledger = ledgers.get(month) ?? { holds: new Map(), bookedMinor: 0 };
    ledgers.set(month, ledger);
    const rowsBefore = all();
    let sent = asked;
    // `paid` without days stands for money that went back: the month is unpaid again.
    if (asked.type === 'paid') days = { ...days, [month]: asked.paidDays };
    const paidDays = days[month] ?? 0;
    if (asked.type === 'hold') sent = { ...asked, paidDays };
    if ('facts' in asked) {
      const paid = asked.facts.paidDays === 0 ? 0 : paidDays;
      const { [month]: _own, ...others } = days;
      const othersOpenMinor = openOf(
        rowsBefore.filter((row) => row.month !== month),
        others,
      );
      sent = { ...asked, facts: { ...asked.facts, paidDays: paid, othersOpenMinor } };
    }
    const { state, refused } = shareStep(before, sent);
    rows[month] = freeze(state);
    if (!refused) count(ledger, sent);
    const sums = [...ledgers.values()];
    moments.push({
      ...{ event: sent, refused, before, after: state, rowsBefore, rows: all(), days },
      ledger: {
        reserved: heldAs(ledger, 'reserved'),
        charged: heldAs(ledger, 'charged'),
        booked: ledger.bookedMinor,
        holds: [...ledger.holds].map(([id, h]) => `${id} ${h.minor} ${h.state}`).sort(),
      },
      allCharged: total(sums.map((l) => heldAs(l, 'charged'))),
      allBooked: total(sums.map((l) => l.bookedMinor)),
    });
  };

  for (const { month, event: asked } of commands) send(month, asked);
  for (const [month, ledger] of ledgers) {
    send(month, { type: 'close' });
    for (const [id, hold] of [...ledger.holds]) {
      if (hold.state !== 'reserved') continue;
      const end = (['charge', 'release', 'lose'] as const)[hold.minor % 3] ?? 'charge';
      send(month, { type: end, approachId: id });
    }
    send(month, { type: 'book', minor: heldAs(ledger, 'charged') - ledger.bookedMinor });
  }
  return moments;
}

// ---------- the properties ----------

/** What must hold at every moment of every history. */
const AT_EVERY_MOMENT: Record<string, (now: Moment) => void> = {
  'the amounts are those of the events, in their order': ({ after: row, ledger }) => {
    const { plannedMinor: P, wantedMinor: W, grantedMinor: G } = row;
    const [R, C, B] = [row.reservedMinor, row.chargedMinor, row.bookedMinor];
    must(
      [P, W, G, R, C, B].every((n) => Number.isSafeInteger(n) && n >= 0),
      'no amount',
    );
    must(R === ledger.reserved && C === ledger.charged && B === ledger.booked, 'not the events');
    const holds = row.holds.map((h) => `${h.approachId} ${h.minor} ${h.state}`).sort();
    must(holds.join() === ledger.holds.join(), 'not the holds of the events');
    must(B <= C && R + C <= G && G <= W && W <= P, 'not B <= C, R + C <= G <= W <= P');
    if (row.phase !== 'open') must(P === R + C, 'an ended row keeps more than is used');
    if (row.phase === 'closed') must(R === 0 && B === C, 'closed with something open');
    if (row.phase === 'closing') must(R > 0 || B < C, 'closing with nothing open');
  },
  'a refused event gives back the same object': ({ refused, before, after }) => {
    must(refused === null || after === before, 'refused and changed');
  },
  'the room rises through a grant alone': ({ event: sent, before, after }) => {
    must(sent.type === 'grant' || roomOf(after) <= roomOf(before), 'more room');
  },
  'a grant is the largest amount both bounds allow, and twice is once': (now) => {
    const { event: sent, refused, before, after } = now;
    if (sent.type !== 'grant' || refused) return;
    const bound = boundOf(before, sent.facts);
    const granted = after.grantedMinor;
    must(granted <= Math.max(usedOf(after), bound), 'above a bound');
    must(granted === after.wantedMinor || granted + 1 > bound, 'more was free');
    must(after.wantedMinor === before.wantedMinor, 'a grant changed what is wanted');
    const again = shareStep(after, sent);
    must(again.refused === null, 'refused the second time');
    expect(again.state).toEqual(after);
  },
  'nothing is made anew, granted or held in a month whose money is not there': (now) => {
    const { event: sent, refused } = now;
    const days = 'facts' in sent ? sent.facts.paidDays : 'paidDays' in sent ? sent.paidDays : 1;
    must(days > 0 || refused !== null || sent.type.endsWith('_fell'), 'accepted without money');
  },
  'a fall lowers to the bounds, or to what is used, and never raises': (now) => {
    const { event: sent, refused, before, after } = now;
    if (!sent.type.endsWith('_fell') || !('facts' in sent)) return;
    must(refused === null, 'a fall was refused');
    const bound = sent.facts.paidDays > 0 ? boundOf(before, sent.facts) : Number.NaN;
    const most = Number.isNaN(bound) ? usedOf(before) : Math.max(usedOf(before), bound);
    must(after.grantedMinor === Math.min(before.grantedMinor, most), 'not the lowered amount');
    must(after.plannedMinor === before.plannedMinor, 'a fall changed what is planned');
  },
  'a booking does not move what is received less what is open': (now) => {
    if (now.event.type !== 'book' || now.refused) return;
    const open = (rows: ShareState[]) => guardView(rows, MONTHS, now.days, true).openMinor;
    const receivedBefore = 1_000;
    const received = receivedBefore - now.event.minor;
    must(received - open(now.rows) === receivedBefore - open(now.rowsBefore), 'it moved');
  },
  'the view claims and keeps open what the design says': ({ after, rows, days }) => {
    const live = rows.filter((row) => row.phase !== 'closed');
    const owed = total(live.map((row) => usedOf(row) - row.bookedMinor));
    // All three months; then without the month of the event, so with every month that has no row.
    const others: readonly string[] = MONTHS.filter((month) => month !== after.month);
    for (const months of [MONTHS, others]) {
      const on = guardView(rows, months, days, true);
      const off = guardView(rows, months, days, false);
      must(on.openMinor === openOf(rows, days) && off.openMinor === owed, 'another sum');
      must(on.claimedMinor === claimedOf(rows, months), 'another claim');
      const used = live.filter((row) => months.includes(row.month)).map(usedOf);
      must(off.claimedMinor === Math.max(0, ...used), 'another claim when switched off');
    }
  },
  'a paid row that is not closed keeps its whole share open': ({ rows, days }) => {
    for (const row of rows) {
      const paidDays = { [row.month]: days[row.month] ?? 0 };
      if (row.phase === 'closed' || paidDays[row.month] === 0) continue;
      const { openMinor } = guardView([row], [row.month], paidDays, true);
      must(openMinor >= row.plannedMinor - row.bookedMinor, 'less than planned');
    }
  },
  'the view asks for no phase but closed': ({ rows, days }) => {
    const stored = rows.map((r) => (r.phase === 'closed' ? r : { ...r, phase: 'open' as const }));
    for (const isOn of [true, false]) {
      const [a, b] = [rows, stored].map((list) => guardView(list, MONTHS, days, isOn));
      must(a?.claimedMinor === b?.claimedMinor && a?.openMinor === b?.openMinor, 'it does');
    }
  },
  'switched off never counts more than switched on': ({ rows, days }) => {
    const [on, off] = [true, false].map((isOn) => guardView(rows, MONTHS, days, isOn));
    must((off?.claimedMinor ?? 1) <= (on?.claimedMinor ?? 0), 'claimed more');
    must((off?.openMinor ?? 1) <= (on?.openMinor ?? 0), 'open more');
  },
  'what is charged is what is booked when every row is closed': (now) => {
    if (now.rows.some((row) => row.phase !== 'closed')) return;
    must(now.allCharged === now.allBooked, 'charged is not booked');
    must(total(now.rows.map((row) => row.bookedMinor)) === now.allCharged, 'not the rows');
  },
};

export function registerMoneyPropertyTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe(`the money in ${RUNS} histories, seed ${SEED}`, () => {
    it.each(Object.entries(AT_EVERY_MOMENT))('%s', async (_name, holds) => {
      const property = fc.property(history, (one) => {
        for (const now of play(one)) holds(now);
      });
      // It gives a promise: without `await` a broken property would pass.
      await fc.assert(property, { seed: SEED, numRuns: RUNS });
    });

    it('the histories reach every event, refusal and phase, and end closed', async () => {
      const accepted = new Map<string, number>();
      const refusals = new Set<string>();
      const phases = new Set<string>();
      const seen = { unpaid: 0, owed: 0, booked: 0, longest: 0 };
      for (const played of await fc.sample(history, { seed: SEED, numRuns: RUNS })) {
        const moments = play(played);
        seen.longest = Math.max(seen.longest, played.commands.length);
        for (const { event: sent, refused, before, after, days } of moments) {
          if (refused) refusals.add(refused);
          else if (JSON.stringify(after) !== JSON.stringify(before))
            accepted.set(sent.type, (accepted.get(sent.type) ?? 0) + 1);
          phases.add(after.phase);
          if (days[after.month] === 0) seen.unpaid += 1;
          if (days[after.month] === 0 && usedOf(after) > after.bookedMinor) seen.owed += 1;
          if (sent.type === 'grant' && !refused && before.bookedMinor > 0) seen.booked += 1;
        }
        expect(moments.at(-1)?.rows.map((row) => row.phase)).not.toContain('open');
        expect(moments.at(-1)?.rows.every((row) => row.phase === 'closed')).toBe(true);
      }
      const counts = JSON.stringify(Object.fromEntries(accepted));
      console.info(`money, seed ${SEED}: ${RUNS} histories, events that changed a row ${counts}`);
      expect(accepted.size).toBe(15);
      expect(Math.min(...accepted.values())).toBeGreaterThan(100);
      expect(refusals.size).toBe(11);
      expect(phases.size).toBe(4);
      expect(seen.unpaid).toBeGreaterThan(1_000);
      // An unpaid month that still owes something, and a grant after a booking (bound 2).
      expect(Math.min(seen.owed, seen.booked)).toBeGreaterThan(100);
      expect(seen.longest).toBe(60);
    });
  });
}

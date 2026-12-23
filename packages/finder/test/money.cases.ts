// The expected cases of the money model (design part 39, section 4.3; the rules of the plan). Every
// number was worked out by hand before the code existed. They limit a tenant's money: the code
// follows them, never the other way round. The database code of TLFM is compared with them too.
//
// Amounts are always written in this order: planned, wanted, granted, reserved, charged, booked.
// b1 = min(budget, ceiling) - accounts; b2 = booked + received - committed - others open.
import type { GrantFacts, ShareEvent, ShareHold, ShareRefusal, ShareState } from '../src/types.ts';

type Phase = ShareState['phase'];
export type Amounts = readonly [P: number, W: number, G: number, R: number, C: number, B: number];
export interface StepCase {
  name: string;
  start: ShareState;
  steps: { event: ShareEvent; refused: ShareRefusal | null; after: Amounts; phase: Phase }[];
}
export interface ViewCase {
  name: string;
  states: ShareState[];
  months: string[];
  paidDays: Record<string, number>;
  isOn: boolean;
  claimedMinor: number;
  openMinor: number;
}

/** A row whose reserved money is one hold `r` and whose charged money is one hold `c`. */
export function row(month: string, amounts: Amounts, phase: Phase = 'open'): ShareState {
  const [plannedMinor, wantedMinor, grantedMinor, reservedMinor, chargedMinor, bookedMinor] =
    amounts;
  const holds: ShareHold[] = [];
  if (reservedMinor > 0) holds.push({ approachId: 'r', minor: reservedMinor, state: 'reserved' });
  if (chargedMinor > 0) holds.push({ approachId: 'c', minor: chargedMinor, state: 'charged' });
  const wishes = { plannedMinor, wantedMinor, grantedMinor };
  return { month, phase, ...wishes, reservedMinor, chargedMinor, bookedMinor, holds };
}

/** Alone: b1 = 1,000 - 500 = 500, and b2 = booked + 1,000 - 500 = booked + 500. */
export function facts(partial: Partial<GrantFacts> = {}): GrantFacts {
  return {
    paidDays: 30,
    budgetMinor: 1000,
    ceilingMinor: null,
    accountsMinor: 500,
    receivedMinor: 1000,
    committedMinor: 500,
    othersOpenMinor: 0,
    ...partial,
  };
}

/** Every event type, refusal and phase; the compiler refuses a list that lacks one. */
const all = <K extends string>(names: Record<K, 1>) => Object.keys(names) as K[];
export const EVENT_TYPES = all<ShareEvent['type']>({
  ...{ paid: 1, plan: 1, want: 1, grant: 1, hold: 1, charge: 1, release: 1, lose: 1, book: 1 },
  ...{ close: 1, stop: 1, funds_fell: 1, budget_fell: 1, ceiling_fell: 1, month_turned: 1 },
});
export const REFUSALS = all<ShareRefusal>({
  ...{ closed: 1, not_running: 1, not_paid: 1, price_not_set: 1, share_used: 1, unknown: 1 },
  ...{ already_charged: 1, already_lost: 1, no_hold: 1, above_charged: 1, bad_amount: 1 },
});
export const PHASES = all<Phase>({ open: 1, stopped: 1, closing: 1, closed: 1 });

const DEC = '2025-12';
const JAN = '2026-01';
const FEB = '2026-02';
const MAR = '2026-03';

const paid = (plannedMinor: number, wantedMinor: number, paidDays = 30) =>
  ({ type: 'paid', paidDays, plannedMinor, wantedMinor }) as const;
const plan = (plannedMinor: number) => ({ type: 'plan', plannedMinor }) as const;
const want = (wantedMinor: number) => ({ type: 'want', wantedMinor }) as const;
const turned = (plannedMinor: number) => ({ type: 'month_turned', plannedMinor }) as const;
const grant = (part?: Partial<GrantFacts>) => ({ type: 'grant', facts: facts(part) }) as const;
const FALLS = ['funds_fell', 'budget_fell', 'ceiling_fell'] as const;
type Fall = (typeof FALLS)[number];
const fell = (type: Fall, part?: Partial<GrantFacts>) => ({ type, facts: facts(part) });
const eachFall = FALLS.map((type) => fell(type));
const hold = (approachId: string, priceMinor: number, paidDays = 30) =>
  ({ type: 'hold', approachId, priceMinor, paidDays }) as const;
const NO_ACCOUNT = { accountsMinor: 0, committedMinor: 0 };
const charge = (approachId: string): ShareEvent => ({ type: 'charge', approachId });
const release = (approachId: string): ShareEvent => ({ type: 'release', approachId });
const lose = (approachId: string): ShareEvent => ({ type: 'lose', approachId });
const book = (minor: number): ShareEvent => ({ type: 'book', minor });
const close: ShareEvent = { type: 'close' };
const stop: ShareEvent = { type: 'stop' };

type Step = StepCase['steps'][number];
const ok = (event: ShareEvent, after: Amounts, phase: Phase = 'open'): Step => ({
  event,
  refused: null,
  after,
  phase,
});
const no = (event: ShareEvent, refused: ShareRefusal, after: Amounts, phase: Phase = 'open') =>
  ({ event, refused, after, phase }) as const;
const history = (name: string, start: ShareState, steps: Step[]) => ({ name, start, steps });
/** Each of these events is refused for this reason; the row stays as it is. */
const refused = (why: ShareRefusal, at: Amounts, phase: Phase, events: ShareEvent[]): Step[] =>
  events.map((event) => no(event, why, at, phase));
/** Each of these events changes nothing and is not refused. */
const same = (at: Amounts, phase: Phase, events: ShareEvent[]): Step[] =>
  events.map((event) => ok(event, at, phase));
const jan = (amounts: Amounts, phase?: Phase) => row(JAN, amounts, phase);

/** What no amount may be. A price below 1 is `price_not_set`, and money received may be below 0. */
const BAD = [0.5, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53];
const BAD_PRICES = [1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53];
const asked = (part: Partial<GrantFacts>) => [
  grant(part),
  ...FALLS.map((type) => fell(type, part)),
];
const badEvents = (bad: number): ShareEvent[] => [
  ...[plan(bad), paid(bad, 100), paid(100, bad), want(bad), turned(bad), book(bad)],
  ...[...asked({ budgetMinor: bad }), ...asked({ ceilingMinor: bad })],
  ...[...asked({ accountsMinor: bad }), ...asked({ committedMinor: bad })],
  ...asked({ othersOpenMinor: bad }),
];
const badMoney = (bad: number): ShareEvent[] => [hold('a', bad), ...asked({ receivedMinor: bad })];

export const STEP_CASES: StepCase[] = [
  // ---------- granting ----------
  history('grant: 400, and again the next day (example 1)', jan([400, 400, 300, 0, 0, 0]), [
    ok(grant(), [400, 400, 400, 0, 0, 0]), // b1 500, b2 500: the whole amount, not an addition
    ok(grant(), [400, 400, 400, 0, 0, 0]),
  ]),
  history('grant: thirty times in a row stays 400', jan([400, 400, 300, 0, 0, 0]), [
    ...Array.from({ length: 30 }, () => ok(grant(), [400, 400, 400, 0, 0, 0])),
  ]),
  history('grant: after a booking of 250 (example 2)', jan([400, 400, 400, 0, 250, 250]), [
    ok(grant({ receivedMinor: 750 }), [400, 400, 400, 0, 250, 250]), // b2 250 + 750 - 500 = 500
    ok(grant({ receivedMinor: 750 }), [400, 400, 400, 0, 250, 250]),
  ]),
  history('grant: the same before and after a booking', jan([500, 400, 300, 0, 100, 60]), [
    ok(grant({ committedMinor: 700 }), [500, 400, 360, 0, 100, 60]), // b2 60 + 1,000 - 700 = 360
    ok(book(40), [500, 400, 360, 0, 100, 100]),
    // b2 100 + 960 - 700 = 360
    ok(grant({ committedMinor: 700, receivedMinor: 960 }), [500, 400, 360, 0, 100, 100]),
  ]),
  history('grant: one day from the hold to the next grant', jan([400, 400, 400, 0, 0, 0]), [
    ok(hold('a', 250), [400, 400, 400, 250, 0, 0]),
    ok(grant(), [400, 400, 400, 250, 0, 0]),
    ok(charge('a'), [400, 400, 400, 0, 250, 0]),
    ok(grant(), [400, 400, 400, 0, 250, 0]),
    ok(book(250), [400, 400, 400, 0, 250, 250]),
    ok(grant({ receivedMinor: 750 }), [400, 400, 400, 0, 250, 250]),
  ]),
  history('grant: a ceiling below the budget (example 3)', jan([400, 400, 0, 0, 0, 0]), [
    ok(grant({ ceilingMinor: 800 }), [400, 400, 300, 0, 0, 0]), // b1 800 - 500
  ]),
  history('grant: a ceiling above the budget changes nothing', jan([400, 400, 0, 0, 0, 0]), [
    ok(grant({ ceilingMinor: 2000, budgetMinor: 700 }), [400, 400, 200, 0, 0, 0]), // b1 700 - 500
  ]),
  history('grant: a ceiling of 0 is a ceiling', jan([400, 400, 100, 0, 0, 0]), [
    ok(grant({ ceilingMinor: 0, ...NO_ACCOUNT }), [400, 400, 0, 0, 0, 0]), // b1 0
  ]),
  history('grant: other rows keep 200 open (example 4)', jan([400, 400, 0, 0, 0, 0]), [
    ok(grant({ othersOpenMinor: 200 }), [400, 400, 300, 0, 0, 0]), // b2 1,000 - 500 - 200
  ]),
  history('grant: both bounds in turn the smaller one', jan([900, 900, 0, 0, 0, 0]), [
    ok(grant({ accountsMinor: 700 }), [900, 900, 300, 0, 0, 0]), // b1 300, b2 500
    ok(grant({ committedMinor: 800 }), [900, 900, 200, 0, 0, 0]), // b1 500, b2 200
    ok(grant(), [900, 900, 500, 0, 0, 0]), // b1 500, b2 500
  ]),
  history('grant: no advertising account (example 6)', jan([400, 400, 0, 0, 0, 0]), [
    ok(grant({ ...NO_ACCOUNT, receivedMinor: 400 }), [400, 400, 400, 0, 0, 0]), // b1 1,000, b2 400
  ]),
  history('grant: a negative bound, nothing used', jan([400, 400, 100, 0, 0, 0]), [
    ok(grant({ accountsMinor: 1200 }), [400, 400, 0, 0, 0, 0]), // b1 -200
  ]),
  history('grant: a negative bound, 110 used', jan([400, 400, 300, 50, 60, 0]), [
    ok(grant({ committedMinor: 1500 }), [400, 400, 110, 50, 60, 0]), // b2 -500
  ]),
  history('grant: money received may be negative', jan([400, 400, 400, 0, 200, 150]), [
    // b1 1,000, b2 150 - 100 = 50, used 200
    ok(grant({ ...NO_ACCOUNT, receivedMinor: -100 }), [400, 400, 200, 0, 200, 150]),
  ]),
  history('grant: accounts or committed not known', jan([400, 400, 100, 0, 0, 0]), [
    no(grant({ accountsMinor: null }), 'unknown', [400, 400, 100, 0, 0, 0]),
    no(grant({ committedMinor: null }), 'unknown', [400, 400, 100, 0, 0, 0]),
    ok(grant(), [400, 400, 400, 0, 0, 0]),
  ]),
  history('grant: February counted or not (example 13)', row(FEB, [400, 400, 0, 0, 0, 0]), [
    ok(grant({ othersOpenMinor: 440 }), [400, 400, 60, 0, 0, 0]), // b2 1,000 - 500 - 440
    ok(grant({ othersOpenMinor: 40 }), [400, 400, 400, 0, 0, 0]), // b2 460
  ]),

  // ---------- wanted and planned ----------
  history('want: rises up to planned, never lowers', jan([600, 400, 300, 0, 0, 0]), [
    ok(want(200), [600, 400, 300, 0, 0, 0]),
    ok(want(0), [600, 400, 300, 0, 0, 0]),
    ok(want(500), [600, 500, 300, 0, 0, 0]),
    ok(want(900), [600, 600, 300, 0, 0, 0]),
    ok(want(2 ** 53 - 1), [600, 600, 300, 0, 0, 0]),
  ]),
  history('plan: a raise lifts planned alone', jan([400, 400, 400, 0, 0, 0]), [
    ok(plan(600), [600, 400, 400, 0, 0, 0]),
    ok(grant(), [600, 400, 400, 0, 0, 0]),
    ok(want(600), [600, 600, 400, 0, 0, 0]),
    ok(grant(), [600, 600, 500, 0, 0, 0]), // b1 500, b2 500
  ]),
  history('plan: a lowering above and below wanted', jan([600, 400, 300, 0, 0, 0]), [
    ok(plan(500), [500, 400, 300, 0, 0, 0]),
    ok(plan(400), [400, 400, 300, 0, 0, 0]),
    ok(plan(350), [350, 350, 300, 0, 0, 0]),
    ok(plan(100), [100, 100, 100, 0, 0, 0]),
    ok(plan(0), [0, 0, 0, 0, 0, 0]),
  ]),
  history('plan: a lowering stops at what is used', jan([400, 400, 400, 50, 100, 20]), [
    ok(plan(200), [200, 200, 200, 50, 100, 20]),
    ok(plan(149), [150, 150, 150, 50, 100, 20]),
    no(hold('a', 1), 'share_used', [150, 150, 150, 50, 100, 20]),
  ]),
  history('plan: 0, release, plan again, grant (example 14)', jan([400, 400, 400, 50, 100, 100]), [
    ok(plan(0), [150, 150, 150, 50, 100, 100]),
    ok(release('r'), [150, 150, 100, 0, 100, 100]),
    no(hold('a', 50), 'share_used', [150, 150, 100, 0, 100, 100]),
    ok(plan(0), [100, 100, 100, 0, 100, 100]),
    ok(grant({ receivedMinor: 900 }), [100, 100, 100, 0, 100, 100]),
  ]),
  history('plan: not sent, the grant fills wanted again', jan([150, 150, 150, 50, 100, 100]), [
    ok(release('r'), [150, 150, 100, 0, 100, 100]),
    ok(grant({ receivedMinor: 900 }), [150, 150, 150, 0, 100, 100]), // b1 500, b2 500
  ]),

  // ---------- an unpaid month, and its money ----------
  history('unpaid: refused, then paid on a later day', row(FEB, [400, 400, 0, 0, 0, 0]), [
    no(grant({ paidDays: 0 }), 'not_paid', [400, 400, 0, 0, 0, 0]),
    no(hold('a', 10, 0), 'not_paid', [400, 400, 0, 0, 0, 0]),
    no(paid(200, 200, 0), 'not_paid', [400, 400, 0, 0, 0, 0]),
    ok(paid(200, 300, 14), [200, 200, 0, 0, 0, 0]), // never wanted above planned
    ok(grant({ paidDays: 14 }), [200, 200, 200, 0, 0, 0]),
    ok(hold('a', 10, 14), [200, 200, 200, 10, 0, 0]),
  ]),
  history('unpaid: charged and booked all the same', row(FEB, [400, 400, 250, 50, 200, 150]), [
    no(hold('a', 1, 0), 'not_paid', [400, 400, 250, 50, 200, 150]),
    ok(charge('r'), [400, 400, 250, 0, 250, 150]),
    ok(book(100), [400, 400, 250, 0, 250, 250]),
    ok(paid(100, 50, 10), [250, 250, 250, 0, 250, 250]),
    no(hold('a', 1, 10), 'share_used', [250, 250, 250, 0, 250, 250]),
  ]),
  history('paid: planned rises, granted waits', row(FEB, [200, 200, 200, 0, 50, 50]), [
    ok(paid(500, 200), [500, 200, 200, 0, 50, 50]),
    ok(want(500), [500, 500, 200, 0, 50, 50]),
    ok(grant({ receivedMinor: 950 }), [500, 500, 500, 0, 50, 50]), // b1 500, b2 500
  ]),
  history('paid: wanted falls, down to what is used', row(FEB, [400, 400, 400, 30, 70, 0]), [
    ok(paid(400, 300), [400, 300, 300, 30, 70, 0]),
    ok(paid(400, 50), [400, 100, 100, 30, 70, 0]),
  ]),

  // ---------- the turn of the month ----------
  history('turn: charged before 12:00, then decided upwards', row(FEB, [600, 400, 0, 0, 0, 0]), [
    ok(grant({ othersOpenMinor: 40 }), [600, 400, 400, 0, 0, 0]), // b2 460
    ok(hold('a', 25), [600, 400, 400, 25, 0, 0]),
    ok(charge('a'), [600, 400, 400, 0, 25, 0]),
    ok(turned(600), [600, 600, 400, 0, 25, 0]),
    ok(grant(), [600, 600, 500, 0, 25, 0]), // b1 500, b2 500
  ]),
  history('turn: decided downwards to what is used', row(FEB, [600, 400, 400, 20, 30, 0]), [
    ok(turned(100), [100, 100, 100, 20, 30, 0]),
    ok(turned(10), [50, 50, 50, 20, 30, 0]),
    ok(turned(300), [300, 300, 50, 20, 30, 0]),
  ]),
  history('close: nothing open', jan([400, 400, 400, 0, 100, 100]), [
    ok(close, [100, 100, 100, 0, 100, 100], 'closed'),
  ]),
  history('close: a month in which nothing was used', jan([600, 400, 300, 0, 0, 0]), [
    ok(close, [0, 0, 0, 0, 0, 0], 'closed'),
  ]),
  history('close: a charge that is not booked', jan([400, 400, 400, 0, 100, 60]), [
    ok(close, [100, 100, 100, 0, 100, 60], 'closing'),
    ok(book(30), [100, 100, 100, 0, 100, 90], 'closing'),
    ok(book(10), [100, 100, 100, 0, 100, 100], 'closed'),
  ]),
  history('close: the open hold is charged (example 9)', jan([400, 400, 400, 10, 20, 20]), [
    ok(close, [30, 30, 30, 10, 20, 20], 'closing'),
    ok(charge('r'), [30, 30, 30, 0, 30, 20], 'closing'),
    ok(book(10), [30, 30, 30, 0, 30, 30], 'closed'),
  ]),
  history('close: the open hold is released (example 9)', jan([400, 400, 400, 10, 20, 20]), [
    ok(close, [30, 30, 30, 10, 20, 20], 'closing'),
    ok(release('r'), [20, 20, 20, 0, 20, 20], 'closed'),
    ok(release('r'), [20, 20, 20, 0, 20, 20], 'closed'),
    no(charge('r'), 'no_hold', [20, 20, 20, 0, 20, 20], 'closed'),
    no(lose('r'), 'no_hold', [20, 20, 20, 0, 20, 20], 'closed'),
  ]),
  history('close: the open hold is lost', jan([400, 400, 400, 10, 20, 20]), [
    ok(close, [30, 30, 30, 10, 20, 20], 'closing'),
    ok(lose('r'), [20, 20, 20, 0, 20, 20], 'closed'),
    ok(lose('r'), [20, 20, 20, 0, 20, 20], 'closed'),
    no(charge('r'), 'no_hold', [20, 20, 20, 0, 20, 20], 'closed'),
  ]),
  history('close: released while a charge is not booked', jan([400, 400, 400, 10, 20, 5]), [
    ok(close, [30, 30, 30, 10, 20, 5], 'closing'),
    ok(release('r'), [20, 20, 20, 0, 20, 5], 'closing'),
    ok(book(15), [20, 20, 20, 0, 20, 20], 'closed'),
  ]),
  history('close: two open holds', jan([400, 400, 400, 10, 20, 20]), [
    ok(hold('a', 15), [400, 400, 400, 25, 20, 20]),
    ok(close, [45, 45, 45, 25, 20, 20], 'closing'),
    ok(release('a'), [30, 30, 30, 10, 20, 20], 'closing'),
    ok(lose('r'), [20, 20, 20, 0, 20, 20], 'closed'),
  ]),
  history('closing: every other event', jan([30, 30, 30, 10, 20, 20], 'closing'), [
    ...refused('closed', [30, 30, 30, 10, 20, 20], 'closing', [
      ...[plan(100), plan(0), paid(100, 100), want(100), turned(100), grant(), hold('a', 1)],
    ]),
    ...same([30, 30, 30, 10, 20, 20], 'closing', [...eachFall, stop, close, charge('c')]),
    no(release('c'), 'already_charged', [30, 30, 30, 10, 20, 20], 'closing'),
    no(lose('x'), 'no_hold', [30, 30, 30, 10, 20, 20], 'closing'),
  ]),
  history('closed: every event', jan([30, 30, 30, 0, 30, 30], 'closed'), [
    ...refused('closed', [30, 30, 30, 0, 30, 30], 'closed', [
      ...[plan(100), plan(0), paid(100, 100), want(100), turned(100), grant(), hold('a', 1)],
    ]),
    ...same([30, 30, 30, 0, 30, 30], 'closed', [...eachFall, stop, close, charge('c')]),
    no(charge('x'), 'no_hold', [30, 30, 30, 0, 30, 30], 'closed'),
    no(release('x'), 'no_hold', [30, 30, 30, 0, 30, 30], 'closed'),
    no(lose('x'), 'no_hold', [30, 30, 30, 0, 30, 30], 'closed'),
  ]),

  // ---------- a stop and a new start ----------
  history('stop: hold released, a new start (example 11)', jan([400, 400, 400, 30, 100, 60]), [
    ok(stop, [130, 130, 130, 30, 100, 60], 'stopped'),
    ok(release('r'), [100, 100, 100, 0, 100, 60], 'stopped'),
    ok(plan(400), [400, 100, 100, 0, 100, 60]),
    ok(want(400), [400, 400, 100, 0, 100, 60]),
    ok(grant(), [400, 400, 400, 0, 100, 60]), // b1 500, b2 560
  ]),
  history('stop: the open hold is charged and booked', jan([400, 400, 400, 30, 100, 60]), [
    ok(stop, [130, 130, 130, 30, 100, 60], 'stopped'),
    ok(charge('r'), [130, 130, 130, 0, 130, 60], 'stopped'),
    ok(book(70), [130, 130, 130, 0, 130, 130], 'stopped'),
    ok(close, [130, 130, 130, 0, 130, 130], 'closed'),
  ]),
  history('stop: the open hold is lost, then the close', jan([400, 400, 400, 30, 100, 60]), [
    ok(stop, [130, 130, 130, 30, 100, 60], 'stopped'),
    ok(lose('r'), [100, 100, 100, 0, 100, 60], 'stopped'),
    ok(close, [100, 100, 100, 0, 100, 60], 'closing'),
    ok(book(40), [100, 100, 100, 0, 100, 100], 'closed'),
  ]),
  history('stop: a second stop, a new start and a stop again', jan([400, 400, 400, 0, 0, 0]), [
    ok(stop, [0, 0, 0, 0, 0, 0], 'stopped'),
    ok(stop, [0, 0, 0, 0, 0, 0], 'stopped'),
    ok(plan(300), [300, 0, 0, 0, 0, 0]),
    ok(want(200), [300, 200, 0, 0, 0, 0]),
    ok(grant(), [300, 200, 200, 0, 0, 0]),
    ok(stop, [0, 0, 0, 0, 0, 0], 'stopped'),
  ]),
  history(
    'stopped: only a plan starts (example 16)',
    jan([100, 100, 100, 0, 100, 100], 'stopped'),
    [
      no(paid(400, 400), 'not_running', [100, 100, 100, 0, 100, 100], 'stopped'),
      ok(plan(0), [100, 100, 100, 0, 100, 100], 'stopped'),
      ok(plan(400), [400, 100, 100, 0, 100, 100]),
      ok(paid(400, 400), [400, 400, 100, 0, 100, 100]),
    ],
  ),
  history('stopped: a new start below what is used', jan([130, 130, 130, 30, 100, 60], 'stopped'), [
    ok(plan(50), [130, 130, 130, 30, 100, 60]),
    no(hold('a', 1), 'share_used', [130, 130, 130, 30, 100, 60]),
    ok(release('r'), [130, 130, 100, 0, 100, 60]), // open again: planned and wanted stay
  ]),
  history('stopped: every other event', jan([130, 130, 130, 30, 100, 60], 'stopped'), [
    ...refused('not_running', [130, 130, 130, 30, 100, 60], 'stopped', [
      ...[want(400), turned(400), grant(), hold('a', 1)],
    ]),
    ...same([130, 130, 130, 30, 100, 60], 'stopped', eachFall),
    no(charge('x'), 'no_hold', [130, 130, 130, 30, 100, 60], 'stopped'),
    no(release('c'), 'already_charged', [130, 130, 130, 30, 100, 60], 'stopped'),
    no(lose('c'), 'already_charged', [130, 130, 130, 30, 100, 60], 'stopped'),
  ]),

  // ---------- one approach ----------
  history('hold: repeated, also at another price', jan([400, 400, 400, 0, 0, 0]), [
    ok(hold('a', 50), [400, 400, 400, 50, 0, 0]),
    ok(hold('a', 50), [400, 400, 400, 50, 0, 0]),
    ok(hold('a', 70), [400, 400, 400, 50, 0, 0]),
    ok(hold('a', 999), [400, 400, 400, 50, 0, 0]),
    ok(charge('a'), [400, 400, 400, 0, 50, 0]),
  ]),
  history('hold: one unit too much, exactly the last unit', jan([100, 100, 100, 0, 60, 0]), [
    no(hold('a', 41), 'share_used', [100, 100, 100, 0, 60, 0]),
    ok(hold('a', 40), [100, 100, 100, 40, 60, 0]),
    no(hold('b', 1), 'share_used', [100, 100, 100, 40, 60, 0]),
  ]),
  history('hold: a price below 1 is not set', jan([100, 100, 100, 0, 60, 0]), [
    no(hold('a', 0), 'price_not_set', [100, 100, 100, 0, 60, 0]),
    no(hold('a', -1), 'price_not_set', [100, 100, 100, 0, 60, 0]),
    ok(hold('a', 40), [100, 100, 100, 40, 60, 0]),
    no(hold('b', 0), 'price_not_set', [100, 100, 100, 40, 60, 0]),
  ]),
  history('hold: nothing granted yet', jan([600, 400, 0, 0, 0, 0]), [
    no(hold('a', 1), 'share_used', [600, 400, 0, 0, 0, 0]),
  ]),
  history('hold: again after a release, at the new price', jan([400, 400, 400, 0, 0, 0]), [
    ok(hold('a', 50), [400, 400, 400, 50, 0, 0]),
    ok(release('a'), [400, 400, 350, 0, 0, 0]),
    ok(hold('a', 60), [400, 400, 350, 60, 0, 0]),
    ok(charge('a'), [400, 400, 350, 0, 60, 0]),
  ]),
  history('charge: twice, and what follows it', jan([400, 400, 400, 30, 0, 0]), [
    ok(charge('r'), [400, 400, 400, 0, 30, 0]),
    ok(charge('r'), [400, 400, 400, 0, 30, 0]),
    no(hold('r', 30), 'already_charged', [400, 400, 400, 0, 30, 0]),
    no(release('r'), 'already_charged', [400, 400, 400, 0, 30, 0]),
    no(lose('r'), 'already_charged', [400, 400, 400, 0, 30, 0]),
  ]),
  history('release: twice, and what follows it', jan([400, 400, 400, 30, 20, 0]), [
    ok(release('r'), [400, 400, 370, 0, 20, 0]),
    ok(release('r'), [400, 400, 370, 0, 20, 0]),
    no(charge('r'), 'no_hold', [400, 400, 370, 0, 20, 0]),
    no(lose('r'), 'no_hold', [400, 400, 370, 0, 20, 0]),
  ]),
  history('lose: a lost letter is never charged', jan([400, 400, 400, 30, 20, 0]), [
    ok(lose('r'), [400, 400, 370, 0, 20, 0]),
    ok(lose('r'), [400, 400, 370, 0, 20, 0]),
    no(charge('r'), 'no_hold', [400, 400, 370, 0, 20, 0]),
    no(release('r'), 'already_lost', [400, 400, 370, 0, 20, 0]),
    no(hold('r', 30), 'already_lost', [400, 400, 370, 0, 20, 0]),
  ]),
  history('no hold: an approach nobody held', jan([400, 400, 400, 30, 20, 0]), [
    no(charge('x'), 'no_hold', [400, 400, 400, 30, 20, 0]),
    no(release('x'), 'no_hold', [400, 400, 400, 30, 20, 0]),
    no(lose('x'), 'no_hold', [400, 400, 400, 30, 20, 0]),
  ]),
  history('two holds: each moves its own amount', jan([400, 400, 400, 0, 0, 0]), [
    ok(hold('a', 30), [400, 400, 400, 30, 0, 0]),
    ok(hold('b', 50), [400, 400, 400, 80, 0, 0]),
    ok(charge('b'), [400, 400, 400, 30, 50, 0]),
    ok(release('a'), [400, 400, 370, 0, 50, 0]),
  ]),
  history('room: a release or a loss gives none back', jan([100, 100, 100, 0, 0, 0]), [
    ok(hold('a', 60), [100, 100, 100, 60, 0, 0]),
    ok(hold('b', 40), [100, 100, 100, 100, 0, 0]),
    ok(release('a'), [100, 100, 40, 40, 0, 0]),
    no(hold('a', 1), 'share_used', [100, 100, 40, 40, 0, 0]),
    ok(lose('b'), [100, 100, 0, 0, 0, 0]),
    no(hold('a', 1), 'share_used', [100, 100, 0, 0, 0, 0]),
    ok(grant(), [100, 100, 100, 0, 0, 0]),
    ok(hold('a', 100), [100, 100, 100, 100, 0, 0]),
  ]),

  // ---------- money that is not there any more ----------
  history('fall: budget, hold, release, grant (example 5)', jan([400, 400, 400, 50, 120, 0]), [
    // b1 600 - 500 = 100, used 170
    ok(fell('budget_fell', { budgetMinor: 600 }), [400, 400, 170, 50, 120, 0]),
    no(hold('a', 1), 'share_used', [400, 400, 170, 50, 120, 0]),
    ok(release('r'), [400, 400, 120, 0, 120, 0]),
    no(hold('a', 50), 'share_used', [400, 400, 120, 0, 120, 0]),
    ok(grant({ budgetMinor: 600 }), [400, 400, 120, 0, 120, 0]),
  ]),
  history('fall: a dispute under what is used', jan([400, 400, 400, 50, 100, 80]), [
    ok(fell('funds_fell', { receivedMinor: 700 }), [400, 400, 280, 50, 100, 80]), // b2 280
    ok(fell('funds_fell', { receivedMinor: 100 }), [400, 400, 150, 50, 100, 80]), // b2 -320
    ok(fell('funds_fell', { receivedMinor: -50 }), [400, 400, 150, 50, 100, 80]), // b2 -470
  ]),
  history('fall: never raises, the next grant does', jan([400, 400, 400, 0, 0, 0]), [
    ok(fell('ceiling_fell', { ceilingMinor: 650 }), [400, 400, 150, 0, 0, 0]), // b1 150
    ...same([400, 400, 150, 0, 0, 0], 'open', eachFall), // b1 500, b2 500
    ok(grant(), [400, 400, 400, 0, 0, 0]),
  ]),
  ...FALLS.flatMap((type) => [
    history(`${type}: no paid days`, jan([400, 400, 400, 50, 100, 0]), [
      ok(fell(type, { paidDays: 0 }), [400, 400, 150, 50, 100, 0]),
    ]),
    history(`${type}: accounts not known`, jan([400, 400, 400, 30, 100, 100]), [
      ok(fell(type, { accountsMinor: null }), [400, 400, 130, 30, 100, 100]),
    ]),
    history(`${type}: committed not known (example 15)`, jan([400, 400, 400, 30, 100, 100]), [
      ok(fell(type, { committedMinor: null }), [400, 400, 130, 30, 100, 100]),
    ]),
    // Whatever fell, both bounds are asked, with every figure.
    history(`${type}: both bounds in turn`, jan([400, 400, 400, 30, 100, 60]), [
      ok(fell(type, { othersOpenMinor: 200 }), [400, 400, 360, 30, 100, 60]), // b2 60 + 500 - 200
      ok(fell(type, { ceilingMinor: 800 }), [400, 400, 300, 30, 100, 60]), // b1 800 - 500
      ok(fell(type, { receivedMinor: 700 }), [400, 400, 260, 30, 100, 60]), // b2 60 + 700 - 500
      ok(fell(type, { budgetMinor: 700 }), [400, 400, 200, 30, 100, 60]), // b1 700 - 500
    ]),
  ]),

  // ---------- booking ----------
  history('book: open', jan([400, 400, 400, 30, 100, 60]), [
    no(book(41), 'above_charged', [400, 400, 400, 30, 100, 60]),
    ok(book(0), [400, 400, 400, 30, 100, 60]),
    ok(book(40), [400, 400, 400, 30, 100, 100]),
    no(book(1), 'above_charged', [400, 400, 400, 30, 100, 100]), // a hold is not booked
  ]),
  history('book: stopped', jan([130, 130, 130, 30, 100, 60], 'stopped'), [
    no(book(41), 'above_charged', [130, 130, 130, 30, 100, 60], 'stopped'),
    ok(book(0), [130, 130, 130, 30, 100, 60], 'stopped'),
    ok(book(40), [130, 130, 130, 30, 100, 100], 'stopped'),
    no(book(1), 'above_charged', [130, 130, 130, 30, 100, 100], 'stopped'),
  ]),
  history('book: closing, waits for its hold', jan([130, 130, 130, 30, 100, 60], 'closing'), [
    no(book(41), 'above_charged', [130, 130, 130, 30, 100, 60], 'closing'),
    ok(book(0), [130, 130, 130, 30, 100, 60], 'closing'),
    ok(book(40), [130, 130, 130, 30, 100, 100], 'closing'),
    ok(charge('r'), [130, 130, 130, 0, 130, 100], 'closing'),
    ok(book(30), [130, 130, 130, 0, 130, 130], 'closed'),
  ]),
  history('book: closed', jan([100, 100, 100, 0, 100, 100], 'closed'), [
    ok(book(0), [100, 100, 100, 0, 100, 100], 'closed'),
    no(book(1), 'above_charged', [100, 100, 100, 0, 100, 100], 'closed'),
  ]),

  // ---------- amounts, and which refusal comes first ----------
  history('amounts: 0.5, -1, NaN, infinity and 2^53', jan([600, 400, 300, 30, 100, 60]), [
    ...refused('bad_amount', [600, 400, 300, 30, 100, 60], 'open', BAD.flatMap(badEvents)),
  ]),
  history('amounts: price and money received', jan([600, 400, 300, 30, 100, 60]), [
    ...refused('bad_amount', [600, 400, 300, 30, 100, 60], 'open', BAD_PRICES.flatMap(badMoney)),
  ]),
  history('first refusal: open', jan([100, 100, 100, 40, 60, 0]), [
    ...refused('bad_amount', [100, 100, 100, 40, 60, 0], 'open', [
      ...[grant({ budgetMinor: -1, paidDays: 0 }), paid(-1, 0, 0)],
    ]),
    ...refused('not_paid', [100, 100, 100, 40, 60, 0], 'open', [
      ...[grant({ accountsMinor: null, paidDays: 0 }), hold('a', 0, 0), hold('c', 60, 0)],
    ]),
    no(hold('c', 0), 'already_charged', [100, 100, 100, 40, 60, 0]),
  ]),
  history('first refusal: stopped', jan([100, 100, 100, 40, 60, 0], 'stopped'), [
    ...refused('bad_amount', [100, 100, 100, 40, 60, 0], 'stopped', [
      ...[want(-1), fell('funds_fell', { budgetMinor: -1 })],
    ]),
    ...refused('not_running', [100, 100, 100, 40, 60, 0], 'stopped', [
      ...[paid(400, 400, 0), grant({ accountsMinor: null, paidDays: 0 }), hold('r', 40, 0)],
    ]),
  ]),
  history('first refusal: closed', jan([60, 60, 60, 0, 60, 60], 'closed'), [
    ...refused('bad_amount', [60, 60, 60, 0, 60, 60], 'closed', [plan(0.5), book(-1)]),
    ...refused('closed', [60, 60, 60, 0, 60, 60], 'closed', [
      ...[paid(400, 400, 0), grant({ committedMinor: null, paidDays: 0 }), hold('c', 0, 0)],
    ]),
  ]),
];

type Days = [months: string[], paidDays: Record<string, number>];
/** The months that are asked for, and the paid days of the present and the next month. */
const PAID: Days = [[JAN, FEB], { [JAN]: 31, [FEB]: 28 }];
const UNPAID: Days = [[JAN, FEB], { [JAN]: 31, [FEB]: 0 }];
const JANUARY: Days = [[JAN], { [JAN]: 31, [FEB]: 0 }];
const ALL_PAID: Days = [
  ['2025-11', DEC, JAN, FEB, MAR],
  { [DEC]: 31, [JAN]: 31, [FEB]: 28, [MAR]: 31 },
];
const NONE_PAID: Days = [ALL_PAID[0], { [DEC]: 0, [JAN]: 0, [FEB]: 0, [MAR]: 0 }];
const view = (
  ...[name, [months, paidDays], claimedMinor, openMinor, states, isOn = true]: [
    ...[name: string, days: Days, claimed: number, open: number, states: ShareState[]],
    isOn?: boolean,
  ]
): ViewCase => ({ name, states, months, paidDays, isOn, claimedMinor, openMinor });

/** January on the morning of the first of February: 380 used, 360 of it booked. */
const january = row(JAN, [400, 400, 400, 0, 380, 360]);
/** One row in every phase; March is paid and has no row. Used less booked: 0, 30, 70, 35. */
const everyPhase = [
  row('2025-11', [90, 90, 90, 0, 90, 90], 'closed'),
  row(DEC, [80, 80, 80, 20, 60, 50], 'closing'),
  row(JAN, [130, 130, 130, 30, 100, 60], 'stopped'),
  row(FEB, [400, 400, 400, 15, 25, 5]),
];

export const VIEW_CASES: ViewCase[] = [
  view('both months paid: 40 + 600 (example 7)', PAID, 400, 640, [
    january,
    row(FEB, [600, 400, 0, 0, 0, 0]),
  ]),
  view('February not paid: nothing open, still its wish (example 7)', UNPAID, 400, 40, [
    january,
    row(FEB, [600, 400, 0, 0, 0, 0]),
  ]),
  view('February paid without a row: the newest wish (example 8)', PAID, 400, 440, [january]),
  view('1 February, 06:00 UTC, paid no further (example 12)', UNPAID, 400, 40, [january]),
  view('January itself without paid days', [[JAN, FEB], { [JAN]: 0, [FEB]: 0 }], 400, 20, [
    january,
  ]),
  view('others open for February (example 13)', [[JAN, FEB], { [JAN]: 31 }], 400, 40, [january]),
  view('the morning of the first: both rows count', PAID, 400, 640, [
    january,
    row(FEB, [600, 400, 400, 0, 25, 0]),
  ]),
  view('after 12:00: January closing, February decided anew', PAID, 600, 620, [
    row(JAN, [380, 380, 380, 0, 380, 360], 'closing'),
    row(FEB, [600, 600, 400, 0, 25, 0]),
  ]),
  view('January closed, February open', [[JAN, FEB], { [FEB]: 28, [MAR]: 0 }], 300, 600, [
    row(JAN, [380, 380, 380, 0, 380, 380], 'closed'),
    row(FEB, [600, 300, 300, 0, 25, 0]),
  ]),
  view('closing with an open hold (example 9)', JANUARY, 30, 10, [
    row(JAN, [30, 30, 30, 10, 20, 20], 'closing'),
  ]),
  view('closing with a charge that is not booked (example 9)', JANUARY, 30, 10, [
    row(JAN, [30, 30, 30, 0, 30, 20], 'closing'),
  ]),
  view('closed (example 9)', [[JAN], { [FEB]: 0, [MAR]: 0 }], 0, 0, [
    row(JAN, [30, 30, 30, 0, 30, 30], 'closed'),
  ]),
  view('the newest wish of a closed row', [[JAN, FEB], { [FEB]: 28, [MAR]: 0 }], 30, 30, [
    row(JAN, [30, 30, 30, 0, 30, 30], 'closed'),
  ]),
  view('before a booking: 1,000 received - 340 = 660 (example 10)', JANUARY, 400, 340, [
    row(JAN, [400, 400, 400, 30, 100, 60]),
  ]),
  view('after a booking of 40: 960 received - 300 = 660 (example 10)', JANUARY, 400, 300, [
    row(JAN, [400, 400, 400, 30, 100, 100]),
  ]),
  view('stopped with an open hold, paid (example 11)', JANUARY, 130, 70, [
    row(JAN, [130, 130, 130, 30, 100, 60], 'stopped'),
  ]),
  view('stopped with an open hold, not paid', [[JAN], { [JAN]: 0, [FEB]: 0 }], 130, 70, [
    row(JAN, [130, 130, 130, 30, 100, 60], 'stopped'),
  ]),
  view('stopped, the hold released (example 11)', JANUARY, 100, 40, [
    row(JAN, [100, 100, 100, 0, 100, 60], 'stopped'),
  ]),
  view('paid, nothing granted yet', [[FEB], { [FEB]: 28, [MAR]: 0 }], 400, 400, [
    row(FEB, [400, 400, 0, 0, 0, 0]),
  ]),
  view('not paid, with 250 used and 150 booked', [[FEB, MAR], { [FEB]: 0, [MAR]: 0 }], 400, 100, [
    row(FEB, [400, 400, 250, 50, 200, 150]),
  ]),
  view('the same, its money came late', [[FEB, MAR], { [FEB]: 14, [MAR]: 0 }], 300, 200, [
    row(FEB, [350, 300, 250, 50, 200, 150]),
  ]),
  view('no row at all', PAID, 0, 0, []),
  view('no months: nothing claimed, the row open', [[], { [JAN]: 31 }], 0, 40, [january]),
  view('claimed for February, open for both', [[FEB], { [JAN]: 31, [FEB]: 28 }], 300, 440, [
    row(JAN, [500, 500, 500, 0, 380, 360]),
    row(FEB, [300, 300, 300, 0, 0, 0]), // open 140 + 300
  ]),
  view('rows in the wrong order', [[FEB, MAR], { [JAN]: 31, [FEB]: 28, [MAR]: 31 }], 250, 890, [
    row(FEB, [600, 250, 0, 0, 0, 0]),
    january,
  ]), // open 600 + 40 + 250
  view('wrong order, over the new year', [[FEB], { [DEC]: 31, [JAN]: 31, [FEB]: 28 }], 200, 600, [
    row(JAN, [200, 200, 0, 0, 0, 0]),
    row(DEC, [300, 300, 300, 0, 100, 100]), // open 200 + 200 + 200
  ]),
  view('the newest row stopped, nothing used', PAID, 0, 0, [
    row(DEC, [90, 90, 90, 0, 90, 90], 'closed'),
    row(JAN, [0, 0, 0, 0, 0, 0], 'stopped'),
  ]),
  // open 30 + 70 + 395 + 400, and switched off 30 + 70 + 35
  view('a row in every phase', ALL_PAID, 400, 895, everyPhase),
  view('switched off, a row in every phase', ALL_PAID, 130, 135, everyPhase, false),
  view('switched off, no month paid: the same', NONE_PAID, 130, 135, everyPhase, false),
  // claimed 40: January is closed and December not asked for; open 30 + 35
  view(
    'switched off, a closed month',
    [[JAN, FEB], { [DEC]: 0, [FEB]: 28, [MAR]: 0 }],
    40,
    65,
    [
      row(DEC, [80, 80, 80, 20, 60, 50], 'closing'),
      row(JAN, [380, 380, 380, 0, 380, 380], 'closed'),
      row(FEB, [400, 400, 400, 15, 25, 5]),
    ],
    false,
  ),
  view('switched off, nothing used', PAID, 0, 0, [row(FEB, [600, 400, 400, 0, 0, 0])], false),
];

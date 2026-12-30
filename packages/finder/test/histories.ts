// KLF1, model half: random histories of one tenant's money over three months. The caller around the
// rows is played as design 4.3 has it: a ledger, a budget, an advertising side that spends and
// raises its limits by what `guardView` leaves it, and the facts of a grant made from the three.
// What must hold is worked out here from the events and the ledger, not through `money.ts`.
// Accounts outside UTC and killed jobs are the database's half (TLFM).
import { emptyShare, guardView, shareStep } from '../src/money.ts';
import type { GrantFacts, ShareEvent, ShareHold, ShareState } from '../src/types.ts';
import { mulberry32, picker } from './random.ts';

export type Step = typeof shareStep;
export interface BrokenHistory {
  /** The rule that does not hold. */
  name: string;
  /** `runHistories(seed, 1)` plays this history again. */
  seed: number;
  /** Events with the month of their row, and as a text what happened around them. */
  events: ([month: string, event: ShareEvent] | string)[];
  why: string;
}
/** What the accepted events of one row add up to. */
interface Ledger {
  holds: Map<string, { minor: number; state: ShareHold['state'] }>;
  reserved: number;
  charged: number;
  booked: number;
}

const MONTHS = ['2026-01', '2026-02', '2026-03'] as const;
const MOST_EVENTS = 40;
/** The most events of one action, repeated ones included. */
const ROOM = 8;
const ENDS = { charge: 'charged', release: 'released', lose: 'lost' } as const;

class Broken extends Error {}
function broken(name: string, why: string): never {
  const error = new Broken(why);
  error.name = name;
  throw error;
}
const total = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0);
const usedOf = (row: ShareState) => row.reservedMinor + row.chargedMinor;
const roomOf = (row: ShareState) => row.grantedMinor - usedOf(row);

/** One history; `events` and `counts` are filled while it runs, so a broken one can be shown. */
function play(
  seed: number,
  step: Step,
  events: BrokenHistory['events'],
  counts: { events: number; refused: number },
): void {
  const { below, pick, chance } = picker(mulberry32(seed));
  const between = (from: number, to: number) => from + below(to - from + 1);

  const rows: (ShareState | undefined)[] = [];
  const ledgers: Ledger[] = MONTHS.map(() => ({
    holds: new Map(),
    reserved: 0,
    charged: 0,
    booked: 0,
  }));
  let sent = 0;
  let now = 0;
  /** Between midnight and noon of the first the old month is not closed yet. */
  let turned = true;
  let isOn = true;
  let budget = between(300, 1200);
  let ceiling = chance(0.3) ? between(300, 1200) : null;
  let share = Math.floor((budget * between(5, 100)) / 100);
  const price = between(5, 60);
  const days = MONTHS.map(() => 0);
  /** Money received for each month, less what went back. */
  const money = MONTHS.map(() => 0);
  /** Advertising: what it may spend in each month, what it has spent and what of that is booked. */
  const limits = MONTHS.map(() => 0);
  const spent = MONTHS.map(() => 0);
  let spentBooked = 0;
  /** What a dispute or a fall of the budget took away of what was used already. */
  const gaps = { money: 0, budget: MONTHS.map(() => 0) };

  const note = (text: string) => events.push(text);
  const limitOfMonth = () => Math.min(budget, ceiling ?? budget);
  const isLive = (at: number) => rows[at] !== undefined && rows[at]?.phase !== 'closed';
  const live = () => MONTHS.flatMap((_, at) => (isLive(at) ? [at] : []));
  const isNear = (at: number) => at === now || at === now + 1;

  // ---------- what the caller reads ----------

  const received = () => total(money) - total(ledgers.map((l) => l.booked)) - spentBooked;
  const committed = () => total(limits) - spentBooked;
  /** The view of all rows, or of all but one. */
  function view(without?: number) {
    const others = MONTHS.map((month, at) => ({ month, at })).filter(({ at }) => at !== without);
    const asked = others.filter(({ at }) => isLive(at) || isNear(at));
    return guardView(
      others.flatMap(({ at }) => rows[at] ?? []),
      asked.map(({ month }) => month),
      Object.fromEntries(asked.map(({ month, at }) => [month, days[at] ?? 0])),
      isOn,
    );
  }
  const factsOf = (at: number): GrantFacts => ({
    paidDays: days[at] ?? 0,
    budgetMinor: budget,
    ceilingMinor: ceiling,
    accountsMinor: chance(0.03) ? null : (limits[at] ?? 0),
    receivedMinor: received(),
    committedMinor: chance(0.03) ? null : committed(),
    othersOpenMinor: view(at).openMinor,
  });

  // ---------- what must hold ----------

  /** Neither side together takes more than there is, but for what was taken away afterwards. */
  function checkTotals(tookAway = false): void {
    const used = ledgers.map((l) => l.reserved + l.charged);
    const over = total(used) + total(limits) - total(money);
    if (over > gaps.money && !tookAway) {
      broken('money', `${total(used)} used and ${total(limits)} advertising of ${total(money)}`);
    }
    gaps.money = Math.max(0, over);
    for (const [at, month] of MONTHS.entries()) {
      const above = (used[at] ?? 0) + (limits[at] ?? 0) - limitOfMonth();
      if (above > (gaps.budget[at] ?? 0) && !tookAway) {
        broken('budget', `${month}: ${used[at]} used and ${limits[at]} of ${limitOfMonth()}`);
      }
      gaps.budget[at] = Math.max(0, above);
    }
  }

  function checkRow(before: ShareState, after: ShareState, ledger: Ledger, event: ShareEvent) {
    const { plannedMinor: P, wantedMinor: W, grantedMinor: G } = after;
    const { reservedMinor: R, chargedMinor: C, bookedMinor: B, phase } = after;
    const amounts = [P, W, G, R, C, B];
    const shown = `${phase} ${amounts.join(' ')} after ${event.type}`;
    if (!amounts.every((n) => Number.isSafeInteger(n) && n >= 0)) broken('amounts', shown);
    if (!(B <= C && R + C <= G && G <= W && W <= P)) broken('order', shown);
    let [reserved, charged] = [0, 0];
    for (const hold of after.holds) {
      if (hold.state === 'reserved') reserved += hold.minor;
      if (hold.state === 'charged') charged += hold.minor;
    }
    if (R !== reserved || C !== charged) broken('holds', `${shown}: not the sums of the holds`);
    if (R !== ledger.reserved || C !== ledger.charged || B !== ledger.booked) {
      broken('holds', `${shown}, but ${ledger.reserved} ${ledger.charged} ${ledger.booked}`);
    }
    if (phase !== 'open' && P !== R + C) broken('phase', `${shown}: keeps more than is used`);
    if (phase === 'closed' && B !== P) broken('phase', `${shown}: closed with something open`);
    if (phase === 'closing' && R === 0 && B === C) broken('phase', `${shown}: not closed`);
    if (event.type !== 'grant' && roomOf(after) > roomOf(before)) broken('room', shown);
  }

  function checkGrant(before: ShareState, after: ShareState, facts: GrantFacts): void {
    const { accountsMinor, committedMinor, paidDays, budgetMinor, ceilingMinor } = facts;
    if (paidDays === 0 || accountsMinor === null || committedMinor === null) {
      broken('grant', 'granted without money or without a figure');
    }
    const byBudget = Math.min(budgetMinor, ceilingMinor ?? budgetMinor) - accountsMinor;
    const there = before.bookedMinor + facts.receivedMinor;
    const byMoney = there - committedMinor - facts.othersOpenMinor;
    const right = Math.max(usedOf(before), Math.min(before.wantedMinor, byBudget, byMoney));
    if (after.grantedMinor !== right) broken('grant', `${after.grantedMinor}, not ${right}`);
  }

  // ---------- one event ----------

  function count(ledger: Ledger, event: ShareEvent): void {
    if (event.type === 'book') ledger.booked += event.minor;
    if (event.type === 'hold') {
      if (ledger.holds.get(event.approachId)?.state === 'reserved') return;
      ledger.holds.set(event.approachId, { minor: event.priceMinor, state: 'reserved' });
      ledger.reserved += event.priceMinor;
    }
    if (event.type === 'charge' || event.type === 'release' || event.type === 'lose') {
      const hold = ledger.holds.get(event.approachId);
      if (hold?.state !== 'reserved') return;
      hold.state = ENDS[event.type];
      ledger.reserved -= hold.minor;
      if (event.type === 'charge') ledger.charged += hold.minor;
    }
  }

  function send(at: number, event: ShareEvent): void {
    const month = MONTHS[at] as string;
    const before = rows[at] ?? emptyShare(month);
    const ledger = ledgers[at] as Ledger;
    events.push([month, event]);
    sent += 1;
    counts.events += 1;
    const { state, refused } = step(before, event);
    if (refused) {
      counts.refused += 1;
      if (state !== before) broken('refused', `${refused} to ${event.type} and changed`);
    } else count(ledger, event);
    rows[at] = state;
    checkRow(before, state, ledger, event);
    if (event.type === 'grant' && !refused) checkGrant(before, state, event.facts);
    checkTotals();
    // A crash: the job runs again. A booking reads anew what is not booked, so it is not repeated.
    if (event.type === 'book' || sent >= MOST_EVENTS - ROOM || !chance(0.08)) return;
    note('crash, once more');
    events.push([month, event]);
    sent += 1;
    counts.events += 1;
    const again = step(state, event);
    if (again.refused) counts.refused += 1;
    if (JSON.stringify(again.state) !== JSON.stringify(state)) {
      broken('repeat', `${event.type} twice is not once`);
    }
  }

  // ---------- advertising ----------

  /** Advertising splits its limits again: never above what the view leaves, never below the spent. */
  function split(at: number, wish: number): void {
    const { claimedMinor, openMinor } = view();
    const own = limits[at] ?? 0;
    const free = received() - openMinor - committed();
    const most = Math.min(wish, limitOfMonth() - claimedMinor, own + free);
    limits[at] = Math.max(spent[at] ?? 0, most);
    note(`advertising ${MONTHS[at]}: ${own} to ${limits[at]}`);
    checkTotals();
  }
  /** Room for a share that rises: nothing is raised. */
  const makeRoom = () => {
    for (const at of [now, now + 1]) if (limits[at]) split(at, limits[at] ?? 0);
  };
  function advertise(): void {
    const at = days[now + 1] && chance(0.3) ? now + 1 : now;
    if (days[at]) split(at, between(0, budget));
    const left = (limits[now] ?? 0) - (spent[now] ?? 0);
    spent[now] = (spent[now] ?? 0) + below(left + 1);
    if (chance(0.3)) spentBooked = total(spent);
  }

  // ---------- lead finding ----------

  /** The daily run: the present plan first, the wish, room for it, then the grant. */
  function grant(at: number): void {
    const row = rows[at];
    if (!row || !isOn || (!days[at] && chance(0.9))) return;
    if (row.phase !== 'open' || row.plannedMinor !== share || chance(0.1)) {
      send(at, { type: 'plan', plannedMinor: share });
    }
    if ((rows[at]?.wantedMinor ?? 0) < share || chance(0.1)) {
      send(at, { type: 'want', wantedMinor: share });
    }
    if (chance(0.7)) makeRoom();
    if (chance(0.9)) send(at, { type: 'grant', facts: factsOf(at) });
  }
  function pay(at: number, paidDays: number): void {
    const amount = Math.ceil((budget * paidDays) / 31);
    money[at] = (money[at] ?? 0) + amount;
    days[at] = paidDays;
    note(`${amount} received for ${MONTHS[at]}, ${paidDays} days`);
    const plannedMinor = isOn ? share : 0;
    const newest = rows.findLast((row) => row !== undefined)?.wantedMinor ?? plannedMinor;
    const wantedMinor = at > now ? Math.min(newest, plannedMinor) : plannedMinor;
    send(at, { type: 'paid', paidDays, plannedMinor, wantedMinor });
    if (at <= now && chance(0.5)) advertise();
    grant(at);
  }
  function endHold(): void {
    const at = pick(live());
    const held = [...(ledgers[at]?.holds ?? [])].filter(([, hold]) => hold.state === 'reserved');
    const type = pick(['charge', 'charge', 'charge', 'charge', 'release', 'lose'] as const);
    if (held.length > 0) send(at, { type, approachId: pick(held)[0] });
  }
  function approach(): void {
    if (!isLive(now) || ((!isOn || !days[now]) && chance(0.9))) return;
    const approachId = `a${sent}`;
    send(now, { type: 'hold', approachId, priceMinor: price, paidDays: days[now] ?? 0 });
    const isHeld = ledgers[now]?.holds.has(approachId);
    if (isHeld && chance(0.5)) send(now, { type: 'charge', approachId });
  }
  const book = () => {
    const at = pick(live());
    const ledger = ledgers[at] as Ledger;
    send(at, { type: 'book', minor: ledger.charged - ledger.booked });
  };
  function fallTo(type: 'funds_fell' | 'budget_fell' | 'ceiling_fell'): void {
    checkTotals(true);
    for (const at of live()) send(at, { type, facts: factsOf(at) });
  }
  function dispute(): void {
    const at = pick(MONTHS.flatMap((_, i) => (money[i] ? [i] : [])));
    if (at === undefined) return;
    const had = money[at] ?? 0;
    const back = chance(0.5) ? had : between(1, had);
    money[at] = had - back;
    if (back === had) days[at] = 0;
    note(`a dispute takes ${back} of ${MONTHS[at]}`);
    fallTo('funds_fell');
  }
  function newLimit(): void {
    if (chance(0.5)) {
      budget = between(200, 1200);
      note(`budget ${budget}`);
      fallTo('budget_fell');
    } else {
      ceiling = chance(0.2) ? null : between(200, 1200);
      note(`ceiling ${ceiling}`);
      fallTo('ceiling_fell');
    }
  }
  function decide(): void {
    share = below(limitOfMonth() + 1);
    for (const at of live()) if (at >= now) grant(at);
  }
  function stopOrStart(): void {
    isOn = !isOn;
    note(isOn ? 'a new start' : 'lead finding stops');
    if (isOn) decide();
    else for (const at of live()) send(at, { type: 'stop' });
  }
  /** Midnight of the first, and noon: the new month is decided anew, the old one closes. */
  function clock(): void {
    if (turned) {
      now += 1;
      turned = false;
      note(`${MONTHS[now]} begins`);
      return;
    }
    turned = true;
    limits[now - 1] = spent[now - 1] ?? 0;
    note(`noon, advertising is out of ${MONTHS[now - 1]}`);
    send(now, { type: 'month_turned', plannedMinor: isOn ? share : 0 });
    if (rows[now - 1]) send(now - 1, { type: 'close' });
    if (chance(0.8)) grant(now);
  }
  function payNext(): void {
    const at = MONTHS.findIndex((_, i) => i <= now + 1 && i >= now && !days[i]);
    if (at >= 0) pay(at, at > now ? 28 : between(1, 28));
  }
  /** What a late or a mistaken job may send to any row that is there. */
  function oddEvent(): void {
    const at = pick(MONTHS.flatMap((_, i) => (rows[i] ? [i] : [])));
    const approachId = pick([...(ledgers[at]?.holds.keys() ?? []), 'nobody']);
    const paidDays = days[at] ?? 0;
    send(
      at,
      pick<() => ShareEvent>([
        () => ({ type: 'hold', approachId, priceMinor: price, paidDays }),
        () => ({ type: 'hold', approachId: 'free', priceMinor: 0, paidDays }),
        () => ({ type: pick(['charge', 'release', 'lose']), approachId }),
        () => ({ type: 'book', minor: between(1, 50) }),
        () => ({ type: 'want', wantedMinor: pick([-1, 0.5, budget * 2]) }),
        () => ({ type: 'grant', facts: factsOf(at) }),
      ])(),
    );
  }

  const actions: [number, () => void][] = [
    [40, approach],
    [16, endHold],
    [8, book],
    [16, advertise],
    [12, () => grant(now)],
    [4, decide],
    [5, newLimit],
    [4, dispute],
    [3, stopOrStart],
    [16, payNext],
    [5, oddEvent],
  ];
  const often = actions.flatMap(([weight, action]) => Array<() => void>(weight).fill(action));

  pay(0, between(1, 31));
  const last = between(3 * ROOM, MOST_EVENTS - ROOM);
  // The clock moves at the same places of every history, so that each sees all three months.
  const moves = [0.3, 0.4, 0.65, 0.75].map((part) => part * last);
  while (sent < last) {
    if (sent >= (moves[0] ?? last)) {
      moves.shift();
      clock();
    } else pick(often)();
  }
}

/** Plays `count` histories, the first with `seed`, each next one with the next number. */
export function runHistories(
  seed: number,
  count: number,
  step: Step = shareStep,
): { histories: number; events: number; refused: number; broken: BrokenHistory[] } {
  const counts = { events: 0, refused: 0 };
  const found: BrokenHistory[] = [];
  for (let own = seed; own < seed + count; own += 1) {
    const events: BrokenHistory['events'] = [];
    try {
      play(own, step, events, counts);
    } catch (error) {
      const isRule = error instanceof Broken;
      const why = isRule ? error.message : String(error);
      found.push({ name: isRule ? error.name : 'thrown', seed: own, events, why });
    }
  }
  return { histories: count, events: counts.events, refused: counts.refused, broken: found };
}

// The money model of the share (design 4.3): one row, one tenant's share in one UTC month, and what
// the advertising guard sees of all rows. Pure: a state is never changed in place, and a refused
// event gives back the very same object.
//
// Always true: booked <= charged; reserved + charged <= granted <= wanted <= planned. The room for a
// new hold (granted - reserved - charged) rises through `grant` alone.
import type { GrantFacts, ShareEvent, ShareHold, ShareRefusal, ShareState } from './types.ts';

export function emptyShare(month: string): ShareState {
  return {
    month,
    phase: 'open',
    plannedMinor: 0,
    wantedMinor: 0,
    grantedMinor: 0,
    reservedMinor: 0,
    chargedMinor: 0,
    bookedMinor: 0,
    holds: [],
  };
}

/** Held or charged: no lowering and no fall goes below it. */
const usedOf = (state: ShareState): number => state.reservedMinor + state.chargedMinor;

const isAmount = (minor: number): boolean => Number.isSafeInteger(minor) && minor >= 0;

/** Paid days that are missing or no number count as an unpaid month. */
const isPaid = (days: number | undefined): boolean => days !== undefined && days > 0;

/** Money that is there or was booked already, and money that others need: the second bound. */
function fundsBound(state: ShareState, facts: GrantFacts): number | null {
  const there = state.bookedMinor + facts.receivedMinor;
  const needed = (facts.committedMinor ?? 0) + facts.othersOpenMinor;
  const bound = there - needed;
  return [there, needed, bound].every(Number.isSafeInteger) ? bound : null;
}

/**
 * The largest amount both bounds allow, as a whole amount and not as an addition to what is granted;
 * may be negative. null: a figure is not known.
 */
function boundOf(state: ShareState, facts: GrantFacts): number | null {
  const funds = fundsBound(state, facts);
  if (facts.accountsMinor === null || facts.committedMinor === null || funds === null) return null;
  const limit = Math.min(facts.budgetMinor, facts.ceilingMinor ?? facts.budgetMinor);
  return Math.min(limit - facts.accountsMinor, funds);
}

function amountsAreGood(state: ShareState, event: ShareEvent): boolean {
  switch (event.type) {
    case 'paid':
      return isAmount(event.plannedMinor) && isAmount(event.wantedMinor);
    case 'plan':
    case 'month_turned':
      return isAmount(event.plannedMinor);
    case 'want':
      return isAmount(event.wantedMinor);
    case 'book':
      return isAmount(event.minor);
    case 'hold':
      // Below 1 the price is not set: that is said later.
      return event.priceMinor < 1 || isAmount(event.priceMinor);
    case 'grant':
    case 'funds_fell':
    case 'budget_fell':
    case 'ceiling_fell': {
      const { budgetMinor, ceilingMinor, accountsMinor, committedMinor } = event.facts;
      return (
        [budgetMinor, event.facts.othersOpenMinor].every(isAmount) &&
        [ceilingMinor, accountsMinor, committedMinor].every((n) => n === null || isAmount(n)) &&
        Number.isSafeInteger(event.facts.receivedMinor) &&
        fundsBound(state, event.facts) !== null
      );
    }
    default:
      return true;
  }
}

/** The refusals that come before the event's own, in their order. */
function refusalOf(state: ShareState, event: ShareEvent): ShareRefusal | null {
  if (!amountsAreGood(state, event)) return 'bad_amount';
  switch (event.type) {
    case 'plan':
    case 'paid':
    case 'want':
    case 'month_turned':
    case 'grant':
    case 'hold':
      if (state.phase === 'closing' || state.phase === 'closed') return 'closed';
      if (state.phase === 'stopped' && event.type !== 'plan') return 'not_running';
  }
  if (event.type === 'paid' || event.type === 'hold') {
    return isPaid(event.paidDays) ? null : 'not_paid';
  }
  if (event.type === 'grant') {
    if (!isPaid(event.facts.paidDays)) return 'not_paid';
    if (boundOf(state, event.facts) === null) return 'unknown';
  }
  return null;
}

/** New wishes, never below what is used. What was granted may fall with them, never rise. */
function withWishes(state: ShareState, planned: number, wanted: number): ShareState {
  const used = usedOf(state);
  const wantedMinor = Math.max(Math.min(wanted, planned), used);
  return {
    ...state,
    plannedMinor: Math.max(planned, used),
    wantedMinor,
    grantedMinor: Math.min(state.grantedMinor, wantedMinor),
  };
}

/** Only what is used stays: a stop and the end of the month. */
const cutToUsed = (state: ShareState): ShareState => withWishes(state, 0, 0);

function withHold(state: ShareState, hold: ShareHold): ShareState {
  const others = state.holds.filter((one) => one.approachId !== hold.approachId);
  const holds = [...others, hold];
  const sum = (kind: ShareHold['state']): number =>
    holds.reduce((total, one) => (one.state === kind ? total + one.minor : total), 0);
  return { ...state, reservedMinor: sum('reserved'), chargedMinor: sum('charged'), holds };
}

function reserve(state: ShareState, approachId: string, minor: number): ShareState | ShareRefusal {
  const known = state.holds.find((one) => one.approachId === approachId)?.state;
  if (known === 'reserved') return state;
  if (known === 'charged') return 'already_charged';
  if (known === 'lost') return 'already_lost';
  if (minor < 1) return 'price_not_set';
  if (minor > state.grantedMinor - usedOf(state)) return 'share_used';
  return withHold(state, { approachId, minor, state: 'reserved' });
}

function endHold(
  state: ShareState,
  approachId: string,
  end: 'charged' | 'released' | 'lost',
): ShareState | ShareRefusal {
  const hold = state.holds.find((one) => one.approachId === approachId);
  if (hold?.state === end) return state;
  if (hold?.state !== 'reserved') {
    if (end === 'charged' || state.phase === 'closed') return 'no_hold';
    if (hold?.state === 'charged') return 'already_charged';
    return hold?.state === 'lost' ? 'already_lost' : 'no_hold';
  }
  const ended = withHold(state, { ...hold, state: end });
  if (end === 'charged') return ended;
  // The money may have been taken away while it was held: it comes back through `grant` alone.
  const lowered = { ...ended, grantedMinor: ended.grantedMinor - hold.minor };
  return state.phase === 'open' ? lowered : cutToUsed(lowered);
}

/** The row after an event that passed `refusalOf`, or the event's own refusal. */
function apply(state: ShareState, event: ShareEvent): ShareState | ShareRefusal {
  const { phase, wantedMinor, grantedMinor } = state;
  switch (event.type) {
    case 'plan': {
      const planned = event.plannedMinor;
      if (phase === 'stopped' && planned === 0) return state;
      const wanted = Math.min(wantedMinor, planned);
      return { ...withWishes(state, planned, wanted), phase: 'open' };
    }
    case 'paid':
      return withWishes(state, event.plannedMinor, event.wantedMinor);
    case 'month_turned':
      return withWishes(state, event.plannedMinor, event.plannedMinor);
    case 'want': {
      const wanted = Math.min(event.wantedMinor, state.plannedMinor);
      return { ...state, wantedMinor: Math.max(wantedMinor, wanted) };
    }
    case 'grant': {
      const bound = boundOf(state, event.facts) ?? 0;
      return { ...state, grantedMinor: Math.max(usedOf(state), Math.min(wantedMinor, bound)) };
    }
    case 'funds_fell':
    case 'budget_fell':
    case 'ceiling_fell': {
      if (phase !== 'open') return state;
      const bound = isPaid(event.facts.paidDays) ? (boundOf(state, event.facts) ?? 0) : 0;
      return { ...state, grantedMinor: Math.max(usedOf(state), Math.min(grantedMinor, bound)) };
    }
    case 'hold':
      return reserve(state, event.approachId, event.priceMinor);
    case 'charge':
      return endHold(state, event.approachId, 'charged');
    case 'release':
      return endHold(state, event.approachId, 'released');
    case 'lose':
      return endHold(state, event.approachId, 'lost');
    case 'book':
      if (event.minor > state.chargedMinor - state.bookedMinor) return 'above_charged';
      return { ...state, bookedMinor: state.bookedMinor + event.minor };
    case 'stop':
      return phase === 'open' ? { ...cutToUsed(state), phase: 'stopped' } : state;
    case 'close':
      return phase === 'open' || phase === 'stopped'
        ? { ...cutToUsed(state), phase: 'closing' }
        : state;
  }
}

/** One event of one row. A refused event changes nothing. */
export function shareStep(
  state: ShareState,
  event: ShareEvent,
): { state: ShareState; refused: ShareRefusal | null } {
  const next = refusalOf(state, event) ?? apply(state, event);
  if (typeof next === 'string') return { state, refused: next };
  // A month that is over closes with its last hold and its last booking, never before: nobody would
  // see a charge that is not booked in a closed row.
  const ended =
    next.phase === 'closing' && next.reservedMinor === 0 && next.bookedMinor === next.chargedMinor;
  return { state: ended ? { ...next, phase: 'closed' } : next, refused: null };
}

/**
 * What the advertising guard takes off its limits (`claimedMinor`, the highest over `months`) and off
 * the money received (`openMinor`). `paidDays` holds every month that has a row not closed, and the
 * present and the next month; for the other rows of a `grant` it lacks the month of the row itself.
 * A sum above the safe integers is returned as it is: `shareStep` refuses it as `bad_amount`.
 */
export function guardView(
  states: readonly ShareState[],
  months: readonly string[],
  paidDays: Readonly<Record<string, number>>,
  isOn: boolean,
): { claimedMinor: number; openMinor: number } {
  const rows = new Map(states.map((state) => [state.month, state]));
  const latest = [...rows.keys()].reduce((a, b) => (a > b ? a : b), '');
  const newest = isOn ? (rows.get(latest)?.wantedMinor ?? 0) : 0;

  const claimedOf = (month: string): number => {
    const row = rows.get(month);
    if (!row) return newest;
    if (row.phase === 'closed') return 0;
    return isOn ? Math.max(row.wantedMinor, row.grantedMinor) : usedOf(row);
  };
  const keptOf = (row: ShareState): number =>
    isOn && isPaid(paidDays[row.month])
      ? Math.max(row.plannedMinor, row.wantedMinor, row.grantedMinor)
      : usedOf(row);

  let openMinor = 0;
  for (const row of rows.values()) {
    if (row.phase !== 'closed') openMinor += keptOf(row) - row.bookedMinor;
  }
  for (const [month, days] of Object.entries(paidDays)) {
    if (isPaid(days) && !rows.has(month)) openMinor += newest;
  }
  return { claimedMinor: Math.max(0, ...months.map(claimedOf)), openMinor };
}

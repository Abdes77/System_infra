// What a server knows and gives to the kernel: its copy of the campaigns kept with `itemAfter`, the figures it
// read, the changes on their way. Written from the duties of a caller in autobuild/SPEC.md (Q41.110, Q41.112,
// decision 30) and the comments of the exported functions.
import {
  type AdsPlatform,
  type Change,
  type ChangeAction,
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  itemAfter,
} from '../../src/index.ts';
import { beginOf, dayAt, dayNumber, dayText, firstOf, instant, monthOf, weekOf } from './days.ts';
import { PAGES } from './pages.ts';

export interface Known {
  item: GuardItem;
  /** The last day whose row stands in `item.days`. */
  filled: number;
  /** Lowered while it may have been paused: a start waits until the day after `since`. */
  wasCut: boolean;
  readonly life: number | null;
}

export interface Flight {
  change: Change;
  /** The minute of the verdict. */
  readonly sentAt: number;
  readonly campaignId: string;
}

export interface Account {
  readonly id: string;
  readonly platform: AdsPlatform;
  readonly origin: 'managed' | 'connected';
  readonly currency: string;
  readonly zone: string;
  readonly born: number;
  /** Rows from the week that holds the first of the month on, so that no week is cut. */
  readonly fromWeek: boolean;
  /** Spent before `born`, by people. */
  readonly earlier: number;
  limit: number;
  readAt: number | null;
  shown: Map<string, Map<number, number>>;
  known: Map<string, Known>;
  flights: Flight[];
}

export interface Tenant {
  accounts: Account[];
  currency: string;
  total: number;
  funds: { receivedMinor: number; currency: string } | null;
  isStopped: boolean;
  /** Account currency to the tenant's, as text, for the months the accounts stand in. */
  rates(now: number): Record<string, string>;
}

const last = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

/** Gives every day up to today its row: the budget of a campaign that runs. */
export function fill(known: Known, today: number): void {
  const { item } = known;
  if (today <= known.filled) return;
  const runs = item.status === 'active' && (item.dailyMinor ?? 0) > 0;
  if (runs) {
    const end = item.endDay === null ? today : Math.min(today, dayNumber(item.endDay));
    const budget = item.dailyMinor ?? 0;
    let { days } = item;
    for (let day = known.filled + 1; day <= end; day++) {
      const text = dayText(day);
      const row = days.find((other) => other.day === text);
      if (row === undefined) days = [...days, { day: text, maxMinor: budget }];
      else if (row.maxMinor < budget)
        days = days.map((other) => (other === row ? { day: text, maxMinor: budget } : other));
    }
    known.item = { ...item, days };
  }
  known.filled = today;
}

/** A day whose figure is final. */
export const isSettled = (account: Account, day: number): boolean =>
  account.readAt !== null &&
  beginOf(account.zone, day + 1) + PAGES[account.platform].settles * 60 <= account.readAt;

export function fromOf(account: Account, today: number): number {
  let from = firstOf(monthOf(today));
  if (account.fromWeek) from = weekOf(from, PAGES[account.platform].startsOn);
  // the first day that is not settled: a figure is final four days after its day at the latest
  let open = account.readAt === null ? account.born : dayAt(account.zone, account.readAt) - 5;
  while (isSettled(account, open)) open++;
  return Math.min(from, Math.max(open, account.born));
}

export function flightsOf(account: Account, campaignId: string): Flight[] {
  return account.flights.filter((flight) => flight.campaignId === campaignId);
}

/** The rows of both, of each day the higher one. */
function higherDays(a: GuardItem['days'], b: GuardItem['days']): GuardItem['days'] {
  const most = new Map(a.map(({ day, maxMinor }) => [day, maxMinor]));
  for (const { day, maxMinor } of b) most.set(day, Math.max(maxMinor, most.get(day) ?? 0));
  return [...most].map(([day, maxMinor]) => ({ day, maxMinor }));
}

function itemNow(account: Account, known: Known, now: number, today: number): GuardItem {
  fill(known, today);
  let { item } = known;
  // of a change on its way only the days count: what it is after it, the kernel works out itself. Each may have
  // worked or got lost, so a day has the highest budget of all that can be: a cut that got lost before a start
  // lowers no day of it
  const looks = new Map([['', item]]);
  for (const { change, sentAt } of flightsOf(account, item.id))
    for (const look of [...looks.values()]) {
      const after = itemAfter(look, change.action, {
        sentAt: instant(sentAt),
        confirmedAt: instant(now),
        platform: account.platform,
        timeZone: account.zone,
      });
      const key = `${after.status} ${after.dailyMinor}`;
      const same = looks.get(key);
      looks.set(key, same ? { ...after, days: higherDays(same.days, after.days) } : after);
    }
  if (looks.size > 1) {
    let { days } = item;
    for (const look of looks.values()) days = higherDays(days, look.days);
    item = { ...item, days };
  }
  if (known.life !== null) {
    let read = 0;
    for (const minor of account.shown.get(item.id)?.values() ?? []) read += minor;
    item = { ...item, lifetimeLeftMinor: Math.max(0, known.life - read) };
  }
  return item;
}

function accountNow(account: Account, now: number): GuardAccount {
  const today = dayAt(account.zone, now);
  const from = fromOf(account, today);
  const spend: GuardAccount['spend'] = [];
  let spentBeforeMinor = account.earlier;
  for (const [itemId, days] of account.shown)
    for (const [day, minor] of days)
      if (day < from) spentBeforeMinor += minor;
      else spend.push({ itemId, day: dayText(day), minor });
  return {
    id: account.id,
    platform: account.platform,
    origin: account.origin,
    currency: account.currency,
    timeZone: account.zone,
    mode: 'automatic',
    stopped: false,
    limitMinor: account.limit,
    figuresReadAt: account.readAt === null ? null : instant(account.readAt),
    from: dayText(from),
    spend,
    spentBeforeMinor,
    items: [...account.known.values()].map((known) => itemNow(account, known, now, today)),
  };
}

export function inputOf(tenant: Tenant, now: number, changes: Change[]): GuardInput {
  return {
    now: instant(now),
    stopped: tenant.isStopped,
    total: { limitMinor: tenant.total, currency: tenant.currency, rates: tenant.rates(now) },
    funds: tenant.funds,
    accounts: tenant.accounts.map((account) => accountNow(account, now)),
    inFlight: tenant.accounts.flatMap(({ flights }) => flights.map(({ change }) => change)),
    changes,
    approved: [],
  };
}

/** The outcome of a change is known: the platform took it between its verdict and now. */
export function record(account: Account, flight: Flight, now: number): void {
  account.flights = account.flights.filter((other) => other !== flight);
  const { action } = flight.change;
  const today = dayAt(account.zone, now);
  if (action.kind === 'create_campaign') {
    const id = flight.campaignId;
    account.known.set(id, {
      item: {
        id,
        ours: true,
        status: 'paused',
        dailyMinor: action.campaign.dailyMinor,
        lifetimeLeftMinor: null,
        endDay: action.endDay,
        days: [],
        since: null,
        edits: [],
      },
      filled: today - 1,
      wasCut: false,
      life: null,
    });
    // now that it has an id, the start that waits for it names it
    for (const other of flightsOf(account, id))
      if (other.change.action.kind === 'set_status')
        other.change = {
          ...other.change,
          action: { ...other.change.action, objectId: id },
        };
    return;
  }
  const known = account.known.get(flight.campaignId);
  if (known === undefined) throw new Error(`no campaign ${flight.campaignId}`);
  fill(known, today);
  known.item = itemAfter(known.item, action, {
    sentAt: instant(flight.sentAt),
    confirmedAt: instant(now),
    platform: account.platform,
    timeZone: account.zone,
  });
}

/** The least and the most a campaign's budget and end day may be now, and whether it may run or be paused. */
export function mayBe(account: Account, known: Known) {
  const { item } = known;
  const actions: ChangeAction[] = flightsOf(account, item.id).map(({ change }) => change.action);
  const budgets = [item.dailyMinor ?? 0];
  const ends = [item.endDay === null ? Number.POSITIVE_INFINITY : dayNumber(item.endDay)];
  const states = [item.status === 'active'];
  for (const action of actions) {
    if (action.kind === 'set_budget') budgets.push(action.toMinor);
    if (action.kind === 'set_end_day') ends.push(dayNumber(action.toDay));
    if (action.kind === 'set_status') states.push(action.status === 'active');
  }
  return {
    budgets,
    ends,
    leastBudget: Math.min(...budgets),
    mostBudget: Math.max(...budgets),
    firstEnd: Math.min(...ends),
    lastEnd: Math.max(...ends),
    active: states.includes(true),
    paused: states.includes(false),
    /** As the last change leaves it. */
    willRun: last(states) === true,
    isMoving: actions.length > 0,
  };
}

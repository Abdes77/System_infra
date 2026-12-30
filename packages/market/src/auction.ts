// The rules of an auction (Q56.1811 to Q56.1813). Pure functions; times are whole milliseconds and
// amounts whole minor units. A database repeats these rules, so every edge here is exact.
import type { Issue, IssueCode } from './parse.ts';

export type Steps =
  | Readonly<{ kind: 'fixed'; step: number }>
  | Readonly<{ kind: 'table'; rows: readonly Readonly<{ from: number; step: number }>[] }>;

export type AuctionState = 'planned' | 'open' | 'closed' | 'cancelled';

export type Auction = Readonly<{
  state: AuctionState;
  startsAt: number;
  endsAt: number;
  extended: number;
  start: number;
  reserve: number | null;
  steps: Steps;
  currency: string;
  high: number | null;
  bids: number;
}>;

export type BidRefusal =
  | 'not_open'
  | 'too_late'
  | 'own_listing'
  | 'currency'
  | 'too_low'
  | 'too_high';

const MAX_AMOUNT = 1_000_000_000_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const MIN_LENGTH = HOUR;
const MAX_LENGTH = 14 * DAY;
const MAX_AHEAD = 60 * DAY;
const MAX_ROWS = 12;
const LAST = 120_000;
const MAX_EXTENSIONS = 60;
const MAX_ISSUES = 100;
const MAX_NAME = 40;

/** The least amount that the next bid may be. */
export function nextBid({ start, high, steps }: Pick<Auction, 'start' | 'high' | 'steps'>): number {
  if (high === null) return start;
  if (steps.kind === 'fixed') return high + steps.step;
  let step = 0;
  for (const row of steps.rows) {
    if (row.from > high) break;
    step = row.step;
  }
  return high + step;
}

type Path = readonly (string | number)[];

/** At most 40 characters of a name, never half of one. */
function cut(name: string | number): string | number {
  if (typeof name === 'number') return name;
  return [...name.slice(0, 2 * MAX_NAME)].slice(0, MAX_NAME).join('');
}

type Report = (path: Path, code: IssueCode) => void;

/**
 * The own members of a plain object, each read once; null when `value` is no plain object. A member
 * that is not in `names` is reported.
 */
function membersOf(
  value: unknown,
  path: Path,
  names: readonly string[] | null,
  report: Report,
): Map<string, unknown> | null {
  const proto: object | null =
    typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : null;
  const plain =
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (proto === null ||
      (Object.getPrototypeOf(proto) === null && Object.hasOwn(proto, 'isPrototypeOf')));
  if (!plain) {
    report(path, value === undefined ? 'missing' : 'wrong_type');
    return null;
  }
  const out = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || (names !== null && !names.includes(key))) {
      report([...path, String(key)], 'unknown_member');
    } else {
      out.set(key, (value as Record<string, unknown>)[key]);
    }
  }
  return out;
}

/** A whole number between `min` and `max`, both allowed; null after reporting anything else. */
function whole(
  value: unknown,
  path: Path,
  min: number,
  max: number,
  report: Report,
): number | null {
  if (typeof value !== 'number') report(path, value === undefined ? 'missing' : 'wrong_type');
  else if (!Number.isInteger(value)) report(path, 'not_whole');
  else if (value < min || value > max) report(path, 'out_of_range');
  else return value;
  return null;
}

function checkRows(value: unknown, path: Path, report: Report): void {
  if (!Array.isArray(value)) {
    report(path, value === undefined ? 'missing' : 'wrong_type');
    return;
  }
  const length: unknown = value.length;
  // A proxy may give any length; one that is no count would leave the rows unread.
  if (typeof length !== 'number' || !Number.isInteger(length)) {
    report(path, 'not_readable');
    return;
  }
  if (length < 1) report(path, 'too_few');
  if (length > MAX_ROWS) report(path, 'too_many');
  if (length < 1 || length > MAX_ROWS) return;
  for (const key of Reflect.ownKeys(value)) {
    if (key === 'length') continue;
    if (typeof key === 'string' && /^(0|[1-9]\d?)$/.test(key) && Number(key) < length) continue;
    report([...path, String(key)], 'unknown_member');
  }
  let before: number | null = null;
  for (let i = 0; i < length; i += 1) {
    const row = membersOf(value[i], [...path, i], ['from', 'step'], report);
    if (!row) continue;
    const from = whole(row.get('from'), [...path, i, 'from'], 0, MAX_AMOUNT, report);
    whole(row.get('step'), [...path, i, 'step'], 1, MAX_AMOUNT, report);
    if (from === null) continue;
    if (i === 0 && from !== 0) report([...path, i, 'from'], 'out_of_range');
    if (before !== null && from <= before) report([...path, i, 'from'], 'not_rising');
    before = from;
  }
}

function checkSteps(value: unknown, report: Report): void {
  const path = ['steps'];
  // The kind says which other member there may be, so the names are checked after it is read.
  const steps = membersOf(value, path, null, report);
  if (!steps) return;
  const kind = steps.get('kind');
  if (kind !== 'fixed' && kind !== 'table') {
    const code =
      kind === undefined ? 'missing' : typeof kind === 'string' ? 'bad_form' : 'wrong_type';
    report([...path, 'kind'], code);
    return;
  }
  const own = kind === 'fixed' ? 'step' : 'rows';
  for (const name of steps.keys()) {
    if (name !== 'kind' && name !== own) report([...path, name], 'unknown_member');
  }
  if (kind === 'fixed') whole(steps.get('step'), [...path, 'step'], 1, MAX_AMOUNT, report);
  else checkRows(steps.get('rows'), [...path, 'rows'], report);
}

function checkMembers(plan: unknown, now: number, report: Report): void {
  const names = ['startsAt', 'endsAt', 'start', 'reserve', 'steps'];
  const members = membersOf(plan, [], names, report);
  if (!members) return;
  const any = Number.MAX_SAFE_INTEGER;
  const startsAt = whole(members.get('startsAt'), ['startsAt'], -any, any, report);
  const endsAt = whole(members.get('endsAt'), ['endsAt'], -any, any, report);
  // Without a whole `now` no start time can be judged, so none passes.
  if (
    startsAt !== null &&
    !(Number.isInteger(now) && startsAt >= now && startsAt - now <= MAX_AHEAD)
  ) {
    report(['startsAt'], 'out_of_range');
  }
  if (startsAt !== null && endsAt !== null) {
    const length = endsAt - startsAt;
    if (length < MIN_LENGTH || length > MAX_LENGTH) report(['endsAt'], 'out_of_range');
  }
  const start = whole(members.get('start'), ['start'], 1, MAX_AMOUNT, report);
  const reserve = members.get('reserve');
  if (reserve !== null) whole(reserve, ['reserve'], start ?? 1, MAX_AMOUNT, report);
  checkSteps(members.get('steps'), report);
}

/** Whether `plan` may become an auction at `now`. It never throws, whatever the input is. */
export function checkAuctionPlan(
  plan: unknown,
  now: number,
): { ok: true } | { ok: false; issues: Issue[] } {
  const issues: Issue[] = [];
  const report: Report = (path, code) => {
    if (issues.length >= MAX_ISSUES) return;
    issues.push({ path: path.map(cut), code });
  };
  try {
    checkMembers(plan, now, report);
  } catch {
    return { ok: false, issues: [{ path: [], code: 'not_readable' }] };
  }
  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}

/**
 * The end and the number of extensions after a bid at `bidAt`: a bid in the last 120,000 ms moves the
 * end to 120,000 ms after it, at most 60 times.
 */
export function auctionEnd(
  { endsAt, extended }: Pick<Auction, 'endsAt' | 'extended'>,
  bidAt: number,
): { endsAt: number; extended: number } {
  const moves = bidAt < endsAt && bidAt + LAST > endsAt && extended < MAX_EXTENSIONS;
  return moves ? { endsAt: bidAt + LAST, extended: extended + 1 } : { endsAt, extended };
}

/**
 * Whether a bid counts, asked in the order of `BidRefusal`. A `planned` auction is `not_open` whatever
 * the time: the caller first moves it to `open` by its own clock. The highest bidder may raise his own
 * bid, and an amount above the next step counts as it is.
 */
export function checkBid(
  a: Auction,
  bid: Readonly<{ amount: number; currency: string; own: boolean }>,
  now: number,
):
  | { ok: true; endsAt: number; extended: number; reached: boolean }
  | { ok: false; code: BidRefusal } {
  const { amount, currency, own } = bid;
  const no = (code: BidRefusal) => ({ ok: false as const, code });
  if (a.state !== 'open' || !Number.isInteger(now) || now < a.startsAt) return no('not_open');
  if (now >= a.endsAt) return no('too_late');
  if (own) return no('own_listing');
  if (currency !== a.currency) return no('currency');
  if (amount !== Number.POSITIVE_INFINITY) {
    if (!Number.isInteger(amount) || amount < 1 || amount < nextBid(a)) return no('too_low');
  }
  if (amount > MAX_AMOUNT) return no('too_high');
  const reached = a.reserve === null || amount >= a.reserve;
  return { ok: true, ...auctionEnd(a, now), reached };
}

export function auctionResult({
  high,
  reserve,
  bids,
}: Pick<Auction, 'high' | 'reserve' | 'bids'>): 'sold' | 'not_reached' | 'no_bids' {
  if (bids === 0 || high === null) return 'no_bids';
  return reserve === null || high >= reserve ? 'sold' : 'not_reached';
}

/** What others may read of an auction. The reserve is in no answer of this function. */
export function shownState({ high, bids, reserve, endsAt }: Auction): {
  high: number | null;
  bids: number;
  reserve: 'none' | 'reached' | 'not_yet';
  endsAt: number;
} {
  const reached = high !== null && reserve !== null && high >= reserve;
  return {
    high,
    bids,
    reserve: reserve === null ? 'none' : reached ? 'reached' : 'not_yet',
    endsAt,
  };
}

/** The end after a stop of `stoppedMs`: later by that time. */
export function resumed(
  { endsAt }: Pick<Auction, 'endsAt'>,
  stoppedMs: number,
): { endsAt: number } {
  const counts = Number.isInteger(stoppedMs) && stoppedMs > 0;
  return { endsAt: counts ? endsAt + stoppedMs : endsAt };
}

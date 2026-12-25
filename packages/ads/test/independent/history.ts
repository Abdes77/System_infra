// One history: a tenant with its accounts over two to four months, a server that asks the kernel, platforms
// that spend all they may, and a referee who adds up what was really spent (design 4.1, 4.10; Q41.129).
import {
  type AdsPlatform,
  type Change,
  type ChangeAction,
  fundedUntil,
  type GuardInput,
  type GuardVerdict,
  guardChanges,
  largestBudget,
  largestDaily,
  largestMovableDaily,
  watchSpend,
  worstCase,
} from '../../src/index.ts';
import {
  beginOf,
  DAY,
  dayAt,
  dayNumber,
  dayText,
  firstOf,
  instant,
  leftInWeek,
  monthOf,
} from './days.ts';
import { PAGES } from './pages.ts';
import { type Campaign, Platform, type Wish } from './platform.ts';
import { type Dice, dice as diceOf } from './random.ts';
import {
  type Account,
  type Flight,
  fill,
  flightsOf,
  fromOf,
  inputOf,
  isSettled,
  type Known,
  mayBe,
  record,
  type Tenant,
} from './server.ts';

/** A guard with a hole, to show that the referee sees one. */
export const HOLES = [
  'no_next_month',
  'no_in_flight',
  'no_left_month',
  'free_cut',
  'no_moved_end',
  'no_funds',
] as const;
export type Hole = (typeof HOLES)[number];

export interface Told {
  violations: string[];
  counts: Record<string, number>;
}

const LOOSE = 50_000_000_000;
const PLATFORMS: AdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const ZONES = [
  'UTC',
  'Europe/Amsterdam',
  'America/New_York',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'America/St_Johns',
  'Africa/Cairo',
  'America/Santiago',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'Pacific/Chatham',
];
const PAIRS = [
  ['Europe/Amsterdam', 'America/New_York'],
  ['Pacific/Kiritimati', 'Pacific/Pago_Pago'],
  ['Asia/Tokyo', 'Europe/Amsterdam', 'America/New_York'],
  ['Pacific/Auckland', 'America/Los_Angeles'],
];
/** Digits behind the point (ISO 4217). */
const DIGITS: Record<string, number> = { EUR: 2, USD: 2, JPY: 0, KWD: 3, SEK: 2 };
const CAPS = ['month_cap', 'next_month_cap', 'total_cap', 'next_total_cap', 'funds'];
const CAPS_OF = {
  account: ['month_cap', 'next_month_cap'],
  total: ['total_cap', 'next_total_cap'],
  funds: ['funds'],
};
const isCapped = ({ reasons }: GuardVerdict, caps = CAPS) =>
  reasons.some((reason) => caps.includes(reason));
const isPause = ({ kind, ...rest }: ChangeAction) =>
  kind === 'set_status' && 'status' in rest && rest.status !== 'active';

/** What a limit was at the last raise, by the month in which its account stood then. */
type Marks = { month: number; minor: number }[];
const markOf = (marks: Marks, month: number): number | null => {
  for (let i = marks.length - 1; i >= 0; i--) {
    const mark = marks[i];
    if (mark !== undefined && mark.month <= month) return mark.minor;
  }
  return null;
};

interface Truth {
  ofMonth: Map<number, number>;
  ever: number;
  marks: Marks;
  /** The least that `worstCase` said the account can cost, since the last change to it but a pause. */
  said: Map<number, number>;
  saidEver: number | null;
  /** What the guard counted for a month at the last change that it takes for a raise. */
  counted: Map<number, number>;
  /** By campaign: the local day of its last raise. */
  raised: Map<string, number>;
  /** From this minute on nothing of ours may spend. */
  stillFrom: number;
}

export class History {
  readonly told: Told = { violations: [], counts: {} };
  readonly #dice: Dice;
  readonly #hole: Hole | null;
  /** The platforms keep the rule of a day alone, and the watchdog looks. */
  readonly #isWatched: boolean;
  /** Answers come days late, and the same campaign is asked about again and again. */
  readonly #isSlow: boolean;
  readonly #platform: Platform;
  readonly #tenant: Tenant;
  readonly #truth = new Map<string, Truth>();
  readonly #totals: Marks = [];
  #fundsMark: number | null = null;
  #fundsCounted: number | null = null;
  #managedEver = 0;
  readonly #rates = new Map<string, bigint>();
  #events: { minute: number; order: number; run: () => void }[] = [];
  #order = 0;
  #now = 0;
  #end = 0;
  #names = 0;
  #lastLook = -1;
  readonly #lanes = new Map<string, { arrives: number; works: number; known: number }>();

  constructor(seed: number, number: number, hole: Hole | null = null) {
    this.#dice = diceOf(seed, number);
    this.#hole = hole;
    this.#isWatched = hole === null && this.#dice.chance(0.15);
    this.#isSlow = !this.#isWatched && this.#dice.chance(0.3);
    this.#platform = new Platform(
      this.#dice,
      { dayRuleOnly: this.#isWatched, isGreedy: this.#isSlow },
      (campaign, minor) => this.#spent(campaign, minor),
    );
    this.#tenant = this.#newTenant();
  }

  play(): Told {
    try {
      while (this.#events.length > 0) {
        const event = this.#take();
        if (event.minute > this.#end) break;
        this.#now = event.minute;
        event.run();
        if (this.told.violations.length > 0) break;
      }
    } catch (error) {
      this.#wrong(`threw: ${error instanceof Error ? (error.stack ?? error.message) : error}`);
    }
    return this.told;
  }

  // ---------- the referee ----------

  #count(what: string, n = 1): void {
    this.told.counts[what] = (this.told.counts[what] ?? 0) + n;
  }

  #wrong(what: string): void {
    this.told.violations.push(`${instant(this.#now)} ${what}`);
  }

  #truthOf(accountId: string): Truth {
    const truth = this.#truth.get(accountId);
    if (truth === undefined) throw new Error(`no account ${accountId}`);
    return truth;
  }

  #spent(campaign: Campaign, minor: number): void {
    const truth = this.#truthOf(campaign.accountId);
    const month = monthOf(campaign.today);
    const ofMonth = (truth.ofMonth.get(month) ?? 0) + minor;
    truth.ofMonth.set(month, ofMonth);
    truth.ever += minor;
    const where = `${campaign.id} at ${campaign.platform} in ${campaign.accountId}, ${dayText(campaign.today)}`;
    const mark = markOf(truth.marks, month);
    if (mark !== null) this.#count('account_checks');
    if (mark !== null && ofMonth > mark)
      this.#wrong(`account month: ${where}: ${ofMonth} spent, limit ${mark}`);
    const total = markOf(this.#totals, month);
    if (total !== null && this.#totalSpent(month) > this.#inTotal(total)) {
      const parts = this.#tenant.accounts.map(
        ({ id, currency }) => `${this.#truthOf(id).ofMonth.get(month) ?? 0} ${currency}`,
      );
      this.#wrong(`total month: ${where}: ${parts.join(' + ')} spent, limit ${total}`);
    }
    const account = this.#account(campaign.accountId);
    if (account.origin === 'managed') {
      this.#managedEver += minor;
      if (this.#fundsMark !== null && this.#managedEver > this.#fundsMark)
        this.#wrong(`funds: ${where}: ${this.#managedEver} spent, funds ${this.#fundsMark}`);
    }
    if (this.#hole === null && !this.#isWatched) {
      const counted = truth.counted.get(month);
      if (counted !== undefined && ofMonth > counted)
        this.#wrong(`counted: ${where}: ${ofMonth} spent, the guard counted ${counted}`);
      if (
        account.origin === 'managed' &&
        this.#fundsCounted !== null &&
        this.#managedEver > this.#fundsCounted
      )
        this.#wrong(
          `counted ever: ${where}: ${this.#managedEver} spent, counted ${this.#fundsCounted}`,
        );
      const said = truth.said.get(month);
      if (said !== undefined && ofMonth > said)
        this.#wrong(`worst case: ${where}: ${ofMonth} spent, said at most ${said}`);
      if (truth.saidEver !== null && truth.ever > truth.saidEver)
        this.#wrong(`until the end: ${where}: ${truth.ever} spent, said ${truth.saidEver}`);
    }
    if (campaign.ours) {
      const raised = truth.raised.get(campaign.id);
      if (raised !== undefined && campaign.today > raised + 35)
        this.#wrong(`dead system: ${where}: last raised on ${dayText(raised)}`);
      if (this.#now > truth.stillFrom) this.#wrong(`stop: ${where}: spends though stopped`);
    }
  }

  /** In millionths of a thousandth of a major unit of the tenant's currency, exact. */
  #totalSpent(month: number): bigint {
    let sum = 0n;
    for (const { id, currency } of this.#tenant.accounts) {
      const minor = this.#truthOf(id).ofMonth.get(month);
      if (minor === undefined) continue;
      sum +=
        BigInt(minor) * this.#rate(currency, month) * 10n ** BigInt(6 - (DIGITS[currency] ?? 2));
    }
    return sum;
  }
  #inTotal(minor: number): bigint {
    return BigInt(minor) * 1_000_000n * 10n ** BigInt(6 - (DIGITS[this.#tenant.currency] ?? 2));
  }

  /** The rate of a month in millionths; no two are more than 9 % apart. */
  #rate(currency: string, month: number): bigint {
    if (currency === this.#tenant.currency) return 1_000_000n;
    const key = `${currency} ${month}`;
    let rate = this.#rates.get(key);
    if (rate === undefined) {
      const least = { EUR: 1.08, USD: 0.93, JPY: 0.0063, KWD: 3.2, SEK: 0.091 }[currency] ?? 1;
      rate = BigInt(
        Math.floor(least * (1 + this.#dice.pick([0, 0.09, this.#dice.next() * 0.09])) * 1e6),
      );
      this.#rates.set(key, rate);
    }
    return rate;
  }

  // ---------- the clock ----------

  #at(minute: number, run: () => void): void {
    const events = this.#events;
    events.push({ minute, order: this.#order++, run });
    for (let i = events.length - 1; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (!this.#isBefore(i, parent)) break;
      this.#swap(i, parent);
      i = parent;
    }
  }
  #take() {
    const events = this.#events;
    const [first] = events;
    const end = events.pop();
    if (first === undefined || end === undefined) throw new Error('no event');
    if (events.length > 0) {
      events[0] = end;
      for (let i = 0; ; ) {
        let least = i;
        for (const child of [2 * i + 1, 2 * i + 2])
          if (child < events.length && this.#isBefore(child, least)) least = child;
        if (least === i) break;
        this.#swap(i, least);
        i = least;
      }
    }
    return first;
  }
  #isBefore(a: number, b: number): boolean {
    const [x, y] = [this.#events[a], this.#events[b]];
    if (x === undefined || y === undefined) return false;
    return x.minute < y.minute || (x.minute === y.minute && x.order < y.order);
  }
  #swap(a: number, b: number): void {
    const [x, y] = [this.#events[a], this.#events[b]];
    if (x === undefined || y === undefined) return;
    this.#events[a] = y;
    this.#events[b] = x;
  }

  // ---------- the tenant ----------

  #account(id: string): Account {
    const account = this.#tenant.accounts.find((other) => other.id === id);
    if (account === undefined) throw new Error(`no account ${id}`);
    return account;
  }

  #newTenant(): Tenant {
    const dice = this.#dice;
    // the edge everything happens around: a month end, often that of February
    const year = dice.whole(2026, 2033);
    const month = year * 12 + dice.pick([0, 1, 1, 2, 3, 6, 9, 11, dice.whole(0, 11)]);
    const edge = firstOf(month);
    const opening = edge - dice.pick([1, 3, dice.whole(1, 34), dice.whole(1, 34)]);
    const zones = dice.chance(0.45) ? dice.shuffled(dice.pick(PAIRS)) : null;
    const count = zones?.length ?? dice.pick([1, 1, 2, 2, 3]);
    const alone = dice.pick(ZONES);
    const isMixed = dice.chance(0.5);
    const currency = dice.pick(['EUR', 'USD', 'EUR', 'KWD', 'JPY']);
    const isAnyCurrency = dice.chance(0.3);
    const favourite = dice.pick(PLATFORMS);
    const moneyOfManaged = isAnyCurrency
      ? dice.pick(['EUR', 'USD', 'JPY', 'KWD', 'SEK'])
      : currency;
    const accounts = Array.from({ length: count }, (_, i): Account => {
      const origin = this.#isWatched || dice.chance(0.6) ? 'managed' : 'connected';
      const born = opening - 1 - dice.pick([0, dice.whole(0, 40), dice.whole(0, 40)]);
      const account: Account = {
        id: `account-${i}`,
        platform: dice.chance(0.4) ? favourite : dice.pick(PLATFORMS),
        origin,
        currency:
          origin === 'managed'
            ? moneyOfManaged
            : isAnyCurrency
              ? dice.pick(['EUR', 'USD', 'JPY', 'KWD', 'SEK'])
              : currency,
        zone: zones?.[i] ?? (isMixed ? dice.pick(ZONES) : alone),
        born,
        fromWeek: dice.chance(0.6),
        earlier: origin === 'connected' && dice.chance(0.4) ? dice.whole(1, 90_000) : 0,
        limit: LOOSE,
        readAt: null,
        shown: new Map(),
        known: new Map(),
        flights: [],
      };
      this.#truth.set(account.id, {
        ofMonth: new Map(),
        ever: account.earlier,
        marks: [],
        said: new Map(),
        saidEver: null,
        counted: new Map(),
        raised: new Map(),
        stillFrom: Number.POSITIVE_INFINITY,
      });
      return account;
    });
    const tenant: Tenant = {
      accounts,
      currency,
      total: LOOSE,
      funds: { receivedMinor: LOOSE, currency: moneyOfManaged },
      isStopped: false,
      rates: (now) => {
        const rates: Record<string, string> = {};
        const months = new Set(accounts.map(({ zone }) => monthOf(dayAt(zone, now))));
        for (const { currency: from } of accounts) {
          if (from === currency) continue;
          let most = 0n;
          for (const one of months) {
            const rate = this.#rate(from, one);
            if (rate > most) most = rate;
          }
          const given = (most * 110n + 99n) / 100n;
          rates[from] = `${given / 1_000_000n}.${String(given % 1_000_000n).padStart(6, '0')}`;
        }
        return rates;
      },
    };
    this.#schedule(accounts, opening, edge);
    return tenant;
  }

  #schedule(accounts: Account[], opening: number, edge: number): void {
    const dice = this.#dice;
    const first = opening * DAY + dice.whole(0, 2 * DAY);
    const span = dice.pick([12, 30, 45]) * DAY;
    // two whole months after the last question, the first of them after a February now and then
    this.#end = firstOf(monthOf(Math.floor((first + span) / DAY)) + 3) * DAY;
    if (this.#isWatched) this.#end = first + span + 20 * DAY;
    for (const account of accounts) this.#open(account, first);
    for (const account of accounts) {
      const days = (day: number) => {
        const dawn = beginOf(account.zone, day);
        this.#at(dawn, () => {
          for (const campaign of this.#campaignsOf(account)) this.#platform.dawn(campaign, day);
          this.#spendAll(account, false);
          days(day + 1);
        });
        this.#at(beginOf(account.zone, day + 1) - 1, () => this.#spendAll(account, true));
      };
      days(account.born + 1);
      // the figures: read a few times a day, or never, or until they stop
      const fate = this.#isWatched ? 1 : dice.next();
      if (fate >= 0.1) {
        const stops = fate < 0.2 ? first + dice.whole(0, span) : Number.POSITIVE_INFINITY;
        const every = dice.pick([180, 400, 700, 1300]);
        const read = () => {
          if (this.#now > Math.min(stops, first + span + 2 * DAY)) return;
          if (!dice.chance(0.1)) this.#read(account);
          this.#at(this.#now + dice.whole(every - 60, every + 60), read);
        };
        if (!this.#isWatched)
          this.#at(Math.max(beginOf(account.zone, account.born), first - 6 * DAY), read);
      }
    }
    for (let i = dice.whole(5, 16); i > 0; i--)
      this.#at(this.#momentOf(accounts, first, span, edge), () => this.#ask(null));
    if (!this.#isWatched && dice.chance(0.2))
      this.#at(first + dice.whole(0, span), () => this.#stop());
    if (this.#isWatched) this.#at(first, () => this.#look());
  }

  /** Mostly around a midnight that matters. */
  #momentOf(accounts: Account[], first: number, span: number, edge: number): number {
    const dice = this.#dice;
    const kind = dice.next();
    const zone = dice.pick(accounts).zone;
    let minute = first + dice.whole(0, span);
    if (kind < 0.45) {
      const month = monthOf(edge) + dice.pick([0, 0, 0, 1]);
      const midnights = accounts.map((account) => beginOf(account.zone, firstOf(month)));
      const [low, high] = [Math.min(...midnights), Math.max(...midnights)];
      minute =
        dice.chance(0.4) && high > low
          ? dice.whole(low, high)
          : beginOf(zone, firstOf(month)) +
            dice.pick([-dice.whole(1, 130), -dice.whole(1, 130), dice.whole(0, 90)]);
      if (dice.chance(0.2)) minute -= dice.whole(0, 3) * DAY;
    } else if (kind < 0.7) {
      const day = dayAt(zone, minute);
      const starts = dice.pick<0 | 1>([0, 1]);
      minute =
        beginOf(zone, day + (dice.chance(0.5) ? leftInWeek(day, starts) : 1)) +
        dice.pick([-dice.whole(1, 130), -dice.whole(1, 130), dice.whole(0, 90)]);
    }
    return Math.min(Math.max(minute, first), first + span);
  }

  /** What already runs when the kernel comes. */
  #open(account: Account, first: number): void {
    const dice = this.#dice;
    if (this.#isWatched) return;
    const opening = dayAt(account.zone, first);
    const theirs = account.origin === 'connected' ? dice.pick([0, 1, 1, 2]) : 0;
    const ours = dice.pick([0, 1, 1, 2]);
    for (let i = 0; i < theirs + ours; i++) {
      const isOurs = i >= theirs;
      const id = `campaign-${this.#names++}`;
      const budget = this.#someBudget();
      const life = !isOurs && dice.chance(0.25) ? budget * dice.whole(5, 60) : null;
      const daily = life !== null && dice.chance(0.5) ? null : budget;
      let end: number | null = opening + dice.whole(0, 35);
      if (!isOurs && dice.chance(0.7)) end = null;
      if (isOurs && account.origin === 'connected' && dice.chance(0.2)) end = null;
      const active = dice.chance(0.8);
      this.#platform.add(
        {
          id,
          accountId: account.id,
          platform: account.platform,
          ours: isOurs,
          active,
          budget: daily,
          end,
          today: account.born,
        },
        life,
      );
      account.known.set(id, {
        item: {
          id,
          ours: isOurs,
          status: active ? 'active' : 'paused',
          dailyMinor: daily,
          lifetimeLeftMinor: life,
          endDay: end === null ? null : dayText(end),
          days: [],
          since: null,
          edits: [],
        },
        filled: account.born - 1,
        wasCut: false,
        life,
      });
    }
  }

  #someBudget(): number {
    const dice = this.#dice;
    return dice.pick([dice.whole(3, 60), dice.whole(200, 5000), 1000, dice.whole(1000, 100_000)]);
  }

  #campaignsOf(account: Account): Campaign[] {
    return [...this.#platform.campaigns.values()].filter(
      ({ accountId }) => accountId === account.id,
    );
  }
  #spendAll(account: Account, isDusk: boolean): void {
    for (const campaign of this.#campaignsOf(account))
      this.#platform.spend(campaign, this.#now, isDusk);
  }

  // ---------- the server ----------

  #read(account: Account): void {
    const now = this.#now;
    const late = PAGES[account.platform].late;
    const lag = this.#isWatched
      ? this.#dice.pick([late, late, this.#dice.whole(0, late)])
      : this.#dice.pick([0, late, 5 * DAY]);
    account.readAt = now;
    const shown = new Map<string, Map<number, number>>();
    for (const campaign of this.#campaignsOf(account)) {
      const days = new Map<number, number>();
      for (const [day, list] of campaign.spent) {
        const isFinal = isSettled(account, day);
        let minor = 0;
        for (const [minute, part] of list) if (isFinal || minute <= now - lag) minor += part;
        if (minor > 0 || this.#dice.chance(0.5)) days.set(day, minor);
      }
      shown.set(campaign.id, days);
    }
    account.shown = shown;
    this.#spendAll(account, false);
  }

  #change(account: Account, action: ChangeAction, isSafety = false): Change {
    return {
      key: `change-${this.#names++}`,
      accountId: account.id,
      platform: account.platform,
      action,
      basis: isSafety
        ? { kind: 'safety', cause: 'limit', at: instant(this.#now) }
        : { kind: 'runner', day: dayText(Math.floor(this.#now / DAY)) },
      reason: { code: 'independent', figures: {} },
    };
  }

  #state(changes: Change[] = []): GuardInput {
    return inputOf(this.#tenant, this.#now, changes);
  }

  /** The guard as the server calls it, or one with a hole. */
  #guard(input: GuardInput): GuardVerdict[] {
    const hole = this.#hole;
    let given = input;
    if (hole === 'no_in_flight') given = { ...input, inFlight: [] };
    if (hole === 'no_moved_end')
      given = {
        ...input,
        accounts: input.accounts.map((account) => ({
          ...account,
          items: account.items.map((item) =>
            item.since?.endDayMoved ? { ...item, since: null } : item,
          ),
        })),
      };
    const verdicts = guardChanges(given);
    this.#count('guard_calls');
    if (verdicts.length !== input.changes.length) this.#wrong('not one verdict per change');
    if (hole === null && this.#dice.chance(0.05)) this.#sameAgain(input, verdicts);
    const passes: Partial<Record<Hole, string[]>> = {
      no_next_month: ['next_month_cap', 'next_total_cap'],
      no_funds: ['funds'],
      no_left_month: ['total_cap'],
      free_cut: CAPS,
    };
    const free = hole === null ? undefined : passes[hole];
    if (free === undefined) return verdicts;
    return verdicts.map((verdict, i) => {
      const action = input.changes[i]?.action;
      const isCut = action?.kind === 'set_budget' && action.toMinor < action.fromMinor;
      if (verdict.verdict !== 'refused' || !verdict.reasons.every((one) => free.includes(one)))
        return verdict;
      if (hole === 'no_left_month' && verdict.worstCase !== null) return verdict;
      if (hole === 'free_cut' && !isCut) return verdict;
      return { ...verdict, verdict: 'allowed', reasons: [] };
    });
  }

  /** Any order of the lists, and the same answer to the byte; the input stays as it was. */
  #sameAgain(input: GuardInput, verdicts: GuardVerdict[]): void {
    const dice = this.#dice;
    const before = JSON.stringify(input);
    const other: GuardInput = {
      ...input,
      inFlight: dice.shuffled(input.inFlight),
      accounts: dice.shuffled(
        input.accounts.map((account) => ({
          ...account,
          spend: dice.shuffled(account.spend),
          items: dice.shuffled(
            account.items.map((item) => ({
              ...item,
              days: dice.shuffled(item.days),
              edits: dice.shuffled(item.edits),
            })),
          ),
        })),
      ),
    };
    this.#count('shuffled');
    if (JSON.stringify(guardChanges(other)) !== JSON.stringify(verdicts))
      this.#wrong(`another order, another answer: ${JSON.stringify(verdicts)}`);
    if (JSON.stringify(input) !== before) this.#wrong('the input was changed');
  }

  /** Asks for one campaign or for any; often again soon after, as someone in a hurry does. */
  #ask(only: string | null): void {
    const dice = this.#dice;
    const account =
      this.#tenant.accounts.find(({ known }) => only !== null && known.has(only)) ??
      dice.pick(this.#tenant.accounts);
    if (dice.chance(0.4) && account.readAt !== null) this.#read(account);
    const changes: Change[] = [];
    const ids: string[] = [];
    const propose = (where: Account, id: string | null) => {
      for (const [campaignId, action] of this.#actions(where, id, ids)) {
        changes.push(this.#change(where, action));
        ids.push(campaignId);
      }
    };
    propose(account, only);
    if (dice.chance(0.3)) propose(dice.pick(this.#tenant.accounts), null);
    if (changes.length > 0) {
      this.#setLimits(account, changes);
      const input = this.#state(changes);
      this.#answer(changes, ids, this.#guard(input));
      const [id] = ids;
      if (id !== undefined && dice.chance(this.#isSlow ? 0.7 : 0.4)) {
        const wait = this.#isSlow
          ? dice.pick([dice.whole(1, 90), dice.whole(1, 14) * DAY, dice.whole(1, 14) * DAY])
          : dice.pick([dice.whole(1, 20), dice.whole(20, 90), dice.whole(60, 600)]);
        this.#at(this.#now + wait, () => this.#ask(id));
      }
    }
    if (!this.#isWatched && dice.chance(0.08)) this.#moneyGoes(dice.whole(0, 90));
  }

  /** A refund, a dispute or a lower limit, mostly between a verdict and its answer. */
  #moneyGoes(wait: number): void {
    this.#at(this.#now + wait, () => {
      const dice = this.#dice;
      const { funds } = this.#tenant;
      const share = dice.next();
      if (funds !== null && dice.chance(0.6))
        this.#tenant.funds = { ...funds, receivedMinor: Math.floor(funds.receivedMinor * share) };
      else if (dice.chance(0.5)) this.#tenant.total = Math.floor(this.#tenant.total * share);
      else dice.pick(this.#tenant.accounts).limit *= 0;
    });
  }

  /** Limits that are met exactly: asked with all the money there is, then set to what the guard counted. */
  #setLimits(account: Account, changes: Change[]): void {
    const dice = this.#dice;
    const tenant = this.#tenant;
    if (this.#isWatched) {
      if (tenant.total === LOOSE) this.#limitsOnce();
      return;
    }
    if (dice.chance(0.25)) return;
    const loose = this.#loosened(this.#state(changes));
    const verdicts = guardChanges(loose);
    const at = dice.whole(0, changes.length - 1);
    const [change, verdict] = [changes[at], verdicts[at]];
    if (change === undefined || !verdict?.worstCase) return;
    const { worstCase: cost } = verdict;
    const which = dice.pick(['account', 'account', 'total', 'funds'] as const);
    if (which === 'account')
      this.#account(change.accountId).limit = Math.max(cost.accountMinor, cost.accountNextMinor);
    else if (which === 'total') tenant.total = Math.max(cost.totalMinor, cost.totalNextMinor);
    else if (cost.fundsNeededMinor !== null && tenant.funds !== null)
      tenant.funds = { ...tenant.funds, receivedMinor: cost.fundsNeededMinor };
    if (dice.chance(0.5)) {
      // the others give no room to hide in, but do not hold it back either
      if (which !== 'account' && account.limit < LOOSE) account.limit = LOOSE;
      if (which !== 'total') tenant.total = LOOSE;
      if (which !== 'funds' && tenant.funds !== null)
        tenant.funds = { ...tenant.funds, receivedMinor: LOOSE };
    }
    if (changes.length > 1 || this.#hole !== null) return;
    this.#exactly(loose, which, change, cost);
  }

  #loosened(input: GuardInput): GuardInput {
    return {
      ...input,
      stopped: false,
      total: { ...input.total, limitMinor: LOOSE * 2 },
      funds: input.funds && { ...input.funds, receivedMinor: LOOSE * 2 },
      accounts: input.accounts.map((account) => ({ ...account, limitMinor: LOOSE * 2 })),
    };
  }

  /** What was counted fits to the unit, and one less holds a start back. */
  #exactly(
    loose: GuardInput,
    which: 'account' | 'total' | 'funds',
    change: Change,
    cost: NonNullable<GuardVerdict['worstCase']>,
  ): void {
    if (which === 'funds' && this.#account(change.accountId).origin === 'connected') return;
    const need = {
      account: Math.max(cost.accountMinor, cost.accountNextMinor),
      total: Math.max(cost.totalMinor, cost.totalNextMinor),
      funds: cost.fundsNeededMinor ?? 0,
    }[which];
    const withLimit = (minor: number): GuardInput => ({
      ...loose,
      total: which === 'total' ? { ...loose.total, limitMinor: minor } : loose.total,
      funds:
        which === 'funds' && loose.funds ? { ...loose.funds, receivedMinor: minor } : loose.funds,
      accounts: loose.accounts.map((account) =>
        which === 'account' && account.id === change.accountId
          ? { ...account, limitMinor: minor }
          : account,
      ),
    });
    this.#count('met_exactly');
    const [fits] = guardChanges(withLimit(need));
    if (fits === undefined || isCapped(fits, CAPS_OF[which]))
      this.#wrong(`met exactly, ${which} ${need}: ${JSON.stringify([change.action, fits])}`);
    const { action } = change;
    if (need <= 0 || action.kind !== 'set_status' || action.status !== 'active') return;
    const [tight] = guardChanges(withLimit(need - 1));
    if (tight === undefined || tight.verdict !== 'refused' || !isCapped(tight, CAPS_OF[which]))
      this.#wrong(`one unit over, ${which} ${need - 1}: ${JSON.stringify([change.action, tight])}`);
  }

  // ---------- what the server wants ----------

  #actions(account: Account, only: string | null, taken: string[]): [string, ChangeAction][] {
    const dice = this.#dice;
    const today = dayAt(account.zone, this.#now);
    const ours = [...account.known.values()].filter(
      ({ item }) => item.ours && item.status !== 'removed' && !taken.includes(item.id),
    );
    const known =
      ours.find(({ item }) => item.id === only) ?? (ours.length > 0 ? dice.pick(ours) : null);
    if (known === null || (only === null && ours.length < 4 && dice.chance(0.2)))
      return this.#newCampaign(account, today);
    const { item } = known;
    const state = mayBe(account, known);
    const budget = (): ChangeAction | null => {
      const toMinor = this.#newBudget(account, known, state.leastBudget);
      return toMinor < 1 || item.dailyMinor === null
        ? null
        : { kind: 'set_budget', objectId: item.id, fromMinor: item.dailyMinor, toMinor };
    };
    const end = (): ChangeAction => ({
      kind: 'set_end_day',
      objectId: item.id,
      fromDay: item.endDay,
      toDay: this.#newEnd(account, item.endDay, today),
    });
    const status = (to: 'active' | 'paused' | 'removed'): ChangeAction => ({
      kind: 'set_status',
      objectId: item.id,
      planKey: null,
      status: to,
    });
    const list: (ChangeAction | null)[] = [];
    const roll = dice.next();
    if (state.willRun) {
      if (roll < 0.13) list.push(status(dice.chance(0.9) ? 'paused' : 'removed'));
      else if (roll < 0.6) list.push(budget());
      else if (roll < 0.9) list.push(end());
      else list.push(budget(), end());
    } else if (roll < 0.2) list.push(budget());
    else if (roll < 0.3) list.push(end());
    else {
      if (state.lastEnd < today || state.lastEnd > today + 35) list.push(end());
      if (this.#mayStart(account, known, today)) list.push(status('active'));
      else if (list.length === 0) list.push(budget());
    }
    return list.filter((one) => one !== null).map((one) => [item.id, one]);
  }

  /** Lowered while paused: it starts only on a day after `since` (decision 30). */
  #mayStart(account: Account, known: Known, today: number): boolean {
    if (!known.wasCut) return true;
    const isLowering = flightsOf(account, known.item.id).some(
      ({ change }) => change.action.kind === 'set_budget',
    );
    const { since } = known.item;
    if (isLowering || (since !== null && dayNumber(since.day) >= today)) return false;
    known.wasCut = false;
    return true;
  }

  #newBudget(account: Account, known: Known, least: number): number {
    const dice = this.#dice;
    const { item } = known;
    const now = item.dailyMinor ?? 0;
    const roll = dice.next();
    if (roll < 0.2) {
      const endDay = dice.chance(0.3)
        ? dayText(dayAt(account.zone, this.#now) + dice.whole(1, 35))
        : undefined;
      const input = this.#state();
      const most = largestBudget(input, account.id, item.id, endDay);
      this.#count('largest_budget');
      if (this.#hole === null && endDay === undefined) this.#isLargest(input, account, known, most);
      // with limits out of reach the answer is no budget anyone sets
      return most > 10_000_000 ? this.#someBudget() : most;
    }
    if (roll < 0.55) return Math.max(1, Math.floor(now * dice.pick([0.95, 0.7, 0.3, 0.99])));
    if (roll < 0.62) return dice.pick([now, least]);
    return Math.ceil(now * dice.pick([1.01, 1.2, 2, 3 * dice.next() + 1])) + 1;
  }

  /** The guard finds no cap for the answer, and one for the next higher budget. */
  #isLargest(input: GuardInput, account: Account, known: Known, most: number): void {
    const { item } = known;
    const reasonsOf = (toMinor: number) =>
      guardChanges({
        ...input,
        changes: [
          this.#change(account, {
            kind: 'set_budget',
            objectId: item.id,
            fromMinor: item.dailyMinor ?? 0,
            toMinor,
          }),
        ],
      })[0];
    if (most > 0) {
      const fits = reasonsOf(most);
      if (fits === undefined || isCapped(fits))
        this.#wrong(`largestBudget ${most}: ${JSON.stringify(fits)}`);
    }
    const next = reasonsOf(most + 1);
    // how often it may be changed, or a stop, hides the caps
    if (next?.verdict === 'allowed' && most < account.limit && item.dailyMinor !== null)
      this.#wrong(`largestBudget ${most}, and ${most + 1} fits: ${JSON.stringify([item, next])}`);
  }

  #newEnd(account: Account, now: string | null, today: number): string {
    const dice = this.#dice;
    const roll = dice.next();
    if (roll < 0.15 && now !== null) return now;
    if (roll < 0.35 && account.origin === 'managed') {
      const until = fundedUntil(this.#state());
      this.#count('funded_until');
      if (until !== null) return until;
    }
    if (roll < 0.38) return dayText(today + 36);
    return dayText(today + dice.pick([35, dice.whole(0, 35), dice.whole(20, 35)]));
  }

  #newCampaign(account: Account, today: number): [string, ChangeAction][] {
    const dice = this.#dice;
    const id = `campaign-${this.#names++}`;
    const { platform } = account;
    const plan = {
      platform,
      limitMinor: dice.whole(10, 400_000),
      spentThisMonthMinor: 0,
      startDay: dayText(today),
    };
    const largest = dice.chance(0.5)
      ? largestDaily(plan)
      : largestMovableDaily({ ...plan, moveBy: dice.whole(1, 28) });
    const dailyMinor = Math.max(1, dice.chance(0.3) ? largest : this.#someBudget());
    const create: ChangeAction = {
      kind: 'create_campaign',
      planKey: id,
      marker: 'aaaaaaaaaaaa',
      endDay: dayText(today + dice.whole(1, 35)),
      campaign: {
        key: id,
        accountId: account.id,
        platform,
        kind: 'feed',
        name: id,
        dailyMinor,
        startDay: dayText(today),
        endDay: null,
        bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
        targeting: {
          places: [],
          excludedPlaces: [],
          languages: [],
          ageMin: null,
          ageMax: null,
          gender: 'all',
          targets: [],
        },
        categories: [],
        localServices: false,
        negativeKeywords: [],
      },
    };
    const start: ChangeAction = {
      kind: 'set_status',
      objectId: null,
      planKey: id,
      status: 'active',
    };
    return dice.chance(0.8)
      ? [
          [id, create],
          [id, start],
        ]
      : [[id, create]];
  }

  // ---------- what the guard says, and what comes of it ----------

  #answer(changes: Change[], ids: string[], verdicts: GuardVerdict[]): void {
    let raised = false;
    let isAlone = true;
    changes.forEach((change, i) => {
      const [verdict, id] = [verdicts[i], ids[i]];
      if (verdict === undefined || id === undefined) return;
      const { action } = change;
      this.#count(verdict.verdict);
      for (const reason of verdict.reasons) this.#count(reason);
      if (isPause(action) && verdict.verdict !== 'allowed')
        this.#wrong(`a pause is held: ${JSON.stringify(verdict)}`);
      const isStart = action.kind === 'set_status' && action.status === 'active';
      if (verdict.verdict !== 'allowed') return;
      if (isStart && this.#tenant.isStopped) this.#wrong('a start though stopped');
      if (this.#isWatched && this.#wouldPause(change)) return;
      raised = this.#mark(change, id, verdict, isAlone) || raised;
      isAlone = false;
      this.#send(change, id);
    });
    if (changes.length > 0) this.#listen();
    if (raised && this.#isWatched) this.#look();
  }

  /** The watchdog's word on a change that is not sent yet, as if it were on its way. */
  #wouldPause(change: Change): boolean {
    if (isPause(change.action)) return false;
    this.#count('asked_the_watchdog');
    const input = this.#state();
    return watchSpend({ ...input, inFlight: [...input.inFlight, change] }).some(
      ({ verdict }) => verdict === 'pause',
    );
  }

  /**
   * Remembers the limits as they were at the last raise. Tells whether it was one. `isAlone`: nothing of the same
   * answer was sent before it, so that the guard, asked once more, sees what it saw then.
   */
  #mark(change: Change, id: string, { worstCase: told }: GuardVerdict, isAlone: boolean): boolean {
    const { action } = change;
    const account = this.#account(change.accountId);
    const truth = this.#truthOf(account.id);
    if (isPause(action) || action.kind === 'create_campaign') return false;
    const month = monthOf(dayAt(account.zone, this.#now));
    const isFree = this.#saysNoRaise(change);
    if (isFree) this.#count('no_raise');
    else {
      truth.said.clear();
      truth.saidEver = null;
      truth.counted.clear();
      if (account.origin === 'managed') this.#fundsCounted = told?.fundsNeededMinor ?? null;
      if (told !== null) {
        truth.counted.set(month, told.accountMinor);
        truth.counted.set(month + 1, told.accountNextMinor);
      }
    }
    const known = account.known.get(id);
    const state = known && mayBe(account, known);
    const isRaise =
      action.kind === 'set_status' ||
      (action.kind === 'set_budget' && action.toMinor > (state?.leastBudget ?? 0)) ||
      (action.kind === 'set_end_day' && dayNumber(action.toDay) > (state?.firstEnd ?? 0));
    const today = dayAt(account.zone, this.#now);
    // a cut that was judged as a raise (E4) is one (Q41.129); one that raises nothing brings no new limit. Where
    // the referee does not ask which it was, the higher of both limits counts
    const isAsked = isAlone && this.#hole === null && !this.#isWatched;
    const isJudged = isRaise || (isAsked && !isFree);
    const put = (marks: Marks, minor: number, from = month) => {
      const before = markOf(marks, from);
      if (isJudged) marks.push({ month: from, minor });
      else if (!isAsked && before !== null)
        marks.push({ month: from, minor: Math.max(before, minor) });
    };
    put(truth.marks, account.limit);
    // what nobody can add up was not judged: a raise that costs nothing in the month others have left
    // already (Q41.118) says nothing of that month's total
    const latest = Math.max(
      ...this.#tenant.accounts.map(({ zone }) => monthOf(dayAt(zone, this.#now))),
    );
    put(this.#totals, this.#tenant.total, told === null ? latest : month);
    const received = this.#tenant.funds?.receivedMinor ?? 0;
    if (account.origin === 'managed') {
      if (isJudged) this.#fundsMark = received;
      else if (!isAsked && this.#fundsMark !== null)
        this.#fundsMark = Math.max(this.#fundsMark, received);
    }
    if (isRaise) {
      // a campaign that never had an end day runs on when its first one gets lost
      if (known === undefined || known.item.endDay !== null) truth.raised.set(id, today);
      this.#count('raises');
      if (action.kind === 'set_status') truth.stillFrom = Number.POSITIVE_INFINITY;
    } else this.#count('cuts');
    return isRaise;
  }

  /** Without any money at all the guard allows it: so it says that nothing gets dearer by it. */
  #saysNoRaise(change: Change): boolean {
    if (this.#hole !== null || this.#isWatched) return false;
    const input = this.#state([change]);
    const [verdict] = guardChanges({
      ...input,
      total: { ...input.total, limitMinor: 0 },
      funds: input.funds && { ...input.funds, receivedMinor: 0 },
      accounts: input.accounts.map((account) => ({ ...account, limitMinor: 0 })),
    });
    return verdict?.verdict === 'allowed';
  }

  /** The kernel says what all can cost: a promise until the next change that may raise it. */
  #listen(): void {
    if (this.#hole !== null || this.#isWatched) return;
    const input = this.#state();
    const said = worstCase(input);
    this.#count('worst_cases');
    for (const [i, account] of this.#tenant.accounts.entries()) {
      const cost = said[account.id];
      const given = input.accounts[i];
      if (given === undefined) continue;
      // what this server gives is sound, and `itemAfter` wrote it: nothing of it may be unreadable
      if (!cost) {
        this.#wrong(`no worst case of ${account.id}: ${JSON.stringify(given.items)}`);
        continue;
      }
      const truth = this.#truthOf(account.id);
      const today = dayAt(account.zone, this.#now);
      const month = monthOf(today);
      for (const [of, minor] of [
        [month, cost.minor],
        [month + 1, cost.nextMinor],
      ] as const)
        truth.said.set(of, Math.min(minor, truth.said.get(of) ?? minor));
      if (account.origin !== 'managed') continue;
      let ever = given.spentBeforeMinor + cost.untilEndMinor;
      const from = fromOf(account, today);
      for (const days of account.shown.values())
        for (const [day, minor] of days) if (day >= from && isSettled(account, day)) ever += minor;
      truth.saidEver = Math.min(ever, truth.saidEver ?? ever);
    }
  }

  /** On its way: at the platform within an hour of the verdict, often at the last minute. */
  #send(change: Change, id: string): void {
    const dice = this.#dice;
    const now = this.#now;
    const account = this.#account(change.accountId);
    const { action } = change;
    const flight: Flight = { change, sentAt: now, campaignId: id };
    const known = account.known.get(id);
    if (action.kind === 'set_budget' && known !== undefined) {
      const state = mayBe(account, known);
      if (state.paused && action.toMinor < state.mostBudget) known.wasCut = true;
    }
    account.flights.push(flight);
    const lane = this.#lanes.get(id) ?? { arrives: 0, works: 0, known: 0 };
    this.#lanes.set(id, lane);
    const waitsForId = action.kind === 'set_status' && action.objectId === null;
    const way = dice.pick([60, 60, 59, dice.whole(0, 60), dice.whole(0, 60), 0, 1]);
    const arrives = Math.max(now + way, lane.arrives, waitsForId ? lane.known : 0);
    const slow = this.#isSlow
      ? dice.pick([0, dice.whole(60, 1500), dice.whole(700, 4500), dice.whole(700, 9000)])
      : dice.pick([0, 0, 0, 1, 2, dice.whole(0, 60), dice.whole(60, 700), dice.whole(700, 6000)]);
    // a pause of the watchdog that is not answered is sent again until it is (design 4.6)
    const isSafe = this.#isWatched && isPause(action);
    if (
      (!isSafe && dice.chance(0.07)) ||
      arrives > now + 60 ||
      (waitsForId && lane.known === Number.POSITIVE_INFINITY)
    ) {
      // it never arrives, and we hear of it some time later
      if (action.kind === 'create_campaign') lane.known = Number.POSITIVE_INFINITY;
      this.#count('lost');
      this.#at(now + 60 + slow, () => {
        account.flights = account.flights.filter((other) => other !== flight);
      });
      return;
    }
    const page = PAGES[account.platform];
    const works = Math.max(
      arrives + dice.pick([page.works, page.works, dice.whole(0, page.works), 0]),
      lane.works,
    );
    const heard = Math.max(arrives + slow, lane.known);
    lane.arrives = arrives;
    lane.works = works;
    lane.known = heard;
    this.#at(arrives, () => {
      if (action.kind === 'create_campaign') {
        this.#platform.add(
          {
            id,
            accountId: account.id,
            platform: account.platform,
            ours: true,
            active: false,
            budget: action.campaign.dailyMinor,
            end: dayNumber(action.endDay),
            today: dayAt(account.zone, this.#now),
          },
          null,
        );
        return;
      }
      const campaign = this.#platform.campaigns.get(id);
      if (campaign === undefined) throw new Error(`no campaign ${id}`);
      this.#platform.spend(campaign, this.#now, false);
      const pending = this.#platform.arrive(campaign, this.#wish(action));
      this.#platform.spend(campaign, this.#now, false);
      this.#at(works, () => {
        this.#platform.spend(campaign, this.#now, false);
        this.#platform.work(campaign, pending);
        this.#platform.spend(campaign, this.#now, false);
      });
    });
    this.#at(heard, () => {
      record(account, flight, this.#now);
      if (dice.chance(0.3)) this.#listen();
      if (dice.chance(0.05)) this.#forget(account);
    });
  }

  #wish(action: ChangeAction): Wish {
    if (action.kind === 'set_status') return { active: action.status === 'active' };
    if (action.kind === 'set_budget') return { budget: action.toMinor };
    if (action.kind === 'set_end_day') return { end: dayNumber(action.toDay) };
    throw new Error(`nothing to do for ${action.kind}`);
  }

  /** A removed campaign leaves the list once its last day is settled. */
  #forget(account: Account): void {
    for (const [id, known] of account.known) {
      const { item } = known;
      if (item.status !== 'removed' || flightsOf(account, id).length > 0) continue;
      fill(known, dayAt(account.zone, this.#now));
      if (known.item.days.every(({ day }) => isSettled(account, dayNumber(day)))) {
        account.known.delete(id);
        this.#count('forgotten');
      }
    }
  }

  // ---------- brakes ----------

  #pauseAll(accounts: Account[]): number {
    const changes: Change[] = [];
    const ids: string[] = [];
    for (const account of accounts)
      for (const known of account.known.values())
        if (known.item.ours && mayBe(account, known).active) {
          changes.push(
            this.#change(
              account,
              { kind: 'set_status', objectId: known.item.id, planKey: null, status: 'paused' },
              true,
            ),
          );
          ids.push(known.item.id);
        }
    if (changes.length > 0) this.#answer(changes, ids, this.#guard(this.#state(changes)));
    return changes.length;
  }

  /** The stop switch: everything pauses, nothing starts, until someone ends it. */
  #stop(): void {
    const { accounts } = this.#tenant;
    this.#tenant.isStopped = true;
    this.#count('stops');
    // what is on its way already may still switch something on: it is answered by a pause
    const again = () => {
      if (!this.#tenant.isStopped) return;
      if (accounts.some(({ flights }) => flights.length > 0)) {
        this.#at(this.#now + 30, again);
        return;
      }
      if (this.#pauseAll(accounts) > 0) this.#at(this.#now + 30, again);
      else for (const { id } of accounts) this.#truthOf(id).stillFrom = this.#now + 61;
    };
    this.#pauseAll(accounts);
    this.#at(this.#now + 30, again);
    if (this.#dice.chance(0.7))
      this.#at(this.#now + this.#dice.whole(60, 9000), () => {
        this.#tenant.isStopped = false;
      });
  }

  // ---------- the watchdog ----------

  /** Limits that stay, somewhere near what the campaigns will cost. */
  #limitsOnce(): void {
    const dice = this.#dice;
    const { accounts, funds } = this.#tenant;
    this.#tenant.total = dice.pick([LOOSE - 1, dice.whole(20_000, 400_000)]);
    if (funds !== null)
      this.#tenant.funds = {
        ...funds,
        receivedMinor: dice.pick([LOOSE, dice.whole(20_000, 400_000)]),
      };
    for (const account of accounts) account.limit = dice.pick([LOOSE, dice.whole(20_000, 200_000)]);
  }

  #look(): void {
    if (this.#lastLook === this.#now) return;
    this.#lastLook = this.#now;
    const looked = this.#now;
    for (const account of this.#tenant.accounts) if (this.#dice.chance(0.97)) this.#read(account);
    const verdicts = watchSpend(this.#state());
    this.#count('looks');
    const mustPause = this.#tenant.accounts.filter(({ id }) =>
      verdicts.some(({ accountId, verdict }) => accountId === id && verdict === 'pause'),
    );
    if (mustPause.length > 0) this.#count('watch_pauses');
    this.#pauseAll(mustPause);
    const wait = Math.min(...verdicts.map(({ nextCheckMinutes }) => nextCheckMinutes));
    this.#at(looked + wait, () => {
      if (this.#lastLook === looked) this.#look();
    });
  }
}

export const play = (seed: number, number: number, hole: Hole | null = null): Told =>
  new History(seed, number, hole).play();

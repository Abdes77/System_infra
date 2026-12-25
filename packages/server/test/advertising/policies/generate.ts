// Account days made from a seed (Q41.1326), for `determinism.test.ts` and for KAD6: legal days of every
// kind, also those nobody thinks of. The same on every machine: whole-number steps and the operations of
// `random.ts` only. No import from a test runner: the KPI tool loads this file too. A change here changes
// the days behind every seed that was printed before.
import type { DayPoint } from '@erp/ads-signals';
import { type Random, seeded } from '../../../../ads-signals/test/random.ts';
import type { DayInput, DayKeyword } from '../../../src/advertising/policies/day.ts';
import { RULE_SET_1 } from '../../../src/advertising/policies/defaults.ts';
import { checkRuleSet, RANGES } from '../../../src/advertising/policies/format.ts';
import {
  type PaceCampaign,
  type PaceChange,
  paceState,
} from '../../../src/advertising/policies/pace-state.ts';
import { withSum } from '../../../src/advertising/policies/pace-sums.ts';
import { usdToMinor } from '../../../src/advertising/policies/series.ts';
import {
  type Filter,
  POLICY_KEYS,
  type PolicyKey,
  type RuleSet,
  type RulesInForce,
  type SumEntry,
} from '../../../src/advertising/policies/types.ts';
import {
  type AdPatch,
  addDays,
  type CampaignPatch,
  dayInput,
  type Figures,
  type GroupPatch,
  type KeywordPatch,
} from './cases/days.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const iso = (at: number): string => new Date(at).toISOString();
const sumOf = <T>(list: readonly T[], amount: (one: T) => number): number =>
  list.reduce((sum, one) => sum + amount(one), 0);

// ---------- rules ----------

/** Per rule a condition that holds whenever there is a finding: the greediest one that may be stored. */
const always = (key: PolicyKey): Filter => {
  const { signal, level } = RULE_SET_1.rules[key].rule;
  const name = { waste: 'spendMinor', pacing: 'dayOfMonth', fatigue: 'ageDays' } as const;
  if (signal === 'anomaly') {
    const metrics = ['spend', 'clicks', 'leads', 'costPerClick'].map((value) => ({ value }));
    return { v: 1, root: { op: 'in', left: { var: 'vars.metric' }, right: metrics } };
  }
  const counted = level === 'account' ? 'accounts' : 'campaigns';
  const left = { var: `vars.${signal === 'split' ? counted : name[signal]}` as const };
  return { v: 1, root: { op: 'gte', left, right: { value: 0 } } };
};

/** A legal set with every parameter at an end of its range; half of the conditions always hold. */
export function hostileRuleSet(seed: number): RuleSet {
  const random = seeded(seed);
  const rules = POLICY_KEYS.map((key) => {
    const { enabled, rule } = RULE_SET_1.rules[key];
    const params: Record<string, number> = {};
    for (const [name, { low, high }] of Object.entries(RANGES[rule.signal])) {
      params[name] = random.pick([low, high]);
    }
    // `minPoints` is also held to `window`, which is then the end of its range.
    if (rule.signal === 'anomaly') {
      params.minPoints = Math.min(params.minPoints as number, params.window as number);
    }
    const isOn = key === 'stop_waste' || (enabled && random.chance(90));
    const when = random.chance(50) ? always(key) : rule.when;
    return [key, { enabled: isOn, rule: { ...rule, params, when } }] as const;
  });
  const { set, problems } = checkRuleSet(
    { version: 1, rules: Object.fromEntries(rules) },
    { cleared: false },
  );
  if (!set) throw new Error(`hostileRuleSet(${seed}): ${JSON.stringify(problems)}`);
  return set;
}

/** The day with these rules for every tenant. */
export function withRules(input: DayInput, set: RuleSet): DayInput {
  const rules = POLICY_KEYS.map((key) => [key, { ...set.rules[key], tenantVersion: null }]);
  return {
    ...input,
    rules: { on: true, version: 1, rules: Object.fromEntries(rules) as RulesInForce['rules'] },
  };
}

// ---------- money and figures ----------

/** Units of the smallest coin for a US cent: currencies of 0, 2 and 3 digits, dear and cheap ones. */
const RATES = {
  0: ['1.5312', '13.8842', '9.4127'],
  2: ['1', '0.9213', '10.4488', '162.5'],
  3: ['3.0712', '3.7603'],
} as const;

/** One to four runs of days with the same figures each, now and then with nothing between them. */
function runs(
  random: Random,
  from: string,
  to: string,
  figures: () => Omit<Figures, 'from' | 'to'>,
): Figures[] {
  const list: Figures[] = [];
  for (let start = from; start <= to; ) {
    const planned = addDays(start, random.pick([2, 6, 13, 27, 45]));
    const end = planned < to ? planned : to;
    if (random.chance(92)) list.push({ from: start, to: end, ...figures() });
    start = addDays(end, 1);
  }
  return list;
}

/** What is the same for every object of a day. */
interface Frame {
  random: Random;
  day: string;
  settledThrough: string;
  readFrom: string;
  /** US cents in the account's coin, rounded up. */
  coins: (cents: number) => number;
  /** An account with much to change: many campaigns, no leads, little money left. */
  isBusy: boolean;
  /** Its budgets are more than the signals take. */
  isHuge: boolean;
}

const later = (a: string, b: string): string => (a > b ? a : b);

/** An ad's figures; a tired one has lost most of its click rate in the last days. */
function shownFigures({ random, settledThrough, readFrom }: Frame, since: string): Figures[] {
  const first = later(since, readFrom);
  const isTired = random.chance(25);
  const turn = addDays(settledThrough, -6);
  const impressions = random.between(50, 4000);
  const clicks = Math.floor((impressions * random.between(1, 8)) / 100);
  if (!isTired || first >= turn) {
    return runs(random, first, settledThrough, () => ({
      impressions,
      clicks: random.between(0, clicks),
    }));
  }
  const lost = Math.floor((clicks * random.between(0, 60)) / 100);
  return [
    { from: first, to: addDays(turn, -1), impressions, clicks },
    { from: turn, to: settledThrough, impressions, clicks: lost },
  ];
}

// ---------- words ----------

const WORDS = ['red', 'blue', 'cheap', 'Straße', 'İstanbul', 'shoes', 'repair', 'boots', 'free'];
const BRANDS = ['Acme', "Anna's Straße", 'Red Shoes'];
const aWord = (random: Random): string => `${random.pick(WORDS)} ${random.pick(WORDS)}`;

/** The same word as somebody else typed it, or one that may never be blocked. */
function typed(random: Random, text: string): string {
  const other = [
    ` ${text.toUpperCase()} `,
    text.replace(' ', '  '),
    `${text}\u200b`,
    `${text}\u0007`,
    `${text} ${random.pick(BRANDS)}`,
    `${text} `.repeat(12),
  ];
  return random.chance(70) ? text : random.pick(other);
}

function termsOf({ random, coins }: Frame, campaigns: readonly CampaignPatch[]) {
  const rows = campaigns.flatMap(({ id }) =>
    Array.from({ length: random.pick([0, 2, 5, 12]) }, () => ({
      campaignId: id,
      text: typed(random, aWord(random)),
      spendMinor: coins(random.size(5)),
      clicks: random.between(0, 60),
      leads: random.chance(15) ? random.between(1, 3) : 0,
    })),
  );
  return {
    complete: random.chance(85),
    brands: BRANDS.filter(() => random.chance(40)),
    rows,
  };
}

// ---------- campaigns ----------

/** What the pace and the mirror know of a campaign beside its `DayCampaign`. */
interface Made {
  patch: CampaignPatch;
  campaign: PaceCampaign;
  changes: PaceChange[];
}

function groupOf(
  frame: Frame,
  id: string,
  parent: { since: string; ours: boolean; search: boolean },
  budget: number,
): GroupPatch {
  const { random, day, settledThrough, readFrom, isBusy } = frame;
  const young = (since: string) =>
    random.chance(8) ? later(since, addDays(day, -random.between(0, 8))) : since;
  const since = young(parent.since);
  const common = (own: string) => ({
    ours: parent.ours && random.chance(94),
    active: random.chance(90),
    openChange: random.chance(4),
    since: young(own),
  });
  const barren = random.chance(isBusy ? 80 : 35);
  const spending = (from: string, part: number) =>
    runs(random, later(from, readFrom), settledThrough, () => {
      const spendMinor = Math.floor((part * random.between(20, 130)) / 100);
      const clicks = random.between(0, 40);
      const leads = !barren && random.chance(60) ? random.between(0, 3) : 0;
      return { spendMinor, clicks, leads, impressions: clicks * 20 };
    });
  const keywords = Array.from(
    { length: parent.search ? random.between(1, 3) : 0 },
    (_, k): KeywordPatch => {
      const own = common(since);
      return {
        id: `${id}-k${k}`,
        ...own,
        text: aWord(random),
        figures: spending(own.since, budget),
      };
    },
  );
  const ads = Array.from({ length: random.between(1, 3) }, (_, a): AdPatch => {
    const own = common(since);
    const figures = shownFigures(frame, own.since);
    // Without keywords the group's spending is that of its ads.
    const costs = keywords.length > 0 ? 0 : Math.floor((budget * random.between(20, 130)) / 100);
    return {
      id: `${id}-a${a}`,
      ...own,
      rejected: random.chance(10),
      ...(random.chance(5) ? { plan: null } : {}),
      figures: figures.map((run) => ({ ...run, spendMinor: costs })),
    };
  });
  return { id, ...common(since), since, ads, keywords };
}

function campaignOf(frame: Frame, id: string, accountSince: string, now: number): Made {
  const { random, day, coins, isBusy, isHuge } = frame;
  const ours = random.chance(isBusy ? 99 : 88);
  const active = random.chance(isBusy ? 99 : 72);
  const search = random.chance(65);
  const isHeld = ours && !active && random.chance(15);
  // What `keep_course` paused was old enough then.
  const isOld = accountSince <= addDays(day, -8);
  const pausedByCourse = isOld && ours && !active && !isHeld && random.chance(60);
  const startWaits = ours && !active && !isHeld && random.chance(20);
  const isYoung = !pausedByCourse && !isBusy && random.chance(12);
  const youngest = addDays(day, -(isYoung ? random.between(0, 7) : random.between(8, 80)));
  const since = later(accountSince, youngest);
  const isUnknown = !isBusy && random.chance(2);
  const budget = coins(random.between(200, 40_000));
  const dailyMinor = isUnknown ? null : isHuge ? 2_000_000_000_000 : budget;
  const part = Math.min(Math.ceil(budget / 3), 1_000_000_000);

  const changes: PaceChange[] = [];
  const add = (to: PaceChange['to'], state: PaceChange['state'], hours: number, raise = false) =>
    changes.push({
      campaignId: id,
      to,
      state,
      sentAt: iso(now - hours * HOUR - (hours === 48 ? 0 : random.below(60) * MINUTE)),
      raise,
    });
  if (ours && random.chance(isBusy ? 5 : 22)) {
    // 48 hours to the second is no gap any more.
    add({ dailyMinor: budget }, 'applied', random.pick([1, 20, 30, 47, 48]), true);
  }
  let openChange = random.chance(isBusy ? 2 : 6) || startWaits;
  if (ours && random.chance(isBusy ? 2 : 10)) {
    openChange = true;
    const flying: [PaceChange['to'], boolean][] = [
      [{ active: !active }, false],
      [{ dailyMinor: Math.floor((budget * 6) / 5) }, true],
      [{ dailyMinor: Math.ceil(budget / 2) }, false],
      [{ endDay: addDays(day, random.between(-1, 60)) }, false],
    ];
    const [to, raise] = random.pick(flying);
    add(to, 'in_flight', random.between(0, 5), raise);
  }
  const groups = Array.from({ length: random.pick(isBusy ? [3, 4] : [1, 1, 2, 3]) }, (_, g) =>
    groupOf(frame, `${id}-g${g}`, { since, ours, search }, part),
  );
  return {
    patch: {
      id,
      ours,
      active,
      since,
      openChange,
      search,
      dailyMinor,
      smallestMinor: random.chance(12)
        ? Math.ceil((budget * 21) / 20)
        : coins(random.between(100, 500)),
      targetMinor: random.chance(60) ? coins(random.between(500, isBusy ? 3000 : 20_000)) : null,
      countsLeads: random.chance(80),
      pausedByCourse,
      startWaits,
      blockedTerms: random.pick([0, 3, 120, 199, 200]),
      groups,
    },
    campaign: {
      id,
      ours,
      active,
      heldBySafety: isHeld,
      dailyMinor,
      endDay: random.chance(12) ? addDays(day, random.between(-3, 40)) : null,
    },
    changes,
  };
}

// ---------- the account ----------

const daysOfMonth = (day: string): number => {
  const next = addDays(`${day.slice(0, 7)}-28`, 4);
  return Number(addDays(`${next.slice(0, 7)}-01`, -1).slice(8));
};

/** What part of the way of the month is spent, in percent: too little, on course, too much. */
const pace = (random: Random): number =>
  random.pick([random.between(5, 84), random.between(85, 110), random.between(111, 260)]);

/** The account's own rows, spent at `percent` of a limit; days with a jump among them. */
function accountRows(frame: Frame, since: string, limitMinor: number, percent: number): Figures[] {
  const { random, settledThrough, readFrom } = frame;
  const even = Math.floor((limitMinor * percent) / 3100);
  const rows: Figures[] = [];
  for (let at = later(since, readFrom); at <= settledThrough; at = addDays(at, 1)) {
    const isJump = random.chance(at === settledThrough ? 30 : 2);
    const share = isJump ? random.pick([0, 400]) : random.between(85, 115);
    const clicks = Math.floor((random.between(30, 40) * share) / 100);
    rows.push({
      from: at,
      to: at,
      spendMinor: Math.floor((even * share) / 100),
      clicks,
      impressions: clicks * 25,
      leads: random.chance(20) ? random.between(0, 4) : 1,
    });
  }
  return rows;
}

/** The sums the account noted, the last one what runs now; at times more or less ran two days ago. */
function sumsOf(random: Random, now: number, runningMinor: number): SumEntry[] {
  if (random.chance(5)) return [];
  let sums: SumEntry[] = [];
  const hours = [400, 240, 49, 48, 47, 20, 2].filter(() => random.chance(35));
  for (const [i, ago] of hours.entries()) {
    const part = random.chance(8) ? 0 : random.between(60, 125);
    const minor = i === hours.length - 1 ? runningMinor : Math.floor((runningMinor * part) / 100);
    sums = withSum(sums, { at: iso(now - ago * HOUR), minor }, iso(now));
  }
  return sums.length > 0 ? sums : [{ at: iso(now - 300 * HOUR), minor: runningMinor }];
}

/** One day as a reader could have made it: a row that is broken, or one that is there twice. */
function broken(random: Random, input: DayInput): DayInput {
  const spoil = (days: readonly DayPoint[]): DayPoint[] => {
    const [first, ...rest] = days;
    if (!first) return [];
    return random.chance(50) ? [{ ...first, spendMinor: -1 }, ...rest] : [first, ...days];
  };
  const at = random.below(input.campaigns.length + 1);
  if (at === input.campaigns.length) {
    return { ...input, account: { ...input.account, days: spoil(input.account.days) } };
  }
  const word = (keyword: DayKeyword, k: number) =>
    k === 0 ? { ...keyword, days: spoil(keyword.days) } : keyword;
  const campaigns = input.campaigns.map((campaign, i) =>
    i === at
      ? {
          ...campaign,
          groups: campaign.groups.map((group) => ({
            ...group,
            keywords: group.keywords.map(word),
          })),
        }
      : campaign,
  );
  return { ...input, campaigns };
}

/** The account day of this seed. */
export function generatedDay(seed: number): DayInput {
  const random = seeded(seed);
  const isBusy = random.chance(8);
  // 5 January 2026 is a Monday.
  const monday = addDays('2026-01-05', 7 * random.below(100));
  const day = addDays(monday, random.chance(isBusy ? 60 : 35) ? 0 : random.between(1, 6));
  const settledThrough = addDays(day, -random.pick([1, 1, 2, 3]));
  const readFrom = addDays(settledThrough, -random.pick([27, 59, 89]));
  const minorPerUsdCent = random.pick(RATES[random.pick([0, 2, 3] as const)]);
  const coins = (cents: number) => usdToMinor(cents, minorPerUsdCent);
  const isHuge = !isBusy && random.chance(4);
  const frame = { random, day, settledThrough, readFrom, coins, isBusy, isHuge };
  // The account's midnight is up to 14 hours before or 12 hours after that of UTC.
  const now = Date.parse(day) + random.between(-14 * 60, 36 * 60 - 1) * MINUTE;
  const accountSince = addDays(day, -random.pick([random.between(4, 40), 120, 400]));
  const count = isBusy ? 12 : random.below(13);
  const made = Array.from({ length: count }, (_, i) =>
    campaignOf(frame, `c${i}`, accountSince, now),
  );

  const running = sumOf(made, ({ patch }) => (patch.active ? (patch.dailyMinor ?? 0) : 0));
  // From less than what runs to three times as much in a month of 35 such days.
  let limitMinor = Math.floor(
    (running * 35 * (isBusy ? random.between(40, 110) : random.between(70, 300))) / 100,
  );
  const percent = isBusy ? random.between(120, 260) : pace(random);
  const ownRows = isBusy || random.chance(60);
  const unread = random.chance(isBusy ? 0 : 10)
    ? [addDays(settledThrough, -random.between(0, 40))]
    : [];
  const base = dayInput({
    day,
    settledThrough,
    readFrom,
    unread,
    minorPerUsdCent,
    account: {
      since: accountSince,
      resultsMeasured: random.chance(85),
      ...(ownRows ? { figures: accountRows(frame, accountSince, limitMinor, percent) } : {}),
    },
    campaigns: made.map(({ patch }) => patch),
    ...(day === monday && random.chance(75)
      ? {
          terms: termsOf(
            frame,
            made.map(({ patch }) => patch),
          ),
        }
      : {}),
  });
  if (!ownRows) {
    // The rows are given, so the limit is what makes the month too slow or too fast.
    const month = settledThrough.slice(0, 7);
    const rows = base.account.days.filter((row) => row.day.startsWith(month));
    const spent = sumOf(rows, (row) => row.spendMinor);
    const perDay = Math.floor((spent * 100) / (Number(settledThrough.slice(8)) * percent));
    if (perDay > 0) limitMinor = perDay * daysOfMonth(settledThrough);
  }
  // The limit was lowered since yesterday, by much or so little that hardly anything is cut.
  const perMonth = random.pick([30, 31, 35]);
  const lowered = random.below(100);
  if (lowered < 12) limitMinor = Math.floor((limitMinor * random.between(20, 70)) / 100);
  else if (lowered < 27) {
    limitMinor = Math.floor((running * perMonth * random.between(960, 999)) / 1000);
  }
  const fullDailyMinor = Math.floor(limitMinor / perMonth);

  const youth = random.chance(isBusy ? 0 : 20) ? random.between(0, 7 * 24) : 100 * 24;
  const rows = {
    now: iso(now),
    today: day,
    fullDailyMinor,
    firstActiveAt: random.chance(3) ? null : iso(now - youth * HOUR),
    campaigns: made.map(({ campaign }) => campaign),
    changes: made.flatMap(({ changes }) => changes),
    sums: [] as SumEntry[],
  };
  const sums = sumsOf(random, now, paceState(rows).runningMinor);
  const { pace: input } = paceState({ ...rows, sums });

  const missing = random.pick([
    { through: null, complete: true },
    { through: settledThrough, complete: false },
    { through: addDays(day, -4), complete: true },
  ]);
  const generated: DayInput = {
    ...base,
    figures: random.chance(isBusy ? 0 : 6)
      ? missing
      : { through: addDays(day, -1), complete: true },
    account: { ...base.account, limitMinor, fullDailyMinor },
    pace: input,
    sums,
  };
  const set = random.chance(isBusy ? 20 : 45)
    ? hostileRuleSet(random.below(1_000_000))
    : RULE_SET_1;
  const ruled = withRules(generated, set);
  if (isBusy && set === RULE_SET_1) {
    // A rule of the tenant that may pause two more groups: more than 20 changes come together.
    const { rule } = set.rules.stop_waste;
    const more = { ...rule, params: { ...rule.params, maxPerDay: 5 } };
    ruled.rules.rules.stop_waste = { enabled: true, rule: more, tenantVersion: 1 };
  }
  return random.chance(6) ? broken(random, ruled) : ruled;
}

/** The same day with the rows of every list, and the rules, in another order. */
export function shuffled(input: DayInput, seed: number): DayInput {
  const { shuffle } = seeded(seed);
  const { account, pace: given, rules, terms } = input;
  const read = <O extends { days: readonly DayPoint[] }>(list: readonly O[]): O[] =>
    shuffle(list).map((object) => ({ ...object, days: shuffle(object.days) }));
  return {
    ...input,
    rules: {
      ...rules,
      rules: Object.fromEntries(shuffle(Object.entries(rules.rules))) as RulesInForce['rules'],
    },
    readDays: shuffle(input.readDays),
    account: { ...account, days: shuffle(account.days) },
    campaigns: read(input.campaigns).map((campaign) => ({
      ...campaign,
      groups: read(campaign.groups).map((group) => ({
        ...group,
        ads: read(group.ads),
        keywords: read(group.keywords),
      })),
    })),
    pace: { ...given, items: shuffle(given.items) },
    sums: shuffle(input.sums),
    terms: terms && { ...terms, rows: shuffle(terms.rows), brands: shuffle(terms.brands) },
  };
}

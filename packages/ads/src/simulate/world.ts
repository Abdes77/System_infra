// The opponent of the guard (Q41.126): six platforms that spend as much and as early as their published
// rules allow, answer late or not at all and show old figures. Written from the vendors' pages, never
// from the guard's code. Where a page is unclear, the platform spends more.
import { dayStart, daysBetween, localDayAt } from '../calendar.ts';
import { CAPABILITIES } from '../capabilities.ts';
import type { AccountOrigin, AdsPlatform, Change, ChangeAction, LiveObject } from '../index.ts';
import type { Days, Spender, VendorRule, Write } from './spender.ts';
import { createSpender, daysOf, mix } from './spender.ts';

export interface SimPlatform {
  /** Runs a change at an instant; 'lost' applies it and returns nothing. */
  act(
    at: string,
    change: Change,
    fate: 'answer' | 'lost' | 'refused',
  ): { externalId: string } | null;
  /** What a reader sees at that instant, with the lag of lists and figures. */
  live(at: string): LiveObject[];
  figures(at: string): { accountId: string; itemId: string; day: string; minor: number }[];
  /** The truth up to that instant; `month` null: ever. */
  spent(at: string, accountId: string, month: string | null): number;
}

// ---------- the vendors' rules ----------

/** `sentence` in the vendor's words; `reading` what is done where they leave something open. */
interface PublishedRule extends VendorRule {
  published: { page: string; read: string; sentence: string; reading?: string }[];
}

const GOOGLE_CHANGES = 'https://support.google.com/google-ads/answer/10487143';
const META = 'https://www.facebook.com/business/help/190490051321426';
const MICROSOFT = 'https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies';
const TIKTOK_CHANGES =
  'https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager';
const LINKEDIN = 'https://www.linkedin.com/help/lms/answer/a422101';

/**
 * What evens the days out, what a changed budget and a changed end day start anew, and over how many
 * days. How much a single day may cost and the delays are numbers of `CAPABILITIES`.
 *
 * Meta's page could not be opened on 23 December 2026: its sentences are the ones that were written
 * down when it was read on the 22nd (docs/DECISIONS.md, TADKS02; autobuild/SPEC.md, points 23 and 24).
 */
export const RULES: Readonly<Record<AdsPlatform, PublishedRule>> = {
  google: {
    period: { kind: 'month' },
    fullMilli: 30_400,
    withEndDay: 'same',
    changedBudget: { plusMilli: 0 },
    changedEndDay: { plusMilli: 0 },
    published: [
      {
        page: 'https://support.google.com/google-ads/answer/10486637',
        read: '2026-12-23',
        sentence:
          'Your monthly spending limit (30.4 times your average daily budget for most campaigns) in any particular month.',
        reading:
          'Whole also in the month a campaign starts in: the page then counts only the days it ran, the spec the whole month, which is more.',
      },
      {
        page: GOOGLE_CHANGES,
        read: '2026-12-23',
        sentence:
          "When you change your budget, your spend for the rest of the month won't exceed your new average daily budget multiplied by the remaining number of calendar days in the month.",
        reading:
          'On top of what was spent, the day of the change included, as in the examples of the page.',
      },
      {
        page: GOOGLE_CHANGES,
        read: '2026-12-23',
        sentence:
          "Even if you don't deliberately change the average daily budget in your campaign, changing your campaign end date is considered a budget change (for computing the maximum amount you'll pay within a calendar month).",
        reading: 'Nearer or later alike.',
      },
    ],
  },
  meta: {
    period: { kind: 'week', startsOn: 0 },
    fullMilli: 7000,
    withEndDay: 7250,
    changedBudget: { plusMilli: 250 },
    changedEndDay: 'nothing',
    published: [
      {
        page: META,
        read: '2026-12-22',
        sentence:
          'Meta takes the new daily budget, multiplies it by the days left in the week, then adds up to 25% of the daily budget',
        reading:
          'On top of it "plus whatever was already spent". The week goes from Sunday to Saturday and costs at most 7 budgets while nothing changes.',
      },
      {
        page: META,
        read: '2026-12-22',
        sentence:
          'taking your daily budget, multiplying it by the days your ad set will run that week, and adding up to 25% of the daily budget',
        reading:
          'Said of a set with an end day: 7.25 budgets in a full week, though the page says 7 elsewhere. A week the end day cuts short keeps them too, so there only the most of a day is less.',
      },
    ],
  },
  microsoft: {
    period: { kind: 'month' },
    fullMilli: null,
    withEndDay: 'same',
    changedBudget: { plusMilli: 0 },
    changedEndDay: 'nothing',
    published: [
      {
        page: MICROSOFT,
        read: '2026-12-23',
        sentence:
          'If you create a campaign and specify a daily budget, the service calculates the monthly budget limit by multiplying the daily budget by the number of days in the month.',
      },
      {
        page: MICROSOFT,
        read: '2026-12-23',
        sentence:
          'Monthly budget = month-to-date spend + daily budget * (days remaining in the month, including today)',
        reading:
          'Also on the 1st, where the page gives the whole month without what was spent that day: the spec gives more.',
      },
      {
        page: MICROSOFT,
        read: '2026-12-23',
        sentence:
          "The service will update the monthly budget of an existing campaign by using the new formula only if you update the campaign's budget; otherwise, the monthly budget remains unchanged and is enforced.",
        reading: 'So a moved end day changes nothing.',
      },
    ],
  },
  tiktok: {
    period: { kind: 'week', startsOn: 0 },
    fullMilli: 7000,
    withEndDay: 'same',
    changedBudget: 'day_rule',
    changedEndDay: 'nothing',
    published: [
      {
        page: 'https://ads.tiktok.com/help/article/about-dynamic-daily-budget',
        read: '2026-12-23',
        sentence:
          'Weekly spend averages out from Sunday to Saturday, capped at seven times the daily budget.',
      },
      {
        page: TIKTOK_CHANGES,
        read: '2026-12-23',
        sentence:
          "Spending from Sunday to Tuesday doesn't affect spending from Wednesday to Sunday because the budget changed, making them independent of each other.",
        reading:
          'What is left is only an aim ("we\'ll aim to"). "We can guarantee we won\'t spend more than 125% of your highest daily budget for that day": nothing else holds.',
      },
    ],
  },
  linkedin: {
    period: { kind: 'week', startsOn: 1 },
    fullMilli: 7000,
    withEndDay: 'schedule',
    changedBudget: 'day_rule',
    changedEndDay: 'nothing',
    published: [
      {
        page: LINKEDIN,
        read: '2026-12-23',
        sentence:
          'your campaign or ad set won’t spend more than seven times your daily budget in a week.',
        reading:
          'From Monday to Sunday, only with "a continuous schedule with no end date". Nothing is said of a changed budget.',
      },
      {
        page: LINKEDIN,
        read: '2026-12-23',
        sentence:
          'When you set a daily budget with a start and end date, the total campaign or ad set spend won’t exceed the amount equal to your daily budget multiplied by the number of days in the schedule.',
        reading:
          'Of which budget, once it was changed, is not said: from then on only the day rule holds. Nor of which schedule, once the end day was moved: the longest one counts.',
      },
    ],
  },
  amazon: {
    period: { kind: 'month' },
    fullMilli: null,
    withEndDay: 'same',
    changedBudget: 'day_rule',
    changedEndDay: 'nothing',
    published: [
      {
        page: 'https://advertising.amazon.com/resources/faq',
        read: '2026-12-23',
        sentence:
          'For example, if you set your daily budget at $100, you may receive up to $3,100 worth of clicks in that calendar month (assuming a full 31-day month).',
        reading: 'Nothing is said of a changed budget.',
      },
    ],
  },
};

// ---------- the world ----------

export interface WorldInput {
  seed: number;
  greed: 'max' | 'random';
  accounts: {
    id: string;
    platform: AdsPlatform;
    origin: AccountOrigin;
    currency: string;
    timeZone: string;
  }[];
}

/** A campaign a person made: it runs from the first midnight of `startDay` and nobody changes it. */
export interface PersonCampaign {
  accountId: string;
  dailyMinor: number;
  startDay: string;
  endDay: string | null;
}

export interface WorldExtra {
  campaigns?: PersonCampaign[];
  /** The platform keeps its day rule and ignores week, month and schedule. */
  dayRuleOnly?: boolean;
}

interface SimObject {
  /** What a list showed since when, in order. */
  versions: { from: number; shown: LiveObject }[];
  /** The one it hangs under. */
  parent: SimObject | null;
  /** Of a campaign: the budget its ad groups get, where they hold it. */
  budget: number | null;
  spender: Spender | null;
}

interface Account {
  id: string;
  platform: AdsPlatform;
  timeZone: string;
  days: Days;
  objects: SimObject[];
  /** What the figures name, with all that spends under that name. */
  items: Map<string, Spender[]>;
  /** Lists never go back: a later change is not shown before an earlier one. */
  shownFrom: number;
}

const HOUR = 3_600_000;
const MINUTE = 60_000;

const PAUSED_BY = {
  plan: 'plan',
  runner: 'plan',
  policy: 'policy',
  test: 'policy',
  staff: 'staff',
  undo: 'staff',
  safety: 'safety',
} as const satisfies Record<Change['basis']['kind'], LiveObject['pausedBy']>;

const now = (object: SimObject): LiveObject =>
  (object.versions.at(-1) as SimObject['versions'][number]).shown;

/** The last instant read: what is asked at one moment is asked with one text. It changes the speed, no result. */
let lastRead: { at: string; ms: number } | null = null;

function instant(at: string): number {
  if (lastRead !== null && at === lastRead.at) return lastRead.ms;
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) throw new RangeError(`not an instant: ${at}`);
  if (typeof at === 'string') lastRead = { at, ms };
  return ms;
}

/** Days are numbers inside; a campaign without an end day never ends. */
const dayNumber = (day: string | null) =>
  day === null ? Number.POSITIVE_INFINITY : daysBetween('1970-01-01', day);

/** The figures of several spenders under one name, a row for each day. */
function added(lists: { day: string; minor: number }[][]): { day: string; minor: number }[] {
  const byDay = new Map<string, number>();
  for (const { day, minor } of lists.flat()) byDay.set(day, (byDay.get(day) ?? 0) + minor);
  return [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, minor]) => ({ day, minor }));
}

/** For tests inside the package: `./simulate` gives only `createSimPlatform`. */
export function createWorld(input: WorldInput, extra: WorldExtra = {}): SimPlatform {
  const { seed, greed } = input;
  const accounts = new Map<string, Account>();
  /** Counts calls and objects; with the seed it decides what the seed decides. */
  let acts = 0;
  let made = 0;
  let lastAct = Number.NEGATIVE_INFINITY;

  for (const { id, platform, timeZone } of input.accounts) {
    accounts.set(id, {
      id,
      platform,
      timeZone,
      days: daysOf(timeZone, RULES[platform].period),
      objects: [],
      items: new Map(),
      shownFrom: Number.NEGATIVE_INFINITY,
    });
  }

  const accountOf = (id: string): Account => {
    const account = accounts.get(id);
    if (!account) throw new RangeError(`no account ${id}`);
    return account;
  };
  const isOnGroup = ({ platform }: Account) => CAPABILITIES[platform].budgetOn === 'ad_group';

  function make(
    account: Account,
    from: number,
    parent: SimObject | null,
    shown: Pick<LiveObject, 'kind' | 'status'> & Partial<LiveObject>,
  ): SimObject {
    made += 1;
    // code-unit order is the order they were made in
    const id = `sim${String(made).padStart(7, '0')}`;
    const object: SimObject = {
      versions: [
        {
          from,
          shown: {
            id,
            accountId: account.id,
            platform: account.platform,
            externalId: id,
            parentId: parent === null ? null : now(parent).id,
            ours: true,
            marker: null,
            planId: null,
            planKey: null,
            review: 'approved',
            pausedBy: null,
            dailyMinor: null,
            endDay: null,
            ...shown,
          },
        },
      ],
      parent,
      budget: null,
      spender: null,
    };
    account.objects.push(object);
    return object;
  }

  function addSpender(account: Account, object: SimObject, itemId: string, at: number): Spender {
    const { spend } = CAPABILITIES[account.platform];
    const { dailyMinor, endDay } = now(object);
    const day = localDayAt(at, account.timeZone);
    const spender = createSpender({
      rule: RULES[account.platform],
      dayRuleOnly: extra.dayRuleOnly === true,
      dayPerMille: spend.dayPerMille,
      effectMs: spend.effectMinutes * MINUTE,
      days: account.days,
      day,
      madeAt: at,
      budget: dailyMinor ?? 0,
      end: dayNumber(endDay),
      greed,
      seed: mix(seed, made),
    });
    object.spender = spender;
    account.items.set(itemId, [...(account.items.get(itemId) ?? []), spender]);
    return spender;
  }

  for (const { accountId, dailyMinor, startDay, endDay } of extra.campaigns ?? []) {
    const account = accountOf(accountId);
    const at = dayStart(startDay, account.timeZone);
    const shown = { ours: false, status: 'active', endDay } as const;
    let object = make(account, at, null, {
      ...shown,
      kind: 'campaign',
      dailyMinor: isOnGroup(account) ? null : dailyMinor,
    });
    if (isOnGroup(account)) {
      object = make(account, at, object, { ...shown, kind: 'ad_group', dailyMinor });
    }
    const spender = addSpender(account, object, now(object).id, at);
    spender.write({ kind: 'active', value: true, at, atOnce: true });
  }

  /** Applies an action; null when the platform would not take it. */
  function apply(account: Account, change: Change, at: number): SimObject | null {
    const { action, basis } = change;
    const planId = basis.kind === 'plan' ? basis.planId : null;
    const from = account.shownFrom;
    const atOnce = mix(seed, acts, 1) % 2 === 0;

    const ofPath = (kind: LiveObject['kind'], path: string, under: SimObject | null = null) =>
      account.objects.find((object) => {
        const shown = now(object);
        if (!shown.ours || shown.kind !== kind || shown.planKey !== path) return false;
        if (shown.status === 'removed' || (planId !== null && shown.planId !== planId))
          return false;
        return under === null || object.parent === under;
      }) ?? null;
    const parentOf = (path: string): SimObject | null => {
      const campaign = ofPath('campaign', path.split('/')[0] ?? '');
      if (campaign === null || !path.includes('/')) return campaign;
      return ofPath('ad_group', path, campaign);
    };
    const byId = (id: string) =>
      account.objects.find((o) => now(o).id === id && now(o).status !== 'removed') ?? null;
    /** Where the budget, the end day and the spending are: the object itself or its ad groups. */
    const holders = (object: SimObject) => {
      const all = [object, ...account.objects.filter((o) => o.parent === object)];
      return all.filter(({ spender }) => spender !== null);
    };
    const show = (object: SimObject, shown: Partial<LiveObject>) =>
      object.versions.push({ from, shown: { ...now(object), ...shown } });
    const write = (spender: Spender | null, what: Pick<Write, 'kind' | 'value'>) =>
      spender?.write({ ...what, at, atOnce } as Write);
    /** At LinkedIn the ad group and its campaign must both be on. */
    const setRunning = (object: SimObject) => {
      const isOn = (o: SimObject | null) => o === null || now(o).status === 'active';
      write(object.spender, { kind: 'active', value: isOn(object) && isOn(object.parent) });
    };

    switch (action.kind) {
      case 'create_campaign': {
        const { planKey, marker, endDay, campaign } = action;
        const { dailyMinor } = campaign;
        const object = make(account, from, null, {
          kind: 'campaign',
          // made paused and switched on last (design A5); its start day is not waited for
          status: 'paused',
          marker,
          planId,
          planKey,
          endDay,
          dailyMinor: isOnGroup(account) ? null : dailyMinor,
        });
        object.budget = dailyMinor;
        if (!isOnGroup(account)) addSpender(account, object, now(object).id, at);
        return object;
      }
      case 'create_ad_group': {
        const { planKey, marker, endDay, parentKey } = action;
        const parent = parentOf(parentKey);
        if (parent === null) return null;
        const shown = {
          kind: 'ad_group',
          status: 'active',
          marker,
          planId,
          planKey,
          endDay,
        } as const;
        const dailyMinor = isOnGroup(account) ? parent.budget : null;
        const object = make(account, from, parent, { ...shown, dailyMinor });
        if (isOnGroup(account)) {
          // what our side knows and counts is the campaign (Q41.110)
          addSpender(account, object, now(parent).id, at);
          setRunning(object);
        }
        return object;
      }
      case 'create_ad': {
        const { planKey, marker, parentKey } = action;
        const parent = parentOf(parentKey);
        if (parent === null) return null;
        return make(account, from, parent, {
          kind: 'ad',
          status: 'active',
          marker,
          planId,
          planKey,
        });
      }
      case 'create_keywords': {
        const { parentKey, keywords } = action;
        const parent = parentOf(parentKey);
        if (parent === null) return null;
        for (const { text, match } of keywords) {
          const planKey = `${parentKey}/${match}:${text}`;
          make(account, from, parent, { kind: 'keyword', status: 'active', planId, planKey });
        }
        return parent;
      }
      case 'create_lead_form': {
        const { planKey, marker } = action;
        return make(account, from, null, {
          kind: 'lead_form',
          status: 'active',
          marker,
          planId,
          planKey,
        });
      }
      case 'set_status': {
        const { objectId, planKey, status } = action;
        const object = objectId === null ? ofPath('campaign', planKey ?? '') : byId(objectId);
        if (object === null) return null;
        show(
          object,
          status === 'paused' ? { status, pausedBy: PAUSED_BY[basis.kind] } : { status },
        );
        for (const holder of holders(object)) setRunning(holder);
        return object;
      }
      case 'set_budget': {
        const object = byId(action.objectId);
        if (object === null || !['campaign', 'ad_group'].includes(now(object).kind)) return null;
        const holding = holders(object);
        if (holding.length === 0 && object.budget === null) return null;
        if (object.budget !== null) object.budget = action.toMinor;
        for (const holder of holding) {
          show(holder, { dailyMinor: action.toMinor });
          write(holder.spender, { kind: 'budget', value: action.toMinor });
        }
        return object;
      }
      case 'set_end_day': {
        const object = byId(action.objectId);
        if (object === null || !['campaign', 'ad_group'].includes(now(object).kind)) return null;
        for (const each of new Set([object, ...holders(object)])) {
          show(each, { endDay: action.toDay });
          write(each.spender, { kind: 'end', value: dayNumber(action.toDay) });
        }
        return object;
      }
      case 'add_negative_keywords':
      case 'set_bid':
        return byId(action.objectId);
      default:
        return null;
    }
  }

  /** The account's own hard limit is taken and never held: nothing may rest on it (Q41.103). */
  const isCap = (action: ChangeAction) => action.kind === 'set_account_cap';

  return {
    act(at, change, fate) {
      const ms = instant(at);
      const account = accountOf(change.accountId);
      if (ms < lastAct) throw new RangeError(`${at} is before the last change`);
      lastAct = ms;
      acts += 1;
      if (fate === 'refused' || change.platform !== account.platform) return null;
      account.shownFrom = Math.max(account.shownFrom, ms + (mix(seed, acts, 2) % 61) * 1000);
      const object = apply(account, change, ms);
      if (fate === 'lost') return null;
      if (object !== null) return { externalId: now(object).externalId };
      return isCap(change.action) ? { externalId: account.id } : null;
    },

    live(at) {
      const ms = instant(at);
      const list: LiveObject[] = [];
      for (const { objects } of accounts.values()) {
        for (const { versions } of objects) {
          const seen = versions.findLast(({ from }) => from <= ms);
          if (seen) list.push({ ...seen.shown });
        }
      }
      return list;
    },

    figures(at) {
      const ms = instant(at);
      const list: ReturnType<SimPlatform['figures']> = [];
      for (const { id: accountId, platform, items } of accounts.values()) {
        const { figureDelayMinutes, spend } = CAPABILITIES[platform];
        const delay = figureDelayMinutes * MINUTE;
        const settle = spend.settleHours * HOUR;
        for (const [itemId, spenders] of items) {
          const seen = spenders.map((spender) => spender.figures(ms, delay, settle));
          for (const { day, minor } of seen.length === 1 ? (seen[0] ?? []) : added(seen)) {
            list.push({ accountId, itemId, day, minor });
          }
        }
      }
      return list;
    },

    spent(at, accountId, month) {
      const ms = instant(at);
      let sum = 0;
      for (const spenders of accountOf(accountId).items.values()) {
        for (const spender of spenders) sum += spender.spent(ms, month);
      }
      return sum;
    },
  };
}

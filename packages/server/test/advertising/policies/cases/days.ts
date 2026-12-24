// The account days worked out by hand (days-*.json): their reader, and the builder that makes a complete
// `DayInput` from a short text. No import from a test runner: the KPI tools build their days here too.
import type { DayPoint } from '@erp/ads-signals';
import type { PaceItem } from '../../../../src/advertising/pace.ts';
import type {
  DayAd,
  DayCampaign,
  DayDecision,
  DayGroup,
  DayInput,
  DayKeyword,
  Finding,
  TermRow,
} from '../../../../src/advertising/policies/day.ts';
import { RULE_SET_1 } from '../../../../src/advertising/policies/defaults.ts';
import { sumAgo } from '../../../../src/advertising/policies/pace-sums.ts';
import {
  POLICY_KEYS,
  type PolicyKey,
  type PolicyRule,
  type RulesInForce,
  type SumEntry,
} from '../../../../src/advertising/policies/types.ts';
import { type BaseCase, cases } from './cases.ts';

/** The same figures on each day from `from` to `to`; what is not named is 0. A day that was not read gets no row. */
export interface Figures {
  from: string;
  to: string;
  spendMinor?: number;
  impressions?: number;
  clicks?: number;
  leads?: number;
}
interface ObjectPatch {
  id: string;
  /** Default: as what it stands in, else true. */
  ours?: boolean;
  active?: boolean;
  /** Default: as what it stands in; a campaign as the account. */
  since?: string;
  openChange?: boolean;
  /** Default: the sum of what is below it; a group of its keywords, or of its ads when no keyword has figures. */
  figures?: Figures[];
}
export interface KeywordPatch extends ObjectPatch {
  /** Default: `word <id>`. */
  text?: string;
}
export interface AdPatch extends ObjectPatch {
  rejected?: boolean;
  /** Default: of plan `plan` with the ids as keys; null for an ad of a person. */
  plan?: DayAd['plan'];
}
export interface GroupPatch extends ObjectPatch {
  /** Default: two, `<id>-a1` and `<id>-a2`. */
  ads?: AdPatch[];
  /** Default: two, `<id>-k1` and `<id>-k2`, in a search campaign; else none. */
  keywords?: KeywordPatch[];
}
export interface CampaignPatch extends ObjectPatch {
  search?: boolean;
  /** Default: 1,000. */
  dailyMinor?: number | null;
  /** Default: 100. */
  smallestMinor?: number;
  targetMinor?: number | null;
  countsLeads?: boolean;
  pausedByCourse?: boolean;
  startWaits?: boolean;
  blockedTerms?: number;
  /** Default: two, `<id>-g1` and `<id>-g2`. */
  groups?: GroupPatch[];
  /** When a raise of it was last sent, less than 48 hours ago. */
  raisedAt?: string;
}
/** What differs from a calm Tuesday, 2 June 2026, with rule set 1, in USD, with one search campaign. */
export interface DayPatch {
  day?: string;
  /** Default: the day before `day`. */
  settledThrough?: string;
  /** Default: through `settledThrough`, complete. */
  figures?: { through?: string | null; complete?: boolean };
  /** Default: 60 days up to `settledThrough`. */
  readFrom?: string;
  unread?: string[];
  minorPerUsdCent?: string;
  rules?: Partial<
    Record<
      PolicyKey,
      { enabled?: boolean; params?: PolicyRule['params']; when?: PolicyRule['when'] }
    >
  >;
  account?: {
    id?: string;
    /** Default: 120 days before `day`. */
    since?: string;
    /** Default: the sum of the campaigns. */
    figures?: Figures[];
    /** Default: 60,000. */
    limitMinor?: number;
    /** Default: a 35th of the limit, down: what Google gives in a month of 31 days (case P-01). */
    fullDailyMinor?: number;
    /** Default: true. */
    resultsMeasured?: boolean;
  };
  /** Default: one, `c1`. */
  campaigns?: CampaignPatch[];
  /** Default: `day` at 06:00 UTC. */
  now?: string;
  /** Default: 100 days before `now`. */
  firstActiveAt?: string | null;
  /** Default: our present sum, for ten days. */
  sums?: SumEntry[];
  /** Default: null. A row's campaign: `c1`; clicks and leads: 0. */
  terms?: {
    complete?: boolean;
    brands?: string[];
    rows: (Pick<TermRow, 'text' | 'spendMinor'> & Partial<TermRow>)[];
  };
}

/** The first step that can prove the case alone. */
export type DayStep = 'TADPS07b' | 'TADPS08a' | 'TADPS09' | 'TADPS11a' | 'TADPS08b';
/** `holds` null: the rule has no finding on this subject. Of `vars` only what is named is compared. */
export type FindingPart = Pick<Finding, 'policyKey' | 'subjectId' | 'vars'> & {
  holds: boolean | null;
};
/** Of `figures` only what is named is compared; not there: nothing. */
export type ExpectedDecision = Omit<DayDecision, 'figures'> & Partial<Pick<DayDecision, 'figures'>>;
export interface DayCase extends BaseCase {
  input: DayInput;
  expect: {
    /**
     * TADPS08a, TADPS09, TADPS11a: every finding of the rules that step reads (`COMPLETE`), complete, and
     * that step's input. Else the parts in focus, for TADPS07b.
     */
    findings: (Finding | FindingPart)[];
    /**
     * All of the day, in order; without `_day` unless the case is about it. A budget case: what is left of
     * `planBudgets` after `fitChanges` with room for 20.
     */
    decisions: ExpectedDecision[];
  };
  /** Budget cases: the most that may run after the day, in all campaigns whose budget is known. */
  total?: number;
  step: DayStep;
}
/** The rules whose findings a case holds completely, by its step. */
export const COMPLETE: Partial<Record<DayStep, readonly PolicyKey[]>> = {
  TADPS08a: ['stop_waste', 'stop_wasteful_keywords'],
  TADPS09: ['keep_course', 'move_budget'],
  TADPS11a: [],
};
export const DAY_FILES = ['days-waste', 'days-budget', 'days-terms', 'days-ads', 'days-whole'];

/** The day cases, all or those of one step, a fresh copy at each call. */
export function dayCases(step?: DayStep): DayCase[] {
  return DAY_FILES.flatMap((file) => cases<Omit<DayCase, 'input'> & { input: DayPatch }>(file))
    .filter((c) => step === undefined || c.step === step)
    .map((c) => ({ ...c, input: dayInput(c.input) }));
}

const DAY_MS = 86_400_000;
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
}
const daysBetween = (from: string, to: string): string[] => {
  const list: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) list.push(day);
  return list;
};

/** A misspelt member would leave its default in force unseen. */
function only(value: object, names: string): void {
  const known = names.split(' ');
  const other = Object.keys(value).find((name) => !known.includes(name));
  if (other !== undefined) throw new Error(`day: unknown member "${other}"`);
}

/** Rows of several objects as one, by day. */
function added(lists: readonly (readonly DayPoint[])[]): DayPoint[] {
  const byDay = new Map<string, DayPoint>();
  for (const row of lists.flat()) {
    const sum = byDay.get(row.day);
    if (!sum) {
      byDay.set(row.day, { ...row });
      continue;
    }
    sum.spendMinor += row.spendMinor;
    sum.impressions += row.impressions;
    sum.clicks += row.clicks;
    sum.leads += row.leads;
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

const OBJECT = 'id ours active since openChange figures';

export function dayInput(patch: DayPatch = {}): DayInput {
  only(
    patch,
    'day settledThrough figures readFrom unread minorPerUsdCent rules account campaigns now firstActiveAt sums terms',
  );
  const day = patch.day ?? '2026-06-02';
  const settledThrough = patch.settledThrough ?? addDays(day, -1);
  const readFrom = patch.readFrom ?? addDays(settledThrough, -59);
  const unread = patch.unread ?? [];
  const readDays = daysBetween(readFrom, settledThrough).filter((d) => !unread.includes(d));
  const read = new Set(readDays);

  const rowsOf = (figures: readonly Figures[], since: string): DayPoint[] => {
    const rows = figures.flatMap((given) => {
      only(given, 'from to spendMinor impressions clicks leads');
      const { from, to, spendMinor = 0, impressions = 0, clicks = 0, leads = 0 } = given;
      if (from > to || from < since || from < readFrom || to > settledThrough) {
        throw new Error(`day: figures from ${from} to ${to} are not inside the read days`);
      }
      return daysBetween(from, to)
        .filter((d) => read.has(d))
        .map((d) => ({
          day: d,
          spendMinor,
          impressions,
          clicks,
          leads,
          customers: 0,
          valueMinor: 0,
        }));
    });
    if (new Set(rows.map((row) => row.day)).size < rows.length) {
      throw new Error('day: two rows of one day');
    }
    return rows;
  };
  const objectOf = (
    given: ObjectPatch,
    parent: { ours: boolean; since: string },
    below: readonly (readonly DayPoint[])[],
  ) => {
    const since = given.since ?? parent.since;
    return {
      id: given.id,
      ours: given.ours ?? parent.ours,
      active: given.active ?? true,
      since,
      openChange: given.openChange ?? false,
      days: given.figures ? rowsOf(given.figures, since) : added(below),
    };
  };
  const inside = (given: ObjectPatch, parent: { ours: boolean; since: string }) => ({
    ours: given.ours ?? parent.ours,
    since: given.since ?? parent.since,
  });

  const groupOf = (
    given: GroupPatch,
    campaign: { id: string; ours: boolean; since: string },
    search: boolean,
  ): DayGroup => {
    only(given, `${OBJECT} ads keywords`);
    const own = inside(given, campaign);
    const two = (letter: string) => [1, 2].map((n) => ({ id: `${given.id}-${letter}${n}` }));
    const ads = (given.ads ?? two('a')).map((ad: AdPatch): DayAd => {
      only(ad, `${OBJECT} rejected plan`);
      const object = objectOf(ad, own, []);
      const plan = {
        planId: 'plan',
        campaignKey: campaign.id,
        adGroupKey: given.id,
        adKey: ad.id,
      };
      return {
        ...object,
        rejected: ad.rejected ?? false,
        plan: ad.plan !== undefined ? ad.plan : object.ours ? plan : null,
      };
    });
    const keywords = (given.keywords ?? (search ? two('k') : [])).map(
      (keyword: KeywordPatch): DayKeyword => {
        only(keyword, `${OBJECT} text`);
        return { ...objectOf(keyword, own, []), text: keyword.text ?? `word ${keyword.id}` };
      },
    );
    const below = keywords.some((keyword) => keyword.days.length > 0) ? keywords : ads;
    const rows = below.map((object) => object.days);
    return { ...objectOf(given, campaign, rows), ads, keywords };
  };

  const account = patch.account ?? {};
  only(account, 'id since figures limitMinor fullDailyMinor resultsMeasured');
  const accountSince = account.since ?? addDays(day, -120);
  const campaignOf = (given: CampaignPatch): DayCampaign => {
    only(
      given,
      `${OBJECT} search dailyMinor smallestMinor targetMinor countsLeads pausedByCourse startWaits blockedTerms groups raisedAt`,
    );
    const own = inside(given, { ours: true, since: accountSince });
    const search = given.search ?? true;
    const groups = (given.groups ?? [{ id: `${given.id}-g1` }, { id: `${given.id}-g2` }]).map(
      (group) => groupOf(group, { id: given.id, ...own }, search),
    );
    return {
      ...objectOf(
        given,
        own,
        groups.map((group) => group.days),
      ),
      search,
      dailyMinor: given.dailyMinor === undefined ? 1000 : given.dailyMinor,
      smallestMinor: given.smallestMinor ?? 100,
      targetMinor: given.targetMinor ?? null,
      countsLeads: given.countsLeads ?? true,
      pausedByCourse: given.pausedByCourse ?? false,
      startWaits: given.startWaits ?? false,
      blockedTerms: given.blockedTerms ?? 0,
      groups,
    };
  };
  const given = patch.campaigns ?? [{ id: 'c1' }];
  const campaigns = given.map(campaignOf);

  const limitMinor = account.limitMinor ?? 60_000;
  const fullDailyMinor = account.fullDailyMinor ?? Math.floor(limitMinor / 35);
  const now = patch.now ?? `${day}T06:00:00.000Z`;
  const earlier = (days: number) => new Date(Date.parse(now) - days * DAY_MS).toISOString();
  const items = campaigns.flatMap((campaign, i): PaceItem[] =>
    campaign.ours
      ? [
          {
            id: campaign.id,
            active: campaign.active,
            dailyMinor: campaign.dailyMinor ?? 0,
            lastRaiseAt: given[i]?.raisedAt ?? null,
          },
        ]
      : [],
  );
  const running = items.reduce((sum, item) => sum + (item.active ? item.dailyMinor : 0), 0);
  const sums = patch.sums ?? [{ at: earlier(10), minor: running }];

  const { figures = {}, terms } = patch;
  only(figures, 'through complete');
  if (terms) only(terms, 'complete brands rows');
  return {
    accountId: account.id ?? 'acc',
    day,
    rules: rulesOf(patch.rules ?? {}),
    settledThrough,
    figures: {
      through: figures.through === undefined ? settledThrough : figures.through,
      complete: figures.complete ?? true,
    },
    readDays,
    minorPerUsdCent: patch.minorPerUsdCent ?? '1',
    account: {
      since: accountSince,
      days: account.figures
        ? rowsOf(account.figures, accountSince)
        : added(campaigns.map((campaign) => campaign.days)),
      limitMinor,
      fullDailyMinor,
      resultsMeasured: account.resultsMeasured ?? true,
    },
    campaigns,
    pace: {
      now,
      fullDailyMinor,
      firstActiveAt: patch.firstActiveAt === undefined ? earlier(100) : patch.firstActiveAt,
      items,
      ...sumAgo(sums, now),
    },
    sums,
    terms: terms
      ? {
          complete: terms.complete ?? true,
          brands: terms.brands ?? [],
          rows: terms.rows.map((row) => {
            only(row, 'campaignId text spendMinor clicks leads');
            return { campaignId: 'c1', clicks: 0, leads: 0, ...row };
          }),
        }
      : null,
  };
}

/** Rule set 1; a rule that is named holds as a rule of the tenant. */
function rulesOf(given: NonNullable<DayPatch['rules']>): RulesInForce {
  only(given, POLICY_KEYS.join(' '));
  const rules = POLICY_KEYS.map((key) => {
    const { enabled, rule } = structuredClone(RULE_SET_1.rules[key]);
    const own = given[key];
    if (!own) return [key, { enabled, rule, tenantVersion: null }];
    only(own, 'enabled params when');
    const params = { ...rule.params, ...own.params };
    return [
      key,
      {
        enabled: own.enabled ?? enabled,
        rule: { ...rule, params, when: own.when ?? rule.when },
        tenantVersion: 1,
      },
    ];
  });
  return { on: true, version: 1, rules: Object.fromEntries(rules) as RulesInForce['rules'] };
}

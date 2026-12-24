// The day cases are the specification of the steps that decide a day. This file checks the cases
// themselves: exact members and types, inputs that hold together, complete findings, amounts within the
// total, and that every rule, line and limit the brief names has its cases.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { DayCampaign, DayInput, Finding } from '../../../src/advertising/policies/day.ts';
import { paramsOf, varsOf } from '../../../src/advertising/policies/format.ts';
import { POLICY_KEYS, type PolicyKey } from '../../../src/advertising/policies/types.ts';
import { cases } from './cases/cases.ts';
import {
  addDays,
  COMPLETE,
  DAY_FILES,
  type DayCase,
  type DayStep,
  dayCases,
  dayInput,
} from './cases/days.ts';

const minor = z.int().nonnegative();
const id = z.string().min(1);
const flag = z.boolean();
const day = z.iso.date();
const instant = z.iso.datetime({ precision: 3 });
const key = z.enum(POLICY_KEYS);

// A figure may be bad: that is a case. The other amounts of an input are always sound.
const point = z.strictObject({
  day,
  spendMinor: z.int(),
  impressions: z.int(),
  clicks: z.int(),
  leads: z.number(),
  customers: z.literal(0),
  valueMinor: z.literal(0),
});
const object = {
  id,
  ours: flag,
  active: flag,
  since: day,
  openChange: flag,
  days: z.array(point),
};
const place = z.strictObject({ planId: id, campaignKey: id, adGroupKey: id, adKey: id });
const campaign = z.strictObject({
  ...object,
  search: flag,
  dailyMinor: minor.nullable(),
  smallestMinor: minor,
  targetMinor: minor.nullable(),
  countsLeads: flag,
  pausedByCourse: flag,
  startWaits: flag,
  blockedTerms: minor,
  groups: z.array(
    z.strictObject({
      ...object,
      ads: z.array(z.strictObject({ ...object, rejected: flag, plan: place.nullable() })),
      keywords: z.array(z.strictObject({ ...object, text: id })),
    }),
  ),
});
const rule = z.strictObject({
  enabled: flag,
  rule: z.strictObject({
    version: z.literal(1),
    signal: id,
    level: id,
    params: z.record(id, z.number()),
    when: z.strictObject({ v: z.literal(1), root: z.looseObject({ op: id }) }),
    // biome-ignore lint/suspicious/noThenProperty: `then` is the rule's member of Q41.1310
    then: z.strictObject({ do: id }),
  }),
  tenantVersion: z.int().nullable(),
});
const INPUT = z.strictObject({
  accountId: id,
  day,
  rules: z.strictObject({
    on: flag,
    version: z.int(),
    rules: z.strictObject(Object.fromEntries(POLICY_KEYS.map((name) => [name, rule]))),
  }),
  settledThrough: day,
  figures: z.strictObject({ through: day.nullable(), complete: flag }),
  readDays: z.array(day),
  minorPerUsdCent: z.string().regex(/^\d+(\.\d+)?$/),
  account: z.strictObject({
    since: day,
    days: z.array(point),
    limitMinor: minor,
    fullDailyMinor: minor,
    resultsMeasured: flag,
  }),
  campaigns: z.array(campaign),
  pace: z.strictObject({
    now: instant,
    fullDailyMinor: minor,
    firstActiveAt: instant.nullable(),
    items: z.array(
      z.strictObject({ id, active: flag, dailyMinor: minor, lastRaiseAt: instant.nullable() }),
    ),
    sumAgoMinor: minor,
    idle: flag,
  }),
  sums: z.array(z.strictObject({ at: instant, minor })),
  terms: z
    .strictObject({
      complete: flag,
      rows: z.array(
        z.strictObject({
          campaignId: id,
          text: id,
          spendMinor: minor,
          clicks: minor,
          leads: z.number(),
        }),
      ),
      brands: z.array(id),
    })
    .nullable(),
});

const value = z.union([z.string(), z.number(), flag, z.null()]);
const vars = z.record(id, value);
const FINDING = z.strictObject({
  policyKey: key,
  subjectId: id,
  campaignId: id.nullable(),
  groupId: id.nullable(),
  holds: flag,
  vars,
});
const PART = z.strictObject({ policyKey: key, subjectId: id, holds: flag.nullable(), vars });

const DECISION = z.strictObject({
  policyKey: z.enum(['_day', ...POLICY_KEYS]),
  subjectId: id.max(80),
  outcome: z.enum([
    'day',
    'change',
    'last_ad',
    'figures_missing',
    'results_not_measured',
    'too_little_data',
    'bad_input',
    'full',
    'list_incomplete',
    'no_writer',
    'asked',
    'noted',
    'limits_set',
    'proposed_limits',
  ]),
  proposal: z
    .discriminatedUnion('do', [
      z.strictObject({
        do: z.literal('pause'),
        level: z.enum(['campaign', 'ad_group', 'keyword']),
        objectId: id,
      }),
      z.strictObject({ do: z.literal('start'), campaignId: id }),
      z.strictObject({
        do: z.literal('set_budget'),
        campaignId: id,
        fromMinor: minor,
        toMinor: minor,
      }),
      z.strictObject({ do: z.literal('block_term'), campaignId: id, text: id }),
    ])
    .nullable(),
  refresh: place.nullable(),
  alarm: z.enum(['rule_note', 'rule_last_ad']).nullable(),
  figures: z.record(id, z.union([z.string(), z.number()])).optional(),
});
const STEPS = ['TADPS07b', 'TADPS08a', 'TADPS09', 'TADPS11a', 'TADPS08b'] as const;
const CASE = z.strictObject({
  id: z.string().regex(/^D[WBTAH]-\d\d$/),
  title: id,
  step: z.enum(STEPS),
  why: z.string().min(20),
  input: INPUT,
  total: minor.optional(),
  expect: z.strictObject({
    findings: z.array(z.union([FINDING, PART])),
    decisions: z.array(DECISION),
  }),
});

const ALL = dayCases();
const idsOf = (list: DayCase[]) => list.map((c) => c.id);
/** The ids of the cases that break a rule, with what breaks it. */
const broken = (rule: (c: DayCase) => unknown[]) =>
  ALL.flatMap((c) => rule(c).map((what) => `${c.id}: ${JSON.stringify(what)}`));
const twice = <T>(list: readonly T[]) => list.filter((x, i) => list.indexOf(x) !== i);
const objectsOf = (input: DayInput) =>
  input.campaigns.flatMap((c) => [c, ...c.groups.flatMap((g) => [g, ...g.ads, ...g.keywords])]);
const isMonday = (text: string) => new Date(text).getUTCDay() === 1;
const isWhole = (finding: object): finding is Finding => 'campaignId' in finding;
const partOf = (c: DayCase, policyKey: PolicyKey, subjectId?: string) =>
  c.expect.findings.filter(
    (f) => f.policyKey === policyKey && (subjectId === undefined || f.subjectId === subjectId),
  );
/** What a rule may judge or change (Q41.1314, 4), read anew from the input. */
const isFree =
  (input: DayInput, minAgeDays: number) =>
  (o: Pick<DayCampaign, 'ours' | 'active' | 'openChange' | 'since'>) =>
    o.ours && o.active && !o.openChange && addDays(o.since, minAgeDays) <= input.day;
/** The campaigns the budget step may change. */
const changeable = ({ input }: DayCase) =>
  input.campaigns.filter(
    isFree(input, paramsOf(input.rules.rules.move_budget.rule).own.minAgeDays ?? 0),
  );
/** Has the account campaigns, and are all of them for visits? */
const onlyVisits = ({ input }: DayCase) =>
  input.campaigns.length > 0 && input.campaigns.every((c) => !c.countsLeads);
const PLACE = { noLead: 0, visits: 1, leads: 2 };
/** Where line 5 of Q41.1316 has a campaign (TADPS02d): its group, then leads or clicks per unit in 28 days. */
const strengthOf = (input: DayInput, { countsLeads, days }: DayCampaign) => {
  const rows = days.filter((d) => d.day >= addDays(input.settledThrough, -27));
  const sum = (name: 'spendMinor' | 'clicks' | 'leads') => rows.reduce((n, d) => n + d[name], 0);
  const hits = sum(countsLeads ? 'leads' : 'clicks');
  const group = countsLeads ? (hits > 0 ? 'leads' : 'noLead') : 'visits';
  return { place: PLACE[group], value: hits === 0 ? 0 : hits / sum('spendMinor') };
};
/** Below 0: `a` is the weaker one. */
const compared = (input: DayInput, a: DayCampaign, b: DayCampaign) => {
  const [x, y] = [strengthOf(input, a), strengthOf(input, b)];
  return x.place - y.place || x.value - y.value;
};
/** The campaigns line 5 paused, those it could have paused as well, those it started and those it left. */
const lineFive = (c: DayCase) => {
  const ids = (kind: string) =>
    c.expect.decisions.flatMap((d) =>
      d.policyKey === 'keep_course' && d.proposal?.do === kind ? [d.subjectId] : [],
    );
  const [paused, started] = [ids('pause'), ids('start')];
  const waiting = c.input.campaigns.filter((x) => x.pausedByCourse && !x.active);
  return {
    paused: c.input.campaigns.filter((x) => paused.includes(x.id)),
    kept: changeable(c).filter((x) => !paused.includes(x.id)),
    started: waiting.filter((x) => started.includes(x.id)),
    left: waiting.filter((x) => !started.includes(x.id)),
  };
};

describe('dayInput', () => {
  it('without a patch: rule set 1, USD, a search campaign of two groups of two ads and two keywords, 60 read days', () => {
    const input = dayInput();
    expect(INPUT.safeParse(input).success).toBe(true);
    expect(input).toMatchObject({
      day: '2026-06-02',
      settledThrough: '2026-06-01',
      minorPerUsdCent: '1',
      terms: null,
    });
    expect(input.readDays).toHaveLength(60);
    expect(Object.values(input.rules.rules).filter((r) => !r.enabled)).toHaveLength(1);
    const [only] = input.campaigns;
    expect(input.campaigns).toHaveLength(1);
    expect(only?.search).toBe(true);
    expect(only?.groups.map((g) => [g.ads.length, g.keywords.length])).toEqual([
      [2, 2],
      [2, 2],
    ]);
    expect(dayInput()).toEqual(input);
    expect(dayInput().campaigns).not.toBe(input.campaigns);
  });

  it('adds up what is below an object without figures, and leaves out a day that was not read', () => {
    const on = (from: string, to: string, spendMinor: number, leads: number) => [
      { from, to, spendMinor, leads },
    ];
    const input = dayInput({
      unread: ['2026-05-30'],
      campaigns: [
        {
          id: 'a',
          groups: [
            {
              id: 'g',
              keywords: [
                { id: 'k', figures: on('2026-05-29', '2026-05-31', 5, 1) },
                { id: 'l', figures: on('2026-05-31', '2026-06-01', 7, 0.5) },
              ],
            },
          ],
        },
        { id: 'b', figures: on('2026-06-01', '2026-06-01', 100, 0) },
      ],
    });
    const short = (days: DayInput['account']['days']) =>
      days.map((d) => [d.day.slice(5), d.spendMinor, d.leads]);
    const sum = [
      ['05-29', 5, 1],
      ['05-31', 12, 1.5],
      ['06-01', 7, 0.5],
    ];
    expect(short(input.campaigns[0]?.groups[0]?.days ?? [])).toEqual(sum);
    expect(short(input.campaigns[0]?.days ?? [])).toEqual(sum);
    expect(short(input.account.days)).toEqual([...sum.slice(0, 2), ['06-01', 107, 0.5]]);
  });

  it.each([
    ['a misspelt member', { limit: 5 }],
    ['one of the account', { account: { limit: 5 } }],
    ['one of a campaign', { campaigns: [{ id: 'a', daily: 5 }] }],
    [
      'one of a keyword',
      { campaigns: [{ id: 'a', groups: [{ id: 'g', keywords: [{ id: 'k', word: '' }] }] }] },
    ],
    ['one of a rule', { rules: { keep_course: { on: false } } }],
    ['a rule nobody knows', { rules: { stop_all: {} } }],
    [
      'figures after the last settled day',
      { account: { figures: [{ from: '2026-06-02', to: '2026-06-02' }] } },
    ],
    [
      'two rows of one day',
      {
        account: {
          figures: [
            { from: '2026-06-01', to: '2026-06-01' },
            { from: '2026-06-01', to: '2026-06-01' },
          ],
        },
      },
    ],
  ])('%s throws', (_, patch) => {
    expect(() => dayInput(patch as never)).toThrow(/^day: /);
  });
});

describe('the day cases', () => {
  it('have ids that are unique in all case files', () => {
    const others = [
      'pace',
      'pace-state',
      'pace-sums',
      'pace-verdict',
      'pace-launch',
      'rule-sets',
      'attacks',
    ];
    expect(
      twice([...idsOf(ALL), ...others.flatMap((name) => cases(name).map((c) => c.id))]),
    ).toEqual([]);
  });

  it('have exactly the members and types of `DayInput`, `Finding` and `DayDecision`', () => {
    const wrong = broken((c) => {
      const read = CASE.safeParse(c);
      return read.success ? [] : [z.prettifyError(read.error)];
    });
    expect(wrong).toEqual([]);
  });

  it('are given by step, a fresh copy each time', () => {
    expect(STEPS.flatMap((step: DayStep) => idsOf(dayCases(step))).sort()).toEqual(
      idsOf(ALL).sort(),
    );
    expect(dayCases('TADPS09')[0]?.input).not.toBe(dayCases('TADPS09')[0]?.input);
  });

  it('have inputs that hold together', () => {
    const wrong = broken(({ input }) => {
      const read = new Set(input.readDays);
      const running = input.campaigns
        .filter((c) => c.ours)
        .map((c) => ({ id: c.id, active: c.active, dailyMinor: c.dailyMinor ?? 0 }));
      const items = input.pace.items.map(({ lastRaiseAt: _, ...item }) => item);
      const lists = [input.account.days, ...objectsOf(input).map((o) => o.days)];
      return [
        ...twice(input.readDays),
        ...input.readDays.filter((d) => d > input.settledThrough),
        ...lists.flatMap((days) => twice(days.map((d) => d.day))),
        ...lists.flat().filter((d) => d.day > input.settledThrough || !read.has(d.day)),
        ...objectsOf(input).filter((o) => o.days.some((d) => d.day < o.since)),
        ...twice(objectsOf(input).map((o) => o.id)),
        ...(input.settledThrough < input.day ? [] : ['settledThrough']),
        ...(input.pace.now.startsWith(input.day) ? [] : ['now']),
        ...(input.pace.fullDailyMinor === input.account.fullDailyMinor ? [] : ['fullDailyMinor']),
        ...(JSON.stringify(items) === JSON.stringify(running) ? [] : [items]),
        ...(input.terms && !isMonday(input.day) ? ['terms on another day'] : []),
      ];
    });
    expect(wrong).toEqual([]);
  });

  it('name in their findings what the signal gives, by type; a complete finding names all of it', () => {
    const wrong = broken((c) =>
      c.expect.findings.flatMap((f) => {
        const { signal, level } = c.input.rules.rules[f.policyKey].rule;
        const types: Record<string, string> = { ...varsOf(signal, level) };
        const bad = Object.entries(f.vars).filter(
          ([name, v]) => v !== null && (typeof v === 'string' ? 'text' : typeof v) !== types[name],
        );
        const missing = isWhole(f) ? Object.keys(types).filter((name) => !(name in f.vars)) : [];
        return [...bad, ...missing];
      }),
    );
    expect(wrong).toEqual([]);
  });

  it('give leads a finding only from 3 away from the median on, or when too few days are known', () => {
    const { minPoints = 14, window = 28 } = paramsOf(
      dayInput().rules.rules.notify_anomaly.rule,
    ).signal;
    const wrong = broken((c) => {
      const { account, readDays, settledThrough } = c.input;
      const leads = (d: string) => account.days.find((row) => row.day === d)?.leads ?? 0;
      const before = readDays
        .filter((d) => d >= account.since && d >= addDays(settledThrough, -window))
        .filter((d) => d < settledThrough)
        .map(leads)
        .sort((a, b) => a - b);
      const half = Math.floor(before.length / 2);
      const median = ((before[half] ?? 0) + (before[before.length - 1 - half] ?? 0)) / 2;
      const has = before.length < minPoints || Math.abs(leads(settledThrough) - median) >= 3;
      return partOf(c, 'notify_anomaly', 'leads').filter((f) => (f.holds !== null) !== has);
    });
    expect(wrong).toEqual([]);
  });

  it('for TADPS08a, TADPS09 and TADPS11a: every finding of the rules it reads, one per subject', () => {
    /** The objects the rule may judge (Q41.1314, 4), read anew from the input. */
    const subjects = (c: DayCase, policyKey: PolicyKey): string[] => {
      const { input } = c;
      const { enabled, rule: held } = input.rules.rules[policyKey];
      if (!enabled) return [];
      const { minAgeDays = 0, minDay = 0 } = paramsOf(held).own;
      if (policyKey === 'move_budget') return onlyVisits(c) ? [] : [input.accountId];
      if (policyKey === 'keep_course') {
        const month = input.settledThrough.slice(0, 7);
        const dayOfMonth = Number(input.settledThrough.slice(8));
        const first = [`${month}-01`, input.account.since].sort()[1] as string;
        const unread = Array.from({ length: dayOfMonth }, (_, i) => addDays(`${month}-01`, i)).some(
          (d) => d >= first && !input.readDays.includes(d),
        );
        const asked = input.day.startsWith(month) && dayOfMonth >= minDay && !unread;
        return asked ? [input.accountId] : [];
      }
      const free = isFree(input, minAgeDays);
      return input.campaigns
        .filter((c) => free(c) && c.countsLeads)
        .flatMap((c) => c.groups.filter(free))
        .flatMap((g) =>
          policyKey === 'stop_waste' ? [g.id] : g.keywords.filter(free).map((k) => k.id),
        );
    };
    const wrong = broken((c) => {
      const keys = COMPLETE[c.step];
      if (!keys) return [];
      const wanted = keys.flatMap((k) => subjects(c, k).map((s) => `${k} ${s}`)).sort();
      const given = c.expect.findings.map((f) => `${f.policyKey} ${f.subjectId}`).sort();
      const parts = c.expect.findings.filter((f) => !isWhole(f));
      return JSON.stringify(wanted) === JSON.stringify(given) ? parts : [{ wanted, given }];
    });
    expect(wrong).toEqual([]);
  });

  it('count for `move_budget` only campaigns whose leads count, and have no finding of it without one', () => {
    const wrong = broken((c) => {
      const campaigns = changeable(c).filter((x) => x.countsLeads).length;
      return partOf(c, 'move_budget').filter((f) =>
        onlyVisits(c)
          ? f.holds !== null
          : f.vars.campaigns !== campaigns || f.holds !== campaigns >= 2,
      );
    });
    expect(wrong).toEqual([]);
  });

  it('pause the weakest campaign first and start the strongest first, by the order of TADPS02d', () => {
    const wrong = broken((c) => {
      const { paused, kept, started, left } = lineFive(c);
      const order = (a: DayCampaign, b: DayCampaign) => compared(c.input, a, b);
      const name = (what: string, a: DayCampaign, b: DayCampaign) => `${what} ${a.id}, not ${b.id}`;
      return [
        ...(paused.length > 0 && kept.length === 0 ? ['the last campaign is paused'] : []),
        ...paused.flatMap((p) =>
          kept
            .filter((k) => (order(p, k) || (p.id < k.id ? -1 : 1)) > 0)
            .map((k) => name('paused', p, k)),
        ),
        // One that is left may have been too large for the room.
        ...started.flatMap((s) =>
          left
            .filter((l) => (l.dailyMinor ?? 0) <= (s.dailyMinor ?? 0))
            .filter((l) => (order(l, s) || (s.id < l.id ? -1 : 1)) > 0)
            .map((l) => name('started', s, l)),
        ),
      ];
    });
    expect(wrong).toEqual([]);
  });

  it('have decisions in the order of the day, each with what its outcome needs', () => {
    const wrong = broken(({ expect: { decisions }, input }) => {
      const rank = (d: (typeof decisions)[number]) => {
        const p = d.proposal;
        if (d.policyKey === '_day') return 0;
        if (!p) return 4;
        if (p.do === 'block_term') return 3;
        return p.do === 'pause' || (p.do === 'set_budget' && p.toMinor < p.fromMinor) ? 1 : 2;
      };
      const place = (d: (typeof decisions)[number]) =>
        `${rank(d)} ${(POLICY_KEYS as readonly string[]).indexOf(d.policyKey)} ${d.subjectId}`;
      const places = decisions.map(place);
      const known = new Set([
        input.accountId,
        ...objectsOf(input).map((o) => o.id),
        ...['spend', 'clicks', 'leads', 'costPerClick'],
      ]);
      const budgets = new Map(input.campaigns.map((c) => [c.id, c.dailyMinor]));
      return [
        ...(JSON.stringify(places) === JSON.stringify([...places].sort()) ? [] : [places]),
        ...twice(decisions.map((d) => `${d.policyKey} ${d.subjectId}`)),
        ...decisions.filter((d) => (d.outcome === 'change') !== (d.proposal !== null)),
        ...decisions.filter((d) => (d.outcome === 'no_writer') !== (d.refresh !== null)),
        ...decisions.filter((d) => d.proposal?.do !== 'block_term' && !known.has(d.subjectId)),
        ...decisions.filter(
          ({ proposal: p }) =>
            p?.do === 'set_budget' &&
            (p.fromMinor !== budgets.get(p.campaignId) || p.fromMinor === p.toMinor),
        ),
        ...(decisions.filter((d) => d.proposal).length > 20 ? ['more than 20 changes'] : []),
      ];
    });
    expect(wrong).toEqual([]);
  });

  it('about budgets have a total, and what would run is within it', () => {
    const wrong = broken((c) => {
      if (c.total === undefined) return c.id.startsWith('DB') ? ['no total'] : [];
      const runs = new Map(
        c.input.campaigns.filter((x) => x.active).map((x) => [x.id, x.dailyMinor ?? 0]),
      );
      for (const { proposal: p } of c.expect.decisions) {
        if (p?.do === 'pause' && p.level === 'campaign') runs.delete(p.objectId);
        if (p?.do === 'set_budget') runs.set(p.campaignId, p.toMinor);
        if (p?.do === 'start') {
          const started = c.input.campaigns.find((x) => x.id === p.campaignId);
          if (started?.active !== false) return [p];
          runs.set(p.campaignId, started.dailyMinor ?? 0);
        }
      }
      const sum = [...runs.values()].reduce((a, b) => a + b, 0);
      return sum <= c.total ? [] : [{ sum, total: c.total }];
    });
    expect(wrong).toEqual([]);
  });
});

describe('what the day cases cover', () => {
  /** Every condition the brief names holds for one case at least; else its title is reported. */
  const occur = (wanted: Record<string, (c: DayCase) => boolean>, list = ALL) =>
    expect(Object.keys(wanted).filter((title) => !list.some(wanted[title] as never))).toEqual([]);
  const of = (letter: string) => ALL.filter((c) => c.id.startsWith(`D${letter}`));
  const has = (c: DayCase, outcome: string) =>
    c.expect.decisions.some((d) => d.outcome === outcome);
  const proposals = (c: DayCase) =>
    c.expect.decisions.flatMap((d) => (d.proposal ? [{ ...d, p: d.proposal }] : []));

  it('enough of each kind', () => {
    expect(DAY_FILES.map((file) => cases(file).length).reduce((a, b) => a + b)).toBe(ALL.length);
    expect(ALL.length).toBeGreaterThanOrEqual(60);
    expect(of('W').length).toBeGreaterThanOrEqual(12);
    expect(of('B').length).toBeGreaterThanOrEqual(24);
    expect(of('T').length).toBeGreaterThanOrEqual(8);
  });

  it('each of the seven rules fires, does not, and stands exactly at its limit', () => {
    const fires = (k: PolicyKey, holds: boolean) => (c: DayCase) =>
      partOf(c, k).some((f) => f.holds === holds);
    const at = (k: PolicyKey, name: string, wanted: unknown) => (c: DayCase) =>
      partOf(c, k).some((f) => f.vars[name] === wanted);
    const word = (spendMinor: number, blocked: boolean) => (c: DayCase) =>
      c.input.campaigns[0]?.targetMinor === 400 &&
      (c.input.terms?.rows ?? []).some(
        (row) =>
          row.spendMinor === spendMinor &&
          proposals(c).some(({ p }) => p.do === 'block_term' && p.text === row.text) === blocked,
      );
    const signalled = [
      'stop_waste',
      'stop_wasteful_keywords',
      'keep_course',
      'move_budget',
      'refresh_tired_ad',
      'notify_anomaly',
    ] as const;
    occur({
      ...Object.fromEntries(
        signalled.flatMap((k) => [
          [`${k} fires`, fires(k, true)],
          [`${k} does not`, fires(k, false)],
        ]),
      ),
      'stop_waste, 0.05': at('stop_waste', 'probability', 0.05),
      'stop_wasteful_keywords, 0.05': at('stop_wasteful_keywords', 'probability', 0.05),
      'block_wasteful_terms fires, exactly 2,000': word(2000, true),
      'block_wasteful_terms does not, 1,999': word(1999, false),
      'keep_course, 0.85': at('keep_course', 'ratio', 0.85),
      'keep_course, 1.1': at('keep_course', 'ratio', 1.1),
      'keep_course, the first day of the month it is asked': at('keep_course', 'dayOfMonth', 3),
      'move_budget, two campaigns': at('move_budget', 'campaigns', 2),
      'refresh_tired_ad, exactly 0.7 of the rate before': (c) =>
        partOf(c, 'refresh_tired_ad').some(
          (f) => f.holds && f.vars.recentRate === 0.035 && f.vars.beforeRate === 0.05,
        ),
      'notify_anomaly, a score of 3.5 with a spread': (c) =>
        partOf(c, 'notify_anomaly', 'spend').some(
          (f) => f.vars.score === 3.5 && f.vars.value === 17000,
        ),
    });
  });

  it('waste: what must not be judged, and the last ad', () => {
    const leads90 = (c: DayCase) =>
      c.input.account.days
        .filter((d) => d.day >= addDays(c.input.settledThrough, -89))
        .reduce((n, d) => n + d.leads, 0);
    const ages = (c: DayCase) =>
      objectsOf(c.input).map((o) => (Date.parse(c.input.day) - Date.parse(o.since)) / 86_400_000);
    const group = (c: DayCase) => proposals(c).some(({ policyKey }) => policyKey === 'stop_waste');
    const last = (k: PolicyKey) => (c: DayCase) =>
      c.expect.decisions.some((d) => d.outcome === 'last_ad' && d.policyKey === k);
    occur(
      {
        'no target': (c) => c.input.campaigns.every((x) => x.targetMinor === null) && group(c),
        'no lead form': (c) => !c.input.account.resultsMeasured && has(c, 'results_not_measured'),
        'goal visits': (c) => c.input.campaigns.some((x) => !x.countsLeads),
        '9 leads in 90 days': (c) => leads90(c) === 9,
        '10 leads in 90 days': (c) => leads90(c) === 10,
        'age 6 and 7': (c) => ages(c).includes(6) && ages(c).includes(7),
        'an open change': (c) => objectsOf(c.input).some((o) => o.openChange),
        'the last ad': last('stop_waste'),
        'the last keyword of the last group': last('stop_wasteful_keywords'),
        'a group and its keyword on one day': (c) =>
          c.expect.findings.some(
            (f) =>
              isWhole(f) &&
              f.holds &&
              f.policyKey === 'stop_wasteful_keywords' &&
              partOf(c, 'stop_waste', f.groupId ?? '').some((g) => g.holds),
          ),
      },
      of('W'),
    );
  });

  it('budgets: every line of Q41.1316 and the days the brief names', () => {
    const present = (c: DayCase) =>
      c.input.campaigns.reduce((n, x) => n + (x.active ? (x.dailyMinor ?? 0) : 0), 0);
    const state = (c: DayCase) => partOf(c, 'keep_course')[0]?.vars.state;
    const does = (kind: string, policyKey?: string) => (c: DayCase) =>
      proposals(c).some((d) => d.p.do === kind && (!policyKey || d.policyKey === policyKey));
    const alarm = (c: DayCase) => has(c, 'noted');
    const monday = (c: DayCase) => isMonday(c.input.day);
    const dom = (text: string) => (c: DayCase) => c.input.day.endsWith(`-${text}`);
    const persons = (c: DayCase) =>
      c.input.campaigns.reduce((n, x) => n + (x.ours ? 0 : (x.dailyMinor ?? 0)), 0);
    const waits = (c: DayCase) => c.input.campaigns.some((x) => x.startWaits);
    const moves = (c: DayCase) =>
      proposals(c).flatMap(({ p }) =>
        p.do === 'set_budget' ? [(p.toMinor - p.fromMinor) / p.fromMinor] : [],
      );
    const unknown = (c: DayCase) => c.input.campaigns.some((x) => x.dailyMinor === null);
    const budgets = of('B');
    occur(
      {
        '1: on course': (c) => state(c) === 'on_course',
        '1: under': (c) => state(c) === 'under',
        '1: over': (c) => state(c) === 'over',
        '1: a limit lowered below the present sum, no finding': (c) =>
          partOf(c, 'keep_course').length === 0 &&
          c.input.account.fullDailyMinor < present(c) &&
          does('set_budget')(c),
        '1: a start that waits and holds back the raises': (c) =>
          waits(c) && proposals(c).length === 0,
        '1: a start that never fits': (c) => waits(c) && does('set_budget')(c),
        "2: a person's campaign comes off first": (c) => persons(c) > 0 && !alarm(c),
        "2: a person's campaign takes everything": (c) => persons(c) > 0 && alarm(c),
        '3: a smallest budget lifted above the present one': (c) =>
          c.input.campaigns.some((x) => x.active && x.smallestMinor > (x.dailyMinor ?? 0) * 1.2),
        '3: a tie by id': (c) =>
          proposals(c).some(({ p }) => p.do === 'set_budget' && p.toMinor === 313),
        '4: a Monday with a finding': (c) => monday(c) && does('set_budget', 'move_budget')(c),
        '4: a Monday without a finding': (c) =>
          monday(c) && partOf(c, 'move_budget')[0]?.holds === false,
        '4: a Monday in state over': (c) =>
          monday(c) && state(c) === 'over' && does('set_budget', 'keep_course')(c),
        '5: paused on a Monday, with the budgets of `move_budget`': (c) =>
          monday(c) && does('pause', 'keep_course')(c) && does('set_budget', 'move_budget')(c),
        '5: started on a Monday, with the budgets of `move_budget`': (c) =>
          monday(c) && does('start', 'keep_course')(c) && does('set_budget', 'move_budget')(c),
        '5: the last campaign': (c) =>
          c.input.campaigns.length === 1 && alarm(c) && does('set_budget')(c),
        '5: a limit of 0': (c) => c.input.account.limitMinor === 0,
        '6: a change of 4.9 %': (c) =>
          c.expect.decisions.length === 0 &&
          c.input.account.fullDailyMinor === 1680 &&
          present(c) === 1601,
        '6: a change of exactly 5 %': (c) => moves(c).includes(0.05),
        '6: a cut below 5 % in state over': (c) =>
          state(c) === 'over' && moves(c).some((m) => m < 0 && m > -0.05),
        '6: 21 changes': (c) => c.input.campaigns.length === 21 && proposals(c).length === 20,
        '7: the figures of a budget': (c) =>
          c.expect.decisions.some(
            (d) => Object.keys(d.figures ?? {}).join() === 'state,ratio,total,before,after',
          ),
        'an unknown budget, over: cuts': (c) =>
          unknown(c) && moves(c).length > 0 && moves(c).every((m) => m < 0),
        'an unknown budget, under: nothing': (c) =>
          unknown(c) && state(c) === 'under' && proposals(c).length === 0,
        'the 1st of a month': dom('01'),
        'the 2nd of a month': dom('02'),
        'the 3rd of a month': dom('03'),
        'an unread day inside the month': (c) =>
          !c.input.readDays.includes(addDays(c.input.settledThrough, -8)) &&
          partOf(c, 'keep_course').length === 0,
      },
      budgets,
    );
  });

  it('campaigns for visits: the days TADPS02d names', () => {
    const visits = (c: DayCase) => c.input.campaigns.filter((x) => !x.countsLeads);
    const mixed = (c: DayCase) => visits(c).length > 0 && !onlyVisits(c);
    const monday = (c: DayCase) => isMonday(c.input.day);
    const counted = (c: DayCase) => partOf(c, 'move_budget')[0]?.vars.campaigns;
    const budgetOf = (c: DayCase, x: DayCampaign, policyKey: string) =>
      proposals(c).find(
        (d) => d.p.do === 'set_budget' && d.subjectId === x.id && d.policyKey === policyKey,
      );
    /** Money moves between the campaigns for leads, and no budget of one for visits changes. */
    const split = (c: DayCase) =>
      monday(c) &&
      mixed(c) &&
      c.input.campaigns.every(
        (x) => (budgetOf(c, x, 'move_budget') !== undefined) === x.countsLeads,
      );
    const spent = (list: readonly DayCampaign[]) =>
      list.flatMap((x) => x.days).reduce((n, d) => n + d.spendMinor, 0);
    const places = (c: DayCase, list: DayCampaign[]) =>
      list
        .map((x) => strengthOf(c.input, x).place)
        .sort()
        .join();
    const { noLead, visits: forVisits, leads } = PLACE;
    const pauses = (paused: number[], kept: number[]) => (c: DayCase) => {
      const five = lineFive(c);
      return places(c, five.paused) === paused.join() && places(c, five.kept) === kept.join();
    };
    const starts = (started: number[], left: number[]) => (c: DayCase) => {
      const five = lineFive(c);
      return places(c, five.started) === started.join() && places(c, five.left) === left.join();
    };
    /** One for visits is paused and another one stays; `tie`: they have equal clicks per unit. */
    const between = (tie: boolean) => (c: DayCase) => {
      const { paused, kept } = lineFive(c);
      return paused.some(
        (p) =>
          !p.countsLeads &&
          kept.some((k) => !k.countsLeads && (compared(c.input, p, k) === 0) === tie),
      );
    };
    occur(
      {
        'a mixed account on a Monday': split,
        'visits spend most of the money, on a Monday': (c) =>
          split(c) && spent(visits(c)) * 2 > spent(c.input.campaigns),
        'on a Monday one for visits keeps what line 3 gives it': (c) =>
          monday(c) &&
          counted(c) === 2 &&
          visits(c).some((x) => budgetOf(c, x, 'move_budget') !== undefined),
        'only visits on a Monday': (c) =>
          monday(c) && onlyVisits(c) && visits(c).length > 1 && counted(c) === undefined,
        'one for leads beside visits on a Monday': (c) =>
          monday(c) && counted(c) === 1 && visits(c).some((x) => budgetOf(c, x, 'keep_course')),
        'too small: the one without a lead goes before visits': pauses(
          [noLead],
          [forVisits, leads, leads],
        ),
        'too small: visits go before those with leads': pauses([noLead, forVisits], [leads, leads]),
        'two for visits, by clicks per unit': between(false),
        'two for visits, a tie by id': between(true),
        'the last one is for visits': (c) =>
          pauses([noLead], [forVisits])(c) && c.expect.decisions.some((d) => d.outcome === 'noted'),
        'started again: the one with leads first': starts([leads], [noLead, forVisits, forVisits]),
        'started again: then one for visits': starts([forVisits, leads], [noLead, forVisits]),
        'started again: the one without a lead last': starts(
          [forVisits, forVisits, leads],
          [noLead],
        ),
      },
      of('B'),
    );
    occur(
      {
        'a mixed Monday as a whole, with one weekly note': (c) =>
          split(c) && has(c, 'results_not_measured'),
        'a Monday with visits only as a whole, with one alarm': (c) =>
          monday(c) &&
          onlyVisits(c) &&
          c.expect.decisions.map((d) => d.alarm).join() === ',rule_note',
      },
      of('H'),
    );
  });

  it('words, and the day as a whole', () => {
    occur({
      'a full campaign': (c) => has(c, 'full'),
      'a list that is not complete': (c) => has(c, 'list_incomplete'),
      'a word with a part of a lead': (c) =>
        (c.input.terms?.rows ?? []).some((r) => r.leads === 0.2),
      'a brand': (c) => (c.input.terms?.brands.length ?? 0) > 0,
      'figures that are missing': (c) => has(c, 'figures_missing'),
      'a bad value beside a good one': (c) => has(c, 'bad_input') && has(c, 'change'),
      'more changes than fit': (c) =>
        c.expect.decisions.some((d) => Number(d.figures?.left_out) > 0),
      'two alarms on one day': (c) =>
        new Set(c.expect.decisions.flatMap((d) => d.alarm ?? [])).size === 2,
    });
  });
});

// The whole decision of a day (TADPS08b): the day cases, the bound of a day, the `_day` row, equal
// bytes for equal inputs, and the attacks of this step.
import { readFileSync } from 'node:fs';
import { canonicalJson } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import type { DayDecision, DayInput } from '../../../src/advertising/policies/day.ts';
import { decideDay, MAX_CHANGES } from '../../../src/advertising/policies/decide.ts';
import { POLICY_KEYS, type RulesInForce } from '../../../src/advertising/policies/types.ts';
import { attackCase, cases, type RuleSetCase } from './cases/cases.ts';
import {
  type CampaignPatch,
  type DayPatch,
  dayCases,
  dayInput,
  type Figures,
  type GroupPatch,
} from './cases/days.ts';

const spent = (spendMinor: number, more: Partial<Figures> = {}): Figures[] => [
  { from: '2026-05-12', to: '2026-05-14', spendMinor, clicks: 30, ...more },
];
const wastefulGroup = (id: string): GroupPatch => ({ id, figures: spent(15_000) });

const changes = (rows: readonly DayDecision[]) => rows.filter((row) => row.proposal);
const dayFigures = (rows: readonly DayDecision[]) => {
  expect(rows[0]?.policyKey).toBe('_day');
  return rows[0]?.figures ?? {};
};
const ofOutcome = (rows: readonly DayDecision[], outcome: string) =>
  rows.filter((row) => row.outcome === outcome);

describe('the day cases', () => {
  const budgetRow = (row: DayDecision) =>
    (row.policyKey === 'keep_course' || row.policyKey === 'move_budget') &&
    row.outcome !== 'results_not_measured';

  it.each(dayCases().map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const want = c.expect.decisions;
    let got = decideDay(c.input);
    // A budget case says what the budgets give; the day may hold rows of other rules beside them.
    if (c.step === 'TADPS09') got = got.filter(budgetRow);
    else if (!want.some((row) => row.policyKey === '_day')) {
      got = got.filter((row) => row.policyKey !== '_day');
    }
    const named = got.map((row, i) => {
      const { figures, ...rest } = row;
      const names = Object.keys(want[i]?.figures ?? {});
      return names.length > 0
        ? { ...rest, figures: Object.fromEntries(names.map((name) => [name, figures[name]])) }
        : rest;
    });
    expect(named).toEqual(want);
  });
});

describe('a day the pace cannot judge', () => {
  const patch: DayPatch = {
    campaigns: [{ id: 'c1', groups: [wastefulGroup('c1-g1'), { id: 'c1-g2' }], targetMinor: 2000 }],
  };
  const check = (input: DayInput) => {
    const rows = decideDay(input);
    expect(rows.filter((row) => row.outcome === 'bad_input')).toEqual([
      expect.objectContaining({ policyKey: 'keep_course', subjectId: 'acc', proposal: null }),
    ]);
    expect(changes(rows).map((row) => row.proposal)).toEqual([
      { do: 'pause', level: 'ad_group', objectId: 'c1-g1' },
    ]);
    expect(dayFigures(rows).bad_input).toBe(1);
  };

  it('gives bad_input for a campaign of ours without a pace item', () => {
    const input = dayInput(patch);
    check({ ...input, pace: { ...input.pace, items: [] } });
  });

  it('gives bad_input for a budget above 10^12 units', () => {
    const [campaign] = patch.campaigns as CampaignPatch[];
    check(dayInput({ ...patch, campaigns: [{ ...campaign, id: 'c1', dailyMinor: 2e12 }] }));
  });

  it('says it under `move_budget` when `keep_course` is off', () => {
    const input = dayInput({
      day: '2026-06-01',
      rules: { keep_course: { enabled: false } },
      campaigns: [{ id: 'c1' }, { id: 'c2' }],
    });
    const rows = decideDay({ ...input, pace: { ...input.pace, items: [] } });
    expect(ofOutcome(rows, 'bad_input').map((row) => row.policyKey)).toEqual(['move_budget']);
  });
});

describe('results that are not measured', () => {
  const visits = (id: string): CampaignPatch => ({ id, countsLeads: false, figures: spent(500) });
  const patch: DayPatch = {
    day: '2026-06-01',
    account: { resultsMeasured: false },
    campaigns: [visits('v'), visits('w')],
  };

  it('are one row in a day, whatever the number of rules that say so', () => {
    const rows = decideDay(dayInput(patch));
    expect(ofOutcome(rows, 'results_not_measured')).toEqual([
      expect.objectContaining({ policyKey: 'stop_waste', alarm: 'rule_note' }),
    ]);
    expect(dayFigures(rows).results_not_measured).toBe(1);
  });

  it('are only counted on another day than Monday', () => {
    const rows = decideDay(dayInput({ ...patch, day: '2026-06-02' }));
    expect(ofOutcome(rows, 'results_not_measured')).toEqual([]);
    expect(dayFigures(rows).results_not_measured).toBe(1);
  });
});

/** Ten campaigns with three wasteful keywords and a sound one each, and ten small ones to be raised. */
const crowded = (keywordsPerDay: number): DayPatch => {
  const number = (i: number) => String(i).padStart(2, '0');
  const ten = Array.from({ length: 10 }, (_, i) => number(i));
  const big = ten.map((n): CampaignPatch => {
    const words = [1, 2, 3].map((k) => ({ id: `b${n}-k${k}`, figures: spent(15_000) }));
    return {
      id: `b${n}`,
      dailyMinor: 200,
      targetMinor: 10_000,
      groups: [{ id: `b${n}-g1`, keywords: [...words, { id: `b${n}-k4` }] }],
    };
  });
  const small = ten.map((n) => ({ id: `s${n}`, dailyMinor: 100, smallestMinor: 120 }));
  return {
    account: { limitMinor: 105_000 },
    rules: {
      stop_waste: { enabled: false },
      stop_wasteful_keywords: { params: { maxPerDay: keywordsPerDay } },
    },
    campaigns: [...big, ...small],
  };
};

describe('the bound of a day', () => {
  const after = (input: DayInput, rows: readonly DayDecision[]) =>
    input.campaigns.reduce((sum, { id, dailyMinor }) => {
      const change = rows.find(
        ({ proposal }) => proposal?.do === 'set_budget' && proposal.campaignId === id,
      )?.proposal;
      return sum + (change?.do === 'set_budget' ? change.toMinor : (dailyMinor ?? 0));
    }, 0);
  const kinds = (rows: readonly DayDecision[]) =>
    changes(rows).map(({ proposal }) => {
      if (proposal?.do !== 'set_budget') return proposal?.do;
      return proposal.toMinor < proposal.fromMinor ? 'cut' : 'raise';
    });
  const runs = (list: readonly (string | undefined)[], kind: string) =>
    list.filter((each) => each === kind).length;

  it(`${attackCase('A-37').id}: twenty changes, pauses and cuts first, within the total`, () => {
    const input = dayInput(crowded(30));
    const legal = dayInput(crowded(5));
    const rows = decideDay(legal);
    const list = kinds(rows);
    expect(list).toHaveLength(MAX_CHANGES);
    expect(list).toEqual([
      ...Array(5).fill('pause'),
      ...Array(10).fill('cut'),
      ...Array(5).fill('raise'),
    ]);
    expect(after(legal, rows)).toBeLessThanOrEqual(dayFigures(rows).total as number);
    expect(dayFigures(rows)).toMatchObject({ change: 20, left_out: 5 });

    // All 30 keywords at once, past what a rule may say: they take every place.
    const flooded = decideDay(input);
    expect(kinds(flooded)).toEqual(Array(MAX_CHANGES).fill('pause'));
    expect(dayFigures(flooded)).toMatchObject({ change: 20, left_out: 30 });
    expect(after(input, flooded)).toBeLessThanOrEqual(dayFigures(flooded).total as number);
    expect(runs(kinds(flooded), 'raise')).toBe(0);
  });

  it('gives blocked words only the places that are left', () => {
    const word = { campaignId: 'b00', text: 'free shoes', spendMinor: 100_000, clicks: 40 };
    const patch: DayPatch = { ...crowded(30), day: '2026-06-01', terms: { rows: [word] } };
    const rows = decideDay(dayInput(patch));
    expect(changes(rows)).toHaveLength(MAX_CHANGES);
    expect(runs(kinds(rows), 'block_term')).toBe(0);
    expect(dayFigures(rows).left_out).toBe(31);

    // Five pauses leave places, but the budgets take them all.
    const legal = decideDay(
      dayInput({ ...crowded(5), day: '2026-06-01', terms: { rows: [word] } }),
    );
    expect(changes(legal)).toHaveLength(MAX_CHANGES);
    expect(runs(kinds(legal), 'pause')).toBe(5);
    expect(runs(kinds(legal), 'block_term')).toBe(0);
  });

  it('leaves out the least certain pauses, not the last ids', () => {
    const patch = crowded(30);
    const campaigns = (patch.campaigns ?? []).map((campaign) => ({
      ...campaign,
      groups: campaign.groups?.map((group) => ({
        ...group,
        // The higher the campaign's number, the more its keywords cost without a lead.
        keywords: group.keywords?.map((word) =>
          word.figures
            ? { ...word, figures: spent(15_000 + 100 * Number(campaign.id.slice(1))) }
            : word,
        ),
      })),
    }));
    const paused = changes(decideDay(dayInput({ ...patch, campaigns }))).map((r) => r.subjectId);
    expect(paused).toHaveLength(MAX_CHANGES);
    // b04 to b09 have 18 keywords; two of b03 are the next.
    expect(paused.slice(0, 3)).toEqual(['b03-k1', 'b03-k2', 'b04-k1']);
    expect(paused.at(-1)).toBe('b09-k3');
  });
});

describe('a fresh text', () => {
  const ad = (id: string, late: number) => ({
    id,
    figures: [
      { from: '2026-05-05', to: '2026-05-25', impressions: 500, clicks: 25 },
      { from: '2026-05-26', to: '2026-06-01', impressions: 500, clicks: late },
    ],
  });
  const patch = (maxPerDay: number, first: GroupPatch): DayPatch => ({
    rules: { refresh_tired_ad: { params: { maxPerDay } }, notify_anomaly: { enabled: false } },
    campaigns: [{ id: 'c1', groups: [first, { id: 'c1-g2', ads: [ad('a2', 5), ad('a3', 10)] }] }],
  });
  const tired = (rows: readonly DayDecision[]) =>
    ofOutcome(rows, 'no_writer').map((row) => row.subjectId);

  it('is asked for the most tired ads first, the ids deciding a tie', () => {
    const first = { id: 'c1-g1', ads: [ad('a1', 10)] };
    // a2 has lost the most; a1 and a3 the same, so the smaller id of the two is taken.
    expect(tired(decideDay(dayInput(patch(1, first))))).toEqual(['a2']);
    const rows = decideDay(dayInput(patch(2, first)));
    expect(tired(rows)).toEqual(['a1', 'a2']);
    expect(ofOutcome(rows, 'no_writer')[1]?.refresh).toEqual({
      planId: 'plan',
      campaignKey: 'c1',
      adGroupKey: 'c1-g2',
      adKey: 'a2',
    });
    expect(dayFigures(rows)).toMatchObject({ no_writer: 2, no_action: expect.any(Number) });
  });

  it('is asked by the share of the rate that is lost, not by the points', () => {
    // a1 falls from 0.05 to 0.02; a2 from 0.2 to 0.14: more points, a smaller share.
    const much = {
      id: 'a2',
      figures: [
        { from: '2026-05-05', to: '2026-05-25', impressions: 500, clicks: 100 },
        { from: '2026-05-26', to: '2026-06-01', impressions: 500, clicks: 70 },
      ],
    };
    const day = patch(1, { id: 'c1-g1', ads: [ad('a1', 10), much] });
    const groups = day.campaigns?.[0]?.groups?.slice(0, 1) as GroupPatch[];
    const both = {
      ...day,
      rules: { ...day.rules, refresh_tired_ad: { params: { maxPerDay: 3 } } },
    };
    expect(tired(decideDay(dayInput({ ...both, campaigns: [{ id: 'c1', groups }] })))).toEqual([
      'a1',
      'a2',
    ]);
    expect(tired(decideDay(dayInput({ ...day, campaigns: [{ id: 'c1', groups }] })))).toEqual([
      'a1',
    ]);
  });

  it('is not asked for an ad in a campaign that `keep_course` pauses today', () => {
    // Room for one of the two at their smallest budgets; the one without a lead goes.
    const campaign = (id: string, one: GroupPatch): CampaignPatch => ({
      id,
      smallestMinor: 900,
      groups: [one],
    });
    const lead = { from: '2026-05-12', to: '2026-05-14', spendMinor: 100, clicks: 5, leads: 1 };
    const rows = decideDay(
      dayInput({
        ...patch(3, { id: 'none' }),
        account: { fullDailyMinor: 1000 },
        campaigns: [
          campaign('c1', { id: 'c1-g1', ads: [ad('a1', 5)] }),
          campaign('c2', { id: 'c2-g1', ads: [ad('a2', 10)], figures: [lead] }),
        ],
      }),
    );
    expect(changes(rows).map((row) => row.proposal)).toEqual([
      { do: 'pause', level: 'campaign', objectId: 'c1' },
    ]);
    expect(tired(rows)).toEqual(['a2']);
  });

  it('is not asked for an ad in a group that is paused today', () => {
    const paused: GroupPatch = { ...wastefulGroup('c1-g1'), ads: [ad('a1', 2)] };
    const rows = decideDay(dayInput(patch(3, paused)));
    expect(changes(rows).map((row) => row.subjectId)).toContain('c1-g1');
    expect(tired(rows)).toEqual(['a2', 'a3']);
  });
});

it('counts an unusual value it has too few days for as too_little_data', () => {
  const rows = decideDay(dayInput({ readFrom: '2026-05-28' }));
  // The four values of the account, and the four ads without a window to compare with.
  expect(dayFigures(rows).too_little_data).toBe(8);
});

it('counts a pace finding that led to nothing beside a rule that could not judge', () => {
  const day = dayCases('TADPS08b').find((c) => c.id === 'DH-11') as { input: DayInput };
  const rows = decideDay(day.input);
  // On course, and the account's spend, clicks and cost per click as always. The row of the rules that
  // need leads, `move_budget` among them, answers none of the four.
  expect(dayFigures(rows)).toMatchObject({ state: 'on_course', no_action: 4 });
});

it(`${attackCase('A-39').id}: old figures give one row and no change`, () => {
  const rows = decideDay(
    dayInput({
      settledThrough: '2026-05-29',
      campaigns: [{ id: 'c1', groups: [wastefulGroup('c1-g1'), wastefulGroup('c1-g2')] }],
    }),
  );
  expect(rows).toEqual([
    {
      policyKey: '_day',
      subjectId: 'acc',
      outcome: 'figures_missing',
      proposal: null,
      refresh: null,
      alarm: null,
      figures: {},
    },
  ]);
});

/** A fixed permutation for each `n`; 0 is the order as given. */
function turned<T>(list: readonly T[], n: number): T[] {
  const rank = (i: number) => ((i + 1) * (2 * n + 7919)) % 10_007;
  return n === 0
    ? [...list]
    : [...list.keys()].sort((a, b) => rank(a) - rank(b)).map((i) => list[i] as T);
}

function reordered(input: DayInput, n: number): DayInput {
  const { account, campaigns, pace, terms, rules } = input;
  return {
    ...input,
    readDays: turned(input.readDays, n),
    account: { ...account, days: turned(account.days, n) },
    campaigns: turned(campaigns, n).map((campaign) => ({
      ...campaign,
      days: turned(campaign.days, n),
      groups: turned(campaign.groups, n).map((group) => ({
        ...group,
        days: turned(group.days, n),
        ads: turned(group.ads, n).map((each) => ({ ...each, days: turned(each.days, n) })),
        keywords: turned(group.keywords, n).map((each) => ({
          ...each,
          days: turned(each.days, n),
        })),
      })),
    })),
    rules: {
      ...rules,
      rules: Object.fromEntries(turned(Object.entries(rules.rules), n)) as RulesInForce['rules'],
    },
    pace: { ...pace, items: turned(pace.items, n) },
    sums: turned(input.sums, n),
    terms: terms && { ...terms, rows: turned(terms.rows, n), brands: turned(terms.brands, n) },
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) deepFreeze(member);
    Object.freeze(value);
  }
  return value;
}

it(`${attackCase('A-38').id}: every case in five other orders and frozen gives the same bytes`, () => {
  for (const { id, input } of dayCases()) {
    const bytes = canonicalJson(decideDay(input));
    for (let n = 1; n <= 5; n += 1) {
      expect(canonicalJson(decideDay(deepFreeze(reordered(input, n)))), `${id} ${n}`).toBe(bytes);
    }
    expect(canonicalJson(decideDay(deepFreeze(input))), id).toBe(bytes);
  }
});

it(`${attackCase('A-94').id}: the most aggressive legal rules stay within every limit`, () => {
  const set = cases<RuleSetCase>('rule-sets').find((c) => c.id === 'R-03')?.value as {
    rules: Record<string, { enabled: boolean; rule: RulesInForce['rules']['stop_waste']['rule'] }>;
  };
  const figures = [{ from: '2026-10-19', to: '2026-11-15', spendMinor: 300, clicks: 30 }];
  const group = (id: string): GroupPatch => ({
    id,
    ads: [{ id: `${id}-a1`, figures }],
    keywords: [
      { id: `${id}-k1`, figures },
      { id: `${id}-k2`, figures, text: 'red shoes' },
    ],
  });
  const word = (text: string, leads = 0) => ({ text, spendMinor: 10_000, clicks: 40, leads });
  const base = dayInput({
    day: '2026-11-16',
    account: { limitMinor: 200_000 },
    campaigns: [
      { id: 'c1', groups: [group('c1-g1'), group('c1-g2')] },
      { id: 'p', ours: false, groups: [group('p-g1'), group('p-g2')] },
    ],
    terms: { rows: [word('red shoes'), word('blue shoes', 1), word('cheap boots')] },
  });
  const rules = Object.fromEntries(
    POLICY_KEYS.map((key) => [key, { ...set.rules[key], tenantVersion: 1 }]),
  ) as RulesInForce['rules'];
  const input: DayInput = { ...base, rules: { on: true, version: 1, rules } };
  const rows = decideDay(input);
  const made = changes(rows).flatMap(({ proposal }) => (proposal ? [proposal] : []));
  expect(dayFigures(rows).state).toBe('under');
  expect(made.length).toBeGreaterThan(0);
  expect(made.length).toBeLessThanOrEqual(MAX_CHANGES);
  expect(JSON.stringify(made)).not.toMatch(/"p[-"]|blue shoes|red shoes/);
  let sum = 0;
  for (const { id, dailyMinor } of input.campaigns) {
    const set = made.find((p) => p.do === 'set_budget' && p.campaignId === id);
    const to = set?.do === 'set_budget' ? set.toMinor : (dailyMinor as number);
    expect(to).toBeLessThanOrEqual((dailyMinor as number) * 1.2);
    sum += to;
  }
  expect(sum).toBeLessThanOrEqual(dayFigures(rows).total as number);
  const paused = new Set(made.flatMap((p) => (p.do === 'pause' ? [p.objectId] : [])));
  expect(paused.has('c1')).toBe(false);
  const shows = input.campaigns[0]?.groups.some(
    (g) => !paused.has(g.id) && g.keywords.some((k) => !paused.has(k.id)),
  );
  expect(shows).toBe(true);
});

it('does not know the mode of the account: the journal decides what waits for a yes', () => {
  const file = new URL('../../../src/advertising/policies/day.ts', import.meta.url);
  expect(readFileSync(file, 'utf8')).not.toMatch(/\b(mode|automatic|approve|suggest)\b/i);
});

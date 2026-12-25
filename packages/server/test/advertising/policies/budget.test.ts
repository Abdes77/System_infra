// The budgets of a day (Q41.1316): every day case, the attacks on the total, and many days with random
// amounts, each looked at again on the day after. The bounds are worked out here anew from the input.
import { describe, expect, it } from 'vitest';
import { mostAccount, mostDaily } from '../../../src/advertising/pace.ts';
import { fitChanges, planBudgets } from '../../../src/advertising/policies/budget.ts';
import type {
  DayCampaign,
  DayDecision,
  DayInput,
  Finding,
} from '../../../src/advertising/policies/day.ts';
import { findingsOf } from '../../../src/advertising/policies/findings.ts';
import { sumAgo, withSum } from '../../../src/advertising/policies/pace-sums.ts';
import type { PolicyRule } from '../../../src/advertising/policies/types.ts';
import { attackCase } from './cases/cases.ts';
import {
  addDays,
  type CampaignPatch,
  type DayPatch,
  dayCases,
  dayInput,
  type Figures,
} from './cases/days.ts';

const findingsFor = (input: DayInput): Finding[] =>
  (['keep_course', 'move_budget'] as const).flatMap((key) => findingsOf(input, key).findings);
const plan = (input: DayInput): DayDecision[] => planBudgets(input, findingsFor(input));
const decide = (input: DayInput, room = 20): DayDecision[] => fitChanges(input, plan(input), room);
/** `a 600>720`, `c pause`, `d start`, `acc rule_note`. */
const short = (rows: readonly DayDecision[]): string[] =>
  rows.map(({ subjectId, proposal, outcome, alarm }) => {
    if (proposal?.do === 'set_budget') {
      return `${subjectId} ${proposal.fromMinor}>${proposal.toMinor}`;
    }
    return `${subjectId} ${proposal?.do ?? alarm ?? outcome}`;
  });

type Kind = 'pause' | 'cut' | 'raise' | 'start' | undefined;
function kindOf({ proposal }: DayDecision): Kind {
  if (proposal?.do === 'set_budget') return proposal.toMinor < proposal.fromMinor ? 'cut' : 'raise';
  return proposal?.do === 'pause' || proposal?.do === 'start' ? proposal.do : undefined;
}

/** What runs after the decisions, by id; also what is in flight, and what safety holds. */
function running(input: DayInput, rows: readonly DayDecision[] = []): Map<string, number> {
  const items = new Map(input.pace.items.map((item) => [item.id, item]));
  const runs = new Map<string, number>();
  for (const { id, active, dailyMinor } of input.campaigns) {
    const item = items.get(id);
    if (active || item?.active) runs.set(id, Math.max(dailyMinor ?? 0, item?.dailyMinor ?? 0));
  }
  for (const { proposal } of rows) {
    if (proposal?.do === 'pause') runs.delete(proposal.objectId);
    if (proposal?.do === 'set_budget') runs.set(proposal.campaignId, proposal.toMinor);
    if (proposal?.do === 'start') {
      const started = input.campaigns.find((c) => c.id === proposal.campaignId);
      runs.set(proposal.campaignId, started?.dailyMinor ?? 0);
    }
  }
  return runs;
}
const sum = (runs: Map<string, number>): number => [...runs.values()].reduce((a, b) => a + b, 0);

const HOUR = 3_600_000;
const later = (at: string, hours: number) => new Date(Date.parse(at) + hours * HOUR).toISOString();

/** The account a day later, with the decisions carried out at once and nothing else changed. */
function after(input: DayInput, rows: readonly DayDecision[]): DayInput {
  const { now } = input.pace;
  const runs = running(input, rows);
  const changed = new Map(rows.map((row) => [row.subjectId, row.proposal]));
  const campaigns = input.campaigns.map((campaign): DayCampaign => {
    const proposal = changed.get(campaign.id);
    if (proposal?.do === 'pause') return { ...campaign, active: false, pausedByCourse: true };
    if (proposal?.do === 'start') return { ...campaign, active: true, pausedByCourse: false };
    if (proposal?.do === 'set_budget') return { ...campaign, dailyMinor: proposal.toMinor };
    return campaign;
  });
  const items = input.pace.items.map((item) => {
    const proposal = changed.get(item.id);
    const isRaise = proposal?.do === 'set_budget' && proposal.toMinor > proposal.fromMinor;
    return {
      ...item,
      active: runs.has(item.id),
      dailyMinor: runs.get(item.id) ?? item.dailyMinor,
      lastRaiseAt: isRaise ? now : item.lastRaiseAt,
    };
  });
  const minor = items.reduce((total, item) => total + (item.active ? item.dailyMinor : 0), 0);
  const sums = withSum(input.sums, { at: now, minor }, now);
  const next = later(now, 24);
  return {
    ...input,
    day: addDays(input.day, 1),
    campaigns,
    sums,
    pace: { ...input.pace, now: next, items, ...sumAgo(sums, next) },
  };
}

describe('every day case of the budgets', () => {
  const list = dayCases('TADPS09');
  it('there are some', () => expect(list.length).toBeGreaterThan(50));
  it.each(list.map((c) => [c.id, c.title, c] as const))('%s %s', (_, __, c) => {
    const given = fitChanges(c.input, planBudgets(c.input, c.expect.findings as Finding[]), 20);
    const read = given.map((decision, i) => {
      if (c.expect.decisions[i]?.figures) return decision;
      const { figures: _figures, ...rest } = decision;
      return rest;
    });
    expect(read).toMatchObject(c.expect.decisions);
    expect(given).toHaveLength(c.expect.decisions.length);
    expect(sum(running(c.input, given))).toBeLessThanOrEqual(c.total ?? 0);
  });
});

/** The same figures on each of the 28 days before `day`. */
const figures = (day: string, given: Omit<Figures, 'from' | 'to'>): Figures[] => [
  { from: addDays(day, -28), to: addDays(day, -1), ...given },
];
const spent = (spendMinor: number, day = '2026-06-16') => figures(day, { spendMinor, clicks: 50 });
const day = (campaigns: CampaignPatch[], patch: DayPatch = {}) =>
  dayInput({ day: '2026-06-16', ...patch, campaigns });

/** A fixed stream of numbers: the days are the same at each run. */
function stream(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
  return {
    whole: (low: number, high: number) => low + Math.floor(next() * (high - low + 1)),
    chance: (part: number) => next() < part,
  };
}
type Random = ReturnType<typeof stream>;

function randomDay({ whole, chance }: Random): DayInput {
  // 1 June is a Monday; a third of the days are one.
  const date = addDays('2026-06-01', chance(0.25) ? 7 * whole(0, 8) : whole(0, 60));
  const campaigns = Array.from({ length: whole(1, 7) }, (_, i): CampaignPatch => {
    const ours = chance(0.85);
    const active = chance(0.7);
    const young = chance(0.08);
    const dailyMinor = chance(0.02) ? null : whole(100, active && chance(0.3) ? 3000 : 700);
    return {
      id: `c${i}`,
      ours,
      active,
      dailyMinor,
      // Mostly far below, now and then above what the campaign has.
      smallestMinor: chance(0.15) ? whole(90, 900) : whole(50, 150),
      countsLeads: chance(0.75),
      openChange: active && chance(0.1),
      pausedByCourse: ours && !active && chance(0.7),
      startWaits: ours && !active && chance(0.2),
      ...(young ? { since: addDays(date, -3) } : {}),
      // Neither is over by the next day, so that the time alone opens nothing.
      ...(ours && active && chance(0.15) ? { raisedAt: `${addDays(date, -1)}T20:00:00.000Z` } : {}),
      figures: young
        ? []
        : figures(date, {
            spendMinor: whole(0, 900),
            clicks: whole(0, 40),
            leads: whole(0, 3),
          }),
      groups: [],
    };
  });
  const runs = campaigns.reduce((all, c) => all + (c.active ? (c.dailyMinor ?? 0) : 0), 0);
  const limitMinor = Math.round((Math.max(runs, 100) * 35 * whole(30, 260)) / 100);
  const patch: DayPatch = {
    day: date,
    campaigns,
    account: {
      limitMinor,
      // From nothing to twice what the month allows.
      figures: figures(date, { spendMinor: Math.round((limitMinor * whole(0, 200)) / 3000) }),
    },
  };
  const now = `${date}T06:00:00.000Z`;
  const ours = campaigns.reduce(
    (all, c) => all + (c.active && c.ours ? (c.dailyMinor ?? 0) : 0),
    0,
  );
  if (chance(0.1)) patch.firstActiveAt = later(now, -72);
  if (chance(0.5)) {
    patch.sums = [
      { at: later(now, -240), minor: Math.round((ours * whole(80, 130)) / 100) },
      { at: later(now, -20), minor: ours },
    ];
  }
  return dayInput(patch);
}

const isMonday = (text: string) => new Date(text).getUTCDay() === 1;
/** Line 1 of Q41.1316, worked out here from the rows of the account. */
function totalAgain(input: DayInput, state: string): number {
  const present = sum(running(input));
  const month = input.settledThrough.slice(0, 7);
  const spentMinor = input.account.days
    .filter((row) => row.day.startsWith(month))
    .reduce((all, row) => all + row.spendMinor, 0);
  const left = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
  ).getUTCDate();
  const days = left - Number(input.settledThrough.slice(8));
  const daily = Math.floor(Math.max(0, input.account.limitMinor - spentMinor) / days);
  const wanted =
    state === 'under'
      ? Math.max(present, daily)
      : state === 'over'
        ? Math.min(present, daily)
        : present;
  return Math.min(wanted, input.account.fullDailyMinor);
}

describe('3,000 days with random amounts', () => {
  const random = stream(41_1316);
  const days = Array.from({ length: 3000 }, () => {
    const input = randomDay(random);
    const findings = findingsFor(input);
    const state = String(findings.find((f) => f.policyKey === 'keep_course')?.vars.state ?? '');
    return { input, state, rows: fitChanges(input, planBudgets(input, findings), 20) };
  });
  const free = (input: DayInput) =>
    input.campaigns.filter(
      (c) =>
        c.ours &&
        c.active &&
        !c.openChange &&
        c.dailyMinor !== null &&
        addDays(c.since, 7) <= input.day,
    );

  it('are of every kind', () => {
    const count = (test: (one: (typeof days)[number]) => boolean) => days.filter(test).length;
    const has = (kind: string) => (one: (typeof days)[number]) =>
      one.rows.some((row) => row.proposal?.do === kind);
    expect(count((one) => one.state === 'over')).toBeGreaterThan(500);
    expect(count((one) => one.state === 'under')).toBeGreaterThan(500);
    expect(count(has('pause'))).toBeGreaterThan(200);
    expect(count(has('start'))).toBeGreaterThan(100);
    expect(count(has('set_budget'))).toBeGreaterThan(1000);
    expect(count(({ rows }) => rows.some((r) => r.policyKey === 'move_budget'))).toBeGreaterThan(
      100,
    );
  });

  it('what will run is within the total, or the last campaign runs at its least and staff are told', () => {
    for (const [n, { input, state, rows }] of days.entries()) {
      const runs = running(input, rows);
      const total = totalAgain(input, state);
      const alarm = rows.some((row) => row.outcome === 'noted' && row.alarm === 'rule_note');
      if (sum(runs) <= total) {
        expect(alarm, `day ${n}`).toBe(false);
        continue;
      }
      const left = free(input).filter((c) => runs.has(c.id));
      expect(left.length, `day ${n}`).toBeLessThanOrEqual(1);
      for (const c of left) {
        expect(runs.get(c.id), `day ${n}`).toBe(Math.min(c.dailyMinor ?? 0, c.smallestMinor));
      }
      const oursRun = input.campaigns.some((c) => c.ours && runs.has(c.id));
      expect(alarm, `day ${n}`).toBe(oursRun);
    }
  });

  it('the sum of ours is within the pace, and rises only in state under', () => {
    for (const [n, { input, state, rows }] of days.entries()) {
      const ours = (runs: Map<string, number>) =>
        sum(new Map([...runs].filter(([id]) => input.pace.items.some((item) => item.id === id))));
      const [before, now] = [running(input), running(input, rows)];
      expect(ours(now), `day ${n}`).toBeLessThanOrEqual(
        Math.max(ours(before), mostAccount(input.pace)),
      );
      if (state !== 'under') expect(sum(now), `day ${n}`).toBeLessThanOrEqual(sum(before));
      const raises = rows.filter((row) => ['raise', 'start'].includes(kindOf(row) ?? ''));
      if (state === 'over') expect(raises, `day ${n}`).toEqual([]);
    }
  });

  it('in state under nothing is cut or paused, but by the move of a Monday or a total below what runs', () => {
    let looked = 0;
    for (const [n, { input, state, rows }] of days.entries()) {
      const isMove = rows.some((row) => row.policyKey === 'move_budget');
      if (state !== 'under' || isMove || totalAgain(input, state) < sum(running(input))) continue;
      looked += 1;
      const lowered = rows.filter((row) => ['cut', 'pause'].includes(kindOf(row) ?? ''));
      expect(short(lowered), `day ${n}`).toEqual([]);
    }
    expect(looked).toBeGreaterThan(500);
  });

  it('each row alone: one per campaign, of ours, within the smallest budget and the pace', () => {
    for (const [n, { input, rows }] of days.entries()) {
      const at = `day ${n}`;
      const ids = rows.map((row) => row.subjectId);
      expect(new Set(ids).size, at).toBe(ids.length);
      const mayChange = free(input).map((c) => c.id);
      const pauses = rows.filter((row) => row.proposal?.do === 'pause');
      if (pauses.length > 0) expect(pauses.length, at).toBeLessThan(mayChange.length);
      for (const { proposal: p, policyKey, subjectId, figures: given } of rows) {
        expect(Object.keys(given), at).toEqual(['state', 'ratio', 'total', 'before', 'after']);
        if (!p) continue;
        const campaign = input.campaigns.find((c) => c.id === subjectId);
        if (p.do === 'start') expect(campaign?.pausedByCourse, at).toBe(true);
        else expect(mayChange, at).toContain(subjectId);
        if (p.do !== 'set_budget') expect(policyKey, at).toBe('keep_course');
        else {
          expect(Number.isSafeInteger(p.toMinor), at).toBe(true);
          expect(p.toMinor, at).toBeGreaterThanOrEqual(campaign?.smallestMinor ?? Infinity);
          if (p.toMinor > p.fromMinor) {
            expect(p.toMinor, at).toBeLessThanOrEqual(mostDaily(input.pace, subjectId));
            expect((p.toMinor - p.fromMinor) * 20, at).toBeGreaterThanOrEqual(p.fromMinor);
          }
        }
      }
    }
  });

  it('nothing swings: the day after takes nothing back, and all but never changes 5 % or more', () => {
    let looked = 0;
    let more = 0;
    for (const [n, { input, state, rows }] of days.entries()) {
      const next = after(input, rows);
      // Monday's move is a new decision, not an answer to the day before.
      if (isMonday(next.day)) continue;
      looked += 1;
      const kinds = new Map(rows.map((row) => [row.subjectId, kindOf(row)]));
      const large = decide(next).filter(
        ({ proposal: p }) =>
          p && (p.do !== 'set_budget' || Math.abs(p.toMinor - p.fromMinor) * 20 >= p.fromMinor),
      );
      if (large.length > 0) more += 1;
      // A campaign that gets the platform's new smallest budget: the others pay for it.
      const isLifted = large.some((row) => {
        const campaign = next.campaigns.find((c) => c.id === row.subjectId);
        return (
          kindOf(row) === 'raise' && (campaign?.dailyMinor ?? 0) < (campaign?.smallestMinor ?? 0)
        );
      });
      for (const row of large) {
        const what = `day ${n}, ${short(rows)}, then ${short(large)}`;
        const [kind, before] = [kindOf(row), kinds.get(row.subjectId)];
        // What is left goes on where the day before had to stop: the first raise of a campaign that was
        // started with the budget it had, room that a pause or a cut left, a raise just below 5 %.
        expect(kind, what).not.toBe('pause');
        if (kind === 'cut') {
          expect(isLifted, what).toBe(true);
          expect(state, what).not.toBe('under');
          expect(before, what).not.toBe('raise');
        } else expect([undefined, 'start'], what).toContain(before);
      }
    }
    expect(looked).toBeGreaterThan(2000);
    expect(more).toBeLessThan(looked / 50);
  });
});

/** Sixty days in a row, each campaign spending its budget of the day; the sums at the end of each month. */
function sixtyDays(first: DayInput): {
  spentMinor: number[];
  last: DayInput;
  rows: DayDecision[][];
} {
  let input = first;
  const rows: DayDecision[][] = [];
  const months = new Map<string, number>();
  for (const row of first.account.days) {
    const month = row.day.slice(0, 7);
    if (first.day.startsWith(month)) months.set(month, (months.get(month) ?? 0) + row.spendMinor);
  }
  for (let n = 0; n < 60; n += 1) {
    const decisions = decide(input);
    rows.push(decisions);
    const today = input.day;
    const runs = running(input, decisions);
    const next = after(input, decisions);
    const month = today.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + sum(runs));
    const row = (spendMinor: number) => ({
      day: today,
      spendMinor,
      impressions: 0,
      clicks: Math.ceil(spendMinor / 20),
      leads: spendMinor / 1000,
      customers: 0,
      valueMinor: 0,
    });
    input = {
      ...next,
      settledThrough: today,
      figures: { through: today, complete: true },
      readDays: [...input.readDays, today],
      account: { ...input.account, days: [...input.account.days, row(sum(runs))] },
      campaigns: next.campaigns.map((c) => ({ ...c, days: [...c.days, row(runs.get(c.id) ?? 0)] })),
    };
  }
  return { spentMinor: [...months.values()], last: input, rows };
}

describe('sixty days in a row with a steady spender', () => {
  const two = (a: number, b: number): CampaignPatch[] => [
    {
      id: 'a',
      dailyMinor: a,
      groups: [],
      figures: figures('2026-06-10', { spendMinor: a, leads: 1 }),
    },
    {
      id: 'b',
      dailyMinor: b,
      groups: [],
      figures: figures('2026-06-10', { spendMinor: b, leads: 2 }),
    },
  ];
  it.each([
    ['far below the limit', two(200, 100), 60_000],
    ['above it', two(2500, 1500), 60_000],
    [
      'with a campaign of a person',
      [...two(700, 500), { id: 'p', ours: false, dailyMinor: 600 }],
      60_000,
    ],
    [
      'with three too many',
      [
        ...two(700, 500),
        ...two(400, 400).map((c) => ({ ...c, id: `${c.id}2`, smallestMinor: 250 })),
      ],
      24_000,
    ],
  ])(
    '%s: every month ends within the limit, and most of it is used',
    (_, campaigns, limitMinor) => {
      const { spentMinor, last, rows } = sixtyDays(
        dayInput({ day: '2026-06-10', campaigns, account: { limitMinor } }),
      );
      expect(spentMinor).toHaveLength(3);
      // June had 9 days before the first decision; what was too much then is made good for.
      for (const spent of spentMinor) expect(spent).toBeLessThanOrEqual(limitMinor);
      expect(spentMinor[1]).toBeGreaterThan(limitMinor * 0.75);
      expect(last.campaigns.some((c) => c.active)).toBe(true);
      // No campaign is paused and started again and again.
      const starts = rows.flat().filter((row) => row.proposal?.do === 'start');
      expect(new Set(starts.map((row) => row.subjectId)).size).toBe(starts.length);
    },
  );
});

describe('the attacks on a budget', () => {
  it(attackCase('A-31').title, () => {
    let input = dayInput({
      day: '2026-06-10',
      account: { limitMinor: 1_000_000 },
      campaigns: [{ id: 'a', figures: figures('2026-06-10', { spendMinor: 1000, leads: 1 }) }],
    });
    const raises: number[] = [];
    for (let n = 0; n < 10; n += 1) {
      const rows = decide(input);
      for (const { proposal: p } of rows) {
        if (p?.do !== 'set_budget') continue;
        expect(p.toMinor).toBeLessThanOrEqual(Math.floor(p.fromMinor * 1.2));
        raises.push(n);
      }
      input = after(input, rows);
    }
    expect(raises).toEqual([0, 2, 4, 6, 8]);
    expect(input.campaigns[0]?.dailyMinor).toBe(2487);
  });

  it(attackCase('A-32').title, () => {
    // Half of the lowered limit was spent by the 15th, so the state is on course.
    const campaigns = [
      { id: 'a', dailyMinor: 1000 },
      { id: 'b', dailyMinor: 700 },
    ];
    const account = { limitMinor: 20_000, figures: spent(667) };
    const input = day(campaigns, { account });
    expect(findingsFor(input)[0]?.holds).toBe(false);
    const rows = decide(input);
    expect(short(rows)).toEqual(['a 1000>336', 'b 700>235']);
    expect(sum(running(input, rows))).toBe(input.account.fullDailyMinor);
    // The 2nd of a month: no finding at all, and it is followed all the same.
    const early = dayInput({ day: '2026-07-02', campaigns, account: { limitMinor: 20_000 } });
    expect(findingsFor(early).map((f) => f.policyKey)).toEqual(['move_budget']);
    expect(sum(running(early, decide(early)))).toBe(571);
  });

  it(attackCase('A-33').title, () => {
    const campaigns: CampaignPatch[] = [
      { id: 'p', ours: false, dailyMinor: 1000 },
      { id: 'a', dailyMinor: 500 },
      { id: 'b', dailyMinor: 500 },
    ];
    const rows = decide(day(campaigns, { account: { limitMinor: 49_000 } }));
    expect(rows[0]?.figures.total).toBe(1400);
    expect(short(rows)).toEqual(['a 500>200', 'b 500>200']);
  });

  it(attackCase('A-34').title, () => {
    const campaigns = [3, 1, 2].map((leads, i) => ({
      id: `c${i}`,
      dailyMinor: 400,
      figures: figures('2026-06-16', { spendMinor: 100, leads }),
    }));
    const rows = decide(day(campaigns, { account: { fullDailyMinor: 50 } }));
    expect(short(rows)).toEqual(['c0 400>100', 'c1 pause', 'c2 pause', 'acc rule_note']);
    // One place only: the weakest is not the first by id, and the sum that is told is the right one.
    const [first, note] = decide(day(campaigns, { account: { fullDailyMinor: 50 } }), 1);
    expect(first?.figures).toMatchObject({ before: 400, after: 100 });
    expect(note?.figures).toMatchObject({ total: 50, before: 1200, after: 900 });
  });

  it(attackCase('A-35').title, () => {
    const ours = ['a', 'b'].map((id) => ({ id, dailyMinor: 500, figures: spent(100) }));
    const start = { id: 'c', active: false, pausedByCourse: true, dailyMinor: 100 };
    const person = { id: 'p', ours: false, dailyMinor: 300 };
    expect(short(decide(day([...ours, start, person])))).toEqual([
      'a 500>550',
      'b 500>550',
      'c start',
    ]);
    expect(decide(day([...ours, start, { ...person, dailyMinor: null }]))).toEqual([]);
  });

  it(attackCase('A-36').title, () => {
    const campaigns: CampaignPatch[] = [
      ...['a', 'b'].map((id) => ({ id, dailyMinor: 300, figures: spent(100) })),
      { id: 'w', active: false, startWaits: true, pausedByCourse: true, dailyMinor: 1714 },
    ];
    const sums = [{ at: '2026-06-06T06:00:00.000Z', minor: 1000 }];
    const input = day(campaigns, { sums });
    expect(mostAccount(input.pace)).toBe(1200);
    expect(short(decide(input))).toEqual(['a 300>360', 'b 300>360']);
    // One of 600 fits: it keeps its room, and is not asked for twice.
    const small = campaigns.map((c) => (c.id === 'w' ? { ...c, dailyMinor: 600 } : c));
    expect(decide(day(small, { sums }))).toEqual([]);
  });
});

describe('what no day case has', () => {
  const start = (id: string, patch: Partial<CampaignPatch> = {}): CampaignPatch => ({
    id,
    active: false,
    pausedByCourse: true,
    dailyMinor: 150,
    ...patch,
  });
  const runs = (id: string, dailyMinor: number, patch: Partial<CampaignPatch> = {}) => ({
    id,
    dailyMinor,
    figures: spent(100),
    ...patch,
  });

  it('two campaigns as strong as each other, room for one: the smaller id starts first', () => {
    // 1,000 run and may become 1,200.
    const rows = decide(day([runs('a', 1000), start('z'), start('y'), start('x')]));
    expect(short(rows)).toEqual(['a 1000>1050', 'x start']);
    const strong = start('z', { figures: figures('2026-06-16', { spendMinor: 10, leads: 1 }) });
    expect(short(decide(day([runs('a', 1000), strong, start('x')])))).toEqual([
      'a 1000>1050',
      'z start',
    ]);
  });

  it('a campaign so small that it fits beside the rest is not paused with the weakest', () => {
    // 400 for the smallest budgets 50, 500 and 300. Without d there is room for c, which the next day would start.
    const least = (id: string, smallestMinor: number, leads: number) => ({
      ...runs(id, smallestMinor),
      smallestMinor,
      figures: figures('2026-06-16', { spendMinor: 100, leads }),
    });
    const input = day([least('c', 50, 0), least('d', 500, 1), least('a', 300, 2)], {
      account: { limitMinor: 14_000 },
    });
    const rows = decide(input);
    expect(short(rows)).toEqual(['d pause', 'a 300>343', 'c 50>57']);
    expect(decide(after(input, rows))).toEqual([]);
  });

  it('a campaign below a new smallest budget is neither paused nor raised when the total has no room', () => {
    // On course at 35 days of the sum: the total is what runs.
    const campaigns = [
      runs('a', 100, { smallestMinor: 115 }),
      runs('b', 120, { smallestMinor: 115 }),
    ];
    const account = { limitMinor: 220 * 35, figures: spent(256) };
    expect(decide(day(campaigns, { account }))).toEqual([]);
    // In state over nothing is raised, though the sum would fall.
    const over = decide(day(campaigns, { account: { ...account, figures: spent(330) } }));
    expect(over.some((row) => Number(row.figures.after) > Number(row.figures.before))).toBe(false);
  });

  it('nobody is cut for the new smallest budget of another one in state under or after a raise', () => {
    // The total is 1,100 and the pace allows 1,200. b was raised 30 hours ago: it may rise again tomorrow.
    const lifted = { smallestMinor: 560 };
    const account = { fullDailyMinor: 1100 };
    const input = day(
      [runs('a', 500), runs('b', 500, { ...lifted, raisedAt: '2026-06-15T00:00:00.000Z' })],
      { account },
    );
    const rows = decide(input);
    expect(short(rows)).toEqual(['a 500>600']);
    // The day after, b may have its 560, but only from a, which was raised the day before: it waits.
    const next = after(input, rows);
    expect(findingsFor(next)[0]?.vars.state).toBe('under');
    expect(mostDaily(next.pace, 'b')).toBe(600);
    expect(decide(next)).toEqual([]);
    // With room for the 60 it gets them, and nobody pays.
    const wider = { ...next, account: { ...next.account, fullDailyMinor: 1160 } };
    expect(short(decide(wider))).toEqual(['b 500>560']);
    // Under, and nobody was raised: still nobody pays.
    const quiet = day([runs('a', 600), runs('b', 500, lifted)], { account });
    expect(findingsFor(quiet)[0]?.vars.state).toBe('under');
    expect(decide(quiet)).toEqual([]);
    // On course the sum stands still: the others pay, as in DB-18.
    const steady = day([runs('a', 600), runs('b', 500, lifted)], {
      account: { ...account, figures: spent(2000) },
    });
    expect(findingsFor(steady)[0]?.vars.state).toBe('on_course');
    expect(short(decide(steady))).toEqual(['a 600>540', 'b 500>560']);
    // But not out of a raise of the last 48 hours: one second less, and b waits.
    const paid = (raisedAt: string) => {
      const campaigns = [runs('a', 600, { raisedAt }), runs('b', 500, lifted)];
      return short(decide(day(campaigns, { account: { ...account, figures: spent(2000) } })));
    };
    expect(paid('2026-06-14T06:00:01.000Z')).toEqual([]);
    expect(paid('2026-06-14T06:00:00.000Z')).toEqual(['a 600>540', 'b 500>560']);
  });

  it('a cut on a Monday that would pay for a raise that is too small is not made', () => {
    const date = '2026-11-16';
    const input = dayInput({
      day: date,
      account: { figures: spent(1700, date) },
      campaigns: [
        runs('a', 1600, { figures: figures(date, { spendMinor: 100, clicks: 50, leads: 3 }) }),
        runs('b', 114, { figures: figures(date, { spendMinor: 100, clicks: 50 }) }),
      ],
    });
    // b would lose a fifth, and a gain 1.4 %.
    expect(plan(input)).toEqual([]);
  });

  it('what is in flight or held by safety counts as running, and is not changed', () => {
    const input = day([
      runs('a', 500),
      { id: 's', active: false, openChange: true, dailyMinor: 600 },
    ]);
    const withItem = (patch: { active: boolean; dailyMinor: number }): DayInput => ({
      ...input,
      pace: {
        ...input.pace,
        sumAgoMinor: 1000,
        items: input.pace.items.map((item) => (item.id === 's' ? { ...item, ...patch } : item)),
      },
    });
    const total = { limitMinor: 1000 * 35, fullDailyMinor: 1000 };
    const low = (given: DayInput) => decide({ ...given, account: { ...given.account, ...total } });
    expect(short(low(withItem({ active: false, dailyMinor: 600 })))).toEqual(['a 500>600']);
    expect(short(low(withItem({ active: true, dailyMinor: 600 })))).toEqual(['a 500>400']);
  });

  it('a campaign whose end day is past does not run: nobody pays for it, and it is not changed', () => {
    const input = day([runs('a', 500), runs('b', 600)]);
    const items = input.pace.items.map((item) => ({ ...item, active: item.id === 'a' }));
    const pace = { ...input.pace, items, sumAgoMinor: 500 };
    const within = (fullDailyMinor: number): DayInput => ({
      ...input,
      pace,
      account: { ...input.account, limitMinor: fullDailyMinor * 35, fullDailyMinor },
    });
    // 500 runs, and not 1,100: above 700 nobody has to give anything up.
    expect(short(decide(within(700)))).toEqual(['a 500>600']);
    expect(short(decide(within(400)))).toEqual(['a 500>400']);
    // A person's campaign has no word of the pace: its status tells.
    const person = { ...input.campaigns[1], ours: false } as DayCampaign;
    const beside = { ...within(700), campaigns: [input.campaigns[0] as DayCampaign, person] };
    const own = { ...beside, pace: { ...pace, items: items.slice(0, 1) } };
    expect(short(decide(own))).toEqual(['a 500>100']);
  });

  it('nothing of ours that may be changed: staff are told only when ours run and the sum is too high', () => {
    const young = { id: 'a', dailyMinor: 900, since: '2026-06-14' };
    const person = { id: 'p', ours: false, dailyMinor: 900 };
    const account = { fullDailyMinor: 600 };
    expect(short(decide(day([young], { account })))).toEqual(['acc rule_note']);
    expect(decide(day([person], { account }))).toEqual([]);
    expect(decide(day([]))).toEqual([]);
  });

  it('an unknown budget: a lower limit is still followed by what is known, and nothing rises', () => {
    const person = { id: 'p', ours: false, dailyMinor: null };
    const input = dayInput({
      day: '2026-07-02',
      account: { limitMinor: 20_000 },
      campaigns: [runs('a', 1000, { figures: [] }), runs('b', 700, { figures: [] }), person],
    });
    expect(short(decide(input))).toEqual(['a 1000>336', 'b 700>235']);
  });

  it('with `keep_course` off nothing is paused or started; the total that is too small is told', () => {
    const date = '2026-11-16';
    const rules = { keep_course: { enabled: false } };
    const campaigns = [
      runs('a', 400, { figures: spent(100, date) }),
      runs('b', 400, { figures: spent(100, date) }),
      start('c'),
    ];
    const rows = plan(dayInput({ day: date, rules, campaigns, account: { fullDailyMinor: 150 } }));
    expect(short(rows)).toEqual(['a 400>100', 'b 400>100', 'acc rule_note']);
    expect(new Set(rows.map((row) => row.policyKey))).toEqual(new Set(['move_budget']));
    const off = { ...rules, move_budget: { enabled: false } };
    expect(plan(dayInput({ day: date, rules: off, campaigns }))).toEqual([]);
    const input = dayInput({ day: date, campaigns, account: { fullDailyMinor: 150 } });
    expect(plan({ ...input, rules: { ...input.rules, on: false } })).toEqual([]);
  });

  it('a condition of a tenant that does not hold leaves the sum as it is', () => {
    const when: PolicyRule['when'] = {
      v: 1,
      root: { op: 'gte', left: { var: 'vars.ratio' }, right: { value: 1.5 } },
    };
    const campaigns = [runs('a', 1000), runs('b', 600)];
    const account = { figures: spent(2600) };
    expect(short(decide(day(campaigns, { account })))).toEqual(['a 1000>875', 'b 600>525']);
    expect(decide(day(campaigns, { account, rules: { keep_course: { when } } }))).toEqual([]);
  });

  it('parameters of the move that are none, and a broken row, stop neither the day nor the pace', () => {
    const date = '2026-11-16';
    const campaigns = [
      runs('a', 1000, { figures: [{ from: '2026-11-01', to: '2026-11-15', spendMinor: -1 }] }),
      runs('b', 1000, { figures: spent(100, date) }),
    ];
    const account = { figures: spent(1000, date), limitMinor: 35_000 };
    const wrong = { move_budget: { params: { nobody: 1 } } };
    expect(short(plan(dayInput({ day: date, campaigns, account, rules: wrong })))).toEqual([
      'a 1000>500',
      'b 1000>500',
      'acc bad_input',
    ]);
    const rows = plan(dayInput({ day: date, campaigns, account }));
    expect(rows.every((row) => row.outcome === 'change')).toBe(true);
  });

  it('no raise ends below the smallest budget, and what one campaign cannot take the others get', () => {
    // b was raised ten hours ago. The 10 of room go to a: 110 is above what it has and below its 119.
    const held = runs('b', 1000, { raisedAt: '2026-06-15T20:00:00.000Z' });
    const low = runs('a', 100, { smallestMinor: 119 });
    expect(decide(day([low, held], { account: { fullDailyMinor: 1110 } }))).toEqual([]);
    expect(short(decide(day([low, held], { account: { fullDailyMinor: 1119 } })))).toEqual([
      'a 100>119',
    ]);
    // a may get 120 and needs 130: it takes no part of the 60.
    const far = runs('a', 100, { smallestMinor: 130 });
    const rows = decide(day([far, runs('b', 1000)], { account: { fullDailyMinor: 1160 } }));
    expect(short(rows)).toEqual(['b 1000>1060']);
  });

  it('a start that waits goes before one of `keep_course`, and one with an open change is left', () => {
    // 1,000 run and may become 1,200: room for one of 150, not for both.
    const waits = { id: 'w', active: false, startWaits: true, dailyMinor: 150 };
    expect(short(decide(day([runs('a', 1000), waits, start('c')])))).toEqual(['a 1000>1050']);
    expect(short(decide(day([runs('a', 1000), start('c')])))).toEqual(['a 1000>1050', 'c start']);
    const open = start('c', { openChange: true });
    expect(short(decide(day([runs('a', 1000), open])))).toEqual(['a 1000>1200']);
  });

  it('a campaign for leads without a lead is paused before one for visits without a click', () => {
    const at = (given: Omit<Figures, 'from' | 'to'>) => figures('2026-06-16', given);
    const campaigns = [
      { id: 'a', dailyMinor: 400, countsLeads: false, figures: at({ spendMinor: 100 }) },
      { id: 'b', dailyMinor: 400, figures: at({ spendMinor: 100, clicks: 50 }) },
      { id: 'c', dailyMinor: 400, figures: at({ spendMinor: 100, clicks: 50, leads: 1 }) },
    ];
    const rows = decide(day(campaigns, { account: { fullDailyMinor: 250 } }));
    expect(short(rows)).toEqual(['a 400>125', 'b pause', 'c 400>125']);
  });

  it('an unknown budget: no campaign is lifted to a new smallest budget, and a Monday moves nothing', () => {
    const person = { id: 'p', ours: false, dailyMinor: null };
    // DB-18 beside a budget nobody knows: a would get 115 and b pay for it.
    const account = { limitMinor: 10_500, figures: spent(300) };
    const lifted = [runs('a', 100, { smallestMinor: 115 }), runs('b', 200)];
    expect(short(decide(day(lifted, { account })))).toEqual(['b 200>185', 'a 100>115']);
    expect(decide(day([...lifted, person], { account }))).toEqual([]);
    // A Monday with a finding of the move and a total of the half: both are cut alike, by `keep_course`.
    const date = '2026-11-16';
    const two = [3, 0].map((leads, i) => ({
      id: `c${i}`,
      dailyMinor: 1000,
      figures: figures(date, { spendMinor: 100, clicks: 50, leads }),
    }));
    const monday = dayInput({
      day: date,
      campaigns: [...two, person],
      account: { fullDailyMinor: 1000 },
    });
    expect(findingsFor(monday).map((f) => [f.policyKey, f.holds])).toContainEqual([
      'move_budget',
      true,
    ]);
    const rows = plan(monday);
    expect(short(rows)).toEqual(['c0 1000>500', 'c1 1000>500']);
    expect(rows.map((row) => row.policyKey)).toEqual(['keep_course', 'keep_course']);
  });

  it('a finding of a rule that is off is not read', () => {
    const date = '2026-11-16';
    const campaigns = [3, 0].map((leads, i) => ({
      id: `c${i}`,
      dailyMinor: 850,
      figures: figures(date, { spendMinor: 100, clicks: 50, leads }),
    }));
    const on = dayInput({ day: date, campaigns });
    const off = dayInput({ day: date, campaigns, rules: { keep_course: { enabled: false } } });
    expect(findingsFor(on)[0]?.vars.state).toBe('under');
    // The sum stays 1,700, though the finding that is handed in says under.
    expect(short(planBudgets(off, findingsFor(on)))).toEqual(['c1 850>680', 'c0 850>1020']);
    expect(planBudgets(off, findingsFor(on))).toEqual(plan(off));
  });

  it('spending that is more than the split takes still counts by its proportions', () => {
    const date = '2026-11-16';
    const rich = (id: string, leads: number) =>
      runs(id, 850, { figures: figures(date, { spendMinor: 900_000_000_000, clicks: 50, leads }) });
    const account = { figures: spent(1700, date) };
    const rows = plan(dayInput({ day: date, account, campaigns: [rich('a', 2), rich('b', 1)] }));
    expect(short(rows)).toEqual(['b 850>680', 'a 850>1020']);
  });
});

describe('fitChanges', () => {
  const date = '2026-11-16';
  // Monday: b and d pay for a and c; e starts.
  const input = dayInput({
    day: date,
    campaigns: [
      ...['a', 'b', 'c', 'd'].map((id, i) => ({
        id,
        dailyMinor: 400,
        figures: figures(date, { spendMinor: 200, clicks: 50, leads: i % 2 === 0 ? 3 : 0 }),
      })),
      { id: 'e', active: false, pausedByCourse: true, dailyMinor: 100 },
    ],
    sums: [{ at: '2026-11-01T06:00:00.000Z', minor: 1450 }],
  });
  const all = plan(input);

  it('takes raises and starts only when every cut is taken, and never passes the total', () => {
    expect(short(all)).toEqual(['b 400>327', 'd 400>327', 'e start', 'a 400>480', 'c 400>480']);
    for (let room = 0; room <= 6; room += 1) {
      const rows = fitChanges(input, all, room);
      expect(rows).toEqual(all.slice(0, room));
      expect(sum(running(input, rows))).toBeLessThanOrEqual(1714);
      if (room <= 2) expect(sum(running(input, rows))).toBeLessThanOrEqual(1600);
    }
    expect(fitChanges(input, all, -1)).toEqual([]);
  });

  it('puts the cuts first, whatever the order it gets them in', () => {
    const rows = fitChanges(input, [...all].reverse(), 2);
    expect(short(rows).sort()).toEqual(['b 400>327', 'd 400>327']);
  });

  it('does the same for the campaigns and findings in another order', () => {
    const turned = { ...input, campaigns: [...input.campaigns].reverse() };
    expect(planBudgets(turned, findingsFor(input).reverse())).toEqual(all);
  });
});

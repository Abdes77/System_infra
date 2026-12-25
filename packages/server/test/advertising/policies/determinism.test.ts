// The free half together, on generated account days (`generate.ts`): the same decision whatever the order
// of the rows (Q41.1326), and the same bounds under any legal rule set (Q41.1301). The bounds are worked
// out here anew, from the input alone: nothing of `pace.ts` and nothing of `policies/` is asked for them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { canonicalJson } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import type {
  DayDecision,
  DayGroup,
  DayInput,
  Outcome,
  Proposal,
} from '../../../src/advertising/policies/day.ts';
import { decideDay } from '../../../src/advertising/policies/decide.ts';
import { RULE_SET_1 } from '../../../src/advertising/policies/defaults.ts';
import { checkRuleSet, RANGES } from '../../../src/advertising/policies/format.ts';
import { type TermSum, termId, wastefulTerms } from '../../../src/advertising/policies/terms.ts';
import { POLICY_KEYS } from '../../../src/advertising/policies/types.ts';
import { generatedDay, hostileRuleSet, shuffled, withRules } from './generate.ts';

const HOUR = 3_600_000;
const seeds = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** Runs of `size` seeds, so that no test takes long. */
const runsOf = (count: number, size: number) =>
  Array.from({ length: count / size }, (_, i) => [i * size + 1, (i + 1) * size] as const);

const proposals = (rows: readonly DayDecision[]): Proposal[] =>
  rows.flatMap(({ proposal }) => (proposal ? [proposal] : []));
const sum = (amounts: Iterable<number>): number => [...amounts].reduce((a, b) => a + b, 0);

/** What runs, by campaign: of ours what the pace counts, of a person what is active. */
function running(input: DayInput, onlyOurs: boolean): Map<string, number> {
  const runs = new Map<string, number>();
  for (const { id, ours, active, dailyMinor } of onlyOurs ? [] : input.campaigns) {
    if (active && !ours) runs.set(id, dailyMinor ?? 0);
  }
  for (const { id, active, dailyMinor } of input.pace.items) if (active) runs.set(id, dailyMinor);
  return runs;
}

/** The same once the changes of the day are made. */
function afterwards(input: DayInput, rows: readonly DayDecision[], onlyOurs: boolean) {
  const runs = running(input, onlyOurs);
  for (const p of proposals(rows)) {
    if (p.do === 'pause' && p.level === 'campaign') runs.delete(p.objectId);
    if (p.do === 'set_budget') runs.set(p.campaignId, p.toMinor);
    if (p.do === 'start') {
      const started = input.campaigns.find((campaign) => campaign.id === p.campaignId);
      runs.set(p.campaignId, started?.dailyMinor ?? 0);
    }
  }
  return runs;
}

/** The most our campaigns may reach together now (Q41.1303, Q41.1306), from the noted sums. */
function mostOfAccount({ pace, sums }: DayInput): number {
  const now = Date.parse(pace.now);
  const half = Math.floor(pace.fullDailyMinor / 2);
  const isSlow =
    pace.firstActiveAt === null || now - Date.parse(pace.firstActiveAt) < 7 * 24 * HOUR;
  if (isSlow) return half;
  const inTime = [...sums].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const old = inTime.filter(({ at }) => now - Date.parse(at) >= 48 * HOUR);
  const ran = old.filter(({ minor }) => minor > 0).at(-1)?.minor;
  if (ran !== undefined) {
    const grown = Math.floor((ran * 6) / 5);
    return old.at(-1)?.minor === 0 ? Math.min(grown, half) : grown;
  }
  const since = inTime.map(({ minor }) => minor).filter((minor) => minor > 0);
  return since.length > 0 ? Math.min(half, Math.floor((Math.min(...since) * 6) / 5)) : half;
}

/** Whether a search or another campaign still has something to show once these are paused. */
const shows = (groups: readonly DayGroup[], isSearch: boolean, paused: ReadonlySet<string>) =>
  groups.some(
    (group) =>
      group.active &&
      !paused.has(group.id) &&
      group.ads.some((ad) => ad.active && !ad.rejected) &&
      (!isSearch || group.keywords.some((word) => word.active && !paused.has(word.id))),
  );

/** Every bound the decision breaks; none: an empty list. */
function broken(input: DayInput, rows: readonly DayDecision[]): string[] {
  const found: string[] = [];
  const need = (holds: boolean, what: string) => {
    if (!holds) found.push(what);
  };
  const made = proposals(rows);
  const now = Date.parse(input.pace.now);
  need(made.length <= 20, 'changes of a day');
  const paused = new Set(made.flatMap((p) => (p.do === 'pause' ? [p.objectId] : [])));
  const targets = made.map((p) =>
    p.do === 'pause' ? p.objectId : `${p.campaignId} ${p.do === 'block_term' ? p.text : ''}`,
  );
  need(new Set(targets).size === made.length, 'two changes of one');

  const runs = running(input, false);
  /** An object a rule acts on, and all it stands in, its campaign first. */
  const judged = (
    line: readonly { id: string; ours: boolean; since: string }[],
    isStart = false,
  ) => {
    need(isStart || runs.has(line[0]?.id ?? ''), 'does not run');
    need(line.length > 0 && line.every((object) => object.ours), 'of a person');
    const isOld = ({ since }: { since: string }) =>
      Date.parse(input.day) - Date.parse(since) >= 168 * HOUR;
    need(line.every(isOld), 'too young');
  };
  for (const p of made) {
    /** The object of the change and all it stands in. */
    const line = input.campaigns.flatMap((campaign) => {
      if (p.do !== 'pause') return campaign.id === p.campaignId ? [campaign] : [];
      if (campaign.id === p.objectId) return [campaign];
      return campaign.groups.flatMap((group) => {
        if (group.id === p.objectId) return [campaign, group];
        const word = group.keywords.find((keyword) => keyword.id === p.objectId);
        return word ? [campaign, group, word] : [];
      });
    });
    judged(line, p.do === 'start');
    if (p.do === 'pause' && p.level !== 'campaign') {
      const [campaign] = input.campaigns.filter(({ id }) => id === line[0]?.id);
      need(shows(campaign?.groups ?? [], campaign?.search ?? true, paused), 'last ad');
    }
    if (p.do !== 'set_budget') continue;
    const [campaign] = line;
    need(
      input.campaigns.some((c) => c === campaign && c.dailyMinor === p.fromMinor),
      'from',
    );
    need(Number.isSafeInteger(p.toMinor) && p.toMinor > 0, 'amount');
    if (p.toMinor <= p.fromMinor) continue;
    need((p.toMinor - p.fromMinor) * 5 <= p.fromMinor, 'above 20 %');
    const last = input.pace.items.find((item) => item.id === p.campaignId)?.lastRaiseAt ?? null;
    need(last === null || now - Date.parse(last) >= 48 * HOUR, 'raised twice');
  }

  // A fresh text is asked for by the same rule of age and owner, though it is no change.
  for (const { subjectId } of rows.filter((row) => row.refresh)) {
    const line = input.campaigns.flatMap((campaign) =>
      campaign.groups.flatMap((group) => {
        const ad = group.ads.find((each) => each.id === subjectId);
        return ad ? [campaign, group, ad] : [];
      }),
    );
    judged(line);
  }

  const [ours, oursNow] = [running(input, true), afterwards(input, rows, true)];
  need(sum(oursNow.values()) <= Math.max(mostOfAccount(input), sum(ours.values())), 'our sum');
  need(ours.size === 0 || oursNow.size > 0, 'last campaign');
  const all = sum(afterwards(input, rows, false).values());
  const before = sum(running(input, false).values());
  need(all <= Math.max(input.account.fullDailyMinor, before), 'full daily budget');
  return found;
}

describe('the generator', () => {
  it('gives the same days on every machine', () => {
    const hash = createHash('sha256');
    for (const seed of seeds(1, 50)) hash.update(canonicalJson(generatedDay(seed)));
    expect(hash.digest('hex')).toBe(
      '3f43c95704f6fef272e7e1c30699b128b1b1db785ba657c63d310308973fff17',
    );
  });

  it('works in whole numbers, and only the parameters of a rule have parts', () => {
    for (const seed of seeds(1, 50)) {
      const { rules: _rules, ...rest } = generatedDay(seed);
      JSON.stringify(rest, (_, value) => {
        if (typeof value === 'number')
          expect(Number.isSafeInteger(value), `seed ${seed}`).toBe(true);
        return value;
      });
    }
  });

  it('is loaded without a test runner', () => {
    const files = ['generate.ts', 'cases/days.ts', 'cases/cases.ts'];
    for (const file of [...files, '../../../../ads-signals/test/random.ts']) {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(text, file).not.toMatch(/from '(vitest|node:test)/);
    }
  });

  it('shuffles: the same rows in another order', () => {
    const day = generatedDay(1);
    const sorted = (input: DayInput) => [...JSON.stringify(input)].sort().join('');
    for (const seed of seeds(1, 10)) {
      const other = shuffled(day, seed);
      expect(sorted(other), `seed ${seed}`).toBe(sorted(day));
      expect(canonicalJson(other), `seed ${seed}`).not.toBe(canonicalJson(day));
    }
    expect(canonicalJson(shuffled(day, 1))).toBe(canonicalJson(shuffled(day, 1)));
  });

  it('makes hostile rule sets: legal, every parameter at an end of its range, both ends used', () => {
    const used = new Set<string>();
    for (const seed of seeds(1, 100)) {
      const set = hostileRuleSet(seed);
      expect(checkRuleSet(set, { cleared: false }).problems, `seed ${seed}`).toEqual([]);
      for (const key of POLICY_KEYS) {
        const { signal, params } = set.rules[key].rule;
        const ranges = Object.entries(RANGES[signal]);
        expect(Object.keys(params)).toEqual(ranges.map(([name]) => name));
        for (const [name, { low, high }] of ranges) {
          const ends = name === 'minPoints' ? [low, high, params.window] : [low, high];
          expect(ends, `seed ${seed}, ${key}.${name}`).toContain(params[name]);
          used.add(`${key}.${name} ${params[name] === low ? 'low' : 'high'}`);
        }
      }
    }
    const names = POLICY_KEYS.map((key) => Object.keys(RANGES[RULE_SET_1.rules[key].rule.signal]));
    expect(used.size).toBe(2 * names.flat().length);
  });
});

describe('200 generated days', () => {
  it.each(runsOf(200, 25))('seeds %i to %i: three other orders, equal bytes', (from, to) => {
    for (const seed of seeds(from, to)) {
      const input = generatedDay(seed);
      const bytes = canonicalJson(decideDay(input));
      for (const n of [1, 2, 3]) {
        const other = canonicalJson(decideDay(shuffled(input, seed * 10 + n)));
        expect(other, `seed ${seed}, order ${n}`).toBe(bytes);
      }
    }
  });

  it('the words to read again are the same in any order, and hold every blocked one', () => {
    const idsOf = (input: DayInput) => {
      const sums = (input.terms?.rows ?? []).map(({ text, ...row }): TermSum => {
        return { ...row, termId: termId(row.campaignId, text) };
      });
      return wastefulTerms(input, sums);
    };
    let blocked = 0;
    for (const seed of seeds(1, 200)) {
      const input = generatedDay(seed);
      if (!input.terms) continue;
      const ids = idsOf(input);
      expect(idsOf(shuffled(input, seed)), `seed ${seed}`).toEqual(ids);
      for (const { proposal, subjectId } of decideDay(input)) {
        if (proposal?.do !== 'block_term') continue;
        blocked += 1;
        expect(ids, `seed ${seed}`).toContain(subjectId);
      }
    }
    expect(blocked).toBeGreaterThan(5);
  });

  it('hold every outcome, every rule, every line of Q41.1316 and every kind of account', () => {
    const counts = new Map<string, number>();
    const count = (what: string, holds = true) =>
      counts.set(what, (counts.get(what) ?? 0) + (holds ? 1 : 0));

    for (const seed of seeds(1, 200)) {
      const input = generatedDay(seed);
      const rows = decideDay(input);
      const day = rows[0]?.figures ?? {};
      const some = (test: (row: DayDecision) => boolean) => rows.some(test);
      const changes = (kind: Proposal['do'], key?: string) => (row: DayDecision) =>
        row.proposal?.do === kind && (key === undefined || row.policyKey === key);

      const outcomes: Outcome[] = ['day', 'change', 'last_ad', 'figures_missing', 'full'];
      outcomes.push('bad_input', 'list_incomplete', 'no_writer', 'noted');
      for (const outcome of outcomes) {
        count(
          `outcome ${outcome}`,
          some((row) => row.outcome === outcome),
        );
      }
      // These two are counted in the row of the day, on most days without a row of their own.
      for (const name of ['results_not_measured', 'too_little_data']) {
        count(`outcome ${name}`, Number(day[name] ?? 0) > 0);
      }
      for (const key of POLICY_KEYS) {
        count(
          `rule ${key}`,
          some((row) => row.policyKey === key),
        );
      }

      const before = sum(running(input, false).values());
      const total = Number(day.total ?? Number.NaN);
      const budgets = rows.filter(changes('set_budget'));
      const cuts = budgets.flatMap(({ proposal: p }) =>
        p?.do === 'set_budget' && p.toMinor < p.fromMinor ? [p] : [],
      );
      const isLocked = input.campaigns.some(
        (c) =>
          c.active &&
          (!c.ours || c.openChange || Date.parse(input.day) - Date.parse(c.since) < 168 * HOUR),
      );
      count('line 1, the total is above what runs', day.state === 'under' && total > before);
      count('line 1, the total is below what runs', day.state === 'over' && total < before);
      count('line 1, a lower limit is followed', day.state !== 'over' && total < before);
      const without = input.campaigns.map((c) => {
        return { ...c, startWaits: false, pausedByCourse: false };
      });
      const amounts = (of: readonly DayDecision[]) =>
        canonicalJson(of.filter(changes('set_budget')).map((row) => row.proposal));
      count(
        'line 1, a start takes its room before the raises',
        amounts(rows) !== amounts(decideDay({ ...input, campaigns: without })),
      );
      count('line 2, locked beside changed ones', isLocked && budgets.length > 0);
      count('line 3, in proportion', some(changes('set_budget', 'keep_course')));
      count('line 4, the move of a Monday', some(changes('set_budget', 'move_budget')));
      count(
        'line 5, a pause',
        rows.some(({ proposal: p }) => p?.do === 'pause' && p.level === 'campaign'),
      );
      count('line 5, a start', some(changes('start')));
      const isTooMuch = some((row) => row.policyKey === 'keep_course' && row.alarm === 'rule_note');
      count('line 2, more runs than the total, and staff are told', isTooMuch);
      count(
        'line 5, the total is too small for the last',
        isTooMuch && afterwards(input, rows, true).size === 1,
      );
      count(
        'line 6, a cut below 5 %',
        cuts.some((p) => (p.fromMinor - p.toMinor) * 20 < p.fromMinor),
      );
      count('line 6, more than 20 changes', Number(day.left_out ?? 0) > 0);
      count(
        'line 7, state and ratio',
        budgets.some(({ figures }) => figures.state !== 'unknown' && figures.ratio !== 'unknown'),
      );

      const { pace } = input;
      const hours = (at: string) => (Date.parse(pace.now) - Date.parse(at)) / HOUR;
      count(`campaigns ${String(input.campaigns.length).padStart(2, '0')}`);
      count(`coin ${input.minorPerUsdCent}`);
      count(`state ${day.state ?? 'none'}`);
      count('a Monday', new Date(input.day).getUTCDay() === 1);
      count('words', (input.terms?.rows.length ?? 0) > 0);
      count('the slow start', pace.firstActiveAt !== null && hours(pace.firstActiveAt) < 168);
      count(
        'a raise in the last 48 hours',
        pace.items.some((item) => item.lastRaiseAt !== null),
      );
      count(
        'a day that was not read',
        new Set(input.readDays).size <
          (Date.parse(input.readDays.at(-1) ?? '') - Date.parse(input.readDays[0] ?? '')) /
            (24 * HOUR) +
            1,
      );
      count('hostile rules', input.rules.rules.stop_waste.rule.params.alpha !== 0.05);
      count('a budget nobody knows', Number(day.budget_unknown ?? 0) > 0);
    }

    const table = [...counts].sort(([a], [b]) => (a < b ? -1 : 1));
    console.info(['200 generated days', ...table.map(([k, n]) => `${n}\t${k}`)].join('\n'));
    for (const [what, days] of table) {
      // The move between platforms is asked by a job of its own (Q41.1320), never by a day.
      if (what === 'rule move_between_platforms') expect(days, what).toBe(0);
      else expect(days, what).toBeGreaterThanOrEqual(3);
    }
    expect(table.filter(([what]) => what.startsWith('campaigns '))).toHaveLength(13);
    expect(table.filter(([what]) => what.startsWith('coin '))).toHaveLength(9);
    expect(table.filter(([what]) => what.startsWith('state '))).toHaveLength(4);
  });
});

describe('1,000 generated days stay within every bound', () => {
  it.each(runsOf(1000, 100))('seeds %i to %i, hostile rules and rule set 1', (from, to) => {
    let made = 0;
    for (const seed of seeds(from, to)) {
      const day = generatedDay(seed);
      for (const set of [hostileRuleSet(seed), RULE_SET_1]) {
        const input = withRules(day, set);
        const rows = decideDay(input);
        made += proposals(rows).length;
        const name = set === RULE_SET_1 ? 'rule set 1' : `hostileRuleSet(${seed})`;
        expect(broken(input, rows), `seed ${seed}, ${name}`).toEqual([]);
      }
    }
    expect(made).toBeGreaterThan(200);
  });
});

describe('a bound that is broken is found', () => {
  const change = (proposal: Proposal): DayDecision => ({
    policyKey: 'keep_course',
    subjectId: 'x',
    outcome: 'change',
    proposal,
    refresh: null,
    alarm: null,
    figures: {},
  });
  const raise = (campaignId: string, fromMinor: number, toMinor: number) =>
    change({ do: 'set_budget', campaignId, fromMinor, toMinor });
  const pause = (objectId: string, level: 'campaign' | 'ad_group' = 'ad_group') =>
    change({ do: 'pause', level, objectId });
  const days = seeds(1, 60).map(generatedDay);
  type Campaign = DayInput['campaigns'][number];
  /** On each day the rows made of each running campaign; how many of them were asked, and all were found. */
  function planted(
    what: string,
    rowsOf: (campaign: Campaign, budget: number, input: DayInput) => DayDecision[],
  ): void {
    let tried = 0;
    for (const input of days) {
      for (const campaign of input.campaigns) {
        if (!campaign.active || campaign.dailyMinor === null) continue;
        const rows = rowsOf(campaign, campaign.dailyMinor, input);
        if (rows.length === 0) continue;
        tried += 1;
        expect(broken(input, rows)).toContain(what);
      }
    }
    expect(tried, what).toBeGreaterThan(5);
  }
  const old = (campaign: Campaign, input: DayInput) =>
    Date.parse(input.day) - Date.parse(campaign.since) >= 168 * HOUR;

  it('one unit above 20 %', () =>
    planted('above 20 %', ({ id }, b) => [raise(id, b, Math.floor((b * 6) / 5) + 1)]));

  it('a second raise within 48 hours', () =>
    planted('raised twice', ({ id }, b, { pace }) => {
      const at = pace.items.find((item) => item.id === id)?.lastRaiseAt ?? null;
      const isLate = at !== null && Date.parse(pace.now) - Date.parse(at) < 48 * HOUR;
      return isLate ? [raise(id, b, b + 1)] : [];
    }));

  it('one unit above what the account may reach', () =>
    planted('our sum', ({ id, ours }, b, input) => {
      const runs = running(input, true);
      const most = Math.max(mostOfAccount(input), sum(runs.values()));
      const others = sum(runs.values()) - (runs.get(id) ?? 0);
      return ours && runs.has(id) ? [raise(id, b, most - others + 1)] : [];
    }));

  it('all groups of a campaign, and all campaigns', () => {
    planted('last ad', ({ groups }) => groups.map((group) => pause(group.id)));
    planted('last campaign', (_, __, input) =>
      running(input, true).size > 0
        ? input.campaigns.map((campaign) => pause(campaign.id, 'campaign'))
        : [],
    );
  });

  it('what a person made, and what is younger than 7 days', () => {
    planted('of a person', ({ id, ours }) => (ours ? [] : [pause(id, 'campaign')]));
    planted('too young', (campaign, _, input) =>
      old(campaign, input) ? [] : [pause(campaign.id, 'campaign')],
    );
  });

  it('a change in a campaign whose end day is past', () => {
    const [input] = days.filter((day) => day.pace.items.some((item) => item.active));
    if (!input) throw new Error('no day');
    const items = input.pace.items.map((item) => ({ ...item, active: false }));
    const ended = { ...input, pace: { ...input.pace, items } };
    for (const { id } of input.pace.items) {
      expect(broken(ended, [pause(id, 'campaign')])).toContain('does not run');
    }
  });

  it('21 changes, and two of one campaign', () => {
    const word = (campaignId: string, i: number) =>
      change({ do: 'block_term', campaignId, text: `word ${i}` });
    planted('changes of a day', ({ id }) => Array.from({ length: 21 }, (_, i) => word(id, i)));
    planted('two changes of one', ({ id }, b) => [raise(id, b, b + 1), raise(id, b, b + 2)]);
  });
});

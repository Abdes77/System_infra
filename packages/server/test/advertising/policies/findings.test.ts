// The findings of a day: every day case, and what may stop a subject (Q41.1315).
import { describe, expect, it } from 'vitest';
import type { DayInput, Finding } from '../../../src/advertising/policies/day.ts';
import { findingsOf } from '../../../src/advertising/policies/findings.ts';
import { POLICY_KEYS, type PolicyKey } from '../../../src/advertising/policies/types.ts';
import { attackCase } from './cases/cases.ts';
import { COMPLETE, type DayPatch, dayCases, dayInput } from './cases/days.ts';

const all = (input: DayInput) => POLICY_KEYS.map((key) => findingsOf(input, key));
const findings = (input: DayInput) => all(input).flatMap((answer) => answer.findings);
const refused = (input: DayInput) =>
  all(input).flatMap((answer) =>
    answer.refused.map((r) => `${r.policyKey} ${r.subjectId} ${r.outcome}`),
  );
const place = (f: { policyKey: string; subjectId: string }) => `${f.policyKey} ${f.subjectId}`;
const sorted = (list: readonly Finding[]) =>
  [...list].sort((a, b) => (place(a) < place(b) ? -1 : 1));
const without = (list: readonly Finding[], key: PolicyKey) =>
  list.filter((f) => f.policyKey !== key);

describe('every day case', () => {
  it.each(dayCases().map((c) => [c.id, c.title, c] as const))('%s %s', (_, __, c) => {
    const given = findings(c.input);
    const complete = COMPLETE[c.step];
    if (complete) {
      const read = given.filter((f) => complete.includes(f.policyKey));
      expect(sorted(read)).toEqual(sorted(c.expect.findings as Finding[]));
      return;
    }
    for (const part of c.expect.findings) {
      const found = given.filter((f) => place(f) === place(part));
      if (part.holds === null) expect(found, place(part)).toEqual([]);
      else {
        expect(found, place(part)).toHaveLength(1);
        expect(found[0], place(part)).toMatchObject({ holds: part.holds, vars: part.vars });
      }
    }
  });
});

const spent = (spendMinor: number, leads = 0) => [
  { from: '2026-05-12', to: '2026-05-14', spendMinor, clicks: 30, leads },
];
/** Two ad groups that are both wasteful. */
const twoGroups: DayPatch = {
  campaigns: [
    {
      id: 'c1',
      groups: [
        { id: 'g1', figures: spent(15_000) },
        { id: 'g2', figures: spent(15_000) },
      ],
    },
  ],
};

/** The same day with the first row of the first group changed. */
function poisoned(spendMinor: number): DayInput {
  const input = dayInput(twoGroups);
  const row = input.campaigns[0]?.groups[0]?.days[0];
  if (row) row.spendMinor = spendMinor;
  return input;
}

describe('what stops a subject, and only that one', () => {
  it.each([
    ['-1', -1],
    ['above the limit', 1_000_000_000_001],
  ])(`${attackCase('A-20').title}: a figure of %s`, (_, figure) => {
    const clean = findingsOf(dayInput(twoGroups), 'stop_waste').findings;
    const answer = findingsOf(poisoned(figure), 'stop_waste');
    expect(answer.refused.map(place)).toEqual(['stop_waste g1']);
    expect(answer.refused[0]).toMatchObject({ outcome: 'bad_input', proposal: null, alarm: null });
    expect(answer.findings).toEqual(clean.filter((f) => f.subjectId === 'g2'));
  });

  it.each([
    ['a broken figure', [{ ...row('2026-06-10'), spendMinor: -1 }]],
    ['two rows of one day', [row('2026-06-10'), row('2026-06-10')]],
  ])('%s of the account stops what is asked with its rows', (_, days) => {
    const input = dayInput({ day: '2026-06-11' });
    const account = { ...input.account, days };
    expect(refused({ ...input, account })).toEqual([
      'keep_course acc bad_input',
      'notify_anomaly spend bad_input',
      'notify_anomaly clicks bad_input',
      'notify_anomaly leads bad_input',
      'notify_anomaly costPerClick bad_input',
    ]);
  });

  it('two account rows of one day do not stop the count of results', () => {
    const input = dayInput({ day: '2026-06-11', account: { resultsMeasured: false } });
    const days = [row('2026-06-10'), row('2026-06-10'), { ...row('2026-06-09'), leads: 1 }];
    const given = findingsOf({ ...input, account: { ...input.account, days } }, 'stop_waste');
    expect(given.refused).toEqual([]);
    expect(given.findings.length).toBeGreaterThan(0);
  });

  it(attackCase('A-16').title, () => {
    const input = dayInput({
      rules: {
        refresh_tired_ad: {
          when: { v: 1, root: { op: 'gt', left: { var: 'vars.tired' }, right: { value: true } } },
        },
      },
    });
    const rest = without(findings(dayInput()), 'refresh_tired_ad');
    expect(findings(input)).toEqual(rest);
    const stopped = findingsOf(input, 'refresh_tired_ad').refused;
    expect(stopped).toHaveLength(4);
    expect(new Set(stopped.map((r) => r.outcome))).toEqual(new Set(['bad_input']));
  });

  it(attackCase('A-93').title, () => {
    const seen = [{ from: '2026-05-05', to: '2026-06-01', impressions: 500, clicks: 20 }];
    const input = dayInput({
      campaigns: [
        { id: 'c1', groups: [{ id: 'g1', ads: [{ id: 'blank' }, { id: 'seen', figures: seen }] }] },
      ],
      rules: {
        refresh_tired_ad: {
          when: {
            v: 1,
            root: { op: 'lt', left: { var: 'vars.recentRate' }, right: { var: 'vars.beforeRate' } },
          },
        },
      },
    });
    const answer = findingsOf(input, 'refresh_tired_ad');
    expect(answer.refused.map(place)).toEqual(['refresh_tired_ad blank']);
    expect(answer.findings.map((f) => f.subjectId)).toEqual(['seen']);
  });

  it.each([
    ['stop_waste', ['g1', 'g2']],
    ['keep_course', ['acc']],
    ['refresh_tired_ad', ['g1-a1', 'g1-a2', 'g2-a1', 'g2-a2']],
    ['notify_anomaly', ['spend', 'clicks', 'leads', 'costPerClick']],
  ] as const)('a parameter that the signal of %s does not know is not dropped', (key, ids) => {
    const day = '2026-06-11';
    const params = { nobody: 1 };
    const answer = findingsOf(dayInput({ ...twoGroups, day, rules: { [key]: { params } } }), key);
    expect(answer.findings).toEqual([]);
    expect(answer.refused.map((r) => [r.subjectId, r.outcome])).toEqual(
      ids.map((id) => [id, 'bad_input']),
    );
  });

  it('a defect is thrown, not turned into a decision', () => {
    const input = dayInput();
    expect(() => findingsOf({ ...input, minorPerUsdCent: 'x' }, 'stop_waste')).toThrow(RangeError);
  });
});

function row(day: string) {
  return {
    day,
    spendMinor: 0,
    impressions: 0,
    clicks: 0,
    leads: 0,
    customers: 0,
    valueMinor: 0,
  };
}

describe('what is not judged', () => {
  it(attackCase('A-17').title, () => {
    const input = dayInput({ account: { resultsMeasured: false }, ...twoGroups });
    for (const key of ['stop_waste', 'stop_wasteful_keywords'] as const) {
      const answer = findingsOf(input, key);
      expect(answer.findings).toEqual([]);
      expect(answer.refused.map(place)).toEqual([`${key} acc`]);
      expect(answer.refused[0]).toMatchObject({ outcome: 'results_not_measured', alarm: null });
    }
  });

  it('a campaign for visits, with the note on a Monday only', () => {
    const campaigns = [{ id: 'c1', countsLeads: false }];
    const monday = dayInput({ day: '2026-06-01', campaigns });
    expect(findingsOf(monday, 'stop_waste').refused[0]?.alarm).toBe('rule_note');
    expect(findingsOf(dayInput({ campaigns }), 'stop_waste').refused[0]?.alarm).toBeNull();
    expect(findingsOf(monday, 'move_budget')).toMatchObject({
      findings: [],
      refused: [{ outcome: 'results_not_measured' }],
    });
  });

  it('a rule that is off, and everything when the rules are off', () => {
    const off = dayInput({ rules: { stop_waste: { enabled: false } } });
    expect(findingsOf(off, 'stop_waste')).toEqual({ findings: [], refused: [] });
    const input = dayInput();
    expect(findings({ ...input, rules: { ...input.rules, on: false } })).toEqual([]);
  });

  it('search words and the move between platforms', () => {
    const input = dayInput({ rules: { move_between_platforms: { enabled: true } } });
    for (const key of ['block_wasteful_terms', 'move_between_platforms'] as const) {
      expect(findingsOf(input, key)).toEqual({ findings: [], refused: [] });
    }
  });

  it('a limit of 0 is never under', () => {
    for (const spendMinor of [0, 5]) {
      const input = dayInput({
        day: '2026-06-11',
        account: {
          limitMinor: 0,
          figures: [{ from: '2026-06-01', to: '2026-06-10', spendMinor }],
        },
      });
      const [found] = findingsOf(input, 'keep_course').findings;
      expect(found?.vars.state).toBe(spendMinor === 0 ? 'on_course' : 'over');
    }
  });

  it('one lead after 14 days of none is no finding', () => {
    const input = dayInput({
      account: {
        since: '2026-05-18',
        figures: [{ from: '2026-06-01', to: '2026-06-01', leads: 1 }],
      },
    });
    const given = findingsOf(input, 'notify_anomaly').findings.map((f) => f.subjectId);
    expect(given).toEqual(['spend', 'clicks', 'costPerClick']);
  });

  it.each([
    [4.1, ['high']],
    [4.099999, []],
  ])('%d leads against a median of 1.1', (leads, states) => {
    const input = dayInput({
      account: {
        since: '2026-05-18',
        figures: [
          { from: '2026-05-18', to: '2026-05-31', leads: 1.1 },
          { from: '2026-06-01', to: '2026-06-01', leads },
        ],
      },
    });
    const given = findingsOf(input, 'notify_anomaly').findings;
    expect(given.filter((f) => f.subjectId === 'leads').map((f) => f.vars.state)).toEqual(states);
  });

  it('gives equal bytes for campaigns, what is in them and rows in another order', () => {
    const turn = <T extends { days: readonly unknown[] }>(list: readonly T[]) =>
      list.map((object) => ({ ...object, days: [...object.days].reverse() })).reverse();
    for (const c of dayCases()) {
      const turned = structuredClone(c.input);
      turned.campaigns = turn(turned.campaigns).map((campaign) => ({
        ...campaign,
        groups: turn(campaign.groups).map((group) => ({
          ...group,
          ads: turn(group.ads),
          keywords: turn(group.keywords),
        })),
      }));
      turned.account.days = [...turned.account.days].reverse();
      turned.readDays = [...turned.readDays].reverse();
      expect(JSON.stringify(all(turned)), c.id).toBe(JSON.stringify(all(c.input)));
    }
  });
});

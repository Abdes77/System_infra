// The pauses of a day (Q41.1317): every day case, the attacks on the last running ad, and many trees
// in which everything is wasteful.
import { describe, expect, it } from 'vitest';
import type {
  DayAd,
  DayCampaign,
  DayDecision,
  DayGroup,
  DayInput,
  DayKeyword,
  Finding,
} from '../../../src/advertising/policies/day.ts';
import { findingsOf } from '../../../src/advertising/policies/findings.ts';
import { planPauses } from '../../../src/advertising/policies/pause.ts';
import { judgeable } from '../../../src/advertising/policies/series.ts';
import { attackCase } from './cases/cases.ts';
import { type CampaignPatch, type DayPatch, dayCases, dayInput } from './cases/days.ts';

const spent = (spendMinor: number) => [
  { from: '2026-05-12', to: '2026-05-14', spendMinor, clicks: 30 },
];
/** The day as it is decided: the findings of the two rules, then the pauses. */
const decide = (input: DayInput): DayDecision[] =>
  planPauses(input, [
    ...findingsOf(input, 'stop_waste').findings,
    ...findingsOf(input, 'stop_wasteful_keywords').findings,
  ]);
const run = (campaign: CampaignPatch, patch: DayPatch = {}) =>
  decide(dayInput({ ...patch, campaigns: [campaign] }));
const short = (decisions: readonly DayDecision[]) =>
  decisions.map((d) => `${d.subjectId} ${d.outcome} ${d.alarm ?? '-'}`);

describe('every day case of the pauses', () => {
  const list = dayCases('TADPS08a');
  it('there are some', () => expect(list.length).toBeGreaterThan(10));
  it.each(list.map((c) => [c.id, c.title, c] as const))('%s %s', (_, __, c) => {
    const given = planPauses(c.input, c.expect.findings as Finding[]);
    const read = given.map((decision, i) => {
      if (c.expect.decisions[i]?.figures) return decision;
      const { figures: _figures, ...rest } = decision;
      return rest;
    });
    expect(read).toMatchObject(c.expect.decisions);
    expect(given).toHaveLength(c.expect.decisions.length);
  });
});

describe('the last running ad', () => {
  it(attackCase('A-21').title, () => {
    const groups = [
      { id: 'g1', figures: spent(15_000) },
      { id: 'g2', figures: spent(20_000) },
    ];
    expect(short(run({ id: 'c1', groups }))).toEqual(['g2 change -', 'g1 last_ad rule_last_ad']);
    expect(run({ id: 'c1', groups })[1]?.proposal).toBeNull();
  });

  it(attackCase('A-22').title, () => {
    const decisions = run({
      id: 'c1',
      groups: [
        { id: 'g1', figures: spent(15_000) },
        { id: 'g2', ads: [{ id: 'no', rejected: true }] },
      ],
    });
    expect(short(decisions)).toEqual(['g1 last_ad rule_last_ad']);
  });

  it(attackCase('A-23').title, () => {
    const decisions = run(
      {
        id: 'c1',
        groups: [
          { id: 'a', ads: [{ id: 'ad' }], keywords: [{ id: 'word', figures: spent(45_000) }] },
          { id: 'b', ads: [], keywords: [{ id: 'other' }] },
        ],
      },
      { rules: { stop_waste: { enabled: false } } },
    );
    expect(short(decisions)).toEqual(['word last_ad rule_last_ad']);
  });

  it('two keywords, each allowed alone, never leave a group without one', () => {
    const decisions = run({
      id: 'c1',
      groups: [
        {
          id: 'g1',
          figures: [],
          keywords: [
            { id: 'k1', figures: spent(15_000) },
            { id: 'k2', figures: spent(20_000) },
          ],
        },
      ],
    });
    expect(short(decisions)).toEqual(['k2 change -', 'k1 last_ad rule_last_ad']);
  });

  it('a group is paused and the keyword of the other one stays', () => {
    const decisions = run({
      id: 'c1',
      groups: [
        { id: 'g1', figures: spent(15_000), keywords: [{ id: 'k1' }] },
        { id: 'g2', figures: [], keywords: [{ id: 'k2', figures: spent(45_000) }] },
      ],
    });
    expect(short(decisions)).toEqual(['g1 change -', 'k2 last_ad rule_last_ad']);
  });

  it('a finding that does not hold, and one of no object of the day, lead to nothing', () => {
    const input = dayInput();
    const finding: Finding = {
      policyKey: 'stop_waste',
      subjectId: 'c1-g1',
      campaignId: 'c1',
      groupId: 'c1-g1',
      holds: false,
      vars: { probability: 0.01 },
    };
    const gone = { ...finding, holds: true, subjectId: 'x', groupId: 'x' };
    expect(planPauses(input, [finding, gone])).toEqual([]);
  });

  it('says what it was decided on, numbers at 6 decimals', () => {
    const input = dayInput();
    const [row] = planPauses(input, [
      {
        policyKey: 'stop_waste',
        subjectId: 'c1-g1',
        campaignId: 'c1',
        groupId: 'c1-g1',
        holds: true,
        vars: { wasteful: true, probability: 0.0123456789, leads: 0 },
      },
    ]);
    expect(row?.figures).toEqual({ probability: 0.012346, leads: 0 });
  });
});

describe('the places and the order of a day', () => {
  const ids = ['1', '2', '3', '4', '5', '6', '7'];
  /** Four wasteful groups in one campaign, seven wasteful keywords in another; each has one that stays. */
  const many = (rules: DayPatch['rules'] = {}) =>
    decide(
      dayInput({
        rules,
        campaigns: [
          {
            id: 'c1',
            groups: [
              ...ids
                .slice(0, 4)
                .map((n) => ({ id: `g${n}`, figures: spent(15_000), keywords: [] })),
              { id: 'stays' },
            ],
          },
          {
            id: 'c2',
            groups: [
              {
                id: 'g9',
                figures: [],
                keywords: [
                  ...ids.map((n) => ({ id: `k${n}`, figures: spent(15_000) })),
                  { id: 'k-stays' },
                ],
              },
            ],
          },
        ],
      }),
    ).map((d) => `${d.subjectId} ${d.outcome}`);

  it('each rule has places of its own: three groups and five keywords', () => {
    const taken = ['g1', 'g2', 'g3', 'k1', 'k2', 'k3', 'k4', 'k5'];
    expect(many()).toEqual(taken.map((id) => `${id} change`));
  });

  it('the places of a tenant hold, each for its own rule', () => {
    const rules = {
      stop_waste: { params: { maxPerDay: 1 } },
      stop_wasteful_keywords: { params: { maxPerDay: 2 } },
    };
    expect(many(rules)).toEqual(['g1 change', 'k1 change', 'k2 change']);
  });

  it('what is not paused stands last, by rule and id, whatever is more certain', () => {
    const only = (id: string, spendMinor: number): CampaignPatch => ({
      id: `c-${id}`,
      groups: [
        { id, figures: spent(spendMinor), keywords: [{ id: `${id}-k`, figures: spent(45_000) }] },
      ],
    });
    const input = dayInput({ campaigns: [only('g2', 20_000), only('g1', 15_000)] });
    expect(short(decide(input))).toEqual(
      ['g1', 'g2', 'g1-k', 'g2-k'].map((id) => `${id} last_ad rule_last_ad`),
    );
  });
});

/** A fixed stream of numbers: the trees are the same at each run. */
function stream(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

function tree(random: () => number): DayCampaign[] {
  const list = <T>(most: number, make: (n: number) => T): T[] =>
    Array.from({ length: Math.floor(random() * (most + 1)) }, (_, n) => make(n));
  const often = () => random() < 0.85;
  const object = (id: string) => ({
    id,
    ours: often(),
    active: often(),
    since: '2026-01-01',
    openChange: !often(),
    days: [],
  });
  return list(3, (c): DayCampaign => {
    const id = `c${c}`;
    const groups = list(5, (g): DayGroup => {
      const group = `${id}g${g}`;
      const ads = list(2, (a): DayAd => {
        return { ...object(`${group}a${a}`), rejected: !often(), plan: null };
      });
      const keywords = list(4, (k): DayKeyword => ({ ...object(`${group}k${k}`), text: 'w' }));
      return { ...object(group), ads, keywords };
    });
    return {
      ...object(id),
      search: often(),
      dailyMinor: 1000,
      smallestMinor: 100,
      targetMinor: null,
      countsLeads: true,
      pausedByCourse: false,
      startWaits: false,
      blockedTerms: 0,
      groups,
    };
  });
}

/** Said again here, so that the test does not ask the code whether the code is right. */
const shows = (campaign: DayCampaign): boolean =>
  campaign.groups
    .filter((group) => group.active)
    .filter((group) => group.ads.filter((ad) => ad.active && !ad.rejected).length > 0)
    .filter((group) => !campaign.search || group.keywords.filter((k) => k.active).length > 0)
    .length > 0;

const objects = (input: DayInput) =>
  input.campaigns.flatMap((c) => c.groups.flatMap((g) => [g, ...g.keywords]));

/** Every group and keyword a rule may judge is wasteful. */
function wasteful(input: DayInput, random: () => number): Finding[] {
  const of = (policyKey: Finding['policyKey'], level: 'ad_group' | 'keyword') =>
    judgeable(input, level, 7).map(({ object, campaign, group }) => ({
      policyKey,
      subjectId: object.id,
      campaignId: campaign.id,
      groupId: group?.id ?? null,
      holds: true,
      vars: { probability: Math.floor(random() * 5) / 100 },
    }));
  return [...of('stop_waste', 'ad_group'), ...of('stop_wasteful_keywords', 'keyword')];
}

function pause(input: DayInput, id: string): void {
  const object = objects(input).find((o) => o.id === id);
  if (object) object.active = false;
}

describe('2,000 trees in which everything is wasteful', () => {
  it('never take the last thing a campaign can show, on the first day or after', () => {
    const random = stream(41_1317);
    const base = dayInput();
    const seen = { change: 0, last_ad: 0, later: 0 };
    for (let n = 0; n < 2000; n += 1) {
      const input: DayInput = { ...base, campaigns: tree(random) };
      const showing = input.campaigns.filter(shows).map((c) => c.id);
      for (let day = 0; day < 3; day += 1) {
        const decisions = planPauses(input, wasteful(input, random));
        const changes = decisions.filter((d) => d.outcome === 'change');
        expect(changes.filter((d) => d.policyKey === 'stop_waste').length).toBeLessThanOrEqual(3);
        expect(changes.length).toBeLessThanOrEqual(8);
        for (const { proposal } of changes) {
          if (proposal?.do === 'pause') pause(input, proposal.objectId);
        }
        seen.change += changes.length;
        seen.later += day > 0 ? changes.length : 0;
        expect(
          input.campaigns.filter(shows).map((c) => c.id),
          `tree ${n}`,
        ).toEqual(showing);
        // What was kept would have left its campaign with nothing to show.
        for (const kept of decisions.filter((d) => d.outcome === 'last_ad')) {
          const after = structuredClone(input);
          pause(after, kept.subjectId);
          const own = after.campaigns.find((c) =>
            c.groups.some((g) => [g, ...g.keywords].some((o) => o.id === kept.subjectId)),
          );
          expect(own && shows(own), `tree ${n}, ${kept.subjectId}`).toBe(false);
          seen.last_ad += 1;
        }
      }
    }
    expect(seen.change).toBeGreaterThan(1000);
    expect(seen.last_ad).toBeGreaterThan(1000);
    expect(seen.later).toBeGreaterThan(100);
  });
});

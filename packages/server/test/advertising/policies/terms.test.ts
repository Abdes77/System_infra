import { describe, expect, it } from 'vitest';
import type { DayDecision, DayInput } from '../../../src/advertising/policies/day.ts';
import { planTerms, termId, wastefulTerms } from '../../../src/advertising/policies/terms.ts';
import { attackCase } from './cases/cases.ts';
import { type CampaignPatch, type DayPatch, dayCases, dayInput } from './cases/days.ts';

type Rows = NonNullable<DayPatch['terms']>['rows'];

/** A Monday with these words. */
const monday = (rows: Rows, patch: DayPatch = {}, brands: string[] = [], complete = true) =>
  dayInput({ day: '2026-06-01', ...patch, terms: { rows, brands, complete } });
const wasted = (...texts: string[]): Rows => texts.map((text) => ({ text, spendMinor: 45_000 }));
const blocked = (decisions: readonly DayDecision[]) =>
  decisions.flatMap((d) => (d.proposal?.do === 'block_term' ? [d.proposal.text] : [])).sort();
const outcomes = (input: DayInput) =>
  planTerms(input).map((d) => `${d.subjectId} ${d.outcome} ${d.alarm ?? '-'}`);

describe('every day case of the words', () => {
  const list = dayCases('TADPS11a');
  it('there are some', () => expect(list.length).toBeGreaterThanOrEqual(12));
  it.each(list.map((c) => [c.id, c.title, c] as const))('%s %s', (_, __, c) => {
    const given = planTerms(c.input);
    const read = given.map((decision, i) => {
      if (c.expect.decisions[i]?.figures) return decision;
      const { figures: _figures, ...rest } = decision;
      return rest;
    });
    expect(read).toMatchObject(c.expect.decisions);
    expect(given).toHaveLength(c.expect.decisions.length);
  });
});

const of = (length: number) => 'x'.repeat(length);

describe('what a word may be', () => {
  it.each([
    ['80 characters', of(80), true],
    ['81 characters', of(81), false],
    ['80 characters that are two units each', '\u{20000}'.repeat(80), true],
    ['10 words', 'a b c d e f g h i j', true],
    ['11 words', 'a b c d e f g h i j k', false],
    ['nothing but spaces', '   ', false],
    ['a tab', 'free\tshoes', false],
    ['a line separator', 'free\u2028shoes', false],
    ['a brand as a word', 'alpen shoes', false],
    ['a brand before a sign', 'alpen-shoes', false],
    ['a brand inside a word', 'alpenglow lamp', true],
    ['a brand of two words', 'the blue river shop', false],
    ['its words apart', 'blue shop river', true],
    ['a brand written with ss', 'strasse shoes', false],
    ['a brand with a space of no width in it', 'al\u200bpen shoes', false],
    ['a sign that turns the direction', 'free \u202eshoes', false],
    ['a brand without its apostrophe', 'annas shoes', false],
    ['a brand with its apostrophe', 'anna\u2019s shoes', false],
    ['a brand with an apostrophe it does not have', "blue river's shop", false],
    ['a brand that holds a soft hyphen', 'nordland shoes', false],
    ['a brand with the Turkish capital i', 'ipek shoes', false],
    ['a brand without its last letter', 'anna shoes', true],
    ['a part of a brand, which would shut the brand out', 'river', false],
    ['signs alone', '!!', false],
  ])('%s', (_, text, taken) => {
    const names = ['Alpen', 'Blue River', 'Straße', '!', "Anna's", 'Nord\u00adland', 'İpek'];
    const input = monday(wasted(text), {}, names);
    expect(planTerms(input)).toHaveLength(taken ? 1 : 0);
  });

  it.each([
    ['Straße', 'strasse'],
    ['İpek', 'ipek'],
    ['free\u200b shoes', 'free shoes'],
  ])('is never the keyword %s in another writing', (keyword, text) => {
    const campaigns = [
      { id: 'c1', groups: [{ id: 'g1', keywords: [{ id: 'k1', text: keyword }] }] },
    ];
    expect(planTerms(monday(wasted(text), { campaigns }))).toEqual([]);
    expect(blocked(planTerms(monday(wasted(text))))).toEqual([text]);
  });

  it('is no part of a keyword of its campaign: the platform shuts out all that holds the word', () => {
    const keywords = [{ id: 'k1', active: false, text: 'Buy Red-Shoes online' }];
    const campaigns = [{ id: 'c1', groups: [{ id: 'g1', keywords }] }];
    const words = wasted('shoes', 'red shoes', 'red online', 'red', 'shoe', 'buy red shoes now');
    expect(blocked(planTerms(monday(words, { campaigns })))).toEqual([
      'buy red shoes now',
      'red online',
      'shoe',
    ]);
  });

  it('is no part of a word of its campaign that brought a lead', () => {
    const campaigns: CampaignPatch[] = [{ id: 'c1' }, { id: 'c2' }];
    const rows: Rows = [
      ...wasted('free shoes', 'free hats'),
      { text: 'Free shoes near me', spendMinor: 100, leads: 0.2 },
      { campaignId: 'c2', text: 'free hats near me', spendMinor: 100, leads: 1 },
    ];
    expect(blocked(planTerms(monday(rows, { campaigns })))).toEqual(['free hats']);
  });

  it('is one word however its accent is written', () => {
    const rows: Rows = [
      { text: 'caf\u00e9 shoes', spendMinor: 22_000 },
      { text: 'CAFE\u0301 shoes', spendMinor: 23_000 },
    ];
    const [only, ...more] = planTerms(monday(rows));
    expect(more).toEqual([]);
    expect(only?.proposal).toEqual({
      do: 'block_term',
      campaignId: 'c1',
      text: 'caf\u00e9 shoes',
    });
    expect(only?.figures).toMatchObject({ spendMinor: 45_000, leads: 0 });
  });

  it('has a lead when one of three rows has 0.2', () => {
    const rows: Rows = [
      ...wasted('free shoes', 'free shoes'),
      { text: 'free shoes', spendMinor: 1, leads: 0.2 },
    ];
    expect(planTerms(monday(rows))).toEqual([]);
    expect(blocked(planTerms(monday(rows.slice(0, 2))))).toEqual(['free shoes']);
  });

  it('is judged in its own campaign: a lead in another one does not save it', () => {
    const campaigns: CampaignPatch[] = [{ id: 'c1' }, { id: 'c2' }];
    const rows: Rows = [
      { text: 'free shoes', spendMinor: 45_000 },
      { campaignId: 'c2', text: 'free shoes', spendMinor: 45_000, leads: 3 },
      { campaignId: 'gone', text: 'free shoes', spendMinor: 45_000 },
    ];
    const input = monday(rows, { campaigns });
    expect(outcomes(input)).toEqual([`${termId('c1', 'free shoes')} change -`]);
  });

  it('is the 200th of its campaign, never the 201st', () => {
    const rows = wasted('free hats', 'free shoes');
    const at = (blockedTerms: number) =>
      planTerms(monday(rows, { campaigns: [{ id: 'c1', blockedTerms }] })).map((d) => d.outcome);
    expect(at(198)).toEqual(['change', 'change']);
    expect(at(199)).toEqual(['change', 'full']);
    expect(at(200)).toEqual(['full']);
  });

  it('is the 201st also when the places of the day are used up', () => {
    const rows: Rows = [
      { text: 'free shoes', spendMinor: 60_000 },
      { campaignId: 'c2', text: 'free hats', spendMinor: 45_000 },
    ];
    const campaigns: CampaignPatch[] = [{ id: 'c1' }, { id: 'c2', blockedTerms: 200 }];
    const rules = { block_wasteful_terms: { params: { maxPerDay: 1 } } };
    expect(outcomes(monday(rows, { campaigns, rules }))).toEqual([
      `${termId('c1', 'free shoes')} change -`,
      'c2 full -',
    ]);
  });

  it('is judged only in a campaign as old as the rule of the tenant asks', () => {
    const at = (since: string) =>
      planTerms(
        monday(wasted('free shoes'), {
          campaigns: [{ id: 'c1', since }],
          rules: { block_wasteful_terms: { params: { minAgeDays: 20 } } },
        }),
      );
    expect(at('2026-05-13')).toEqual([]);
    expect(at('2026-05-12')).toHaveLength(1);
  });

  it('is not blocked when only one of its rows has a line break', () => {
    const rows = wasted('free\nshoes', 'free shoes');
    expect(planTerms(monday(rows))).toEqual([]);
    expect(planTerms(monday([...rows].reverse()))).toEqual([]);
  });
});

describe('when the rule says nothing', () => {
  const rows = wasted('free shoes');

  it('is off, or there are no words', () => {
    const off = { rules: { block_wasteful_terms: { enabled: false } } };
    expect(planTerms(monday(rows, off))).toEqual([]);
    expect(planTerms(monday(rows, off, [], false))).toEqual([]);
    const input = monday(rows);
    expect(planTerms({ ...input, rules: { ...input.rules, on: false } })).toEqual([]);
    expect(planTerms(dayInput())).toEqual([]);
  });

  it('counts no results, or the campaign is for visits: one row for the account', () => {
    const note = ['acc results_not_measured rule_note'];
    expect(outcomes(monday(rows, { account: { resultsMeasured: false } }))).toEqual(note);
    const visits = { campaigns: [{ id: 'c1', countsLeads: false }] };
    expect(outcomes(monday(rows, visits))).toEqual(note);
  });

  it('asks the condition of the tenant, which narrows and never widens', () => {
    const when = (name: string, value: number) => ({
      rules: {
        block_wasteful_terms: {
          when: {
            v: 1 as const,
            root: { op: 'gt' as const, left: { var: `vars.${name}` as const }, right: { value } },
          },
        },
      },
    });
    expect(planTerms(monday(rows, when('clicks', 5)))).toEqual([]);
    const small: Rows = [{ text: 'free shoes', spendMinor: 1999 }];
    expect(planTerms(monday(small, when('spendMinor', 0)))).toEqual([]);
    expect(planTerms(monday(rows, when('spendMinor', 0)))).toHaveLength(1);
    const lead: Rows = [{ text: 'free shoes', spendMinor: 45_000, leads: 0.2 }];
    expect(planTerms(monday(lead, when('spendMinor', 0)))).toEqual([]);
  });
});

describe('the sums that are wasteful', () => {
  const sum = (id: string, spendMinor: number, leads = 0) => ({
    campaignId: 'c1',
    termId: id,
    spendMinor,
    clicks: 3,
    leads,
  });

  it('are named by id, those of one id added up, without a list of words', () => {
    const sums = [sum('b', 45_000), sum('a', 23_000), sum('a', 22_000), sum('c', 45_000, 0.2)];
    expect(wastefulTerms(dayInput(), [...sums, sum('d', 100), sum('e', -1)])).toEqual(['a', 'b']);
    expect(wastefulTerms(dayInput(), [{ ...sum('a', 45_000), campaignId: 'gone' }])).toEqual([]);
  });

  it('are none when the rule is off', () => {
    const off = dayInput({ rules: { block_wasteful_terms: { enabled: false } } });
    expect(wastefulTerms(off, [sum('a', 45_000)])).toEqual([]);
  });
});

describe('attacks', () => {
  /** No byte of the answer holds one of these texts, as written or as compared. */
  const without = (decisions: DayDecision[], texts: string[]) => {
    const bytes = JSON.stringify(decisions);
    for (const text of texts) {
      for (const form of [text, text.toLowerCase(), text.normalize('NFC').toLowerCase()]) {
        expect(bytes).not.toContain(form);
        expect(bytes).not.toContain(JSON.stringify(form).slice(1, -1));
      }
    }
  };

  it(attackCase('A-24').title, () => {
    const bad = ['line\nbreak', 'zero\u0000byte', 'escape\u001b[31m'];
    const given = planTerms(monday(wasted(...bad, 'plain word')));
    expect(blocked(given)).toEqual(['plain word']);
    expect(given).toHaveLength(1);
    without(given, [...bad, 'line break', 'zero', 'escape']);
  });

  it(attackCase('A-25').title, () => {
    const ten = 'a b c d e f g h i j';
    const given = planTerms(monday(wasted(of(80), of(81), ten, `${ten} k`)));
    expect(blocked(given)).toEqual([ten, of(80)]);
    expect(given).toHaveLength(2);
  });

  it(attackCase('A-26').title, () => {
    const texts = ['CAFÉ ÅBO', 'cafe\u0301 a\u030abo', 'priser  café   åbo', 'caféåbo'];
    const given = planTerms(monday(wasted(...texts), {}, ['Café Åbo']));
    expect(blocked(given)).toEqual(['caféåbo']);
  });

  it(attackCase('A-27').title, () => {
    const given = planTerms(monday(wasted('free shoes'), {}, [], false));
    expect(given.map((d) => `${d.outcome} ${d.proposal}`)).toEqual(['list_incomplete null']);
    without(given, ['free shoes']);
  });

  it(attackCase('A-28').title, () => {
    const rows: Rows = [
      { text: 'Free Shoes', spendMinor: 45_000 },
      { text: ' free   shoes', spendMinor: 45_000 },
      { text: 'FREE SHOES', spendMinor: 100, leads: 0.2 },
    ];
    expect(planTerms(monday(rows))).toEqual([]);
  });

  it(attackCase('A-29').title, () => {
    const keywords = [{ id: 'k1' }, { id: 'k2', active: false, text: 'FREE  Shoes' }];
    const campaigns = [{ id: 'c1', groups: [{ id: 'g1', keywords }] }];
    expect(planTerms(monday(wasted('free shoes'), { campaigns }))).toEqual([]);
  });

  it(attackCase('A-30').title, () => {
    const typed = ['anna berg migraine', 'call 0701234567', 'ida has diabetes', 'own name'];
    const rows: Rows = [
      { text: typed[0] as string, spendMinor: 1500 },
      { text: typed[1] as string, spendMinor: 45_000, leads: 1 },
      { text: typed[2] as string, spendMinor: -1 },
      { text: typed[2] as string, spendMinor: 90_000 },
      { text: typed[3] as string, spendMinor: 45_000, clicks: -1 },
      { text: 'free shoes', spendMinor: 45_000 },
    ];
    const given = planTerms(monday(rows));
    expect(blocked(given)).toEqual(['free shoes']);
    expect(given.map((d) => d.outcome)).toEqual(['change', 'bad_input', 'bad_input']);
    expect(given.slice(1).map((d) => d.subjectId)).toEqual(
      [termId('c1', typed[2] as string), termId('c1', typed[3] as string)].sort(),
    );
    without(given, typed);
  });
});

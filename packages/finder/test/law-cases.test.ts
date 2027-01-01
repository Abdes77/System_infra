// @vitest-environment node
// The written cases of the approach guard, checked before the guard exists: they are complete, and
// the second table agrees with each. TLFKS07 holds the guard against both.
import { describe, expect, it } from 'vitest';
import type { ApproachCase, ApproachNo, FinderChannel } from '../src/types.ts';
import { type ApproachAnswer, CASES_LAW, LAW_CASES } from './law.cases.ts';
import { generateApproachCases, referenceAnswer } from './law.reference.ts';

const SEED = 39107;
const COUNT = 100_000;

const NOES: ApproachNo[] = [
  'said_no',
  'country_unknown',
  'country_closed',
  'legal_form',
  'address_kind',
  'no_evidence',
];
/** The open rows of design 6.1 and 6.2: channel, country, forms. */
const OPEN = [
  'call FI legal_person',
  'call FR legal_person',
  'call NO legal_person',
  'call SE legal_person',
  'email CA legal_person sole_trader unknown',
  'email FI legal_person',
  'email FR legal_person',
  'email GB legal_person',
  'email IE legal_person',
  'email NO legal_person',
  'email SE legal_person',
  'email US legal_person sole_trader unknown',
];
/** The same, one line per form. */
const OPEN_FORMS = OPEN.flatMap((line) => {
  const [channel, country, ...forms] = line.split(' ');
  return forms.map((form) => `${channel} ${country} ${form}`);
}).sort();

type Answered = { case: ApproachCase; answer: ApproachAnswer };

/** How often each answer occurs. */
function countsOf(all: Answered[]): Record<string, number> {
  const counts: Record<string, number> = { allowed: 0 };
  for (const no of NOES) counts[no] = 0;
  for (const { answer } of all) {
    const key = answer.ok ? 'allowed' : answer.because;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Channel, country and form of every allowed case with one country. */
const allowedAlone = (all: Answered[]): string[] => [
  ...new Set(
    all
      .filter((one) => one.answer.ok && one.case.countries.length === 1)
      .map((one) => `${one.case.channel} ${one.case.countries[0]} ${one.case.legalForm}`),
  ),
];

describe('CASES_LAW', () => {
  it('opens exactly the rows of the design', () => {
    const open = CASES_LAW.filter((row) => row.open);
    expect(open.map((row) => [row.channel, row.country, ...row.forms].join(' ')).sort()).toEqual(
      OPEN,
    );
  });

  it('has closed rows that list forms, one row per country and channel, official sources', () => {
    const closed = CASES_LAW.filter((row) => !row.open);
    expect(closed.map((row) => `${row.channel} ${row.country}`).sort()).toEqual([
      'call GB',
      'call US',
      'email DE',
    ]);
    expect(closed.every((row) => row.forms.length > 0)).toBe(true);
    const keys = CASES_LAW.map((row) => `${row.channel} ${row.country}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const row of CASES_LAW) expect(row.sources.map((s) => s.how)).toEqual(['official']);
  });
});

describe('LAW_CASES', () => {
  const answered = LAW_CASES.map((one) => ({ case: one.case, answer: one.expect }));

  it('are at least 120, each with a name of its own', () => {
    expect(LAW_CASES.length).toBeGreaterThanOrEqual(120);
    const names = LAW_CASES.map((one) => one.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    // Without the few that ask the same under two headings there are still enough.
    const different = new Set(LAW_CASES.map((one) => JSON.stringify(one.case)));
    expect(different.size).toBeGreaterThanOrEqual(120);
  });

  it('hold every refusal of the rule for letters, and those of a call', () => {
    const noesOf = (channel: FinderChannel) =>
      NOES.filter((no) => {
        const of = answered.filter((one) => one.case.channel === channel);
        return (countsOf(of)[no] ?? 0) > 0;
      });
    expect(noesOf('email')).toEqual(NOES);
    expect(noesOf('call')).toEqual(NOES.slice(0, 4));
    expect(Object.keys(countsOf(answered)).sort()).toEqual(['allowed', ...NOES].sort());
  });

  it('allow every open row with every form it lists, and no other', () => {
    expect(allowedAlone(answered).sort()).toEqual(OPEN_FORMS);
  });

  it.each(LAW_CASES)('$name', (one) => {
    expect(referenceAnswer(one.case)).toEqual(one.expect);
  });
});

describe('generateApproachCases', () => {
  const answered = generateApproachCases(SEED, COUNT).map((one) => ({
    case: one,
    answer: referenceAnswer(one),
  }));
  const counts = countsOf(answered);

  it(`allows a fifth and holds every refusal (seed ${SEED}, ${COUNT} cases)`, () => {
    console.log(`seed ${SEED}, ${COUNT} cases: ${JSON.stringify(counts)}`);
    expect(answered).toHaveLength(COUNT);
    expect(counts.allowed).toBeGreaterThanOrEqual(COUNT / 5);
    for (const no of NOES) expect(counts[no], no).toBeGreaterThan(0);
    expect(Object.keys(counts)).toHaveLength(NOES.length + 1);
  });

  it('reaches every open row with every form, and the edge of 30 days', () => {
    expect(allowedAlone(answered).sort()).toEqual(OPEN_FORMS);
    const ages = new Set<number>();
    for (const { case: one, answer } of answered) {
      if (!answer.ok || one.channel !== 'email' || !one.evidence) continue;
      ages.add((Date.parse(one.today) - Date.parse(one.evidence.seenOn)) / 86_400_000);
    }
    expect([...ages].sort((a, b) => a - b)).toEqual(Array.from({ length: 31 }, (_, i) => i));
  });

  it('gives the same cases for the same seed, others for another', () => {
    expect(generateApproachCases(SEED, 50)).toEqual(generateApproachCases(SEED, 50));
    expect(generateApproachCases(SEED, 50)).not.toEqual(generateApproachCases(SEED + 1, 50));
  });
});

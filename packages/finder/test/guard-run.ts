// Registers the tests of the approach guard: the written cases, 100,000 generated ones against the
// second table (KLF2, pure half), what the table alone decides, and values that are not of their
// type. `guard.test.ts` (happy-dom) and `guard.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import type { ApproachCase, ApproachNo, Duty, LawRow, LawTable } from '../src/index.ts';
import { LAW, lawRowOf, mayApproach } from '../src/index.ts';
import { type ApproachAnswer, CASES_LAW, LAW_CASES } from './law.cases.ts';
import { generateApproachCases, referenceAnswer } from './law.reference.ts';

const SEED = 39107;
const COUNT = 100_000;
const FOUR: Duty[] = ['who', 'postal_address', 'where_found', 'stop_link'];
const FIVE: Duty[] = [...FOUR, 'is_advertising'];

const LETTER: ApproachCase = {
  channel: 'email',
  countries: ['SE'],
  legalForm: 'legal_person',
  address: { kind: 'general', domainIsSite: true },
  evidence: { url: 'https://firm.example/about', seenOn: '2026-06-10' },
  siteSaysNo: false,
  today: '2026-06-15',
};
const rowOf = (change: Partial<LawRow> = {}): LawRow => ({
  country: 'SE',
  channel: 'email',
  open: true,
  forms: ['legal_person'],
  duties: [...FOUR],
  sources: [],
  ...change,
});
const no = (because: ApproachNo): ApproachAnswer => ({ ok: false, because });
/** Neither case nor table can be changed: the guard throws if it tries, and would answer no. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

type Asked = { case: ApproachCase; reference: ApproachAnswer };
const asked = (one: ApproachCase): Asked => ({ case: one, reference: referenceAnswer(one) });
type Judge = (answer: ApproachAnswer, reference: ApproachAnswer) => boolean;

/** The answer of the guard, or what it threw: that too has to be told with its case. */
function answerOf(one: ApproachCase, law: LawTable): ApproachAnswer | { threw: string } {
  try {
    return mayApproach(one, law);
  } catch (error) {
    return { threw: String(error) };
  }
}

/** Asks every case; throws with the first wrong one whole, else gives how often each answer came. */
function countsOf(cases: Asked[], law: LawTable, isRight: Judge): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { case: one, reference } of cases) {
    const answer = answerOf(one, law);
    if ('threw' in answer || !isRight(answer, reference)) {
      throw new Error(`wrong answer: ${JSON.stringify({ case: one, answer, reference }, null, 2)}`);
    }
    const key = answer.ok ? 'allowed' : answer.because;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
const isSame: Judge = (answer, reference) => JSON.stringify(answer) === JSON.stringify(reference);
/** Allowed only what the reference allows, and with every duty it asks for. */
const isNoLooser: Judge = (answer, reference) =>
  !answer.ok || (reference.ok && reference.duties.every((duty) => answer.duties.includes(duty)));
const sumOf = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

export function registerGuardTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('mayApproach, the written cases', () => {
    it.each(LAW_CASES)('$name', (one) => {
      expect(mayApproach(frozen(structuredClone(one.case)), CASES_LAW)).toStrictEqual(one.expect);
    });
  });

  describe(`mayApproach, KLF2 (seed ${SEED}, ${COUNT} cases)`, () => {
    // Made while the tests are collected, so that a test holds the guard's own work only.
    const cases = generateApproachCases(SEED, COUNT).map(asked);
    const print = (table: string, counts: Record<string, number>) =>
      console.log(`${table}, seed ${SEED}, ${COUNT} cases: ${JSON.stringify(counts)}`);

    it('answers as the second table does', () => {
      const counts = countsOf(cases, CASES_LAW, isSame);
      print('CASES_LAW', counts);
      expect(sumOf(counts)).toBe(COUNT);
      expect(Object.keys(counts)).toHaveLength(7);
      expect(counts.allowed).toBeGreaterThanOrEqual(COUNT / 5);
    });

    it('allows nothing under LAW that the second table refuses, and drops no duty', () => {
      const counts = countsOf(cases, LAW, isNoLooser);
      print('LAW', counts);
      expect(sumOf(counts)).toBe(COUNT);
    });

    it('prints a wrong case whole', () => {
      const open = [rowOf({ country: 'DE' })];
      const german = { ...LETTER, countries: ['DE'] };
      const ask = () => countsOf([asked(german)], open, isNoLooser);
      expect(ask).toThrow('"seenOn": "2026-06-10"');
      expect(ask).toThrow('"because": "country_closed"');
      expect(() => countsOf([asked(LETTER)], [], isSame)).toThrow('wrong answer');
      // Allowed in both tables, but without the duty of the United States.
      const american = asked({ ...LETTER, countries: ['US'] });
      expect(() => countsOf([american], [rowOf({ country: 'US' })], isNoLooser)).toThrow('"US"');
    });
  });

  describe('mayApproach, the table decides', () => {
    it('is closed when one of two rows is closed, in either order', () => {
      const [open, closed] = [rowOf(), rowOf({ open: false })];
      expect(mayApproach(LETTER, [open])).toEqual({ ok: true, duties: FOUR });
      for (const law of [
        [open, closed],
        [closed, open],
      ]) {
        expect(lawRowOf('SE', 'email', law)).toBe(closed);
        expect(mayApproach(LETTER, law)).toEqual(no('country_closed'));
      }
    });

    it('takes LAW when no table is given', () => {
      for (const row of LAW) {
        const legalForm = row.forms[0] ?? 'legal_person';
        const one = { ...LETTER, channel: row.channel, countries: [row.country], legalForm };
        expect(mayApproach(one)).toEqual(mayApproach(one, LAW));
        expect(mayApproach(one).ok, `${row.country} ${row.channel}`).toBe(row.open);
      }
      expect(mayApproach({ ...LETTER, countries: ['XX'] })).toEqual(no('country_closed'));
    });

    it.each<[string, Duty[][], Duty[]]>([
      ['no duty in the row: the four hold', [[]], FOUR],
      ['every duty, backwards and twice', [[...FIVE, ...FIVE].reverse()], FIVE],
      ['the first country adds one', [['is_advertising'], []], FIVE],
      ['the second country adds one', [FOUR, ['is_advertising', 'who']], FIVE],
    ])('duties: %s', (_, duties, wanted) => {
      const countries = ['SE', 'FI'].slice(0, duties.length);
      const law = countries.map((country, i) => rowOf({ country, duties: duties[i] ?? [] }));
      const answer = mayApproach({ ...LETTER, countries }, frozen(law));
      expect(answer).toStrictEqual({ ok: true, duties: wanted });
    });

    it('gives a new list each time', () => {
      const law = [rowOf()];
      const first = mayApproach(LETTER, law);
      if (first.ok) first.duties.length = 0;
      expect(first).toEqual({ ok: true, duties: [] });
      expect(mayApproach(LETTER, law)).toEqual({ ok: true, duties: FOUR });
      expect(law).toEqual([rowOf()]);
    });
  });

  describe('mayApproach, anything unexpected closes and nothing throws', () => {
    // As data from JSON or a database could be, whatever the types promise.
    const ask = (one: unknown, law: unknown = [rowOf()]) =>
      mayApproach(one as ApproachCase, law as LawTable);
    const evidence = (change: object) => ({ evidence: { ...LETTER.evidence, ...change } });

    it.each([null, undefined, 1, 'SE', [], {}])('a case that is %j', (one) => {
      expect(ask(one)).toEqual(no('said_no'));
    });

    it.each<[ApproachNo, object]>([
      ['said_no', { siteSaysNo: undefined }],
      ['said_no', { siteSaysNo: null }],
      ['said_no', { siteSaysNo: 'false' }],
      ['country_unknown', { countries: null }],
      ['country_unknown', { countries: undefined }],
      ['country_unknown', { countries: '' }],
      ['country_closed', { countries: 'SE' }],
      ['country_closed', { countries: [null] }],
      ['country_closed', { countries: [['SE']] }],
      // A list with a hole, which `every` alone would step over.
      ['country_closed', { countries: new Array(1) }],
      ['country_closed', { channel: 'sms' }],
      ['country_closed', { channel: undefined }],
      ['legal_form', { legalForm: undefined }],
      ['legal_form', { legalForm: 'person' }],
      ['address_kind', { address: undefined }],
      ['address_kind', { address: { kind: 'general' } }],
      ['address_kind', { address: { kind: 'general', domainIsSite: 'true' } }],
      ['no_evidence', { evidence: undefined }],
      ['no_evidence', evidence({ url: undefined })],
      ['no_evidence', evidence({ url: 1 })],
      ['no_evidence', evidence({ seenOn: undefined })],
      ['no_evidence', evidence({ seenOn: '2026-06-10T00:00:00Z' })],
      ['no_evidence', evidence({ seenOn: ['2026-06-10'] })],
      ['no_evidence', { today: undefined }],
      ['no_evidence', { today: ['2026-06-15'] }],
    ])('%s: %j', (because, change) => {
      expect(ask({ ...LETTER, ...change })).toEqual(no(because));
    });

    it.each<[ApproachNo, string, unknown]>([
      ['country_closed', 'no table', null],
      ['country_closed', 'an empty table', []],
      ['country_closed', 'a row that is null', [null]],
      ['country_closed', '`open` as a text', [{ ...rowOf(), open: 'true' }]],
      ['country_closed', 'no duties', [{ ...rowOf(), duties: undefined }]],
      ['country_closed', 'an unknown duty', [{ ...rowOf(), duties: ['who', 'ask_first'] }]],
      ['legal_form', 'no form', [rowOf({ forms: [] })]],
      ['legal_form', 'forms missing', [{ ...rowOf(), forms: undefined }]],
      ['legal_form', 'forms as one text', [{ ...rowOf(), forms: 'legal_person' }]],
    ])('%s: a table with %s', (because, _, law) => {
      expect(ask(LETTER, law)).toEqual(no(because));
    });

    it('a value that throws when it is read', () => {
      const broken = (name: keyof ApproachCase) =>
        Object.defineProperty({ ...LETTER }, name, {
          get: () => {
            throw new Error('broken');
          },
        });
      expect(ask(broken('siteSaysNo'))).toEqual(no('said_no'));
      expect(ask(broken('countries'))).toEqual(no('country_unknown'));
      expect(ask(broken('channel'))).toEqual(no('country_closed'));
      expect(ask(broken('legalForm'))).toEqual(no('legal_form'));
      expect(ask(broken('address'))).toEqual(no('address_kind'));
      expect(ask(broken('evidence'))).toEqual(no('no_evidence'));
      expect(ask(broken('today'))).toEqual(no('no_evidence'));
    });
  });
}

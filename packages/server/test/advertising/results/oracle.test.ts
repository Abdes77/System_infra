/**
 * The oracle judges the code later, so here it is judged itself: each combination of its facts hits one row, and the
 * sentences of Q41.1710, Q41.1714 and Q41.1717 hold over all of them. Frozen with the oracle.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type DoubtFacts,
  type LeaveFacts,
  type OracleName,
  type OracleTables,
  oracleCombinations,
  oracleDoubt,
  oracleLeaves,
  oraclePlace,
  oracleRow,
  oracleTable,
  type PlaceFacts,
  rowIn,
} from './oracle.ts';

/** Those that break a sentence; a list, so that a failure names the combination. */
function breaking<N extends OracleName>(
  name: N,
  holds: (answer: OracleTables[N]['answer'], facts: OracleTables[N]['facts']) => boolean,
) {
  const bad: string[] = [];
  for (const facts of oracleCombinations(name)) {
    const row = oracleRow(name, facts);
    if (!holds(row.answer, facts)) bad.push(`${row.id} ${JSON.stringify(facts)}`);
  }
  return bad.slice(0, 5);
}

describe.each([
  // The product of the values of each fact, counted by hand.
  { name: 'consent', rows: 25, combinations: 3 * 6 * 3 * 3 * 6 * 3 * 4 * 5 },
  { name: 'place', rows: 51, combinations: 11 * 6 * 3 * 7 },
  { name: 'doubt', rows: 34, combinations: 5 * 3 * 3 * 4 * 8 * 11 },
] as const)('the table $name', ({ name, rows, combinations }) => {
  const table = oracleTable(name);

  it('answers every combination with exactly one row, and uses every row', () => {
    const hit = new Map<string, number>();
    const seen = new Set<string>();
    for (const facts of oracleCombinations(name)) {
      seen.add(JSON.stringify(facts));
      // Throws for none and for two.
      const { id } = oracleRow(name, facts);
      hit.set(id, (hit.get(id) ?? 0) + 1);
    }
    expect(seen.size).toBe(combinations);
    expect([...hit.values()].reduce((a, b) => a + b, 0)).toBe(combinations);
    expect([...hit.keys()].sort()).toEqual(table.rows.map((r) => r.id).sort());
    expect(hit.size).toBe(rows);
  });

  it('has rows that name every fact, only known values, and their reason', () => {
    const facts = Object.keys(table.facts).sort();
    expect(new Set(table.rows.map((r) => r.id)).size).toBe(table.rows.length);
    for (const row of table.rows) {
      expect(Object.keys(row.when).sort(), row.id).toEqual(facts);
      for (const [fact, pattern] of Object.entries(row.when)) {
        const values = Array.isArray(pattern) ? pattern : [pattern];
        expect(values.length, `${row.id} ${fact}`).toBeGreaterThan(0);
        for (const value of values) {
          expect(
            value === 'any' || Object.hasOwn(table.facts[fact] ?? {}, String(value)),
            `${row.id} ${fact} ${value}`,
          ).toBe(true);
        }
      }
      expect(row.why, row.id).toMatch(/Q41\.17\d\d|[Dd]efault \d|^The same/);
    }
    for (const values of Object.values(table.facts)) {
      for (const { means } of Object.values(values)) expect(means).toMatch(/\w.*\.$/);
    }
  });
});

describe('oracle.ts', () => {
  const small = {
    about: '',
    facts: { a: { x: { means: 'x' }, y: { means: 'y' } } },
    rows: [
      { id: '1', when: { a: 'x' }, answer: 1, why: '' },
      { id: '2', when: { a: ['x'] }, answer: 2, why: '' },
    ],
  };

  it('throws for two rows, for none, and for facts that are missing, unknown or too many', () => {
    expect(() => rowIn(small, { a: 'x' })).toThrow('2 rows (1, 2)');
    expect(() => rowIn(small, { a: 'y' })).toThrow('0 rows');
    expect(() => rowIn(small, {})).toThrow('"a" is undefined');
    expect(() => rowIn(small, { a: 'z' })).toThrow('"a" is z');
    expect(() => rowIn(small, { a: 'x', b: 'x' })).toThrow('no fact "b"');
    expect(() => oracleLeaves({} as LeaveFacts)).toThrow('oracle:');
  });

  it('imports nothing but node', () => {
    const text = readFileSync(join(import.meta.dirname, 'oracle.ts'), 'utf8');
    const from = [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(from).toEqual(['node:fs', 'node:path']);
  });
});

describe('may it leave (Q41.1710)', () => {
  // The three sentences on "protected", said a second time in words of their own.
  const protectedPerson = (f: LeaveFacts) =>
    f.country === 'protected' ||
    f.otherCountries === 'protected' ||
    ['protected', 'with_00', 'several'].includes(f.phone) ||
    (f.country === 'none' && (f.firm === 'protected' || f.places !== 'elsewhere'));

  it('lets no hashes leave with unknown: 0 rows, 0 combinations', () => {
    const rows = oracleTable('consent').rows.filter(
      (r) => r.answer.hashes && r.answer.consent !== 'granted',
    );
    expect(rows).toEqual([]);
    expect(breaking('consent', (a, f) => !(a.hashes && f.consent === 'unknown'))).toEqual([]);
  });

  it('never lets a no leave, whoever said it and whatever else was granted', () => {
    expect(
      breaking('consent', (a, f) => {
        const no = f.consent === 'denied' || f.no !== 'none';
        return no === (a.reason === 'denied') && !(no && (a.leaves || a.hashes));
      }),
    ).toEqual([]);
  });

  it('lets granted leave with hashes, wherever the person lives', () => {
    expect(
      breaking(
        'consent',
        (a, f) =>
          f.consent !== 'granted' ||
          f.no !== 'none' ||
          (a.leaves && a.hashes && a.consent === 'granted' && a.reason === null),
      ),
    ).toEqual([]);
  });

  it('lets unknown leave without hashes, only from a person not protected, never to Microsoft', () => {
    expect(
      breaking('consent', (a, f) => {
        if (f.consent !== 'unknown' || f.no !== 'none') return true;
        return protectedPerson(f) || f.platform === 'microsoft'
          ? !a.leaves && !a.hashes && a.consent === null && a.reason === 'consent_missing'
          : a.leaves && !a.hashes && a.consent === 'unknown' && a.reason === null;
      }),
    ).toEqual([]);
  });

  const plain: LeaveFacts = {
    consent: 'unknown',
    no: 'none',
    country: 'none',
    otherCountries: 'none',
    phone: 'none',
    firm: 'not_protected',
    places: 'unknown',
    platform: 'google',
  };
  it.each<[string, Partial<LeaveFacts>, 'ids' | 'hashes' | 'denied' | 'consent_missing']>([
    ['no country anywhere, an American firm', {}, 'consent_missing'],
    ['the same without a campaign', { places: 'none' }, 'consent_missing'],
    ['the same, the campaign ran in Spain too', { places: 'protected' }, 'consent_missing'],
    ['the same, it ran in the US only', { places: 'elsewhere' }, 'ids'],
    [
      'it ran in the US only, a German firm',
      { places: 'elsewhere', firm: 'protected' },
      'consent_missing',
    ],
    [
      'country US, a German number',
      { country: 'not_protected', phone: 'protected' },
      'consent_missing',
    ],
    ['country US, 0049', { country: 'not_protected', phone: 'with_00' }, 'consent_missing'],
    ['country US, a number without +', { country: 'not_protected', phone: 'without_plus' }, 'ids'],
    [
      'country US, a German firm, places unknown',
      { country: 'not_protected', firm: 'protected' },
      'ids',
    ],
    [
      'no country, an American number, places unknown',
      { phone: 'not_protected' },
      'consent_missing',
    ],
    [
      'no country, an older origin from Spain',
      { otherCountries: 'protected', places: 'elsewhere' },
      'consent_missing',
    ],
    [
      'no country, an older origin from the US',
      { otherCountries: 'not_protected' },
      'consent_missing',
    ],
    ['country Spain, granted', { country: 'protected', consent: 'granted' }, 'hashes'],
    [
      'country Spain, granted, Microsoft',
      { country: 'protected', consent: 'granted', platform: 'microsoft' },
      'hashes',
    ],
    ['granted, another lead says no', { consent: 'granted', no: 'other_lead' }, 'denied'],
    [
      'granted, country US, a kept no',
      { consent: 'granted', country: 'not_protected', no: 'kept' },
      'denied',
    ],
    ['the person record says no', { country: 'not_protected', no: 'person' }, 'denied'],
    ['the origin says no, country US', { country: 'not_protected', consent: 'denied' }, 'denied'],
    [
      'country US, unknown, Microsoft',
      { country: 'not_protected', platform: 'microsoft' },
      'consent_missing',
    ],
    ['country US, unknown, LinkedIn', { country: 'not_protected', platform: 'linkedin' }, 'ids'],
  ])('%s', (_, facts, answer) => {
    const a = oracleLeaves({ ...plain, ...facts });
    expect(a.leaves ? (a.hashes ? 'hashes' : 'ids') : a.reason).toBe(answer);
  });

  it('gives concrete values that are what they stand for', () => {
    // The EU's 27, then the 12 of Q41.1710, by hand.
    const listed =
      'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK ' +
      'IS LI NO GB CH AX GF GP MQ RE YT MF';
    const all = listed.split(' ');
    const { facts } = oracleTable('consent');
    const of = (fact: string, value: string) => facts[fact]?.[value]?.examples ?? [];
    expect(of('country', 'protected')).toEqual(all);
    expect(all).toHaveLength(39);
    for (const [fact, value, some] of [
      ['otherCountries', 'protected', true],
      ['otherCountries', 'not_protected', false],
      ['firm', 'protected', true],
      ['firm', 'not_protected', false],
      ['places', 'protected', true],
      ['places', 'elsewhere', false],
    ] as const) {
      const examples = of(fact, value) as string[][];
      expect(examples.length).toBeGreaterThan(0);
      for (const codes of examples) {
        expect(codes.length).toBeGreaterThan(0);
        expect(
          codes.some((c) => all.includes(c)),
          `${fact} ${value} ${codes}`,
        ).toBe(some);
      }
    }
    for (const code of of('country', 'not_protected')) expect(all).not.toContain(code);
    for (const [fact, values] of Object.entries(facts)) {
      if (fact === 'no' || fact === 'platform') continue;
      for (const [value, { examples }] of Object.entries(values)) {
        expect(examples?.length ?? 0, `${fact} ${value}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('to which place (Q41.1709, Q41.1714, Q41.1715)', () => {
  const follows = (f: PlaceFacts) => f.result.startsWith('won_') && f.result !== 'won_alone';

  it("never answers an account that is not the click's, not this tenant's, or not held since the click", () => {
    expect(
      breaking('place', (a, f) =>
        'account' in a
          ? a.account === f.account &&
            (f.account === 'active' || f.account === 'again') &&
            f.hold === 'before'
          : true,
      ),
    ).toEqual([]);
  });

  it('never answers a target that is gone, held by another tenant, not chosen or not ready', () => {
    expect(
      breaking('place', (a, f) =>
        'account' in a
          ? a.target === f.target && (f.target === 'own_kind' || f.target === 'both_kinds')
          : true,
      ),
    ).toEqual([]);
  });

  it('sends whenever nothing stands in the way', () => {
    expect(
      breaking('place', (a, f) => {
        const free =
          (f.account === 'active' || f.account === 'again') &&
          f.hold === 'before' &&
          (f.target === 'own_kind' || f.target === 'both_kinds');
        const held = [
          'qualified_after_won',
          'won_after_erased',
          'won_open',
          'won_open_in_question',
          'won_people_before_24h',
        ].includes(f.result);
        return 'account' in a === (free && !held);
      }),
    ).toEqual([]);
  });

  it('binds a won that follows to its qualified, and a row in question to its first send', () => {
    expect(
      breaking('place', (a, f) => {
        if (!('account' in a)) return true;
        const same = f.result === 'in_question' ? 'first_send' : follows(f) ? 'qualified' : null;
        return a.same_as === same;
      }),
    ).toEqual([]);
  });

  it('ends for a gone account or target only a won that follows or a row in question', () => {
    expect(
      breaking('place', (a, f) => {
        const gone = 'end' in a && (a.reason === 'account_gone' || a.reason === 'target_gone');
        return !gone || follows(f) || f.result === 'in_question';
      }),
    ).toEqual([]);
  });

  it('ends a row in question as unsure, never as skipped, and no other row so', () => {
    expect(
      breaking(
        'place',
        (a, f) => !('end' in a) || (a.end === 'unsure') === (f.result === 'in_question'),
      ),
    ).toEqual([]);
  });

  it('lets only a won wait for the order', () => {
    expect(
      breaking('place', (a, f) => !('waits' in a && a.waits === 'order') || follows(f)),
    ).toEqual([]);
  });

  it('says which rows only complete the table, and why no run hits them', () => {
    const said = oracleTable('place').rows.filter((r) => r.unreachable !== undefined);
    expect(said.map((r) => r.id)).toEqual(['P07', 'P31', 'P32']);
    for (const row of said) expect(row.unreachable, row.id).toMatch(/^[A-Z].{10,}\.$/);
    // Every other row is asked for by TADCS16b: none of them may stay at 0 hits there.
    for (const name of ['consent', 'doubt'] as const) {
      expect(oracleTable(name).rows.filter((r) => r.unreachable !== undefined)).toEqual([]);
    }
  });

  const usual: PlaceFacts = {
    result: 'qualified',
    account: 'active',
    hold: 'before',
    target: 'own_kind',
  };
  it.each<[string, Partial<PlaceFacts>, string]>([
    ['the usual one', {}, 'active own_kind'],
    ['connected again', { account: 'again' }, 'again own_kind'],
    [
      'connected again, held only since',
      { account: 'again', hold: 'after' },
      'skipped account_moved',
    ],
    ['closed', { account: 'closed' }, 'waits account'],
    [
      'closed, a won that follows',
      { result: 'won_after_sent', account: 'closed' },
      'skipped account_gone',
    ],
    ['closed, in question', { result: 'in_question', account: 'closed' }, 'unsure account_gone'],
    ['sign in again', { account: 'unusable' }, 'waits account'],
    ['no route now', { hold: 'none' }, 'waits account'],
    ['no account in the origin', { account: 'none' }, 'skipped no_account'],
    ["another tenant's account", { account: 'other_tenant' }, 'skipped no_account'],
    ['a connected Google account, qualified', { target: 'choose' }, 'waits target'],
    ['its won after 23 hours', { result: 'won_people_before_24h' }, 'waits order'],
    ['its won after 25 hours', { result: 'won_people_after_24h' }, 'active own_kind'],
    ['the same, qualified in question', { result: 'won_open_in_question' }, 'waits order'],
    ['that qualified afterwards', { result: 'qualified_after_won' }, 'skipped after_won'],
    [
      'Meta, the dataset of the qualified is gone',
      { result: 'won_after_sent', target: 'gone_both_kinds' },
      'skipped target_gone',
    ],
    [
      'Google, the action for won is gone',
      { result: 'won_after_sent', target: 'gone_own_kind' },
      'waits target',
    ],
    [
      'Meta, gone, the qualified was never sent',
      { result: 'won_after_unsent', target: 'gone_both_kinds' },
      'waits target',
    ],
    [
      'in question, the target is gone',
      { result: 'in_question', target: 'gone_own_kind' },
      'unsure target_gone',
    ],
    ['a dataset of another tenant', { target: 'other_tenant' }, 'waits target'],
  ])('%s', (_, facts, answer) => {
    const a = oraclePlace({ ...usual, ...facts });
    expect(
      'account' in a
        ? `${a.account} ${a.target}`
        : 'waits' in a
          ? `waits ${a.waits}`
          : `${a.end} ${a.reason}`,
    ).toBe(answer);
  });
});

describe('in doubt (Q41.1717)', () => {
  /** What the platform allows, whatever else changed. */
  const platformAllows = (f: DoubtFacts) =>
    f.platform === 'google' ||
    (f.platform === 'microsoft' && f.held === 'click_id') ||
    ((f.platform === 'meta' || f.platform === 'tiktok') && f.since === 'within_40h');

  it('sends again exactly when the platform allows it, the place is the same, and nothing forbids it', () => {
    expect(
      breaking(
        'doubt',
        (a, f) =>
          a.again ===
          (platformAllows(f) &&
            f.attempts < 8 &&
            (f.changed === 'nothing' || f.changed === 'account_again')),
      ),
    ).toEqual([]);
  });

  it('gives each end a cause that is true, and none to a second send', () => {
    expect(
      breaking('doubt', (a, f) => {
        if (a.again) return a.cause === null;
        if (a.cause === 'lost_answer') return f.ended === 'lost' && !platformAllows(f);
        if (a.cause === 'killed') return f.ended === 'kill' && !platformAllows(f);
        if (a.cause === 'unknown_answer')
          return ['transient', 'billing'].includes(f.ended) && !platformAllows(f);
        if (a.cause === 'after_40_hours')
          return ['meta', 'tiktok'].includes(f.platform) && f.since !== 'within_40h';
        if (a.cause === 'attempts') return f.attempts === 8;
        return a.cause === f.changed;
      }),
    ).toEqual([]);
  });

  it('has for every row who decides it, and the rules see no more than they are given', () => {
    const { rows } = oracleTable('doubt');
    const by = (who: string) => rows.filter((r) => r.decidedBy === who);
    expect(by('rules')).toHaveLength(16);
    expect(by('claim')).toHaveLength(18);
    expect(by('rules').length + by('claim').length).toBe(rows.length);
    const seenByRules = [
      'lost_answer',
      'killed',
      'unknown_answer',
      'after_40_hours',
      'other_account',
      'other_target',
    ];
    for (const { id, answer, decidedBy } of rows) {
      if (answer.cause !== null) {
        expect(decidedBy, id).toBe(seenByRules.includes(answer.cause) ? 'rules' : 'claim');
      }
    }
    // Where the rules decide, their answer is that of the platform, the time, the ids and the place alone.
    for (const facts of oracleCombinations('doubt')) {
      const row = oracleRow('doubt', facts);
      if (row.decidedBy !== 'rules') continue;
      const samePlace = facts.changed !== 'other_target' && facts.changed !== 'other_account';
      if (row.answer.again !== (platformAllows(facts) && samePlace)) {
        throw new Error(`${row.id} ${JSON.stringify(facts)}`);
      }
    }
  });

  const first: DoubtFacts = {
    platform: 'google',
    held: 'click_id',
    since: 'within_40h',
    ended: 'lost',
    attempts: 1,
    changed: 'nothing',
  };
  it.each<[string, Partial<DoubtFacts>, string]>([
    ['Google, days later', { since: 'after_40h' }, 'again'],
    ['Google, connected again', { changed: 'account_again' }, 'again'],
    ['Google, the next target', { changed: 'other_target' }, 'other_target'],
    ['Google, the eighth attempt', { attempts: 8 }, 'attempts'],
    ['Meta, down for 12 hours', { platform: 'meta', ended: 'transient', attempts: 4 }, 'again'],
    [
      'Meta, no payment for 2 days',
      { platform: 'meta', ended: 'billing', attempts: 6, since: 'after_40h' },
      'after_40_hours',
    ],
    [
      'TikTok at 40 hours',
      { platform: 'tiktok', held: 'lead_id', since: 'at_40h' },
      'after_40_hours',
    ],
    ['Microsoft with msclkid', { platform: 'microsoft', ended: 'kill' }, 'again'],
    [
      'Microsoft with hashes only',
      { platform: 'microsoft', held: 'hashes', ended: 'kill' },
      'killed',
    ],
    ['LinkedIn, down', { platform: 'linkedin', ended: 'transient' }, 'unknown_answer'],
    [
      'LinkedIn, connected again',
      { platform: 'linkedin', changed: 'account_again' },
      'lost_answer',
    ],
    ['LinkedIn, erased', { platform: 'linkedin', changed: 'erased' }, 'erased'],
  ])('%s', (_, facts, answer) => {
    const a = oracleDoubt({ ...first, ...facts });
    expect(a.again ? 'again' : a.cause).toBe(answer);
  });
});

describe('planted.json', () => {
  const planted: Record<string, Record<string, string>[]> = JSON.parse(
    readFileSync(join(import.meta.dirname, 'planted.json'), 'utf8'),
  );
  // Q41.1729 and `send_untied` (default 25); Q41.1730.
  const NAMES = {
    KAD5:
      'no_claim repeat_after_waiting halve_in_question won_before_qualified refuse_all key_per_try doubt_as_failed ' +
      'doubt_as_sent repeat_linkedin repeat_after_window batch_error_for_all cursor_before_rows overflow_to_horizon ' +
      'epoch_ignored other_target people_not_done send_untied',
    KAD36:
      'ask_consent_at_scan hashes_when_unknown country_unknown_is_free other_account_same_platform hold_not_checked ' +
      'phone_as_click_id no_of_other_lead no_without_platform no_dies_with_lead firm_country_frees shared_target ' +
      'erase_by_sale_only won_by_last_ad',
  };
  /** The counts of the two measurements that must be 0. */
  const COUNTS = {
    KAD5: ['counted_twice', 'lost', 'allowed_not_sent', 'untied'],
    KAD36: [
      'without_consent',
      'hashes_with_unknown',
      'wrong_account',
      'wrong_target',
      'won_elsewhere',
      'erased_person',
      'plain_in_request',
    ],
  };

  it('holds the 29 names of the spec and send_untied, and nothing else', () => {
    expect(Object.keys(planted)).toEqual(['KAD5', 'KAD36']);
    expect(planted.KAD5?.map((p) => p.name)).toEqual(NAMES.KAD5.split(' '));
    expect(planted.KAD36?.map((p) => p.name)).toEqual(NAMES.KAD36.split(' '));
    expect([planted.KAD5?.length, planted.KAD36?.length]).toEqual([16 + 1, 13]);
  });

  it.each(['KAD5', 'KAD36'] as const)('%s: each entry has all members', (kpi) => {
    for (const entry of planted[kpi] ?? []) {
      expect(Object.keys(entry), entry.name).toEqual(['name', 'breaks', 'what', 'file', 'foundBy']);
      expect(entry.breaks, entry.name).toMatch(/\((Q41\.17\d\d|default \d+).*\)\.$/);
      expect(entry.what, entry.name).toMatch(/^[A-Z`].{30,}\.$/);
      expect(entry.file, entry.name).toMatch(/^[a-z-]+\.ts$/);
      expect(COUNTS[kpi], entry.name).toContain(entry.foundBy);
    }
    // Each count finds at least one fault, else nothing proves that it works.
    expect(new Set((planted[kpi] ?? []).map((p) => p.foundBy))).toEqual(new Set(COUNTS[kpi]));
  });
});

// Registers the tests of the law table: what may be open at all, what an open row must carry, that
// a wrong table throws at import, and the two readers. `law.test.ts` (happy-dom) and
// `law.node.test.ts` (node) both call it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Duty, LawRow, LawSource, LawTable, LegalForm } from '../src/index.ts';
import { LAW, lawRowOf, openCountries } from '../src/index.ts';

const EVERY_FORM: LegalForm[] = ['legal_person', 'sole_trader', 'unknown'];
/** The rows of design 6.1 and 6.2 that may be open, with their forms. No other row and no form more. */
const MAY_BE_OPEN: Record<string, LegalForm[]> = {
  'SE email': ['legal_person'],
  'FI email': ['legal_person'],
  'NO email': ['legal_person'],
  'FR email': ['legal_person'],
  'IE email': ['legal_person'],
  'GB email': ['legal_person'],
  'US email': EVERY_FORM,
  'CA email': EVERY_FORM,
  'SE call': ['legal_person'],
  'FI call': ['legal_person'],
  'NO call': ['legal_person'],
  'FR call': ['legal_person'],
};
/** The rows the design names as closed. */
const CLOSED = [
  ...['BE', 'NL', 'DK', 'DE', 'AT', 'ES', 'IT', 'PL'].map((country) => `${country} email`),
  ...['US', 'GB', 'IE', 'DE', 'AT', 'PL', 'CA'].map((country) => `${country} call`),
];
/** The day the sources were read first; a source cannot be older than that reading. */
const FIRST_READ = '2026-12-23';

const nameOf = (row: LawRow) => `${row.country} ${row.channel}`;
const dutiesOf = (country: string): Duty[] => [
  'who',
  'postal_address',
  'where_found',
  'stop_link',
  ...(country === 'US' ? (['is_advertising'] as const) : []),
];
const isDay = (text: string) => {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : Number.NaN;
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === text;
};
const isPage = (page: string) => {
  try {
    return new URL(page).protocol === 'https:';
  } catch {
    return false;
  }
};
const isGood = (source: LawSource) =>
  isPage(source.page) && source.section.trim() !== '' && isDay(source.read);

/** What is wrong with a table; nothing: good. */
function problems(law: LawTable): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const row of law) {
    const name = nameOf(row);
    if (seen.has(name)) found.push(`${name}: twice`);
    seen.add(name);
    if ([...row.duties].sort().join() !== dutiesOf(row.country).sort().join()) {
      found.push(`${name}: duties`);
    }
    if (!row.sources.every(isGood)) found.push(`${name}: a source`);
    if (!row.open) continue;
    const forms = Object.hasOwn(MAY_BE_OPEN, name) ? MAY_BE_OPEN[name] : undefined;
    if (!forms) found.push(`${name}: may not be open`);
    else if (row.forms.length === 0 || !row.forms.every((form) => forms.includes(form))) {
      found.push(`${name}: forms`);
    }
    if (!row.sources.some((source) => source.how === 'official' && isGood(source))) {
      found.push(`${name}: no official source`);
    }
  }
  return found;
}

const official: LawSource = {
  page: 'https://law.example/act',
  section: '19 §',
  read: '2026-12-23',
  how: 'official',
};
const swedish: LawRow = {
  country: 'SE',
  channel: 'email',
  open: true,
  forms: ['legal_person'],
  duties: dutiesOf('SE'),
  sources: [official],
};

export function registerLawTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('LAW', () => {
    it('breaks no rule', () => {
      expect(problems(LAW)).toEqual([]);
    });

    it('has exactly the rows of the design', () => {
      const wanted = [...Object.keys(MAY_BE_OPEN), ...CLOSED].sort();
      expect(LAW.map(nameOf).sort()).toEqual(wanted);
      expect(wanted).toHaveLength(27);
    });

    it('keeps closed what the design closes, for no form', () => {
      for (const row of LAW.filter((row) => CLOSED.includes(nameOf(row)))) {
        expect([nameOf(row), row.open, row.forms]).toEqual([nameOf(row), false, []]);
      }
    });

    it('names no reading before this one', () => {
      const days = LAW.flatMap((row) => row.sources.map((source) => source.read));
      expect(days.filter((day) => day < FIRST_READ)).toEqual([]);
    });
  });

  describe('the rule bites on a made-up table', () => {
    it('accepts a good row', () => {
      expect(problems([swedish])).toEqual([]);
      const copy: LawSource = { ...official, how: 'copy' };
      expect(problems([{ ...swedish, sources: [copy, official] }])).toEqual([]);
      expect(problems([{ ...swedish, open: false, forms: [], sources: [] }])).toEqual([]);
    });

    it.each<[string, Partial<LawRow>, string[]]>([
      ['only a copy', { sources: [{ ...official, how: 'copy' }] }, ['no official source']],
      ['only a search', { sources: [{ ...official, how: 'search' }] }, ['no official source']],
      ['no source', { sources: [] }, ['no official source']],
      [
        'a page without https',
        { sources: [{ ...official, page: 'http://law.example' }] },
        ['a source', 'no official source'],
      ],
      [
        'no section',
        { sources: [{ ...official, section: ' ' }] },
        ['a source', 'no official source'],
      ],
      [
        'a day that does not exist',
        { sources: [{ ...official, read: '2026-02-30' }] },
        ['a source', 'no official source'],
      ],
      ['another form', { forms: ['legal_person', 'unknown'] }, ['forms']],
      ['no form', { forms: [] }, ['forms']],
      ['a missing duty', { duties: ['who', 'where_found', 'stop_link'] }, ['duties']],
      ['a duty twice', { duties: [...dutiesOf('SE'), 'who'] }, ['duties']],
    ])('refuses %s', (_, change, wanted) => {
      const found = problems([{ ...swedish, ...change }]);
      expect(found).toEqual(wanted.map((what) => `SE email: ${what}`));
    });

    it('refuses a row twice, a country that may not be open, and the US without its duty', () => {
      expect(problems([swedish, swedish])).toEqual(['SE email: twice']);
      expect(problems([{ ...swedish, country: 'DE' }])).toEqual(['DE email: may not be open']);
      expect(problems([{ ...swedish, country: 'IE', channel: 'call' }])).toEqual([
        'IE call: may not be open',
      ]);
      expect(problems([{ ...swedish, country: 'US' }])).toEqual(['US email: duties']);
    });
  });

  describe('the check at import', () => {
    const load = async (table: unknown) => {
      vi.resetModules();
      vi.doMock('../src/data/law.json', () => ({ default: table }));
      return (await import('../src/law.ts')).LAW;
    };
    afterEach(() => {
      vi.doUnmock('../src/data/law.json');
      vi.resetModules();
    });

    it('takes a good table', async () => {
      expect(await load([swedish])).toEqual([swedish]);
    });

    it.each<[string, unknown]>([
      ['rows', { rows: [swedish] }],
      ['rows[0]', [null]],
      ['rows[0].country', [{ ...swedish, country: 'se' }]],
      ['rows[0].channel', [{ ...swedish, channel: 'sms' }]],
      ['rows[0].open', [{ ...swedish, open: 'true' }]],
      ['rows[0].forms', [{ ...swedish, forms: undefined }]],
      ['rows[0].forms[1]', [{ ...swedish, forms: ['legal_person', 'person'] }]],
      ['rows[1].duties[0]', [swedish, { ...swedish, duties: ['stop'] }]],
      ['rows[0].sources[0].page', [{ ...swedish, sources: [{ ...official, page: '' }] }]],
      ['rows[0].sources[0].section', [{ ...swedish, sources: [{ ...official, section: 19 }] }]],
      ['rows[0].sources[0].read', [{ ...swedish, sources: [{ ...official, read: '2026-02-30' }] }]],
      ['rows[0].sources[0].read', [{ ...swedish, sources: [{ ...official, read: '23.12.2026' }] }]],
      ['rows[0].sources[0].how', [{ ...swedish, sources: [{ ...official, how: 'heard' }] }]],
    ])('throws at %s', async (at, table) => {
      await expect(load(table)).rejects.toThrow(`law.json: ${at} is not `);
    });
  });

  describe('lawRowOf', () => {
    it('finds the row of country and channel', () => {
      expect(lawRowOf('SE', 'email')?.open).toBe(true);
      expect(lawRowOf('GB', 'email')?.open).toBe(true);
      expect(lawRowOf('GB', 'call')?.open).toBe(false);
    });

    it('has no row for any other country', () => {
      for (const country of ['CH', 'se', '', 'toString']) {
        expect(lawRowOf(country, 'email')).toBeNull();
      }
      expect(lawRowOf('ES', 'call')).toBeNull();
    });

    it('returns a closed row when several match, in either order', () => {
      const closed: LawRow = { ...swedish, open: false, forms: [] };
      expect(lawRowOf('SE', 'email', [swedish, closed])).toBe(closed);
      expect(lawRowOf('SE', 'email', [closed, swedish])).toBe(closed);
      expect(openCountries(['email'], [swedish, closed])).toEqual([]);
    });
  });

  describe('openCountries', () => {
    it('is open for at least one channel, sorted, each once', () => {
      expect(openCountries(['email'])).toEqual(['CA', 'FI', 'FR', 'GB', 'IE', 'NO', 'SE', 'US']);
      expect(openCountries(['call'])).toEqual(['FI', 'FR', 'NO', 'SE']);
      expect(openCountries(['call', 'email'])).toEqual(openCountries(['email']));
      expect(openCountries([])).toEqual([]);
    });

    it('reads the table it is given', () => {
      const call: LawRow = { ...swedish, channel: 'call' };
      const table = [swedish, { ...swedish, country: 'FI' }, call];
      expect(openCountries(['email', 'call'], table)).toEqual(['FI', 'SE']);
      expect(openCountries(['call'], table)).toEqual(['SE']);
      expect(openCountries(['email'], [])).toEqual([]);
    });
  });
}

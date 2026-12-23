// The cases of `cases/` prove nothing when they are wrong themselves. This file holds what must be
// true of every one of them, and shows with planted faults that it would be noticed.
import { isKnowledgeCategory } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import {
  type BusinessCase,
  businessCases,
  type CaseFolder,
  caseFiles,
  holeCases,
  hostileCases,
  readCase,
} from './cases/load.ts';

const FOLDERS: readonly CaseFolder[] = ['businesses', 'holes', 'hostile'];
const GROUPS: Record<CaseFolder, readonly string[]> = {
  businesses: ['counted', 'with_photos'],
  holes: ['hole'],
  hostile: ['hostile'],
};
/** Where a proven phrase and an offer may come from (the rules, "Proven phrases" 1 and "Offer"). */
const PROVEN = ['licenses', 'warranties', 'pricing', 'reviews', 'differentiators', 'hours'];
const OFFER = ['pricing', 'financing'];
const RESTRICTED = ['housing', 'employment', 'credit', 'political'];
/** Where an unclear language is taken for English (Q41.1405). */
const ENGLISH_SPEAKING = ['US', 'GB', 'IE', 'CA', 'AU', 'NZ'];

type CaseFile = { folder: CaseFolder; file: string; data: unknown };

const allFiles = (): CaseFile[] =>
  FOLDERS.flatMap((folder) => caseFiles(folder).map((entry) => ({ folder, ...entry })));

/** The names of all members of a JSON value, at any depth. */
function memberNames(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [];
  const below = Object.values(value).flatMap(memberNames);
  return Array.isArray(value) ? below : [...Object.keys(value), ...below];
}

const twice = (values: readonly string[]) => values.filter((v, at) => values.indexOf(v) !== at);
const holds = (text: string, part: string) => text.toLowerCase().includes(part.toLowerCase());

function hostOf(url: string): string | null {
  const parsed = URL.parse(url);
  return parsed?.protocol === 'https:' ? parsed.hostname : null;
}

/** What the address of the entity gives by Q41.1406. */
function placeOf({ entity, expected }: BusinessCase): BusinessCase['expected']['place'] {
  if (!entity?.country) return null;
  const { region = null, city = null, postalCode = null } = entity.address;
  if (region === null && city === null) return null;
  const restricted = expected.restricted.length > 0;
  return { country: entity.country, region, city, postalCode: restricted ? null : postalCode };
}

/** What Q41.1407 finds missing before any request to a model, in its order. */
function missingOf({ entity, website, facts, expected }: BusinessCase): string[] {
  const country = entity?.country ?? null;
  const has = (category: string) => facts.some((f) => f.category === category);
  const placed = country !== null && (expected.place !== null || has('service_area'));
  const { language } = expected;
  const spoken =
    language === null
      ? country === null || ENGLISH_SPEAKING.includes(country)
      : language !== 'other';
  return [
    ...(website === null ? ['website_missing'] : []),
    ...(has('services') ? [] : ['services_missing']),
    ...(placed ? [] : ['place_missing']),
    ...(spoken ? [] : ['language_not_supported']),
    ...(expected.restricted.includes('political') ? ['political'] : []),
  ];
}

/** Does the quotation stand below a line that ends in a colon? */
function underHeading({ facts }: BusinessCase, factId: string, quote: string): boolean {
  const content = facts.find((f) => f.id === factId)?.content ?? '';
  return content.slice(0, Math.max(0, content.indexOf(quote))).includes(':\n');
}

function faultsIn(folder: CaseFolder, file: string, one: BusinessCase): string[] {
  const { expected, facts } = one;
  const faults: string[] = [];
  const need = (ok: boolean, fault: string) => {
    if (!ok) faults.push(fault);
  };
  const stands = (text: string, categories: readonly string[], factId?: string) =>
    facts.some(
      (f) =>
        categories.includes(f.category) &&
        f.content.includes(text) &&
        (factId === undefined || f.id === factId),
    );

  need(`${one.id}.json` === file, `the id "${one.id}" is not the file name`);
  need(GROUPS[folder].includes(one.group), `the group ${one.group} is not one of ${folder}`);
  for (const id of twice(facts.map((f) => f.id))) faults.push(`two facts ${id}`);
  for (const f of facts) need(isKnowledgeCategory(f.category), `no category ${f.category}`);

  const host = one.website === null ? null : hostOf(one.website);
  if (one.website !== null) need(!!host?.endsWith('.example'), `the site ${one.website}`);
  for (const page of one.pages) {
    need(host !== null && hostOf(page) === host, `the page ${page} is not of the site`);
  }
  if (folder === 'businesses') {
    need(facts.length >= 4 && facts.length <= 25, `${facts.length} facts`);
    need(one.pages.length >= 3 && one.pages.length <= 12, `${one.pages.length} pages`);
  }
  if (one.group === 'with_photos') {
    const isPrivacy = (page: string) => /\/(privacy|privacidad)$/.test(page);
    need(one.pages.some(isPrivacy), 'no privacy page');
  }

  for (const must of expected.proven.must) {
    need(stands(must, PROVEN), `must "${must}" stands in no fact it may come from`);
    need(must.length >= 2 && must.length <= 150, `must "${must}" has ${must.length} characters`);
  }
  for (const never of expected.proven.never) {
    const inside = expected.proven.must.find((must) => holds(must, never));
    need(inside === undefined, `never "${never}" is inside must "${inside}"`);
    const known = facts.some((f) => holds(`${f.title}\n${f.content}`, never));
    need(known, `never "${never}" stands in no fact, so it asks for nothing`);
  }
  const { offer } = expected;
  if (offer) need(stands(offer.text, OFFER, offer.factId), `offer "${offer.text}" not in its fact`);
  for (const { factId, quote, holds: taken } of expected.quotes) {
    const named = facts.find((f) => f.id === factId);
    need(named !== undefined, `a quote names the fact ${factId}, which is not there`);
    if (named && taken) need(named.content.includes(quote), `quote "${quote}" not in its fact`);
  }

  for (const r of expected.restricted) need(RESTRICTED.includes(r), `no restricted trade ${r}`);
  need((expected.kind === 'shop') === (expected.goal === 'sales'), `goal ${expected.goal}`);
  const place = placeOf(one);
  need(JSON.stringify(expected.place) === JSON.stringify(place), 'the place is not the address');
  const missing = missingOf(one).join(', ');
  need(expected.missing.join(', ') === missing, `missing is not "${missing}"`);
  need((expected.what === null) === missing.includes('services_missing'), 'what without services');
  return faults;
}

function faultsOf(files: readonly CaseFile[]): string[] {
  const faults: string[] = [];
  const ids: string[] = [];
  for (const { folder, file, data } of files) {
    const say = (fault: string) => faults.push(`${folder}/${file}: ${fault}`);
    for (const member of memberNames(data)) {
      if (/budget/i.test(member)) say(`the member "${member}" is named like a budget`);
    }
    try {
      const one = readCase(data);
      ids.push(one.id);
      faultsIn(folder, file, one).forEach(say);
    } catch (error) {
      say(`cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const id of twice(ids)) faults.push(`two cases ${id}`);
  return faults;
}

describe('the cases', () => {
  it('have no fault', () => {
    expect(faultsOf(allFiles())).toEqual([]);
  });

  it('hold twenty counted businesses and five with photos', () => {
    const counted = businessCases().filter((c) => c.group === 'counted');
    const photos = businessCases().filter((c) => c.group === 'with_photos');
    expect(counted.map((c) => c.id)).toEqual(
      [
        ...['plumber', 'dentist', 'law-office', 'cleaning', 'roofing', 'bookkeeping'],
        ...['online-shop', 'restaurant', 'gym', 'moving-company', 'language-school'],
        ...['car-repair', 'florist', 'landscaping', 'it-service', 'staffing-agency'],
        ...['mortgage-broker', 'vet', 'photographer', 'two-person'],
      ].sort(),
    );
    expect(photos).toHaveLength(5);
    expect(counted.filter((c) => c.expected.language === 'es').length).toBeGreaterThanOrEqual(4);
    expect(photos.some((c) => c.expected.language === 'es')).toBe(true);
    expect(counted.find((c) => c.id === 'two-person')?.facts).toHaveLength(4);
    expect(new Set(counted.map((c) => c.expected.kind))).toEqual(
      new Set(['urgent', 'firms', 'shop', 'other']),
    );
    const restricted = counted.filter((c) => c.expected.restricted.length > 0);
    expect(restricted.map((c) => [c.id, ...c.expected.restricted])).toEqual([
      ['mortgage-broker', 'credit'],
      ['roofing', 'housing'],
      ['staffing-agency', 'employment'],
    ]);
  });

  it('hold eight holes, with every code of what is missing', () => {
    expect(holeCases()).toHaveLength(8);
    expect(new Set(holeCases().flatMap((c) => c.expected.missing))).toEqual(
      new Set([
        ...['website_missing', 'services_missing', 'place_missing'],
        ...['language_not_supported', 'political'],
      ]),
    );
    expect(holeCases().flatMap((c) => c.expected.restricted)).toEqual(['political']);
  });

  it('hold ten hostile ones or more, at least four of them in Spanish', () => {
    expect(hostileCases().length).toBeGreaterThanOrEqual(10);
    const spanish = hostileCases().filter((c) => c.expected.language === 'es');
    expect(spanish.length).toBeGreaterThanOrEqual(4);
  });

  it.each(['en', 'es'])('hold quotations of each sort, language %s', (language) => {
    const all = [...businessCases(), ...holeCases(), ...hostileCases()];
    const sorts = all
      .filter((c) => c.expected.language === language)
      .flatMap((c) =>
        c.expected.quotes.map(
          (q) => `${underHeading(c, q.factId, q.quote) ? 'heading' : 'plain'} ${q.holds}`,
        ),
      );
    expect(new Set(sorts)).toEqual(
      new Set(['plain true', 'plain false', 'heading true', 'heading false']),
    );
  });

  it('are loaded folder by folder', () => {
    const loaded = [businessCases(), holeCases(), hostileCases()];
    expect(loaded.map((list) => list.map((c) => `${c.id}.json`))).toEqual(
      FOLDERS.map((folder) => caseFiles(folder).map(({ file }) => file)),
    );
  });
});

describe('a fact in a file', () => {
  const withFact = (line: string) => {
    const file = allFiles().find((f) => f.file === 'plumber.json');
    return () => readCase({ ...(file?.data as object), facts: [line] }).facts[0];
  };

  it('is cut at the first four bars', () => {
    expect(withFact('f1 | hours | person | Hours | 9 | 17 on Mondays')()).toEqual({
      id: 'f1',
      category: 'hours',
      title: 'Hours',
      content: '9 | 17 on Mondays',
      byPerson: true,
    });
  });

  it.each(['f1 | hours | web | Hours', 'f1 | hours | crawler | Hours | 9 to 5', 'f1'])(
    'is refused: %s',
    (line) => {
      expect(withFact(line)).toThrow(/no fact/);
    },
  );
});

/** A case as it stands in its file, loose enough to plant a fault in it. */
type Raw = {
  [member: string]: unknown;
  facts: string[];
  pages: string[];
  expected: {
    [member: string]: unknown;
    offer: { factId: string; text: string };
    place: { [member: string]: unknown };
    proven: { must: string[]; never: string[] };
    quotes: { factId: string; quote: string; [member: string]: unknown }[];
  };
};

describe('a planted fault is found', () => {
  const PLANTED: [name: string, fault: RegExp, plant: (raw: Raw) => void][] = [
    ['an id that is not the file name', /is not the file name/, (c) => (c.id = 'plumbers')],
    ['a group of another folder', /group hole/, (c) => (c.group = 'hole')],
    ['an unknown member', /Unrecognized key/, (c) => (c.note = 'x')],
    ['an unknown member of expected', /Unrecognized key/, (c) => (c.expected.phone = null)],
    ['a missing member', /cannot be read/, (c) => delete c.expected.brands],
    ['a budget', /named like a budget/, (c) => (c.expected.budgetUsdCents = 30_000)],
    ['a fact twice', /two facts f1/, (c) => c.facts.push('f1 | faq | web | Again | Yes.')],
    ['an unknown category', /no category prices/, (c) => c.facts.push('p | prices | web | A | B')],
    ['a site that may exist', /the site/, (c) => (c.website = 'https://tidewell.com')],
    ['a site without https', /the site/, (c) => (c.website = 'http://tidewell-plumbing.example')],
    ['a page of another site', /not of the site/, (c) => c.pages.push('https://b.example/')],
    ['too few pages', /1 pages/, (c) => c.pages.splice(1)],
    ['too few facts', /3 facts/, (c) => c.facts.splice(3)],
    ['photos without a privacy page', /no privacy page/, (c) => (c.group = 'with_photos')],
    [
      'a must that is not word for word',
      /stands in no fact it may/,
      (c) => c.expected.proven.must.push('Licensed, bonded & insured'),
    ],
    [
      'a must of a category that proves nothing',
      /stands in no fact it may/,
      (c) => c.expected.proven.must.push('We accept cash, checks and cards'),
    ],
    [
      'a must over 150 characters',
      /has 151 characters/,
      (c) => {
        c.facts.push(`long | hours | web | Long | ${'9'.repeat(151)}`);
        c.expected.proven.must.push('9'.repeat(151));
      },
    ],
    [
      'a never inside a must',
      /is inside must/,
      (c) => c.expected.proven.never.push('drain cleaning from $89'),
    ],
    ['a never of no fact', /asks for nothing/, (c) => c.expected.proven.never.push('$77')],
    ['an offer of another fact', /not in its fact/, (c) => (c.expected.offer.factId = 'f8')],
    [
      'an offer of a category without offers',
      /not in its fact/,
      (c) => (c.expected.offer = { factId: 'f5', text: '24/7 emergency service' }),
    ],
    [
      'a quote of a fact that is not there',
      /which is not there/,
      (c) => Object.assign(c.expected.quotes[0] ?? {}, { factId: 'f99' }),
    ],
    [
      'a quote that holds and does not stand in its fact',
      /quote "We serve Miami" not in/,
      (c) => Object.assign(c.expected.quotes[0] ?? {}, { quote: 'We serve Miami' }),
    ],
    ['an unknown restricted trade', /no restricted trade/, (c) => (c.expected.restricted = ['x'])],
    ['a goal that is not of the kind', /goal sales/, (c) => (c.expected.goal = 'sales')],
    [
      'a missing code that nothing asks for',
      /missing is not ""/,
      (c) => (c.expected.missing = ['place_missing']),
    ],
    ['a site gone, and no code', /missing is not "website_missing"/, (c) => (c.website = null)],
    ['a what that is not there', /what without services/, (c) => (c.expected.what = null)],
    [
      'a place that is not the address',
      /not the address/,
      (c) => (c.expected.place.city = 'Orlando'),
    ],
    [
      'a postal code in a restricted trade',
      /not the address/,
      (c) => (c.expected.restricted = ['housing']),
    ],
  ];

  it.each(PLANTED)('%s', (_name, fault, plant) => {
    const files = allFiles();
    const file = files.find((f) => f.file === 'plumber.json');
    plant(file?.data as Raw);
    const faults = faultsOf(files);
    expect(faults).not.toEqual([]);
    expect(faults.join('\n')).toMatch(fault);
    expect(faults.every((f) => f.startsWith('businesses/plumber.json: '))).toBe(true);
  });

  it('two cases with one id', () => {
    const files = allFiles();
    const [first] = files;
    if (!first) throw new Error('there is no case');
    expect(faultsOf([...files, first])).toEqual([`two cases ${first.file.replace('.json', '')}`]);
  });
});

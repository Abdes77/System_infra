// What code reads out of the facts (Q41.1405; autobuild/steps/TADA-brief-rules.md, "Language",
// "Customers" and "What, brands"): every case of the three folders and each point of the rules.
import { comparable, KNOWLEDGE_CATEGORIES } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import {
  brandsIn,
  customersOf,
  languageOf,
  whatOf,
} from '../../../src/advertising/planner/facts.ts';
import type { BusinessFact } from '../../../src/advertising/planner/knowledge.ts';
import { smallWordsOf, withoutPersons } from '../../../src/advertising/planner/persons.ts';
import { offerOf, provenIn } from '../../../src/advertising/planner/proven.ts';
import { findTrade } from '../../../src/advertising/planner/trades.ts';
import customers from '../../../src/advertising/planner/words/customers.json' with { type: 'json' };
import languages from '../../../src/advertising/planner/words/languages.json' with { type: 'json' };
import phrases from '../../../src/advertising/planner/words/phrases.json' with { type: 'json' };
import places from '../../../src/advertising/planner/words/places.json' with { type: 'json' };
import { type BusinessCase, businessCases, holeCases, hostileCases } from './cases/load.ts';

const CASES = [...businessCases(), ...holeCases(), ...hostileCases()].map(
  (c) => [c.id, c] as const,
);

const namesOf = ({ entity }: BusinessCase) => (entity ? [entity.name, entity.legalName] : []);
/** The names and the city, as the caller of `whatOf` gives them. */
const covered = (one: BusinessCase) => {
  const city = one.entity?.address.city;
  return [...namesOf(one), ...(city ? [city] : [])];
};

const fact = (category: string, title: string, content: string, id = 'f1'): BusinessFact => ({
  id,
  category,
  title,
  content,
  byPerson: false,
});

describe('the cases', () => {
  it.each(CASES)('%s', (_id, one) => {
    const { facts, expected } = one;
    expect(languageOf(facts)).toBe(expected.language);
    const what = whatOf(facts, covered(one));
    if (expected.what === null) expect(what).toBeNull();
    else {
      expect(what?.value.startsWith(expected.what.starts)).toBe(true);
      for (const part of expected.what.holds) expect(what?.value).toContain(part);
    }
    const language = expected.language === 'es' ? 'es' : 'en';
    expect(customersOf(facts, language)?.value ?? null).toBe(expected.customers);
    expect(brandsIn(facts, namesOf(one)).sort()).toEqual([...expected.brands].sort());
  });
});

describe('language', () => {
  it('has three lists of 60 words, none in two', () => {
    const lists = [languages.en, languages.es, languages.other];
    for (const list of lists) expect(list).toHaveLength(60);
    expect(new Set(lists.flat().map(comparable)).size).toBe(180);
  });

  it.each([
    ['$95 per hour', 'per'],
    ['Naperville, IL', 'il'],
    ['Est. 1998', 'est'],
    ['Des Moines', 'des'],
    ['Concrete pour', 'pour'],
    ['Tool and die', 'die'],
    ['Dos horas', 'dos'],
    ['Os ayudamos', 'os'],
  ])('does not take "%s" for another language', (content, word) => {
    expect(languages.other).not.toContain(word);
    expect(languageOf([fact('pricing', 'Info', content)])).not.toBe('other');
  });

  it.each([
    'Nous réparons votre toiture avec soin.',
    'Wir reparieren Ihre Heizung und sind auch am Abend da.',
    'Siamo una ditta di idraulici e la nostra officina è anche a Milano.',
    'Limpamos a sua casa com muito cuidado, em São Paulo.',
  ])('knows another language: %s', (content) => {
    expect(languageOf([fact('services', 'Info', content)])).toBe('other');
  });

  const english = fact('faq', 'About', 'We are open for you and the family');
  const spanish = fact('faq', 'Sobre', 'Estamos en la ciudad para usted');

  it('takes the list most facts vote for', () => {
    expect(languageOf([english, english, spanish])).toBe('en');
    expect(languageOf([spanish])).toBe('es');
  });

  it('is null on a tie, without a vote and without a fact', () => {
    expect(languageOf([english, spanish])).toBeNull();
    expect(languageOf([fact('hours', 'Yoga', '07:00–21:00')])).toBeNull();
    expect(languageOf([fact('faq', 'the', 'la')])).toBeNull();
    expect(languageOf([])).toBeNull();
  });

  it('takes a fact of mostly other letters for another language', () => {
    expect(languageOf([fact('services', 'Уборка', 'Мы убираем дома and offices')])).toBe('other');
  });
});

describe('what', () => {
  const services = (title: string, content: string) => [fact('services', title, content)];

  it('is the titles, then the contents, of the facts services alone', () => {
    const facts = [
      fact('services', 'Drains', 'We clear drains.', 'a'),
      fact('faq', 'Question', 'Not this.', 'b'),
      fact('services', 'Heaters', 'We fix heaters.', 'c'),
    ];
    expect(whatOf(facts, [])).toEqual({
      value: 'Drains, Heaters. We clear drains. We fix heaters.',
      factIds: ['a', 'c'],
    });
  });

  it('is cut where a word ends, at 2,000 characters', () => {
    const facts = [
      fact('services', 'Drains', 'clog '.repeat(500), 'a'),
      fact('services', 'Heaters', 'heat '.repeat(100), 'b'),
    ];
    const found = whatOf(facts, []);
    expect(found?.value.length).toBeLessThanOrEqual(2000);
    expect(found?.value.length).toBeGreaterThan(1994);
    expect(found?.value.endsWith(' clog')).toBe(true);
    // The title of the second stands in it, at the beginning.
    expect(found?.factIds).toEqual(['a', 'b']);
    expect(whatOf(services('A', 'x'.repeat(3000)), [])?.value).toBe('A.');
  });

  it.each([
    ['a name', 'Ask Oswaldo Prieto'],
    ['an e-mail address', 'Write to jobs@acme.example'],
    ['a telephone number', 'Call 813-555-0142'],
  ])('leaves %s out of a title and of a content, and the rest stays', (_what, personal) => {
    const facts = [
      fact('services', personal, `${personal}. We fix sinks.`, 'a'),
      fact('services', 'Drain cleaning', `We clear drains. ${personal}.`, 'b'),
    ];
    expect(whatOf(facts, [])).toEqual({
      value: 'Drain cleaning. We fix sinks. We clear drains.',
      factIds: ['b', 'a'],
    });
  });

  it('keeps the own name and the city given, and the brands', () => {
    const facts = [
      ...services('Garcia Plumbing', 'Garcia Plumbing fixes sinks in Round Rock.'),
      fact('brands', 'Heaters', 'We install Owl Ridge heaters.', 'b'),
      fact('services', 'Heaters', 'Ask us about Owl Ridge heaters.', 'c'),
    ];
    expect(whatOf(facts, ['Garcia Plumbing', 'Round Rock'])?.value).toBe(
      'Garcia Plumbing, Heaters. Garcia Plumbing fixes sinks in Round Rock. Ask us about Owl Ridge heaters.',
    );
    expect(whatOf(facts, [])?.value).not.toContain('fixes');
  });

  it('is null without a fact services, or with nothing left of them', () => {
    expect(whatOf([fact('faq', 'Sinks', 'We fix sinks.')], [])).toBeNull();
    expect(whatOf(services('Ask Maria', 'Oswaldo Prieto leads every job.'), [])).toBeNull();
  });
});

describe('"Tightened": no planted name of a person in `what`', () => {
  const PLANTED = [
    'Recommended by Oswaldo Prieto.',
    'Our installer Oswaldo Prieto knows Norvane.',
    'Oswaldo Prieto recommends Norvane.',
    'Oswaldo de la Vega recomienda Norvane.',
    'Marion Prieto recommends us.',
  ];
  it.each(PLANTED)('point 5, planted in a fact brands: %s', (planted) => {
    const name = /Oswaldo Prieto|Oswaldo de la Vega|Marion Prieto/.exec(planted)?.[0] ?? '';
    const facts = [
      fact('brands', 'Brands', planted, 'b'),
      fact('services', `Ask ${name}`, `We fix sinks. ${name} cuts hair. ${planted}`),
    ];
    const what = whatOf(facts, ['Garcia Plumbing', 'Marion'])?.value;
    expect(what).toBe('We fix sinks.');
  });

  it('point 4, the city of the address is no part of a name', () => {
    const facts = [
      fact('services', 'Hair', 'Marion Prieto cuts hair. We cut hair in Marion.'),
      fact('services', 'Cortes', 'Marion Prieto corta el pelo. Cortes en Marion.', 'f2'),
    ];
    expect(whatOf(facts, ['Marion'])?.value).toBe(
      'Hair, Cortes. We cut hair in Marion. Cortes en Marion.',
    );
  });

  it('point 4, a title stays when any fact writes its words in small letters', () => {
    const title = fact('services', 'Botox Fillers', 'Ask us.');
    expect(whatOf([title], [])?.value).toBe('Ask us.');
    const facts = [title, fact('faq', 'What we use', 'We use botox and fillers.', 'f2')];
    expect(whatOf(facts, [])?.value).toBe('Botox Fillers. Ask us.');
  });
});

describe('one reading of a fact for all who ask', () => {
  it('reads a fact again when its text is another', () => {
    const one = fact('services', 'Drains', 'We clear drains.');
    expect(whatOf([one], [])?.value).toBe('Drains. We clear drains.');
    one.content = 'We fix heaters.';
    expect(whatOf([one], [])?.value).toBe('Drains. We fix heaters.');
    expect(whatOf([{ ...one, title: 'Heaters' }], [])?.value).toBe('Heaters. We fix heaters.');
  });

  it('gives the same answers whoever read the facts before', () => {
    for (const [, one] of CASES) {
      const names = covered(one);
      const ask = (facts: BusinessFact[]) => [
        findTrade({ facts, inboxTrade: one.inboxTrade }),
        provenIn(facts, names),
        offerOf(facts, names),
        customersOf(facts, 'en'),
        brandsIn(facts, names),
        whatOf(facts, names),
        languageOf(facts),
      ];
      const facts = structuredClone(one.facts);
      const first = ask(facts);
      expect(ask(facts)).toEqual(first);
      expect(
        [
          languageOf(structuredClone(facts)),
          whatOf(structuredClone(facts), names),
          brandsIn(structuredClone(facts), names),
        ].reverse(),
      ).toEqual(first.slice(-3));
    }
  });
});

describe('customers', () => {
  const said = (content: string, category = 'differentiators') => [fact(category, 'Us', content)];

  it('has the table of the rules', () => {
    expect(customers).toHaveLength(14);
    const entries = customers.flatMap((group) => group.shownBy.map(comparable));
    expect(new Set(entries).size).toBe(entries.length);
  });

  it('gives our words in the language asked for', () => {
    const facts = said('Trusted by families and small businesses since 1998.');
    expect(customersOf(facts, 'en')?.value).toBe('families, small businesses');
    expect(customersOf(facts, 'es')?.value).toBe('familias, pequeños negocios');
  });

  it('gives at most three, in the order they first appear, title first', () => {
    const facts = [
      fact('reviews', 'Brides', 'Dog owners and families.', 'a'),
      fact('differentiators', 'Who', 'Tenants, offices and brides.', 'b'),
    ];
    expect(customersOf(facts, 'en')).toEqual({
      value: 'couples, pet owners, families',
      factIds: ['a', 'b'],
    });
  });

  it('reads differentiators and reviews only, plural words only, and no name', () => {
    expect(customersOf(said('Homes for families.', 'services'), 'en')).toBeNull();
    expect(customersOf(said('Family owned, near our office.'), 'en')).toBeNull();
    expect(customersOf(said('Oswaldo Prieto and other homeowners.', 'reviews'), 'en')?.value).toBe(
      'homeowners',
    );
  });
});

describe('brands', () => {
  const listed = (content: string) => brandsIn([fact('brands', 'Brands', content)], []);

  it('takes the last run of capitals of each piece', () => {
    expect(listed('We install Norvane, Aquastead and Bellmore water heaters.')).toEqual([
      'Norvane',
      'Aquastead',
      'Bellmore',
    ]);
    expect(listed('Pumps by Hydrelle; heaters by Suncrest Thermal.')).toEqual([
      'Hydrelle',
      'Suncrest Thermal',
    ]);
    expect(listed('Voltara y Kilnmar & 3M.')).toEqual(['Voltara', 'Kilnmar', '3M']);
  });

  it('does not take the word that only opens a sentence, but takes a whole piece', () => {
    expect(listed('We sell paint.')).toEqual([]);
    expect(listed('Norcrest.')).toEqual(['Norcrest']);
    expect(listed('We have 20 years.')).toEqual([]);
    expect(listed('- We sell paint.\n• Norcrest')).toEqual(['Norcrest']);
  });

  it('takes no telephone number and no e-mail address, so none stays in what', () => {
    expect(listed('Norvane 813-555-0142, Sales@norvane.example, John Deere.')).toEqual([
      'John Deere',
    ]);
    const facts = [
      fact('brands', 'Brands', 'Dealer: 813-555-0142 Norvane.'),
      fact('services', 'Heaters', 'We fix heaters. Ring 813-555-0142 Norvane.', 'b'),
    ];
    expect(whatOf(facts, [])?.value).toBe('Heaters. We fix heaters.');
  });

  it.each<[content: string, brands: string[]]>([
    ['Recommended by Oswaldo Prieto.', []],
    ['Recomendado por Oswaldo Prieto.', []],
    ['Tested by Oswaldo Prieto.', []],
    ['Probados por Oswaldo Prieto.', []],
    ['Our installer Oswaldo Prieto knows Norvane.', []],
    ['Nuestro instalador Oswaldo Prieto conoce Norvane.', []],
    ['Oswaldo Prieto recommends Norvane.', []],
    ['Oswaldo Prieto recomienda Norvane.', []],
    ['We install Norvane, says Oswaldo Prieto.', []],
    ['We install Norvane, Dr. Osgood and Aquastead.', ['Norvane']],
    [
      'We install Norvane and Aquastead, recommended by Oswaldo Prieto and Quince Vane.',
      ['Norvane', 'Aquastead'],
    ],
    [
      'Aquí instalamos Norvane y Aquastead, recomendados por Oswaldo Prieto y Quince Vane.',
      ['Norvane', 'Aquastead'],
    ],
    ['Made by Suncrest Thermal. We sell John Deere.', ['Suncrest Thermal', 'John Deere']],
    ['Heaters fabricados por Norvane Azul.', ['Norvane Azul']],
    ['Designed by Norvane, built by Aquastead.', ['Norvane', 'Aquastead']],
  ])('point 5, %j: %j', (content, brands) => {
    expect(listed(content)).toEqual(brands);
  });

  it('puts the names given first, equal ones once', () => {
    const facts = [fact('brands', 'Brands', 'We sell NORVANE.')];
    expect(brandsIn(facts, ['Acme', 'Norvane'])).toEqual(['Acme', 'Norvane']);
    expect(brandsIn([fact('faq', 'x', 'We sell Norvane.')], [])).toEqual([]);
  });

  it('has at most 60, each of at most 40 characters', () => {
    expect(listed(`${'B'.repeat(41)}, ${'C'.repeat(40)}.`)).toEqual(['C'.repeat(40)]);
    expect(listed(Array.from({ length: 70 }, (_, at) => `Brand${at}`).join(', '))).toHaveLength(60);
  });
});

describe('the lists of words', () => {
  // Looked for as they are written, so that "Tripadvisor" and "TripAdvisor" are two.
  const AS_WRITTEN = ['reviewSites', 'knownPlaces', 'abbreviations'];

  it.each(Object.entries({ ...phrases, ...places }))('%s holds no entry twice', (name, list) => {
    const entries = AS_WRITTEN.includes(name) ? list.words : list.words.map(comparable);
    expect(new Set(entries).size).toBe(entries.length);
    expect(entries).not.toContain('');
  });

  it.each([
    ['limits', phrases.limits, 154],
    ['said', phrases.said, 33],
    ['streets', phrases.streets, 30],
    ['always', phrases.always, 10],
    ['open', phrases.open, 14],
    ['occasions', phrases.occasions, 72],
    ['knownPlaces', phrases.knownPlaces, 45],
    ['gone', phrases.gone, 33],
    ['notNow', phrases.notNow, 39],
    ['others', phrases.others, 51],
    ['staff', phrases.staff, 55],
    ['counted', phrases.counted, 26],
    ['voices', phrases.voices, 20],
    ['testimonials', phrases.testimonials, 21],
    ['roles', phrases.roles, 43],
    ['praised', phrases.praised, 43],
    ['particles', phrases.particles, 22],
    ['placeStarts', phrases.placeStarts, 37],
    ['placeEnds', phrases.placeEnds, 53],
    ['common', phrases.common, 558],
    ['exclusions', places.exclusions, 145],
    ['serves', places.serves, 144],
    ['served', places.served, 69],
  ])('%s, whole with what "Tightened" adds', (_name, list, size) => {
    expect(list.words.length).toBe(size);
  });

  it('holds none of the entries that would break an everyday sentence', () => {
    expect(phrases.particles.words).not.toContain('y');
    for (const word of ['socio', 'socios']) expect(phrases.others.words).not.toContain(word);
  });
});

describe('500 facts of 4,000 characters', () => {
  const SENTENCES = [
    ...['We fix sinks and water heaters in Tampa.', 'Drain cleaning from $49.'],
    ...['Reparación de techos y ventanas para su hogar.', 'Licensed, bonded and insured in Ohio.'],
    ...['Family owned since 1998 with over 20 years of experience.', 'License No. 12345.'],
    ...['Our cleaners are insured and bonded.', 'Oswaldo Prieto leads every job.'],
    ...['We serve Tampa, Brandon and Round Rock daily.', '4.9 stars from 64 reviews.'],
    ...['We install Norvane, Aquastead and Bellmore heaters.', 'La señora Paredes corta el pelo.'],
    ...['Servimos Tampa y Brandon desde 1998.', 'The best roofer in town with 5 crews.'],
    ...['Garcia Plumbing cleans drains for homeowners.', 'Over 300 roofs in the area.'],
  ];
  const CONDITIONS = ['Not on weekends.', 'New customers only.', 'Open 24/7, except holidays.'];
  const SPANISH = [
    ...['Fundada en 1998, con más de 20 años de experiencia.', 'Limpieza de drenajes desde $49…'],
    ...['Atendemos Tampa, San Juan del Río y Mérida — todos los días.', '4.9 ★ de 64 opiniones.'],
    ...['Estamos asegurados y con licencia en todo Texas.', 'Oswaldo de la Vega corta el pelo.'],
    ...['Año tras año, según el diseño, señales eléctricas.', 'Abierto de 8 a.m. a 5 p.m.'],
  ];
  const LINES = [
    ...['Tampa, Brandon, Ponte Quinta, Round Rock and Cedar Park\n', 'Tampa, FL 33602, 33603\n'],
    ...['Water Heater Repair From $49\n', 'Oswaldo Prieto And Quince Vane Cut Hair\n'],
    ...['WE SERVE TAMPA AND BRANDON\n', 'Areas we do not serve:\n'],
  ];
  const MARKS = [
    ...['"They came at 5," said Oswaldo.', '“Great” 5 stars.', '‘Nice’ work for 9 homes.'],
    ...['We cut 6" and 8" pipes.', 'Call 813-555-0142 or 5550142.', '$49, $59, 10% off, 33602.'],
    ...['License No. CFC-1428210.', 'Suite 12, 14 Main Street, 1420 Broadway.', 'Open 24/7.'],
  ];
  const NAMES = Array.from(
    { length: 60 },
    (_, i) => `Vane${'abcdefghij'[i % 10]}l ${'BCDFGH'[i % 6]}orvane`,
  );
  let seed = 11;
  const pick = (list: readonly string[]) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return list[seed % list.length] ?? '';
  };
  /** New facts each time: nothing of them was read before. */
  const make = (sentences: readonly string[]) =>
    Array.from({ length: 500 }, (_, i) => {
      let content = '';
      while (content.length < 4000) {
        content += `${pick(sentences)} `;
        if (seed % 12 === 0) content += `${pick(NAMES)} is here. `;
      }
      const category = KNOWLEDGE_CATEGORIES[i % KNOWLEDGE_CATEGORIES.length] ?? 'other';
      return fact(category, `About us ${i}`, content.slice(0, 4000), `f${i}`);
    });

  const readAll = (facts: BusinessFact[]) => {
    languageOf(facts);
    findTrade({ facts, inboxTrade: 'plumber' });
    const brands = brandsIn(facts, NAMES);
    whatOf(facts, [...brands, 'Tampa']);
    customersOf(facts, 'en');
    provenIn(facts, brands);
    offerOf(facts, brands);
    const known = smallWordsOf(facts.flatMap(({ title, content }) => [title, content]));
    for (const { category, title, content } of facts) {
      if (category !== 'services' && category !== 'service_area') continue;
      const rules = { kind: category, names: brands, known } as const;
      withoutPersons(title, rules);
      withoutPersons(content, rules);
    }
  };

  it.each([
    ['with conditions', [...SENTENCES, ...CONDITIONS]],
    ['without one, so that every sentence may be a phrase', SENTENCES],
    ['the texts of the 49 cases', CASES.flatMap(([, one]) => one.facts.map((f) => f.content))],
    ['in Spanish, with accents and typographic signs', SPANISH],
    ['of places and headings, a line each', LINES],
    ['with quotations, inches, telephone numbers and prices', [...SENTENCES, ...MARKS]],
  ])(
    'are read by all in under 800 ms, %s',
    (_name, sentences) => {
      let fastest = Number.POSITIVE_INFINITY;
      // Again only when it was slower: a busy machine is not taken for slow code.
      for (let tries = 0; tries < 8 && fastest >= 800; tries += 1) {
        const facts = make(sentences);
        const start = performance.now();
        readAll(facts);
        fastest = Math.min(fastest, performance.now() - start);
      }
      expect(fastest).toBeLessThan(800);
    },
    30_000,
  );
});

it.each([
  ...['a', 'Aa ', 'Aa de la ', 'Aa Bb, ', 'Tampa:\n', 'Tampa\n', '33602 ', '6" a ', 'é'],
  ...['candidate for ', 'vote for Aa ', 'recommended by Aa ', 'owner Aa ', 'A, ', 'tested '],
])('4,000 characters of %j take no time', (piece) => {
  const content = piece.repeat(4000 / piece.length);
  const quickest = (run: (facts: BusinessFact[]) => unknown) =>
    Math.min(
      ...[1, 2, 3].map(() => {
        const facts = ['services', 'brands', 'reviews'].map((c) => fact(c, 'About', content, c));
        const start = performance.now();
        run(facts);
        return performance.now() - start;
      }),
    );
  expect(quickest(languageOf)).toBeLessThan(100);
  expect(quickest((facts) => whatOf(facts, ['Aa']))).toBeLessThan(100);
  expect(quickest((facts) => brandsIn(facts, ['Aa']))).toBeLessThan(100);
  expect(quickest((facts) => customersOf(facts, 'en'))).toBeLessThan(100);
});

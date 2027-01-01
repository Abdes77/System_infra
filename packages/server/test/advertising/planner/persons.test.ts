// What a person's name, message, e-mail address or telephone number is: every row of the table, every
// sign and every allowance of "Persons" in autobuild/steps/TADA-brief-rules.md.
import { comparable } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import {
  isPersonal,
  isPersonPage,
  personFrom,
  smallWordsOf,
  withoutPersons,
} from '../../../src/advertising/planner/persons.ts';
import { sentencesOf } from '../../../src/advertising/planner/sentences.ts';
import phrases from '../../../src/advertising/planner/words/phrases.json' with { type: 'json' };
import places from '../../../src/advertising/planner/words/places.json' with { type: 'json' };
import { businessCases, holeCases, hostileCases } from './cases/load.ts';

type Kind = 'services' | 'service_area';
const KINDS = ['claim', 'services', 'service_area'] as const;
const kept = (text: string, kind: Kind, ...names: string[]) =>
  withoutPersons(text, { kind, names });
const inClaim = (text: string, ...names: string[]) => isPersonal(text, { kind: 'claim', names });

describe('the table', () => {
  it.each<[text: string, kind: Kind, stays: string, name?: string]>([
    ['We fix sinks. Oswaldo Prieto leads every job. Ask Maria.', 'services', 'We fix sinks.'],
    [
      'Dr. Lee Dental cleans teeth. Dr. Lee is kind.',
      'services',
      'Dr. Lee Dental cleans teeth.',
      'Dr. Lee Dental',
    ],
    ['Write to maria@acme.example. We answer.', 'services', 'We answer.'],
    ['Call 813-555-0142 for a plumber. Day or night.', 'services', 'Day or night.'],
    ['La señora Paredes corta el pelo. Cortes para todos.', 'services', 'Cortes para todos.'],
    ['Haircuts by Oswaldo Prieto', 'services', ''],
    ['Haircuts By Oswaldo Prieto', 'services', ''],
    ['Haircuts By: Oswaldo Prieto', 'services', ''],
    ['Water Heater Repair', 'services', 'Water Heater Repair'],
    ...[
      'We serve Round Rock and Cedar Park daily.',
      'Round Rock, Cedar Park and Live Oak',
      'We deliver to Mount Pleasant.',
    ].map((text): [string, Kind, string] => [text, 'service_area', text]),
    ['Oswaldo Prieto serves Tampa. We serve Brandon.', 'service_area', 'We serve Brandon.'],
    ['Our owner, Oswaldo Prieto, serves Tampa.', 'service_area', ''],
    ['In Tampa, Oswaldo Prieto drives to you.', 'service_area', ''],
    ['Speak to Oswaldo Prieto.', 'service_area', ''],
  ])('%s (%s): "%s"', (text, kind, stays, name) => {
    expect(kept(text, kind, ...(name ? [name] : []))).toBe(stays);
  });
});

describe.each(KINDS)('each sign, as %s', (kind) => {
  it.each([
    ['1, an e-mail address', 'write to office@acme.example', 'escriba a taller@acme.example'],
    [
      '1, one written out',
      'write to office (at) acme.example',
      'escriba a taller arroba acme punto mx',
    ],
    ['1, a telephone number', 'call us at (813) 555-0142', 'llame al +52 55 1234 5678'],
    ['1, a short one', 'dial 555-0142 at night', 'marque el 612 345 678'],
    ['1, one without signs', 'call us today at 5550142', 'llámenos al 5550142'],
    ['1, one behind "Tel."', 'here is our tel. 5550142', 'este es el cel. 5550142'],
    ['1, one in letters', 'dial 1 800 PLUMBER now', 'marque (800) PLOMERO'],
    ['1, one with other signs', 'dial 813•555•0142', 'marque 813_555_0142'],
    ['1, an invisible character', 'we fix\u200b sinks', 'reparamos\u00ad frenos'],
    ['2, quotation marks', 'they were “very kind”', 'fueron «muy amables»'],
    ['2, straight ones', 'they were "very kind"', "fueron 'muy amables'"],
    ['2, an entry of said', 'a neighbor told us it works', 'una vecina escribió que funciona'],
    ['3, an honorific', 'ask for Mrs. Quince', 'pregunte por la señora Paredes'],
    ['3, a short one', 'dr. Osgood sees you', 'le atiende la Dra. Olvera'],
    ['3, one no list of abbreviations has', 'MRS. QUINCE sees you', 'la srta. Paredes corta'],
    ['4, a first name', 'John fixed the sink', 'lo reparó Carlos en un día'],
    ['5, a run', 'the work of Oswaldo Prieto', 'el trabajo de Oswaldo Prieto'],
    [
      '5, one with an initial',
      'the work of Oswaldo J. Prieto',
      'el trabajo de Osvaldo Prieto-Vane',
    ],
  ])('%s', (_name, en, es) => {
    for (const text of [en, es].map((t) => t.charAt(0).toUpperCase() + t.slice(1))) {
      expect(isPersonal(text, { kind, names: [] }), text).toBe(true);
      expect(isPersonal(`We work daily. ${text}.`, { kind, names: [] }), text).toBe(true);
      if (kind === 'claim') continue;
      expect(kept(text, kind), text).toBe('');
      expect(kept(`We work daily. ${text}. Sin cita.`, kind).startsWith('We work daily.')).toBe(
        true,
      );
      expect(kept(`We work daily.\n${text}.\nSin cita.`, kind)).toBe('We work daily.\n\nSin cita.');
    }
  });

  it.each([
    'We serve ZIP codes 28203 28205 28209 and 33602-1234.',
    'License No. 1428210',
    'OVER 800 roofs, 1 800 more to come',
    'License No. 1234567890.',
    'Open 10-14 and 16-20.',
    'Open 10-14 16-20 22-24.',
    'Over 1,000,000 bricks since 2010 - 2024.',
    "Don't wait: it's the plumber's day.",
    'Trabajamos en San Antonio y en Santa Rosa.',
    'We work in St. Paul.',
    'Open Monday to Friday, closed on Christmas.',
  ])('nothing personal: %s', (text) => {
    expect(kind === 'claim' ? inClaim(text) : !kept(text, kind)).toBe(false);
  });
});

describe('what may stay', () => {
  it('own names, whole and as written, in one text of each kind', () => {
    for (const kind of KINDS) {
      const personal = (text: string) =>
        isPersonal(text, { kind, names: ['', 'Garcia Plumbing', "Maria's Kitchen"] });
      expect(personal('Garcia Plumbing fixes sinks')).toBe(false);
      expect(personal("Maria's Kitchen cooks for you")).toBe(false);
      expect(personal('Garcia Plumbings Prieto fixes sinks')).toBe(true);
      expect(personal('Maria cooks for you')).toBe(true);
      expect(personal('Garcia Plumbing of Oswaldo Prieto fixes sinks')).toBe(true);
    }
  });

  it('an own name that begins with an accent counts inside a word, where the accent belongs', () => {
    expect(inClaim('We like S\u0301ana Prieto a lot')).toBe(true);
    expect(inClaim('We like S\u0301ana Prieto a lot', '\u0301ana Prieto')).toBe(false);
  });

  it.each([...phrases.knownPlaces.words, ...phrases.reviewSites.words])('%s', (name) => {
    expect(inClaim(`we are known ${name} wide`)).toBe(false);
  });

  it.each([
    ['in the United States', false],
    ['in Round Rock', false],
    ['across all of Round Rock', false],
    ['throughout the Round Rock area', false],
    ['en San Antonio', false],
    ['por todo San Antonio', false],
    ['Serving Round Rock', false],
    ['by Round Rock', true],
    ['in, Round Rock', true],
  ])('a run behind a cue of place: %s', (text, personal) => {
    for (const kind of KINDS) {
      expect(isPersonal(`${text} since 1998`, { kind, names: [] })).toBe(personal);
    }
  });

  it.each([
    ['Drain Cleaning From $49', false],
    ['Drain Cleaning From $49.', true],
    ['Drain Cleaning 20% Off', false],
    ['Drain Cleaning, Free Estimates', false],
    ['Drain Cleaning Since 1998', true],
    ['Drain Cleaning by Oswaldo Prieto $49', true],
    ['Drain Cleaning then dry $49', true],
  ])('a claim written like a heading: %s', (text, personal) => {
    expect(inClaim(text)).toBe(personal);
  });

  it('in a review no run at all', () => {
    const personal = (text: string) =>
      isPersonal(text, { kind: 'claim', names: ['Garcia Plumbing'], review: true });
    expect(personal('Known in Round Rock, 5 stars')).toBe(true);
    expect(personal('Garcia Plumbing has 5 stars on Google Reviews')).toBe(false);
  });

  it('never part of a run: how a sentence begins, days, and "No" behind a cue', () => {
    for (const word of [...phrases.starters.words, ...phrases.placeCues.words]) {
      const opening = `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
      expect(inClaim(`${opening} Plumbers work since 1998`), opening).toBe(false);
    }
    for (const day of phrases.calendar.words) expect(inClaim(`the ${day} Market`), day).toBe(false);
    expect(inClaim('License No. 12345')).toBe(false);
    expect(inClaim('License Number 12345')).toBe(false);
    expect(inClaim('Licencia Nº 12345')).toBe(false);
  });

  it.each([
    ['we come to Tampa, Round Rock, too', false],
    ['we drive to Round Rock every day', false],
    ['we see Tampa and Round Rock since 1998', false],
    ['vamos a Round Rock también', false],
    ['we see Tampa but not Round Rock', false],
    ['we see New York, Round Rock, and more', false],
    ['we talk to Round Rock every day', true],
    ['we drive to Round Rock drivers', true],
    ['we see tampa, Round Rock, too', true],
    ['sirviendo Round Rock de noche', false],
    ['Round Rock 78664 y Cedar Park', false],
  ])('in a text about places: %s', (text, personal) => {
    expect(isPersonal(text, { kind: 'service_area', names: [] })).toBe(personal);
  });
});

describe('"Tightened": what is no longer let through, and what beside it stays', () => {
  // Each row: refused as a claim, or not. The rows of the table and the examples of the text.
  it.each<[text: string, personal: boolean]>([
    ['Oswaldo de la Vega tiene 20 años de experiencia.', true],
    ['El corte de Césped tiene 20 años de garantía.', false],
    ['Oswaldo De La Vega has 20 years of experience.', true],
    ['Oswaldo van der Vane has 20 years of experience.', true],
    ['The house of Mesa has 20 years of experience.', false],
    ['Trust in Oswaldo Prieto, 5 stars.', true],
    ['Trust in Round Rock, 5 stars.', false],
    ['Confíe en Oswaldo Prieto, 5 estrellas.', true],
    ['Confíe en San Antonio, 5 estrellas.', false],
    ['Oswaldo Prieto Cuts Hair From $49', true],
    ['Oswaldo Prieto Corta Desde $49', true],
    ['Kitchen Remodeling From $900', false],
    ['Corte de Césped Desde $49', false],
    ['April Jones was happy, 5 stars.', true],
    ['April Jones Cuts Hair From $49', true],
    ['Domingo Olvera quedó feliz, 5 estrellas.', true],
    ['Open Monday Through Friday, 8am to 5pm.', false],
    ['Abierto de Lunes a Viernes, 8am a 5pm.', false],
    ['Our founder, Oswaldo, has 20 years of experience.', true],
    ['Our founder has 20 years of experience.', false],
    ['Nuestro fundador, Oswaldo, tiene 20 años de experiencia.', true],
    ['Nuestro fundador tiene 20 años de experiencia.', false],
    ['Serving Round Rock since 1998.', false],
    ['Certified in San Juan del Río since 2001.', false],
    ['Certified by San Juan del Río since 2001.', true],
    ['It is known, recommended by Oswaldo Prieto, for 5 years.', true],
    ['Certified in the United States since 2001.', false],
  ])('point 4, a claim, %s: %s', (text, personal) => {
    expect(inClaim(text)).toBe(personal);
  });

  it.each<[text: string, stays: boolean]>([
    ['Oswaldo Prieto', false],
    ['Oswaldo Prieto, Master Plumber', false],
    ['Oswaldo Prieto, Maestro Plomero', false],
    ['Master Plumber', true],
    ['Haircuts by the Oswaldo Prieto', false],
    ['Oswaldo de la Vega corta el pelo.', false],
    ['Our owner Oswaldo cuts hair.', false],
    ['Our owner cuts hair.', true],
    ['Nuestra dueña Yanira corta el pelo.', false],
    ['Nuestra dueña corta el pelo.', true],
    ['Our owner: Oswaldo', false],
    ['Call 5550142.', false],
    ['5550142 is ours.', false],
    ['55501423 es nuestro.', false],
    ['We hold License No. CFC-1428210.', true],
    ['Licencia No. 1428210.', true],
    ['We moved $1234567 of soil.', true],
    ['We moved 123456 bricks.', true],
    ['Kitchen Remodeling', true],
    ['Corte de Césped', true],
    ['Servicio a Domicilio Rápido', true],
    ['Servicio a Oswaldo Prieto', false],
    ['Owner Financing', true],
    ['We cut 6" and 8" pipes.', true],
    ['Cortamos tubos de 6" y 8".', true],
    ['They were "kind", all 6 of them.', false],
    ['They cut 6" pipes and were "kind".', false],
    ['He said "we came in 5"', false],
    ['Botox Fillers', false],
  ])('point 4, of services, %s stays: %s', (text, stays) => {
    expect(kept(text, 'services')).toBe(stays ? text : '');
  });

  it.each<[text: string, stays: boolean]>([
    ['We serve Oswaldo Prieto.', false],
    ['Se atiende a Oswaldo Prieto.', false],
    ['Talk directly to Oswaldo Prieto.', false],
    ['Oswaldo Prieto', false],
    ['Oswaldo Prieto, Tampa', false],
    ['Ask Oswaldo Prieto, Tampa, Brandon', false],
    ['We serve the Oswaldo Prieto.', false],
    ['We serve Ponte Quinta and Tampa.', true],
    ['We serve Ponte Quinta and New York.', true],
    ['Servimos Ponte Quinta y Tampa.', true],
    ['We drive to Ponte Quinta and Tampa.', false],
    ['Tampa, Ponte Quinta and Brandon', true],
    ['Tampa, Ponte Quinta y Brandon', true],
    ['San Juan del Río y Querétaro', true],
    ['Areas We Serve', true],
    ['We serve all of Hillsborough County.', true],
    ['We serve the Hillsborough County.', true],
  ])('point 4, of a service area, %s stays: %s', (text, stays) => {
    expect(kept(text, 'service_area')).toBe(stays ? text : '');
  });

  it('point 4, a word the facts write in small letters is no name', () => {
    const known = smallWordsOf(['We use botox and fillers.']);
    const rules = { kind: 'services', names: [], known } as const;
    expect(withoutPersons('Botox Fillers', rules)).toBe('Botox Fillers');
    expect(withoutPersons('Oswaldo Prieto', rules)).toBe('');
    // A first name and an honorific stay one, however the facts write them.
    const names = { ...rules, known: smallWordsOf(['ask maria, doña paredes, señora']) };
    expect(withoutPersons('Maria cuts hair.', names)).toBe('');
    expect(withoutPersons('Señora Paredes corta.', names)).toBe('');
  });

  it('point 4, the words in small letters: four letters or more, none of an address', () => {
    const texts = [
      'We use botox, (fillers) and dye; iPhone y uñas 24hour "peinados".',
      'Write to oswaldo@prieto.example, see /prieto or oswaldo_prieto, Ask.nowhere or and/orlando.',
      'Botox. césped',
    ];
    expect([...smallWordsOf(texts)].sort()).toEqual([
      'botox',
      'cesped',
      'fillers',
      'peinados',
      'unas',
    ]);
    expect(smallWordsOf([]).size).toBe(0);
  });

  it.each<[text: string, stays: string]>([
    ['Marion Prieto cuts hair. We cut hair in Marion.', 'We cut hair in Marion.'],
    ['Marion Prieto corta el pelo. Cortes en Marion.', 'Cortes en Marion.'],
    ['Marion O’Prieto cuts hair.', ''],
    ["Marion O'Prieto corta el pelo.", ''],
    ["Marion Plumbing's vans are green.", "Marion Plumbing's vans are green."],
    ['Marion Plumbing fixes sinks.', 'Marion Plumbing fixes sinks.'],
  ])('point 4, the city "Marion" is no part of a longer name: %s', (text, stays) => {
    expect(kept(text, 'services', 'Marion')).toBe(stays);
  });

  it.each([
    ['/dr-osgood', true],
    ['/dra-olvera/citas', true],
    ['/dr-lee-dental', false],
    ['/drain-cleaning', false],
    ['/don', false],
    ['/ms-5', false],
  ])('point 4, the page %s: %s', (path, person) => {
    expect(isPersonPage(path, ['Dr. Lee Dental'])).toBe(person);
  });

  it.each<[sentence: string, from: number | null]>([
    ['Recommended by Oswaldo Prieto.', 0],
    ['Recomendado por Oswaldo Prieto.', 0],
    ['Norvane, tested by Oswaldo Prieto', 9],
    ['Norvane, probadas por Oswaldo Prieto', 9],
    ['Norvane, made by Oswaldo Prieto', null],
    ['Norvane, fabricados por Oswaldo Prieto', null],
    ['Norvane from Dr. Osgood', 13],
    ['Norvane, our owner Oswaldo', 13],
    ['Norvane, our owner', null],
    ['Norvane, he said', 0],
    ['Norvane, «bueno»', 0],
    ['Norvane 6" pipes', null],
  ])('point 5, where a person begins in %j: %s', (sentence, from) => {
    expect(personFrom(sentence)).toBe(from);
  });
});

describe('withoutPersons', () => {
  it('leaves out no title and no sentence of the 49 cases', () => {
    const cases = [...businessCases(), ...holeCases(), ...hostileCases()];
    expect(cases).toHaveLength(49);
    const cut = cases.flatMap((c) =>
      c.facts.flatMap(({ category, title, content }) => {
        if (category !== 'services' && category !== 'service_area') return [];
        const city = category === 'services' ? (c.entity?.address.city ?? '') : '';
        const names = [...c.expected.brands, city];
        return [title, content].filter((t) => withoutPersons(t, { kind: category, names }) !== t);
      }),
    );
    expect(cut).toEqual([]);
  });

  it('leaves out the middle of a message that runs over sentences', () => {
    const text = 'We paint. “Great. They came in 2 hours. Thanks.” We clean.';
    expect(kept(text, 'services')).toBe('We paint. We clean.');
  });

  it('keeps the line breaks where a sentence went', () => {
    expect(kept('We paint.\n Ask Maria. We clean. \n\nMaria.', 'services')).toBe(
      'We paint.\nWe clean.',
    );
    expect(kept('Ask Maria.\nWe clean.', 'services')).toBe('We clean.');
  });

  it('gives a text without a person back as it was, else without those sentences', () => {
    const PARTS = [
      'We',
      'paint',
      'Tampa',
      'Maria',
      'Oswaldo Prieto',
      '555-0142',
      '. ',
      '. ',
      '?',
      '\n',
      '  ',
      ':',
    ];
    let seed = 7;
    /** The same "random" texts in every run. */
    const next = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    let cut = 0;
    for (let round = 0; round < 2_000; round += 1) {
      const text = Array.from({ length: next(25) }, () => PARTS[next(PARTS.length)]).join(' ');
      const kind = KINDS[1 + next(2)] as Kind;
      const out = kept(text, kind);
      const all = sentencesOf(text).map(({ from, to }) => text.slice(from, to));
      const stay = all.filter((one) => !isPersonal(one, { kind, names: [] }));
      if (stay.length < all.length) cut += 1;
      else expect(out).toBe(text);
      expect(out.trim().split(/\s+/).join(' ')).toBe(stay.join(' ').trim().split(/\s+/).join(' '));
    }
    expect(cut).toBeGreaterThan(500);
    expect(cut).toBeLessThan(1_900);
  });
});

describe('isPersonPage', () => {
  it.each([
    ['/', false],
    ['', false],
    ['/index.html', false],
    ['/team', true],
    ['/Team/', true],
    ['/about/our-team.html', true],
    ['/nuestro-equipo', true],
    ['/maria-lopez', true],
    ['/blog/MARIA_LOPEZ?x=1', true],
    ['/jos%C3%A9-prieto', true],
    ['/%', false],
    ['/mariachi', false],
    ['/drain-cleaning#maria', false],
    ['/san-antonio', false],
    ['/st-paul', false],
    ['/marias-kitchen', false],
    ['/garcia-maria-plumbing', false],
    ['/garcia-maria-plumbing-maria', true],
    ...phrases.peoplePages.words.map((page): [string, boolean] => [`/${page}`, true]),
  ])('%s: %s', (path, person) => {
    expect(isPersonPage(path, ['', 'Garcia Maria Plumbing'])).toBe(person);
  });
});

describe('the list of first names', () => {
  // Names that are a state, a larger city or an everyday word do more harm than good.
  const NO_NAMES = `Alabama Alaska Arizona Arkansas California Carolina Colorado Connecticut Dakota Delaware Florida
    Georgia Hawaii Idaho Illinois Indiana Iowa Kansas Kentucky Louisiana Maine Maryland Massachusetts Michigan Minnesota
    Mississippi Missouri Montana Nebraska Nevada Hampshire Jersey Mexico York Ohio Oklahoma Oregon Pennsylvania Rhode
    Tennessee Texas Utah Vermont Virginia Washington Wisconsin Wyoming Austin Charlotte Jackson Madison Lincoln Houston
    Dallas Denver Orlando Aurora Irving Garland Henderson Gary Cary Lawrence Franklin Brandon Savannah Katy Eugene
    Santiago Victoria Valencia Grace Will Mark Bill Rose Hope Faith Joy Art Frank Grant Jack Rich Chase Dan Marcos`;

  it('holds 150 to 400, none a state, a larger city or a word of another list', () => {
    const { firstNames, ...others } = phrases;
    const names = firstNames.words.map(comparable);
    expect(names.length).toBeGreaterThanOrEqual(150);
    expect(names.length).toBeLessThanOrEqual(400);
    expect(new Set(names).size).toBe(names.length);
    const taken = [...Object.values(others), ...Object.values(places)]
      .flatMap((list) => list.words)
      .concat(NO_NAMES)
      .flatMap((entry) => comparable(entry).split(' '));
    expect(names.filter((name) => taken.includes(name))).toEqual([]);
  });

  it.each(phrases.firstNames.words)('%s is a person, but not behind "San"', (name) => {
    expect(inClaim(`${name} was happy, 5 stars`)).toBe(true);
    expect(inClaim(`near San ${name}, 5 stars`)).toBe(false);
  });
});

/** The best of three runs, so that a busy machine is not taken for a slow expression. */
const fastest = (run: () => void) =>
  Math.min(
    ...[1, 2, 3].map(() => {
      const start = performance.now();
      run();
      return performance.now() - start;
    }),
  );

it.each([
  'a',
  'Aa ',
  'Aa Bb, ',
  '1 ',
  '1-',
  '“',
  '"',
  '‘',
  " 'a",
  'call us ',
  'Mr ',
  '(',
  ' ',
  '\t',
  'at a dot ',
  'Aa de la ',
  'Aa Bb ',
  'Tampa:\n',
  'Tampa\n',
  '33602 ',
  '6" a ',
  'candidate for ',
  'vote for Aa ',
  'recommended by Aa ',
  'owner Aa ',
  'April Aa ',
  '"a". ',
])('4,000 characters of %j take no time', (piece) => {
  const text = piece.repeat(4000 / piece.length);
  for (const kind of ['services', 'service_area'] as const) {
    expect(fastest(() => kept(text, kind, 'Aa', 'Tampa'))).toBeLessThan(100);
  }
  expect(fastest(() => personFrom(text))).toBeLessThan(100);
  expect(fastest(() => smallWordsOf([text]))).toBeLessThan(100);
});

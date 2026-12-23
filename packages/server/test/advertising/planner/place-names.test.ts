// "Places in English" of autobuild/steps/TADA-brief-rules.md. The states stand here a second
// time, written apart from the data file, so that the two check each other.
import { comparable } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import { englishPlace } from '../../../src/advertising/planner/place-names.ts';
import names from '../../../src/advertising/planner/words/place-names.json' with { type: 'json' };
import { businessCases, holeCases, hostileCases } from './cases/load.ts';

type Member = string | null;
const at = (country: string, region: Member, city: Member = null, postalCode: Member = null) =>
  englishPlace({ country, region, city, postalCode });

/** Letters, English name, Spanish name. */
const STATES = `AL Alabama Alabama|AK Alaska Alaska|AZ Arizona Arizona|AR Arkansas Arkansas
CA California California|CO Colorado Colorado|CT Connecticut Connecticut|DE Delaware Delaware
DC District_of_Columbia Distrito_de_Columbia|FL Florida Florida|GA Georgia Georgia
HI Hawaii Hawái|ID Idaho Idaho|IL Illinois Illinois|IN Indiana Indiana|IA Iowa Iowa
KS Kansas Kansas|KY Kentucky Kentucky|LA Louisiana Luisiana|ME Maine Maine|MD Maryland Maryland
MA Massachusetts Massachusetts|MI Michigan Míchigan|MN Minnesota Minnesota
MS Mississippi Misisipi|MO Missouri Misuri|MT Montana Montana|NE Nebraska Nebraska
NV Nevada Nevada|NH New_Hampshire Nuevo_Hampshire|NJ New_Jersey Nueva_Jersey
NM New_Mexico Nuevo_México|NY New_York Nueva_York|NC North_Carolina Carolina_del_Norte
ND North_Dakota Dakota_del_Norte|OH Ohio Ohio|OK Oklahoma Oklahoma|OR Oregon Oregón
PA Pennsylvania Pensilvania|RI Rhode_Island Rhode_Island|SC South_Carolina Carolina_del_Sur
SD South_Dakota Dakota_del_Sur|TN Tennessee Tennessee|TX Texas Tejas|UT Utah Utah
VT Vermont Vermont|VA Virginia Virginia|WA Washington Washington
WV West_Virginia Virginia_Occidental|WI Wisconsin Wisconsin|WY Wyoming Wyoming`
  .split(/[|\n]/)
  .map(
    (row) => row.split(' ').map((word) => word.replaceAll('_', ' ')) as [string, string, string],
  );

/** Forms that stand for two names of their kind and country: each is refused. */
const AMBIGUOUS = ['US regions carolina', 'US regions dakota'];

const lists = Object.entries(names).flatMap(([country, kinds]) =>
  Object.entries<Record<string, string[]>>(kinds).map(([kind, entries]) => ({
    country,
    kind,
    entries: Object.entries(entries),
  })),
);

describe('the rows of the rules', () => {
  it.each([
    [['US', null, 'Nueva York'], { region: null, city: 'New York' }],
    [['US', 'Nueva York'], { region: 'New York', city: null }],
    [['US', 'PA', 'Filadelfia'], { region: 'Pennsylvania', city: 'Philadelphia' }],
    [['US', 'FL', 'Tampa'], { region: 'Florida', city: 'Tampa' }],
    [['US', 'TX', 'San Antonio'], { region: 'Texas', city: 'San Antonio' }],
    [['US', 'NM', 'Española'], { region: 'New Mexico', city: 'Española' }],
    [['US', 'Carolina del Norte'], { region: 'North Carolina', city: null }],
    [['US', 'Pensilvania'], { region: 'Pennsylvania', city: null }],
    [['US', 'NC'], { region: 'North Carolina', city: null }],
    [['US', null, 'Ciudad de los Pinos'], null],
    [['US', 'Centro'], null],
    [['MX', null, 'Ciudad de México'], { region: null, city: 'Mexico City' }],
    [['MX', 'YUC', 'Mérida'], { region: 'Yucatán', city: 'Mérida' }],
    [['MX', null, 'Pueblo Quieto'], null],
    [['ES', null, 'Sevilla'], { region: null, city: 'Seville' }],
    [['ES', null, 'Zaragoza'], { region: null, city: 'Zaragoza' }],
    [['CA', 'QC', 'Montréal'], { region: 'Quebec', city: 'Montréal' }],
    [['DE', null, 'München'], null],
    [['DE', null, 'Munich'], null],
  ] as const)('%j', ([country, region, city = null], expected) => {
    expect(at(country, region, city)).toEqual(expected && { ...expected, postalCode: null });
  });
});

describe('englishPlace', () => {
  it('knows every state and DC by its letters, its English and its Spanish name', () => {
    expect(STATES).toHaveLength(51);
    expect(Object.keys(names.US.regions)).toEqual(STATES.map(([, english]) => english));
    for (const [letters, english, spanish] of STATES) {
      for (const form of [letters, english, spanish]) {
        expect(at('US', form)?.region, form).toBe(english);
      }
    }
  });

  it('knows the provinces of Canada, and all regions and 60 cities of Mexico and Spain', () => {
    const letters = 'AB BC MB NB NL NT NS NU ON PE QC SK YT'.split(' ');
    expect(letters.map((l) => at('CA', l)?.region)).toEqual(Object.keys(names.CA.regions));
    expect(Object.keys(names.MX.regions)).toHaveLength(32);
    expect(Object.keys(names.ES.regions)).toHaveLength(19);
    expect(Object.keys(names.MX.cities).length).toBeGreaterThanOrEqual(60);
    expect(Object.keys(names.ES.cities).length).toBeGreaterThanOrEqual(60);
    expect(Object.keys(names).sort()).toEqual(['CA', 'ES', 'MX', 'US']);
  });

  it('gives each English name and each other form of the table its English name', () => {
    for (const { country, kind, entries } of lists) {
      for (const [english, others] of entries) {
        for (const form of [english, ...others]) {
          if (AMBIGUOUS.includes(`${country} ${kind} ${comparable(form)}`)) continue;
          const found =
            kind === 'regions' ? at(country, form)?.region : at(country, null, form)?.city;
          expect(found, `${country} ${kind} ${form}`).toBe(english);
        }
      }
    }
  });

  it('writes no form twice within a kind and country but the ambiguous ones', () => {
    const twice = lists.flatMap(({ country, kind, entries }) => {
      const forms = entries.flatMap(([english, others]) => [english, ...others].map(comparable));
      return forms
        .filter((form, i) => forms.indexOf(form) !== i)
        .map((form) => `${country} ${kind} ${form}`);
    });
    expect(twice).toEqual(AMBIGUOUS);
  });

  it('refuses a form that stands for two names', () => {
    expect(at('US', 'Carolina')).toBeNull();
    expect(at('US', 'Dakota', 'Fargo')).toBeNull();
  });

  it('gives no larger region for a name that is also a part of it', () => {
    // Valencia is one of three provinces of its community, Newfoundland an island without
    // Labrador, Rioja a wine area across three communities.
    expect(at('ES', 'Valencia')).toBeNull();
    expect(at('ES', 'Rioja')).toBeNull();
    expect(at('CA', 'Newfoundland')).toBeNull();
    expect(at('CA', 'Terranova')).toBeNull();
    expect(at('ES', 'Comunidad Valenciana', 'Valencia')).toEqual({
      region: 'Valencian Community',
      city: 'Valencia',
      postalCode: null,
    });
    expect(at('CA', 'Terranova y Labrador')?.region).toBe('Newfoundland and Labrador');
  });

  it('leaves a Spanish name that is itself a place of the US as it stands', () => {
    for (const city of ['San Luis', 'San Pablo', 'Valencia', 'Guadalupe', 'Córdoba']) {
      expect(at('US', null, city)?.city).toBe(city);
    }
    expect(at('US', 'FL', 'Cabo Cañaveral')?.city).toBe('Cape Canaveral');
    expect(at('US', 'FL', 'Cayo Largo')?.city).toBe('Key Largo');
  });

  it.each(['US', 'CA', 'MX', 'ES', 'GB'])('has no region of an unknown name in %s', (country) => {
    expect(at(country, 'Comarca Quieta')).toBeNull();
    expect(at(country, 'Comarca Quieta', 'Madrid', '12345')).toBeNull();
  });

  it('keeps an unknown city only where the local name is the English one', () => {
    for (const country of ['US', 'CA', 'GB', 'IE', 'AU', 'NZ']) {
      expect(at(country, null, 'Quietford')?.city, country).toBe('Quietford');
    }
    for (const country of ['MX', 'ES', 'DE', '']) {
      expect(at(country, null, 'Quietford'), country).toBeNull();
    }
    expect(at('US', null, ' - ')).toBeNull();
  });

  it.each([
    'Nueva Quietud',
    'Puerto Nuevo',
    'Ciudad de Sol',
    'Condado de Lago',
    'Valle de Paz',
    'Playa del Norte',
    'Playa del Sur',
    'Quietud Occidental',
  ])('does not take the Spanish name %s for an English one', (city) => {
    expect(at('US', null, city)).toBeNull();
  });

  it('adds nothing and never touches a postal code', () => {
    expect(at('US', null, null, '33602')).toEqual({
      region: null,
      city: null,
      postalCode: '33602',
    });
    expect(at('MX', null, 'Mérida', 'C.P. 97000')).toEqual({
      region: null,
      city: 'Mérida',
      postalCode: 'C.P. 97000',
    });
  });

  it('names every place the cases expect', () => {
    // A region stands in a case by its letters or by its English name.
    const region = new Map([
      ...STATES.flatMap(([letters, english]) => [
        [letters, english],
        [english, english],
      ]),
      ['QC', 'Quebec'],
      ['YUC', 'Yucatán'],
    ] as [string, string][]);
    const unnamed: string[] = [];
    let seen = 0;
    for (const found of [...businessCases(), ...holeCases(), ...hostileCases()]) {
      const country = found.expected.place?.country ?? found.entity?.country ?? 'US';
      const places = found.expected.quotes.filter((q) => q.holds).map((q) => q.place);
      if (found.expected.place) places.push(found.expected.place);
      for (const { region: r, city, postalCode } of places) {
        seen += 1;
        const english = at(country, r, city, postalCode);
        if (english === null) unnamed.push(`${found.id} ${r ?? ''} ${city ?? ''}`);
        else {
          expect(english, found.id).toEqual({
            region: r === null ? null : region.get(r),
            city,
            postalCode,
          });
        }
      }
    }
    expect(seen).toBeGreaterThan(50);
    // The places of the cases that have no English name, stated: none.
    expect(unnamed).toEqual([]);
  });
});

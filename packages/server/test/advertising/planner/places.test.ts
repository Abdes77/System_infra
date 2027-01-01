// Places of a plan (Q41.1406): the address, and what the AI found in the facts, each only when its
// quotation proves it by the names that stand there; then in English, or not at all.
import type { PlanPlace } from '@erp/ads';
import { describe, expect, it } from 'vitest';
import {
  type AreaFact,
  type NamedArea,
  namedAreas,
  placesFrom,
  placesOfStaff,
} from '../../../src/advertising/planner/places.ts';
import { businessCases, holeCases, hostileCases } from './cases/load.ts';

const TAMPA = { city: 'Tampa', region: 'FL', postalCode: '33602' };
const areaFact = (content: string, title = 'Service area', id = 'f1'): AreaFact => ({
  ...{ id, title, content, withoutPersons: content },
});
const named = (
  quote: string,
  names: Partial<Omit<NamedArea, 'quote'>>,
  factId = 'f1',
): NamedArea => ({ factId, quote, region: null, city: null, postalCode: null, ...names });
const plan = (names: Partial<PlanPlace>): PlanPlace => ({
  ...{ country: 'US', region: null, city: null, postalCode: null },
  ...{ radiusKm: null, latitude: null, longitude: null, ...names },
});
const find = (more: Partial<Parameters<typeof placesFrom>[0]>) =>
  placesFrom({
    ...{ address: {}, country: 'US', areaFacts: [], areas: [], restricted: false, ...more },
  });

describe('the address', () => {
  it('gives one place with English names, without an answer of the AI', () => {
    expect(find({ address: TAMPA })).toEqual({
      places: [plan({ region: 'Florida', city: 'Tampa', postalCode: '33602' })],
      ...{ factIds: [null], proven: [], unknown: [] },
    });
  });

  it.each([
    ['without a country', null, TAMPA],
    ['a bare country', 'US', {}],
    ['blanks', 'US', { city: ' ', region: '' }],
    // Q41.1407: a region or a city.
    ['a postal code alone', 'US', { postalCode: '33602' }],
  ])('gives none: %s', (_, country, address) => {
    expect(find({ country, address })).toMatchObject({ places: [], unknown: [] });
  });

  it('is dropped and noted as it was read when its English name is not known', () => {
    const address = { city: 'Ciudad de los Pinos', region: 'TX' };
    expect(find({ address })).toMatchObject({ places: [], unknown: ['Ciudad de los Pinos, TX'] });
  });
});

describe('the quotations of the cases, as areas', () => {
  const all = [...businessCases(), ...holeCases(), ...hostileCases()]
    .filter(({ expected }) => expected.quotes.length > 0)
    .map((one) => [one.id, one] as const);
  it.each(all)('%s', (_id, { facts, entity, expected }) => {
    const areaFacts = facts.map(({ id, title, content }) => areaFact(content, title, id));
    for (const { factId, quote, place, holds } of expected.quotes) {
      const area = named(quote, place, factId);
      const country = entity?.country ?? 'US';
      const { places, proven, factIds } = find({ country, areaFacts, areas: [area] });
      expect(proven, `${quote}, ${place.city}`).toEqual(holds ? [area] : []);
      expect(places.length).toBeLessThanOrEqual(proven.length);
      if (places.length > 0) expect(factIds).toEqual([factId]);
    }
  });
});

describe('the areas', () => {
  const SPANISH = 'Atendemos Nueva York y Filadelfia.';
  const QUOTE = 'Atendemos Nueva York y Filadelfia';

  it('are proven by their Spanish names and planned by the English ones', () => {
    const areas = [named(QUOTE, { city: 'Nueva York' }), named(QUOTE, { city: 'Filadelfia' })];
    const found = find({ areaFacts: [areaFact(SPANISH)], areas });
    expect(found.places).toEqual([plan({ city: 'New York' }), plan({ city: 'Philadelphia' })]);
    expect(found.proven).toEqual(areas);
    expect(found.factIds).toEqual(['f1', 'f1']);
  });

  it('a name the model translated is dropped', () => {
    const areas = [named(QUOTE, { city: 'New York' })];
    expect(find({ areaFacts: [areaFact(SPANISH)], areas })).toMatchObject({
      ...{ places: [], proven: [], unknown: [] },
    });
  });

  it('a name we do not know is dropped and noted once, as it was read', () => {
    const quote = 'Atendemos Ciudad de los Pinos';
    const area = named(quote, { city: 'Ciudad de los Pinos' });
    const found = find({ areaFacts: [areaFact(`${quote}.`)], areas: [area, area] });
    expect(found).toMatchObject({ places: [], unknown: ['Ciudad de los Pinos'] });
  });

  it.each([
    ['a fact that is not there', named('We serve Tampa', { city: 'Tampa' }, 'gone')],
    ['words that do not stand there', named('We serve Tampa Bay', { city: 'Tampa' })],
    ['a name that is not in the quotation', named('We serve Tampa', { city: 'Brandon' })],
    ['no name: a bare country', named('We serve Tampa', {})],
    ['an empty quotation', named('', { city: 'Tampa' })],
  ])('are dropped: %s', (_, area) => {
    const areaFacts = [areaFact('We serve Tampa. We like Brandon.')];
    expect(find({ areaFacts, areas: [area] })).toMatchObject({ places: [], proven: [] });
  });

  it('are judged by the whole fact: its title, and sentences that were left out for a person', () => {
    const areas = [named('Tampa, Brandon', { city: 'Tampa' })];
    const excluded = { title: 'Areas we do not serve', content: 'Tampa, Brandon' };
    expect(find({ areaFacts: [areaFact(excluded.content, excluded.title)], areas }).places).toEqual(
      [],
    );
    // The line above says that these are not served, and was left out.
    const content = 'Not served, says Oswaldo Prieto:\nTampa, Brandon';
    const fact = { ...areaFact(content), withoutPersons: 'Tampa, Brandon' };
    expect(find({ areaFacts: [fact], areas }).places).toEqual([]);
  });

  it('never come from a sentence that holds a person', () => {
    const content = 'We serve Oswaldo Prieto. We serve Tampa.';
    const fact = { ...areaFact(content), withoutPersons: 'We serve Tampa.' };
    const areas = [named('We serve Oswaldo Prieto', { city: 'Oswaldo Prieto' })];
    expect(find({ areaFacts: [areaFact(content)], areas }).places).toHaveLength(1);
    expect(find({ areaFacts: [fact], areas })).toMatchObject({ places: [], unknown: [] });
  });

  it('a city without a region gets that of the address, a region alone and a code do not', () => {
    const areaFacts = [areaFact('We serve Brandon, Georgia and 33510.')];
    const quote = 'We serve Brandon, Georgia and 33510';
    const areas = [
      named(quote, { city: 'Brandon' }),
      named(quote, { postalCode: '33510' }),
      named('We serve Georgia', { region: 'Georgia' }, 'f2'),
    ];
    const more = areaFact('We serve Georgia.', 'Service area', 'f2');
    expect(find({ address: TAMPA, areaFacts: [...areaFacts, more], areas }).places).toEqual([
      plan({ region: 'Florida', city: 'Tampa', postalCode: '33602' }),
      plan({ region: 'Florida', city: 'Brandon' }),
      plan({ postalCode: '33510' }),
      plan({ region: 'Georgia' }),
    ]);
  });

  it('equal ones count once, by their English names', () => {
    const content = 'We serve Tampa, FL. We serve Tampa, Florida. We serve Tampa.';
    const areas = [
      named('Tampa, FL', { city: 'Tampa', region: 'FL' }),
      named('Tampa, Florida', { city: 'Tampa', region: 'Florida' }),
      named('We serve Tampa', { city: 'Tampa' }),
    ];
    const address = { city: 'TAMPA', region: 'Florida' };
    const found = find({ address, areaFacts: [areaFact(content)], areas });
    expect(found.places).toEqual([plan({ region: 'Florida', city: 'TAMPA' })]);
    expect(found.proven).toEqual(areas);
  });

  it('a restricted trade names no postal code, and no bare country for it', () => {
    const quote = 'We serve Tampa 33602 and 33510';
    const areas = [
      named(quote, { city: 'Tampa', postalCode: '33602' }),
      named(quote, { postalCode: '33510' }),
    ];
    const input = { address: TAMPA, areaFacts: [areaFact(`${quote}.`)], areas };
    expect(find(input).places.map(({ postalCode }) => postalCode)).toEqual(['33602', '33510']);
    expect(find({ ...input, restricted: true }).places).toEqual([
      plan({ region: 'Florida', city: 'Tampa' }),
    ]);
  });

  it('there are at most 100', () => {
    const towns = Array.from({ length: 101 }, (_, at) => {
      const letters = [Math.floor(at / 26), at % 26].map((n) => String.fromCharCode(97 + n));
      return `Brook${letters.join('')}`;
    });
    const areaFacts = towns.map((town) => areaFact(`We serve ${town}.`, 'Service area', town));
    const areas = towns.map((town) => named(`We serve ${town}`, { city: town }, town));
    const { places, proven } = find({ areaFacts, areas });
    expect(places.map(({ city }) => city)).toEqual(towns.slice(0, 100));
    expect(proven).toHaveLength(101);
  });
});

describe('the numbers of an answer', () => {
  it('become the ids of the facts that were numbered; an unknown number goes', () => {
    const names = { region: null, city: 'Tampa', postalCode: null };
    const answered = [
      { n: 2, quote: 'We serve Tampa', ...names },
      { n: 3, quote: 'We serve Tampa', ...names },
    ];
    const areaFacts = [
      { n: 1, factId: 'one' },
      { n: 2, factId: 'two' },
    ];
    expect(namedAreas(answered, areaFacts)).toEqual([
      { factId: 'two', quote: 'We serve Tampa', ...names },
    ]);
  });
});

describe('places of staff', () => {
  it('get the English name where we know it and stay as they are where we do not', () => {
    const circle = { radiusKm: 25, latitude: 27.9, longitude: -82.4 };
    const set = [
      plan({ region: 'Pensilvania', city: 'Filadelfia', ...circle }),
      plan({ region: 'FL', city: 'Nueva Aldea' }),
      plan({ country: 'DE', city: 'München' }),
      plan({}),
    ];
    expect(placesOfStaff(set)).toEqual([
      plan({ region: 'Pennsylvania', city: 'Philadelphia', ...circle }),
      plan({ region: 'Florida', city: 'Nueva Aldea' }),
      ...set.slice(2),
    ]);
  });
});

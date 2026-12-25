// @vitest-environment node
// Which places need the two European names (Q41.1547, 1), against `cases/countries.json`, and whether
// a place by its id lies in the United States.
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES } from '../../../../../ads-wire-meta/src/index.ts';
import { fixtureFiles } from '../../../../../ads-wire-meta/test/fixture-files.ts';
import {
  EUROPE,
  isUsPlace,
  NEAR_EUROPE,
  needsEuropeanNames,
} from '../../../../src/advertising/platforms/meta/countries.ts';
import { countries } from './cases/judgments.ts';

const all = countries().countries;
const codesOf = (flag: 'europe' | 'near') => all.filter((c) => c[flag]).map((c) => c.code);
const each = it.each(all.map((c) => [c.code, c] as const));
const country = (code: string) => ({ country: code, radiusKm: null });
const circle = (code: string) => ({ country: code, radiusKm: 80 });

describe('the two lists', () => {
  it('are those of countries.json', () => {
    expect([...EUROPE].sort()).toEqual(codesOf('europe').sort());
    expect([...NEAR_EUROPE].sort()).toEqual(codesOf('near').sort());
    expect(EUROPE.size).toBe(34);
  });

  it('hold the 34 codes of the wire’s note about an ad set', () => {
    const { note } = WIRE_NOTES.createAdGroup;
    const sentence = /Europe: an ad set shown in (.*?) needs a beneficiary/.exec(note)?.[1] ?? '';
    const named = sentence.match(/\b[A-Z]{2}\b/g) ?? [];
    expect(named.sort()).toEqual([...EUROPE].sort());
  });
});

describe('needsEuropeanNames', () => {
  each('%s alone', (code, c) => {
    expect(needsEuropeanNames([country(code)])).toBe(c.europe);
    expect(needsEuropeanNames([circle(code)])).toBe(c.europe || c.near);
  });

  it('takes one such place among others', () => {
    expect(needsEuropeanNames([country('US'), country('ES')])).toBe(true);
    expect(needsEuropeanNames([country('US'), circle('CH')])).toBe(true);
    expect(needsEuropeanNames([country('CH'), circle('US')])).toBe(false);
    expect(needsEuropeanNames([country('US'), country('BR')])).toBe(false);
    expect(needsEuropeanNames([])).toBe(false);
  });

  it('says no for a country the lists do not know', () => {
    expect(needsEuropeanNames([country('ZZ'), circle('QQ')])).toBe(false);
  });
});

describe('isUsPlace', () => {
  const us = (id: string, label = '') => isUsPlace({ id, label });

  it.each(['country:US', 'region:US:3847', 'city:US:2430536', 'zip:US:94304', 'zip:US:94304-1234'])(
    'takes %s',
    (id) => {
      expect(us(id)).toBe(true);
    },
  );

  it.each([
    '',
    'US',
    'country:us',
    'country:USA',
    'country:US:1',
    'country:PR',
    'country:GU',
    'country:VI',
    'zip:PR:00601',
    'city:US:',
    'city:US:x',
    'city:US:1:FR',
    'city:CA:2490299',
    'region:US:',
    'zip:US:',
    'zip:US: 94304',
    'zip:US:1,FR:75001',
    'xcity:US:1',
    ' city:US:1',
    'city:US:1 ',
    'city:US:1\n',
    'country:US\ncountry:FR',
    'street:US:1',
    '6003107902433',
  ])('does not take %j, whatever it is called', (id) => {
    expect(us(id, 'United States')).toBe(false);
  });

  it('never throws', () => {
    for (const id of [undefined, null, 1, {}, ['country:US'], Symbol('country:US')]) {
      expect(isUsPlace({ id: id as string, label: '' })).toBe(false);
    }
    expect(isUsPlace(undefined as never)).toBe(false);
  });

  it('takes each place that the search of the wire’s fixtures answers', () => {
    const ids = fixtureFiles<{ value?: { id: string }[] }>('answer')
      .filter(([path]) => path.startsWith('findTargets/'))
      .flatMap(([, fixture]) => fixture.value ?? [])
      .map(({ id }) => id);
    // The answers hold one interest and one subcity, which is left out; the rest are places of the US.
    expect(ids).toContain('zip:US:94304');
    for (const id of ids) expect(us(id), id).toBe(id.includes(':US'));
  });

  it('takes no country but the US', () => {
    for (const { code } of all) {
      expect(us(`country:${code}`, 'United States'), code).toBe(code === 'US');
    }
  });
});

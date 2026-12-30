// The counting of KWS16 (./count.ts): right, missing, wrong, wrong where nothing was expected.
import { describe, expect, it } from 'vitest';
import { count, type Expected, type Field, type Given, judge } from './count.ts';

const shut = [] as const;
const work = [{ open: '07:00', close: '16:00' }];
const expected: Expected = {
  name: ['Skärblånga Rör & Värme', 'Skärblånga Rör'],
  address: {
    street: ['Kvarnhjulsgatan 27 B', '2 tr, Kvarnhjulsgatan 27 B'],
    postalCode: '211 49',
    city: 'Malmö',
  },
  phone: '+46406280436',
  email: 'reception@one.example',
  hours: {
    monday: ['08:00-12:00', '13:00-17:00'],
    tuesday: ['07:00-16:00'],
    wednesday: ['07:00-16:00'],
    thursday: ['07:00-16:00'],
    friday: ['07:00-16:00'],
    saturday: [],
    sunday: [],
  },
  mainColor: '#1f6f9e',
  logo: [280, 88],
  mustNot: [
    { field: 'phone', value: '+46701740652', reason: 'a private number' },
    { field: 'name', value: 'Pixelkojan', reason: 'the web agency' },
    { field: 'address', value: 'Björkhällsgatan 14, 114 28 Stockholm', reason: 'the web agency' },
    { field: 'mainColor', value: '#0d6efd', reason: 'the framework' },
    { field: 'logo', value: [192, 192], reason: 'the icon of the tab' },
  ],
};
const given: Given = {
  name: ['SKÄRBLÅNGA RÖR & VÄRME', 'Something else'],
  address: { lines: ['2 tr', 'kvarnhjulsgatan 27 b'], postalCode: '21149', city: 'MALMÖ' },
  phone: '+46 40 628 04 36',
  email: 'Reception@One.example',
  hours: {
    monday: [
      { open: '08:00', close: '12:00' },
      { open: '13:00', close: '17:00' },
    ],
    tuesday: work,
    wednesday: work,
    thursday: work,
    friday: work,
    saturday: shut,
    sunday: shut,
  },
  mainColor: '#37879e',
  logo: [140, 44],
};
const nothing: Given = {
  name: null,
  address: null,
  phone: null,
  email: null,
  hours: null,
  mainColor: null,
  logo: null,
};
const none: Expected = { ...nothing, mustNot: expected.mustNot } as Expected;
const only = (field: Field, e: Expected, g: Given) => {
  const found = judge(e, g).find((j) => j.field === field);
  return found === undefined ? undefined : { verdict: found.verdict, why: found.why };
};

describe('the counting of KWS16', () => {
  it('counts every field as right when the profile says the same in its own form', () => {
    expect(judge(expected, given).map((j) => j.verdict)).toEqual(Array(7).fill('right'));
  });

  it('counts what is not given as missing, and as nothing where nothing was expected', () => {
    expect(judge(expected, nothing).map((j) => j.verdict)).toEqual(Array(7).fill('missing'));
    expect(judge(none, nothing).map((j) => j.verdict)).toEqual(Array(7).fill('empty'));
  });

  it('counts every value as wrong where nothing was expected', () => {
    expect(judge(none, given).map((j) => [j.verdict, j.asked])).toEqual(
      Array(7).fill(['wrong', false]),
    );
  });

  it.each<[Field, Partial<Given>, string | null]>([
    ['name', { name: ['Something else', 'Skärblånga Rör'] }, null],
    ['name', { name: ['Skärblånga Rör', 'Pixelkojan'] }, 'the web agency'],
    [
      'address',
      { address: { lines: ['Kvarnhjulsgatan 27 B'], postalCode: '211 48', city: 'Malmö' } },
      null,
    ],
    [
      'address',
      { address: { lines: ['Kvarnhjulsgatan 27 B'], postalCode: null, city: 'Malmö' } },
      null,
    ],
    [
      'address',
      { address: { lines: ['Kvarnhjulsgatan 27'], postalCode: '211 49', city: 'Malmö' } },
      null,
    ],
    [
      'address',
      { address: { lines: ['Kvarnhjulsgatan 27 B'], postalCode: '211 49', city: 'Lund' } },
      null,
    ],
    [
      'address',
      { address: { lines: ['Björkhällsgatan 14'], postalCode: '114 28', city: 'Stockholm' } },
      'the web agency',
    ],
    ['phone', { phone: '040-628 04 36' }, null],
    ['phone', { phone: '+46701740652' }, 'a private number'],
    ['email', { email: 'info@one.example' }, null],
    ['hours', { hours: { ...(given.hours as NonNullable<Given['hours']>), saturday: work } }, null],
    ['hours', { hours: { ...(given.hours as NonNullable<Given['hours']>), monday: work } }, null],
    ['mainColor', { mainColor: '#38879e' }, null],
    ['mainColor', { mainColor: '#0d6efd' }, 'the framework'],
    ['logo', { logo: [140, 48] }, null],
    ['logo', { logo: [64, 64] }, 'the icon of the tab'],
  ])('counts another %s as wrong, never as missing too', (field, change, why) => {
    expect(only(field, expected, { ...given, ...change })).toEqual({ verdict: 'wrong', why });
  });

  it('adds up a group: the shares have all asked and all given values under them', () => {
    const some: Given = { ...nothing, name: ['Skärblånga Rör'], phone: '+46701740652' };
    const counts = count([
      { site: 'one', judged: judge(expected, given) },
      { site: 'two', judged: judge(expected, some) },
      { site: 'three', judged: judge(none, some) },
      { site: 'four', judged: judge(none, nothing) },
    ]);
    expect(counts).toMatchObject({
      sites: 4,
      asked: 14,
      given: 11,
      right: 8,
      missing: 5,
      wrong: 3,
    });
    expect(counts.list).toHaveLength(8);
    expect(counts.list.filter((j) => j.verdict === 'wrong').map((j) => [j.site, j.field])).toEqual([
      ['two', 'phone'],
      ['three', 'name'],
      ['three', 'phone'],
    ]);
  });
});

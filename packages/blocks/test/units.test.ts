// The unit tree of the unit fields (step TUI02S04a): `unitOptions` puts the units of
// `org.unitsList` in tree order with their depth and path; `searchUnits` searches the path.
import { describe, expect, it } from 'vitest';
import { searchUnits, type UnitNode, unitOptions } from '../src';

const unit = (
  id: string,
  name: string | Record<string, string>,
  parentId: string | null = null,
  archived = false,
): UnitNode => ({
  id,
  parentId,
  name: typeof name === 'string' ? { en: name } : name,
  archived,
});

const lines = (units: readonly UnitNode[], lang = 'en') =>
  unitOptions(units, lang).map((o) => `${'  '.repeat(o.depth)}${o.path.at(-1)}`);
const paths = (units: readonly UnitNode[], query: string, lang = 'en') =>
  searchUnits(unitOptions(units, lang), query).map((o) => o.path.join(' / '));

const NORDIC = [
  unit('4', 'Service', '1'),
  unit('2', 'Sales', '1'),
  unit('3', 'Field team', '2'),
  unit('1', 'Oslo'),
  unit('5', 'Bergen', null, true),
];

describe('unitOptions', () => {
  it('puts parents before the units below them and siblings by name', () => {
    expect(unitOptions(NORDIC, 'en')).toEqual([
      { id: '5', name: { en: 'Bergen' }, path: ['Bergen'], depth: 0, archived: true },
      { id: '1', name: { en: 'Oslo' }, path: ['Oslo'], depth: 0, archived: false },
      { id: '2', name: { en: 'Sales' }, path: ['Oslo', 'Sales'], depth: 1, archived: false },
      {
        id: '3',
        name: { en: 'Field team' },
        path: ['Oslo', 'Sales', 'Field team'],
        depth: 2,
        archived: false,
      },
      { id: '4', name: { en: 'Service' }, path: ['Oslo', 'Service'], depth: 1, archived: false },
    ]);
  });

  it('gives nothing for no units and leaves its input as it was', () => {
    expect(unitOptions([], 'en')).toEqual([]);
    const before = structuredClone(NORDIC);
    unitOptions(NORDIC, 'en');
    expect(NORDIC).toEqual(before);
  });

  it("orders and names in the reader's language, by that language's alphabet", () => {
    const units = [
      unit('1', { en: 'Accounts', sv: 'Ömse' }),
      unit('2', { en: 'Zone', sv: 'Zon' }),
      unit('3', { en: 'Only English' }),
      unit('4', { en: 'Ärende' }),
    ];
    expect(lines(units, 'en')).toEqual(['Accounts', 'Ärende', 'Only English', 'Zone']);
    // In Swedish the letters Ä and Ö come after Z.
    expect(lines(units, 'sv')).toEqual(['Only English', 'Zon', 'Ärende', 'Ömse']);
  });

  it('keeps units of equal names apart by their path, always in the same order', () => {
    const units = [
      unit('b2', 'Sales', 'b'),
      unit('a2', 'Sales', 'a'),
      unit('b', 'Bergen'),
      unit('a', 'Alta'),
      unit('b1', 'Sales', 'b'),
    ];
    const options = unitOptions(units, 'en');
    expect(options.map((o) => o.id)).toEqual(['a', 'a2', 'b', 'b1', 'b2']);
    expect(options.map((o) => o.path.join(' / '))).toEqual([
      'Alta',
      'Alta / Sales',
      'Bergen',
      'Bergen / Sales',
      'Bergen / Sales',
    ]);
    expect(unitOptions([...units].reverse(), 'en')).toEqual(options);
  });

  it('puts a unit whose parent is missing at the top, with what is below it', () => {
    const units = [unit('2', 'Sales', 'gone'), unit('3', 'Field team', '2'), unit('1', 'Oslo')];
    expect(lines(units)).toEqual(['Oslo', 'Sales', '  Field team']);
  });

  it('ends on a cycle and leaves no unit out', () => {
    const units = [
      unit('1', 'Oslo'),
      unit('a', 'Alpha', 'c'),
      unit('b', 'Beta', 'a'),
      unit('c', 'Gamma', 'b'),
      unit('s', 'Self', 's'),
    ];
    expect(lines(units)).toEqual(['Oslo', 'Alpha', '  Beta', '    Gamma', 'Self']);
  });

  it('names a unit without a name with nothing, never with its id', () => {
    expect(unitOptions([unit('the-id', {})], 'en')[0]?.path).toEqual(['']);
  });

  it('holds 1,000 units, wide and as one chain', () => {
    const wide = Array.from({ length: 1000 }, (_, i) =>
      unit(`u${i}`, `Unit ${String(i).padStart(4, '0')}`, i < 10 ? null : `u${i % 10}`),
    );
    const options = unitOptions(wide.reverse(), 'en');
    expect(options).toHaveLength(1000);
    expect(new Set(options.map((o) => o.id)).size).toBe(1000);
    expect(options.filter((o) => o.depth === 0)).toHaveLength(10);
    expect(options.slice(0, 3).map((o) => o.path)).toEqual([
      ['Unit 0000'],
      ['Unit 0000', 'Unit 0010'],
      ['Unit 0000', 'Unit 0020'],
    ]);
    expect(searchUnits(options, 'unit 0999').map((o) => o.id)).toEqual(['u999']);

    const chain = Array.from({ length: 1000 }, (_, i) =>
      unit(`c${i}`, 'Level', i === 0 ? null : `c${i - 1}`),
    );
    expect(unitOptions(chain, 'en').at(-1)).toMatchObject({ id: 'c999', depth: 999 });
  });
});

describe('searchUnits', () => {
  const units = [
    unit('1', 'Zürich'),
    unit('2', 'Équipe terrain', '1'),
    unit('3', 'Verkauf', '1'),
    unit('4', 'القاهِرة'),
    unit('5', 'कि'),
  ];

  it('gives every unit for an empty query', () => {
    expect(searchUnits(unitOptions(units, 'en'), '  ')).toEqual(unitOptions(units, 'en'));
  });

  it('finds without accents or case, on either side', () => {
    expect(paths(units, 'EQUIPE')).toEqual(['Zürich / Équipe terrain']);
    expect(paths(units, 'vèrkauf')).toEqual(['Zürich / Verkauf']);
    expect(paths(units, 'القاهرة')).toEqual(['القاهِرة']);
    // A vowel sign of Devanagari is no accent.
    expect(paths(units, 'कि')).toEqual(['कि']);
    expect(paths(units, 'की')).toEqual([]);
  });

  it('finds the units below a unit by its name, in tree order', () => {
    expect(paths(units, 'zur')).toEqual(['Zürich', 'Zürich / Équipe terrain', 'Zürich / Verkauf']);
  });

  it('wants every word of the query, wherever it stands in the path', () => {
    expect(paths(units, 'verk zurich')).toEqual(['Zürich / Verkauf']);
    expect(paths(units, 'Zurich / Verkauf')).toEqual(['Zürich / Verkauf']);
    expect(paths(units, 'zurich oslo')).toEqual([]);
  });
});

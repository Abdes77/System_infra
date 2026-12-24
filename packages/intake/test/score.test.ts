// The scorer, tried with made-up implementations. It says nothing about a real one.
import { describe, expect, it } from 'vitest';
import type { ColumnProfile, SourceTable } from '../src/index.ts';
import { FIXTURES, type FixtureTable, HELD_OUT } from './fixtures/index.ts';
import {
  type Detect,
  kindFailures,
  LIMITS,
  type Mapped,
  mappingFailures,
  scoreKinds,
  scoreMapping,
} from './score.ts';

const byName = new Map(FIXTURES.map((fixture) => [fixture.name, fixture]));
const fixtureOf = (table: SourceTable) => byName.get(table.name) as FixtureTable;
const open = FIXTURES.filter((fixture) => !HELD_OUT.includes(fixture));
const columnsOf = (tables: FixtureTable[]) => tables.flatMap((fixture) => fixture.expect);
const withField = (tables: FixtureTable[]) =>
  columnsOf(tables).filter(({ field }) => field !== null).length;

const profile = (over: Partial<ColumnProfile>): ColumnProfile => ({
  index: 0,
  name: '',
  filled: 0,
  distinct: 0,
  kind: 'text',
  confidence: 1,
  examples: [],
  ...over,
});
const detectAsExpected: Detect = (table) =>
  fixtureOf(table).expect.map(({ kind, format }) => profile({ kind, format }));
const mapAsExpected = (table: SourceTable): Mapped => {
  const { type, expect: columns } = fixtureOf(table);
  return { typeKey: type, fields: columns.map(({ field }) => field) };
};
/** `map` with another answer for one table. */
const instead = (fixture: FixtureTable, answer: (right: Mapped) => Mapped) => (t: SourceTable) =>
  t.name === fixture.name ? answer(mapAsExpected(t)) : mapAsExpected(t);
const openPerson = open.find(({ type }) => type === 'person') as FixtureTable;
const heldOutTable = HELD_OUT[0] as FixtureTable;

const floor1 = (part: number, whole: number) => Math.floor((1000 * part) / whole) / 10;
const ceil1 = (part: number, whole: number) => Math.ceil((1000 * part) / whole) / 10;

describe('the scorer', () => {
  it('limits: the figures of KIMP2a and KIMP2b', () => {
    expect(LIMITS).toEqual({ kinds: 95, right: 60, wrong: 2, type: 80 });
  });

  it('score: the expectation itself is right everywhere', () => {
    const kinds = scoreKinds(detectAsExpected);
    const columns = columnsOf(FIXTURES).length;
    expect(kinds.all).toEqual({ columns, right: columns, share: 100 });
    expect(kinds.heldOut.columns).toBe(columnsOf(HELD_OUT).length);
    expect(kinds.heldOut.share).toBe(100);
    expect(kinds.misses).toEqual([]);
    expect(kindFailures(detectAsExpected)).toEqual([]);

    const mapping = scoreMapping(mapAsExpected);
    const fields = withField(FIXTURES);
    expect(mapping.all).toEqual({
      withField: fields,
      right: fields,
      wrong: 0,
      rightShare: 100,
      wrongShare: 0,
      tables: FIXTURES.length,
      typeRight: FIXTURES.length,
      typeShare: 100,
    });
    expect(mapping.heldOut.withField).toBe(withField(HELD_OUT));
    expect(mapping.misses).toEqual([]);
    expect(mappingFailures(mapAsExpected)).toEqual([]);
  });

  it('score: nothing found is not right and not wrong', () => {
    const kinds = scoreKinds(() => []);
    expect([kinds.all.right, kinds.all.share, kinds.heldOut.share]).toEqual([0, 0, 0]);
    expect(kinds.misses).toHaveLength(columnsOf(open).length);
    expect(kindFailures(() => [])).toEqual([
      'kinds, all: 0 %, at least 95 % wanted',
      'kinds, held out: 0 %, at least 95 % wanted',
    ]);

    const nothing = () => ({ typeKey: null, fields: [] });
    const { all } = scoreMapping(nothing);
    expect([all.right, all.wrong, all.rightShare, all.wrongShare]).toEqual([0, 0, 0, 0]);
    expect(all.typeRight).toBe(FIXTURES.filter(({ type }) => type === null).length);
    expect(mappingFailures(nothing).map((line) => line.split(':')[0])).toEqual([
      'right fields, all',
      'right type, all',
      'right fields, held out',
      'right type, held out',
    ]);
  });

  it('score: one wrong field counts against the columns that have a field, and is rounded up', () => {
    const c = openPerson.expect.findIndex(({ field }) => field === null);
    const map = instead(openPerson, (right) => ({
      ...right,
      fields: right.fields.map((field, index) => (index === c ? 'note' : field)),
    }));
    const { all, heldOut, misses } = scoreMapping(map);
    const fields = withField(FIXTURES);
    expect([all.right, all.wrong]).toEqual([fields, 1]);
    expect(all.wrongShare).toBe(ceil1(1, fields));
    expect(heldOut.wrong).toBe(0);
    expect(misses).toEqual([`${openPerson.id} "${openPerson.columns[c]}" expected null got note`]);
  });

  it('score: too many wrong fields fail, also when enough others are right', () => {
    // Every column without a field gets one: all right ones stay right.
    const map = (table: SourceTable): Mapped => {
      const { typeKey, fields } = mapAsExpected(table);
      return { typeKey, fields: fields.map((field) => field ?? 'note') };
    };
    const { all, heldOut } = scoreMapping(map);
    expect([all.rightShare, heldOut.rightShare]).toEqual([100, 100]);
    expect(mappingFailures(map)).toEqual([
      `wrong fields, all: ${all.wrongShare} %, at most 2 % allowed`,
      `wrong fields, held out: ${heldOut.wrongShare} %, at most 2 % allowed`,
    ]);
  });

  it('score: another field than the expected one is a wrong one and not a right one', () => {
    const c = openPerson.expect.findIndex(({ field }) => field !== null);
    const map = instead(openPerson, (right) => ({
      ...right,
      fields: right.fields.map((field, index) => (index === c ? 'created' : field)),
    }));
    const { all } = scoreMapping(map);
    const fields = withField(FIXTURES);
    expect([all.right, all.wrong]).toEqual([fields - 1, 1]);
    expect(all.rightShare).toBe(floor1(fields - 1, fields));
  });

  it('score: the right fields of a wrong type are wrong', () => {
    const map = instead(openPerson, (right) => ({ ...right, typeKey: 'sale' }));
    const { all, misses } = scoreMapping(map);
    const fields = withField(FIXTURES);
    const ofTable = withField([openPerson]);
    expect([all.right, all.wrong]).toEqual([fields - ofTable, ofTable]);
    expect(all.typeRight).toBe(FIXTURES.length - 1);
    expect(all.typeShare).toBe(floor1(FIXTURES.length - 1, FIXTURES.length));
    expect(misses).toEqual([`${openPerson.id} type expected person got sale`]);
  });

  it('score: a kind needs every member of its format, the word lists in any order', () => {
    const change = (kind: string, over: (format: object) => object) =>
      scoreKinds((table) =>
        detectAsExpected(table).map((one) =>
          one.kind === kind ? { ...one, format: over(one.format ?? {}) } : one,
        ),
      );
    const count = (kind: string) =>
      columnsOf(FIXTURES).filter((column) => column.kind === kind).length;
    const missed = ({ all }: ReturnType<typeof scoreKinds>) => all.columns - all.right;

    expect(missed(change('text', () => ({})))).toBe(0);
    expect(missed(change('text', () => ({ decimal: undefined })))).toBe(0);
    expect(missed(change('text', () => ({ separator: ';' })))).toBe(count('text'));
    expect(missed(change('dateTime', () => ({})))).toBe(count('dateTime'));
    const twice = (format: { trueValues?: string[] }) => ({
      ...format,
      trueValues: [...(format.trueValues ?? []), ...(format.trueValues ?? [])],
    });
    expect(missed(change('boolean', twice))).toBe(0);
    expect(missed(change('boolean', (format) => ({ ...format, trueValues: [] })))).toBe(
      count('boolean'),
    );
    const line = change('dateTime', () => ({})).misses[0];
    expect(line).toMatch(/^\S+ ".+" expected dateTime \{"date":".+"\} got dateTime$/);
  });

  it('held-out: a miss there counts and is not listed', () => {
    const kinds = scoreKinds((table) =>
      table.name === heldOutTable.name ? [] : detectAsExpected(table),
    );
    expect(kinds.all.columns - kinds.all.right).toBe(heldOutTable.columns.length);
    expect(kinds.heldOut.columns - kinds.heldOut.right).toBe(heldOutTable.columns.length);
    expect(kinds.misses).toEqual([]);

    const map = instead(heldOutTable, (right) => ({ ...right, typeKey: null }));
    const mapping = scoreMapping(map);
    expect(mapping.heldOut.typeRight).toBe(HELD_OUT.length - 1);
    expect(mapping.heldOut.wrong).toBe(withField([heldOutTable]));
    expect(mapping.misses).toEqual([]);
  });
});

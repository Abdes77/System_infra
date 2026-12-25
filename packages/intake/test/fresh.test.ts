// The fresh tables are valid fixtures. Nothing here runs the code they will measure.
import { describe, expect, it } from 'vitest';
import { assertTable } from '../src/index.ts';
import { FRESH } from './fixtures/fresh/index.ts';
import { FIXTURES, toTable } from './fixtures/index.ts';
import { TARGETS } from './fixtures/targets.ts';
import type { FixtureTable } from './fixtures/types.ts';

const GROUPS = ['english', 'swedish', 'mixed'] as const;
const BARE = ['Name', 'Namn'];

const inGroup = (group: FixtureTable['group']) => FRESH.filter((one) => one.group === group);
const ofType = (type: FixtureTable['type']) => FRESH.filter((one) => one.type === type);
const withField = (tables: FixtureTable[]) =>
  tables.flatMap((one) => one.expect).filter((column) => column.field !== null).length;
const hasBareName = (one: FixtureTable) => one.columns.some((name) => BARE.includes(name));

describe('fresh tables', () => {
  it('fresh: count of tables', () => {
    expect(FRESH.length).toBeGreaterThanOrEqual(21);
    for (const group of GROUPS) {
      expect(inGroup(group).length, group).toBeGreaterThanOrEqual(7);
      expect(
        inGroup(group).some((one) => one.type === null),
        group,
      ).toBe(true);
    }
    for (const type of ['person', 'organisation', 'sale'] as const) {
      expect(ofType(type).length, type).toBeGreaterThanOrEqual(6);
    }
    expect(ofType(null).length).toBeGreaterThanOrEqual(3);

    const ids = FRESH.map((one) => one.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !id.startsWith('fresh-'))).toEqual([]);
    const earlier = new Set(FIXTURES.map((one) => one.id));
    expect(ids.filter((id) => earlier.has(id))).toEqual([]);
    expect(FRESH.filter((one) => FIXTURES.includes(one)).map((one) => one.id)).toEqual([]);
  });

  it('fresh: count of columns', () => {
    expect(FRESH.flatMap((one) => one.columns).length).toBeGreaterThanOrEqual(190);
    for (const one of FRESH) {
      expect(one.columns.length, one.id).toBeGreaterThanOrEqual(5);
      expect(one.columns.length, one.id).toBeLessThanOrEqual(16);
    }
    expect(withField(FRESH)).toBeGreaterThanOrEqual(120);
    for (const group of GROUPS) {
      expect(withField(inGroup(group)), group).toBeGreaterThanOrEqual(30);
    }
  });

  it('fresh: count of bare names', () => {
    const people = ofType('person').filter(hasBareName);
    expect(people.length).toBeGreaterThanOrEqual(3);
    for (const group of GROUPS) {
      expect(
        people.some((one) => one.group === group),
        group,
      ).toBe(true);
    }
    for (const one of people) {
      one.columns.forEach((name, c) => {
        if (BARE.includes(name)) expect(one.expect[c]?.field, one.id).toBeNull();
      });
    }
    const employer = (name: string) => name === 'Company' || name === 'Företag';
    expect(people.some((one) => one.columns.some(employer))).toBe(true);
    expect(ofType('organisation').filter(hasBareName).length).toBeGreaterThanOrEqual(1);
  });

  it('fresh: rows', () => {
    for (const one of FRESH) {
      const table = toTable(one);
      expect(() => assertTable(table), one.id).not.toThrow();
      expect(one.expect.length, one.id).toBe(one.columns.length);
      expect(table.rows.length, one.id).toBeGreaterThanOrEqual(10);
      table.rows.forEach((row, r) => {
        expect(row.length, `${one.id} row ${r + 1}`).toBe(one.columns.length);
      });
    }
  });

  it('fresh: fields', () => {
    for (const one of FRESH) {
      const given = one.expect.filter((column) => column.field !== null);
      const keys = given.map((column) => column.field);
      expect(new Set(keys).size, `${one.id}: a field twice`).toBe(keys.length);
      if (one.type === null) {
        expect(keys, one.id).toEqual([]);
        continue;
      }
      const target = TARGETS.find((type) => type.key === one.type);
      for (const column of given) {
        const field = target?.fields.find((candidate) => candidate.key === column.field);
        const label = `${one.id} ${column.field}`;
        expect(field, label).toBeDefined();
        expect(field?.writable, label).toBe(true);
        expect(['reference', 'multiReference'], label).not.toContain(field?.type);
        if (field?.type === 'user') expect(column.kind, label).toBe('email');
      }
    }
  });

  it('fresh: no table repeats the headers of an earlier one', () => {
    // The order of the columns, capitals and spaces at the ends do not make a new table.
    const key = (one: FixtureTable) =>
      JSON.stringify(one.columns.map((name) => name.trim().toLowerCase()).sort());
    const seen = new Set(FIXTURES.map(key));
    const repeated: string[] = [];
    for (const one of FRESH) {
      if (seen.has(key(one))) repeated.push(one.id);
      seen.add(key(one));
    }
    expect(repeated).toEqual([]);
  });
});

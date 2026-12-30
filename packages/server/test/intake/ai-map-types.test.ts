// The type the model says a table holds (TIMPAS03B, Q40.63): which answers are taken, that the
// rules then map the table as if they had known, and what of it the plan can take.

import { closeConnections } from '@erp/db/testing';
import {
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
} from '@erp/intake';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGLISH } from '../../../intake/test/fixtures/tables/english.ts';
import { MIXED } from '../../../intake/test/fixtures/tables/mixed.ts';
import { SWEDISH } from '../../../intake/test/fixtures/tables/swedish.ts';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import type { FixtureTable } from '../../../intake/test/fixtures/types.ts';
import { type MapAnswer, mergeProposal } from '../../src/intake/ai-map-answer.ts';
import type { AskedTable, MapTable } from '../../src/intake/ai-map-request.ts';
import { type SettleResult, settleTypes } from '../../src/intake/ai-map-types.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/intake', async (load) => {
  const actual = await load<typeof import('@erp/intake')>();
  return { ...actual, proposePlan: vi.fn(actual.proposePlan) };
});
const calls = vi.mocked(proposePlan);
beforeEach(() => {
  calls.mockClear();
});

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
  allowNewFields: true,
};

function mapTable(name: string, cells: Record<string, (string | null)[]>): MapTable {
  const columns = Object.keys(cells);
  const size = Math.max(0, ...Object.values(cells).map((list) => list.length));
  const rows = Array.from({ length: size }, (_, r) =>
    columns.map((column) => cells[column]?.[r] ?? null),
  );
  const table: SourceTable = { name, columns, rows };
  return { table, profiles: detectColumns(table) };
}

function fixtureTable(fixture: FixtureTable): MapTable {
  const table: SourceTable = {
    name: fixture.name,
    columns: [...fixture.columns],
    rows: fixture.rows
      .split('\n')
      .map((line) =>
        line.split('¦').map((piece) => (piece === '' ? null : piece.replaceAll('⏎', '\n'))),
      ),
  };
  return { table, profiles: detectColumns(table) };
}

/** A table the rules know nothing of. */
const people = (name = 'Blad1') =>
  mapTable(name, {
    Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
    Zorg: ['alpha', 'beta', 'gamma'],
  });

const asked = (tables: readonly MapTable[], typeOpen = true): AskedTable[] =>
  tables.map(({ table }) => ({
    source: table.name,
    typeOpen,
    columns: [...table.columns],
    values: new Map(table.columns.map((column) => [column, new Set<string>()])),
  }));

type Choice = [source: string, typeKey: string | null, newType?: true | null];
const answerOf = (...choices: Choice[]): MapAnswer => ({
  tables: choices.map(([source, typeKey, newType = null]) => ({
    source,
    typeKey,
    newType,
    fields: [],
  })),
  unsure: [],
});

const empty: IntakePlan = { version: 1, objects: [] };
const unknown = (...tables: MapTable[]): OpenItem[] =>
  tables.map(({ table }) => ({ kind: 'type_unknown', table: table.name }));

interface Given {
  plan?: IntakePlan;
  open?: OpenItem[];
  targets?: TargetType[];
  asked?: AskedTable[];
  hints?: ProposeHints;
}

/** `settleTypes`, with what must hold of every result. */
function settle(tables: MapTable[], answer: MapAnswer, given: Given = {}): SettleResult {
  const { plan = empty, open = unknown(...tables), targets = TARGETS, hints = HINTS } = given;
  const before = JSON.stringify([plan, open, answer, targets, tables.map((one) => one.table)]);
  const result = settleTypes(plan, open, answer, targets, tables, {
    asked: given.asked ?? asked(tables),
    dictionary,
    hints,
  });
  expect(JSON.stringify([plan, open, answer, targets, tables.map((one) => one.table)])).toBe(
    before,
  );
  expect(planSchema.safeParse(result.plan).success).toBe(true);
  const against = { tables: tables.map((one) => one.table), targets };
  const errors = (one: IntakePlan) => planIssues(one, against).filter((i) => i.level === 'error');
  expect(errors(result.plan).length).toBeLessThanOrEqual(errors(plan).length);
  return result;
}

const alone = (table: MapTable, typeKey: string, hints = HINTS, targets = TARGETS) =>
  proposePlan({
    tables: [table],
    targets,
    dictionary,
    hints,
    types: Object.fromEntries([[table.table.name, typeKey]]),
  });

const fieldOf = (plan: IntakePlan, source: string, column: string): PlanField | undefined =>
  plan.objects
    .find((object) => object.source === source)
    ?.fields.find(({ from }) => 'column' in from && from.column === column);

const newKeyOf = (field: PlanField | undefined) =>
  field && 'newField' in field.to ? field.to.newField.key : undefined;

const filler = (source: string, fields: PlanField[] = []): PlanObject => ({
  source,
  target: { typeKey: 'person' },
  match: { by: 'link' },
  fields,
});
const small = (name: string) => mapTable(name, { Email: ['a@example.com'] });

describe('settleTypes', () => {
  const open = [...ENGLISH, ...SWEDISH, ...MIXED].filter((fixture) => fixture.type !== null);

  it('type: gives every open fixture table what proposePlan gives with its type', () => {
    for (const fixture of open) {
      const table = fixtureTable(fixture);
      const typeKey = fixture.type ?? '';
      const expected = alone(table, typeKey);
      const result = settle([table], answerOf([fixture.name, typeKey]));
      expect(result.plan, fixture.id).toEqual(expected.plan);
      expect(result.open, fixture.id).toEqual(expected.open);
      expect(result.taken, fixture.id).toEqual([{ table: fixture.name, column: null }]);
      expect(result.dropped, fixture.id).toEqual([]);
    }
    expect(open.length).toBeGreaterThan(20);
  });

  it('type: puts a table taken out of a plan back and leaves the other objects as they are', () => {
    const tables = open.map(fixtureTable);
    for (let at = 1; at + 1 < tables.length; at++) {
      const three = tables.slice(at - 1, at + 2);
      const middle = three[1] as MapTable;
      const typeKey = open[at]?.type ?? '';
      const rules = proposePlan({ tables: three, targets: TARGETS, dictionary, hints: HINTS });
      const name = middle.table.name;
      const others = rules.plan.objects.filter((object) => object.source !== name);
      const plan: IntakePlan = { version: 1, objects: others };
      const openBefore = three.flatMap((one) =>
        one === middle
          ? unknown(middle)
          : rules.open.filter((item) => item.table === one.table.name),
      );
      const result = settle(three, answerOf([name, typeKey]), { plan, open: openBefore });
      expect(result.taken, name).toEqual([{ table: name, column: null }]);
      for (const object of others) expect(result.plan.objects).toContain(object);
      const names = three.map((one) => one.table.name);
      const places = result.plan.objects.map((object) => names.indexOf(object.source));
      expect(places).toEqual([...places].sort((a, b) => a - b));
      const tablesOfOpen = result.open.map((item) => names.indexOf(item.table));
      expect(tablesOfOpen).toEqual([...tablesOfOpen].sort((a, b) => a - b));
      expect(result.open.filter((item) => item.table === name)).toEqual(
        alone(middle, typeKey).open,
      );
    }
  });

  it('type: takes a type the rules would not have found', () => {
    const table = people();
    const rules = proposePlan({ tables: [table], targets: TARGETS, dictionary });
    expect(rules.open).toEqual(unknown(table));
    calls.mockClear();
    const result = settle([table], answerOf(['Blad1', 'sale']));
    expect(result.plan.objects[0]?.target).toEqual({ typeKey: 'sale' });
    expect(result.open.some((item) => item.kind === 'type_unknown')).toBe(false);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it('type: an unknown type and a hidden one have the same code', () => {
    const table = people();
    for (const [key, targets] of [
      ['nonsense', TARGETS],
      ['', TARGETS],
      ['sale', TARGETS.filter((target) => target.key !== 'sale')],
    ] as const) {
      const result = settle([table], answerOf(['Blad1', key]), { targets: [...targets] });
      expect(result.dropped).toEqual([{ table: 'Blad1', column: null, code: 'unknown_type' }]);
      expect(result.plan).toBe(empty);
      expect(result.open).toEqual(unknown(table));
    }
    expect(calls).not.toHaveBeenCalled();
  });

  it('type: both a type and a new one, or neither, is unclear', () => {
    const table = people();
    for (const choice of [
      ['Blad1', 'person', true],
      ['Blad1', null],
    ] as Choice[]) {
      const result = settle([table], answerOf(choice));
      expect(result.dropped).toEqual([{ table: 'Blad1', column: null, code: 'type_unclear' }]);
      expect(result.taken).toEqual([]);
    }
  });

  it('type: a new type is refused when new fields are not allowed', () => {
    const table = people();
    const result = settle([table], answerOf(['Blad1', null, true]), {
      hints: { allowNewFields: false },
    });
    expect(result.dropped).toEqual([
      { table: 'Blad1', column: null, code: 'new_type_not_allowed' },
    ]);
    expect(calls).not.toHaveBeenCalled();
  });

  it('type: a table that has an object keeps it', () => {
    const table = people();
    const plan: IntakePlan = { version: 1, objects: [filler('Blad1')] };
    const result = settle([table], answerOf(['Blad1', 'sale']), { plan, open: [] });
    expect(result.dropped).toEqual([{ table: 'Blad1', column: null, code: 'type_settled' }]);
    expect(result.plan).toBe(plan);
  });

  it('type: only a table asked for its type is typed, and only one the file has', () => {
    const table = people();
    const notAsked = settle([table], answerOf(['Blad1', 'sale']), { asked: asked([table], false) });
    expect(notAsked.dropped).toEqual([{ table: 'Blad1', column: null, code: 'not_asked' }]);
    const elsewhere = settle([table], answerOf(['Secret model text', 'sale']));
    expect(elsewhere.dropped).toEqual([{ table: null, column: null, code: 'unknown_table' }]);
    expect(calls).not.toHaveBeenCalled();
  });

  it('type: an item about the columns of a known table says nothing of its type', () => {
    const table = people();
    const plan: IntakePlan = { version: 1, objects: [filler('Blad1')] };
    const result = settle([table], answerOf(['Blad1', null]), { plan, open: [] });
    expect(result.dropped).toEqual([]);
    expect(result.plan).toBe(plan);
  });

  it('type: the first entry of a table stands', () => {
    const table = people();
    const first = settle([table], answerOf(['Blad1', 'person'], ['Blad1', 'sale']));
    expect(first.plan.objects.map((object) => object.target)).toEqual([{ typeKey: 'person' }]);
    expect(first.taken).toHaveLength(1);
    const unclear = settle([table], answerOf(['Blad1', null], ['Blad1', 'sale']));
    expect(unclear.plan).toBe(empty);
    expect(unclear.dropped).toHaveLength(1);
  });

  it('type: a good choice stands beside bad ones', () => {
    const tables = [people('A'), people('B'), people('C')];
    const result = settle(tables, answerOf(['A', 'nonsense'], ['B', 'person'], ['C', null]));
    expect(result.plan).toEqual(alone(tables[1] as MapTable, 'person').plan);
    expect(result.taken).toEqual([{ table: 'B', column: null }]);
    expect(result.dropped.map((one) => one.code)).toEqual(['unknown_type', 'type_unclear']);
    // B's columns are all mapped or new fields, so nothing of it is open.
    expect(result.open).toEqual(unknown(tables[0] as MapTable, tables[2] as MapTable));
  });

  it('type: the rules run once, for the settled tables alone', () => {
    const tables = [people('A'), people('B'), people('C')];
    settle(tables, answerOf(['C', 'person'], ['A', 'sale']));
    expect(calls).toHaveBeenCalledTimes(1);
    const input = calls.mock.calls[0]?.[0];
    expect(input?.tables.map((one) => one.table.name)).toEqual(['A', 'C']);
    expect(input?.types).toEqual({ A: 'sale', C: 'person' });
  });

  const numbered = (ids: string[]) =>
    mapTable('Blad1', { ID: ids, Zorg: ids.map((_, n) => `word ${n}`) });
  const ids = Array.from({ length: 30 }, (_, n) => `K-${1000 + n}`);

  it('type: sets the sourceId of a column of ids', () => {
    const result = settle([numbered(ids)], answerOf(['Blad1', 'person']));
    expect(result.plan.objects[0]?.sourceId).toBe('ID');
    expect(result.open.filter((item) => 'column' in item && item.column === 'ID')).toEqual([]);
  });

  it('type: sets no sourceId when the last row repeats one', () => {
    const table = numbered([...ids.slice(0, -1), ids[0] as string]);
    const result = settle([table], answerOf(['Blad1', 'person']));
    expect(result.plan.objects[0]?.sourceId).toBeUndefined();
  });

  it('type: what the rules map stays although the answer says otherwise', () => {
    const table = people();
    const answer = answerOf(['Blad1', 'person']);
    answer.tables[0]?.fields.push({
      columns: ['Email'],
      join: null,
      to: 'field',
      fieldKey: 'note',
      newFieldType: null,
      values: [],
      format: null,
      decimal: null,
      thousands: null,
      currency: null,
      currencyColumn: null,
      part: null,
      separator: null,
      reference: null,
      transform: 'text',
    });
    const typed = settle([table], answer);
    const merged = mergeProposal(typed.plan, typed.open, answer, TARGETS, [table], {
      asked: asked([table]),
      dictionary,
      hints: HINTS,
    });
    expect(fieldOf(merged.plan, 'Blad1', 'Email')?.to).toEqual({ fieldKey: 'email' });
    expect(merged.dropped).toEqual([{ table: 'Blad1', column: 'Email', code: 'settled' }]);
  });

  const shoes = (name: string, header: string) =>
    mapTable(name, { Email: ['a@example.com', 'b@example.com'], [header]: ['x', 'y'] });

  it('type: a key another object of the type has with another label gets the next one', () => {
    const tables = [shoes('A', 'Shoe size'), shoes('B', 'Shoe Size'), shoes('C', 'Shoe Size')];
    const [a, b, c] = tables as [MapTable, MapTable, MapTable];
    const plan = alone(a, 'person').plan;
    const result = settle(tables, answerOf(['B', 'person'], ['C', 'person']), {
      plan,
      open: unknown(b, c),
    });
    expect(newKeyOf(fieldOf(result.plan, 'A', 'Shoe size'))).toBe('shoe_size');
    expect(newKeyOf(fieldOf(result.plan, 'B', 'Shoe Size'))).toBe('shoe_size_2');
    // The same type and label share the key.
    expect(newKeyOf(fieldOf(result.plan, 'C', 'Shoe Size'))).toBe('shoe_size_2');
    expect(result.plan.objects[0]).toBe(plan.objects[0]);
    expect(result.dropped).toEqual([]);
  });

  it('type: a key is shared when type and label are equal, and not between types', () => {
    const [a, b] = [shoes('A', 'Shoe size'), shoes('B', 'Shoe size')];
    const plan = alone(a, 'person').plan;
    const same = settle([a, b], answerOf(['B', 'person']), { plan, open: unknown(b) });
    expect(newKeyOf(fieldOf(same.plan, 'B', 'Shoe size'))).toBe('shoe_size');
    const other = shoes('B', 'Shoe Size');
    const apart = settle([a, other], answerOf(['B', 'sale']), { plan, open: unknown(other) });
    expect(newKeyOf(fieldOf(apart.plan, 'B', 'Shoe Size'))).toBe('shoe_size');
  });

  it('type: a table may be called __proto__', () => {
    const table = people('__proto__');
    const result = settle([table], answerOf(['__proto__', 'person']));
    expect(result.plan.objects.map((object) => object.source)).toEqual(['__proto__']);
    expect(result.plan).toEqual(alone(table, 'person').plan);
  });

  it('type: the 51st object is too large and its table stays open', () => {
    const planned = Array.from({ length: 49 }, (_, n) => small(`T${n}`));
    const [a, b] = [people('A'), people('B')];
    const plan: IntakePlan = {
      version: 1,
      objects: planned.map((one) => filler(one.table.name)),
    };
    const result = settle([...planned, a, b], answerOf(['A', 'person'], ['B', 'person']), {
      plan,
      open: unknown(a, b),
      asked: asked([a, b]),
    });
    expect(result.plan.objects).toHaveLength(50);
    expect(result.taken).toEqual([{ table: 'A', column: null }]);
    expect(result.dropped).toEqual([{ table: 'B', column: null, code: 'too_large' }]);
    expect(result.open.filter((item) => item.table === 'B')).toEqual(unknown(b));
  });

  it('type: more tables than a plan holds, all asked at once', () => {
    const tables = Array.from({ length: 52 }, (_, n) => small(`T${n}`));
    const answer = answerOf(...tables.map((one): Choice => [one.table.name, 'person']));
    const result = settle(tables, answer);
    expect(result.plan.objects).toHaveLength(50);
    expect(result.dropped.map((one) => one.code)).toEqual(['too_large', 'too_large']);
  });

  /** A plan whose bytes leave `room` under the limit. */
  function nearlyFull(room: number): { table: MapTable; plan: IntakePlan } {
    const columns = Array.from({ length: 200 }, (_, n) => `c${n}`);
    const table = mapTable('Full', Object.fromEntries(columns.map((column) => [column, ['x']])));
    const objectOf = (join: number): IntakePlan => ({
      version: 1,
      objects: [
        filler(
          'Full',
          columns.map((column, n) => ({
            to: { newField: { key: `k${n}`, type: 'text', label: 'l'.repeat(join) } },
            from: { column },
            transform: { kind: 'text' },
            onError: 'skip_value',
          })),
        ),
      ],
    });
    const size = (one: IntakePlan) => new TextEncoder().encode(JSON.stringify(one)).length;
    let plan = objectOf(1);
    const each = Math.min(199, Math.floor((524_288 - room - size(plan)) / 200));
    plan = objectOf(1 + each);
    // Constants take what labels of 200 characters cannot.
    for (let n = 0; size(plan) < 524_288 - room - 200; n++) {
      const field = plan.objects[0]?.fields[n] as PlanField;
      const missing = 524_288 - room - size(plan);
      const value = 'v'.repeat(Math.min(20_000, missing));
      (plan.objects[0] as PlanObject).fields[n] = { ...field, from: { constant: value } };
    }
    return { table, plan };
  }

  it('type: a type whose object does not fit the bytes of the plan is dropped alone', () => {
    const { table, plan } = nearlyFull(700);
    const wide = mapTable(
      'Wide',
      Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`Column ${n}`, ['x']])),
    );
    const little = small('Little');
    const result = settle(
      [table, wide, little],
      answerOf(['Wide', 'person'], ['Little', 'person']),
      { plan, open: unknown(wide, little), asked: asked([wide, little]) },
    );
    expect(result.dropped).toEqual([{ table: 'Wide', column: null, code: 'too_large' }]);
    expect(result.taken).toEqual([{ table: 'Little', column: null }]);
    expect(result.plan.objects.map((object) => object.source)).toEqual(['Full', 'Little']);
  });

  const referring = () => {
    const firms = mapTable('Firms', {
      ID: ['F-100', 'F-101', 'F-102'],
      Name: ['Acme', 'Birk', 'Cobalt'],
      ...Object.fromEntries(Array.from({ length: 25 }, (_, n) => [`Extra ${n}`, ['x', 'y', 'z']])),
    });
    const sales = mapTable('Deals', {
      Name: ['One', 'Two', 'Three'],
      Organisation: ['F-101', 'F-100', 'F-101'],
    });
    return [sales, firms] as const;
  };

  it('type: a reference between two settled tables is made, whichever comes first', () => {
    const [sales, firms] = referring();
    const result = settle([sales, firms], answerOf(['Deals', 'sale'], ['Firms', 'organisation']));
    expect(fieldOf(result.plan, 'Deals', 'Organisation')?.transform).toMatchObject({
      kind: 'reference',
      object: 'Firms',
    });
    expect(result.dropped).toEqual([]);
  });

  it('type: a reference to a table that did not get in is open', () => {
    const [sales, firms] = referring();
    const { table, plan } = nearlyFull(900);
    const result = settle(
      [sales, table, firms],
      answerOf(['Deals', 'sale'], ['Firms', 'organisation']),
      { plan, open: unknown(sales, firms), asked: asked([sales, firms]) },
    );
    expect(result.dropped).toEqual([{ table: 'Firms', column: null, code: 'too_large' }]);
    expect(result.taken).toEqual([{ table: 'Deals', column: null }]);
    expect(fieldOf(result.plan, 'Deals', 'Organisation')).toBeUndefined();
    expect(result.open).toContainEqual({
      kind: 'reference_unresolved',
      table: 'Deals',
      column: 'Organisation',
    });
  });

  it('type: a reference to a table outside the run is unresolved', () => {
    const [sales, firms] = referring();
    const plan = alone(firms, 'organisation').plan;
    const result = settle([sales, firms], answerOf(['Deals', 'sale']), {
      plan,
      open: unknown(sales),
    });
    expect(result.open).toContainEqual({
      kind: 'reference_unresolved',
      table: 'Deals',
      column: 'Organisation',
    });
    expect(result.plan.objects[1]).toBe(plan.objects[0]);
  });

  it('type: a reference that a table of the plan could be meant by as well is open', () => {
    const firms = (name: string, ids: string[]) =>
      mapTable(name, { ID: ids, Name: ids.map((id) => `${name} ${id}`) });
    const [sales] = referring();
    const suppliers = firms('Suppliers', ['F-100', 'F-101', 'F-102']);
    const settleBeside = (customers: MapTable) =>
      settle(
        [customers, suppliers, sales],
        answerOf(['Suppliers', 'organisation'], ['Deals', 'sale']),
        { plan: alone(customers, 'organisation').plan, open: unknown(suppliers, sales) },
      );
    // Both have F-100 and F-101: the rules make no reference in the whole file either.
    const same = settleBeside(firms('Customers', ['F-101', 'F-100', 'F-109']));
    expect(same.taken).toHaveLength(2);
    expect(fieldOf(same.plan, 'Deals', 'Organisation')).toBeUndefined();
    expect(same.open).toEqual([
      { kind: 'reference_unresolved', table: 'Deals', column: 'Organisation' },
    ]);
    const other = settleBeside(firms('Customers', ['F-100', 'F-108', 'F-109']));
    expect(fieldOf(other.plan, 'Deals', 'Organisation')?.transform).toMatchObject({
      kind: 'reference',
      object: 'Suppliers',
    });
    expect(other.open).toEqual([]);
  });

  it('type: a new type is named after the table and every column is a new field', () => {
    const table = people('Spring fair visitors');
    const result = settle([table], answerOf(['Spring fair visitors', null, true]));
    const [object] = result.plan.objects;
    expect(object?.target).toEqual({
      newType: { key: 'spring_fair_visitors', label: 'Spring fair visitors' },
    });
    expect(object?.fields.map(({ to }) => Object.keys(to)[0])).toEqual(['newField', 'newField']);
    expect(result.taken).toEqual([{ table: 'Spring fair visitors', column: null }]);
    expect(result.open).toEqual([]);
  });

  it('type: the key of a new type is unlike every type of the workspace and of the plan', () => {
    const tables = [people('Person'), people('person '), people('PERSON'), people('!!')];
    const [first, ...rest] = tables as [MapTable, ...MapTable[]];
    const plan: IntakePlan = {
      version: 1,
      objects: [{ ...filler('Person'), target: { newType: { key: 'person_2', label: 'Person' } } }],
    };
    const result = settle(
      tables,
      answerOf(...rest.map((one): Choice => [one.table.name, null, true])),
      { plan, open: unknown(...rest), asked: asked(rest) },
    );
    expect(first.table.name).toBe('Person');
    expect(
      result.plan.objects.map((o) => ('newType' in o.target ? o.target.newType : null)),
    ).toEqual([
      { key: 'person_2', label: 'Person' },
      { key: 'person_3', label: 'person' },
      { key: 'person_4', label: 'PERSON' },
      { key: 'field_4', label: '!!' },
    ]);
  });

  it('type: a new type does not take the key of a type that only a reference names', () => {
    const hidden: TargetField = {
      key: 'boss',
      labels: ['Boss'],
      type: 'reference',
      required: false,
      writable: true,
      indexed: false,
      referenceTo: 'blad1',
    };
    const targets: TargetType[] = [{ key: 'thing', labels: ['Thing'], fields: [hidden] }];
    const result = settle([people()], answerOf(['Blad1', null, true]), { targets });
    expect(result.plan.objects[0]?.target).toMatchObject({ newType: { key: 'blad1_2' } });
  });

  it('type: no text of the model gets in', () => {
    const table = people();
    const marker = 'MODELTEXT';
    const result = settle(
      [table],
      answerOf([marker, marker], ['Blad1', marker], [`${marker}2`, null, true]),
    );
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it('type: without a choice nothing changes and the rules are not called', () => {
    const result = settle([people()], answerOf());
    expect(result).toEqual({ plan: empty, open: unknown(people()), taken: [], dropped: [] });
    expect(calls).not.toHaveBeenCalled();
  });
});

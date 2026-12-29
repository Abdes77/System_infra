// What a stored project does not hold (TIMPAS04, Q40.64): `openOf` reads off a plan what is open,
// the same as the rules say of their own plan, and `readToAsk` checks the list that comes back.

import { closeConnections } from '@erp/db/testing';
import {
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  matchHeaders,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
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
import { datesDone, MAX_DATES_DONE, openOf, readToAsk } from '../../src/intake/ai-map-open.ts';
import type { MapTable, ToAsk } from '../../src/intake/ai-map-request.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/intake', async (load) => {
  const actual = await load<typeof import('@erp/intake')>();
  return { ...actual, matchHeaders: vi.fn(actual.matchHeaders) };
});
const matches = vi.mocked(matchHeaders);
beforeEach(() => {
  matches.mockClear();
});

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
};

const profiled = (table: SourceTable): MapTable => ({ table, profiles: detectColumns(table) });
function mapTable(name: string, cells: Record<string, (string | null)[]>): MapTable {
  const columns = Object.keys(cells);
  const size = Math.max(0, ...Object.values(cells).map((list) => list.length));
  const rows = Array.from({ length: size }, (_, r) =>
    columns.map((column) => cells[column]?.[r] ?? null),
  );
  return profiled({ name, columns, rows });
}
const fixtureTable = ({ name, columns, rows }: FixtureTable): MapTable =>
  profiled({
    name,
    columns: [...columns],
    rows: rows
      .split('\n')
      .map((line) =>
        line.split('¦').map((piece) => (piece === '' ? null : piece.replaceAll('⏎', '\n'))),
      ),
  });

interface Rules {
  targets?: TargetType[];
  hints?: ProposeHints;
  types?: Record<string, string>;
}
const rulesOf = (tables: MapTable[], { targets = TARGETS, hints = HINTS, types }: Rules = {}) =>
  proposePlan({ tables, targets, dictionary, hints, ...(types && { types }) });
const read = (tables: MapTable[], plan: IntakePlan, done?: ToAsk['done'], targets = TARGETS) =>
  openOf({ tables, targets, plan, dictionary, ...(done && { done }) });

const change = (
  plan: IntakePlan,
  source: string,
  edit: (o: PlanObject) => Partial<PlanObject>,
) => ({
  ...plan,
  objects: plan.objects.map((o) => (o.source === source ? { ...o, ...edit(o) } : o)),
});
const text = (column: string, fieldKey: string): PlanField => ({
  to: { fieldKey },
  from: { column },
  transform: { kind: 'text' },
  onError: 'skip_value',
});
const kindsOf = (open: OpenItem[], column: string) =>
  open.flatMap((item) => ('column' in item && item.column === column ? [item.kind] : []));

/** A file whose persons name their organisation by a column the rules can read, or not. */
const linked = (value = 'Alfa AB') => [
  mapTable('Companies', {
    'Company name': ['Alfa AB', 'Beta AB', 'Gamma AB'],
    'Organisation number': ['556016-0680', '556036-0793', '556074-7569'],
    Website: ['https://alfa.example', 'https://beta.example', 'https://gamma.example'],
  }),
  mapTable('Contacts', {
    'First name': ['Anna', 'Bo', 'Cia'],
    'Last name': ['Alm', 'Berg', 'Ceder'],
    Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
    Organisation: [value, 'Beta AB', 'Gamma AB'],
  }),
];
const TYPES = { Companies: 'organisation', Contacts: 'person' };

/** Persons with dates whose order the cells do not tell. */
const dated = (column: string, cells = ['03/04/1981', '05/06/1979', '07/08/1990']) =>
  mapTable('People', {
    'First name': ['Anna', 'Bo', 'Cia'],
    'Last name': ['Alm', 'Berg', 'Ceder'],
    Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
    [column]: cells,
  });
const PERSON = { types: { People: 'person' } };

describe('what is open, read off a plan', () => {
  const OPEN_TABLES = [...ENGLISH, ...SWEDISH, ...MIXED].map(fixtureTable);
  const threes = OPEN_TABLES.map((_, at) =>
    [0, 1, 2].map((n) => OPEN_TABLES[(at + n) % OPEN_TABLES.length] as MapTable),
  );
  /** How many of the files `openOf` reads otherwise than the rules say; figures only. */
  const differing = (files: MapTable[][], rules: (tables: MapTable[]) => Rules) =>
    files.filter((tables) => {
      const { plan, open } = rulesOf(tables, rules(tables));
      return JSON.stringify(read(tables, plan)) !== JSON.stringify(open);
    }).length;

  it.each([false, true])(
    'open: the 40 open tables, alone and three a file, as the rules say; new fields %s',
    (allowNewFields) => {
      expect(OPEN_TABLES).toHaveLength(40);
      const files = [...OPEN_TABLES.map((table) => [table]), ...threes];
      expect(differing(files, () => ({ hints: { ...HINTS, allowNewFields } }))).toBe(0);
    },
  );

  it('open: the 40 open tables with a type given by the caller', () => {
    const files = OPEN_TABLES.map((table) => [table]);
    for (const { key } of TARGETS) {
      const types = (tables: MapTable[]) => ({
        types: Object.fromEntries(tables.map(({ table }) => [table.name, key])),
      });
      expect(differing(files, types)).toBe(0);
    }
  });

  it.each([false, true])(
    'open: a file of two with a reference, found and not found; new fields %s',
    (allowNewFields) => {
      const hints = { ...HINTS, allowNewFields };
      const found = rulesOf(linked(), { hints, types: TYPES });
      expect(kindsOf(found.open, 'Organisation')).toEqual([]);
      expect(read(linked(), found.plan)).toEqual(found.open);

      const lost = rulesOf(linked('Nobody AB'), { hints, types: TYPES });
      expect(kindsOf(lost.open, 'Organisation')).toEqual(['reference_unresolved']);
      expect(read(linked('Nobody AB'), lost.plan)).toEqual(lost.open);
    },
  );

  it('open: a reference that another column fills now is an ordinary question', () => {
    const tables = linked('Nobody AB');
    const { plan } = rulesOf(tables, { types: TYPES });
    const reference: PlanField = {
      ...text('Last name', 'organisation'),
      transform: { kind: 'reference', object: 'Companies', by: 'sourceId' },
    };
    const filled = change(plan, 'Contacts', ({ fields }) => ({ fields: [...fields, reference] }));
    expect(kindsOf(read(tables, filled), 'Organisation')).toEqual(['column_unmatched']);
    const isHidden = ({ key }: TargetField) => key === 'organisation';
    const targets = TARGETS.map((type) => ({
      ...type,
      fields: type.fields.filter((field) => !isHidden(field)),
    }));
    expect(kindsOf(read(tables, plan, undefined, targets), 'Organisation')).toEqual([
      'column_unmatched',
    ]);
  });

  it('open: headers are matched once a table, and only where a reference is free', () => {
    const tables = linked('Nobody AB');
    const { plan } = rulesOf(tables, { types: TYPES });
    const more = mapTable('Contacts', {
      ...Object.fromEntries(
        (tables[1] as MapTable).table.columns.map((column, at) => [
          column,
          (tables[1] as MapTable).table.rows.map((row) => row[at] ?? null),
        ]),
      ),
      Zorg: ['a', 'b', 'c'],
      Blip: ['d', 'e', 'f'],
    });
    matches.mockClear();
    expect(read([tables[0] as MapTable, more], plan)).toHaveLength(3);
    expect(matches).toHaveBeenCalledTimes(1);

    matches.mockClear();
    const noReference = TARGETS.map((type) => ({
      ...type,
      fields: type.fields.filter((field) => field.type !== 'reference'),
    }));
    read([tables[0] as MapTable, more], plan, undefined, noReference);
    expect(matches).not.toHaveBeenCalled();
  });

  it('open: a column a person mapped is settled, one that serves as id or currency too', () => {
    const table = mapTable('Deals', {
      Zorg: ['a', 'b', 'c'],
      Blip: ['d', 'e', 'f'],
      Curr: ['SEK', 'EUR', 'SEK'],
      Worth: ['10', '20', '30'],
      Nothing: [null, null, null],
    });
    const plan: IntakePlan = {
      version: 1,
      objects: [
        { source: 'Deals', target: { typeKey: 'sale' }, match: { by: 'link' }, fields: [] },
      ],
    };
    const names = (one: IntakePlan) =>
      read([table], one).map((item) => ('column' in item ? item.column : item.kind));
    expect(names(plan)).toEqual(['Zorg', 'Blip', 'Curr', 'Worth']);
    const mapped = change(plan, 'Deals', () => ({
      sourceId: 'Blip',
      fields: [
        text('Zorg', 'name'),
        {
          ...text('Worth', 'amount'),
          transform: { kind: 'money', decimal: '.', currency: { column: 'Curr' } },
        },
      ],
    }));
    expect(names(mapped)).toEqual([]);
    expect(names({ version: 1, objects: [] })).toEqual(['type_unknown']);
  });

  it('open: a date question, until the pattern is turned or done.dates names it', () => {
    const table = dated('Birthday');
    const { plan, open } = rulesOf([table], PERSON);
    expect(kindsOf(open, 'Birthday')).toEqual(['date_order']);
    expect(read([table], plan)).toEqual(open);
    const turned = change(plan, 'People', ({ fields }) => ({
      fields: fields.map((field) =>
        field.transform.kind === 'date'
          ? { ...field, transform: { kind: 'date', format: 'MM/dd/yyyy' } }
          : field,
      ),
    }));
    expect(kindsOf(read([table], turned), 'Birthday')).toEqual([]);
    expect(read([table], plan, { dates: [{ table: 'People', columns: [3] }] })).toEqual([]);
    expect(read([table], plan, { dates: [{ table: 'People', columns: [2] }] })).toEqual(open);
    expect(read([table], plan, { dates: [{ table: 'Other', columns: [3] }] })).toEqual(open);
  });

  it('open: a new field with a date question asks it too', () => {
    const table = dated('Zorgdate');
    const { plan, open } = rulesOf([table], {
      ...PERSON,
      hints: { ...HINTS, allowNewFields: true },
    });
    expect(plan.objects[0]?.fields.some(({ to }) => 'newField' in to)).toBe(true);
    expect(kindsOf(open, 'Zorgdate')).toEqual(['date_order']);
    expect(read([table], plan)).toEqual(open);
  });

  it('open: what the rules left on purpose is column_unmatched, whatever its kind', () => {
    const table = mapTable('People', {
      'First name': ['Anna', 'Bo', 'Cia'],
      Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
      'Zorg mail': ['x@example.org', 'y@example.org', 'z@example.org'],
      Birthday: ['31/12/81', '30/11/79', '29/10/90'],
      Points: ['1.234', '5.678', '9.012'],
    });
    const { plan, open } = rulesOf([table], PERSON);
    for (const column of ['Zorg mail', 'Birthday', 'Points']) {
      expect(kindsOf(open, column)).toEqual(['column_unmatched']);
    }
    expect(read([table], plan)).toEqual(open);
  });

  it('open: a repeated table or column name means the first one', () => {
    const twice = profiled({
      name: 'People',
      columns: ['Email', 'Email'],
      rows: [
        ['anna@example.com', 'x@example.com'],
        ['bo@example.com', 'y@example.com'],
      ],
    });
    const tables = [twice, dated('Zorg', ['a', 'b', 'c'])];
    const { plan, open } = rulesOf(tables, PERSON);
    const second = { kind: 'type_unknown', table: 'People' };
    expect(open.at(-1)).toEqual(second);
    expect(read(tables, plan)).toEqual(open);
    const mapped = change(plan, 'People', () => ({ fields: [text('Email', 'email')] }));
    expect(read(tables, mapped)).toEqual([
      { kind: 'column_unmatched', table: 'People', column: 'Email' },
      second,
    ]);
  });

  it('open: the date questions of a call are noted only when the answer left the pattern', () => {
    const table = dated('Birthday');
    const { plan, open } = rulesOf([table], PERSON);
    const taken = [{ table: 'People', column: 'Birthday' }];
    const note = (over: Partial<Parameters<typeof datesDone>[1]>, before?: [number]) =>
      datesDone(before && [{ table: 'People', columns: before }], {
        tables: [table],
        plan,
        open: [],
        taken,
        ...over,
      });
    expect(note({})).toEqual([{ table: 'People', columns: [3] }]);
    expect(note({ open })).toEqual([]); // the field is taken, its order is not
    expect(note({ taken: [] })).toEqual([]);
    expect(note({}, [1])).toEqual([{ table: 'People', columns: [1, 3] }]);
    expect(note({ taken: [{ table: 'People', column: 'Email' }] })).toEqual([]);
    const many = Array.from({ length: MAX_DATES_DONE }, (_, at) => at + 10);
    const full = datesDone([{ table: 'Wide', columns: many }], {
      tables: [table],
      plan,
      open: [],
      taken,
    });
    expect(full).toEqual([{ table: 'Wide', columns: many }]);
  });
});

describe('the list as it comes back from a store', () => {
  const plain = (name: string, count: number): MapTable => ({
    table: { name, columns: Array.from({ length: count }, (_, n) => `c${n}`), rows: [] },
    profiles: [] as ColumnProfile[],
  });
  const long = 'x'.repeat(201);
  const tables = [
    plain('A', 3),
    plain('B', 2),
    plain('__proto__', 1),
    plain('None', 0),
    plain(long, 2),
  ];
  const good = { table: 'B', from: 1 };
  const only = (entry: unknown) => readToAsk([entry, good], tables);

  it('entries: what fits comes back as it went, through JSON', () => {
    const list: ToAsk[] = [
      { table: 'A', from: 2, done: { ai: true, dates: [{ table: 'B', columns: [0, 1] }] } },
      { table: 'B', from: 0, type: true },
      { table: '__proto__', from: 0 },
    ];
    expect(readToAsk(JSON.parse(JSON.stringify(list)), tables)).toEqual(list);
  });

  it.each([undefined, null, 'A', 7, true, {}, { 0: good, length: 1 }, []])(
    'entries: %j is no list, or an empty one: nothing is left to ask',
    (stored) => {
      expect(readToAsk(stored, tables)).toEqual([]);
    },
  );

  it.each([null, 'A', 7, [], {}, { from: 0 }, { table: 'A' }, { table: 1, from: 0 }])(
    'entries: %j has not the shape and is left out',
    (entry) => {
      expect(only(entry)).toEqual([good]);
    },
  );

  it.each([
    ['a table the file does not have', { table: 'C', from: 0 }],
    ['a name that is too long', { table: long, from: 0 }],
    ['a table without columns', { table: 'None', from: 0 }],
    ['a negative position', { table: 'A', from: -1 }],
    ['half a position', { table: 'A', from: 0.5 }],
    ['a position as a text', { table: 'A', from: '1' }],
    ['a position past the last column', { table: 'A', from: 3 }],
    ['a position without end', { table: 'A', from: Number.POSITIVE_INFINITY }],
    ['a type that is not true', { table: 'A', from: 0, type: 'person' }],
  ])('entries: %s is left out', (_, entry) => {
    expect(only(entry)).toEqual([good]);
  });

  it('entries: a table counts once, by its first entry, and never when its name is repeated', () => {
    expect(readToAsk([{ table: 'A', from: 1 }, { table: 'A', from: 0 }, good], tables)).toEqual([
      { table: 'A', from: 1 },
      good,
    ]);
    expect(readToAsk([{ table: 'A', from: 0 }, good], [...tables, plain('A', 5)])).toEqual([good]);
  });

  it('entries: unknown members fall away', () => {
    const entry = { ...good, note: 'cell', done: { ai: true, note: 'cell' } };
    expect(readToAsk([entry], tables)).toEqual([{ ...good, done: { ai: true } }]);
  });

  it.each([
    ['no object', 'yes'],
    ['a flag that is not true', { ai: 1 }],
    ['nothing in it', {}],
    ['dates that are no list', { ai: true, dates: { table: 'A', columns: [0] } }],
    [
      'a date of a table that is not in the file',
      { ai: true, dates: [{ table: 'C', columns: [0] }] },
    ],
    ['a date past the last column', { ai: true, dates: [{ table: 'A', columns: [3] }] }],
    ['a date by its header', { ai: true, dates: [{ table: 'A', columns: ['c0'] }] }],
    [
      'more than 500 dates',
      {
        dates: [
          { table: 'A', columns: Array(300).fill(0) },
          { table: 'B', columns: Array(300).fill(0) },
        ],
      },
    ],
  ])('entries: a done with %s goes alone', (_, done) => {
    expect(readToAsk([{ ...good, done }], tables)).toEqual([good]);
  });

  it('entries: the notes stay when the first entry goes, and count on no other', () => {
    const done = { ai: true };
    expect(readToAsk([{ table: 'C', from: 0, done }, good], tables)).toEqual([{ ...good, done }]);
    expect(
      readToAsk(
        [
          { table: 'A', from: 0 },
          { ...good, done },
        ],
        tables,
      ),
    ).toEqual([{ table: 'A', from: 0 }, good]);
  });
});

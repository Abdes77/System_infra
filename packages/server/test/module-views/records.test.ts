// `recordView` (autobuild/SPEC.md Q60.24, ../../src/module-views/record.ts). First over a store of this
// test, which keeps what it is asked: what of the caller's question reaches it, and what of its
// answer leaves. Then `inbox.leads` on records of a workspace: a record or a field a person may not
// have, an inbox that is not set up, and what a cursor tells.
import { getTenantDb, ValidationError } from '@erp/db';
import {
  defineModuleParts,
  defineOperation,
  defineView,
  inboxLeads,
  type ViewColumn,
} from '@erp/module-registry';
import type { FieldTypeKey, ListQuery, ListResult, RecordRow } from '@erp/records';
import { encodeCursor } from '@erp/records/query';
import { f } from '@erp/settings-registry';
import { ORPCError } from '@orpc/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CHANNEL_KINDS } from '../../src/inbox/channels/contract.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type RecordViewOptions, recordView, type ViewRow } from '../../src/module-views/index.ts';
import {
  FIELD,
  type InboxPerson,
  type InboxPlace,
  inboxPlace,
  LEAD,
  type Lead,
  shownTo,
} from './inbox.ts';
import { callView, decoded, type Input, refusalOf } from './support.ts';

const ME = '0190a5e0-0000-7000-8000-000000000001';
const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const TYPE = uuid(0x100);
const F = { name: uuid(0x101), at: uuid(0x102), note: uuid(0x103), other: uuid(0x104) };
const INVALID_CURSOR = [{ path: 'cursor', code: 'invalid_cursor' }];
const UNKNOWN_SORT = [{ path: 'sort', code: 'unknown_column' }];
const UNKNOWN_FILTER = [{ path: 'filter', code: 'unknown_column' }];

const col = <const T extends FieldTypeKey, const M extends Partial<ViewColumn>>(
  type: T,
  marks: M,
) => ({ type, labelKey: 'demo:columns.any', ...marks });
const both = { sort: true, filter: true } as const;
const base = { module: 'demo', kind: 'rows', labelKey: 'demo:views.any', title: 'name' } as const;
const cards = defineView({
  ...base,
  name: 'cards',
  columns: {
    name: col('text', both),
    at: col('dateTime', both),
    note: col('longText', { filter: true }),
    opens: col('number', {}),
  },
  params: { mine: { field: f.nullable(f.boolean(), 'demo:none'), labelKey: 'demo:mine' } },
  defaultSort: { column: 'at', dir: 'desc' },
});
type Cards = typeof cards;
type Options = RecordViewOptions<Cards, 'opens'>;

const eq = (field: string, value: unknown) => ({
  op: 'eq' as const,
  left: { field },
  right: { value },
});
const filter = (root: object) => ({ v: 1, root });
const codeOf = async (call: Promise<unknown>) => {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof ORPCError)) throw error ?? new Error('it was answered');
  return error.code;
};

describe('recordView over a store that keeps what it is asked', () => {
  const field = (id: string, type: FieldTypeKey) => ({ id, key: `k_${id.slice(-3)}`, type });
  const schema = {
    types: [
      {
        id: TYPE,
        key: 'card',
        storage: 'json',
        fields: [
          field(F.name, 'text'),
          field(F.at, 'dateTime'),
          field(F.note, 'longText'),
          field(F.other, 'number'),
        ],
      },
    ],
  };
  const record = (n: number, values: Record<string, unknown> = {}): RecordRow =>
    ({
      id: uuid(n),
      typeId: TYPE,
      ownerId: 'the owner',
      createdBy: 'the maker',
      version: n,
      values: { [F.name]: `card ${n}`, [F.other]: 4711, ...values },
    }) as unknown as RecordRow;

  interface World {
    options?: Partial<Options>;
    ids?: Partial<Record<keyof typeof F, string | null>>;
    hidden?: string[];
    read?: object;
    answer?: ListResult;
    list?: (query: ListQuery) => Promise<ListResult>;
    tellRecords?: (typeId: string, ids: readonly string[]) => void;
  }
  /** The view on a store of the test, and what that was asked. */
  function world({
    options = {},
    ids = {},
    hidden = [],
    read = { allow: true },
    answer = { rows: [record(1), record(2)], nextCursor: null },
    list = async () => answer,
    tellRecords,
  }: World = {}) {
    const asked: ListQuery[] = [];
    const handler = recordView<Cards, 'opens'>(cards, {
      type: () => TYPE,
      fields: async () => ({ name: F.name, at: F.at, note: F.note, ...ids }),
      join: { columns: ['opens'], read: async () => new Map() },
      ...options,
    });
    const store = {
      list: (query: ListQuery) => {
        asked.push(query);
        return list(query);
      },
    };
    const more = {
      schema,
      policy: { types: { [TYPE]: { read, hidden } } },
      store,
      tellRecords,
    };
    const ask = (input: Input = {}) =>
      callView(handler, {
        read: () => Promise.reject(new Error('it reads nothing but the store')),
        userId: ME,
        input: { params: { mine: null }, ...input },
        more,
      });
    return { ask, asked };
  }

  it('asks one list, by the ids of the fields, and gives only the columns and the version', async () => {
    const { ask, asked } = world();
    const root = {
      op: 'or',
      args: [eq('name', 'field'), { op: 'not', arg: { op: 'empty', arg: { field: 'note' } } }],
    };
    const page = await ask({
      filter: filter(root),
      sort: [
        { column: 'name', dir: 'desc' },
        { column: 'at', dir: 'asc' },
      ],
      limit: 7,
    });
    expect(asked).toEqual([
      {
        typeId: TYPE,
        filter: filter({
          op: 'or',
          args: [eq(F.name, 'field'), { op: 'not', arg: { op: 'empty', arg: { field: F.note } } }],
        }),
        sort: [
          { field: F.name, dir: 'desc' },
          { field: F.at, dir: 'asc' },
        ],
        limit: 7,
      },
    ]);
    const none = { at: null, note: null, opens: null };
    expect(page).toEqual({
      rows: [
        { id: uuid(1), version: 1, values: { name: 'card 1', ...none } },
        { id: uuid(2), version: 2, values: { name: 'card 2', ...none } },
      ],
      nextCursor: null,
      hidden: [],
    });
  });

  it('without a sort it has the order of the view, and 25 rows', async () => {
    const { ask, asked } = world();
    await ask();
    expect(asked).toEqual([{ typeId: TYPE, sort: [{ field: F.at, dir: 'desc' }], limit: 25 }]);
  });

  it('where is joined by `and`, whatever the caller filters', async () => {
    const where: Options['where'] = (ctx, { mine }) => (mine ? eq('note', ctx.user.id) : null);
    const { ask, asked } = world({ options: { where } });
    const wide = { op: 'or', args: [eq('name', 'a'), { op: 'and', args: [] }] };
    await ask({ params: { mine: true }, filter: filter(wide) });
    await ask({ params: { mine: true } });
    await ask({ params: { mine: null } });
    expect(asked.map((query) => query.filter)).toEqual([
      filter({
        op: 'and',
        args: [{ op: 'or', args: [eq(F.name, 'a'), { op: 'and', args: [] }] }, eq(F.note, ME)],
      }),
      filter(eq(F.note, ME)),
      undefined,
    ]);
  });

  it('where by a column hidden from this person is refused, and by none of the record is a fault', async () => {
    const by = (column: string) =>
      world({ options: { where: () => eq(column, 'x') }, hidden: [F.note] });
    const hidden = by('note');
    expect(await refusalOf(hidden.ask())).toEqual(UNKNOWN_FILTER);
    await expect(by('nope').ask()).rejects.toThrow('where names "nope"');
    await expect(by('opens').ask()).rejects.toThrow('where names "opens"');
    expect(hidden.asked).toEqual([]);
  });

  const ways: [string, World][] = [
    ['hidden from this person', { hidden: [F.note] }],
    ['not bound', { ids: { note: null } }],
    ['bound to a field the type has not', { ids: { note: uuid(0x999) } }],
    ['bound to a system value', { ids: { note: 'createdBy' } }],
    ['bound to a field of another kind of value', { ids: { note: F.other } }],
  ];
  it.each(ways)('a column whose field is %s is in `hidden` alone', async (_, given) => {
    const secret = { rows: [record(1, { [F.note]: 'secret' })], nextCursor: null };
    const { ask, asked } = world({ ...given, answer: secret });
    const page = await ask({ sort: [{ column: 'name', dir: 'asc' }] });
    expect(page.hidden).toEqual(['note']);
    expect(page.rows).toEqual([
      { id: uuid(1), version: 1, values: { name: 'card 1', at: null, opens: null } },
    ]);
    expect(await refusalOf(ask({ filter: filter(eq('note', 'secret')) }))).toEqual(UNKNOWN_FILTER);
    expect(asked).toHaveLength(1);
  });

  it('an id or a list of ids fits a column of its own type alone', async () => {
    const people = defineView({
      ...base,
      name: 'people',
      columns: { name: col('text', {}), who: col('user', { filter: true }) },
    });
    const gives = async (type: FieldTypeKey) => {
      const fields = [field(F.name, 'text'), field(F.other, type)];
      const answer = { rows: [record(1, { [F.other]: uuid(0x77) })], nextCursor: null };
      return callView(
        recordView(people, { type: () => TYPE, fields: () => ({ name: F.name, who: F.other }) }),
        {
          read: () => Promise.reject(new Error('it reads nothing but the store')),
          userId: ME,
          more: {
            schema: { types: [{ ...schema.types[0], fields }] },
            policy: { types: { [TYPE]: { read: { allow: true }, hidden: [] } } },
            store: { list: async () => answer },
          },
        },
      );
    };
    expect(await gives('user')).toMatchObject({
      hidden: [],
      rows: [{ values: { who: uuid(0x77) } }],
    });
    for (const type of ['reference', 'orgUnit', 'legalEntity'] as const) {
      const page = await gives(type);
      expect(page.hidden, type).toEqual(['who']);
      expect(JSON.stringify(page.rows), type).not.toContain(uuid(0x77));
    }
  });

  it('a hidden order of the view: refused without a sort, answered with one that is seen', async () => {
    const { ask, asked } = world({ hidden: [F.at] });
    for (const sort of [undefined, [], [{ column: 'at', dir: 'desc' }]]) {
      expect(await refusalOf(ask({ ...(sort && { sort }) }))).toEqual(UNKNOWN_SORT);
    }
    expect(await refusalOf(ask({ sort: [{ column: 'nope', dir: 'desc' }] }))).toEqual(UNKNOWN_SORT);
    expect(asked).toEqual([]);
    expect((await ask({ sort: [{ column: 'name', dir: 'asc' }] })).hidden).toEqual(['at']);
  });

  it('a type this person may not read, or that is not there: refused before the question is read', async () => {
    const bad = { sort: [{ column: 'nope', dir: 'asc' }], cursor: 'x' };
    for (const read of [{ allow: false }, { allow: 'yes' }, {}]) {
      const { ask, asked } = world({ read });
      expect(await codeOf(ask())).toBe('FORBIDDEN');
      expect(await codeOf(ask(bad))).toBe('FORBIDDEN');
      expect(asked).toEqual([]);
    }
    const gone = world({ options: { type: () => uuid(0x998) } });
    expect(await codeOf(gone.ask(bad))).toBe('NOT_FOUND');
  });

  it('join gets the rows of the store as this person sees them, and gives no other row', async () => {
    const read = vi.fn(
      async () =>
        new Map<string, { opens?: unknown }>([
          [uuid(2), { opens: 5 }],
          [uuid(77), { opens: 9 }],
        ]),
    );
    const { ask } = world({
      options: { join: { columns: ['opens'], read } },
      hidden: [F.note],
      answer: { rows: [record(1, { [F.note]: 'secret' }), record(2)], nextCursor: null },
    });
    const page = await ask();
    const rows = (read.mock.calls as unknown as [unknown, ViewRow[]][])[0]?.[1];
    expect(rows).toEqual([
      { id: uuid(1), version: 1, values: { name: 'card 1', at: undefined } },
      { id: uuid(2), version: 2, values: { name: 'card 2', at: undefined } },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/secret|4711|owner/);
    expect(page.rows.map(({ id, values }) => [id, values.opens])).toEqual([
      [uuid(1), null],
      [uuid(2), 5],
    ]);
    expect(JSON.stringify(page)).not.toContain(uuid(77));
  });

  it('a joined column that tells what a hidden one holds is hidden with it', async () => {
    const read = async () => new Map([[uuid(1), { opens: 5 }]]);
    const join = { columns: ['opens'], read, hiddenWith: { opens: 'note' } } as const;
    const sort = [{ column: 'name', dir: 'asc' }];
    const open = await world({ options: { join } }).ask({ sort });
    expect([open.hidden, open.rows[0]?.values.opens]).toEqual([[], 5]);
    for (const given of [{ hidden: [F.note] }, { ids: { note: null } }]) {
      const page = await world({ ...given, options: { join } }).ask({ sort });
      expect(page.hidden).toEqual(['note', 'opens']);
      expect(page.rows.map(({ values }) => Object.keys(values))).toEqual([
        ['name', 'at'],
        ['name', 'at'],
      ]);
    }
  });

  it('a joined column is hidden for another reason too, asked once and only when it matters', async () => {
    const read = async () => new Map([[uuid(1), { opens: 5 }]]);
    const isHidden = vi.fn(async (ctx: { user: { id: string } }) => ctx.user.id === ME);
    const join = {
      columns: ['opens'],
      read,
      hiddenWith: { opens: 'note' },
      hiddenIf: { opens: isHidden },
    } as unknown as NonNullable<Options['join']>;
    const page = await world({ options: { join } }).ask();
    expect(page.hidden).toEqual(['opens']);
    expect(page.rows.map(({ values }) => Object.keys(values))).toEqual([
      ['name', 'at', 'note'],
      ['name', 'at', 'note'],
    ]);
    const none = await world({ options: { join }, answer: { rows: [], nextCursor: null } }).ask();
    expect(none).toEqual({ rows: [], nextCursor: null, hidden: ['opens'] });
    expect(isHidden).toHaveBeenCalledTimes(2);

    isHidden.mockResolvedValue(false);
    const open = await world({ options: { join } }).ask();
    expect([open.hidden, open.rows[0]?.values.opens]).toEqual([[], 5]);
    expect(isHidden).toHaveBeenCalledTimes(3);
    // Hidden with its column already: there is nothing to ask.
    expect((await world({ options: { join }, hidden: [F.note] }).ask()).hidden).toEqual([
      'note',
      'opens',
    ]);
    expect(isHidden).toHaveBeenCalledTimes(3);
  });

  it('except leaves records out by the store, and by `among` where the field is not seen', async () => {
    const among = vi.fn(async (_ids: readonly string[]) => new Set([uuid(2)]));
    const except: Options['except'] = async () => ({ fieldId: F.other, value: 'x', among });
    const not = { op: 'ne', left: { field: F.other }, right: { value: 'x' } };
    const seen = world({ options: { except } });
    await seen.ask();
    await seen.ask({ filter: filter(eq('name', 'a')) });
    expect(seen.asked.map((query) => query.filter)).toEqual([
      filter(not),
      filter({ op: 'and', args: [eq(F.name, 'a'), not] }),
    ]);
    expect(among).not.toHaveBeenCalled();

    const tellRecords = vi.fn();
    const theirs = encodeCursor('store', { k: ['card 2'], id: uuid(2) });
    const answer = { rows: [record(1), record(2)], nextCursor: theirs };
    const blind = world({ options: { except }, hidden: [F.other], answer, tellRecords });
    const page = await blind.ask();
    expect(blind.asked[0]).not.toHaveProperty('filter');
    expect(among.mock.calls).toEqual([[[uuid(1), uuid(2)]]]);
    expect(page.rows.map(({ id }) => id)).toEqual([uuid(1)]);
    // The next page begins after the last record the store gave, so that one is told as well.
    expect(decoded(page.nextCursor as string)).toMatchObject({ k: [theirs], id: uuid(2) });
    expect(tellRecords.mock.calls).toEqual([[TYPE, [uuid(1), uuid(2)]]]);
    // One that is left out and that no cursor names is nowhere in the answer, so it is not told.
    for (const [rows, nextCursor] of [
      [[record(1), record(2), record(3)], theirs],
      [[record(1), record(3), record(2)], null],
    ] as const) {
      const tell = vi.fn();
      const given = { rows: [...rows], nextCursor };
      const more = { hidden: [F.other], answer: given, tellRecords: tell };
      await world({ options: { except }, ...more }).ask();
      expect(tell.mock.calls).toEqual([[TYPE, [uuid(1), uuid(3)]]]);
    }
    expect(among).toHaveBeenCalledTimes(3);

    const none = world({ options: { except: async () => null }, hidden: [F.other] });
    expect((await none.ask()).rows).toHaveLength(2);
    expect(among).toHaveBeenCalledTimes(3);
  });

  it('join is not asked for no rows, and may give no other column', async () => {
    const read = vi.fn(async () => new Map([[uuid(1), { name: 'other' }]]));
    const join = { columns: ['opens'], read } as never;
    await world({ options: { join }, answer: { rows: [], nextCursor: null } }).ask();
    expect(read).not.toHaveBeenCalled();
    await expect(world({ options: { join } }).ask()).rejects.toThrow('join may not give "name"');
  });

  it('what the store refuses has the words of a view, without its texts', async () => {
    const refused = (path: string, code: string) =>
      world({
        list: async () => {
          throw new ValidationError([{ path, code, message: `field ${F.name}` }]);
        },
      }).ask();
    expect(await refusalOf(refused('sort', 'unknown_field'))).toEqual(UNKNOWN_SORT);
    expect(await refusalOf(refused('filter', 'unknown_field'))).toEqual(UNKNOWN_FILTER);
    expect(await refusalOf(refused('cursor', 'invalid_cursor'))).toEqual(INVALID_CURSOR);
    expect(await refusalOf(refused('sort', 'field_not_ready'))).toEqual([
      { path: 'sort', code: 'field_not_ready' },
    ]);
  });

  it('carries the cursor of the store, with the fingerprint of the whole question of the view', async () => {
    const theirs = encodeCursor('store', { k: ['card 2'], id: uuid(2) });
    const { ask, asked } = world({
      answer: { rows: [record(1), record(2)], nextCursor: theirs },
    });
    const sort = [{ column: 'name', dir: 'asc' }];
    const { nextCursor } = await ask({ sort });
    const cursor = nextCursor as string;
    expect(decoded(cursor)).toEqual({ v: 1, q: expect.any(String), k: [theirs], id: uuid(2) });
    await ask({ sort, cursor });
    expect(asked[1]?.cursor).toBe(theirs);

    const { q } = decoded(cursor);
    const made = (k: unknown[], id = uuid(2)) => encodeCursor(q, { k, id });
    const wrong: Input[] = [
      { cursor },
      { sort: [{ column: 'name', dir: 'desc' }], cursor },
      { sort, cursor, params: { mine: true } },
      { sort, cursor, filter: filter(eq('name', 'a')) },
      { sort, cursor: theirs },
      ...[
        `${cursor}A`,
        made([]),
        made([theirs, theirs]),
        made([null]),
        made(['no cursor']),
        made([theirs], 'x'),
        // PostgreSQL would end the statement for these.
        made([encodeCursor('store', { k: ['a\0'], id: uuid(2) })]),
        made([encodeCursor('store', { k: ['\ud800'], id: uuid(2) })]),
      ].map((each) => ({ sort, cursor: each })),
    ];
    for (const input of wrong) {
      expect(await refusalOf(ask(input)), JSON.stringify(input)).toEqual(INVALID_CURSOR);
    }
    expect(asked).toHaveLength(2);
  });

  it('tells the assistant the records it holds, also when there are none', async () => {
    const tellRecords = vi.fn();
    await world({ tellRecords }).ask();
    await world({ tellRecords, answer: { rows: [], nextCursor: null } }).ask();
    expect(tellRecords.mock.calls).toEqual([
      [TYPE, [uuid(1), uuid(2)]],
      [TYPE, []],
    ]);
  });

  it('what is wrong in the code of a view ends the start of the server', async () => {
    const start = (spec: object, more: object = {}, parts?: never) =>
      recordView(
        defineView({ ...base, name: 'cards', columns: { name: col('text', {}) }, ...spec }),
        { type: () => TYPE, fields: () => ({ name: F.name }), ...more } as never,
        parts,
      );
    const read = async () => new Map();
    const columns = (marks: object) => ({
      columns: { name: col('text', {}), opens: col('number', marks) },
    });
    const join = { join: { columns: ['opens'], read } };
    expect(() => start(columns({ sort: true }), join)).toThrow('"opens" is joined');
    expect(() => start(columns({ filter: true }), join)).toThrow('"opens" is joined');
    expect(() => start({}, join)).toThrow('join names "opens"');
    const tied = (hiddenWith: object) => ({ join: { ...join.join, hiddenWith } });
    for (const wrong of [{ opens: 'nope' }, { opens: 'opens' }, { name: 'name' }]) {
      expect(() => start(columns({}), tied(wrong))).toThrow('hiddenWith');
    }
    const asking = (hiddenIf: object) => ({ join: { ...join.join, hiddenIf } });
    for (const wrong of [{ nope: () => true }, { name: () => true }, { opens: 'name' }]) {
      expect(() => start(columns({}), asking(wrong))).toThrow('hiddenIf');
    }
    expect(() => start({ columns: { name: col('longText', { sort: true }) } })).toThrow(
      'it has no order',
    );
    expect(() => start({ kind: 'one' })).toThrow('no list of rows');
    const run = defineOperation({
      module: 'demo',
      name: 'open',
      procedure: 'demo.open',
      labelKey: 'demo:open',
      doneKey: 'demo:open',
      args: {},
      refresh: [],
    });
    const parts = [defineModuleParts('demo', { views: [cards], operations: [run] })] as never;
    expect(() => start({}, { can: { 'demo.nope': () => true } }, parts)).toThrow('"demo.nope"');

    const naming = (name: string) =>
      world({
        options: { fields: () => ({ name: F.name, at: F.at, note: F.note, [name]: F.other }) },
      });
    await expect(naming('opens').ask()).rejects.toThrow('fields names "opens"');
    await expect(naming('nope').ask()).rejects.toThrow('fields names "nope"');
  });
});

// ---------- inbox.leads ----------

describe('inbox.leads', () => {
  const VIEW = 'views.inbox.leads';
  let place: InboxPlace;
  beforeAll(async () => {
    place = await inboxPlace(6025, 40);
  }, 180_000);

  interface Page {
    rows: { id: string; version: number; values: Record<string, unknown> }[];
    nextCursor: string | null;
    hidden: string[];
  }
  const ok = async (person: InboxPerson, input: Input = {}): Promise<Page> => {
    const { status, data } = await person.ask(VIEW, input);
    expect(status, JSON.stringify(data)).toBe(200);
    return data as Page;
  };
  /** Every page to the end, and the cursors between them. */
  async function walk(
    person: InboxPerson,
    input: Input,
  ): Promise<{ rows: Page['rows']; cursors: string[] }> {
    const rows: Page['rows'] = [];
    const cursors: string[] = [];
    for (;;) {
      const cursor = cursors.at(-1);
      const page = await ok(person, { ...input, ...(cursor && { cursor }) });
      rows.push(...page.rows);
      if (page.nextCursor === null) return { rows, cursors };
      cursors.push(page.nextCursor);
    }
  }
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const theirs = (person: InboxPerson, leads: readonly Lead[] = place.leads) =>
    leads
      .filter((lead) => person.reads?.(lead))
      .map((lead) => ({ id: lead.id, version: lead.version, values: shownTo(person, lead) }))
      .sort(byId);
  const byName = { sort: [{ column: 'name', dir: 'asc' }], limit: 6 };
  const everyText = (value: unknown): string => {
    // What a cursor holds, and what the cursor inside it holds.
    const text = JSON.stringify(value);
    const inner = [...text.matchAll(/[A-Za-z0-9_-]{60,}/g)].map(([found]) =>
      Buffer.from(found, 'base64url').toString('utf8'),
    );
    return [
      text,
      ...inner.filter((each) => each.startsWith('{')).map((each) => everyText(JSON.parse(each))),
    ].join();
  };

  it('a record hidden by a rule of the role or by the branch is in no row and no cursor', async () => {
    for (const name of ['desk', 'branch', 'preview', 'admin', 'blind'] as const) {
      const person = place.people[name];
      const { rows, cursors } = await walk(person, { limit: 4 });
      const mine = theirs(person);
      expect([...rows].sort(byId), name).toEqual(mine);
      expect(cursors.length, name).toBeGreaterThan(1);
      const told = everyText([rows, cursors]);
      const hidden = place.leads.filter(({ id }) => !mine.some((row) => row.id === id));
      expect(hidden.length > 0, name).toBe(name !== 'admin' && name !== 'blind');
      for (const { id } of hidden) expect(told, name).not.toContain(id);
    }
  });

  it('a lead removed a moment ago is gone, also between two pages', async () => {
    const { admin } = place.people;
    const { store } = await inboxRecords(place.workspace.tenantId);
    const made = [];
    for (const name of ['!1', '!2', '!3']) {
      made.push(await store.create(LEAD, { values: { [FIELD.name]: name } }));
    }
    const [first, second, third] = made.map(({ id }) => id) as [string, string, string];
    await place.asOwner(
      `insert into tenant.inbox_lead_state (tenant_id, type_id, lead_id, unread_count)
       values ($1::uuid, $2::uuid, $3::uuid, 9)`,
      [LEAD, second],
    );
    const ask = { sort: byName.sort, limit: 1 };
    const page = await ok(admin, ask);
    expect(page.rows.map(({ id }) => id)).toEqual([first]);
    for (const [id, version] of [
      [first, 1],
      [second, 1],
    ] as const) {
      await store.remove(LEAD, id, { expectedVersion: version });
    }
    const next = await ok(admin, { ...ask, cursor: page.nextCursor });
    expect(next.rows.map(({ id }) => id)).toEqual([third]);
    const all = await walk(admin, { limit: 100 });
    expect(all.rows).toHaveLength(place.leads.length + 1);
    await store.remove(LEAD, third, { expectedVersion: 1 });
  });

  it('a hidden field: in `hidden`, in no row, and refused like a column that is not there', async () => {
    const { desk, blind, admin } = place.people;
    const page = await ok(desk, { limit: 100 });
    expect(page.hidden).toEqual(['lastMessagePreview']);
    expect(page.rows.length).toBeGreaterThan(5);
    for (const { values } of page.rows) expect(values).not.toHaveProperty('lastMessagePreview');
    expect(JSON.stringify(page)).not.toContain('secret words');
    expect(JSON.stringify(await ok(admin, { limit: 100 }))).toContain('secret words');

    const { assignee } = (place.leads.find(({ values }) => values.assignee) as Lead).values;
    const filters: ((field: string) => object)[] = [
      (field) => eq(field, assignee),
      (field) => ({ op: 'empty', arg: { field } }),
      (field) => ({ op: 'not', arg: { op: 'in', left: { field }, right: [{ value: assignee }] } }),
      (field) => ({ op: 'and', args: [eq('name', 'a'), eq(field, 1)] }),
      (field) => ({ op: 'eq', left: { var: 'user.id' }, right: { field } }),
    ];
    // Hidden, not marked, joined, a field by its id, of the record alone, and none at all.
    const names = ['assignee', 'lastMessagePreview', 'unreadCount', FIELD.assignee, 'ownerId', 'x'];
    for (const of of filters) {
      const answers = await Promise.all(
        names.map((name) => blind.ask(VIEW, { filter: filter(of(name)) })),
      );
      expect(answers[0]?.status).toBe(422);
      expect(answers).toEqual(names.map(() => answers[0]));
    }
    const sorts = ['name', 'channels', 'lastInboundAt', FIELD.name, 'createdAt', 'x'];
    const answers = await Promise.all(
      sorts.map((column) => blind.ask(VIEW, { sort: [{ column, dir: 'asc' }] })),
    );
    expect(answers[0]).toMatchObject({ status: 422, data: { data: { issues: UNKNOWN_SORT } } });
    expect(answers).toEqual(sorts.map(() => answers[0]));
    // For who sees them both are questions that may be asked.
    await ok(admin, { filter: filter(eq('assignee', assignee)), sort: byName.sort });
  });

  it('a person without the type is refused, whatever they ask', async () => {
    const { limited } = place.people;
    const twin = await limited.ask('inbox.leads.list', {});
    expect(twin.status).toBe(403);
    for (const input of [{}, byName, { sort: [{ column: 'x', dir: 'asc' }] }, { cursor: 'x' }]) {
      expect(await limited.ask(VIEW, input)).toEqual(twin);
    }
  });

  it('an inbox that is not bound, or bound to what is gone: the refusal of the twin', async () => {
    const stale = structuredClone(place.bindings);
    stale.lead.fields.name = uuid(0x997);
    try {
      for (const [to, code] of [
        [{}, 'inbox_not_bound'],
        [stale, 'inbox_binding_stale'],
      ] as const) {
        expect(await place.bindTo(to)).toHaveLength(1);
        for (const { ask } of [place.people.admin, place.people.limited]) {
          const twin = await ask('inbox.leads.list', {});
          expect(twin.data).toMatchObject({ data: { issues: [{ path: 'inbox', code }] } });
          expect(await ask(VIEW, {})).toEqual(twin);
          expect(await ask(VIEW, { sort: [{ column: 'x', dir: 'asc' }] })).toEqual(twin);
        }
      }
    } finally {
      await place.bindTo(place.bindings);
    }
    await ok(place.people.admin);
  });

  it('the time of the last message is hidden: no order by it, and no time in a cursor', async () => {
    const { timeless, admin } = place.people;
    const unknown = await timeless.ask(VIEW, { sort: [{ column: 'x', dir: 'desc' }] });
    expect((unknown.data as { data: unknown }).data).toEqual({ issues: UNKNOWN_SORT });
    const twin = await timeless.ask('inbox.leads.list', {});
    expect(twin.data).toMatchObject({ code: 'VALIDATION', data: { issues: [{ path: 'sort' }] } });
    for (const sort of [undefined, [], [{ column: 'lastMessageAt', dir: 'desc' }]]) {
      expect(await timeless.ask(VIEW, { ...(sort && { sort }) })).toEqual(unknown);
    }

    const { rows, cursors } = await walk(timeless, byName);
    expect([...rows].sort(byId)).toEqual(theirs(timeless));
    expect(cursors.length).toBeGreaterThan(3);
    const time = /\d{4}-\d{2}-\d{2}T/;
    for (const cursor of cursors) {
      const inner = decoded(decoded(cursor).k[0] as string);
      expect(inner.k).toEqual([rows.find(({ id }) => id === inner.id)?.values.name]);
      expect(everyText([cursor])).toContain('"k"');
      expect(everyText([cursor])).not.toMatch(time);
    }
    // Nor in a row: a lead whose customer wrote last has that very time as `lastInboundAt`.
    expect((await ok(timeless, byName)).hidden).toEqual([
      'lastMessageAt',
      'unreadCount',
      'lastInboundAt',
    ]);
    expect(everyText(rows)).not.toMatch(time);
    expect(rows.filter(({ values }) => 'unreadCount' in values)).toEqual([]);
    // Nor by a question: the count is as unknown to them as a column that is not there.
    for (const of of [
      (column: string) => ({
        filter: filter({ op: 'gt', left: { field: column }, right: { value: 0 } }),
      }),
      (column: string) => ({ sort: [{ column, dir: 'desc' }] }),
    ]) {
      const refused = await timeless.ask(VIEW, { ...byName, ...of('unreadCount') });
      expect(refused.status).toBe(422);
      expect(refused).toEqual(await timeless.ask(VIEW, { ...byName, ...of('x') }));
    }
    // The check finds one where there is one.
    const { cursors: open } = await walk(admin, { limit: 6 });
    expect(everyText(open)).toMatch(time);
  });

  it('no text of messages, or no message at all: no time the customer wrote, anywhere', async () => {
    const { textless, messageless, admin, limited } = place.people;
    // A time that is no lead's `lastMessageAt`, which these two do see.
    const only = '2026-02-03T04:05:06.789Z';
    const lead = place.leads.find(({ state }) => state.lastInboundAt !== null) as Lead;
    await place.asOwner(
      `update tenant.inbox_lead_state set last_inbound_at = $3::timestamptz
        where tenant_id = $1::uuid and lead_id = $2::uuid returning 1`,
      [lead.id, only],
    );
    lead.state.lastInboundAt = only;
    const newest = { limit: 6 };
    expect(everyText((await walk(admin, newest)).rows)).toContain(only);
    for (const person of [textless, messageless]) {
      const nobody = { filter: filter(eq('assignee', limited.userId)) };
      for (const input of [newest, byName, nobody]) {
        const page = await ok(person, input);
        expect(page.hidden, person.name).toEqual(['lastInboundAt']);
        expect(page.rows.length, person.name).toBe(input === nobody ? 0 : 6);
      }
      for (const input of [newest, byName]) {
        const { rows, cursors } = await walk(person, input);
        expect([...rows].sort(byId), person.name).toEqual(theirs(person));
        for (const { values } of rows) expect(values).not.toHaveProperty('lastInboundAt');
        expect(cursors.length).toBeGreaterThan(3);
        expect(everyText([rows, cursors]), person.name).not.toContain(only);
      }
    }
  });

  it('a cursor of another person, of another question or of a list of records opens nothing', async () => {
    const { admin, desk } = place.people;
    const page = await ok(admin, byName);
    const cursor = page.nextCursor as string;
    // The same question of somebody else: their own leads after that place, and no other.
    const mine = await ok(desk, { ...byName, cursor });
    const allowed = new Set(theirs(desk).map(({ id }) => id));
    expect(mine.rows.every(({ id }) => allowed.has(id))).toBe(true);

    const records = await admin.ask('records.list', {
      typeId: LEAD,
      sort: [{ field: FIELD.name, dir: 'asc' }],
      limit: 6,
    });
    const theirCursor = (records.data as { nextCursor: string }).nextCursor;
    expect(decoded(cursor).k).toEqual([theirCursor]);
    const down = await ok(admin, { ...byName, sort: [{ column: 'name', dir: 'desc' }] });
    const { q, id } = decoded(cursor);
    for (const wrong of [
      theirCursor,
      down.nextCursor as string,
      // The view's own fingerprint around the cursor of another list.
      encodeCursor(q, { k: decoded(down.nextCursor as string).k, id }),
    ]) {
      const { status, data } = await admin.ask(VIEW, { ...byName, cursor: wrong });
      expect(status).toBe(422);
      expect((data as { data: unknown }).data).toEqual({ issues: INVALID_CURSOR });
    }
  });

  it('has the channels the inbox has', () => {
    for (const name of ['channels', 'lastChannel'] as const) {
      const kinds = inboxLeads.columns[name].options.map(({ value }) => value);
      expect(kinds.sort()).toEqual([...CHANNEL_KINDS].sort());
    }
  });

  it('writes nothing', async () => {
    const db = getTenantDb(place.workspace.tenantId);
    const count = () =>
      db.read((tx) =>
        tx.query(
          `select (select count(*)::int from tenant.audit_log_v2 where tenant_id = $1::uuid) as log,
                  (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as events`,
          [tx.tenantId],
        ),
      );
    const before = await count();
    await ok(place.people.admin, byName);
    expect(await count()).toEqual(before);
  });
});

// Comparing the records of one tenant in two databases (step TS6ES02; docs/design/part-30.md 2.25
// step 4; Q30.83): the live side is the shared test database, the copy a scratch database. Pages
// of any size, a walk that goes on from a stored cursor, layouts that differ per side, and nothing
// but ids and counts in what comes back.
import { randomUUID } from 'node:crypto';
import type { TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { testRecordLayout } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { superuserQuery } from '../../../db/test/superuser.ts';
import {
  addToReport,
  type CompareCursor,
  type ComparePage,
  type CopyReport,
  compareRecords,
  REPORT_IDS_PER_LIST,
  REPORT_IDS_TOTAL,
  type RecordDifference,
  type RecordTypeDef,
  type TenantReader,
  type Values,
} from '../../src/index.ts';
import { sampleSchema } from '../../src/testing.ts';
import { byId, STORAGES, typeIn } from '../links/delete-rules-fixture.ts';
import { CHANGED_AT, type Seen, type State, type TwoSides, twoDatabases, watched } from './kit.ts';

const sample = sampleSchema();
const jsonType = typeIn(sample, 'json');
const tableType = typeIn(sample, 'table');
/** Two further `json` types that the schema given to `compareRecords` does not have. */
const onlyInCopy: RecordTypeDef = { ...jsonType, id: newId(), key: 'only_copy' };
const onlyLive: RecordTypeDef = { ...jsonType, id: newId(), key: 'only_live' };
const types = sample.types;

const world = twoDatabases('erp_ts6e_compare_', { types: [...types, onlyInCopy, onlyLive] });

const LATER = '2026-12-02T09:00:00.000Z';
const V1: State = { version: 1 };
const V2: State = { version: 2, updatedAt: LATER };
const GONE: State = null;
const DELETED: State = { version: 2, updatedAt: LATER, deleted: true };

type Options = Partial<Parameters<typeof compareRecords>[2]>;
type Kinds = Record<string, RecordDifference['kind']>;

interface Walk {
  pages: ComparePage[];
  differences: RecordDifference[];
  report: CopyReport;
}

/** Every page to the end; each cursor is stored as JSON between two pages, the report too. */
async function walk(copy: TenantReader, live: TenantReader, options: Options = {}): Promise<Walk> {
  const pages: ComparePage[] = [];
  let report: CopyReport | null = null;
  let cursor: CompareCursor | null = null;
  do {
    if (pages.length > 200) throw new Error('the walk does not end');
    const page = await compareRecords(copy, live, { types, ...options, cursor });
    pages.push(page);
    report = JSON.parse(JSON.stringify(addToReport(report, page))) as CopyReport;
    cursor = JSON.parse(JSON.stringify(page.next)) as CompareCursor | null;
  } while (cursor !== null);
  return { pages, differences: pages.flatMap((p) => p.differences), report };
}

const walkSides = (sides: TwoSides, options?: Options) =>
  walk(sides.copy.db, sides.live.db, options);

const kindsOf = (differences: RecordDifference[]): Kinds =>
  Object.fromEntries(differences.map((d) => [d.id, d.kind]));

/** Records of both sample types and of the two types without a schema, in every kind. */
async function mixedRecords(sides: TwoSides): Promise<Record<string, RecordDifference['kind']>> {
  const kinds: Kinds = {};
  const put = async (
    type: RecordTypeDef,
    copy: State,
    live: State,
    kind?: RecordDifference['kind'],
  ) => {
    // Random ids: the order of the walk has nothing to do with the order of writing.
    const id = await sides.put(type, copy, live, randomUUID());
    if (kind) kinds[id] = kind;
  };
  for (const type of [jsonType, tableType]) {
    await put(type, V1, V1);
    await put(type, V1, V2, 'changed');
    await put(type, V1, DELETED, 'deleted');
    await put(type, V1, GONE, 'deleted');
    await put(type, V1, GONE, 'deleted');
    await put(type, GONE, V1, 'created');
    await put(type, GONE, V1, 'created');
    await put(type, DELETED, V1, 'created');
    await put(type, DELETED, DELETED);
  }
  await put(onlyInCopy, V1, GONE, 'deleted');
  await put(onlyLive, GONE, V1, 'created');
  return kinds;
}

const MIXED_COUNTS = { copy: 5, live: 5 };

describe.each(STORAGES)('one record on %s storage', (storage) => {
  const type = typeIn(sample, storage);
  const at = (updatedAt: string, version = 1): State => ({ version, updatedAt });
  const cases: [string, State, State, RecordDifference['kind'] | null][] = [
    ['the same version and time', V1, V1, null],
    ['a newer version live', V1, V2, 'changed'],
    ['an older version live', V2, V1, 'changed'],
    ['another version at the same time', at(CHANGED_AT, 3), at(CHANGED_AT, 4), 'changed'],
    ['the same version at another time', at(CHANGED_AT, 3), at(LATER, 3), 'changed'],
    [
      'the same version one microsecond later',
      at('2026-12-01T08:30:00.000100Z'),
      at('2026-12-01T08:30:00.000101Z'),
      'changed',
    ],
    ['deleted live', V1, DELETED, 'deleted'],
    ['gone live', V1, GONE, 'deleted'],
    ['deleted in the copy, not deleted live', DELETED, V1, 'created'],
    ['not in the copy', GONE, V1, 'created'],
    ['deleted on both sides', DELETED, { ...DELETED, version: 3 }, null],
    ['deleted in the copy, gone live', DELETED, GONE, null],
    ['not in the copy, deleted live', GONE, DELETED, null],
  ];
  let sides: TwoSides;
  beforeAll(async () => {
    sides = await world.tenant();
  });

  it.each(cases)('%s', async (_name, inCopy, inLive, kind) => {
    const id = await sides.put(type, inCopy, inLive);
    const { differences } = await walkSides(sides);
    expect(differences.filter((d) => d.id === id)).toEqual(
      kind ? [{ typeId: type.id, id, kind }] : [],
    );
  });
});

describe('the walk', () => {
  let sides: TwoSides;
  let kinds: Kinds;
  let whole: Walk;
  beforeAll(async () => {
    sides = await world.tenant();
    kinds = await mixedRecords(sides);
    whole = await walkSides(sides);
  });

  it('finds every kind in both tables, types without a schema too, and counts what is not deleted', () => {
    expect(kindsOf(whole.differences)).toEqual(kinds);
    expect(whole.differences).toHaveLength(Object.keys(kinds).length);
    // One page per table; the ids of a page are in order.
    expect(whole.pages).toHaveLength(2);
    expect(whole.pages[0]?.next).toEqual({ table: 'rt_sample', after: null });
    for (const page of whole.pages) {
      const ids = page.differences.map((d) => d.id);
      expect(ids).toEqual([...ids].sort());
    }
    expect(whole.pages[0]?.counts).toEqual({
      [jsonType.id]: MIXED_COUNTS,
      [onlyInCopy.id]: { copy: 1, live: 0 },
      [onlyLive.id]: { copy: 0, live: 1 },
    });
    expect(whole.pages[1]?.counts).toEqual({ [tableType.id]: MIXED_COUNTS });
  });

  it.each([1, 2, 3, 4, 5])('gives the same with pages of %i', async (pageSize) => {
    const paged = await walkSides(sides, { pageSize });
    expect(paged.pages.length).toBeGreaterThan(whole.pages.length);
    expect(paged.differences).toEqual(whole.differences);
    expect(paged.report).toEqual(whole.report);
  });

  it('reads at most pageSize rows of each side per page, in one transaction each', async () => {
    const copySeen: Seen[] = [];
    const liveSeen: Seen[] = [];
    let transactions = 0;
    const counted = (reader: TenantReader): TenantReader => ({
      tenantId: reader.tenantId,
      read: (fn) => {
        transactions += 1;
        return reader.read(fn);
      },
    });
    const { pages } = await walk(
      watched(counted(sides.copy.db), copySeen),
      watched(counted(sides.live.db), liveSeen),
      { pageSize: 3 },
    );
    expect(copySeen).toHaveLength(pages.length);
    expect(liveSeen).toHaveLength(pages.length);
    expect(transactions).toBe(2 * pages.length);
    expect(Math.max(...[...copySeen, ...liveSeen].map((s) => s.rows.length))).toBe(3);
  });

  it('keeps only the rows of typeId, whether the type has a schema or not', async () => {
    for (const type of [jsonType, tableType, onlyInCopy, onlyLive]) {
      const of = (list: RecordDifference[]) => list.filter((d) => d.typeId === type.id);
      for (const pageSize of [2, 100]) {
        const one = await walkSides(sides, { pageSize, typeId: type.id });
        expect(one.differences).toEqual(of(whole.differences));
        expect(one.report.types).toEqual(whole.report.types.filter((t) => t.typeId === type.id));
      }
    }
    expect((await walkSides(sides, { typeId: newId() })).report).toEqual({ types: [] });
    // A type of the schema needs only its own table.
    expect((await walkSides(sides, { typeId: tableType.id })).pages).toHaveLength(1);
    expect((await walkSides(sides, { typeId: jsonType.id })).pages).toHaveLength(1);
  });

  it('goes on at the next table when the cursor names one that is no longer walked', async () => {
    const page = (cursor: CompareCursor, list: readonly RecordTypeDef[] = types) =>
      compareRecords(sides.copy.db, sides.live.db, { types: list, cursor });
    const after = newId();
    expect(await page({ table: 'rt_a', after })).toEqual(whole.pages[1]);
    expect(await page({ table: 'rt_z', after })).toEqual({
      differences: [],
      counts: {},
      next: null,
    });
    expect(await page({ table: 'rt_sample', after }, [jsonType])).toMatchObject({ next: null });
  });

  it('refuses two tenants, a page size that is none and a cursor that is none', async () => {
    const other = await world.tenant();
    const compare = (options: Options, live: TenantReader = sides.live.db) =>
      compareRecords(sides.copy.db, live, { types, ...options });
    await expect(compare({}, other.live.db)).rejects.toThrow(TypeError);
    for (const pageSize of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(compare({ pageSize })).rejects.toThrow(TypeError);
    }
    for (const cursor of [{ table: 'records', after: 'x' }, { table: 1, after: null }, {}]) {
      await expect(compare({ cursor: cursor as CompareCursor })).rejects.toThrow(TypeError);
    }
  });

  it('answers one empty page per table for a tenant without records', async () => {
    const { pages, report } = await walkSides(await world.tenant());
    expect(pages.map((p) => [p.differences, p.counts])).toEqual([
      [[], {}],
      [[], {}],
    ]);
    expect(report).toEqual({ types: [] });
  });

  it('takes a record whose id is another type’s live as deleted in one and created in the other', async () => {
    const pair = await world.tenant();
    const id = newId();
    await pair.copy.put(jsonType, id, V1);
    await pair.live.put(onlyLive, id, V1);
    const { differences, report } = await walkSides(pair);
    expect(differences).toEqual([
      { typeId: jsonType.id, id, kind: 'deleted' },
      { typeId: onlyLive.id, id, kind: 'created' },
    ]);
    expect(report.types.map((t) => [t.copyCount, t.liveCount]).sort()).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });
});

describe('a live side that moves', () => {
  it('judges each record as it is when its page is read', async () => {
    const sides = await world.tenant();
    const ids = Array.from({ length: 7 }, () => newId()).sort();
    const [i0, i1, i2, i3, i4, i5, i6] = ids as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    for (const id of [i0, i1, i3, i4, i5]) await sides.put(jsonType, V1, V1, id);
    const compare = (cursor: CompareCursor | null) =>
      compareRecords(sides.copy.db, sides.live.db, { types: [jsonType], cursor, pageSize: 2 });
    const first = await compare(null);
    expect(first).toMatchObject({ differences: [], next: { table: 'records', after: i1 } });

    const table = testRecordLayout() === 'split' ? 'tenant.records_v2' : 'tenant.records';
    const change = `update ${table} set version = version + 1, updated_at = now()`;
    // Before the cursor: not seen any more. After it: seen as it is now.
    await sides.live.run(`${change} where id = $1::text::uuid`, [i0]);
    await sides.live.run(`${change} where id = $1::text::uuid`, [i3]);
    await sides.live.run(`${change}, deleted_at = now() where id = $1::text::uuid`, [i4]);
    await sides.live.run(`delete from ${table} where id = $1::text::uuid`, [i5]);
    await sides.live.put(jsonType, i2, V1);
    await sides.live.put(jsonType, i6, V1);

    const rest: RecordDifference[] = [];
    let live = 0;
    for (let cursor = first.next; cursor !== null; ) {
      const page = await compare(cursor);
      rest.push(...page.differences);
      live += page.counts[jsonType.id]?.live ?? 0;
      cursor = page.next;
    }
    expect(rest.map((d) => [d.id, d.kind])).toEqual([
      [i2, 'created'],
      [i3, 'changed'],
      [i4, 'deleted'],
      [i5, 'deleted'],
      [i6, 'created'],
    ]);
    expect(live).toBe(3);
  });
});

describe('layouts', () => {
  it.each([
    ['legacy', 'split'],
    ['split', 'legacy'],
  ] as const)('compares a copy in %s with a live tenant in %s', async (copy, live) => {
    const sides = await world.tenant({ copy, live });
    const kinds = await mixedRecords(sides);
    for (const pageSize of [2, 100]) {
      const { differences } = await walkSides(sides, { pageSize });
      expect(kindsOf(differences)).toEqual(kinds);
    }
  });

  it('follows a side whose layout changes between two pages', async () => {
    const sides = await world.tenant({ copy: 'legacy', live: 'legacy' });
    const ids = [newId(), newId(), newId(), newId()].sort();
    for (const id of ids) await sides.put(jsonType, V1, V1, id);
    const compare = (cursor: CompareCursor | null) =>
      compareRecords(sides.copy.db, sides.live.db, { types: [jsonType], cursor, pageSize: 2 });
    const first = await compare(null);
    await sides.live.setLayout('split');
    // Another version in the new table shows which of the two was read.
    for (const id of ids) await sides.live.put(jsonType, id, V2);
    const second = await compare(first.next);
    expect(first.differences).toEqual([]);
    expect(second.differences.map((d) => [d.id, d.kind])).toEqual([
      [ids[2], 'changed'],
      [ids[3], 'changed'],
    ]);
  });
});

describe('what comes back', () => {
  it('never has a record of a neighbour tenant in the same two databases', async () => {
    const sides = await world.tenant();
    const neighbour = await world.tenant();
    const kinds = await mixedRecords(sides);
    // The neighbour's records: the same ids in other states, and ids of its own.
    for (const type of [jsonType, tableType]) {
      for (const id of Object.keys(kinds)) await neighbour.put(type, V2, V1, id);
    }
    await mixedRecords(neighbour);
    for (const pageSize of [1, 100]) {
      const { differences, report } = await walkSides(sides, { pageSize });
      expect(kindsOf(differences)).toEqual(kinds);
      expect(differences).toHaveLength(Object.keys(kinds).length);
      for (const id of [jsonType.id, tableType.id]) {
        const type = report.types.find((t) => t.typeId === id);
        expect([type?.copyCount, type?.liveCount]).toEqual([5, 5]);
      }
    }

    // The condition of the statement alone holds too: a superuser is under no row policy.
    const query = (text: string, params?: readonly unknown[]) =>
      superuserQuery('main', text, params);
    const tx = { tenantId: sides.tenantId, storage: { records: testRecordLayout() }, query };
    const superuser: TenantReader = {
      tenantId: sides.tenantId,
      read: (fn) => fn(tx as unknown as TenantReadTx),
    };
    const { differences, report } = await walk(superuser, superuser, { pageSize: 4 });
    expect(differences).toEqual([]);
    expect(report.types.map((t) => [t.typeId, t.liveCount]).sort()).toEqual(
      [
        [jsonType.id, 5],
        [tableType.id, 5],
        [onlyLive.id, 1],
      ].sort(),
    );
  });

  it('never has a value of a record, whatever its field', async () => {
    const sides = await world.tenant();
    const marker = `zz${randomUUID().slice(0, 8)}`;
    const markerId = randomUUID();
    const valuesOf = (type: RecordTypeDef): Values =>
      byId(type, {
        text: marker,
        long_text: marker,
        number: '918273645.5',
        money: { amount: 918273645, currency: 'XTS' },
        date: '1987-06-05',
        date_time: '1987-06-05T04:03:02.000Z',
        boolean: true,
        choice: marker,
        multi_choice: [marker],
        reference: markerId,
        user: markerId,
        email: `${marker}@example.com`,
        phone: `+31 ${marker}`,
        url: `https://${marker}.example.com`,
      });
    for (const type of [jsonType, tableType]) {
      expect(Object.keys(valuesOf(type))).toHaveLength(type.fields.length);
      const states: [State, State][] = [
        [V1, V2],
        [V1, DELETED],
        [V1, GONE],
        [GONE, V1],
        [V1, V1],
      ];
      const full = (s: State): State => s && { ...s, values: valuesOf(type), ownerId: markerId };
      for (const [copy, live] of states) await sides.put(type, full(copy), full(live));
    }
    const seen: Seen[] = [];
    const { pages, differences, report } = await walk(
      watched(sides.copy.db, seen),
      watched(sides.live.db, seen),
      { pageSize: 2 },
    );
    expect(differences).toHaveLength(8);
    for (const text of [JSON.stringify(pages), JSON.stringify(report)]) {
      for (const value of [marker, markerId, '918273645', 'XTS', '1987-06-05']) {
        expect(text).not.toContain(value);
      }
    }
    // Nor does a value leave the database.
    const columns = new Set(seen.flatMap((s) => s.rows.flatMap((r) => Object.keys(r))));
    expect([...columns].sort()).toEqual(['deleted', 'id', 'type_id', 'updated_at', 'version']);
    for (const value of [marker, markerId]) {
      expect(JSON.stringify(seen.map((s) => s.rows))).not.toContain(value);
    }
  });
});

describe('the page statements over 20,000 rows', () => {
  const ROWS = 20_000;
  let sides: TwoSides;
  beforeAll(async () => {
    sides = await world.tenant({ copy: 'legacy', live: 'split' });
    const fill = (table: string, type: RecordTypeDef) =>
      `insert into ${table} (tenant_id, id, type_id)
       select current_setting('app.tenant_id')::uuid, gen_random_uuid(), '${type.id}'::uuid
         from generate_series(1, ${ROWS})`;
    await sides.copy.run(fill('tenant.records', jsonType));
    await sides.live.run(fill('tenant.records_v2', jsonType));
    await sides.copy.run(fill('tenant.rt_sample', tableType));
  });

  interface PlanNode {
    'Node Type': string;
    'Index Name'?: string;
    Plans?: PlanNode[];
  }
  const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

  it('use the primary key and sort nothing, for a first and for a later page', async () => {
    const pages = async () => {
      const seen: Seen[] = [];
      const page = (cursor: CompareCursor | null) =>
        compareRecords(watched(sides.copy.db, seen, true), watched(sides.live.db, seen, true), {
          types,
          cursor,
        });
      const first = await page(null);
      await page(first.next);
      const typed = await page({ table: 'rt_sample', after: null });
      await page(typed.next);
      return seen;
    };
    // A copy that was just loaded has no statistics; later it has.
    const without = await pages();
    world.analyzeCopy();
    const seen = [...without, ...(await pages())];
    expect(seen).toHaveLength(16);
    expect(seen.filter((s) => s.rows.length === 5_000)).toHaveLength(12);
    for (const { plan } of seen) {
      const nodes = nodesOf((plan as [{ Plan: PlanNode }])[0].Plan);
      const kinds = nodes.map((n) => n['Node Type']);
      expect(kinds.filter((k) => /sort|seq scan|bitmap/i.test(k))).toEqual([]);
      expect(nodes.flatMap((n) => n['Index Name'] ?? [])).toEqual([
        expect.stringMatching(/^(records|records_v2_p\d\d|rt_sample)_pkey$/),
      ]);
    }
  });
});

describe('the report', () => {
  const A = '0190a5e0-0000-7000-8000-00000000000a';
  const B = '0190a5e0-0000-7000-8000-00000000000b';
  const pageOf = (
    differences: RecordDifference[],
    counts: ComparePage['counts'] = {},
  ): ComparePage => ({ differences, counts, next: null });
  const of = (typeId: string, kind: RecordDifference['kind'], ...ids: string[]) =>
    ids.map((id): RecordDifference => ({ typeId, id, kind }));
  const freeze = <T>(value: T): T => {
    if (typeof value === 'object' && value !== null) {
      for (const inner of Object.values(value)) freeze(inner);
      Object.freeze(value);
    }
    return value;
  };

  it('adds pages up, types in the order of their ids, and changes no argument', () => {
    const one = freeze(
      pageOf([...of(B, 'changed', 'b1'), ...of(B, 'deleted', 'b2')], { [B]: { copy: 4, live: 3 } }),
    );
    const two = freeze(
      pageOf([...of(A, 'created', 'a1'), ...of(B, 'changed', 'b3')], {
        [B]: { copy: 1, live: 1 },
        [A]: { copy: 0, live: 1 },
      }),
    );
    const first = freeze(addToReport(null, one));
    const list = { changed: [], deleted: [], created: [], truncated: false };
    expect(addToReport(first, two)).toEqual({
      types: [
        { ...list, typeId: A, copyCount: 0, liveCount: 1, created: ['a1'] },
        { ...list, typeId: B, copyCount: 5, liveCount: 4, changed: ['b1', 'b3'], deleted: ['b2'] },
      ],
    });
    expect(first.types).toHaveLength(1);
    expect(addToReport(null, pageOf([]))).toEqual({ types: [] });
  });

  it('stops a list at its limit and marks only its type', () => {
    const counts = { [A]: { copy: 9, live: 9 }, [B]: { copy: 2, live: 2 } };
    const page = pageOf(
      [...of(A, 'changed', '1', '2', '3'), ...of(A, 'deleted', '4', '5'), ...of(B, 'changed', '6')],
      counts,
    );
    const once = addToReport(null, page, { perList: 2 });
    expect(once.types).toMatchObject([
      { copyCount: 9, changed: ['1', '2'], deleted: ['4', '5'], truncated: true },
      { copyCount: 2, changed: ['6'], truncated: false },
    ]);
    // A later page that loses nothing leaves the mark; the counts go on.
    const twice = addToReport(once, pageOf(of(B, 'changed', '7'), counts), { perList: 2 });
    expect(twice.types).toMatchObject([
      { copyCount: 18, changed: ['1', '2'], truncated: true },
      { copyCount: 4, changed: ['6', '7'], truncated: false },
    ]);
  });

  it('stops every list at the limit over all of them', () => {
    const first = addToReport(null, pageOf(of(A, 'changed', '1', '2')), { total: 3 });
    const second = addToReport(
      first,
      pageOf([...of(B, 'deleted', '3', '4'), ...of(A, 'created', '5')], {
        [A]: { copy: 2, live: 3 },
        [B]: { copy: 2, live: 0 },
      }),
      { total: 3 },
    );
    expect(second.types).toMatchObject([
      { changed: ['1', '2'], created: [], liveCount: 3, truncated: true },
      { deleted: ['3'], copyCount: 2, truncated: true },
    ]);
  });

  it('keeps 10,000 ids per list and 100,000 in all unless told otherwise', () => {
    expect([REPORT_IDS_PER_LIST, REPORT_IDS_TOTAL]).toEqual([10_000, 100_000]);
    const typeIds = Array.from({ length: 11 }, (_, i) => `type-${String(i).padStart(2, '0')}`);
    const full = (extra: number) => Array.from({ length: 10_000 + extra }, (_, i) => String(i));
    let report: CopyReport | null = null;
    for (const [i, id] of typeIds.entries()) {
      report = addToReport(report, pageOf(of(id, 'created', ...full(i === 0 ? 1 : 0))));
    }
    expect(report?.types.map((t) => t.created.length)).toEqual([...Array(10).fill(10_000), 0]);
    expect(report?.types.map((t) => t.truncated)).toEqual([true, ...Array(9).fill(false), true]);
  });
});

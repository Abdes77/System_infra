// TS10BS10: what a tenant transaction knows of the record types placed elsewhere
// (docs/design/part-33.md 2.9, docs/contracts/tenancy.md §4.1): `tx.storage.types`,
// `currentTypePlacement`, the setting `erp.type_moves` and the maps kept per process. The
// placements are plain rows written as the migrator on the `test` databases, with made-up table
// names: no platform row and no generated table. The statements a transaction sends are counted on
// the client side, through a module mock of `postgres`, as in hosting/round-trips.test.ts.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Change,
  DbRole,
  SqlRunner,
  TenantReadTx,
  TenantWriteTx,
  TestTenant,
  TypePlacement,
} from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  closeSnapshot,
  commitChange,
  currentTypePlacement,
  getTenantDb,
  snapshotTenantDb,
} from '../src/index.ts';
import { recordsLockKey } from '../src/storage.ts';
import { endTenantPools, runWriteTransaction } from '../src/tenant-db.ts';
import {
  createTestTenant,
  endReportingPools,
  poolProbe,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
  tenantDatabases,
} from '../src/testing.ts';
import { typeMovesColumn, typePlacementsOf } from '../src/type-placements.ts';
import { inTenant } from './contract/support.ts';

const counter = vi.hoisted(() => ({ transactions: [] as string[][] }));

vi.mock('postgres', async (importOriginal) => {
  const actual = await importOriginal<typeof import('postgres')>();
  type Fn = (...args: unknown[]) => unknown;
  const real = actual.default as unknown as Fn;
  const counting = (...args: unknown[]): unknown => {
    const sql = real(...args) as { begin: Fn };
    const begin = sql.begin;
    sql.begin = (...beginArgs: unknown[]) => {
      const fn = beginArgs.pop() as (tx: unknown) => unknown;
      const statements: string[] = [];
      counter.transactions.push(statements);
      return begin(...beginArgs, (tx: { unsafe: Fn }) => {
        const unsafe = tx.unsafe;
        tx.unsafe = (...unsafeArgs: unknown[]) => {
          statements.push(String(unsafeArgs[0]));
          return unsafe(...unsafeArgs);
        };
        return fn(tx);
      });
    };
    return sql;
  };
  Object.assign(counting, actual.default);
  return { ...actual, default: counting };
});

type Role = Exclude<DbRole, 'dispatch'>;
const ROLES: Role[] = ['client', 'admin', 'migrator'];
const STATES = [
  'flagged',
  'planned',
  'created',
  'copying',
  'ready',
  'switching',
  'moved',
  'failed',
  'cancelled',
  'reverting',
  'reverted',
] as const;
type State = (typeof STATES)[number];
const SHOWN: readonly State[] = ['copying', 'ready', 'switching', 'moved', 'reverting'];
const WITH_TABLE: readonly State[] = ['moved', 'reverting'];
/** What a transaction sends besides `begin` and `commit` (KDB1; the migrator takes no lock). */
const READ = 2;
const WRITE: Record<Role, number> = { client: 3, admin: 3, migrator: 2 };
const SETTING = `select current_setting('erp.type_moves', true) as value`;

/** A made-up name of a generated table. */
const madeUp = (n: number): string => `rt_m_${n.toString(16).padStart(40, '0')}`;
const columnOf = (fieldId: string): string => `f_${fieldId.replaceAll('-', '')}`;

const tenants: TestTenant[] = [];
async function tenant(database?: string): Promise<TestTenant> {
  const t = await createTestTenant(database ? { database } : {});
  tenants.push(t);
  return t;
}

const asMigrator = <T>(t: TestTenant, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  inTenant('migrator', t.target, t.tenantId, fn, true);

interface Column {
  field: string;
  state: 'requested' | 'added' | 'filling' | 'live';
  index?: 'none' | 'requested' | 'ready' | 'failed';
}
interface Placed {
  type: string;
  state: State;
  rev?: number;
  table?: string | null;
  /** When the table was made; null leaves it out. */
  created?: string | null;
  columns?: Column[];
}
const CREATED = '2026-12-01T10:00:00.123456Z';

/** The column rows first: they bump the `rev` of a placement that is there. */
async function place(c: SqlRunner, t: TestTenant, p: Placed): Promise<void> {
  for (const { field, state, index } of p.columns ?? []) {
    await c.query(
      `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state, index_state)
       values ($1::uuid, $2::uuid, $3::uuid, 'text', $4, $5)`,
      [t.tenantId, p.type, field, state, index ?? 'none'],
    );
  }
  await c.query(
    `insert into tenant.record_type_placements
       (tenant_id, type_id, state, rev, table_name, table_created_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6::text::timestamptz)`,
    [t.tenantId, p.type, p.state, p.rev ?? 1, p.table ?? null, p.created ?? null],
  );
}
async function unplace(c: SqlRunner, t: TestTenant, type: string): Promise<void> {
  for (const table of ['record_type_placements', 'record_type_columns']) {
    await c.query(`delete from tenant.${table} where tenant_id = $1::uuid and type_id = $2::uuid`, [
      t.tenantId,
      type,
    ]);
  }
}

const change = <T>(apply: (tx: TenantWriteTx) => Promise<T>): Change<T> => ({
  actor: { userId: null, staffId: null, requestId: 'type-placements-test' },
  action: 'test.type_placements',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events: () => [{ topic: 'test.type_placements', payload: {} }],
});

interface Seen {
  types: TenantReadTx['storage']['types'];
  setting: string | null;
}
async function see(tx: SqlRunner & Pick<TenantReadTx, 'storage'>): Promise<Seen> {
  const [row] = await tx.query<{ value: string | null }>(SETTING);
  return { types: tx.storage.types, setting: row?.value ?? null };
}
const read = (t: TestTenant, role: Role = 'client') => getTenantDb(t.tenantId, role).read(see);
const write = (t: TestTenant, role: Role = 'client') =>
  commitChange(getTenantDb(t.tenantId, role), change(see));

/** The number of statements of each transaction `work` began, `begin` and `commit` excluded. */
async function sentBy(work: () => Promise<unknown>): Promise<number[]> {
  counter.transactions.length = 0;
  await work();
  return counter.transactions.map((statements) => statements.length);
}
const nothing = async (): Promise<void> => {};
const plainRead = (t: TestTenant, role: Role = 'client') =>
  getTenantDb(t.tenantId, role).read(nothing);
const plainWrite = (t: TestTenant, role: Role = 'client') =>
  runWriteTransaction(getTenantDb(t.tenantId, role), nothing);

const kept = (): Map<string, unknown> | undefined =>
  (globalThis as Record<symbol, unknown>)[Symbol.for('erp.db.typePlacements')] as
    | Map<string, unknown>
    | undefined;

beforeEach(() => {
  kept()?.clear();
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
  await endTenantPools();
});

describe('what a transaction reads of the placements', () => {
  it('no placement: the setting is 0 and not one statement more', async () => {
    const t = await tenant();
    const counts = async () => {
      const got: Record<string, number[]> = {};
      for (const role of ROLES) {
        got[role] = [
          ...(await sentBy(() => plainRead(t, role))),
          ...(await sentBy(() => plainWrite(t, role))),
        ];
      }
      return got;
    };
    const asBefore = {
      client: [READ, WRITE.client],
      admin: [READ, WRITE.admin],
      migrator: [READ, WRITE.migrator],
    };
    expect(await counts()).toEqual(asBefore);
    for (const role of ['client', 'admin'] as const) {
      expect(await read(t, role)).toEqual({ types: {}, setting: '0' });
      expect(await write(t, role)).toEqual({ types: {}, setting: '0' });
    }
    // Always the same empty object.
    expect((await read(t)).types).toBe((await write(t, 'admin')).types);
    // A type on its way costs no statement either: only a moved one needs its map.
    const type = newId();
    await asMigrator(t, (c) => place(c, t, { type, state: 'copying' }));
    expect(await counts()).toEqual(asBefore);
    expect(await read(t)).toEqual({
      types: { [type]: { state: 'copying', rev: '1' } },
      setting: '1',
    });
    // And once it is gone, the setting is 0 again.
    await asMigrator(t, (c) => unplace(c, t, type));
    expect(await read(t)).toEqual({ types: {}, setting: '0' });
    expect(await counts()).toEqual(asBefore);
  });

  it('each of the five states shows, the others do not', async () => {
    const t = await tenant();
    const types = STATES.map((state, i) => ({ state, type: newId(), rev: i + 3 }));
    await asMigrator(t, async (c) => {
      for (const p of types) {
        await place(c, t, { ...p, table: madeUp(p.rev), created: CREATED });
      }
    });
    const expected = Object.fromEntries(
      types
        .filter((p) => SHOWN.includes(p.state))
        .map(({ state, type, rev }) => [
          type,
          {
            state,
            rev: String(rev),
            ...(WITH_TABLE.includes(state) ? { table: madeUp(rev), columns: {} } : {}),
          },
        ]),
    );
    expect(Object.keys(expected)).toHaveLength(5);
    expect(await read(t)).toEqual({ types: expected, setting: '1' });
    expect(await write(t)).toEqual({ types: expected, setting: '1' });

    // A tenant whose placements are all in the other states has none.
    const quiet = await tenant();
    await asMigrator(quiet, async (c) => {
      for (const state of STATES.filter((s) => !SHOWN.includes(s))) {
        await place(c, quiet, { type: newId(), state, table: madeUp(1), created: CREATED });
      }
    });
    expect(await read(quiet)).toEqual({ types: {}, setting: '0' });
    expect(await write(quiet)).toEqual({ types: {}, setting: '0' });
  });

  it('currentTypePlacement gives the entry of the running transaction and throws outside one', async () => {
    const t = await tenant();
    const type = newId();
    await asMigrator(t, (c) => place(c, t, { type, state: 'ready' }));
    expect(() => currentTypePlacement(type)).toThrow('no tenant transaction is running');
    let late: () => unknown = () => null;
    await getTenantDb(t.tenantId).read(async (tx) => {
      expect(currentTypePlacement(type)).toBe(tx.storage.types[type]);
      expect(currentTypePlacement(type)).toEqual({ state: 'ready', rev: '1' });
      expect(currentTypePlacement(newId())).toBeUndefined();
      expect(currentTypePlacement('constructor')).toBeUndefined();
      late = () => currentTypePlacement(type);
    });
    expect(late).toThrow('no tenant transaction is running');
  });

  it('a write reads the placements after the lock', async () => {
    const t = await tenant();
    const type = newId();
    const key = `select pg_advisory_xact_lock(${recordsLockKey(1)})`;
    let writing: Promise<Seen> | undefined;
    await asMigrator(t, async (c) => {
      await c.query(key, [t.tenantId]);
      writing = write(t);
      // The write waits for the lock before the placement exists.
      for (let waiting = 0; waiting === 0; ) {
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_locks w join pg_locks h
             on h.locktype = 'advisory' and h.pid = pg_backend_pid() and h.granted
            and h.classid = w.classid and h.objid = w.objid and h.objsubid = w.objsubid
          where w.locktype = 'advisory' and not w.granted`,
        );
        waiting = row?.n ?? 0;
      }
      await place(c, t, { type, state: 'switching' });
    });
    expect(await writing).toEqual({
      types: { [type]: { state: 'switching', rev: '1' } },
      setting: '1',
    });
  });

  it('a save of a type that is copied is noted, and of any other type is not', async () => {
    const t = await tenant();
    const [type, other, id] = [newId(), newId(), newId()];
    await asMigrator(t, (c) => place(c, t, { type, state: 'copying' }));
    await commitChange(
      getTenantDb(t.tenantId),
      change(async (tx) => {
        for (const [recordId, typeId] of [
          [id, type],
          [newId(), other],
        ]) {
          await tx.query(
            `insert into tenant.records_v2 (tenant_id, id, type_id, data)
             values ($1::uuid, $2::uuid, $3::uuid, '{}')`,
            [t.tenantId, recordId, typeId],
          );
        }
      }),
    );
    const notes = await getTenantDb(t.tenantId).read((tx) =>
      tx.query('select type_id::text as type, id::text as id from tenant.record_type_move_dirty'),
    );
    expect(notes).toEqual([{ type, id }]);
  });

  it('the setting ends with the transaction', async () => {
    const t = await tenant();
    const placed = await tenant();
    await asMigrator(placed, (c) => place(c, placed, { type: newId(), state: 'copying' }));
    for (const role of ROLES) {
      await Promise.all(
        [t, placed].flatMap((of) => [read(of, role), read(of, role), write(of, role)]),
      );
      const left = await Promise.all(
        Array.from({ length: 12 }, () =>
          poolProbe<{ value: string | null }>(
            t.databaseId,
            `select current_setting('erp.type_moves', true) as value, pg_sleep(0.05)::text as s`,
            role,
          ),
        ),
      );
      for (const row of left.flat()) expect(['', null]).toContain(row.value);
    }
  });

  it('a write of the migrator always has the guard on', async () => {
    const t = await tenant();
    expect(await write(t, 'migrator')).toEqual({ types: {}, setting: '1' });
    // It reads as any role does: a read writes nothing the guard could miss.
    expect(await read(t, 'migrator')).toEqual({ types: {}, setting: '0' });
  });

  it('every role sees it, read and write', async () => {
    for (const db of tenantDatabases()) {
      const t = await tenant(db.id);
      const [copying, moved, field] = [newId(), newId(), newId()];
      await asMigrator(t, async (c) => {
        await place(c, t, { type: copying, state: 'copying' });
        await place(c, t, {
          type: moved,
          state: 'moved',
          table: madeUp(7),
          created: CREATED,
          columns: [{ field, state: 'live' }],
        });
      });
      const types = {
        [copying]: { state: 'copying', rev: '1' },
        [moved]: {
          state: 'moved',
          rev: '1',
          table: madeUp(7),
          columns: {
            [field]: { column: columnOf(field), kind: 'text', state: 'live', indexReady: false },
          },
        },
      };
      for (const role of ROLES) {
        kept()?.clear();
        expect(await read(t, role), `${db.id} ${role} read`).toEqual({ types, setting: '1' });
        kept()?.clear();
        expect(await write(t, role), `${db.id} ${role} write`).toEqual({ types, setting: '1' });
      }
    }
  });

  it('a snapshot shows the placements it holds and keeps no map', async () => {
    const t = await tenant();
    const type = newId();
    await asMigrator(t, (c) =>
      place(c, t, { type, state: 'moved', table: madeUp(9), created: CREATED }),
    );
    // The database itself stands in for its copy.
    const override = { database: tenantDatabases().find((d) => d.id === t.databaseId)?.name };
    if (!override.database) throw new Error('no database name');
    const db = snapshotTenantDb(t.tenantId, { database: override.database });
    const types = await db.read(async (tx) => tx.storage.types);
    expect(types).toEqual({ [type]: { state: 'moved', rev: '1', table: madeUp(9), columns: {} } });
    expect(kept()?.size ?? 0).toBe(0);
    await closeSnapshot({ database: override.database });
  });
});

describe('the table and the columns of a moved type', () => {
  it('a moved type has its table and its columns', async () => {
    const t = await tenant();
    const [type, back, requested, added, filling, live] = Array.from({ length: 6 }, () => newId());
    if (!type || !back || !requested || !added || !filling || !live) throw new Error('no id');
    await asMigrator(t, async (c) => {
      await place(c, t, {
        type,
        state: 'moved',
        rev: 12,
        table: madeUp(1),
        created: CREATED,
        columns: [
          { field: requested, state: 'requested', index: 'requested' },
          { field: added, state: 'added', index: 'failed' },
          { field: filling, state: 'filling', index: 'requested' },
          { field: live, state: 'live', index: 'ready' },
        ],
      });
      await place(c, t, { type: back, state: 'reverting', table: madeUp(2), created: CREATED });
    });
    // The two missing maps come in one query, before the callback.
    expect(await sentBy(() => plainRead(t))).toEqual([READ + 1]);
    const { types } = await read(t);
    expect(types).toEqual({
      [type]: {
        state: 'moved',
        rev: '12',
        table: madeUp(1),
        columns: {
          [added]: { column: columnOf(added), kind: 'text', state: 'added', indexReady: false },
          [filling]: {
            column: columnOf(filling),
            kind: 'text',
            state: 'filling',
            indexReady: false,
          },
          [live]: { column: columnOf(live), kind: 'text', state: 'live', indexReady: true },
        },
      },
      [back]: { state: 'reverting', rev: '1', table: madeUp(2), columns: {} },
    });
    // One caller cannot change what the next one gets.
    const placement = types[type];
    for (const part of [types, placement, placement?.columns, placement?.columns?.[live]]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  it('a new revision is never served from the old map', async () => {
    const t = await tenant();
    const [type, field] = [newId(), newId()];
    await asMigrator(t, (c) =>
      place(c, t, {
        type,
        state: 'moved',
        table: madeUp(1),
        created: CREATED,
        columns: [{ field, state: 'added' }],
      }),
    );
    const seen = async () => (await read(t)).types[type];
    expect(await seen()).toMatchObject({ rev: '1', columns: { [field]: { state: 'added' } } });
    const step = (set: string) =>
      asMigrator(t, (c) =>
        c.query(
          `update tenant.record_type_columns set ${set} where tenant_id = $1::uuid and type_id = $2::uuid`,
          [t.tenantId, type],
        ),
      );
    await step(`state = 'filling'`);
    expect(await seen()).toMatchObject({ rev: '2', columns: { [field]: { state: 'filling' } } });
    await step(`index_state = 'ready'`);
    expect(await seen()).toMatchObject({ rev: '3', columns: { [field]: { indexReady: true } } });
    await asMigrator(t, (c) =>
      c.query(
        `update tenant.record_type_placements set state = 'reverting' where tenant_id = $1::uuid`,
        [t.tenantId],
      ),
    );
    expect(await seen()).toMatchObject({ rev: '4', state: 'reverting' });
    // The old revisions are gone, not only passed over.
    expect(kept()?.size).toBe(1);
  });

  it('a placement deleted and made again with the same rev is never served from the old map', async () => {
    const t = await tenant();
    const [type, field] = [newId(), newId()];
    const make = (n: number, created: string | null, state: Column['state']) =>
      asMigrator(t, async (c) => {
        await unplace(c, t, type);
        await place(c, t, {
          type,
          state: 'moved',
          rev: 5,
          table: madeUp(n),
          created,
          columns: [{ field, state }],
        });
      });
    const seen = async () => (await read(t)).types[type];
    await make(1, CREATED, 'live');
    expect(await seen()).toMatchObject({ rev: '5', table: madeUp(1) });
    // One microsecond later is another table.
    await make(2, CREATED.replace('456Z', '457Z'), 'added');
    expect(await seen()).toMatchObject({
      rev: '5',
      table: madeUp(2),
      columns: { [field]: { state: 'added' } },
    });
    // Without that time nothing tells the two apart: such a map is not kept.
    await make(3, null, 'live');
    expect(await seen()).toMatchObject({ rev: '5', table: madeUp(3) });
    await make(4, null, 'live');
    expect(await seen()).toMatchObject({ rev: '5', table: madeUp(4) });
  });

  it('two tenants with one type id in one process each get their own table', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const type = newId();
    const make = (t: TestTenant, n: number) =>
      asMigrator(t, (c) =>
        place(c, t, { type, state: 'moved', table: madeUp(n), created: CREATED }),
      );
    await make(a, 1);
    await make(b, 2);
    for (let round = 0; round < 3; round++) {
      const [inA, inB] = await Promise.all([read(a), read(b)]);
      expect(inA.types[type]?.table).toBe(madeUp(1));
      expect(inB.types[type]?.table).toBe(madeUp(2));
    }
    expect(kept()?.size).toBe(2);
  });

  it('a forged table name is refused', async () => {
    // The database refuses any name but `rt_m_` and 40 hex digits, but accepts a row without one.
    const t = await tenant();
    const type = newId();
    await asMigrator(t, (c) => place(c, t, { type, state: 'moved', created: CREATED }));
    const ran = vi.fn(async () => {});
    await expect(getTenantDb(t.tenantId).read(ran)).rejects.toThrow('names no generated table');
    await expect(commitChange(getTenantDb(t.tenantId), change(ran))).rejects.toThrow(
      'names no generated table',
    );
    expect(ran).not.toHaveBeenCalled();
    // A name the database would have let through is refused here too, and never kept.
    const row = { id: type, state: 'moved', rev: '1', created: '1' };
    for (const table of [
      'records_v2',
      'rt_m_',
      `${madeUp(1)}0`,
      madeUp(0xab).toUpperCase(),
      `${madeUp(1)}\n`,
      `${madeUp(1)}; drop table tenant.records_v2`,
      `x${madeUp(1)}`,
      7,
    ]) {
      const query = async () => [{ ...row, table, columns: null }] as never[];
      await expect(
        typePlacementsOf({ types: [row] }, query, 'db', t.tenantId),
        String(table),
      ).rejects.toThrow('names no generated table');
    }
    expect(kept()?.size ?? 0).toBe(0);
  });

  it('the map is read once for many transactions', async () => {
    const t = await tenant();
    const type = newId();
    await asMigrator(t, (c) =>
      place(c, t, { type, state: 'moved', table: madeUp(1), created: CREATED }),
    );
    expect(await sentBy(() => plainRead(t))).toEqual([READ + 1]);
    for (const role of ROLES) {
      expect(await sentBy(() => plainRead(t, role)), role).toEqual([READ]);
      expect(await sentBy(() => plainWrite(t, role)), role).toEqual([WRITE[role]]);
    }
    const first = (await read(t)).types[type];
    expect((await read(t)).types[type]).toBe(first);
    // A second copy of the package (an online step) reads the same maps.
    vi.resetModules();
    const copy = await import('../src/tenant-db.ts');
    try {
      const again = await copy.getTenantDb(t.tenantId).read(async (tx) => tx.storage.types[type]);
      expect(again).toBe(first);
    } finally {
      await copy.endTenantPools();
    }
  });

  it('at most 500 maps are kept, the least recently used go first', async () => {
    const tenantId = newId();
    const asked: string[][] = [];
    const get = async (id: string) => {
      const row = { id, state: 'moved', rev: '1', created: '1' };
      await typePlacementsOf(
        { types: [row] },
        async (_text, params) => {
          asked.push(params?.[0] as string[]);
          return [{ ...row, table: madeUp(1), columns: null }] as never[];
        },
        'db',
        tenantId,
      );
    };
    const ids = Array.from({ length: 501 }, () => newId());
    for (const id of ids.slice(0, 500)) await get(id);
    expect(kept()?.size).toBe(500);
    await get(ids[0] as string);
    await get(ids[500] as string);
    expect(kept()?.size).toBe(500);
    asked.length = 0;
    await get(ids[0] as string);
    await get(ids[2] as string);
    expect(asked).toEqual([]);
    await get(ids[1] as string);
    expect(asked).toEqual([[ids[1]]]);
  });

  it('a placement that changes between the prologue and the query of the maps', async () => {
    const t = await tenant();
    const [changed, reverted, gone, field] = [newId(), newId(), newId(), newId()];
    await asMigrator(t, async (c) => {
      for (const [n, type] of [changed, reverted, gone].entries()) {
        const state = type === reverted ? 'reverting' : 'moved';
        await place(c, t, { type, state, table: madeUp(n + 1), created: CREATED });
      }
    });
    const prologue = `select ${typeMovesColumn(false)}`;
    const types = await inTenant('client', t.target, t.tenantId, async (c) => {
      const [row] = await c.query(prologue);
      await asMigrator(t, async (m) => {
        await m.query(
          `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
           values ($1::uuid, $2::uuid, $3::uuid, 'text', 'added')`,
          [t.tenantId, changed, field],
        );
        await m.query(
          `update tenant.record_type_placements set state = 'reverted' where type_id = $1::uuid`,
          [reverted],
        );
        await unplace(m, t, gone);
      });
      return typePlacementsOf(row?.type_moves, c.query, 'db', t.tenantId);
    });
    const newer: TypePlacement = {
      state: 'moved',
      rev: '2',
      table: madeUp(1),
      columns: {
        [field]: { column: columnOf(field), kind: 'text', state: 'added', indexReady: false },
      },
    };
    // The newer one is used; a type that went back, or is placed no more, is not in the way.
    expect(types).toEqual({ [changed]: newer });
    // And it is kept under its own revision: the next transaction asks for nothing.
    const again = await inTenant('client', t.target, t.tenantId, async (c) => {
      const [row] = await c.query(prologue);
      return typePlacementsOf(
        row?.type_moves,
        () => Promise.reject(new Error('asked again')),
        'db',
        t.tenantId,
      );
    });
    expect(again[changed]).toBe(types[changed]);
  });

  describe('on the reporting copy', () => {
    afterEach(async () => {
      setReportingProbeForTests(null);
      vi.unstubAllEnvs();
      await endReportingPools();
    });

    it('a read of the reporting copy keeps a map of its own', async () => {
      const t = await tenant();
      const type = newId();
      await asMigrator(t, (c) =>
        place(c, t, { type, state: 'moved', table: madeUp(1), created: CREATED }),
      );
      for (const [name, value] of Object.entries(
        reportingStandInEnv(t.databaseId, 'erp_reporting_ts10bs10'),
      )) {
        vi.stubEnv(name, value);
      }
      const onCopy = () =>
        getTenantDb(t.tenantId, 'client', { copy: 'reporting' }).read(async (tx) => {
          expect(tx.source).toBe('reporting');
          return tx.storage.types[type];
        });
      let main: TypePlacement | undefined;
      let copy: TypePlacement | undefined;
      expect(
        await sentBy(async () => {
          main = (await read(t)).types[type];
        }),
      ).toEqual([READ + 2]);
      // The copy asks for itself, though the database's map is kept, and then keeps its own.
      expect(
        await sentBy(async () => {
          copy = await onCopy();
        }),
      ).toEqual([READ + 1]);
      expect(copy).toEqual(main);
      expect(copy).not.toBe(main);
      expect(await sentBy(onCopy)).toEqual([READ]);
      expect(await onCopy()).toBe(copy);
      expect((await read(t)).types[type]).toBe(main);
      expect(kept()?.size).toBe(2);
    });
  });
});

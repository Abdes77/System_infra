// The catch-up rounds of a tenant move (docs/design/part-30.md 2.20): what a tenant changes through
// the product's own paths while it is copied arrives, a change of an open transaction comes with a
// later round, and a round killed anywhere is run again to the same result. Cases that need no
// horizon run `final` rounds: another test file's open transaction cannot hold those back.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../../../records/src/index.ts';
import { systemPolicy } from '../../../records/src/system.ts';
import { sampleSchema } from '../../../records/src/testing.ts';
import type { Actor, OutboxEvent, Row, SqlRunner, TenantWriteTx } from '../../src/contract.ts';
import { BATCH_ROWS, copyTenant } from '../../src/copy/bulk.ts';
import {
  catchUpRound,
  enough,
  ID_PAGE,
  OVERLAP_MS,
  type RoundOptions,
  type RoundResult,
  readHorizon,
} from '../../src/copy/catchup.ts';
import { MOVE_POLICIES, type TableName } from '../../src/copy/policies.ts';
import { type CopySide, readTenant, writeTenant } from '../../src/copy/session.ts';
import { newId } from '../../src/id.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { newTenantId } from '../../src/testing.ts';
import { commitChange, failEvent, markEventDone, settleEvents } from '../../src/write-path.ts';
import { tenantRows } from '../tenant-rows.ts';
import {
  COPIED_TABLES,
  copyPair,
  horizonPassed,
  insertRow,
  recording,
  registerTenant,
  rowsByTable,
  rowsOf,
  sameRows,
  sameTenant,
  seedEveryTable,
  type TestSide,
  withOneCatalog,
} from './kit.ts';

const pair = copyPair('catchup');
const FAST = { rowsPerSecond: Number.POSITIVE_INFINITY };
const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.catchup' };

const newRow = (table: TableName, tenantId: string): Row => {
  const factory = tenantRows[table.slice('tenant.'.length)];
  if (!factory) throw new Error(`${table} has no row in tenant-rows.ts`);
  return factory(tenantId).row;
};

const add = (side: TestSide, table: TableName, ...rows: Row[]) =>
  writeTenant(side.lane, rows[0]?.tenant_id as string, async (tx) => {
    for (const row of rows) await insertRow(tx, table, row);
  });

/** So that a row added to both sides is the same there: its default is the time of the insert. */
const MADE = { created_at: '2026-01-02T03:04:05Z', updated_at: '2026-01-02T03:04:05Z' };

/** The change-log rows of a write to records that a case makes with SQL. */
const logged = (tenantId: string, ids: readonly string[], typeId = newId()) =>
  writeTenant(pair.source.lane, tenantId, (tx) =>
    tx.query(
      `insert into tenant.change_log (tenant_id, id, type_id, record_id, kind)
       select $1::uuid, gen_random_uuid(), $2::uuid, id::uuid, 'updated'
         from json_array_elements_text($3::text::json) id`,
      [tenantId, typeId, JSON.stringify(ids)],
    ),
  );

// The databases with a catalog that is read once per file; the rounds of the tenant at work read it.
let known: { source: CopySide; target: CopySide };
beforeAll(() => {
  known = { source: withOneCatalog(pair.source), target: withOneCatalog(pair.target) };
});

/** A `final` round over the whole change log that reads the `append` rows of the last minutes. */
const finalRound = (tenantId: string, options: Partial<RoundOptions> = {}) =>
  catchUpRound({
    ...known,
    tenantId,
    from: 0n,
    roundStart: Date.now(),
    final: true,
    throttle: FAST,
    ...options,
  });

// ---------- the tenant at work ----------

const sample = sampleSchema();
const base = sample.types.find((t) => t.storage === 'json') as RecordTypeDef;
const typed = sample.types.find((t) => t.storage === 'table') as RecordTypeDef;
const [DAILY, PLAIN] = [newId(), newId()];
const JSON_TYPE: RecordTypeDef = {
  ...base,
  fields: [
    ...base.fields.map((f) => ({
      ...f,
      ...(f.key === 'number' && { indexed: true }),
      ...(f.key === 'email' && { unique: true }),
    })),
    { id: DAILY, key: 'daily', type: 'text', autoNumber: { pattern: '{YYYY}-{seq:4}' } },
    { id: PLAIN, key: 'plain', type: 'text', autoNumber: { prefix: 'N' } },
  ],
};
const VIEW: SchemaView = { types: [JSON_TYPE, typed] };
const fieldOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const [TEXT, NUMBER, EMAIL, REFERENCE] = ['text', 'number', 'email', 'reference'].map((key) =>
  fieldOf(JSON_TYPE, key),
) as [string, string, string, string];

/** The tenant's own handle, as the API has it. */
const clientOf = (tenantId: string) => tenantDbFor(tenantId, 'client', pair.source.db.env);

const change = <T>(
  tenantId: string,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  events: OutboxEvent[] = [{ topic: 'test.changed', payload: {} }],
) =>
  commitChange(clientOf(tenantId), {
    actor: ACTOR,
    action,
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => events,
  });

describe('rounds while the tenant works', () => {
  const [tenantId, atSource, atTarget] = [newTenantId(), newTenantId(), newTenantId()];
  let store: RecordStore;
  let records: RecordRow[];
  let from: bigint;
  let roundStart: number;
  let first: RoundResult;
  let neighbours: Awaited<ReturnType<typeof readNeighbours>>;
  const readNeighbours = async () => [
    await rowsByTable(pair.source, atSource),
    await rowsByTable(pair.target, atTarget),
  ];
  const round = async (final = false): Promise<RoundResult> => {
    const result = await catchUpRound({
      ...pair,
      tenantId,
      from,
      roundStart,
      final,
      throttle: FAST,
    });
    [from, roundStart] = [result.next, result.startedAt];
    return result;
  };
  const create = (n: number, reference?: string) =>
    store.create(JSON_TYPE.id, {
      values: {
        [TEXT]: `record ${n}`,
        [NUMBER]: n,
        [EMAIL]: `r${n}@example.test`,
        ...(reference && { [REFERENCE]: reference }),
      },
    });
  const update = async (record: RecordRow, values: Record<string, string | number | null>) => {
    const row = await store.update(record.typeId, record.id, {
      expectedVersion: record.version,
      values,
    });
    records = records.map((r) => (r.id === row.id ? row : r));
    return row;
  };
  const idsAt = async (side: TestSide) => {
    const rows = await readTenant(side.lane, tenantId, (tx) =>
      tx.query<{ id: string }>('select id::text from tenant.records_v2'),
    );
    return rows.map((row) => row.id);
  };

  beforeAll(async () => {
    registerTenant(pair.source, tenantId);
    store = createRecordStore({
      db: clientOf(tenantId),
      schema: VIEW,
      policy: systemPolicy(),
      actor: ACTOR,
    });
    await seedEveryTable(pair.source.lane, tenantId);
    await seedEveryTable(pair.source.lane, atSource);
    await seedEveryTable(pair.target.lane, atTarget);
    await add(pair.source, 'tenant.record_unique_fields', {
      ...newRow('tenant.record_unique_fields', tenantId),
      field_id: EMAIL,
      type_id: JSON_TYPE.id,
      state: 'active',
    });
    records = [];
    for (let n = 0; n < 8; n++) records.push(await create(n, records[0]?.id));
    neighbours = await readNeighbours();
    await horizonPassed(pair.source.lane);
    from = await readHorizon(pair.source.lane);
    roundStart = Date.now();
    await copyTenant({ ...pair, tenantId, throttle: FAST, save: async () => {} });
    await sameTenant(pair.source, pair.target, tenantId);
  }, 30_000);

  it('the tenant writes through the check of the database id, which made its hosting row', () => {
    const own = `select value from hosting.settings where key = 'database_id'`;
    expect(pair.source.db.psql(own)).toBe('main');
    const state = `select state from hosting.tenants where tenant_id = '${tenantId}'`;
    expect(pair.source.db.psql(state)).toBe('active');
    expect(pair.target.db.psql(state)).toBe('');
  });

  describe('after records, settings and events changed', () => {
    beforeAll(async () => {
      const [a, b, c, d, e, f] = records as [
        RecordRow,
        RecordRow,
        RecordRow,
        RecordRow,
        RecordRow,
        RecordRow,
      ];
      records.push(await create(100, b.id));
      await store.create(typed.id, { values: { [fieldOf(typed, 'text')]: 'typed' } });
      // A link that moves, one that goes, an index entry that goes, a word that changes.
      await update(b, { [REFERENCE]: c.id, [TEXT]: 'another word' });
      await update(c, { [REFERENCE]: null, [NUMBER]: null });
      // Two records that change their unique values with each other.
      await update(d, { [EMAIL]: null });
      await update(e, { [EMAIL]: 'r3@example.test' });
      await update(records.find((r) => r.id === d.id) as RecordRow, {
        [EMAIL]: 'r4@example.test',
      });
      await store.remove(JSON_TYPE.id, f.id, { expectedVersion: f.version });
      await store.remove(JSON_TYPE.id, a.id, { expectedVersion: a.version });
      const event = (id: string, topic: string): OutboxEvent => ({
        topic,
        payload: { typeId: JSON_TYPE.id, id, version: 3 },
      });
      // The store has no method for these two: `f` comes back, and `a` is erased for good.
      await change(
        tenantId,
        'record.restore',
        (tx) =>
          tx.query(
            `update tenant.records_v2 set deleted_at = null, version = 3 where tenant_id = $1::uuid and id = $2::uuid`,
            [tenantId, f.id],
          ),
        [event(f.id, 'record.restored')],
      );
      await update({ ...f, version: 3 }, { [TEXT]: 'back again' });
      await change(
        tenantId,
        'record.erase',
        (tx) =>
          tx.query('delete from tenant.records_v2 where tenant_id = $1::uuid and id = $2::uuid', [
            tenantId,
            a.id,
          ]),
        [event(a.id, 'record.deleted')],
      );

      await change(tenantId, 'roles.set', async (tx) => {
        await tx.query('delete from tenant.user_roles where tenant_id = $1::uuid', [tenantId]);
        await tx.query('insert into tenant.user_roles values ($1::uuid, $2::uuid, $3::uuid)', [
          tenantId,
          newId(),
          newId(),
        ]);
      });
      await change(tenantId, 'settings.set', (tx) =>
        tx.query(
          'update tenant.offline_settings set max_days = max_days + 1 where tenant_id = $1::uuid',
          [tenantId],
        ),
      );
      const open = await readTenant(pair.source.lane, tenantId, (tx) =>
        tx.query<{ id: string }>(
          `select id::text from tenant.outbox where processed_at is null
           union all select id::text from tenant.outbox_v2 where processed_at is null`,
        ),
      );
      const [done, failed, ...settled] = open.map((row) => row.id) as [string, string, ...string[]];
      await markEventDone(clientOf(tenantId), done, 'job', ['job']);
      await failEvent(clientOf(tenantId), failed);
      expect(await settleEvents(clientOf(tenantId), settled.slice(0, 5))).toBe(5);
      await horizonPassed(pair.source.lane);
    }, 30_000);

    it('a round makes every table equal', async () => {
      expect(await idsAt(pair.target)).toContain((records[0] as RecordRow).id);
      const before = from;
      first = await round();
      const rows = await sameTenant(pair.source, pair.target, tenantId);
      expect(Object.keys(rows)).toEqual(COPIED_TABLES);
      expect(await idsAt(pair.target)).not.toContain((records[0] as RecordRow).id);
      // Eight changed records: a to f, the new one and the typed one.
      expect(first.recordIds).toBe(8);
      expect(first.next).toBeGreaterThan(before);
      expect(Math.abs(first.startedAt - Date.now())).toBeLessThan(60_000);
      expect(first.ms).toBeGreaterThan(0);
      for (const table of [
        'tenant.records_v2',
        'tenant.rt_sample',
        'tenant.record_index_v2',
        'tenant.search_index',
        'tenant.record_links',
        'tenant.record_versions',
        'tenant.record_unique_keys',
        'tenant.record_counters',
        'tenant.record_counter_scopes',
        'tenant.jobs_done',
        'tenant.offline_settings',
        'tenant.user_roles',
      ] as const) {
        expect(first.rows[table], table).toBeGreaterThan(0);
      }
      expect(
        (first.rows['tenant.audit_log'] ?? 0) + (first.rows['tenant.audit_log_v2'] ?? 0),
      ).toBeGreaterThan(10);
      expect(
        (first.rows['tenant.outbox'] ?? 0) + (first.rows['tenant.outbox_v2'] ?? 0),
      ).toBeGreaterThan(10);
      // A small table that did not change is read, and not written.
      expect(first.rows['tenant.currencies']).toBeUndefined();
    });
  });

  describe('with a transaction open across the horizon', () => {
    const late = newId();
    let end: () => void;
    let ended: Promise<unknown>;

    beforeAll(async () => {
      await horizonPassed(pair.source.lane);
      const gate = new Promise<void>((resolve) => {
        end = resolve;
      });
      await new Promise<void>((written, refused) => {
        ended = change(
          tenantId,
          'record.create',
          async (tx) => {
            await tx.query(
              `insert into tenant.records_v2 (tenant_id, id, type_id, data)
               values ($1::uuid, $2::uuid, $3::uuid, '{}')`,
              [tenantId, late, JSON_TYPE.id],
            );
            written();
            await gate;
          },
          [{ topic: 'record.created', payload: { typeId: JSON_TYPE.id, id: late, version: 1 } }],
        );
        ended.catch(refused);
      });
      records.push(await create(200));
    }, 30_000);

    it('a round leaves out what is above the horizon, and the next one brings it', async () => {
      const second = await round();
      expect(second.next).toBeGreaterThanOrEqual(first.next);
      expect(second.recordIds).toBe(0);
      end();
      await ended;
      expect(await idsAt(pair.target)).not.toContain(late);
    });

    describe('that has ended', () => {
      beforeAll(() => horizonPassed(pair.source.lane), 30_000);

      it('is in the next round', async () => {
        expect((await round()).recordIds).toBe(2);
        expect(await idsAt(pair.target)).toContain(late);
        await sameTenant(pair.source, pair.target, tenantId);
      });
    });
  });

  it('a final round takes every change, beside an open transaction of another tenant', async () => {
    const holder = pair.source.lanes[1] as SqlRunner;
    await holder.query('begin');
    try {
      const [open] = await holder.query<{ txid: string }>(
        `select set_config('app.tenant_id', $1, true), pg_current_xact_id()::text as txid`,
        [atSource],
      );
      const last = records.at(-1) as RecordRow;
      await update(last, { [TEXT]: 'the last word' });
      expect((await round()).recordIds).toBe(0);
      const final = await round(true);
      expect(final.recordIds).toBe(1);
      expect(final.next).toBeLessThanOrEqual(BigInt(open?.txid as string));
    } finally {
      await holder.query('rollback');
    }
    await sameTenant(pair.source, pair.target, tenantId);
  });

  it('left the neighbours as they were', async () => {
    expect(await readNeighbours()).toEqual(neighbours);
    for (const [side, id] of [
      [pair.target, atSource],
      [pair.source, atTarget],
    ] as const) {
      expect(Object.values(await rowsByTable(side, id)).flat()).toEqual([]);
    }
  });
});

// ---------- the parts of a round ----------

describe('record tables', () => {
  it('names each record once, from the given transaction on, over several pages', async () => {
    const tenantId = newTenantId();
    const table = 'tenant.record_versions';
    const ids = Array.from({ length: ID_PAGE + 1 }, () => newId());
    const typeId = newId();
    const early = { ...newRow(table, tenantId), type_id: typeId };
    await add(pair.source, table, early);
    await logged(tenantId, [early.record_id as string], typeId);
    const [row] = await pair.source.lane.query<{ next: string }>(
      'select pg_snapshot_xmax(pg_current_snapshot())::text as next',
    );
    await writeTenant(pair.source.lane, tenantId, (tx) =>
      tx.query(
        `insert into tenant.record_versions (tenant_id, type_id, record_id, version, action)
         select $1::uuid, $2::uuid, id::uuid, v, 'create'
           from json_array_elements_text($3::text::json) id, generate_series(1, 2) v`,
        [tenantId, typeId, JSON.stringify(ids)],
      ),
    );
    await logged(tenantId, [...ids, ...ids.slice(0, 5)], typeId);
    await logged(tenantId, ids.slice(0, 5), typeId);
    const from = BigInt(row?.next as string);
    const result = await finalRound(tenantId, { from });
    expect(result.recordIds).toBe(ids.length);
    expect(result.rows[table]).toBe(2 * ids.length);
    expect(await rowsOf(pair.target, tenantId, table)).toHaveLength(2 * ids.length);
    expect((await finalRound(tenantId)).recordIds).toBe(ids.length + 1);
    expect(await sameRows(pair.source, pair.target, tenantId, table)).toBe(2 * ids.length + 1);
  });

  it('a link goes with either of its ends, a formula link by the fields of both sides', async () => {
    const tenantId = newTenantId();
    const link = (): Row => ({
      ...newRow('tenant.record_links', tenantId),
      created_at: MADE.created_at,
    });
    const formula = (): Row => newRow('tenant.formula_links', tenantId);
    const [byFrom, byTo, other] = [link(), link(), link()];
    const [now, before] = [formula(), formula()];
    await add(pair.target, 'tenant.record_links', byFrom, byTo, other);
    await add(pair.source, 'tenant.record_links', other);
    await add(pair.source, 'tenant.formula_links', now);
    await add(pair.target, 'tenant.formula_links', before);
    for (const [side, { field_id }] of [
      [pair.source, now],
      [pair.target, before],
    ] as const) {
      const field = newRow('tenant.computed_fields', tenantId);
      await add(side, 'tenant.computed_fields', { ...field, field_id });
    }
    await logged(tenantId, [byFrom.from_record_id as string], byFrom.from_type_id as string);
    await logged(tenantId, [
      byTo.to_record_id as string,
      now.source_record_id as string,
      before.source_record_id as string,
    ]);
    await finalRound(tenantId);
    expect(await sameRows(pair.source, pair.target, tenantId, 'tenant.record_links')).toBe(1);
    expect(await sameRows(pair.source, pair.target, tenantId, 'tenant.formula_links')).toBe(1);
  });

  it('finds the rows of a record by an index, on both sides', async () => {
    const [tenantId, neighbour] = [newTenantId(), newTenantId()];
    const names = [
      'tenant.records_v2',
      'tenant.record_index_v2',
      'tenant.record_versions',
      'tenant.record_links',
      'tenant.search_index',
    ] as const;
    const typeId = newId();
    const many = Array.from({ length: 4_000 }, () => newId());
    const values: Record<(typeof names)[number], string> = {
      'tenant.records_v2': `(tenant_id, type_id, id, data) select $1::uuid, $2::uuid, id::uuid, '{}'`,
      'tenant.record_index_v2': `(tenant_id, type_id, record_id, field_id, v_num)
        select $1::uuid, $2::uuid, id::uuid, $2::uuid, 1`,
      'tenant.record_versions': `(tenant_id, type_id, record_id, version, action)
        select $1::uuid, $2::uuid, id::uuid, 1, 'create'`,
      'tenant.record_links': `(tenant_id, from_type_id, from_record_id, field_id, to_record_id)
        select $1::uuid, $2::uuid, id::uuid, $2::uuid, gen_random_uuid()`,
      'tenant.search_index': `(tenant_id, type_id, record_id, tsv) select $1::uuid, $2::uuid, id::uuid, ''`,
    };
    for (const { lane } of [pair.source, pair.target]) {
      for (const tenant of [tenantId, neighbour]) {
        await writeTenant(lane, tenant, async (tx) => {
          for (const name of names) {
            await tx.query(
              `insert into ${name} ${values[name]} from json_array_elements_text($3::text::json) id`,
              [tenant, typeId, JSON.stringify(many)],
            );
          }
        });
      }
      await lane.query(`analyze ${names.join(', ')}`);
    }

    // Each lookup of a real round, explained before it runs.
    interface Node extends Row {
      'Index Cond'?: string;
      'Relation Name'?: string;
      Plans?: Node[];
    }
    const flat = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(flat)];
    const seen: string[] = [];
    const explaining = (side: CopySide, start: RegExp): CopySide => {
      const [lane] = side.lanes as [SqlRunner];
      const query: SqlRunner['query'] = async (text, params) => {
        const name = names.find((table) => {
          const [schema, relation] = table.split('.');
          return text.includes(`from "${schema}"."${relation}" t `);
        });
        if (name && start.test(text)) {
          const [column] =
            text.match(/(?<=t\.")(id|record_id|from_record_id|to_record_id)(?=" = any)/) ?? [];
          const [row] = await lane.query<{ 'QUERY PLAN': [{ Plan: Node }] }>(
            `explain (format json) ${text.replace(start, '')}`,
            params,
          );
          const conditions = flat(row?.['QUERY PLAN'][0].Plan as Node).map((n) => n['Index Cond']);
          // The ids are in the plan itself: without that, a filter by them compares every pair.
          const found = conditions.some((c) => c?.includes(`(${column} = ANY ('{`));
          seen.push(`${side.databaseId} ${name} ${column} ${found}`);
        }
        return lane.query(text, params);
      };
      return { ...side, lanes: [{ query }] };
    };
    await logged(tenantId, many.slice(0, 20), typeId);
    await finalRound(tenantId, {
      source: explaining(pair.source, /^declare copy_batch .*? for /),
      target: explaining(pair.target, /^(?=delete)/),
    });
    const lookups = [
      'tenant.record_index_v2 record_id',
      'tenant.record_links from_record_id',
      'tenant.record_links to_record_id',
      'tenant.record_versions record_id',
      'tenant.records_v2 id',
      'tenant.search_index record_id',
    ];
    expect(seen.sort()).toEqual([
      ...lookups.map((lookup) => `source ${lookup} true`),
      ...lookups.map((lookup) => `target ${lookup} true`),
    ]);
  });
});

/** A UUID version 7 of that time. */
const idAt = (ms: number): string => {
  const hex = ms.toString(16).padStart(12, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8)}${newId().slice(13)}`;
};

const appended = COPIED_TABLES.flatMap((name) => {
  const policy = MOVE_POLICIES[name];
  return policy?.policy === 'append' ? [{ name, policy }] : [];
});

/** The tables whose rows follow the row of another table. */
const CHILDREN = appended.flatMap(({ name, policy }) =>
  policy.parent ? [{ name, ...policy.parent }] : [],
);

/** A row of the table a child follows, and rows of the child that belong to it. */
function family({ name, table, column }: (typeof CHILDREN)[number], tenantId: string) {
  const parent = { ...newRow(table, tenantId) };
  // The one key column after `tenant_id`, by the name each parent gives it.
  const key = parent.version ?? parent.message_id ?? parent.id;
  return { parent, childOf: (): Row => ({ ...newRow(name, tenantId), [column]: key }) };
}

describe('append tables', () => {
  it('takes a row by each of its times, from two minutes before the round before', async () => {
    const tenantId = newTenantId();
    const roundStart = Date.now();
    const [old, edge] = [roundStart - 10 * OVERLAP_MS, roundStart - OVERLAP_MS];
    const expected: string[] = [];
    for (const { name, policy } of appended) {
      const since = policy.since ?? [];
      // `id` is the only column of the two kinds that is an id.
      const at = (column: string, ms: number) =>
        column === 'id' ? idAt(ms) : new Date(ms).toISOString();
      const row = (newest: string, ms: number): Row => ({
        ...newRow(name, tenantId),
        ...Object.fromEntries(since.map((c) => [c, at(c, c === newest ? ms : old)])),
      });
      for (const column of since) {
        await add(pair.source, name, row(column, edge + 5), row(column, edge - 5));
        expected.push(name);
      }
    }
    const { rows } = await finalRound(tenantId, { roundStart });
    // An open row comes whatever its time, so of those tables more rows may come.
    for (const { name, policy } of appended) {
      if (policy.parent) continue;
      const wanted = expected.filter((n) => n === name).length;
      if (policy.open) expect(rows[name] ?? 0, name).toBeGreaterThanOrEqual(wanted);
      else expect(rows[name], name).toBe(wanted);
    }
    // Without a start every row is read.
    await finalRound(tenantId, { roundStart: undefined });
    await sameTenant(pair.source, pair.target, tenantId);
  });

  it('reads a row that is open on the target again: closed without a time, or gone', async () => {
    const tenantId = newTenantId();
    // So late that no row is taken by its time.
    const roundStart = Date.now() + 10 * OVERLAP_MS;
    const cases: [TableName, Row, Row][] = [
      ['tenant.notifications', { push_state: 'queued' }, { push_state: 'sent' }],
      ['tenant.outbox_v2', {}, { processed_at: '2026-01-01T00:00:00Z' }],
      ['tenant.record_counter_scopes', { next_value: 5 }, { next_value: 6 }],
      ['tenant.workflow_approvals', { state: 'open' }, { state: 'cancelled' }],
    ];
    const closed: Record<string, string[]> = {};
    for (const [name, open, end] of cases) {
      const [ends, goes, stays, closedOnBoth] = [1, 2, 3, 4].map(() => newRow(name, tenantId)) as [
        Row,
        Row,
        Row,
        Row,
      ];
      for (const row of [ends, goes, stays]) await add(pair.target, name, { ...row, ...open });
      await add(pair.source, name, { ...ends, ...end }, { ...stays, ...open });
      // Another row of the source with an old time and not open: no round reads it.
      if (name !== 'tenant.record_counter_scopes') {
        await add(pair.source, name, { ...closedOnBoth, ...end });
        closed[name] = [closedOnBoth.id as string];
      }
    }
    const { rows } = await finalRound(tenantId, { roundStart });
    for (const [name] of cases) {
      const missing = closed[name] ?? [];
      const source = (await rowsOf(pair.source, tenantId, name)).filter(
        (row) => !missing.some((id) => row.includes(id)),
      );
      expect(source, name).toHaveLength(2);
      expect(await rowsOf(pair.target, tenantId, name), name).toEqual(source);
      // The one that is open on both sides, and the closed one.
      expect(rows[name], name).toBe(2);
    }
  });

  it('copies the rows of a parent with it, and removes those the source no longer has', async () => {
    const tenantId = newTenantId();
    for (const child of CHILDREN) {
      const { parent, childOf } = family(child, tenantId);
      await add(pair.source, child.table, parent);
      await add(pair.source, child.name, childOf());
      await add(pair.target, child.name, childOf());
    }
    const { rows } = await finalRound(tenantId);
    for (const { name } of CHILDREN) {
      expect(rows[name], name).toBe(1);
      expect(await sameRows(pair.source, pair.target, tenantId, name)).toBe(1);
    }
  });
});

describe('whole tables', () => {
  it('writes what changed, removes what is gone, and leaves the rest alone', async () => {
    const tenantId = newTenantId();
    const name = 'tenant.integration_connections';
    const [kept, changed, gone, a, b, added] = Array.from({ length: 6 }, (_, i) => ({
      ...newRow(name, tenantId),
      ...MADE,
      key: `k${i}`,
    })) as [Row, Row, Row, Row, Row, Row];
    await add(pair.target, name, kept, changed, gone, a, b);
    // Two that changed their unique values with each other, and one that took the value of `gone`.
    await add(
      pair.source,
      name,
      kept,
      { ...changed, key: 'other' },
      { ...a, key: b.key },
      { ...b, key: a.key },
      { ...added, key: gone.key },
    );
    const versionOf = () => pair.target.db.psql(`select xmin from ${name} where id = '${kept.id}'`);
    const before = versionOf();
    const { rows } = await finalRound(tenantId);
    expect(rows).toEqual({ [name]: 4 });
    expect(await sameRows(pair.source, pair.target, tenantId, name)).toBe(5);
    expect(versionOf()).toBe(before);
  });

  it('removes many rows at once, whatever the statistics say', async () => {
    const tenantId = newTenantId();
    const name = 'tenant.import_chunks';
    const row = newRow(name, tenantId);
    const columns = Object.keys(row).join(', ');
    await writeTenant(pair.target.lane, tenantId, (tx) =>
      tx.query(
        `insert into ${name} (${columns})
         select ${columns} from jsonb_populate_recordset(null::${name}, $1::text::jsonb)`,
        [JSON.stringify(Array.from({ length: 2 * BATCH_ROWS }, () => newRow(name, tenantId)))],
      ),
    );
    expect((await finalRound(tenantId)).rows).toEqual({});
    expect(await rowsOf(pair.target, tenantId, name)).toEqual([]);
  });
});

describe('tables without a row of the tenant', () => {
  it('are not read one by one; one that only the source or only the target has rows in is', async () => {
    const tenantId = newTenantId();
    const [here, there] = ['tenant.user_roles', 'tenant.import_chunks'] as const;
    await add(pair.source, here, newRow(here, tenantId));
    await add(pair.target, there, newRow(there, tenantId));
    const texts: string[] = [];
    const source = recording(pair.source, texts);
    expect((await finalRound(tenantId, { source })).rows).toEqual({ [here]: 1 });
    expect(await sameRows(pair.source, pair.target, tenantId, here)).toBe(1);
    expect(await sameRows(pair.source, pair.target, tenantId, there)).toBe(0);
    const read = texts.flatMap((text) => text.match(/^declare copy_batch .* from ("\S+) t /s)?.[1]);
    expect(read.filter(Boolean).sort()).toEqual([
      '"tenant"."import_chunks"',
      '"tenant"."user_roles"',
    ]);
  });
});

// ---------- a round that ends early ----------

describe('a round killed after each of its parts', () => {
  const tenantId = newTenantId();
  // Children with their parents, so each group is a round of its own with a smaller catalog.
  const rootOf = (name: TableName): TableName => {
    const policy = MOVE_POLICIES[name];
    return (policy?.policy === 'append' && policy.parent?.table) || name;
  };
  const kinds = ['record', 'append', 'whole'] as const;
  const groups = kinds.flatMap((kind) => {
    const roots = COPIED_TABLES.filter(
      (name) => MOVE_POLICIES[name]?.policy === kind && rootOf(name) === name,
    );
    // Every kill runs the group's round once more, so the time grows with the square of its size.
    const size = 4;
    return Array.from({ length: Math.ceil(roots.length / size) }, (_, i) => {
      const own = roots.slice(i * size, (i + 1) * size);
      return [`${kind} ${i + 1}`, COPIED_TABLES.filter((n) => own.includes(rootOf(n)))] as const;
    });
  });

  beforeAll(async () => {
    for (const side of [pair.target, pair.source]) {
      // Rows only this side has, in every table; a child belongs to a parent of the source.
      await seedEveryTable(side.lane, tenantId);
      await writeTenant(side.lane, tenantId, async (tx) => {
        for (const { name } of side === pair.target ? appended : CHILDREN) {
          // An `append` row that is gone from the source is the work of the verification.
          await tx.query(`delete from ${name} where tenant_id = $1::uuid`, [tenantId]);
        }
      });
    }
    for (const child of CHILDREN) {
      const { parent, childOf } = family(child, tenantId);
      await add(pair.source, child.table, parent);
      await add(pair.source, child.name, childOf());
      await add(pair.target, child.name, childOf());
    }
    for (const side of [pair.source, pair.target]) {
      for (const name of COPIED_TABLES) {
        const policy = MOVE_POLICIES[name];
        for (const { id, type } of policy?.policy === 'record' ? policy.keys : []) {
          const rows = await readTenant(side.lane, tenantId, (tx) =>
            tx.query<{ id: string; type: string }>(
              `select ${id}::text as id, ${type ?? id}::text as type from ${name}`,
            ),
          );
          for (const row of rows) await logged(tenantId, [row.id], row.type);
          if (name !== 'tenant.formula_links') continue;
          // Its rows are found by the computed fields.
          const field = newRow('tenant.computed_fields', tenantId);
          const [row] = await readTenant(side.lane, tenantId, (tx) =>
            tx.query(`select field_id::text as field_id from ${name}`),
          );
          await add(side, 'tenant.computed_fields', { ...field, ...row });
        }
      }
    }
  });

  it.each(groups)('and run again ends the same: %s', async (_, tables) => {
    const kill = new Error('killed');
    let [reached, countdown] = [0, 0];
    // Before the commit the part is lost, after it the part is on the target.
    const [lane] = pair.target.lanes as [SqlRunner];
    let writes = false;
    const killing: SqlRunner = {
      async query(text, params) {
        if (text === 'begin') writes = true;
        if (text !== 'commit' || !writes) return lane.query(text, params);
        writes = false;
        reached += 1;
        countdown -= 1;
        if (countdown === 0) throw kill;
        const rows = await lane.query(text, params);
        countdown -= 1;
        if (countdown === 0) throw kill;
        return rows as never;
      },
    };
    const source = withOneCatalog(pair.source, tables);
    const target = withOneCatalog({ databaseId: 'target', lanes: [killing] }, tables);
    let kills = 0;
    for (let at = 1; ; at++) {
      countdown = at;
      reached = 0;
      try {
        await finalRound(tenantId, { source, target });
        break;
      } catch (error) {
        if (error !== kill) throw error;
        kills += 1;
      }
    }
    expect(kills).toBe(2 * reached);
    expect(kills).toBeGreaterThan(0);
    const rows = await rowsByTable(pair.source, tenantId, tables);
    expect(await rowsByTable(pair.target, tenantId, tables)).toEqual(rows);
    for (const name of tables) expect(rows[name]?.length, name).toBeGreaterThan(0);
  });
});

describe('a round', () => {
  it('stops at a signal with its reason, and the lanes go on', async () => {
    const tenantId = newTenantId();
    await logged(tenantId, [newId()]);
    const stop = new AbortController();
    const reason = new Error('stopped');
    // The source is busy, so the first read waits.
    const sleep = async () => stop.abort(reason);
    const { lane } = pair.source;
    const crowded: SqlRunner = {
      query: (text, params) =>
        text.includes('pg_stat_activity')
          ? Promise.resolve([{ active: 21 }] as never)
          : lane.query(text, params),
    };
    const source = { databaseId: 'source', lanes: [crowded] };
    const stopped = { source, signal: stop.signal, throttle: { sleep } };
    await expect(finalRound(tenantId, stopped)).rejects.toBe(reason);
    await expect(finalRound(tenantId, { signal: stop.signal })).rejects.toBe(reason);
    expect((await finalRound(tenantId)).recordIds).toBe(1);
  });

  it('refuses a transaction number or a start that is none', async () => {
    for (const wrong of [{ from: 5 as never }, { from: -1n }, { roundStart: Number.NaN }]) {
      await expect(finalRound(newTenantId(), wrong)).rejects.toBeInstanceOf(TypeError);
    }
  });

  it('reads the horizon as a 64-bit number', async () => {
    const lane = (horizon: unknown): SqlRunner => ({ query: async () => [{ horizon }] as never });
    expect(await readHorizon(lane('9007199254740993'))).toBe(9007199254740993n);
    await expect(readHorizon(lane(null))).rejects.toThrow('the horizon');
    expect(await readHorizon(pair.source.lane)).toBeGreaterThan(0n);
  });

  it.each([
    [999, 60_000, true],
    [1_000, 29_999, true],
    [1_000, 30_000, false],
  ])('of %i records in %i ms is enough: %s', (recordIds, ms, answer) => {
    expect(enough({ recordIds, ms })).toBe(answer);
  });
});

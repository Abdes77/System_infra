// The move list covers the catalog (docs/design/part-30.md 2.18): in every tenant database of
// this run (`main`, and `b` under `pnpm test:split`), every table with a `tenant_id` column has an
// entry in `MOVE_POLICIES` that fits its columns, and every entry has a table. The list is read
// from the catalog, never written here.
import { describe, expect, it } from 'vitest';
import { PER_TEST_SCHEMAS } from '../../../../tools/tenant-restore/capture.ts';
import type { SqlRunner } from '../../src/contract.ts';
import {
  type CatalogTable,
  catalogTables,
  comparePolicies,
  MOVE_POLICIES,
  type MovePolicy,
  type TableName,
  WHOLE_MAX_ROWS,
} from '../../src/copy/policies.ts';
import { TENANT_TABLES } from '../../src/tenant-tables.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';

// Other test files make schemas of their own in a shared test database while they run, some with
// tables that have a `tenant_id` column; no migration makes a schema of these names.
const PER_TEST = new RegExp(`^(${PER_TEST_SCHEMAS.join('|')})[.]`);
const catalogOf = async (c: SqlRunner): Promise<CatalogTable[]> =>
  (await catalogTables(c)).filter((t) => !PER_TEST.test(t.name));

const entries = Object.entries(MOVE_POLICIES) as [TableName, MovePolicy][];

describe('MOVE_POLICIES matches the catalog', () => {
  for (const db of tenantDatabases()) {
    it(`every table with a tenant_id in database ${db.id} has a fitting entry, every entry a table`, async () => {
      const catalog = await withConn('migrator', db.target, catalogOf);
      const names = catalog.map((t) => t.name);
      expect(names).toContain('tenant.records');
      expect(names).toContain('feed.ticks');
      expect(comparePolicies(catalog), db.id).toEqual([]);
    });

    it(`each since, parent and open of an append entry holds in database ${db.id}`, async () => {
      await withConn('migrator', db.target, async (c) => {
        const tables = new Map((await catalogOf(c)).map((t) => [t.name, t]));
        const typeOf = (table: TableName, column: string | undefined) =>
          tables.get(table)?.columns.find((x) => x.name === column)?.type;
        for (const [name, policy] of entries) {
          if (policy.policy !== 'append') continue;
          if (policy.parent) {
            const { table, column } = policy.parent;
            const parent = MOVE_POLICIES[table];
            expect(parent?.policy === 'append' && !parent.parent, `${name}: parent`).toBe(true);
            const key = tables.get(table)?.primaryKey ?? [];
            expect(key, `${name}: the key of its parent`).toHaveLength(2);
            expect(typeOf(name, column), `${name}.${column}`).toBe(typeOf(table, key[1]));
            continue;
          }
          expect(policy.since.length > 0 || policy.open !== undefined, name).toBe(true);
          for (const column of policy.since) {
            const type = typeOf(name, column);
            expect(['uuid', 'timestamp with time zone'], `${name}.${column}`).toContain(type);
          }
          if (policy.open !== undefined) {
            // The database refuses a condition that names a column the table lacks.
            await c.query(`select 1 from ${name} where (${policy.open}) limit 0`);
          }
        }
      });
    });
  }
});

const ID = '018f0000-0000-7000-8000-000000000001';
const AT = '2026-01-01T00:00:00Z';
const COMING = { state: 'confirmed', ends_at: '9999-01-01T00:00:00Z' };
const EVENT = { calendar_event_id: 'event' };

describe('the entries', () => {
  // Changes that set no time of the row (`since` misses them): the row as it was before is `open`.
  it.each([
    ['a failed output loses its file', 'tenant.print_outputs', { state: 'failed' }, true],
    ['a done output expires', 'tenant.print_outputs', { state: 'done' }, true],
    ['an expired output stays', 'tenant.print_outputs', { state: 'expired' }, false],
    ['the attach of a made file is undone', 'tenant.file_objects', { kind: 'attachment' }, true],
    ['an upload expires', 'tenant.file_objects', { status: 'uploading' }, true],
    ['a made file stays', 'tenant.file_objects', { kind: 'print_output' }, false],
    [
      'the file of an import is dropped',
      'tenant.file_objects',
      { kind: 'intake_source', status: 'failed' },
      true,
    ],
    [
      'one without its bytes stays',
      'tenant.file_objects',
      { kind: 'intake_source', status: 'failed', deleted_at: AT },
      false,
    ],
    ['a unit reaches a goal', 'tenant.experiment_units', { counted: true, due_at: AT }, true],
    [
      'a unit whose goal is to come stays',
      'tenant.experiment_units',
      { counted: true, due_at: '9999-01-01T00:00:00Z' },
      false,
    ],
    ['an import runs', 'tenant.intake_runs', { finished_at: null }, true],
    ['one that ended stays', 'tenant.intake_runs', {}, false],
    ['a failed upload is dropped', 'tenant.inbox_widget_sessions', { pending_files: [ID] }, true],
    ['a visitor without one stays', 'tenant.inbox_widget_sessions', { pending_files: [] }, false],
    ['a coming meeting gets its event', 'tenant.schedule_holds', COMING, true],
    ['one with its event stays', 'tenant.schedule_holds', { ...COMING, ...EVENT }, false],
    ['its event is refused', 'tenant.schedule_holds', { ...EVENT, calendar_error_code: 'x' }, true],
    ['its event goes', 'tenant.schedule_holds', { ...EVENT, state: 'cancelled' }, true],
    ['a cancelled one without stays', 'tenant.schedule_holds', { state: 'cancelled' }, false],
    [
      'a meeting that was stays',
      'tenant.schedule_holds',
      { state: 'confirmed', ends_at: AT },
      false,
    ],
    ['a decision is changed', 'tenant.ai_proposals', { state: 'proposed', decided_at: AT }, true],
    ['the last decision stays', 'tenant.ai_proposals', { state: 'failed', decided_at: AT }, false],
    ['a file is read', 'tenant.assistant_files', { state: 'waiting' }, true],
    ['a file that was read stays', 'tenant.assistant_files', { state: 'ready' }, false],
    [
      'a fact nobody proved is marked',
      'tenant.inbox_lead_assessments',
      { unconfirmed: { fields: [ID] } },
      true,
    ],
    [
      'a lead whose marks are gone stays',
      'tenant.inbox_lead_assessments',
      { unconfirmed: { fields: [], pending: [ID] } },
      false,
    ],
    ['one that never had one stays', 'tenant.inbox_lead_assessments', { unconfirmed: {} }, false],
    ['a call is tried again', 'tenant.webhook_deliveries', { status: 'queued' }, true],
    ['a held one ends', 'tenant.webhook_deliveries', { status: 'held' }, true],
    ['one that ended stays', 'tenant.webhook_deliveries', { status: 'delivered' }, false],
  ] as const)('%s: open as it should be', async (_, name, change, open) => {
    const policy = MOVE_POLICIES[name];
    const [db] = tenantDatabases();
    if (!db || policy?.policy !== 'append' || !policy.open) throw new Error(`${name}: no open`);
    const row = { status: 'clean', finished_at: AT, file_id: ID, ...change };
    const found = await withConn('migrator', db.target, (c) =>
      c.query(
        `select (${policy.open}) as open from jsonb_populate_record(null::${name}, $1::text::jsonb)`,
        [JSON.stringify(row)],
      ),
    );
    expect(found).toEqual([{ open }]);
  });

  it('every whole table says what keeps it small', () => {
    const wholes = entries.filter(([, p]) => p.policy === 'whole');
    expect(wholes.length).toBeGreaterThan(0);
    const unbounded = wholes.filter(([, p]) => p.policy === 'whole' && !p.bounded?.trim());
    expect(unbounded.map(([name]) => name)).toEqual([]);
    expect(WHOLE_MAX_ROWS).toBe(50_000);
  });

  it('every skipped table says why', () => {
    const silent = entries.filter(([, p]) => p.policy === 'skip' && !p.reason?.trim());
    expect(silent.map(([name]) => name)).toEqual([]);
  });

  it('a table with big rows has the page size of its restore as its batch size', () => {
    const pages = Object.entries(TENANT_TABLES)
      .filter(([, t]) => t.pageRows !== undefined)
      .map(([name, t]) => [`tenant.${name}`, t.pageRows]);
    const batches = entries
      .filter(([, p]) => p.batchRows !== undefined)
      .map(([name, p]) => [name, p.batchRows]);
    expect(batches.sort()).toEqual(pages.sort());
  });
});

const planted = (name: TableName, change: Partial<CatalogTable> = {}): CatalogTable => ({
  name,
  columns: ['at', 'id', 'record_id', 'seq', 'tenant_id', 'type_id'].map((column) => ({
    name: column,
    type: 'uuid',
    generated: false,
  })),
  primaryKey: ['tenant_id', 'id'],
  uniqueIndexes: [],
  sequences: [],
  ...change,
});

describe('comparePolicies', () => {
  const policies: Record<TableName, MovePolicy> = {
    'x.log': { policy: 'append', since: ['id', 'at'] },
    'x.rec': { policy: 'record', keys: [{ id: 'record_id', type: 'type_id' }] },
    'x.skip': { policy: 'skip', reason: 'none', sequence: 'seq' },
    'x.small': { policy: 'whole', bounded: 'one row per tenant' },
  };
  const good = {
    log: planted('x.log'),
    rec: planted('x.rec'),
    skip: planted('x.skip', { sequences: ['seq'] }),
    small: planted('x.small'),
  };
  const compare = (
    change: Partial<Record<keyof typeof good, CatalogTable>>,
    more = [] as CatalogTable[],
  ) => comparePolicies([...Object.values({ ...good, ...change }), ...more], policies);
  const without = (table: CatalogTable, column: string): CatalogTable => ({
    ...table,
    columns: table.columns.filter((c) => c.name !== column),
  });

  it('reports nothing when catalog and policies match', () => {
    expect(compare({})).toEqual([]);
  });

  it('reports a new table and a removed one, once each', () => {
    expect(compare({}, [planted('x.fresh')])).toEqual([
      'x.fresh: no entry in MOVE_POLICIES (give it a move policy)',
    ]);
    const { small: _, ...rest } = good;
    expect(comparePolicies(Object.values(rest), policies)).toEqual([
      'x.small: entry in MOVE_POLICIES without a table',
    ]);
  });

  it('reports a sequence column the entry does not declare, also of a skip table', () => {
    const message = 'column "seq" has a sequence the entry does not declare';
    expect(compare({ small: planted('x.small', { sequences: ['seq'] }) })).toEqual([
      `x.small: ${message}`,
    ]);
    const undeclared = { 'x.skip': { policy: 'skip', reason: 'none' } } as const;
    expect(comparePolicies([good.skip], undeclared)).toEqual([`x.skip: ${message}`]);
  });

  it('reports a column an entry names and the table lacks', () => {
    const message = (column: string) => `the entry names column "${column}", which the table lacks`;
    expect(compare({ log: without(good.log, 'at') })).toEqual([`x.log: ${message('at')}`]);
    expect(compare({ rec: without(good.rec, 'record_id') })).toEqual([
      `x.rec: ${message('record_id')}`,
    ]);
    expect(compare({ rec: without(good.rec, 'type_id') })).toEqual([
      `x.rec: ${message('type_id')}`,
    ]);
    const child: Record<TableName, MovePolicy> = {
      'x.log': { policy: 'append', parent: { table: 'x.small', column: 'small_id' } },
    };
    expect(comparePolicies([good.log], child)).toEqual([`x.log: ${message('small_id')}`]);
    const links: Record<TableName, MovePolicy> = {
      'x.log': { policy: 'record', keys: [{ id: 'id' }, { id: 'record_id', field: 'field_id' }] },
    };
    expect(comparePolicies([good.log], links)).toEqual([`x.log: ${message('field_id')}`]);
  });

  it('reports a table without a primary key', () => {
    expect(compare({ small: planted('x.small', { primaryKey: [] }) })).toEqual([
      'x.small: no primary key',
    ]);
  });
});

describe('catalogTables', () => {
  it('reads columns, keys, unique indexes and sequences, and leaves partitions and other schemas out', async () => {
    const [db] = tenantDatabases();
    if (!db) throw new Error('no tenant database is configured');
    // Made and rolled back in one transaction: no other test sees the tables.
    const catalog = await withConn('migrator', db.target, async (c) => {
      await c.query('begin');
      try {
        await c.query(`create schema ts6ds02_probe`);
        await c.query(`create table ts6ds02_probe.parted (
            z text, tenant_id uuid not null, id uuid not null, s bigserial,
            up text generated always as (upper(z)) stored, code text, state text, ref uuid,
            primary key (tenant_id, id)) partition by hash (tenant_id)`);
        await c.query(`create table ts6ds02_probe.parted_0 partition of ts6ds02_probe.parted
            for values with (modulus 1, remainder 0)`);
        await c.query(`create unique index parted_code on ts6ds02_probe.parted
            (tenant_id, lower(code)) where state = 'open'`);
        await c.query(`create unique index parted_ref on ts6ds02_probe.parted
            (tenant_id, ref) nulls not distinct`);
        await c.query(`create table ts6ds02_probe.bare (
            tenant_id uuid, n bigint generated always as identity)`);
        await c.query('create table ts6ds02_probe.no_tenant (id uuid primary key)');
        await c.query('create view ts6ds02_probe.a_view as select * from ts6ds02_probe.bare');
        return (await catalogTables(c)).filter((t) => !t.name.startsWith('tenant.'));
      } finally {
        await c.query('rollback');
      }
    });
    const mine = catalog.filter((t) => t.name.startsWith('ts6ds02_probe.'));
    const column = (name: string, type: string, generated = false) => ({ name, type, generated });
    expect(mine).toEqual([
      {
        name: 'ts6ds02_probe.bare',
        columns: [column('n', 'bigint'), column('tenant_id', 'uuid')],
        primaryKey: [],
        uniqueIndexes: [],
        sequences: ['n'],
      },
      {
        name: 'ts6ds02_probe.parted',
        columns: [
          column('code', 'text'),
          column('id', 'uuid'),
          column('ref', 'uuid'),
          column('s', 'bigint'),
          column('state', 'text'),
          column('tenant_id', 'uuid'),
          column('up', 'text', true),
          column('z', 'text'),
        ],
        primaryKey: ['tenant_id', 'id'],
        uniqueIndexes: [
          {
            name: 'parted_code',
            keys: ['tenant_id', 'lower(code)'],
            where: "(state = 'open'::text)",
            nullsNotDistinct: false,
          },
          {
            name: 'parted_ref',
            keys: ['tenant_id', 'ref'],
            where: null,
            nullsNotDistinct: true,
          },
        ],
        sequences: ['s'],
      },
    ]);
    // `platform.tenants`, `auth.*` and the like share the local database and have such columns.
    const schemas = new Set(catalog.map((t) => t.name.split('.')[0]));
    for (const schema of ['platform', 'platform_api', 'auth', 'staff', 'pg_catalog']) {
      expect(schemas, schema).not.toContain(schema);
    }
  });
});

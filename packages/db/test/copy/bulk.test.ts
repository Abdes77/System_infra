// The bulk copy of a tenant move (docs/design/part-30.md 2.19): every table arrives exactly, a copy
// killed anywhere goes on to the same result, a stale row of the target gives way, and the source's
// other tenants keep their share. Each case has tenants of its own.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Row, SqlRunner } from '../../src/contract.ts';
import {
  BATCH_ROWS,
  BATCH_SIZE,
  type CopiedBatch,
  type CopyProgress,
  type CopyTableOptions,
  copiedTables,
  copyTable,
  copyTenant,
  keysetRead,
  type TextRow,
  type Throttle,
  tablesToRead,
  textColumns,
  writeRows,
} from '../../src/copy/bulk.ts';
import {
  type CatalogTable,
  type CatalogUniqueIndex,
  MOVE_POLICIES,
  type TableName,
} from '../../src/copy/policies.ts';
import { type CopySide, readTenant, writeTenant } from '../../src/copy/session.ts';
import { newId } from '../../src/id.ts';
import { newTenantId } from '../../src/testing.ts';
import { tenantRows } from '../tenant-rows.ts';
import {
  COPIED_TABLES,
  copyPair,
  insertRow,
  recording,
  rowsByTable,
  rowsOf,
  SKIPPED_TENANT_TABLES,
  sameRows,
  sameTenant,
  seedEveryTable,
  withOneCatalog,
} from './kit.ts';

const pair = copyPair('bulk');

const newRow = (table: TableName, tenantId: string): Row => {
  const factory = tenantRows[table.slice('tenant.'.length)];
  if (!factory) throw new Error(`${table} has no row in tenant-rows.ts`);
  return factory(tenantId).row;
};

const add = (side: CopySide, table: TableName, row: Row) =>
  writeTenant(side.lanes[0] as SqlRunner, row.tenant_id as string, (tx) =>
    insertRow(tx, table, row),
  );

/** `n` rows of the factory in one statement. */
async function addMany(
  side: CopySide,
  table: TableName,
  tenantId: string,
  n: number,
  extra: (i: number) => Row = () => ({}),
) {
  const rows = Array.from({ length: n }, (_, i) => ({ ...newRow(table, tenantId), ...extra(i) }));
  const columns = Object.keys(rows[0] as Row).join(', ');
  await writeTenant(side.lanes[0] as SqlRunner, tenantId, (tx) =>
    tx.query(
      `insert into ${table} (${columns})
       select ${columns} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`,
      [JSON.stringify(rows)],
    ),
  );
}

async function tableOf(name: TableName): Promise<CatalogTable> {
  const tables = await copiedTables({ ...pair, tenantId: newTenantId() });
  const table = tables.find((t) => t.name === name);
  if (!table) throw new Error(`${name} is not copied`);
  return table;
}

/** Copies one table and answers its batches. */
async function copyOne(
  table: CatalogTable,
  tenantId: string,
  options: Partial<CopyTableOptions> = {},
): Promise<CopiedBatch[]> {
  const batches: CopiedBatch[] = [];
  const onBatch = async (batch: CopiedBatch) => void batches.push(batch);
  expect(await copyTable({ ...pair, tenantId, table, onBatch, ...options })).toBe(true);
  return batches;
}

/** No wait, and a clock that stands still but for the sleeps. */
function fakeTime() {
  const sleeps: number[] = [];
  const time = {
    now: 0,
    sleeps,
    clock: () => time.now,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time.now += ms;
    },
  };
  return time;
}
const FAST: Throttle = { rowsPerSecond: Number.POSITIVE_INFINITY };

const copied = new Set<string>(COPIED_TABLES);

describe('copyTenant', () => {
  const [tenantId, atSource, atTarget] = [newTenantId(), newTenantId(), newTenantId()];
  // It has three rows, so with two rows per batch the copy can stop inside it.
  const middle: TableName = 'tenant.notifications';
  const options = { tenantId, batchRows: 2, throttle: FAST };
  const neighbours = async () => [
    await rowsByTable(pair.source, atSource),
    await rowsByTable(pair.target, atTarget),
    await rowsByTable(pair.source, tenantId),
  ];
  let before: Awaited<ReturnType<typeof neighbours>>;
  let progress: CopyProgress | undefined;

  beforeAll(async () => {
    await seedEveryTable(pair.source.lane, tenantId);
    await addMany(pair.source, middle, tenantId, 2);
    await seedEveryTable(pair.source.lane, atSource);
    await seedEveryTable(pair.target.lane, atTarget);
    for (const name of SKIPPED_TENANT_TABLES) {
      await add(pair.source, name, newRow(name, tenantId));
    }
    pair.source.db.psql(
      `insert into jobs.due (tenant_id, outbox_id, topic) values ('${tenantId}', '${newId()}', 't');
       insert into jobs.failures (id, queue, job, tenant_id, attempts, code, message)
         values ('${newId()}', 'q', 'j', '${tenantId}', 1, 'c', 'm');
       insert into feed.ticks (tenant_id) values ('${tenantId}');
       insert into hosting.tenants (tenant_id, state) values ('${tenantId}', 'active');
       insert into meta.generated_migrations (name, tenant_id, kind, sql, checksum)
         values ('ts6ds01a', '${tenantId}', 'create', 'select 1', 'none')`,
    );
    before = await neighbours();
  });

  it('stops between two batches at a signal', async () => {
    const stop = new AbortController();
    const save = async (saved: CopyProgress) => {
      progress = saved;
      if (saved.table === middle) stop.abort();
    };
    expect(await copyTenant({ ...pair, ...options, save, signal: stop.signal })).toBe(false);
    const done = COPIED_TABLES.slice(0, COPIED_TABLES.indexOf(middle));
    expect(progress).toMatchObject({ done, table: middle, rows: { [middle]: 2 } });
    const later = COPIED_TABLES.slice(done.length + 1);
    expect(later.length).toBeGreaterThan(0);
    expect(await rowsOf(pair.target, tenantId, middle)).toHaveLength(2);
    expect(Object.values(await rowsByTable(pair.target, tenantId, later)).flat()).toEqual([]);
  });

  it('goes on from there until every table but the skipped ones is equal', async () => {
    const save = async (saved: CopyProgress) => {
      progress = saved;
    };
    expect(await copyTenant({ ...pair, ...options, progress, save })).toBe(true);
    const rows = await sameTenant(pair.source, pair.target, tenantId);
    for (const table of COPIED_TABLES) expect(rows[table], table).toBeGreaterThan(0);
    expect(progress).toEqual({ done: COPIED_TABLES, rows });
    // From the policies, so a new `skip` table outside schema `tenant` needs its row above.
    const skips = Object.keys(MOVE_POLICIES).filter((name) => !copied.has(name));
    expect(skips.length).toBeGreaterThan(0);
    const counts = `select ${skips
      .map((name) => `(select count(*) from ${name} where tenant_id = '${tenantId}')`)
      .join(', ')}`;
    expect(pair.source.db.psql(counts)).toBe(skips.map(() => '1').join('|'));
    expect(pair.target.db.psql(counts)).toBe(skips.map(() => '0').join('|'));
  });

  it('left the neighbours and the source as they were', async () => {
    expect(await neighbours()).toEqual(before);
    for (const [side, id] of [
      [pair.target, atSource],
      [pair.source, atTarget],
    ] as const) {
      expect(Object.values(await rowsByTable(side, id)).flat()).toEqual([]);
    }
  });
});

describe('the tables with rows', () => {
  const held: TableName[] = ['tenant.outbox_v2', 'tenant.user_roles'];
  const plant = async (): Promise<string> => {
    const tenantId = newTenantId();
    for (const name of held) await add(pair.source, name, newRow(name, tenantId));
    return tenantId;
  };

  it('are named in one statement, those of the tenant alone, one in parts among them', async () => {
    const tenantId = await plant();
    const tables = await copiedTables({ ...pair, tenantId });
    const texts: string[] = [];
    const [lane] = recording(pair.source, texts).lanes as [SqlRunner];
    const found = await tablesToRead(lane, tenantId, tables);
    expect([...found].sort()).toEqual(held);
    expect(texts.filter((text) => text.includes('"tenant"."'))).toHaveLength(1);
    // The neighbours of this file have rows in every table there.
    expect(await tablesToRead(lane, newTenantId(), tables)).toEqual(new Set());
    expect(await tablesToRead(lane, tenantId, [])).toEqual(new Set());
  });

  it('are the only ones a copy reads, and every table is done after it', async () => {
    const tenantId = await plant();
    const texts: string[] = [];
    let last: CopyProgress | undefined;
    const save = async (progress: CopyProgress) => {
      last = progress;
    };
    const source = recording(pair.source, texts);
    expect(await copyTenant({ ...pair, source, tenantId, throttle: FAST, save })).toBe(true);
    const read = texts.flatMap((text) => text.match(/^declare copy_batch .* from ("\S+) t /s)?.[1]);
    expect(read.filter(Boolean)).toEqual(['"tenant"."outbox_v2"', '"tenant"."user_roles"']);
    expect(last).toEqual({
      done: COPIED_TABLES,
      rows: { 'tenant.outbox_v2': 1, 'tenant.user_roles': 1 },
    });
    await sameTenant(pair.source, pair.target, tenantId);
  });

  it('are all of them while one is locked: it gives way, and leaves each to its own read', async () => {
    const tenantId = await plant();
    const tables = await copiedTables({ ...pair, tenantId });
    const locked = pair.source.db.connect();
    await locked.unsafe('begin');
    await locked.unsafe('lock table tenant.files in access exclusive mode');
    try {
      const found = await tablesToRead(pair.source.lane, tenantId, tables);
      expect([...found].sort()).toEqual(COPIED_TABLES);
    } finally {
      await locked.unsafe('rollback');
    }
    // What it set was for its own transaction.
    const [left] = await pair.source.lane.query(
      `select current_setting('lock_timeout') as lock, current_setting('enable_seqscan') as seq`,
    );
    expect(left).toEqual({ lock: '0', seq: 'on' });
  });
});

// One copy that is killed the first time it reaches the end of each batch, and started again from
// what was saved: killed before the save, the batch is on the target and is written a second time.
// A few tables per case, the others given as done, so that no case runs long.
describe.each(['before', 'after'] as const)('copyTenant killed %s the save', (when) => {
  const tenantId = newTenantId();
  let source: CopySide;
  let target: CopySide;
  const SHARE = 12;
  const shares = Array.from({ length: Math.ceil(COPIED_TABLES.length / SHARE) }, (_, i) =>
    COPIED_TABLES.slice(i * SHARE, (i + 1) * SHARE),
  );

  beforeAll(async () => {
    source = withOneCatalog(pair.source);
    target = withOneCatalog(pair.target);
    for (let i = 0; i < 3; i++) await seedEveryTable(pair.source.lane, tenantId);
  });

  it.each(shares.map((tables) => [tables[0], tables] as const))(
    'of every batch ends the same, from %s on',
    async (_, tables) => {
      const others = COPIED_TABLES.filter((name) => !tables.includes(name));
      const reached = new Set<string>();
      const kill = new Error('killed');
      let saved = JSON.stringify({ done: others, rows: {} });
      let kills = 0;
      const save = async (progress: CopyProgress) => {
        const text = JSON.stringify(progress);
        const first = progress.table !== undefined && !reached.has(text);
        if (first) reached.add(text);
        if (first && when === 'before') throw kill;
        saved = text;
        if (first) throw kill;
      };
      for (let finished = false; !finished; ) {
        const progress = JSON.parse(saved) as CopyProgress;
        const options = { source, target, tenantId, progress, save, batchRows: 2, throttle: FAST };
        try {
          finished = await copyTenant(options);
        } catch (error) {
          if (error !== kill) throw error;
          kills += 1;
        }
      }
      expect(kills).toBe(reached.size);
      const rows = await rowsByTable(pair.source, tenantId, tables);
      expect(await rowsByTable(pair.target, tenantId, tables)).toEqual(rows);
      const counts = Object.fromEntries(tables.map((name) => [name, rows[name]?.length ?? 0]));
      // Every batch was a boundary: two rows each, the last one of a table maybe one.
      const batches = Object.values(counts).reduce((sum, n) => sum + Math.ceil(n / 2), 0);
      expect(kills).toBe(batches);
      expect(JSON.parse(saved)).toEqual({ done: [...others, ...tables], rows: counts });
    },
  );
});

describe('the tables of a copy', () => {
  const copyNothing = () => copyTenant({ ...pair, tenantId: newTenantId(), save: async () => {} });

  it('refuses a table without a move policy, and one the target lacks', async () => {
    const make = 'create table tenant.unlisted (tenant_id uuid primary key)';
    await pair.source.lane.query(make);
    try {
      await expect(copyNothing()).rejects.toThrow('tenant.unlisted has no move policy');
    } finally {
      await pair.source.lane.query('drop table tenant.unlisted');
    }
    await pair.target.lane.query('alter table tenant.user_roles rename to elsewhere');
    try {
      await expect(copyNothing()).rejects.toThrow('has no table tenant.user_roles');
    } finally {
      await pair.target.lane.query('alter table tenant.elsewhere rename to user_roles');
    }
  });
});

describe('copyTable', () => {
  it('ends a batch at 16 MB, whatever the number of rows', async () => {
    const tenantId = newTenantId();
    const table = await tableOf('tenant.records_v2');
    const ids = JSON.stringify(Array.from({ length: 20 }, () => newId()));
    await writeTenant(pair.source.lane, tenantId, (tx) =>
      tx.query(
        `insert into tenant.records_v2 (tenant_id, id, type_id, data)
         select $1::uuid, id::uuid, id::uuid, jsonb_build_object('t', repeat('x', 1000000))
           from json_array_elements_text($2::text::json) as id`,
        [tenantId, ids],
      ),
    );
    const batches = await copyOne(table, tenantId, { throttle: FAST });
    const most = Math.ceil(BATCH_SIZE / 1_000_000) + 1;
    expect(batches.length).toBeGreaterThan(1);
    expect(Math.max(...batches.map((b) => b.rows))).toBeLessThanOrEqual(most);
    expect(batches.reduce((sum, b) => sum + b.rows, 0)).toBe(20);
    const hash = async (side: { lane: SqlRunner }) =>
      readTenant(side.lane, tenantId, (tx) =>
        tx.query(
          `select count(*)::int as n, md5(string_agg(md5(t::text), '' order by id)) as hash
             from tenant.records_v2 t where tenant_id = $1::uuid`,
          [tenantId],
        ),
      );
    expect(await hash(pair.target)).toEqual(await hash(pair.source));
  });

  it('takes 5,000 rows, or the batchRows of the policy', async () => {
    const tenantId = newTenantId();
    await addMany(pair.source, 'tenant.user_roles', tenantId, BATCH_ROWS + 1);
    await addMany(pair.source, 'tenant.files', tenantId, 21);
    const sizes = async (name: TableName) =>
      (await copyOne(await tableOf(name), tenantId, { throttle: FAST })).map((b) => b.rows);
    expect(await sizes('tenant.user_roles')).toEqual([BATCH_ROWS, 1]);
    expect(await sizes('tenant.files')).toEqual([20, 1]);
    await sameRows(pair.source, pair.target, tenantId, 'tenant.user_roles');
  });

  it('writeRows takes more rows than one statement holds, and none', async () => {
    const tenantId = newTenantId();
    const table = await tableOf('tenant.user_roles');
    await addMany(pair.source, table.name, tenantId, BATCH_ROWS + 1);
    const rows = await readTenant(pair.source.lane, tenantId, (tx) =>
      tx.query<TextRow>(`select ${textColumns(table)} from tenant.user_roles t`),
    );
    let inserts = 0;
    await writeTenant(pair.target.lane, tenantId, async (tx) => {
      const counting: SqlRunner = {
        query: (text, params) => {
          if (text.startsWith('insert')) inserts += 1;
          return tx.query(text, params);
        },
      };
      await writeRows(counting, table, []);
      expect(inserts).toBe(0);
      await writeRows(counting, table, rows);
    });
    expect(inserts).toBe(2);
    await sameRows(pair.source, pair.target, tenantId, table.name);
  });

  it('refuses a saved position that does not fit the table', async () => {
    const table = await tableOf('tenant.user_roles');
    for (const after of ['[]', '["a"]', '{}', '[1,2]', 'null']) {
      await expect(copyOne(table, newTenantId(), { after })).rejects.toThrow('does not fit');
    }
  });

  it.each(['tenant.records_v2', 'tenant.audit_log_v2'] as const)(
    'reads %s by its primary key, starting at the position',
    async (name) => {
      const tenantId = newTenantId();
      const table = await tableOf(name);
      await addMany(pair.source, name, tenantId, 3_000);
      await addMany(pair.source, name, newTenantId(), 3_000);
      await pair.source.lane.query(`analyze ${name}`);
      interface Node extends Row {
        'Node Type': string;
        'Index Name'?: string;
        'Index Cond'?: string;
        'Shared Hit Blocks': number;
        'Shared Read Blocks': number;
        Plans?: Node[];
      }
      const flat = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(flat)];
      await readTenant(pair.source.lane, tenantId, async (tx) => {
        const [late] = await tx.query<{ id: string }>(
          `select id from ${name} where tenant_id = $1::uuid order by id offset 2900 limit 1`,
          [tenantId],
        );
        for (const after of [undefined, JSON.stringify([late?.id])]) {
          const { text, params } = keysetRead(table, tenantId, after, 5);
          const [row] = await tx.query<{ 'QUERY PLAN': [{ Plan: Node }] }>(
            `explain (analyze, buffers, format json) ${text}`,
            params,
          );
          const nodes = flat(row?.['QUERY PLAN'][0].Plan as Node);
          expect(nodes.map((n) => n['Node Type']).join()).not.toMatch(/Sort|Seq|Bitmap/);
          const scans = nodes.filter((n) => n['Index Name'] !== undefined);
          expect(scans.length).toBeGreaterThan(0);
          for (const scan of scans) {
            const [index] = await tx.query<{ indisprimary: boolean }>(
              `select i.indisprimary from pg_index i join pg_class c on c.oid = i.indexrelid
              where c.relname = $1::text`,
              [scan['Index Name']],
            );
            expect(index?.indisprimary, scan['Index Name']).toBe(true);
            if (after) expect(scan['Index Cond']).toMatch(/\bid > /);
            // Not the pages of the 2,900 rows before the position.
            expect(scan['Shared Hit Blocks'] + scan['Shared Read Blocks']).toBeLessThan(12);
          }
        }
      });
    },
  );
});

describe('exact values', () => {
  /** Runs `insert … select` with the tenant as `$1` on the source, copies and compares. */
  async function arrives(name: TableName, insert: string): Promise<string[]> {
    const tenantId = newTenantId();
    const table = await tableOf(name);
    await writeTenant(pair.source.lane, tenantId, (tx) =>
      tx.query(`insert into ${name} ${insert}`, [tenantId]),
    );
    await copyOne(table, tenantId, { batchRows: 2, throttle: FAST });
    expect(await sameRows(pair.source, pair.target, tenantId, name)).toBeGreaterThan(0);
    return rowsOf(pair.target, tenantId, name);
  }

  it('numerics, dates, times and texts', async () => {
    const rows = await arrives(
      'tenant.record_index_v2',
      `(tenant_id, type_id, record_id, field_id, v_num, v_date, v_time, v_text)
       select $1::uuid, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), n::numeric, d::date,
              t::timestamptz, x
         from (values ('9007199254740993', '0044-03-15 BC', '2026-01-02 03:04:05.123456+00', ''),
                      ('123456789012345678901234567890.10', 'infinity', 'infinity', 'null'),
                      ('0.000000000000000000000000000001', '-infinity', '-infinity', E'a"b\\\\c\\n\\t,{}'),
                      ('NaN', '9999-12-31', '0044-03-15 01:02:03.000001+00 BC', 'שלום 🙂'),
                      ('-Infinity', null, '1999-12-31 23:59:59.999999+14', null)) v (n, d, t, x)`,
    );
    expect(rows.join('\n')).toContain('2026-01-02 03:04:05.123456+00');
    expect(rows.join('\n')).toContain('9007199254740993');
    expect(rows.join('\n')).toContain('123456789012345678901234567890.10');
  });

  it('every byte', async () => {
    const [row] = await arrives(
      'tenant.files',
      `(tenant_id, id, kind, content_type, size, bytes)
       select $1::uuid, gen_random_uuid(), 'test', 'a/b', 256, decode(string_agg(lpad(to_hex(i), 2, '0'), '' order by i), 'hex')
         from generate_series(0, 255) i`,
    );
    const hex = Buffer.from(Array.from({ length: 256 }, (_, i) => i)).toString('hex');
    expect(row).toContain(hex);
  });

  it('a JSON null beside an SQL null, in a table whose columns have another order', async () => {
    for (const change of [
      'drop column actor_user_id, drop column result',
      'add column result jsonb, add column actor_user_id uuid',
    ]) {
      await pair.target.lane.query(`alter table tenant.command_log ${change}`);
    }
    const order = (side: { lane: SqlRunner }) =>
      side.lane.query(`select attname from pg_attribute where attnum > 0 and not attisdropped
        and attrelid = 'tenant.command_log'::regclass order by attnum`);
    expect(await order(pair.target)).not.toEqual(await order(pair.source));
    const rows = await arrives(
      'tenant.command_log',
      `(tenant_id, command_id, actor_user_id, actor_staff_id, action, object_kind, object_id, result)
       select $1::uuid, gen_random_uuid(), gen_random_uuid(), null, 'nulls', 'kind', 'id', r::jsonb
         from (values (null), ('null'), ('"null"'), ('{"a": 1.10, "b": null, "c": 12345678901234567890}')) v (r)`,
    );
    const nulls = pair.target.db.psql(
      `select count(*) filter (where result is null), count(*) filter (where result = 'null')
         from tenant.command_log where action = 'nulls'`,
    );
    expect(nulls).toBe('1|1');
    expect(rows.join('\n')).toContain('1.10');
  });

  it('an array, and a generated column the target makes itself', async () => {
    const array = `array['a', null, 'NULL', '', 'b,"c"\\ {}']::text[]`;
    const tenantId = newTenantId();
    for (const name of ['tenant.signin_policy', 'tenant.knowledge_items'] as const) {
      await add(pair.source, name, newRow(name, tenantId));
    }
    await writeTenant(pair.source.lane, tenantId, (tx) =>
      tx.query(`update tenant.signin_policy set methods = ${array}`),
    );
    for (const name of ['tenant.signin_policy', 'tenant.knowledge_items'] as const) {
      const table = await tableOf(name);
      expect(table.columns.some((c) => c.generated)).toBe(false);
      await copyOne(table, tenantId, { throttle: FAST });
      expect(await sameRows(pair.source, pair.target, tenantId, name)).toBe(1);
    }
    expect((await rowsOf(pair.target, tenantId, 'tenant.knowledge_items'))[0]).toContain(
      "'boiler'",
    );
  });
});

// What a factory row lacks to be in the index. An index of a later migration that needs an entry
// fails the case below, which names it.
const IN_INDEX: Record<string, () => Row> = {
  notifications_dedupe_idx: () => ({ dedupe_key: 'one' }),
  email_senders_default_idx: () => ({ is_default: true, local_part: `s${newId()}` }),
  org_units_code_key: () => ({ code: 'ONE' }),
  user_org_units_primary_key: () => ({ is_primary: true }),
  experiments_key_key: () => ({ key: 'one' }),
  legal_entities_default_idx: () => ({ is_default: true }),
  inbox_threads_external_idx: () => ({ external_thread_id: 'one' }),
  inbox_messages_external_idx: () => ({ external_id: 'one' }),
  knowledge_items_key_idx: () => ({ key: 'one', source_id: newId() }),
  schedule_holds_command_idx: () => ({ command_id: newId(), created_by: null }),
  schedule_holds_external_idx: () => ({ external_id: 'one' }),
  rt_invoice_number_key: () => ({ number: '2026-1', legal_entity_id: newId() }),
  intake_runs_active_idx: () => ({ state: 'queued' }),
  intake_runs_batch_idx: () => ({ batch_import_id: newId() }),
  intake_rows_read_idx: () => ({ read_id: 'one' }),
  intake_writes_undo_idx: () => ({ undo_command_id: newId() }),
  payments_session_idx: () => ({ session_id: 'cs_one' }),
  payments_intent_idx: () => ({ intent_id: 'pi_one' }),
  payment_refunds_provider_idx: () => ({ provider_refund_id: 're_one' }),
};

describe('a stale row of the target that holds a unique value', () => {
  const ids = Array.from({ length: BATCH_ROWS }, () => newId());

  /** The source has one row; the target a row with another key and the same values, and so has B. */
  async function givesWay(table: CatalogTable, index: CatalogUniqueIndex, keys: string[]) {
    const [tenantId, neighbour] = [newTenantId(), newTenantId()];
    const extra = IN_INDEX[index.name] ?? (() => ({}));
    const row: Row = { ...newRow(table.name, tenantId), ...extra() };
    const values = Object.fromEntries(keys.filter((k) => k in row).map((k) => [k, row[k]]));
    const stale = { ...newRow(table.name, tenantId), ...extra(), ...values };
    await add(pair.source, table.name, row);
    await add(pair.target, table.name, stale);
    await add(pair.target, table.name, { ...row, tenant_id: neighbour });
    const theirs = await rowsOf(pair.target, neighbour, table.name);
    expect(theirs, index.name).toHaveLength(1);
    expect(await rowsOf(pair.target, tenantId, table.name), index.name).toHaveLength(1);

    await copyOne(table, tenantId, { throttle: FAST });

    // Were the stale row not in the way it would still be there, and this would fail.
    expect(await sameRows(pair.source, pair.target, tenantId, table.name), index.name).toBe(1);
    expect(await rowsOf(pair.target, neighbour, table.name)).toEqual(theirs);
  }

  const kindOf = (index: CatalogUniqueIndex) =>
    index.nullsNotDistinct ? 'nulls not distinct' : index.where === null ? 'whole' : 'partial';
  it.each(['whole', 'partial', 'nulls not distinct'])(
    'gives way, for every second unique index of the catalog: %s',
    async (kind) => {
      const indexes = (await copiedTables({ ...pair, tenantId: newTenantId() }))
        .flatMap((table) => table.uniqueIndexes.map((index) => ({ table, index })))
        .filter(({ index }) => kindOf(index) === kind);
      expect(indexes.length).toBeGreaterThan(0);
      for (const { table, index } of indexes) await givesWay(table, index, index.keys);
    },
  );

  it('gives way, for an index of an expression', async () => {
    const make = 'create unique index planted_idx on tenant.user_groups (tenant_id, lower(key))';
    for (const { lane } of [pair.source, pair.target]) await lane.query(make);
    try {
      const table = await tableOf('tenant.user_groups');
      const index = table.uniqueIndexes.find((i) => i.name === 'planted_idx');
      expect(index?.keys).toEqual(['tenant_id', 'lower(key)']);
      const tenantId = newTenantId();
      const row = newRow(table.name, tenantId);
      await add(pair.source, table.name, { ...row, key: 'one' });
      await add(pair.target, table.name, { ...row, id: newId(), key: 'ONE' });
      await copyOne(table, tenantId, { throttle: FAST });
      expect(await sameRows(pair.source, pair.target, tenantId, table.name)).toBe(1);
    } finally {
      for (const { lane } of [pair.source, pair.target])
        await lane.query('drop index tenant.planted_idx');
    }
  });

  // A holder is looked up in its index. Compared pair by pair, a full batch can take minutes: such a
  // case runs into its time limit.
  const full = [
    ['tenant.integration_connections', (i: number) => ({ key: `k${i}` })],
    [
      'tenant.schedule_holds',
      (i: number) => ({ command_id: ids[i], created_by: i % 2 ? ids[0] : null }),
    ],
  ] as const;
  it.each([
    ...full.map(([name, values]) => [name, 'no statistics', values] as const),
    ...full.map(([name, values]) => [name, 'statistics from before it came', values] as const),
  ])('a full batch of %s finds its holders by the index, with %s', async (name, known, values) => {
    if (known !== 'no statistics') {
      await addMany(pair.target, name, newTenantId(), BATCH_ROWS, values);
      await pair.target.lane.query(`analyze ${name}`);
    }
    const tenantId = newTenantId();
    for (const side of [pair.source, pair.target]) {
      await addMany(side, name, tenantId, BATCH_ROWS, values);
    }
    const batches = await copyOne(await tableOf(name), tenantId, { throttle: FAST });
    expect(batches[0]?.rows).toBe(BATCH_ROWS);
    expect(await sameRows(pair.source, pair.target, tenantId, name)).toBe(BATCH_ROWS);
  });

  it('two rows of one batch that changed their values with each other both arrive', async () => {
    const tenantId = newTenantId();
    const table = await tableOf('tenant.integration_connections');
    const [a, b, c] = [1, 2, 3].map(() => newRow(table.name, tenantId)) as [Row, Row, Row];
    for (const [side, keys] of [
      [pair.source, ['one', 'two', 'three']],
      [pair.target, ['two', 'one', 'three']],
    ] as const) {
      await add(side, table.name, { ...a, key: keys[0] });
      await add(side, table.name, { ...b, key: keys[1] });
      await add(side, table.name, { ...c, key: keys[2] });
    }
    await copyOne(table, tenantId, { throttle: FAST });
    expect(await sameRows(pair.source, pair.target, tenantId, table.name)).toBe(3);
  });

  it('any other error comes out, and the batch leaves nothing', async () => {
    const tenantId = newTenantId();
    const table = await tableOf('tenant.user_groups');
    await addMany(pair.source, table.name, tenantId, 3);
    const check =
      'alter table tenant.user_groups add constraint planted check (version > 1) not valid';
    await pair.target.lane.query(check);
    try {
      await expect(copyOne(table, tenantId)).rejects.toMatchObject({ code: '23514' });
    } finally {
      await pair.target.lane.query('alter table tenant.user_groups drop constraint planted');
    }
    expect(await rowsOf(pair.target, tenantId, table.name)).toEqual([]);
  });
});

describe('the throttle', () => {
  it('keeps the rate over all tables', async () => {
    const tenantId = newTenantId();
    const tables = COPIED_TABLES.slice(-10);
    await seedEveryTable(pair.source.lane, tenantId);
    const time = fakeTime();
    let progress: CopyProgress = { done: COPIED_TABLES.slice(0, -10), rows: {} };
    const save = async (saved: CopyProgress) => {
      progress = saved;
    };
    const throttle = { ...time, rowsPerSecond: 100 };
    expect(await copyTenant({ ...pair, tenantId, progress, save, throttle })).toBe(true);
    const rows = Object.values(progress.rows).reduce((sum, n) => sum + n, 0);
    expect(rows).toBeGreaterThanOrEqual(tables.length);
    expect(time.now).toBeCloseTo(rows * 10, 3);
  });

  it('counts the time a batch took, and sleeps at most a second at a time', async () => {
    const tenantId = newTenantId();
    const table = await tableOf('tenant.user_roles');
    await addMany(pair.source, table.name, tenantId, 10);
    const time = fakeTime();
    const onBatch = async () => {
      time.now += 100;
    };
    const run = (rowsPerSecond: number) =>
      copyOne(table, tenantId, { onBatch, batchRows: 5, throttle: { ...time, rowsPerSecond } });
    await run(10);
    expect(time.sleeps.splice(0)).toEqual([400, 400]);
    await run(2);
    expect(time.sleeps.splice(0)).toEqual([1000, 1000, 400, 1000, 1000, 400]);
    await run(50);
    expect(time.sleeps).toEqual([]);
  });

  it('pauses while another role works in the source database, and only then', async () => {
    const tenantId = newTenantId();
    const table = await tableOf('tenant.user_roles');
    await addMany(pair.source, table.name, tenantId, 3);
    const [client] = pair.source.as('client').lanes as [SqlRunner];
    const holder = pair.source.lanes[2] as SqlRunner;
    const watcher = pair.source.lanes[3] as SqlRunner;
    await holder.query('select pg_advisory_lock(1)');
    // It waits for the lock, which counts as active, until the third pause.
    const busy = client.query('select pg_advisory_lock(1)');
    await expect
      .poll(() =>
        watcher.query(`select 1 as busy from pg_stat_activity where usename = 'erp_client'
          and datname = current_database() and state = 'active'`),
      )
      .toEqual([{ busy: 1 }]);

    const time = fakeTime();
    await copyOne(table, tenantId, { batchRows: 1, throttle: { ...FAST, ...time, maxActive: 1 } });
    expect(time.sleeps).toEqual([]);
    await writeTenant(pair.target.lane, tenantId, (tx) => tx.query(`delete from ${table.name}`));

    const written: number[] = [];
    const sleep = async (ms: number) => {
      await time.sleep(ms);
      // Refused while the source's lane has a transaction: a pause holds none.
      expect(await rowsOf(pair.source, tenantId, table.name)).toHaveLength(3);
      written.push((await rowsOf(pair.target, tenantId, table.name)).length);
      if (written.length < 3) return;
      await holder.query('select pg_advisory_unlock(1)');
      await busy;
    };
    await copyOne(table, tenantId, { batchRows: 1, throttle: { ...FAST, sleep, maxActive: 0 } });
    expect(time.sleeps).toEqual([1000, 1000, 1000]);
    expect(written).toEqual([0, 0, 0]);
    await sameRows(pair.source, pair.target, tenantId, table.name);
  });

  it('a signal ends a pause; a limit that is no number is refused', async () => {
    const table = await tableOf('tenant.user_roles');
    const options = { ...pair, tenantId: newTenantId(), table, onBatch: async () => {} };
    const { lane } = pair.source;
    const crowded: SqlRunner = {
      query: (text, params) =>
        text.includes('pg_stat_activity')
          ? Promise.resolve([{ active: 21 }] as never)
          : lane.query(text, params),
    };
    const stop = new AbortController();
    let pauses = 0;
    const sleep = async () => {
      pauses += 1;
      if (pauses === 2) stop.abort();
    };
    const source = { databaseId: 'source', lanes: [crowded] };
    const stopped = copyTable({ ...options, source, throttle: { sleep }, signal: stop.signal });
    expect(await stopped).toBe(false);
    expect(pauses).toBe(2);
    for (const throttle of [{ rowsPerSecond: 0 }, { maxActive: Number.NaN }]) {
      await expect(copyTable({ ...options, throttle })).rejects.toBeInstanceOf(TypeError);
    }
  });
});

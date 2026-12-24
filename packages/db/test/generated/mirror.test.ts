// TS10BS11: the mirror of a type move in `platform.record_type_moves` always ends with the true
// state (design docs/design/part-33.md 2.13): the phase, the reports of the tenant's jobs and the
// migrator read and write under one lock, and an error of the phase stays until it is solved. On
// `moved` alone, with tenants of this file: `getTenantDb` and `platformApi` read the process
// environment, so it is pointed at that target here. Tables, rows and tenants go in `afterAll`.
import { randomBytes } from 'node:crypto';
import { connect as connectTcp, createServer, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, SqlRunner } from '../../src/contract.ts';
import { type Env, localDbEnv } from '../../src/env.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import {
  type KnownPlacement,
  mirrorAsMigrator,
  mirrorLock,
  reportPlacements,
} from '../../src/generated/mirror.ts';
import { generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { getTenantDb } from '../../src/tenant-db.ts';
import { pollUntil, withConn } from '../../src/testing.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  movedEnv,
  movedPlatformRow,
  movedTenant,
  seedPlanned,
} from './support.ts';

const before = { ...process.env };
Object.assign(process.env, localDbEnv('moved'));

const tenants: string[] = [];
const tables: string[] = [];

type Column = TypeTablePlan['columns'][number];
const col = (kind: Column['kind'], indexed = false): Column => ({
  fieldId: newId(),
  kind,
  text: false,
  indexed,
});
const planOf = (columns: Column[] = [col('numeric')], typeId = newId()): TypeTablePlan => ({
  v: 1,
  typeId,
  columns,
});

async function newTenant(): Promise<string> {
  const id = await movedTenant();
  tenants.push(id);
  return id;
}

async function planned(tenantId: string, plan = planOf()) {
  const table = await seedPlanned(tenantId, plan);
  tables.push(table);
  return { tenantId, plan, typeId: plan.typeId, table };
}
type Seeded = Awaited<ReturnType<typeof planned>>;

const run = (ids: string[], options: Parameters<typeof applyGeneratedMigrations>[0] = {}) =>
  applyGeneratedMigrations({
    env: movedEnv(),
    tenantIds: ids,
    log: () => {},
    retryPauseMs: 50,
    ...options,
  });
const IMPATIENT = { lockTimeoutMs: 300, retries: 0 };

async function created(tenantId: string, plan = planOf()): Promise<Seeded> {
  const type = await planned(tenantId, plan);
  expect(await run([tenantId])).toEqual({ applied: [`g_${type.table}_create_1`], failed: [] });
  return type;
}

const known = (typeId: string): KnownPlacement => ({
  typeId,
  typeKey: 'orders',
  liveCount: 7,
  countedAt: new Date('2026-12-01T10:00:00.000Z'),
});
const report = ({ tenantId, typeId }: { tenantId: string; typeId: string }) =>
  reportPlacements(getTenantDb(tenantId), [known(typeId)]);

const onPlatform = <T>(fn: (c: SqlRunner) => Promise<T>) =>
  withConn('migrator', 'platform', fn, movedEnv());

/** The whole platform row. */
async function mirror({ tenantId, typeId }: { tenantId: string; typeId: string }) {
  const [row] = await onPlatform((c) =>
    c.query('select * from platform.record_type_moves where tenant_id = $1 and type_id = $2', [
      tenantId,
      typeId,
    ]),
  );
  return row;
}

/** The whole placement. */
async function placement({ tenantId, typeId }: { tenantId: string; typeId: string }) {
  const [row] = await asMovedTenant(tenantId, (c) =>
    c.query('select * from tenant.record_type_placements where type_id = $1', [typeId]),
  );
  return row;
}

/** Writes a placement as it stands (the migrator may insert any state). */
async function insertPlacement(
  tenantId: string,
  values: { state: string; progress?: unknown; lastError?: unknown; table?: boolean },
): Promise<{ tenantId: string; typeId: string }> {
  const typeId = newId();
  await asMovedTenant(tenantId, (c) =>
    c.query(
      `insert into tenant.record_type_placements
         (tenant_id, type_id, state, table_name, progress, last_error, flagged_at)
       values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, now())`,
      [
        tenantId,
        typeId,
        values.state,
        values.table ? generatedTableName(tenantId, typeId) : null,
        JSON.stringify(values.progress ?? {}),
        values.lastError === undefined ? null : JSON.stringify(values.lastError),
      ],
    ),
  );
  return { tenantId, typeId };
}

/** Asks for one more column on `c`, as the watch job does: the plan and a `requested` row. */
async function requestColumn(c: SqlRunner, type: Seeded, column = col('date')): Promise<void> {
  type.plan = { ...type.plan, columns: [...type.plan.columns, column] };
  await c.query('update tenant.record_type_placements set plan = $2::jsonb where type_id = $1', [
    type.typeId,
    JSON.stringify(type.plan),
  ]);
  await c.query(
    `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state, index_state)
     values ($1, $2, $3, $4, 'requested', $5)`,
    [
      type.tenantId,
      type.typeId,
      column.fieldId,
      column.kind,
      column.indexed ? 'requested' : 'none',
    ],
  );
}

/** Runs `fn` while a connection of its own holds in an open transaction what `take` took. */
function whileHolding<T>(
  role: DbRole,
  target: DbTarget,
  take: (c: SqlRunner) => Promise<unknown>,
  fn: (hold: { release: () => Promise<void>; waited: () => Promise<unknown> }) => Promise<T>,
): Promise<T> {
  return withConn(
    role,
    target,
    async (c) => {
      await c.query('begin');
      let open = true;
      const release = async () => {
        if (open) await c.query('rollback');
        open = false;
      };
      try {
        await take(c);
        return await fn({
          release,
          // Until some session waits for this one.
          waited: () =>
            pollUntil(async () => {
              const [row] = await c.query<{ n: number }>(
                `select count(*)::int as n from pg_locks
                  where not granted and pg_backend_pid() = any (pg_blocking_pids(pid))`,
              );
              return row !== undefined && row.n > 0;
            }),
        });
      } finally {
        await release();
      }
    },
    movedEnv(),
  );
}

const holdPlatformRow =
  ({ tenantId, typeId }: { tenantId: string; typeId: string }) =>
  (c: SqlRunner) =>
    c.query(
      `select 1 from platform.record_type_moves where tenant_id = $1 and type_id = $2 for update`,
      [tenantId, typeId],
    );

/** Until a session waits for the mirror lock of the type. */
const mirrorAwaited = ({ tenantId, typeId }: { tenantId: string; typeId: string }) =>
  withConn(
    'migrator',
    'tenant',
    (c) =>
      pollUntil(async () => {
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_locks
            where locktype = 'advisory' and not granted
              and ((classid::bigint << 32) | objid::bigint)
                  = hashtextextended('erp.typemove:' || $1 || ':' || $2, 0)`,
          [tenantId, typeId],
        );
        return row !== undefined && row.n > 0;
      }),
    movedEnv(),
  );

/**
 * The platform database of `moved` behind a door on this machine: the first message with `text` in
 * it is `held`, with everything after it, until `open` (a statement still on its way to the server).
 */
async function delayedPlatform(text: string) {
  const env = movedEnv();
  const url = new URL(env.MIGRATOR_PLATFORM_DATABASE_URL ?? '');
  const to = { host: url.hostname, port: Number(url.port || 5432) };
  let seen = (): void => {};
  const held = new Promise<void>((resolve) => {
    seen = resolve;
  });
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const sockets: Socket[] = [];
  const server = createServer((client) => {
    const upstream = connectTcp(to);
    sockets.push(client, upstream);
    let queue = Promise.resolve();
    client.on('data', (chunk) => {
      if (chunk.includes(text)) {
        seen();
        queue = queue.then(() => opened);
      }
      queue = queue.then(() => void upstream.write(chunk));
    });
    upstream.pipe(client);
    client.on('close', () => upstream.end());
    for (const socket of [client, upstream]) socket.on('error', () => socket.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  url.hostname = '127.0.0.1';
  url.port = String(typeof address === 'object' ? address?.port : '');
  return {
    env: { ...env, MIGRATOR_PLATFORM_DATABASE_URL: url.href } as Env,
    held,
    open,
    close: async () => {
      open();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

beforeAll(async () => {
  await ensureMoved();
}, 120_000);

afterAll(async () => {
  await dropGeneratedTables(tables);
  await deleteMovedRows(tenants);
  await deleteMovedTenants(tenants);
  for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
  Object.assign(process.env, before);
}, 60_000);

describe('the phase and the reports of a tenant at the same time', () => {
  it('a column requested while the phase writes the platform row stays pending', async () => {
    const type = await planned(await newTenant());
    await whileHolding('migrator', 'platform', holdPlatformRow(type), async (hold) => {
      const phase = run([type.tenantId]);
      await hold.waited();
      await asMovedTenant(type.tenantId, (c) => requestColumn(c, type));
      const reported = report(type);
      await mirrorAwaited(type);
      await hold.release();
      expect(await phase).toEqual({ applied: [`g_${type.table}_create_1`], failed: [] });
      await reported;
    });
    expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: true });
    // So the next run makes the column.
    expect((await run([type.tenantId])).applied).toEqual([`g_${type.table}_columns_2`]);
    expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: false });
  }, 30_000);

  it('a column requested while the phase writes the platform row stays pending, also when its report could overtake that write', async () => {
    const type = await planned(await newTenant());
    const door = await delayedPlatform('update platform.record_type_moves');
    try {
      const phase = run([type.tenantId], { env: door.env });
      // The phase has read what is pending; its update is on its way.
      await door.held;
      await asMovedTenant(type.tenantId, (c) => requestColumn(c, type));
      const reported = report(type);
      await Promise.race([reported, mirrorAwaited(type)]);
      door.open();
      expect(await phase).toEqual({ applied: [`g_${type.table}_create_1`], failed: [] });
      await reported;
    } finally {
      await door.close();
    }
    expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: true });
  }, 30_000);

  it('a request that is not committed yet is not lost either: its report comes after the commit', async () => {
    const type = await planned(await newTenant());
    await whileHolding('migrator', 'platform', holdPlatformRow(type), async (hold) => {
      const phase = run([type.tenantId]);
      await hold.waited();
      await asMovedTenant(type.tenantId, async (c) => {
        await c.query('begin');
        await requestColumn(c, type);
        await hold.release();
        expect((await phase).failed).toEqual([]);
        // Nobody can see the request yet: a report sent now says what the phase wrote.
        await report(type);
        expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: false });
        await c.query('commit');
      });
    });
    await report(type);
    expect(await mirror(type)).toMatchObject({ state: 'created', ddl_pending: true });
  }, 30_000);

  it('two reports at once leave the newer state', async () => {
    const type = await created(await newTenant());
    await whileHolding('migrator', 'platform', holdPlatformRow(type), async (hold) => {
      const older = report(type);
      await hold.waited();
      await asMovedTenant(type.tenantId, async (c) => {
        await c.query(
          `update tenant.record_type_placements set state = 'copying' where type_id = $1`,
          [type.typeId],
        );
      });
      const newer = report(type);
      await mirrorAwaited(type);
      await hold.release();
      const done = { reported: [type.typeId], withoutPlacement: [] };
      expect(await Promise.all([older, newer])).toEqual([done, done]);
    });
    expect(await mirror(type)).toMatchObject({ state: 'copying' });
  }, 30_000);

  it('a transaction one tenant leaves open holds up no other tenant in the phase', async () => {
    const slow = await newTenant();
    const other = await newTenant();
    // The phase takes the tenants of a database by id: the slow one comes first.
    expect(slow < other).toBe(true);
    const asSlow = (fn: (c: SqlRunner, typeId: string) => Promise<unknown>) => (type: Seeded) => ({
      target: 'tenant' as const,
      take: async (c: SqlRunner) => {
        await c.query("select set_config('app.tenant_id', $1, true)", [slow]);
        await fn(c, type.typeId);
      },
    });
    const holds = {
      'the mirror lock': asSlow(mirrorLock),
      'the placement row': asSlow((c, typeId) =>
        c.query('select 1 from tenant.record_type_placements where type_id = $1 for update', [
          typeId,
        ]),
      ),
      'the platform row': (type: Seeded) => ({
        target: 'platform' as const,
        take: (c: SqlRunner) =>
          c.query('select platform_api.record_type_move_report($1::uuid, $2::jsonb)', [
            slow,
            JSON.stringify([{ typeId: type.typeId, state: 'planned', ddlPending: true }]),
          ]),
      }),
    };
    for (const [what, hold] of Object.entries(holds)) {
      const ofSlow = await planned(slow);
      const ofOther = await planned(other);
      const { target, take } = hold(ofSlow);
      const result = await whileHolding('client', target, take, () =>
        run([slow, other], IMPATIENT),
      );
      expect(result.applied, what).toContain(`g_${ofOther.table}_create_1`);
      // One wait, and it is the slow tenant's.
      expect(result.failed, what).toEqual([
        { name: expect.stringContaining(ofSlow.table), error: 'ddl_failed' },
      ]);
      expect(await mirror(ofOther), what).toMatchObject({ state: 'created', ddl_pending: false });
      expect(await mirror(ofSlow), what).toMatchObject({ state: 'planned', ddl_pending: true });
      expect((await run([slow, other])).failed, what).toEqual([]);
      expect(await mirror(ofSlow), what).toMatchObject({ state: 'created', ddl_pending: false });
    }
  }, 60_000);
});

describe('what the mirror holds', () => {
  it('a report carries every member of the mirror, and answers the types without a placement', async () => {
    const tenantId = await newTenant();
    const lastError = { code: 'value_not_castable', recordId: newId(), fieldId: newId() };
    const type = await insertPlacement(tenantId, {
      state: 'moved',
      table: true,
      progress: { copied: 40, total: 41, windowMs: 812.6, copiedSeq: '9' },
      lastError,
    });
    const times = ['2026-12-02T03:04:05.678Z', '2026-12-10T00:00:00.000Z'];
    await asMovedTenant(tenantId, async (c) => {
      await c.query(
        `update tenant.record_type_placements set moved_at = $2, cleaned_at = $3 where type_id = $1`,
        [type.typeId, ...times],
      );
      await c.query(
        `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
         values ($1, $2, $3, 'date', 'requested')`,
        [tenantId, type.typeId, newId()],
      );
    });
    const none = newId();
    expect(
      await reportPlacements(getTenantDb(tenantId), [known(none), known(type.typeId)]),
    ).toEqual({ reported: [type.typeId], withoutPlacement: [none] });
    expect(await mirror({ tenantId, typeId: none })).toBeUndefined();
    const row = await mirror(type);
    expect(row).toEqual({
      tenant_id: tenantId,
      type_id: type.typeId,
      type_key: 'orders',
      state: 'moved',
      ddl_pending: true,
      live_count: '7',
      counted_at: known(none).countedAt,
      copied: '40',
      total: '41',
      last_error: lastError,
      window_ms: 812,
      moved_at: new Date(String(times[0])),
      cleaned_at: new Date(String(times[1])),
      requested_at: null,
      requested_by: null,
      confirmed_at: null,
      confirmed_by: null,
      cancel_requested_at: null,
      cancel_requested_by: null,
      retry_requested_at: null,
      retry_requested_by: null,
      reported_at: expect.any(Date),
      updated_at: expect.any(Date),
    });
  });

  it('sends no text of the tenant and refuses no report for a damaged progress', async () => {
    const type = await insertPlacement(await newTenant(), {
      state: 'copying',
      progress: {
        copied: -1,
        total: 'Acme',
        windowMs: 1e300,
        withdrawn: { code: 'Acme', at: 'x' },
      },
      lastError: { code: 'check_failed', label: 'Acme' },
    });
    await report(type);
    expect(await mirror(type)).toMatchObject({
      state: 'copying',
      copied: '0',
      total: '0',
      window_ms: 2_147_483_647,
      last_error: null,
    });
  });

  it('a withdrawn type is reported as cancelled with its code, or none; in any other state the state counts', async () => {
    const tenantId = await newTenant();
    const at = new Date().toISOString();
    const cases = [
      { state: 'flagged', code: 'too_small', shown: 'cancelled', error: { code: 'too_small' } },
      { state: 'flagged', code: null, shown: 'cancelled', error: null },
      { state: 'reverted', code: null, shown: 'reverted', error: { code: 'table_cap' } },
    ];
    for (const { state, code, shown, error } of cases) {
      const type = await insertPlacement(tenantId, {
        state,
        progress: { withdrawn: { code, at } },
        lastError: { code: 'table_cap' },
      });
      await report(type);
      expect(await mirror(type)).toMatchObject({ state: shown, last_error: error });
      // The phase says the same.
      await movedPlatformRow(tenantId, type.typeId, 'planned');
      expect(await run([tenantId])).toEqual({ applied: [], failed: [] });
      expect(await mirror(type)).toMatchObject({
        state: shown,
        last_error: error,
        ddl_pending: false,
      });
    }
  });

  it('staff requests are never touched by a report, the phase or the migrator', async () => {
    const type = await planned(await newTenant());
    const by = newId();
    const names = ['requested', 'confirmed', 'cancel_requested', 'retry_requested'];
    const at = names.map((_, i) => new Date(Date.UTC(2026, 11, 1 + i)));
    await onPlatform((c) =>
      c.query(
        `update platform.record_type_moves
            set ${names.map((n, i) => `${n}_at = $${i + 4}, ${n}_by = $3`).join(', ')}
          where tenant_id = $1 and type_id = $2`,
        [type.tenantId, type.typeId, by, ...at],
      ),
    );
    const asked = Object.fromEntries(
      names.flatMap((n, i) => [
        [`${n}_at`, at[i]],
        [`${n}_by`, by],
      ]),
    );
    await report(type);
    expect(await mirror(type)).toMatchObject({ ...asked, state: 'planned' });
    await run([type.tenantId]);
    expect(await mirror(type)).toMatchObject({ ...asked, state: 'created' });
    expect(await mirrorAsMigrator({ ...type, env: movedEnv() })).toBe(true);
    expect(await mirror(type)).toMatchObject({ ...asked, state: 'created' });
  });

  it('the migrator mirrors without the app roles', async () => {
    const type = await insertPlacement(await newTenant(), {
      state: 'reverted',
      progress: { copied: 5, total: 5 },
    });
    await movedPlatformRow(type.tenantId, type.typeId, 'reverting');
    const urls = Object.entries(process.env).filter(([name]) => name.includes('DATABASE_URL'));
    for (const [name] of urls) if (!name.startsWith('MIGRATOR_')) delete process.env[name];
    try {
      expect(await mirrorAsMigrator(type)).toBe(true);
      // Neither without a placement, nor without a platform row.
      expect(await mirrorAsMigrator({ ...type, typeId: newId() })).toBe(false);
      const unreported = await insertPlacement(type.tenantId, { state: 'flagged' });
      expect(await mirrorAsMigrator(unreported)).toBe(false);
    } finally {
      Object.assign(process.env, Object.fromEntries(urls));
    }
    expect(await mirror(type)).toMatchObject({
      state: 'reverted',
      ddl_pending: false,
      copied: '5',
    });
  });

  it('refuses a handle on the reporting copy', async () => {
    const db = getTenantDb(newId(), 'client', { copy: 'reporting' });
    await expect(reportPlacements(db, [known(newId())])).rejects.toBeInstanceOf(TypeError);
  });
});

describe('last_error', () => {
  /**
   * A table of the name the phase will use that is not the one it makes. It is a tenant table all
   * the same: a purge or a probe of another file on `moved` walks it.
   */
  const wrongTable = (table: string) =>
    withConn(
      'migrator',
      'tenant',
      async (c) => {
        await c.query('begin');
        await c.query(
          `create table tenant."${table}" (tenant_id uuid not null, id uuid not null,
             primary key (tenant_id, id))`,
        );
        await c.query(`select tenant_fn.protect('tenant.${table}')`);
        await c.query('commit');
      },
      movedEnv(),
    );

  it('an error of the phase survives the next report and goes when it is solved', async () => {
    const type = await planned(await newTenant());
    await wrongTable(type.table);
    const error = { code: 'table_mismatch' };
    expect((await run([type.tenantId])).failed).toMatchObject([{ error: 'table_mismatch' }]);
    expect(await placement(type)).toMatchObject({ state: 'planned', last_error: error });
    expect(await mirror(type)).toMatchObject({ ddl_pending: true, last_error: error });
    await report(type);
    expect(await mirror(type)).toMatchObject({ ddl_pending: true, last_error: error });
    await dropGeneratedTables([type.table]);
    expect(await run([type.tenantId])).toEqual({
      applied: [`g_${type.table}_create_1`],
      failed: [],
    });
    expect(await placement(type)).toMatchObject({ state: 'created', last_error: null });
    expect(await mirror(type)).toMatchObject({ ddl_pending: false, last_error: null });
  });

  it('an error of the phase goes with the table that solves it, also when the phase stops before it writes the platform row', async () => {
    const type = await planned(await newTenant());
    await wrongTable(type.table);
    await run([type.tenantId]);
    await dropGeneratedTables([type.table]);
    const result = await whileHolding('migrator', 'platform', holdPlatformRow(type), () =>
      run([type.tenantId], IMPATIENT),
    );
    expect(result.applied).toEqual([`g_${type.table}_create_1`]);
    expect(result.failed).toHaveLength(1);
    // The report clears `ddl_pending`, so no later run would come back for the error.
    await report(type);
    expect(await mirror(type)).toMatchObject({
      state: 'created',
      ddl_pending: false,
      last_error: null,
    });
  });

  it('an error is taken away only when the phase wrote it: one of a job stays', async () => {
    const type = await created(await newTenant());
    const error = { code: 'value_not_castable', recordId: newId(), fieldId: newId() };
    await asMovedTenant(type.tenantId, async (c) => {
      await c.query(
        'update tenant.record_type_placements set last_error = $2::jsonb where type_id = $1',
        [type.typeId, JSON.stringify(error)],
      );
      await requestColumn(c, type, col('date', true));
    });
    await report(type);
    expect((await run([type.tenantId])).applied).toHaveLength(2);
    expect(await placement(type)).toMatchObject({ last_error: error });
    expect(await mirror(type)).toMatchObject({ ddl_pending: false, last_error: error });
  });

  it('index_failed stays for an index that was given up while other columns are made, and goes when it is built', async () => {
    // With a sorting index, which holds the whole text; the column index has its first characters.
    const field = { ...col('text'), text: true };
    const type = await created(await newTenant(), planOf([field]));
    const column = `f_${field.fieldId.replaceAll('-', '')}`;
    type.plan = { ...type.plan, columns: [{ ...field, indexed: true }] };
    await asMovedTenant(type.tenantId, async (c) => {
      // No btree entry holds this value: the build of the sorting index ends invalid.
      await c.query(
        `insert into tenant."${type.table}" (tenant_id, id, type_id, "${column}")
         values ($1, $2, $3, $4)`,
        [type.tenantId, newId(), type.typeId, randomBytes(9600).toString('base64')],
      );
      await c.query(
        'update tenant.record_type_placements set plan = $2::jsonb where type_id = $1',
        [type.typeId, JSON.stringify(type.plan)],
      );
      await c.query(
        `update tenant.record_type_columns set index_state = 'requested' where type_id = $1`,
        [type.typeId],
      );
    });
    const error = { code: 'index_failed', fieldId: field.fieldId };
    for (let attempt = 1; attempt <= 3; attempt++) {
      await report(type);
      expect((await run([type.tenantId])).failed).toHaveLength(1);
      expect(await placement(type)).toMatchObject({ last_error: error });
    }
    await asMovedTenant(type.tenantId, (c) => requestColumn(c, type));
    await report(type);
    expect((await run([type.tenantId])).failed).toEqual([]);
    expect(await placement(type)).toMatchObject({ last_error: error });
    expect(await mirror(type)).toMatchObject({ ddl_pending: false, last_error: error });
    // The value repaired, the index asked for again.
    await asMovedTenant(type.tenantId, async (c) => {
      await c.query(`update tenant."${type.table}" set "${column}" = 'short'`);
      await c.query(
        `update tenant.record_type_columns set index_state = 'requested'
          where type_id = $1 and field_id = $2`,
        [type.typeId, field.fieldId],
      );
    });
    await report(type);
    expect((await run([type.tenantId])).failed).toEqual([]);
    expect(await placement(type)).toMatchObject({ last_error: null });
    expect(await mirror(type)).toMatchObject({ ddl_pending: false, last_error: null });
  }, 30_000);

  it('a second failure with the same code leaves rev as it is', async () => {
    const type = await planned(await newTenant());
    await wrongTable(type.table);
    await run([type.tenantId]);
    const first = await placement(type);
    expect(first).toMatchObject({ last_error: { code: 'table_mismatch' } });
    expect((await run([type.tenantId])).failed).toHaveLength(1);
    expect(await placement(type)).toEqual(first);
  });

  it('a second run changes nothing', async () => {
    const type = await created(await newTenant());
    const [placed, mirrored] = [await placement(type), await mirror(type)];
    expect(await run([type.tenantId])).toEqual({ applied: [], failed: [] });
    expect(await placement(type)).toEqual(placed);
    expect(await mirror(type)).toEqual(mirrored);
    // Also when the row still waits, as after a stop before it was written.
    await movedPlatformRow(type.tenantId, type.typeId, 'planned');
    expect(await run([type.tenantId])).toEqual({ applied: [], failed: [] });
    expect(await placement(type)).toEqual(placed);
    expect(await mirror(type)).toEqual({ ...mirrored, updated_at: expect.any(Date) });
  });

  it('a lock timeout leaves no error on the placement or the platform row', async () => {
    const tenantId = await newTenant();
    const waiting = await planned(tenantId);
    const inSlow = (fn: (c: SqlRunner) => Promise<unknown>) => async (c: SqlRunner) => {
      await c.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
      await fn(c);
    };
    const lockRow = inSlow((c) =>
      c.query('select 1 from tenant.record_type_placements where type_id = $1 for update', [
        waiting.typeId,
      ]),
    );
    const log: string[] = [];
    const result = await whileHolding('client', 'tenant', lockRow, () =>
      run([tenantId], { ...IMPATIENT, log: (line) => log.push(line) }),
    );
    expect(result.failed).toEqual([{ name: `g_${waiting.table}`, error: 'ddl_failed' }]);
    expect(log.join('\n')).toContain('failed: ddl_failed (55P03)');
    expect(await placement(waiting)).toMatchObject({ state: 'planned', last_error: null });
    expect(await mirror(waiting)).toMatchObject({ ddl_pending: true, last_error: null });

    // The same at the mirror lock, after the table was made.
    const second = await whileHolding(
      'client',
      'tenant',
      inSlow((c) => mirrorLock(c, waiting.typeId)),
      () => run([tenantId], IMPATIENT),
    );
    expect(second.applied).toEqual([`g_${waiting.table}_create_1`]);
    expect(second.failed).toHaveLength(1);
    expect(await placement(waiting)).toMatchObject({ state: 'created', last_error: null });
    expect(await mirror(waiting)).toMatchObject({ ddl_pending: true, last_error: null });
  });
});

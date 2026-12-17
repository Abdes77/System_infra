// The online step 0101_launch_record_index_fill (step T01BS03): pass 1 for every tenant, one wait,
// pass 2 for every tenant; loaded as `pnpm db:online` loads it, and resumable after a stop in
// either pass, with the same entries in the end. The clock and the sleep are fakes: no test
// waits 60 real seconds.
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ConfigDoc } from '../../../packages/config/src/index.ts';
import { effectiveConfig, toSchemaView } from '../../../packages/config/src/index.ts';
import { commitVersion } from '../../../packages/config/src/server/index.ts';
import { newId } from '../../../packages/db/src/id.ts';
import type { Json, OnlineStepContext, TenantDb } from '../../../packages/db/src/index.ts';
import { commitChange, getTenantDb, platformApi } from '../../../packages/db/src/index.ts';
import { loadSteps } from '../../../packages/db/src/online.ts';
import { createTestTenant, purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import type { RecordTypeDef, SchemaView } from '../../../packages/records/src/index.ts';
import { indexValueSql } from '../../../packages/records/src/store/index-entries.ts';
import {
  insertRawRecord,
  recordTablesOf,
  testIndexTable,
} from '../../../packages/records/src/testing.ts';
import { fillRecordIndexStep } from '../index-fill.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

vi.stubEnv('SAMPLE_FORCE_INDEXED', '');

const cid = (n: number) => `0190f501-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const TYPE = cid(0x101);
const NAME = cid(0x201);
const AMOUNT = cid(0x202);
const STAGE = cid(0x203);
const NOTE = cid(0x204);

/**
 * A tenant configuration of its own: one type, `x_amount`, `x_stage` and `x_note` flagged
 * `indexed`; `x_note` is long text, a type the index does not keep.
 */
function docWith(indexed: boolean): ConfigDoc {
  const field = (id: string, key: string, type: string, order: number, more = {}) => ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: TYPE, type, name: { en: key }, order, ...more },
  });
  const flag = indexed ? { indexed: true } : {};
  return {
    schemaVersion: 1,
    objects: [
      {
        id: TYPE,
        kind: 'record_type',
        key: 'x_item',
        rev: 1,
        body: {
          name: { en: 'Item' },
          pluralName: { en: 'Items' },
          storage: 'json',
          labelFieldId: NAME,
        },
      },
      field(NAME, 'x_name', 'text', 10),
      field(AMOUNT, 'x_amount', 'number', 20, flag),
      field(STAGE, 'x_stage', 'choice', 30, {
        ...flag,
        options: [
          { id: 'new', label: { en: 'New' } },
          { id: 'won', label: { en: 'Won' } },
        ],
      }),
      field(NOTE, 'x_note', 'longText', 40, flag),
    ],
  } as unknown as ConfigDoc;
}

const created: string[] = [];
afterAll(async () => {
  for (const id of created.splice(0)) await purgeTenant(id);
});

interface Seeded {
  tenantId: string;
  db: TenantDb;
  type: RecordTypeDef;
}

/** A tenant with the configuration and `count` records that have no index entries. */
async function seed(count: number, indexed = true): Promise<Seeded> {
  const tenant = await createTestTenant();
  created.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  const doc = docWith(indexed);
  await commitVersion(
    db,
    { userId: null, staffId: newId(), requestId: 'index-fill-step-test' },
    { source: 'provision', expectedVersion: null, pins: [], doc },
  );
  const view: SchemaView = toSchemaView(effectiveConfig({ layers: [], doc }));
  const type = view.types.find((t) => t.id === TYPE) as RecordTypeDef;
  for (let start = 0; start < count; start += 20) {
    await Promise.all(
      Array.from({ length: Math.min(20, count - start) }, (_, k) => {
        const i = start + k;
        const values: Record<string, unknown> = { [NAME]: `item ${i}` };
        if (i % 6 !== 0) values[AMOUNT] = i * 10;
        if (i % 4 !== 0) values[STAGE] = i % 3 === 0 ? 'won' : 'new';
        return insertRawRecord(db, TYPE, values as never, {
          schema: view,
          ...(i % 9 === 0 ? { deletedAt: new Date().toISOString() } : {}),
        });
      }),
    );
  }
  return { tenantId: tenant.tenantId, db, type };
}

async function read<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return (await c.query(text, params)) as T[];
    } finally {
      await c.query('rollback');
    }
  });
}

/** The entries of the tenant, field by field, as `record:value` lines. */
async function entries(s: Seeded): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const fieldId of [AMOUNT, STAGE]) {
    const rows = await read<{ line: string }>(
      s.tenantId,
      `select record_id::text || ':' || coalesce(v_num::text, v_text) as line
         from ${testIndexTable()} where field_id = $1::uuid order by 1`,
      [fieldId],
    );
    out[fieldId] = rows.map((r) => r.line);
  }
  return out;
}
/** What `indexValueSql` reads from the live records: a fresh computation. */
async function fresh(s: Seeded): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  // The type is a json type: its records are in the record table of the tenant's layout.
  const { records } = await recordTablesOf(s.db);
  for (const fieldId of [AMOUNT, STAGE]) {
    const field = s.type.fields.find((f) => f.id === fieldId);
    if (!field) throw new Error('no field');
    const value = indexValueSql(s.type, field);
    const rows = await read<{ line: string }>(
      s.tenantId,
      `select r.id::text || ':' || (${value})::text as line from ${records} r
        where r.type_id = $1::uuid and r.deleted_at is null and (${value}) is not null
        order by 1`,
      [TYPE],
    );
    out[fieldId] = rows.map((r) => r.line);
  }
  return out;
}
const readyOf = async (s: Seeded) =>
  (
    await read<{ field_id: string; ready: boolean }>(
      s.tenantId,
      'select field_id::text, ready from tenant.record_index_fields order by field_id',
    )
  ).map((r) => `${r.field_id}:${r.ready}`);

/**
 * The runner's context for a few tenants only: the saved state and the tenant cursor survive a
 * stop, as in `runOnline`. `crash` stops the run in a round, after that many tenants of it.
 */
function runner(tenantIds: string[]) {
  const ids = [...tenantIds].sort();
  const kept = { state: null as Json | null, cursor: '' };
  const make = (crash?: { round: number; after: number }) => {
    let round = 0;
    const ctx: OnlineStepContext = {
      state: kept.state,
      async saveState(state) {
        kept.state = state;
        ctx.state = state;
      },
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        round++;
        let done = 0;
        for (const id of ids) {
          if (kept.cursor !== '' && id <= kept.cursor) continue;
          if (crash?.round === round && done === crash.after) throw new Error('interrupted');
          await fn(getTenantDb(id, 'migrator'), id);
          kept.cursor = id;
          done++;
        }
        kept.cursor = '';
      },
    };
    return { ctx, rounds: () => round };
  };
  return { kept, make };
}

/** A fake clock and a sleep that moves it. */
function fakeTime() {
  const time = { offset: 0, sleeps: [] as number[] };
  return {
    time,
    now: () => new Date(Date.now() + time.offset),
    sleep: async (ms: number) => {
      time.sleeps.push(ms);
      time.offset += ms;
    },
  };
}

describe('the online step 0101_launch_record_index_fill', () => {
  it('fills every tenant after one wait; a tenant without configuration is skipped', async () => {
    const a = await seed(1_250);
    const b = await seed(40);
    const bare = await createTestTenant();
    created.push(bare.tenantId);
    const { make } = runner([a.tenantId, b.tenantId, bare.tenantId]);
    const t = fakeTime();
    const run = make();
    await fillRecordIndexStep(run.ctx, { now: t.now, sleep: t.sleep });
    expect(run.rounds()).toBe(2);
    expect(run.ctx.state).toEqual({ pass: 2 });
    // One wait, about 60 seconds: both tenants' rows were made just now.
    expect(t.time.sleeps).toHaveLength(1);
    expect(t.time.sleeps[0]).toBeGreaterThan(50_000);
    expect(t.time.sleeps[0]).toBeLessThanOrEqual(60_000);
    for (const s of [a, b]) {
      expect(await readyOf(s)).toEqual([`${AMOUNT}:true`, `${STAGE}:true`]);
      expect(await entries(s)).toEqual(await fresh(s));
    }
    expect((await entries(a))[AMOUNT]?.length).toBeGreaterThan(900);
    const [bareRows] = await read<{ n: string }>(
      bare.tenantId,
      'select count(*)::text as n from tenant.record_index_fields',
    );
    expect(bareRows?.n).toBe('0');
  }, 120_000);

  it('does not wait when pass 1 leaves no state row', async () => {
    const s = await seed(10, false);
    const { make } = runner([s.tenantId]);
    const t = fakeTime();
    await fillRecordIndexStep(make().ctx, { now: t.now, sleep: t.sleep });
    expect(t.time.sleeps).toEqual([]);
    expect(await readyOf(s)).toEqual([]);
  });

  it('a run interrupted in pass 1 finishes with the same entries when run again', async () => {
    const a = await seed(300);
    const b = await seed(300);
    const { kept, make } = runner([a.tenantId, b.tenantId]);
    const t = fakeTime();
    const first = make({ round: 1, after: 1 });
    await expect(fillRecordIndexStep(first.ctx, { now: t.now, sleep: t.sleep })).rejects.toThrow(
      'interrupted',
    );
    expect(kept.state).toBeNull();
    const [one, two] = [a, b].sort((x, y) => (x.tenantId < y.tenantId ? -1 : 1)) as [
      Seeded,
      Seeded,
    ];
    expect(await readyOf(one)).toEqual([`${AMOUNT}:false`, `${STAGE}:false`]);
    expect(await readyOf(two)).toEqual([]);

    const again = make();
    await fillRecordIndexStep(again.ctx, { now: t.now, sleep: t.sleep });
    expect(again.rounds()).toBe(2);
    for (const s of [a, b]) {
      expect(await readyOf(s)).toEqual([`${AMOUNT}:true`, `${STAGE}:true`]);
      expect(await entries(s)).toEqual(await fresh(s));
    }
  }, 120_000);

  it('a run interrupted in pass 2 skips pass 1 when run again and finishes with the same entries', async () => {
    const a = await seed(1_100);
    const b = await seed(300);
    const { kept, make } = runner([a.tenantId, b.tenantId]);
    const t = fakeTime();
    // Stopped in pass 2 after the first tenant.
    const first = make({ round: 2, after: 1 });
    await expect(fillRecordIndexStep(first.ctx, { now: t.now, sleep: t.sleep })).rejects.toThrow(
      'interrupted',
    );
    expect(kept.state).toEqual({ pass: 2 });
    const [one, two] = [a, b].sort((x, y) => (x.tenantId < y.tenantId ? -1 : 1)) as [
      Seeded,
      Seeded,
    ];
    expect(await readyOf(one)).toEqual([`${AMOUNT}:true`, `${STAGE}:true`]);
    expect(await readyOf(two)).toEqual([`${AMOUNT}:false`, `${STAGE}:false`]);

    const again = make();
    const sleeps = t.time.sleeps.length;
    await fillRecordIndexStep(again.ctx, { now: t.now, sleep: t.sleep });
    expect(again.rounds()).toBe(1);
    expect(t.time.sleeps.length).toBe(sleeps);
    for (const s of [a, b]) {
      expect(await readyOf(s)).toEqual([`${AMOUNT}:true`, `${STAGE}:true`]);
      expect(await entries(s)).toEqual(await fresh(s));
    }
  }, 120_000);

  it('a run stopped during the wait fills when run again, waiting only for rows not yet due', async () => {
    const s = await seed(200);
    const { kept, make } = runner([s.tenantId]);
    const t = fakeTime();
    const stopped = async () => {
      throw new Error('interrupted');
    };
    await expect(fillRecordIndexStep(make().ctx, { now: t.now, sleep: stopped })).rejects.toThrow(
      'interrupted',
    );
    expect(kept.state).toEqual({ pass: 2 });
    expect(await readyOf(s)).toEqual([`${AMOUNT}:false`, `${STAGE}:false`]);
    // Resumed at once: the rows are held by the 60-second rule, so the tenant sleeps until due.
    await fillRecordIndexStep(make().ctx, { now: t.now, sleep: t.sleep });
    expect(t.time.sleeps.length).toBeGreaterThanOrEqual(1);
    expect(t.time.offset).toBeGreaterThanOrEqual(50_000);
    expect(await readyOf(s)).toEqual([`${AMOUNT}:true`, `${STAGE}:true`]);
    expect(await entries(s)).toEqual(await fresh(s));
  }, 120_000);

  it('runs as the step file `pnpm db:online` loads, with the tenant handle of the runner', async () => {
    const s = await seed(120);
    // Pass 1 of an earlier run made the state rows two minutes ago, so the loaded step, which
    // has the real clock, does not wait.
    const { make } = runner([s.tenantId]);
    const t = fakeTime();
    await fillRecordIndexStep(make({ round: 2, after: 0 }).ctx, {
      now: t.now,
      sleep: t.sleep,
    }).catch(() => {});
    await commitChange(s.db, {
      actor: { userId: null, staffId: null, requestId: 'index-fill-step-test' },
      action: 'test.index_fill',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query(
          `update tenant.record_index_fields set created_at = now() - interval '2 minutes'
            where tenant_id = $1::uuid`,
          [s.tenantId],
        ),
      audit: () => ({}),
      events: () => [{ topic: 'test.index_fill', payload: {} }],
    });
    expect(await readyOf(s)).toEqual([`${AMOUNT}:false`, `${STAGE}:false`]);

    const step = (await loadSteps()).find((x) => x.id === '0101_launch_record_index_fill');
    expect(step).toBeDefined();
    const started = Date.now();
    await step?.run({
      state: null,
      async saveState() {},
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        await fn(getTenantDb(s.tenantId, 'migrator'), s.tenantId);
      },
    });
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(await readyOf(s)).toEqual([`${AMOUNT}:true`, `${STAGE}:true`]);
    expect(await entries(s)).toEqual(await fresh(s));
  }, 120_000);
});

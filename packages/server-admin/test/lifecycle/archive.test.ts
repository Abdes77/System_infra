// T11FS09: the copy side of the archive of old audit months and the expiry of retained files
// (docs/design/part-11.md 2.16, 4.6). The shared test database gets no old part: the `status` seam
// shows its real part of the current month as one of 16 months ago, under a database id of this
// file's own, which no other file's tick has configured; every tick is limited to this file's
// tenants. Runs are created once and only for old audit months; the files hold exactly the
// tenants' rows of the part and `expected` their counts, whether the copy ran in one slice, was
// stopped by its budget and by an error, or was made again; a holder that lost its lease stops
// without a write; files whose years are over are removed. The copy rests between its pieces and
// reads a small tenant once (T11FS15ac): both are counted, on a clock of the test, never timed.
// The owner's drop is archive.slow.test.ts and packages/db/test/dated/parts-cli.test.ts.
import { rmSync } from 'node:fs';
import { AUDIT_TABLES, type DatedPartStatus, datedPartsStatus } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ARCHIVE_LEASE_MS,
  type ArchiveSeams,
  archiveDue,
  archiveRuns,
  archiveSlice,
  COPY_REST_MAX_MS,
  createArchiveRuns,
  createArchiveSlice,
  createRetainedExpiry,
  retainedExpiry,
} from '../../src/lifecycle/archive.ts';
import { deleteTenant } from '../../src/lifecycle/delete.ts';
import { LIFECYCLE_HOURLY, LIFECYCLE_PER_TICK } from '../../src/lifecycle/index.ts';
import { type OpsStore, opsStore, PENDING_SUFFIX } from '../../src/lifecycle/ops-store.ts';
import { type LifecycleTickOptions, runLifecycleTick } from '../../src/lifecycle/tick.ts';
import {
  inTenant,
  newTenant,
  plantAudit,
  registered,
  retainedLines,
  stubStores,
} from './delete-support.ts';
import { sha256Hex } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The read transactions per tenant and the platform statements of the code under test. */
const seen = vi.hoisted(() => ({ reads: [] as string[], platform: [] as string[] }));
vi.mock('@erp/db', async (original) => {
  const db = await original<typeof import('@erp/db')>();
  return {
    ...db,
    getTenantDb: (...args: Parameters<typeof db.getTenantDb>) => {
      // The handle itself, not a copy: `commitChange` knows the handles it was given.
      const own = db.getTenantDb(...args);
      const read = own.read.bind(own);
      own.read = (fn) => {
        seen.reads.push(own.tenantId);
        return read(fn);
      };
      return own;
    },
    authDb: (...args: Parameters<typeof db.authDb>) => {
      const own = db.authDb(...args);
      return {
        ...own,
        query: (sql: string, params?: readonly unknown[]) => {
          seen.platform.push(sql);
          return own.query(sql, params);
        },
      };
    },
  };
});

const LABEL = `t11fa_${newId().replaceAll('-', '').slice(-10)}`;
const PREFIX = `t11f_arch${newId().replaceAll('-', '').slice(-10)}`;
const HOUR = 3_600_000;
const NOW = new Date();
const month = (k: number) => new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + k, 1));
const NAME = month(-16).toISOString().slice(0, 7);

let stores: ReturnType<typeof stubStores>;
/** A with 5 rows and B with 3 (retention of 9 years); C has none in the part. */
let a: string;
let b: string;
let c: string;
let real: DatedPartStatus;
let parts: DatedPartStatus[];
let seams: ArchiveSeams;

const keyOf = (tenantId: string) => `retained/${tenantId}/audit/${NAME}-archive.jsonl.gz`;
const later = (ms: number) => new Date(NOW.getTime() + ms);

/** The tenant's rows of the part, as the database holds them, in id order. */
const rowsInPart = (tenantId: string): Promise<unknown[]> =>
  inTenant(tenantId, async (q) =>
    (
      await q(
        `select to_jsonb(v)::text as line from ${AUDIT_TABLES[0]} v
          where v.tenant_id = $1::uuid and v.id >= $2::uuid and v.id < $3::uuid order by v.id`,
        [tenantId, real.lowerId, real.upperId],
      )
    ).map((r) => String(r.line)),
  );

/** The lines of a retained file as text, so numbers are compared digit by digit. */
async function fileText(tenantId: string): Promise<string[]> {
  const { gunzipSync } = await import('node:zlib');
  const bytes = await opsStore()?.read(keyOf(tenantId));
  if (!bytes) throw new Error('no file');
  return gunzipSync(Buffer.from(bytes)).toString('utf8').split('\n').slice(0, -1);
}

const runRow = async (part = real.part) =>
  (
    await withConn('admin', 'platform', (conn) =>
      conn.query<{
        state: string;
        expected: Record<string, number>;
        cursor: Record<string, unknown>;
        error_code: string | null;
        lease: string | null;
        copied: boolean;
      }>(
        `select state, expected, cursor, error_code, lease_until::text as lease,
                copied_at is not null as copied
           from platform.archive_runs where database_id = $1 and part = $2`,
        [LABEL, part],
      ),
    )
  )[0];

const updateRun = (set: string) =>
  withConn('migrator', 'platform', (conn) =>
    conn.query(`update platform.archive_runs set ${set} where database_id = $1`, [LABEL]),
  );

/** One tick with only the archive's parts, for this file's tenants and database id. */
const tick = (
  now: Date,
  slice: ArchiveSeams | null,
  more: Partial<LifecycleTickOptions> = {},
  hourly: Record<string, ReturnType<typeof createArchiveRuns>> = {},
) =>
  runLifecycleTick({
    budgetMs: 10_000,
    now,
    ...more,
    seams: {
      cursorPrefix: PREFIX,
      tenantIds: [a, b, c],
      databaseIds: [LABEL],
      runners: {},
      perTick: slice
        ? [{ name: 'archiveSlice', run: createArchiveSlice({ ...seams, ...slice }) }]
        : [],
      hourly,
    },
  });

beforeAll(async () => {
  stores = stubStores();
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  const [ta, tb, tc] = await Promise.all([
    newTenant('ara', 'active'),
    newTenant('arb', 'closed'),
    newTenant('arc', 'active'),
  ]);
  [a, b, c] = [ta.tenantId, tb.tenantId, tc.tenantId];
  const status = await datedPartsStatus('main');
  const current = status.find(
    (p) => p.parent === AUDIT_TABLES[0] && p.lowerAt?.getTime() === month(0).getTime(),
  );
  if (!current) throw new Error('the test database has no part of the current month');
  real = current;
  const next = status.find((p) => p.lowerAt?.getTime() === month(1).getTime());
  const rest = status.filter((p) => p.lowerAt === null);
  parts = [
    { ...real, lowerAt: month(-16), upperAt: month(-15) },
    // Ended 11 months ago: too young, also when a tick hours ahead of now is in the next month.
    { ...(next ?? real), part: 'tenant_time.young', lowerAt: month(-12), upperAt: month(-11) },
    // An old part of another dated table, and the default parts.
    {
      ...real,
      parent: String(AUDIT_TABLES[0]).replace('audit_log', 'other'),
      part: 'tenant_time.other',
      lowerAt: month(-16),
      upperAt: month(-15),
    },
    ...rest,
  ];
  seams = {
    databaseIds: async () => [`${LABEL}_unconfigured`, LABEL],
    configuredIds: () => [LABEL],
    status: async () => parts,
    tenantDatabaseId: () => 'main',
    // The rests are counted where they matter; no other case waits for one.
    rest: async () => {},
  };
  const planted = (n: number) =>
    Array.from({ length: n }, () => ({
      table: 'audit_log_v2' as const,
      id: newId(),
      at: new Date().toISOString().replace('Z', '123Z'),
    }));
  await plantAudit(a, planted(5));
  await plantAudit(b, planted(3));
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
       values ($1::uuid, 9, 'test', $2::uuid)`,
      [b, newId()],
    ),
  );
}, 30_000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await withConn('migrator', 'platform', async (conn) => {
    await conn.query('delete from platform.archive_runs where database_id like $1', [`${LABEL}%`]);
    const ids = [[a, b, c].filter(Boolean)];
    await conn.query(
      'delete from platform.retained_archives where tenant_id = any($1::uuid[])',
      ids,
    );
    await conn.query(
      'delete from platform.tenant_retention where tenant_id = any($1::uuid[])',
      ids,
    );
    await conn.query('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
  });
  rmSync(stores.opsDir, { recursive: true, force: true });
  rmSync(stores.objectsDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** The files and `expected` after a whole copy: exactly the part's rows of each tenant. */
async function expectCopied(): Promise<void> {
  const run = await runRow();
  expect(run).toMatchObject({ state: 'copied', copied: true, lease: null, error_code: null });
  const [inA, inB] = [await rowsInPart(a), await rowsInPart(b)];
  expect(inA.length).toBeGreaterThanOrEqual(5);
  expect(inB.length).toBeGreaterThanOrEqual(3);
  expect(run?.expected).toEqual({ [a]: inA.length, [b]: inB.length });
  for (const [tenantId, rows, years] of [
    [a, inA, 7],
    [b, inB, 9],
  ] as const) {
    expect(await fileText(tenantId)).toEqual(rows);
    const bytes = await opsStore()?.read(keyOf(tenantId));
    const expires = month(-15);
    expires.setUTCFullYear(expires.getUTCFullYear() + years);
    const files = await registered(tenantId);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      object_key: keyOf(tenantId),
      kind: 'audit',
      source: 'archive',
      period_from: month(-16).toISOString().replace('.000Z', 'Z'),
      period_to: month(-15).toISOString().replace('.000Z', 'Z'),
      expires_at: expires.toISOString().replace('.000Z', 'Z'),
      sha256: sha256Hex(bytes ?? new Uint8Array()),
    });
    expect(Number(files[0]?.rows)).toBe(rows.length);
    expect(Number(files[0]?.bytes)).toBe(bytes?.byteLength);
    expect(await opsStore()?.stat(`${keyOf(tenantId)}${PENDING_SUFFIX}`)).toBeNull();
  }
  // No row of the part: neither a file nor an entry.
  expect(await rowsInPart(c)).toEqual([]);
  expect(await registered(c)).toEqual([]);
  expect(await opsStore()?.stat(keyOf(c))).toBeNull();
}

describe('the archive of old audit months: the copy (T11FS09)', () => {
  it('is in the lists of the tick', () => {
    expect(LIFECYCLE_PER_TICK).toContain(archiveSlice);
    expect(LIFECYCLE_HOURLY.archiveRuns).toBe(archiveRuns);
    expect(LIFECYCLE_HOURLY.retainedExpiry).toBe(retainedExpiry);
  });

  it('a month is due once it ended more than 13 months ago', () => {
    const ended = new Date('2025-02-01T00:00:00Z');
    expect(archiveDue(ended, new Date('2026-03-01T00:00:00Z'))).toBe(false);
    expect(archiveDue(ended, new Date('2026-03-01T00:00:00.001Z'))).toBe(true);
    expect(archiveDue(ended, new Date('2026-02-28T23:59:59Z'))).toBe(false);
  });

  it('creates one run per old month of the audit log, once, on configured databases only', async () => {
    const hourly = { archiveRuns: createArchiveRuns(seams) };
    const first = await tick(NOW, null, {}, hourly);
    expect(first.hourly.archiveRuns).toEqual({ ran: true, units: 1 });
    const second = await tick(later(HOUR), null, {}, hourly);
    expect(second.hourly.archiveRuns).toEqual({ ran: true, units: 0 });
    const rows = await withConn('admin', 'platform', (conn) =>
      conn.query(
        `select database_id, part, state, period_from = $2::timestamptz as starts,
                period_to = $3::timestamptz as ends
           from platform.archive_runs where database_id like $1`,
        [`${LABEL}%`, month(-16).toISOString(), month(-15).toISOString()],
      ),
    );
    expect(rows).toEqual([
      { database_id: LABEL, part: real.part, state: 'queued', starts: true, ends: true },
    ]);
  });

  it('a database that cannot be read is reported and does not stop the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = vi.fn(async (id: string) => {
      if (id !== LABEL) throw Object.assign(new Error('gone'), { code: 'db_gone' });
      return parts;
    });
    const summary = await tick(
      later(2 * HOUR),
      null,
      {},
      {
        archiveRuns: createArchiveRuns({
          ...seams,
          databaseIds: async () => ['x', LABEL],
          configuredIds: () => ['x', LABEL],
          status,
        }),
      },
    );
    // The seam of the tick limits the databases to this file's own.
    expect(summary.hourly.archiveRuns).toEqual({ ran: true, units: 0 });
    expect(status.mock.calls.map(([id]) => id)).toEqual([LABEL]);
    const part = createArchiveRuns({
      ...seams,
      databaseIds: async () => ['x', LABEL],
      configuredIds: () => ['x', LABEL],
      status,
    });
    await expect(
      part({ now: NOW, left: () => 10_000, cursorPrefix: PREFIX }),
    ).rejects.toMatchObject({ code: 'db_gone' });
    expect(status.mock.calls.map(([id]) => id)).toEqual([LABEL, 'x', LABEL]);
  });

  it('looks at the databases of the environment when the registry cannot be read, and reports that', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = vi.fn(async (_id: string) => parts);
    const registry = {
      ...seams,
      databaseIds: async () => ['x', LABEL],
      configuredIds: async (): Promise<string[]> => {
        throw Object.assign(new Error('the registry'), { code: 'registry_gone' });
      },
      environmentIds: () => [LABEL],
      status,
    };
    const ctx = { now: NOW, left: () => 10_000, cursorPrefix: PREFIX };
    await expect(createArchiveRuns(registry)(ctx)).rejects.toMatchObject({ code: 'registry_gone' });
    expect(status.mock.calls.map(([id]) => id)).toEqual([LABEL]);
  });

  it('copies in slices stopped by the budget and by an error, and the files hold exactly the rows', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    let writes = 0;
    // The third write fails after its bytes are in the pending file: the resume must cut them.
    const store: OpsStore = {
      ...inner,
      async writePending(key, position, bytes) {
        await inner.writePending(key, position, bytes);
        writes += 1;
        if (writes === 3) throw Object.assign(new Error('test'), { code: 'test_stop' });
      },
    };
    const slice = { pageSize: 2, store: () => store };
    let at = 0;
    let ticks = 0;
    let failed = 0;
    while ((await runRow())?.state !== 'copied' && ticks < 60) {
      ticks += 1;
      let t = 0;
      const summary = await tick(later(at), slice, {
        clock: () => {
          t += 500;
          return t;
        },
      });
      const run = await runRow();
      if (summary.perTick.archiveSlice?.detail?.error) {
        failed += 1;
        // The lease is kept: nobody takes the run before it ended.
        expect(run).toMatchObject({ state: 'running', error_code: 'test_stop' });
        expect(run?.lease).not.toBeNull();
        const held = await tick(later(at + 20_000), slice);
        expect(held.perTick.archiveSlice).toEqual({ ran: false, units: 0 });
        at += 80_000;
      } else {
        expect(run?.lease).toBeNull();
        expect(run?.error_code).toBeNull();
        at += 1_000;
      }
    }
    expect(failed).toBe(1);
    expect(ticks).toBeGreaterThan(3);
    await expectCopied();
    // Nothing is left to do.
    expect((await tick(later(at), slice)).perTick.archiveSlice).toEqual({ ran: false, units: 0 });
  });

  it('a copy made again overwrites the same files and their rows, whole after one more stop', async () => {
    const before = new Map([
      [a, await fileText(a)],
      [b, await fileText(b)],
    ]);
    // A row more in the part than the files hold, and an older file's facts.
    await plantAudit(a, [
      { table: 'audit_log_v2', id: newId(), at: '2026-01-02T03:04:05.123456Z' },
    ]);
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `update platform.retained_archives set removed_at = now() where tenant_id = $1::uuid`,
        [a],
      ),
    );
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    // The first slice stops after A's first page: the old object must not pass for the new file.
    let t = 0;
    let reads = 0;
    const clock = () => t;
    const summary = await tick(
      later(1_000_000),
      {
        pageSize: 2,
        store: () => {
          const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
          return {
            ...inner,
            async writePending(key, position, bytes) {
              await inner.writePending(key, position, bytes);
              reads += 1;
              if (reads === 1) t = 9_000;
            },
          };
        },
      },
      { clock },
    );
    expect(summary.perTick.archiveSlice?.detail?.stopped).toBe('budget');
    expect(await runRow()).toMatchObject({ state: 'running', expected: {}, lease: null });
    // It stands whole until the new one takes its place.
    const first = [a, b].sort()[0] as string;
    expect(await fileText(first)).toEqual(before.get(first));
    const rest = await tick(later(1_001_000), { pageSize: 1_000 });
    expect(rest.perTick.archiveSlice).toMatchObject({ ran: true, detail: { copied: 1 } });
    await expectCopied();
    expect((await fileText(a)).length).toBe((before.get(a)?.length ?? 0) + 1);
    expect(await fileText(b)).toEqual(before.get(b));
    const live = await withConn('admin', 'platform', (conn) =>
      conn.query(
        `select 1 from platform.retained_archives where tenant_id = $1::uuid and removed_at is null`,
        [a],
      ),
    );
    expect(live).toHaveLength(1);
  });

  it('a holder whose lease went to another writes nothing more to the run', async () => {
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    const taken = later(9 * HOUR).toISOString();
    const summary = await tick(later(2_000_000), {
      store: () => {
        const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
        return {
          ...inner,
          async writePending(key, position, bytes) {
            await inner.writePending(key, position, bytes);
            await updateRun(`lease_until = '${taken}', cursor = '{"after": null}'`);
          },
        };
      },
    });
    expect(summary.perTick.archiveSlice).toMatchObject({ ran: true, units: 0 });
    expect(summary.perTick.archiveSlice?.detail?.stopped).toBe('lease_lost');
    expect(summary.errors).toEqual({});
    const run = await runRow();
    expect(run).toMatchObject({ state: 'running', expected: {}, cursor: { after: null } });
    expect(new Date(run?.lease ?? 0).toISOString()).toBe(taken);
    // The other holder ends it.
    await tick(later(10 * HOUR), {});
    await expectCopied();
  });

  it('years lengthened while a file is written count for that file too', async () => {
    const setYears = (years: number) =>
      withConn('migrator', 'platform', (conn) =>
        conn.query(
          'update platform.tenant_retention set audit_keep_years = $2 where tenant_id = $1::uuid',
          [b, years],
        ),
      );
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    try {
      const summary = await tick(later(10.5 * HOUR), {
        store: () => {
          const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
          return {
            ...inner,
            async writePending(key, position, bytes) {
              await inner.writePending(key, position, bytes);
              // B's file has fixed its 9 years by now and is not registered again yet.
              if (key === keyOf(b)) await setYears(12);
            },
          };
        },
      });
      expect(summary.errors).toEqual({});
      const expires = month(-15);
      expires.setUTCFullYear(expires.getUTCFullYear() + 12);
      expect((await registered(b))[0]?.expires_at).toBe(
        expires.toISOString().replace('.000Z', 'Z'),
      );
    } finally {
      await setYears(9);
    }
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    await tick(later(10.6 * HOUR), {});
    await expectCopied();
  });

  it('a tenant deleted while its file is written does not stop the copy of the others', async () => {
    const gone = (await newTenant('ard', 'closed')).tenantId;
    const own = [a, b, c, gone];
    await plantAudit(
      gone,
      Array.from({ length: 3 }, () => ({
        table: 'audit_log_v2' as const,
        id: newId(),
        at: new Date().toISOString().replace('Z', '123Z'),
      })),
    );
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    try {
      let deleted = false;
      const run = createArchiveSlice({
        ...seams,
        pageSize: 1,
        store: () => {
          const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
          return {
            ...inner,
            async writePending(key, position, bytes) {
              await inner.writePending(key, position, bytes);
              if (key !== keyOf(gone) || deleted) return;
              deleted = true;
              await deleteTenant(gone, undefined, { cancelSubscriptions: false });
            },
          };
        },
      });
      const report = await run({
        now: later(10.7 * HOUR),
        left: () => 10_000,
        cursorPrefix: PREFIX,
        tenantIds: own,
        databaseIds: [LABEL],
      });
      expect(deleted).toBe(true);
      expect(report).toMatchObject({ ran: true, detail: { copied: 1 } });
      const row = await runRow();
      expect(row).toMatchObject({ state: 'copied', lease: null, error_code: null });
      expect(row?.expected).toMatchObject({
        [a]: (await rowsInPart(a)).length,
        [b]: (await rowsInPart(b)).length,
      });
      expect(await opsStore()?.stat(`${keyOf(gone)}${PENDING_SUFFIX}`)).toBeNull();
    } finally {
      await withConn('migrator', 'platform', (conn) =>
        conn.query('delete from platform.retained_archives where tenant_id = $1::uuid', [gone]),
      );
    }
  });

  /** One slice alone, on a clock that only the store's writes and the rests move. */
  const pacedSlice = async (
    more: ArchiveSeams & { budgetMs: number; now: Date; writeMs: (key: string) => number },
  ) => {
    let t = 0;
    const rests: number[] = [];
    const { budgetMs, now, writeMs, ...slice } = more;
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    const report = await createArchiveSlice({
      ...seams,
      store: () => ({
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          t += writeMs(key);
        },
      }),
      rest: async (ms) => {
        rests.push(ms);
        t += ms;
      },
      ...slice,
    })({
      now,
      left: () => budgetMs - t,
      cursorPrefix: PREFIX,
      tenantIds: [a, b, c],
      databaseIds: [LABEL],
    });
    return { report, rests };
  };

  it('rests after each tenant as long as its copy took, at most COPY_REST_MAX_MS', async () => {
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    const { report, rests } = await pacedSlice({
      budgetMs: 40_000,
      now: later(10.8 * HOUR),
      writeMs: (key) => (key === keyOf(a) ? 300 : 7_000),
    });
    expect(report.detail).toMatchObject({ copied: 1 });
    // C has no rows of the month and took no time, so nothing is rested after it.
    expect([...rests].sort((x, y) => x - y)).toEqual([300, COPY_REST_MAX_MS]);
    await expectCopied();
  });

  it('rests between the pages of a tenant, and never past the end of its slice', async () => {
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    const [inA, inB] = [(await rowsInPart(a)).length, (await rowsInPart(b)).length];
    const paged = await pacedSlice({
      budgetMs: 40_000,
      now: later(10.81 * HOUR),
      pageSize: 1,
      writeMs: () => 40,
    });
    expect(paged.report.detail).toMatchObject({ copied: 1 });
    // One rest per page: before the next one, before the look that finds no more, never two.
    expect(paged.rests).toEqual(Array.from({ length: inA + inB }, () => 40));
    await expectCopied();

    // A slice leaves a quarter of what it found: of 4 s it may use 1.5 (2.5 are the reserve), so
    // after a page of 900 ms only 600 are left to rest.
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    const short = await pacedSlice({
      budgetMs: 4_000,
      now: later(10.82 * HOUR),
      writeMs: () => 900,
    });
    expect(short.report.detail).toMatchObject({ stopped: 'budget' });
    expect(short.rests).toEqual([600]);
    // The file it finished is counted by the write that ends the slice.
    const first = [a, b].sort()[0] as string;
    expect(await runRow()).toMatchObject({
      state: 'running',
      expected: { [first]: first === a ? inA : inB },
      lease: null,
    });
    await tick(later(10.83 * HOUR), {});
    await expectCopied();
  });

  it('reads a small tenant once and writes to the run once per file', async () => {
    // A first copy: nothing lies under the keys.
    for (const id of [a, b]) await opsStore()?.remove(keyOf(id));
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    seen.reads.length = 0;
    seen.platform.length = 0;
    const summary = await tick(later(10.84 * HOUR), {});
    expect(summary.perTick.archiveSlice).toMatchObject({ units: 2, detail: { copied: 1 } });
    expect([...seen.reads].sort()).toEqual([a, b, c].sort());
    // The claim, the page of A, the page of B, and the end with B's count.
    expect(seen.platform.filter((q) => /update platform\.archive_runs/.test(q))).toHaveLength(4);
    // A file is registered in one statement.
    expect(seen.platform.filter((q) => /platform\.retained_archives/.test(q))).toHaveLength(2);
    await expectCopied();
  });

  it('a stop after a file was finished and before its rows were noted counts it once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    for (const id of [a, b]) await opsStore()?.remove(keyOf(id));
    const [first, second] = [a, b].sort() as [string, string];
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    const store: OpsStore = {
      ...inner,
      async writePending(key, position, bytes) {
        if (key === keyOf(second)) throw Object.assign(new Error('test'), { code: 'test_stop' });
        await inner.writePending(key, position, bytes);
      },
    };
    const stopped = await tick(later(10.85 * HOUR), { store: () => store });
    expect(stopped.perTick.archiveSlice?.detail?.error).toBe('part.archiveSlice:test_stop');
    // Its file is whole, its rows are not in `expected` yet, and the cursor names it.
    const finished = await opsStore()?.read(keyOf(first));
    expect(finished).toBeTruthy();
    expect(await runRow()).toMatchObject({ expected: {}, cursor: { tenant: first } });
    seen.reads.length = 0;
    await tick(later(10.9 * HOUR), {});
    // Not read or written again: the same object, registered and counted.
    expect(seen.reads).not.toContain(first);
    expect(await opsStore()?.read(keyOf(first))).toEqual(finished);
    await expectCopied();
  });

  it.each([
    ['before it starts a file', 'file'],
    ['in the rest between two pages', 'page'],
  ] as const)(
    'a holder that slept past its lease %s leaves the pending file of the next holder alone',
    async (_name, where) => {
      const again = `state = 'queued', expected = '{}', cursor = '{}', copied_at = null,
        lease_until = null`;
      await updateRun(again);
      for (const id of [a, b]) await opsStore()?.remove(keyOf(id));
      const [first, second] = [a, b].sort() as [string, string];
      const key = keyOf(where === 'file' ? second : first);
      const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
      const theirs = Buffer.from('what the next holder has written of this file so far, two pages');
      let t = 0;
      let slept = false;
      // The process stands still for longer than the lease; another one takes the run meanwhile.
      const sleep = async () => {
        if (slept) return;
        slept = true;
        t += ARCHIVE_LEASE_MS + 1_000;
        await updateRun(`lease_until = '${later(12 * HOUR).toISOString()}'`);
        await inner.resetPending(key, 0);
        await inner.writePending(key, 0, theirs);
      };
      const report = await createArchiveSlice({
        ...seams,
        pageSize: where === 'file' ? 1_000 : 1,
        store: () => ({
          ...inner,
          async stat(k) {
            const found = await inner.stat(k);
            if (where === 'file' && k === key) await sleep();
            return found;
          },
          async writePending(k, position, bytes) {
            await inner.writePending(k, position, bytes);
            t += 10;
          },
        }),
        rest: async () => {
          if (where === 'page') await sleep();
        },
      })({
        now: later(10.95 * HOUR),
        left: () => 40_000 - t,
        cursorPrefix: PREFIX,
        tenantIds: [a, b, c],
        databaseIds: [LABEL],
      });
      expect(slept).toBe(true);
      expect(report.detail).toMatchObject({ stopped: 'lease_lost' });
      const pending = await inner.read(`${key}${PENDING_SUFFIX}`);
      expect(Buffer.from(pending ?? []).toString()).toBe(theirs.toString());
      await updateRun(again);
      await tick(later(10.97 * HOUR), {});
      await expectCopied();
    },
  );

  it('a run waits while a tenant moves from or to its database, also one that a move meets (TS6DS11d)', async () => {
    const again = `state = 'queued', expected = '{}', cursor = '{}', copied_at = null`;
    await updateRun(again);
    const sql = (text: string, params: unknown[] = []) =>
      withConn('migrator', 'platform', (conn) => conn.query(text, params));
    // The database of the runs of this file, registered while the case has moves of it.
    await sql(
      `insert into platform.databases (id, region, state, accepts_new)
       values ($1, 'eu', 'retired', false)`,
      [LABEL],
    );
    // A tenant without rows of the month moves; it is switched, so no owner tool refuses because of it.
    const plantMove = (state: string, to = false) =>
      sql(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
         values ($1::uuid, $2::uuid, $3, $4, $5, now(), 'a test')`,
        [newId(), c, to ? 'main' : LABEL, to ? LABEL : 'main', state],
      );
    const removeMoves = () => sql('delete from platform.tenant_moves where tenant_id = $1', [c]);
    try {
      for (const to of [false, true]) {
        await plantMove('switched', to);
        const held = await tick(later(10.98 * HOUR), {});
        expect(held.perTick.archiveSlice).toEqual({ ran: false, units: 0 });
        expect(await runRow()).toMatchObject({ state: 'queued', lease: null, expected: {} });
        await removeMoves();
      }
      // One that begins during a slice: the file that is open is finished, the next is not begun.
      const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
      const [first, second] = [a, b].sort() as [string, string];
      let begun = false;
      const store: OpsStore = {
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          if (begun) return;
          begun = true;
          await plantMove('switched');
        },
      };
      const met = await tick(later(10.985 * HOUR), { store: () => store });
      expect(met.perTick.archiveSlice).toMatchObject({ units: 1, detail: { stopped: 'move' } });
      const run = await runRow();
      expect(run).toMatchObject({ state: 'running', lease: null, error_code: null });
      expect(Object.keys(run?.expected ?? {})).toEqual([first]);
      expect(run?.expected).not.toHaveProperty(second);
      expect((await tick(later(10.99 * HOUR), {})).perTick.archiveSlice).toEqual({
        ran: false,
        units: 0,
      });
      // Over, or not begun yet: the run goes on.
      for (const state of ['done', 'aborted', 'failed', 'scheduled']) {
        await removeMoves();
        await plantMove(state);
        await updateRun(again);
        await tick(later(10.995 * HOUR), {});
        await expectCopied();
      }
    } finally {
      await removeMoves();
      await sql('delete from platform.databases where id = $1', [LABEL]);
    }
  });

  it('a part that is gone ends the run failed, and without an ops store nothing is claimed', async () => {
    await updateRun(`state = 'queued', expected = '{}', cursor = '{}', copied_at = null`);
    const none = await tick(later(11 * HOUR), { store: () => null });
    expect(none.perTick.archiveSlice?.detail).toEqual({ skipped: 'no_store' });
    expect((await runRow())?.state).toBe('queued');
    await tick(later(11 * HOUR), { status: async () => [] });
    expect(await runRow()).toMatchObject({
      state: 'failed',
      error_code: 'not_archive_part',
      lease: null,
    });
  });
});

describe('the expiry of retained files (T11FS09)', () => {
  it('removes a file and notes it once its years are over, not before', async () => {
    const expiry = { retainedExpiry: createRetainedExpiry() };
    const over = (years: number, ms: number) => {
      const t = month(-15);
      t.setUTCFullYear(t.getUTCFullYear() + years);
      return new Date(t.getTime() + ms);
    };
    const removedAt = async (tenantId: string) =>
      (
        await withConn('admin', 'platform', (conn) =>
          conn.query<{ at: Date | null }>(
            'select removed_at as at from platform.retained_archives where tenant_id = $1::uuid',
            [tenantId],
          ),
        )
      )[0]?.at;
    // At the very end of A's 7 years nothing goes.
    const at = await tick(over(7, 0), null, {}, expiry);
    expect(at.hourly.retainedExpiry).toEqual({ ran: true, units: 0 });
    expect((await retainedLines(keyOf(a))).length).toBeGreaterThan(0);
    // An hour later A's file goes; B keeps its 9 years.
    const past = over(7, HOUR);
    const first = await tick(past, null, {}, expiry);
    expect(first.hourly.retainedExpiry).toEqual({ ran: true, units: 1 });
    expect(await opsStore()?.stat(keyOf(a))).toBeNull();
    expect(new Date((await removedAt(a)) ?? 0).toISOString()).toBe(past.toISOString());
    expect(await opsStore()?.stat(keyOf(b))).not.toBeNull();
    expect(await removedAt(b)).toBeNull();
    // B's years are lengthened after the page of due files was read, before B's turn: it stays.
    const lengthen = (to: string) =>
      withConn('migrator', 'platform', (conn) =>
        conn.query(
          `update platform.retained_archives set expires_at = ${to} where tenant_id = $1::uuid`,
          [b],
        ),
      );
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        'update platform.retained_archives set removed_at = null where tenant_id = $1::uuid',
        [a],
      ),
    );
    const raced = await tick(
      over(9, HOUR),
      null,
      // The tick's time moves with its clock: held still, so that the time noted is exactly this one.
      { clock: () => 0 },
      {
        retainedExpiry: createRetainedExpiry({
          store: () => {
            const inner = opsStore() as OpsStore;
            return {
              ...inner,
              async remove(key: string) {
                await inner.remove(key);
                if (key === keyOf(a)) await lengthen(`expires_at + interval '3 years'`);
              },
            } as OpsStore;
          },
        }),
      },
    );
    expect(raced.hourly.retainedExpiry).toEqual({ ran: true, units: 1 });
    expect(await opsStore()?.stat(keyOf(b))).not.toBeNull();
    expect(await removedAt(b)).toBeNull();
    await lengthen(`expires_at - interval '3 years'`);
    const second = await tick(over(9, 2 * HOUR), null, {}, expiry);
    expect(second.hourly.retainedExpiry).toEqual({ ran: true, units: 1 });
    expect(await opsStore()?.stat(keyOf(b))).toBeNull();
    expect(new Date((await removedAt(a)) ?? 0).toISOString()).toBe(over(9, HOUR).toISOString());
  });
});

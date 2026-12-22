// The volume and repeated-crash variants of the job `records.import` (T06CS06, docs/design/
// part-06.md 2.11). A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts).
// - 1,200 rows with the real slice (`BULK_BATCH_ROWS`, `SLICE_MS`): more than one run, every row
//   written once, counted once.
// - Crashes at several points of one import, after a row's commit and before the progress commit,
//   in `create` and in `upsert`: every row once, counted once, nothing written twice.
// Crashes are injected as in import-job.test.ts: a module mock of `recipientAccess` whose record
// store calls a hook after each write it made.
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RECORDS_IMPORT_JOB,
  type RecordsImportOptions,
  registerRecordsImportJob,
} from '../../src/jobs/records-import.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

const hooks = vi.hoisted(() => ({
  writes: 0,
  afterWrite: null as null | ((writes: number) => void),
}));

vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const wrapped: typeof real.recipientAccess = async (...args) => {
    const found = await real.recipientAccess(...args);
    if (!found) return found;
    const store = new Proxy(found.store, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop !== 'create' && prop !== 'update') return value;
        return async (...a: unknown[]) => {
          const written = await (value as (...x: unknown[]) => Promise<unknown>).apply(target, a);
          hooks.writes += 1;
          hooks.afterWrite?.(hooks.writes);
          return written;
        };
      },
    });
    return { ...found, store };
  };
  return { ...real, recipientAccess: wrapped };
});

const opts: RecordsImportOptions = {};
let ws: Workspace;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  ws = await crmWorkspace();
  // The test plan `standard` has `records.csv` only after the platform seed ran on this database.
  await grantTenantFeature(ws.tenantId, 'records.csv');
  app = testApp({ usage: async () => {} });
  resetJobs();
  // Only the import. Each `record.*` event also starts one `automation` job per subscriber, and a
  // tenant runs one of those at a time: with all product jobs the loop below would wait for their
  // backlog (two passes a row), not for the import. import-job.test.ts runs beside all of them.
  registerRecordsImportJob(opts);
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await conn.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

beforeEach(() => {
  for (const key of Object.keys(opts)) delete opts[key as keyof RecordsImportOptions];
  hooks.writes = 0;
  hooks.afterWrite = null;
});

async function start(csv: string, mode: 'create' | 'upsert' = 'create'): Promise<string> {
  const res = await answer<{ importId: string }>(
    app
      .as(ws.members.admin.session, ws.host)
      .call('records.importStart', { typeId: DEAL, mode, csv }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.importId;
}

function onTenant<T>(
  fn: (q: (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    try {
      return await fn((text, params) => c.query(text, params as unknown[]));
    } finally {
      await c.query('rollback');
    }
  });
}

const stateOf = (importId: string) =>
  onTenant(async (q) => {
    const [row] = await q(
      `select status, next_row, created, updated, failed,
              (select count(*)::int from tenant.import_chunks k
                where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
         from tenant.imports i where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, importId],
    );
    return row;
  });

/** Live deals named `<tag> …`, and how many distinct names they have. */
const named = (tag: string) =>
  onTenant(async (q) => {
    const [row] = await q(
      `select count(*)::int as n, count(distinct data->>$2)::int as names
         from ${testRecordTable()}
        where type_id = $1::uuid and deleted_at is null and data->>$2 like $3`,
      [DEAL, NAME, `${tag} %`],
    );
    return row as { n: number; names: number };
  });

const deals = (n: number, tag: string) =>
  `name,stage\r\n${Array.from({ length: n }, (_, i) => `${tag} ${i},lead\r\n`).join('')}`;

/** Runs the imports until nothing is left to do (the default limit of 200 passes). */
async function runImports(): Promise<string[]> {
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  return ran.filter((r) => r.job === RECORDS_IMPORT_JOB).map((r) => r.outcome);
}

/** Throws once at each of `at` (counted in writes of the importer's store). */
function crashAt(at: number[]): () => number {
  const left = new Set(at);
  let crashes = 0;
  hooks.afterWrite = (n) => {
    if (left.delete(n)) {
      crashes += 1;
      throw new Error('injected crash');
    }
  };
  return () => crashes;
}

describe('records.import: volume and repeated crashes', () => {
  it('1,200 rows with the real slice: more than one run, every row once, counted once', async () => {
    const id = await start(deals(1200, 'Volume'));
    const outcomes = await runImports();
    expect(outcomes.length).toBeGreaterThan(1);
    expect(outcomes.at(-1)).toBe('done');
    expect(outcomes.slice(0, -1).every((o) => o === 'again')).toBe(true);
    expect(await named('Volume')).toEqual({ n: 1200, names: 1200 });
    expect(hooks.writes).toBe(1200);
    expect(await stateOf(id)).toMatchObject({
      status: 'done',
      next_row: 1200,
      created: 1200,
      updated: 0,
      failed: 0,
      chunks: 0,
    });
  }, 300_000);

  it('crashes in several slices of a create import: every row once, counted once', async () => {
    opts.batchRows = 100;
    const crashes = crashAt([1, 50, 100, 101, 150, 299, 300]);
    const id = await start(deals(300, 'Crashes'));
    const outcomes = await runImports();
    expect(crashes()).toBe(7);
    expect(outcomes.filter((o) => o === 'failed')).toHaveLength(7);
    expect(outcomes.at(-1)).toBe('done');
    expect(hooks.writes).toBe(300);
    expect(await named('Crashes')).toEqual({ n: 300, names: 300 });
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 300, failed: 0 });
  }, 300_000);

  it('crashes in an upsert import: created and updated each counted once', async () => {
    const ids = Array.from({ length: 150 }, () => newId());
    const first = `id,name,stage\r\n${ids.map((x, i) => `${x},Upcrash ${i},lead\r\n`).join('')}`;
    await start(first);
    await runImports();
    expect(await named('Upcrash')).toEqual({ n: 150, names: 150 });

    hooks.writes = 0;
    opts.batchRows = 60;
    const crashes = crashAt([10, 60, 61, 149, 200, 300]);
    const fresh = Array.from({ length: 150 }, () => newId());
    const second =
      'id,name,stage\r\n' +
      ids.map((x, i) => `${x},Upcrash ${i},won\r\n`).join('') +
      fresh.map((x, i) => `${x},Upcrash new ${i},lead\r\n`).join('');
    const id = await start(second, 'upsert');
    const outcomes = await runImports();
    expect(crashes()).toBe(6);
    expect(outcomes.at(-1)).toBe('done');
    expect(hooks.writes).toBe(300);
    expect(await named('Upcrash')).toEqual({ n: 300, names: 300 });
    expect(await stateOf(id)).toMatchObject({
      status: 'done',
      created: 150,
      updated: 150,
      failed: 0,
    });
    const won = await onTenant(async (q) => {
      const [row] = await q(
        `select count(*)::int as n from ${testRecordTable()}
          where type_id = $1::uuid and deleted_at is null and id = any($2::uuid[])
            and data->>$3 = 'won'`,
        [DEAL, ids, STAGE],
      );
      return Number(row?.n);
    });
    expect(won).toBe(150);
  }, 300_000);
});

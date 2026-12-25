// `records.importCsv` across a publish (review G of chain F, G8). The configuration is published
// from a hook after a row of the import was written, and the jobs of the publish run before the
// next row: a row written after that by the schema of the request's start would have no computed
// value and no unique key, for good.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, type Workspace } from '../procedures/support.ts';

const hooks = vi.hoisted(() => ({
  writes: 0,
  afterWrite: null as null | ((writes: number) => Promise<void>),
}));

vi.mock('../../src/procedures/csv-import.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/procedures/csv-import.ts')>();
  const writeRow: typeof real.writeRow = async (...args) => {
    const done = await real.writeRow(...args);
    hooks.writes += 1;
    await hooks.afterWrite?.(hooks.writes);
    return done;
  };
  return { ...real, writeRow };
});

const actor = { userId: null, staffId: null, requestId: 'import-publish-test' };
let ws: Workspace;

beforeAll(async () => {
  ws = await crmWorkspace();
  await grantTenantFeature(ws.tenantId, 'records.csv');
  resetJobs();
  registerServerJobs();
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
  hooks.writes = 0;
  hooks.afterWrite = null;
});

type Ops = Parameters<typeof applyDraftOps>[2]['ops'];

async function change(db: TenantDb, ops: unknown[]): Promise<void> {
  const draft = await getDraft(db);
  const view = await applyDraftOps(db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as unknown as Ops,
  });
  await publish(db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
}

const body = (key: string, more: object) => ({
  typeId: DEAL,
  name: { en: key },
  order: 900,
  ...more,
});
const add = (id: string, key: string, more: object) => ({
  op: 'add',
  object: { id, kind: 'field', key, body: body(key, more) },
});

const call = (path: string, input: unknown) =>
  answer<Record<string, unknown>>(
    testApp({ usage: async () => {} })
      .as(ws.members.admin.session, ws.host)
      .call(path, input),
  );

const importOf = (header: string, lines: string[]) =>
  call('records.importCsv', {
    typeId: DEAL,
    mode: 'create',
    dryRun: false,
    csv: [header, ...lines].join('\r\n'),
  });

async function rowsNamed(tag: string): Promise<Record<string, unknown>[]> {
  const res = await call('records.list', { typeId: DEAL, limit: 200 });
  const rows = (res.data as { rows: { values: Record<string, unknown> }[] }).rows;
  return rows.map((r) => r.values).filter((v) => String(v[NAME]).startsWith(`${tag} `));
}

/** Publishes after the row `at` of the import, and lets the import look at the version again. */
function publishAfter(at: number, ops: unknown[]): void {
  hooks.afterWrite = async (n) => {
    if (n !== at) return;
    await change(ws.db, ops);
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    await new Promise((resolve) => setTimeout(resolve, 300));
  };
}

it('rows written after a publish get the new computed value and the new unique key', async () => {
  const code = newId();
  const twice = newId();
  await change(ws.db, [add(code, 'x_code', { type: 'text' })]);
  publishAfter(3, [
    add(twice, 'x_twice', { type: 'number', computed: { formula: 'probability * 2' } }),
    { op: 'update', id: code, body: body('x_code', { type: 'text', unique: true }) },
  ]);
  const res = await importOf(
    'name,stage,probability,x_code',
    ['A', 'B', 'C', 'D', 'E', 'D', 'A'].map((c, i) => `Across ${i},lead,${i + 1},${c}`),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  // The second D and the second A are refused by the key, as in any import.
  expect(res.data).toMatchObject({ created: 5, failed: 2 });
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const rows = await rowsNamed('Across');
  expect(rows.map((v) => v[code]).sort()).toEqual(['A', 'B', 'C', 'D', 'E']);
  expect(rows.map((v) => v[twice]).sort()).toEqual([10, 2, 4, 6, 8]);
}, 120_000);

it('a column whose field is gone stops the import: the rows before stay, the report says so', async () => {
  const gone = newId();
  await change(ws.db, [add(gone, 'x_gone', { type: 'text' })]);
  publishAfter(2, [{ op: 'remove', id: gone }]);
  const res = await importOf(
    'name,stage,x_gone',
    Array.from({ length: 5 }, (_, i) => `Stopped ${i},lead,g${i}`),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data).toMatchObject({
    rows: 5,
    created: 2,
    failed: 3,
    errors: [{ row: 4, field: 'x_gone', message: 'schema_changed' }],
  });
  expect(await rowsNamed('Stopped')).toHaveLength(2);
}, 120_000);

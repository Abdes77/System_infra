// `records.importStart`, `importStatus` and `importCancel` (T06CS05b, docs/design/part-06.md 2.11
// and 4.2; the K2 proof of the three procedures), and the limits `records.importCsv` gained: the
// refusals `importStart` shares with `importCsv` (role, size, header), `too_many_rows` above the
// tenant's `import.rows`, the quota `records.count` by the rows that would create a record in both
// procedures (no bypass), the chunks of 500 rows with one command id per row, the job event,
// `NOT_FOUND` for anyone but the importer and for another tenant's import, a cancel that deletes
// the chunks, and the 200-row rule of `importCsv` in `enforce` and in `observe`.
// Tenant W enforces (`records.count` 6,000: above 5,000 the measured number counts, which the
// cases set; a smaller limit is held against the records there are, `exact-count.test.ts`);
// tenant O observes, with `import.rows` 50.
import type { UsageItem, UsageNow } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { IMPORT_INLINE_MAX_ROWS, IMPORT_MAX_ERRORS } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, type Member, type Workspace } from '../procedures/support.ts';

interface Failure {
  code: string;
  status: number;
  data?: { issues?: { path: string; code: string }[]; key?: string; used?: number; limit?: number };
}
interface Started {
  importId: string;
  rows: number;
}
interface Report {
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}
interface Status {
  status: string;
  rows: number;
  done: number;
  created: number;
  updated: number;
  failed: number;
  errors: unknown[];
  finishedAt: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const W_LIMITS = { 'limits.enforce': 1, 'records.count': 6000 };
const O_LIMITS = { 'limits.enforce': 0, 'import.rows': 50 };

let w: Workspace;
let o: Workspace;
let app: ReturnType<typeof testApp>;
let was: QuotaUsageCache;
/** The usage `observe` counted, from the app of tenant O. */
const written: UsageItem[] = [];
let oApp: ReturnType<typeof testApp>;

/** The tenant's limits laid over its plan's, before the first request reads them. */
async function limit(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

/** A fresh usage cache in which tenant W holds `records` live records (other tenants none). */
function recordsUsed(records: number): void {
  const day = new Date().toISOString().slice(0, 10);
  const rows: UsageNow[] = [{ metric: 'records', latest: records, latestDay: day, monthSum: 0 }];
  setQuotaUsage(
    quotaUsageCache({ read: async (tenantId) => (tenantId === w.tenantId ? rows : []) }),
  );
}

beforeAll(async () => {
  [w, o] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  // The test plan `standard` has `records.csv` only after the platform seed ran on this database.
  await Promise.all([w, o].map((ws) => grantTenantFeature(ws.tenantId, 'records.csv')));
  await Promise.all([limit(w.tenantId, W_LIMITS), limit(o.tenantId, O_LIMITS)]);
  app = testApp({ usage: async () => {} });
  oApp = testApp({
    usage: async (batch) => {
      written.push(...batch);
    },
  });
  was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
}, 120_000);

afterAll(() => {
  setQuotaUsage(was);
  vi.restoreAllMocks();
});

const call = (m: Member, ws: Workspace, path: string, input: unknown) =>
  answer<unknown>((ws === o ? oApp : app).as(m.session, ws.host).call(path, input));
const start = (m: Member, ws: Workspace, csv: string, mode: 'create' | 'upsert' = 'create') =>
  call(m, ws, 'records.importStart', { typeId: DEAL, mode, csv });
const importCsv = (
  m: Member,
  ws: Workspace,
  csv: string,
  mode: 'create' | 'upsert' = 'create',
  dryRun = false,
) => call(m, ws, 'records.importCsv', { typeId: DEAL, mode, dryRun, csv });
const started = async (m: Member, ws: Workspace, csv: string, mode?: 'create' | 'upsert') => {
  const res = await start(m, ws, csv, mode);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Started;
};
const issues = (res: { data: unknown }) => (res.data as Failure).data?.issues;
const deals = (n: number, tag: string) =>
  `name,stage\r\n${Array.from({ length: n }, (_, i) => `${tag} ${i},lead\r\n`).join('')}`;

/** Reads the tenant's rows as the admin role, the tenant set. */
function onTenant<T>(
  ws: Workspace,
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
const dealCount = (ws: Workspace, name: string) =>
  onTenant(ws, async (q) => {
    const [row] = await q(
      `select count(*)::int as n from ${testRecordTable()}
        where type_id = $1::uuid and deleted_at is null and data::text like $2`,
      [DEAL, `%${name}%`],
    );
    return Number(row?.n);
  });

describe('records.importStart refuses as records.importCsv does', () => {
  it('a role that may not write the type, a file over 5 MB, a duplicate or unknown or hidden column', async () => {
    recordsUsed(0);
    const viewer = w.members.viewer;
    expect((await start(viewer, w, deals(1, 'nope'))).status).toBe(403);
    expect((await importCsv(viewer, w, deals(1, 'nope'))).status).toBe(403);

    const big = `name\r\n${'x'.repeat(5 * 1024 * 1024 + 1)}\r\n`;
    const [s, c] = [await start(w.members.admin, w, big), await importCsv(w.members.admin, w, big)];
    expect([s.status, issues(s)]).toEqual([422, [{ path: 'csv', code: 'too_large' }]]);
    expect([c.status, issues(c)]).toEqual([422, [{ path: 'csv', code: 'too_large' }]]);

    // The limited role does not see `amount`: as unknown as a column of no field.
    const header = 'name,name,bogus,amount\r\nA,A,B,1\r\n';
    const csvReport = (await importCsv(w.members.limited, w, header, 'create', true))
      .data as Report;
    expect(csvReport.failed).toBe(1);
    const refused = await start(w.members.limited, w, header);
    expect(refused.status).toBe(422);
    expect(issues(refused)).toEqual(
      csvReport.errors.map((e) => ({ path: `csv.header.${e.field}`, code: e.message })),
    );
    expect(issues(refused)).toEqual([
      { path: 'csv.header.name', code: 'duplicate_column' },
      { path: 'csv.header.bogus', code: 'unknown_column' },
      { path: 'csv.header.amount', code: 'unknown_column' },
    ]);

    // A header of many bad columns: at most the 100 errors `importCsv` answers with.
    const wide = `${Array.from({ length: 300 }, (_, i) => `bad${i}`).join(',')}\r\nx\r\n`;
    const wideCsv = (await importCsv(w.members.admin, w, wide, 'create', true)).data as Report;
    const wideStart = await start(w.members.admin, w, wide);
    expect(wideStart.status).toBe(422);
    expect(issues(wideStart)).toHaveLength(IMPORT_MAX_ERRORS);
    expect(issues(wideStart)).toEqual(
      wideCsv.errors.map((e) => ({ path: `csv.header.${e.field}`, code: e.message })),
    );
  });

  it('too_many_rows above the tenant’s import.rows (default 5,000; 50 for tenant O)', async () => {
    recordsUsed(0);
    const many = `name\r\n${'x\r\n'.repeat(5001)}`;
    expect(issues(await start(w.members.admin, w, many))).toEqual([
      { path: 'csv', code: 'too_many_rows' },
    ]);
    const o51 = deals(51, 'o');
    expect(issues(await start(o.members.admin, o, o51))).toEqual([
      { path: 'csv', code: 'too_many_rows' },
    ]);
    expect((await started(o.members.admin, o, deals(50, 'o'))).rows).toBe(50);
  });
});

describe('the quota records.count, by the rows that would create a record', () => {
  it('mode create: every row', async () => {
    recordsUsed(6000 - 10);
    expect((await started(w.members.admin, w, deals(10, 'q'))).rows).toBe(10);
    const over = await start(w.members.admin, w, deals(11, 'q'));
    expect(over.status).toBe(402);
    expect(over.data).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      data: { key: 'records.count', used: 5990, limit: 6000 },
    });
  });

  it('mode upsert: the rows without an id and the ids that name no readable record, in importStart and importCsv alike', async () => {
    recordsUsed(0);
    const admin = w.members.admin;
    // Two records W's admin can read, and one of tenant O, which names nothing W can read.
    const ids = [newId(), newId()];
    const otherId = newId();
    const made = await importCsv(
      admin,
      w,
      `id,name,stage\r\n${ids[0]},existing 0,lead\r\n${ids[1]},existing 1,lead\r\n`,
    );
    expect((made.data as Report).created).toBe(2);
    const other = await importCsv(o.members.admin, o, `id,name,stage\r\n${otherId},other,lead\r\n`);
    expect((other.data as Report).created).toBe(1);
    const fresh = [newId(), newId()];
    // 2 rows without an id + 2 new ids + O's id = 5 creates; the 2 readable ids update.
    const rows = [
      `,upsert a,lead`,
      `,upsert b,lead`,
      `${ids[0]},upsert c,lead`,
      `${ids[1]},upsert d,lead`,
      `${fresh[0]},upsert e,lead`,
      `${fresh[1]},upsert f,lead`,
      `${otherId},upsert g,lead`,
      // A blank row creates nothing.
      ``,
    ];
    const file = `id,name,stage\r\n${rows.join('\r\n')}\r\n`;
    const plusOne = `${file},upsert h,lead\r\n`;

    // Room for exactly 5: both procedures take the file, neither takes one row more.
    recordsUsed(6000 - 5);
    expect((await started(admin, w, file, 'upsert')).rows).toBe(8);
    const startOver = await start(admin, w, plusOne, 'upsert');
    expect([startOver.status, (startOver.data as Failure).data]).toEqual([
      402,
      { key: 'records.count', used: 5995, limit: 6000 },
    ]);
    const csvOver = await importCsv(admin, w, plusOne, 'upsert');
    expect([csvOver.status, (csvOver.data as Failure).data]).toEqual([
      402,
      { key: 'records.count', used: 5995, limit: 6000 },
    ]);
    expect(await dealCount(w, 'upsert h')).toBe(0);
    // A dry run writes nothing and checks no quota.
    expect((await importCsv(admin, w, plusOne, 'upsert', true)).status).toBe(200);

    recordsUsed(6000 - 5);
    const csvOk = await importCsv(admin, w, file, 'upsert');
    expect(csvOk.status, JSON.stringify(csvOk.data)).toBe(200);
    // O's id is taken in another tenant's table only: the row is created with it or refused,
    // never an update of O's record.
    expect((csvOk.data as Report).updated).toBe(2);
    expect(await dealCount(o, 'upsert g')).toBe(0);
  });
});

describe('what importStart stores', () => {
  it('the import, chunks of at most 500 rows with one command id per row, and the job event, in one commit', async () => {
    recordsUsed(0);
    const admin = w.members.admin;
    const { importId, rows } = await started(admin, w, deals(1001, 'chunk'));
    expect(rows).toBe(1001);
    const stored = await onTenant(w, async (q) => ({
      imports: await q(
        `select type_id::text as type_id, mode, status, header, rows, next_row,
                created_by::text as created_by
           from tenant.imports where id = $1::uuid`,
        [importId],
      ),
      chunks: await q(
        `select seq, first_row, lines from tenant.import_chunks
          where import_id = $1::uuid order by seq`,
        [importId],
      ),
      events: await q(`select topic, payload from tenant.outbox where payload->>'importId' = $1`, [
        importId,
      ]),
      audit: await q(`select action, detail from tenant.audit_log where object_id = $1`, [
        importId,
      ]),
    }));
    expect(stored.imports).toEqual([
      {
        type_id: DEAL,
        mode: 'create',
        status: 'queued',
        header: ['name', 'stage'],
        rows: 1001,
        next_row: 0,
        created_by: admin.userId,
      },
    ]);
    expect(stored.chunks.map((c) => [c.seq, c.first_row, (c.lines as unknown[]).length])).toEqual([
      [0, 0, 500],
      [1, 500, 500],
      [2, 1000, 1],
    ]);
    const lines = stored.chunks.flatMap((c) => c.lines as { commandId: string; cells: string[] }[]);
    expect(lines[0]?.cells).toEqual(['chunk 0', 'lead']);
    expect(lines[1000]?.cells).toEqual(['chunk 1000', 'lead']);
    const commands = new Set(lines.map((l) => l.commandId));
    expect(commands.size).toBe(1001);
    expect([...commands].every((id) => UUID.test(id))).toBe(true);
    expect(stored.events).toEqual([{ topic: 'job.records.import', payload: { importId } }]);
    expect(stored.audit).toEqual([
      {
        action: 'import.start',
        detail: { importId, typeId: DEAL, mode: 'create', rows: 1001 },
      },
    ]);
    // Nothing was written row by row.
    expect(await dealCount(w, 'chunk 0')).toBe(0);
  });
});

describe('importStatus and importCancel answer only the importer', () => {
  it('status of the own import; NOT_FOUND for another member, a stranger, tenant O’s id and no id', async () => {
    recordsUsed(0);
    const admin = w.members.admin;
    const { importId } = await started(admin, w, deals(3, 'status'));
    const own = await call(admin, w, 'records.importStatus', { importId });
    expect(own.status).toBe(200);
    expect(own.data as Status).toEqual({
      status: 'queued',
      rows: 3,
      done: 0,
      created: 0,
      updated: 0,
      failed: 0,
      errors: [],
      finishedAt: null,
    });
    const { importId: oImport } = await started(o.members.admin, o, deals(1, 'o status'));
    const refusals = [
      // Another member of W.
      [w.members.sales, w, importId],
      // A stranger: tenant O's member, with W's id.
      [o.members.admin, o, importId],
      // W's importer with tenant O's id.
      [admin, w, oImport],
      [admin, w, 'not-an-id'],
      [admin, w, newId()],
    ] as const;
    for (const [m, ws, id] of refusals) {
      for (const path of ['records.importStatus', 'records.importCancel']) {
        const res = await call(m, ws, path, { importId: id });
        expect([path, res.status, (res.data as Failure).code]).toEqual([path, 404, 'NOT_FOUND']);
      }
    }
    // Nothing was cancelled by them.
    expect(
      ((await call(admin, w, 'records.importStatus', { importId })).data as Status).status,
    ).toBe('queued');
    expect(
      (
        (await call(o.members.admin, o, 'records.importStatus', { importId: oImport }))
          .data as Status
      ).status,
    ).toBe('queued');
  });

  it('cancel sets cancelled and deletes the chunks; a finished import keeps its status', async () => {
    recordsUsed(0);
    const admin = w.members.admin;
    const { importId } = await started(admin, w, deals(3, 'cancel'));
    const chunks = (id: string) =>
      onTenant(w, async (q) =>
        Number(
          (
            await q(
              'select count(*)::int as n from tenant.import_chunks where import_id = $1::uuid',
              [id],
            )
          )[0]?.n,
        ),
      );
    expect(await chunks(importId)).toBe(1);
    const cancelled = await call(admin, w, 'records.importCancel', { importId });
    expect([cancelled.status, cancelled.data]).toEqual([200, { status: 'cancelled' }]);
    expect(await chunks(importId)).toBe(0);
    const status = (await call(admin, w, 'records.importStatus', { importId })).data as Status;
    expect(status.status).toBe('cancelled');
    expect(Number.isNaN(Date.parse(String(status.finishedAt)))).toBe(false);
    expect((await call(admin, w, 'records.importCancel', { importId })).data).toEqual({
      status: 'cancelled',
    });

    const { importId: finished } = await started(admin, w, deals(1, 'finished'));
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
      await c.query(
        `update tenant.imports set status = 'done', next_row = 1, created = 1, finished_at = now()
          where id = $1::uuid`,
        [finished],
      );
      await c.query('commit');
    });
    expect((await call(admin, w, 'records.importCancel', { importId: finished })).data).toEqual({
      status: 'done',
    });
    expect(
      (await call(admin, w, 'records.importStatus', { importId: finished })).data,
    ).toMatchObject({ status: 'done', rows: 1, done: 1, created: 1 });
  });
});

describe(`records.importCsv over ${IMPORT_INLINE_MAX_ROWS} rows without dryRun`, () => {
  /** One deal and blank rows: `rows` data rows in all. */
  const file = (name: string, rows: number) =>
    `name,stage\r\n${name},lead\r\n${'\r\n'.repeat(rows - 1)}`;

  it('enforce: refused use_import_start, nothing written; a dry run and 200 rows as before', async () => {
    recordsUsed(0);
    const admin = w.members.admin;
    const refused = await importCsv(admin, w, file('inline 201', 201));
    expect([refused.status, issues(refused)]).toEqual([
      422,
      [{ path: 'csv', code: 'use_import_start' }],
    ]);
    expect(await dealCount(w, 'inline 201')).toBe(0);
    const dry = await importCsv(admin, w, file('inline 201', 201), 'create', true);
    expect([dry.status, (dry.data as Report).rows, (dry.data as Report).created]).toEqual([
      200, 201, 1,
    ]);
    const ok = await importCsv(admin, w, file('inline 200', 200));
    expect([ok.status, (ok.data as Report).rows, (ok.data as Report).created]).toEqual([
      200, 200, 1,
    ]);
  });

  it('observe: imported as today, and over.import.inline is counted', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    written.length = 0;
    const res = await importCsv(o.members.admin, o, file('observed 201', 201));
    expect([res.status, (res.data as Report).created]).toEqual([200, 1]);
    expect(await dealCount(o, 'observed 201')).toBe(1);
    expect(written).toContainEqual(
      expect.objectContaining({ tenantId: o.tenantId, metric: 'over.import.inline', value: 1 }),
    );
  });
});

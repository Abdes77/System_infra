// T11FS07: the export operation (docs/design/part-11.md 2.13 to 2.15, 4.6) on a small tenant, with
// entries of 3 rows and pages of 2 through the runner's seams: the file reads back (every gzip
// member, then the tar) with every table, the manifest's counts equal to the database's, no entry
// over its limit and nothing of another tenant; an export cut off inside a slice and resumed writes
// the same bytes; `tenant_gone`, `no_store` and `deletion_running`; `tenants.export`, `lifecycle.exportLink` with
// `not_ready`, the link and its audit row; the expiry 7 days later on an injected clock; a staff
// cancel while it runs removes the upload and the partial file. Every table with a row factory is
// export-full.slow.test.ts.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { lockPeriod, put } from '../../../db/test/documents/support.ts';
import {
  createExportExpiry,
  createExportRunner,
  type ExportPhase,
  exportKeyOf,
} from '../../src/lifecycle/export.ts';
import { EXPORT_RULE } from '../../src/lifecycle/export-columns.ts';
import { cancelOperation, createOperation } from '../../src/lifecycle/operations.ts';
import { createS3OpsStore, opsStore } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import { ADMIN_TEST_HOST, signInStaff, staffApp } from '../../src/testing.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  plantEntry,
  plantInvoice,
  stubStores,
  unique,
} from './delete-support.ts';
import { checkTables, exportedFile, lines, readArchive, runExport } from './export-support.ts';
import { fakeS3, MiB } from './support.ts';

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

afterAll(() => {
  vi.unstubAllEnvs();
});

const ENTRY_ROWS = 3;
const PAGE_ROWS = 2;
const START = new Date('2026-12-22T09:00:00.000Z');
const app = staffApp();

let stores: ReturnType<typeof stubStores>;
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
/** A value only B holds, in its file bytes and a file row. */
const markerOfB = unique('zqmarkerb');
const fileIds: string[] = [];
let objectId = '';

/** Rows of `tenant.files` with bytes that name the tenant. */
async function plantFiles(tenantId: string, n: number, text: string): Promise<string[]> {
  const ids = Array.from({ length: n }, () => newId());
  await inTenant(tenantId, async (q) => {
    for (const id of ids) {
      await q(
        `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
         values ($1::uuid, $2::uuid, 'test', $3, 4, $4)`,
        [tenantId, id, text, Buffer.from(`${text} ${id}`)],
      );
    }
  });
  return ids;
}

/** A stored file of the object store with its row. */
async function plantObject(
  tenantId: string,
  bytes: Buffer,
  status = 'clean',
  detail: string | null = null,
): Promise<string> {
  const id = newId();
  await inTenant(tenantId, (q) =>
    q(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status,
                                       scan_detail)
       values ($1, $2, 'attachment', 'f.bin', 'application/octet-stream', $3, $4, $5)`,
      [tenantId, id, bytes.length, status, detail],
    ),
  );
  await stores.objects.write({
    tenantId,
    fileId: id,
    contentType: 'application/octet-stream',
    bytes: new Uint8Array(bytes),
  });
  return id;
}

/** What an import holds of its plan beside it: both lists name tables and columns of the source. */
const PLAN_LISTS = {
  plan_checks: [{ table: 'people', column: 'Weight', code: 'signs' }],
  plan_settled: [{ table: 'people', column: null, by: newId(), at: '2026-12-22T08:00:00.000Z' }],
};
const plantProject = (tenantId: string, lists: { [K in keyof typeof PLAN_LISTS]: object[] }) =>
  inTenant(tenantId, (q) =>
    q(
      `insert into tenant.intake_projects
         (tenant_id, id, name, owner_user_id, source_kind, plan_checks, plan_settled)
       values ($1, $2, 'Old system', $3, 'files', $4::jsonb, $5::jsonb)`,
      [
        tenantId,
        newId(),
        newId(),
        JSON.stringify(lists.plan_checks),
        JSON.stringify(lists.plan_settled),
      ],
    ),
  );

const runner = (options: Parameters<typeof createExportRunner>[0] = {}) =>
  createExportRunner({ pageRows: PAGE_ROWS, entryRows: ENTRY_ROWS, ...options });

beforeAll(async () => {
  stores = stubStores();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  [a, b] = await Promise.all([newTenant('exa', 'active'), newTenant('exb', 'active')]);
  fileIds.push(...(await plantFiles(a.tenantId, 7, 'bytes of A')));
  await plantProject(a.tenantId, PLAN_LISTS);
  await plantProject(b.tenantId, { plan_checks: [], plan_settled: [{ table: markerOfB }] });
  objectId = await plantObject(a.tenantId, Buffer.from('object of A'));
  await plantFiles(b.tenantId, 2, markerOfB);
  await plantObject(b.tenantId, Buffer.from(markerOfB));
}, 60_000);

describe('the export operation (T11FS07)', () => {
  it('writes every table in entries of at most 3 rows, counts equal to the database, nothing of B', async () => {
    const op = await createOperation(a.tenantId, 'export', { notBefore: START });
    // A budget that ends inside the phases: the export goes on over several runs.
    const ran = await runExport(op.id, {
      runner: runner(),
      start: START,
      budgetMs: 8_000,
      step: 50,
    });
    expect(ran.state).toBe('done');
    expect(ran.runs).toBeGreaterThan(1);
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const bytes = await exportedFile(op.id, store);
    const row = await operationRow(op.id);
    expect(row?.result).toEqual({
      key: exportKeyOf(op),
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      fileName: `tenant-${a.subdomain}.tar.gz`,
      rule: EXPORT_RULE,
    });
    // Several gzip members, read as one stream.
    const writer = row?.cursor.writer as { members: number } | undefined;
    expect(writer?.members).toBeGreaterThan(1);
    const archive = readArchive(bytes);
    const counts = await checkTables(archive, a.tenantId, ENTRY_ROWS);
    expect(counts.files).toBe(7);
    // Fixed by the first slice (the fake clock had moved a little by then).
    const exportedAt = Date.parse(archive.manifest.exportedAt);
    expect(exportedAt).toBeGreaterThanOrEqual(START.getTime());
    expect(exportedAt).toBeLessThan(START.getTime() + 61_000);
    // The bytes of every file are an entry of their own; the lines hold none.
    for (const id of fileIds) {
      expect(archive.entries.get(`files/${id}`)?.toString('utf8')).toBe(`bytes of A ${id}`);
    }
    expect(archive.entries.get(`file_objects/${objectId}`)?.toString('utf8')).toBe('object of A');
    expect(archive.manifest.entries).toMatchObject({ files: 7, file_objects: 1 });
    const fileLines = archive.names
      .filter((n) => n.startsWith('tenant/files/'))
      .flatMap((n) => lines(archive.entries.get(n)));
    expect(fileLines.every((f) => !('bytes' in f))).toBe(true);
    // An import with its plan: the export knows no column of it by name and leaves none out.
    const [project, ...others] = archive.names
      .filter((n) => n.startsWith('tenant/intake_projects/'))
      .flatMap((n) => lines(archive.entries.get(n)));
    expect(others).toEqual([]);
    expect(project).toMatchObject(PLAN_LISTS);
    expect(archive.manifest.counts).toMatchObject({
      'platform.tenants': 1,
      'auth.organization': 1,
    });
    const text = [...archive.entries.values()].map((e) => e.toString('latin1')).join('\n');
    expect(text).toContain(a.tenantId);
    for (const value of [markerOfB, b.tenantId, b.subdomain]) expect(text).not.toContain(value);
    expect(row?.progress).toMatchObject({ phase: 'finish', rows: expect.any(Number) });
  });

  it('holds a posted invoice with its line, its tax row, its stored file and the closed period', async () => {
    const t = await newTenant('exi', 'active');
    const made = await plantInvoice(t.tenantId, 'posted');
    const fileId = await plantObject(t.tenantId, Buffer.from('%PDF of the invoice'));
    await inTenant(t.tenantId, async (query) => {
      const c = { query } as SqlRunner;
      await put(c, 'document_renders', {
        tenant_id: t.tenantId,
        id: newId(),
        type_id: newId(),
        document_id: made.invoice,
        kind: 'pdf',
        file_id: fileId,
        content_type: 'application/pdf',
        bytes: 19,
        sha256: createHash('sha256').update('%PDF of the invoice').digest('hex'),
      });
      await lockPeriod(c, t.tenantId, made.entity, '2026-03-31');
    });
    const op = await createOperation(t.tenantId, 'export', { notBefore: START });
    expect((await runExport(op.id, { runner: runner(), start: START })).state).toBe('done');
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const archive = readArchive(await exportedFile(op.id, store));
    await checkTables(archive, t.tenantId, ENTRY_ROWS);
    const rows = (table: string) =>
      archive.names
        .filter((n) => n.startsWith(`tenant/${table}/`))
        .flatMap((n) => lines(archive.entries.get(n)));
    expect(rows('rt_invoice')).toMatchObject([
      { id: made.invoice, status: 'posted', legal_entity_id: made.entity },
    ]);
    expect(rows('rt_invoice')[0]?.number).toMatch(/^F-/);
    expect(rows('rt_invoice_line')).toMatchObject([{ id: made.line, invoice_id: made.invoice }]);
    expect(rows('rt_invoice_tax')).toMatchObject([{ id: made.tax, invoice_id: made.invoice }]);
    expect(rows('document_renders')).toMatchObject([
      { document_id: made.invoice, file_id: fileId, kind: 'pdf' },
    ]);
    expect(rows('period_locks')).toMatchObject([
      {
        legal_entity_id: made.entity,
        area: 'sales',
        locked_through: expect.stringMatching(/^2026-03-31/),
      },
    ]);
    expect(archive.entries.get(`file_objects/${fileId}`)?.toString('utf8')).toBe(
      '%PDF of the invoice',
    );
    // Nothing of these tables is held back.
    const own = ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax', 'document_renders'];
    for (const table of [...own, 'period_locks']) {
      expect(archive.manifest.leftOut.filter((x) => x.table === `tenant.${table}`)).toEqual([]);
    }
  });

  it('holds the books: accounts, a draft, a posted and a reversed entry with their lines, balances and settings', async () => {
    const t = await newTenant('exl', 'active');
    const states = ['draft', 'posted', 'reversed'] as const;
    const planted = [];
    for (const state of states) planted.push({ state, ...(await plantEntry(t.tenantId, state)) });
    const [first] = planted;
    await inTenant(t.tenantId, (query) =>
      put({ query } as SqlRunner, 'ledger_settings', {
        tenant_id: t.tenantId,
        legal_entity_id: first?.entity ?? '',
        accounts: { bank: first?.bank ?? '' },
      }),
    );
    const op = await createOperation(t.tenantId, 'export', { notBefore: START });
    expect((await runExport(op.id, { runner: runner(), start: START })).state).toBe('done');
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const archive = readArchive(await exportedFile(op.id, store));
    await checkTables(archive, t.tenantId, ENTRY_ROWS);
    const rows = (table: string) =>
      archive.names
        .filter((n) => n.startsWith(`tenant/${table}/`))
        .flatMap((n) => lines(archive.entries.get(n)));
    const own = {
      rt_ledger_account: 9,
      rt_ledger_entry: 3,
      rt_ledger_line: 6,
      ledger_balances: 4,
      ledger_settings: 1,
    };
    for (const [table, n] of Object.entries(own)) {
      expect(rows(table), table).toHaveLength(n);
      expect(rows(table).every((r) => r.tenant_id === t.tenantId)).toBe(true);
      // Nothing of these tables is held back.
      expect(archive.manifest.leftOut.filter((x) => x.table === `tenant.${table}`)).toEqual([]);
    }
    for (const { state, entry, lines: ofEntry, number, bank } of planted) {
      expect(rows('rt_ledger_entry').find((r) => r.id === entry)).toMatchObject({
        status: state,
        number: state === 'draft' ? null : number,
      });
      expect(rows('rt_ledger_line').filter((r) => r.entry_id === entry)).toHaveLength(2);
      expect(rows('rt_ledger_line').find((r) => r.id === ofEntry[0])).toMatchObject({
        account_id: bank,
      });
      expect(rows('rt_ledger_account').some((r) => r.id === bank)).toBe(true);
      const balance = rows('ledger_balances').find((r) => r.account_id === bank);
      expect(balance?.lines).toBe(state === 'draft' ? undefined : 1);
    }
    expect(rows('ledger_settings')).toMatchObject([
      { legal_entity_id: first?.entity, accounts: { bank: first?.bank } },
    ]);
  });

  it('writes the same bytes when slices are cut off after an append and resumed', async () => {
    const through = await createOperation(a.tenantId, 'export', { notBefore: START });
    expect((await runExport(through.id, { runner: runner(), start: START })).state).toBe('done');
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const expected = await exportedFile(through.id, store);

    // Each phase dies once after its second unit's bytes were appended, before the checkpoint.
    const cut = new Set<ExportPhase>();
    const cutRunner = runner({
      afterAppend: (phase, unit) => {
        if (unit === 2 && !cut.has(phase)) {
          cut.add(phase);
          throw new Error(`cut in ${phase}`);
        }
      },
    });
    const resumed = await createOperation(a.tenantId, 'export', { notBefore: START });
    const ran = await runExport(resumed.id, { runner: cutRunner, start: START });
    expect(ran.state).toBe('done');
    expect([...cut].sort()).toEqual(['files', 'tables']);
    expect(ran.runs).toBeGreaterThanOrEqual(3);
    const bytes = await exportedFile(resumed.id, store);
    const x = readArchive(expected);
    const y = readArchive(bytes);
    expect(y.names).toEqual(x.names);
    for (const n of x.names)
      expect(y.entries.get(n)?.toString('utf8'), n).toBe(x.entries.get(n)?.toString('utf8'));
    expect(bytes.equals(expected)).toBe(true);
  });

  it('fails tenant_gone for an unknown tenant, no_store without an ops store, and while a deletion runs', async () => {
    const gone = await createOperation(newId(), 'export', { notBefore: START });
    expect((await runExport(gone.id, { runner: runner(), start: START })).state).toBe('failed');
    expect((await operationRow(gone.id))?.error_code).toBe('tenant_gone');
    const none = await createOperation(b.tenantId, 'export', { notBefore: START });
    const ran = await runExport(none.id, { runner: runner({ store: () => null }), start: START });
    expect(ran.state).toBe('failed');
    expect((await operationRow(none.id))?.error_code).toBe('no_store');

    // A deletion of the tenant that runs (its lease held far ahead, so no tick takes it here):
    // the export fails rather than read a tenant whose rows are going, and none is started.
    const deleting = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
         values ($1, $2, 'delete', 'running', now() + interval '1 day')`,
        [deleting, b.tenantId],
      ),
    );
    try {
      const during = await createOperation(b.tenantId, 'export', { notBefore: START });
      expect((await runExport(during.id, { runner: runner(), start: START })).state).toBe('failed');
      expect((await operationRow(during.id))?.error_code).toBe('deletion_running');
      const owner = await signInStaff('owner');
      const refused = await app.call('tenants.export', { tenantId: b.tenantId }, owner.cookie);
      expect(refused.status).toBe(409);
      expect(refused.data).toMatchObject({ data: { reason: 'deletion_running' } });
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations
              set state = 'cancelled', lease_until = null, finished_at = now() where id = $1`,
          [deleting],
        ),
      );
    }
  });

  it('says in the manifest how many of its files the scanner has not found clean', async () => {
    const c = await newTenant('exc', 'active');
    const plant = (text: string, status?: string, detail?: string) =>
      plantObject(c.tenantId, Buffer.from(text), status, detail);
    await plant('clean');
    const kept = [
      await plant('locked 1', 'failed', 'cannot be scanned'),
      await plant('locked 2', 'failed', 'cannot be scanned'),
      await plant('waiting', 'scanning'),
    ];
    // Without bytes there is no entry, so nothing to warn of.
    const gone = await plant('gone', 'failed');
    await stores.objects.remove({ tenantId: c.tenantId, fileId: gone });
    const op = await createOperation(c.tenantId, 'export', { notBefore: START });
    // Cut off once after files were appended (those read again are counted once) and once after
    // the count was saved (it is read back from the operation's row).
    const died: ExportPhase[] = [];
    const cut = runner({
      afterAppend: (phase) => {
        if ((phase !== 'files' && phase !== 'platform') || died.includes(phase)) return;
        died.push(phase);
        throw new Error('cut off');
      },
    });
    const ran = await runExport(op.id, { runner: cut, start: START, step: 50 });
    expect(ran.state).toBe('done');
    expect(died).toEqual(['files', 'platform']);
    const { entries, manifest } = readArchive(await exportedFile(op.id, opsStore() as never));
    for (const id of kept) expect(entries.has(`file_objects/${id}`)).toBe(true);
    expect(entries.has(`file_objects/${gone}`)).toBe(false);
    expect(manifest.entries.file_objects).toBe(4);
    expect(manifest.notClean).toEqual({ failed: 2, scanning: 1 });
  });

  it('starts an export with tenants.export and hands out its link with lifecycle.exportLink', async () => {
    const owner = await signInStaff('owner');
    const call = (name: string, input: unknown) => app.call(name, input, owner.cookie);
    // A queued export of B: a second one is refused, and its link is not ready.
    const waiting = await createOperation(b.tenantId, 'export', {
      notBefore: new Date(Date.now() + 3_600_000),
    });
    const refused = await call('tenants.export', { tenantId: b.tenantId });
    expect(refused.status).toBe(409);
    expect(refused.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'operation_open' } });
    const early = await call('lifecycle.exportLink', { operationId: waiting.id });
    expect(early.status).toBe(409);
    expect(early.data).toMatchObject({ data: { reason: 'not_ready' } });
    await cancelOperation(waiting.id, 'cancelled');
    const ended = await call('lifecycle.exportLink', { operationId: waiting.id });
    expect(ended.data).toMatchObject({ data: { reason: 'export_failed', fields: ['cancelled'] } });
    expect((await call('lifecycle.exportLink', { operationId: 'x' })).status).toBe(422);
    expect((await call('lifecycle.exportLink', { operationId: newId() })).status).toBe(404);

    // B is small: its export ends inside the request.
    const started = await call('tenants.export', { tenantId: b.tenantId });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    expect(started.data).toEqual({ operationId: expect.any(String) });
    const { operationId } = started.data as { operationId: string };
    expect((await operationRow(operationId))?.state).toBe('done');
    const link = await call('lifecycle.exportLink', { operationId });
    expect(link.status, JSON.stringify(link.data)).toBe(200);
    const answer = link.data as { url: string; expiresAt: string; bytes: number; fileName: string };
    expect(answer.fileName).toBe(`tenant-${b.subdomain}.tar.gz`);
    const minutes = (Date.parse(answer.expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    const got = await app.fetch(new Request(`https://${ADMIN_TEST_HOST}${answer.url}`));
    expect(got.status).toBe(200);
    const body = Buffer.from(await got.arrayBuffer());
    expect(body.length).toBe(answer.bytes);
    expect(readArchive(body).manifest.tenantId).toBe(b.tenantId);
    // Both left their staff audit row on the tenant, naming the operation.
    const audit = await withConn('migrator', 'platform', (c) =>
      c.query<{ action: string; detail: Record<string, unknown> }>(
        `select action, detail from platform.staff_audit
          where staff_id = $1 and target = $2 and action in ('tenants.export', 'lifecycle.exportLink')`,
        [owner.staffId, `tenant:${b.tenantId}`],
      ),
    );
    expect(audit.map((r) => r.action).sort()).toEqual(['lifecycle.exportLink', 'tenants.export']);
    for (const r of audit) expect(r.detail).toMatchObject({ operationId });

    // Seven days after it finished the file is removed, and the link says so.
    const [done] = await withConn('migrator', 'platform', (c) =>
      c.query<{ finished_at: Date; key: string }>(
        `select finished_at, result->>'key' as key from platform.tenant_operations where id = $1`,
        [operationId],
      ),
    );
    const finished = new Date(done?.finished_at ?? 0).getTime();
    expect(finished).toBeGreaterThan(0);
    const expiry = createExportExpiry();
    const at = (ms: number) => ({
      now: new Date(finished + ms),
      left: () => 60_000,
      cursorPrefix: unique('exp'),
      tenantIds: [b.tenantId],
    });
    expect(await expiry(at(6 * 86_400_000))).toEqual({ ran: true, units: 0 });
    expect(existsSync(join(stores.opsDir, String(done?.key)))).toBe(true);
    expect((await call('lifecycle.exportLink', { operationId })).status).toBe(200);
    // A file of another rule, or of a release without one, may hold hashes: no link, though it is there.
    const ruled = (rule: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_operations
              set result = result - 'rule' || jsonb_strip_nulls(jsonb_build_object('rule', $2::int))
            where id = $1::uuid`,
          [operationId, rule],
        ),
      );
    for (const rule of [null, EXPORT_RULE + 1]) {
      await ruled(rule);
      const refused = await call('lifecycle.exportLink', { operationId });
      expect(refused.status).toBe(404);
      expect(refused.data).toMatchObject({ code: 'NOT_FOUND', message: 'export_expired' });
    }
    await ruled(EXPORT_RULE);
    const later = at(7 * 86_400_000 + 60_000);
    expect(await expiry(later)).toEqual({ ran: true, units: 1 });
    expect(existsSync(join(stores.opsDir, String(done?.key)))).toBe(false);
    expect((await operationRow(operationId))?.result).toMatchObject({
      removedAt: later.now.toISOString(),
    });
    const expired = await call('lifecycle.exportLink', { operationId });
    expect(expired.status).toBe(404);
    expect(expired.data).toMatchObject({ code: 'NOT_FOUND', message: 'export_expired' });
    // A second run finds nothing more to remove.
    expect(await expiry(later)).toEqual({ ran: true, units: 0 });
  });

  it('removes the upload and the partial file when staff cancel it while it runs', async () => {
    const c = await newTenant('exc', 'active');
    // An object large enough that a multipart upload has begun when the cancel comes.
    await plantObject(c.tenantId, randomBytes(14 * MiB));
    const s3 = fakeS3();
    const store = createS3OpsStore({ bucket: 'ops-test', client: s3 });
    const op = await createOperation(c.tenantId, 'export', { notBefore: START });
    const cancelling = runner({
      store: () => store,
      afterAppend: async (phase) => {
        if (phase === 'files' && s3.uploads.size > 0) await cancelOperation(op.id, 'cancelled');
      },
    });
    const ran = await runExport(op.id, { runner: cancelling, start: START });
    expect(ran.state).toBe('cancelled');
    expect(s3.commands.some((x) => x.name === 'CreateMultipartUploadCommand')).toBe(true);
    expect(s3.commands.some((x) => x.name === 'AbortMultipartUploadCommand')).toBe(true);
    expect(s3.uploads.size).toBe(0);
    const key = exportKeyOf(op);
    expect([...s3.objects.keys()].filter((k) => k.startsWith(key))).toEqual([]);
    // The cleanup cleared the lease it owed: nothing is left for a later tick.
    const [row] = await withConn('migrator', 'platform', (q) =>
      q.query<{ lease_until: Date | null }>(
        'select lease_until from platform.tenant_operations where id = $1',
        [op.id],
      ),
    );
    expect(row?.lease_until).toBeNull();
    // A tick of a later time has nothing of it to run.
    expect(
      await runOperationInline(op.id, 5_000, { seams: { runners: { export: cancelling } } }),
    ).toBe('cancelled');
  });

  it('keeps no row key of the tenant in the cursor of an export cancelled inside a table', async () => {
    const op = await createOperation(a.tenantId, 'export', { notBefore: START });
    let kept: unknown = null;
    const cancelling = runner({
      afterAppend: async (phase, _unit, id) => {
        if (phase !== 'tables' || kept !== null) return;
        // Once a checkpoint kept a keyset position inside a table, staff cancel.
        const after = (await operationRow(id))?.cursor.after;
        if (Array.isArray(after) && after.length > 0) {
          kept = after;
          await cancelOperation(id, 'cancelled');
        }
      },
    });
    const ran = await runExport(op.id, { runner: cancelling, start: START });
    expect(ran.state).toBe('cancelled');
    expect(kept, 'a position inside a table was kept while it ran').not.toBeNull();
    const row = await operationRow(op.id);
    expect(row?.cursor).not.toHaveProperty('after');
    expect(row?.cursor.phase).toBe('tables');
  });
});

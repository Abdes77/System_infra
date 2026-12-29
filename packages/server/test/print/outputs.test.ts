// The job `print.render` and the outputs (step T10AS05; design part 10, 2.13, 2.19, 2.20 and 4.2
// "Jobs"), run through `registerServerJobs()` and `runJobsUntilIdle`. A queued output becomes
// `done` with its file (the object and a clean `file_objects` row of kind `print_output` named
// `<file id>.pdf`), the audit `print.rendered` and the event `print.rendered`; a second run of a
// done row changes nothing; a removed member fails at once with `print_member_missing` and
// nothing is rendered; `renderer_failed` is tried again and the row is `failed` on the last
// attempt; `renderer_refused` fails at once; another person's row is never touched; the
// payload's logo is inlined and another tenant's logo id is ignored.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { enqueueJob, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { PdfRendererError, readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { PRINT_RENDER_JOB } from '../../src/jobs/print-render.ts';
import {
  claimOutput,
  createOutput,
  failOutput,
  finishOutput,
  type OutputRow,
  readOutput,
} from '../../src/print/index.ts';
import { png } from '../branding/images.ts';
import { AMOUNT, DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  inTenant,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A seam of the renderer: `fail`, when set, is thrown in place of a render. */
const renderer = vi.hoisted(() => ({ fail: null as null | (() => Error), calls: 0 }));

vi.mock('../../src/adapters/pdf.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/pdf.ts')>();
  return {
    ...real,
    renderPdf: async (...args: Parameters<typeof real.renderPdf>) => {
      renderer.calls += 1;
      if (renderer.fail) throw renderer.fail();
      return real.renderPdf(...args);
    },
  };
});

const SHEET = newId();
const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    header: [printBlock('print.image', { source: { kind: 'logo' } })],
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: AMOUNT }),
    ],
    footer: [],
  },
);

const DEAL_NAME = `Output deal ${newId().slice(-8)}`;
const AMOUNT_TEXT = '4,242.42';
const seedActor = { userId: null, staffId: null, requestId: 'print-outputs-seed' };

let ws: PrintWorkspace;
/** Another tenant with a logo of its own. */
let other: PrintWorkspace;
let deal: RecordRow;
let logo: Buffer;
let logoId: string;
let otherLogoId: string;
let objects: string;
let pdfDir: string;

const stubEnv = () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', 'eicar');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FAKE_PDF_DIR', pdfDir);
  vi.stubEnv('PDF_RENDERER_URL', '');
};

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const renders = (ran: RanJob[]) =>
  ran.filter((r) => r.job === PRINT_RENDER_JOB).map((r) => r.outcome);

/** A change of the test (system actor) whose effect is `apply`. */
const inChange = <T>(apply: (tx: TenantWriteTx) => Promise<T>) =>
  commitChange(ws.db, {
    actor: seedActor,
    action: 'print.test',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'print.test', payload: {} }],
  });

/** An output asked for by `userId`, queued with the job, as the procedure `print.render` will. */
async function request(userId: string, logoFileId?: string): Promise<string> {
  const row = await inChange(async (tx) => {
    const created = await createOutput(tx, {
      userId,
      pageId: SHEET,
      typeId: DEAL,
      recordId: deal.id,
      lang: 'en',
      permVersion: 1,
    });
    await enqueueJob(tx, PRINT_RENDER_JOB, {
      outputId: created.id,
      ...(logoFileId ? { logoFileId } : {}),
    });
    return created;
  });
  return row.id;
}

/** Queues the job for `outputId` again (a fresh event). */
const renderAgain = (outputId: string) =>
  inChange((tx) => enqueueJob(tx, PRINT_RENDER_JOB, { outputId }));

const rowOf = async (id: string): Promise<OutputRow> => {
  const row = await readOutput(ws.db, id);
  if (!row) throw new Error('no output row');
  return row;
};

const fileRowOf = async (fileId: string) =>
  (
    await inTenant<Record<string, unknown>>(
      ws.tenantId,
      `select kind, name, content_type, size::int as size, sha256, status,
              uploaded_by::text as uploaded_by, deleted_at
         from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, fileId],
    )
  )[0] ?? null;

const auditOf = (outputId: string, action: string) =>
  inTenant<{ detail: unknown }>(
    ws.tenantId,
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = $2 and object_kind = 'print_output'
        and object_id = $3`,
    [ws.tenantId, action, outputId],
  );

const eventsOf = (outputId: string, topic: string) =>
  inTenant<{ payload: unknown }>(
    ws.tenantId,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = $2 and payload->>'outputId' = $3`,
    [ws.tenantId, topic, outputId],
  );

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-outputs-objects-'));
  pdfDir = mkdtempSync(join(tmpdir(), 'erp-outputs-pdf-'));
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace([pageWithRoot(SHEET, 'x_outputs_sheet', sheet, 'Outputs sheet')]);
  other = await printWorkspace();
  const admin = ws.members.admin.userId;
  const as = await accessOf(ws, admin);
  deal = await as.store.create(DEAL, {
    values: { [NAME]: DEAL_NAME, [STAGE]: 'lead', [AMOUNT]: { amount: 424242, currency: 'EUR' } },
  });
  logo = png(3, 3);
  logoId = await storeFile(ws.db, seedActor, {
    kind: 'logo',
    contentType: 'image/png',
    bytes: logo,
  });
  otherLogoId = await storeFile(other.db, seedActor, {
    kind: 'logo',
    contentType: 'image/png',
    bytes: png(5, 5),
  });
  // The jobs of the setup (the records' events) run before the cases count runs.
  await run();
}, 240_000);

beforeEach(() => {
  stubEnv();
  renderer.fail = null;
  renderer.calls = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  renderer.fail = null;
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [
      [ws.tenantId, other.tenantId],
    ]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [
      [ws.tenantId, other.tenantId],
    ]);
  });
  resetJobs();
}, 30_000);

describe('the registration', () => {
  it('puts print.render on queue pdf with print.templates, and print.outputs.cleanup on bulk with core every 86,400 s', () => {
    expect(jobByName('print.render')).toMatchObject({ queue: 'pdf', feature: 'print.templates' });
    expect(jobByName('print.outputs.cleanup')).toMatchObject({ queue: 'bulk', feature: 'core' });
    const schedule = registeredSchedules().find((s) => s.name === 'print.outputs.cleanup');
    expect(schedule).toMatchObject({ everySeconds: 86400 });
    expect(schedule?.job.name).toBe('print.outputs.cleanup');
  });
});

describe('print.render: queued to done', () => {
  it('makes the file as the person who asked, with its file row, the audit and the event', async () => {
    const limited = ws.members.limited.userId;
    const before = readFakePdfs().length;
    const id = await request(limited);
    expect((await rowOf(id)).state).toBe('queued');
    expect(renders(await run())).toEqual(['done']);

    const row = await rowOf(id);
    expect(row).toMatchObject({ state: 'done', error: null, userId: limited });
    expect(row.fileId).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.startedAt).not.toBeNull();
    expect(row.finishedAt).not.toBeNull();
    expect(new Date(row.expiresAt).getTime() - new Date(row.createdAt).getTime()).toBe(
      7 * 86_400_000,
    );
    const fileId = row.fileId as string;
    const bytes = await objectStore()?.read({ tenantId: ws.tenantId, fileId });
    expect(bytes).toBeTruthy();
    const pdf = bytes as Uint8Array;
    expect(Buffer.from(pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    expect(row.size).toBe(pdf.byteLength);
    expect(await fileRowOf(fileId)).toEqual({
      kind: 'print_output',
      name: `${fileId}.pdf`,
      content_type: 'application/pdf',
      size: pdf.byteLength,
      sha256: createHash('sha256').update(pdf).digest('hex'),
      status: 'clean',
      uploaded_by: limited,
      deleted_at: null,
    });
    expect((await auditOf(id, 'print.rendered')).map((r) => r.detail)).toEqual([
      { outputId: id, bytes: pdf.byteLength },
    ]);
    expect((await eventsOf(id, 'print.rendered')).map((r) => r.payload)).toEqual([
      { outputId: id },
    ]);
    // The person's view: the name, not the amount their role hides.
    const made = readFakePdfs().slice(before);
    expect(made).toHaveLength(1);
    expect(made[0]?.html).toContain(DEAL_NAME);
    expect(made[0]?.html).not.toContain(AMOUNT_TEXT);
  });

  it('changes nothing in a second run of a done row', async () => {
    const id = await request(ws.members.admin.userId);
    expect(renders(await run())).toEqual(['done']);
    const done = await rowOf(id);
    const pdfs = readFakePdfs().length;
    await renderAgain(id);
    expect(renders(await run())).toEqual(['done']);
    expect(await rowOf(id)).toEqual(done);
    expect(readFakePdfs()).toHaveLength(pdfs);
    expect(await auditOf(id, 'print.rendered')).toHaveLength(1);
    expect(await auditOf(id, 'print.render_started')).toHaveLength(1);
  });

  it('fails at once with print_member_missing for a member removed meanwhile, rendering nothing', async () => {
    const mover = ws.mover.userId;
    const id = await request(mover);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        mover,
      ]),
    );
    expect(renders(await run())).toEqual(['done']);
    const row = await rowOf(id);
    expect(row).toMatchObject({ state: 'failed', error: 'print_member_missing' });
    expect(row.finishedAt).not.toBeNull();
    expect(renderer.calls).toBe(0);
    expect(await fileRowOf(row.fileId as string)).toBeNull();
    expect(await auditOf(id, 'print.render_failed')).toHaveLength(1);
  });

  it('tries renderer_failed again and fails the row with it on the last attempt', async () => {
    const id = await request(ws.members.admin.userId);
    const states: string[] = [];
    renderer.fail = () => {
      // Read while the job runs: the row stays `running` until the last attempt.
      void readOutput(ws.db, id).then((r) => states.push(r?.state ?? 'none'));
      return new PdfRendererError('renderer_failed', 'the renderer answered 503');
    };
    // pdf: three attempts.
    expect(renders(await run())).toEqual(['failed', 'failed', 'failed']);
    expect(renderer.calls).toBe(3);
    const row = await rowOf(id);
    expect(row).toMatchObject({ state: 'failed', error: 'renderer_failed' });
    expect(states).toEqual(['running', 'running', 'running']);
    // One claim per attempt, under one file id.
    expect(await auditOf(id, 'print.render_started')).toHaveLength(3);
    expect(await auditOf(id, 'print.rendered')).toHaveLength(0);
  });

  it('fails the row at once with renderer_refused and ends without throwing', async () => {
    const id = await request(ws.members.admin.userId);
    renderer.fail = () => new PdfRendererError('renderer_refused', 'the renderer answered 400');
    expect(renders(await run())).toEqual(['done']);
    expect(renderer.calls).toBe(1);
    expect(await rowOf(id)).toMatchObject({ state: 'failed', error: 'renderer_refused' });
  });
});

describe('print.render: one person, one row', () => {
  it("never touches another person's row: the job of one output leaves the other queued", async () => {
    const mine = await inChange((tx) =>
      createOutput(tx, {
        userId: ws.members.sales.userId,
        pageId: SHEET,
        typeId: DEAL,
        recordId: deal.id,
        lang: 'en',
        permVersion: 1,
      }),
    );
    const id = await request(ws.members.admin.userId);
    expect(renders(await run())).toEqual(['done']);
    expect((await rowOf(id)).state).toBe('done');
    expect(await rowOf(mine.id)).toEqual(mine);
  });

  it("claims, finishes and fails only the person's own row", async () => {
    const owner = ws.members.sales.userId;
    const stranger = ws.members.viewer.userId;
    const row = await inChange((tx) =>
      createOutput(tx, {
        userId: owner,
        pageId: SHEET,
        typeId: DEAL,
        recordId: deal.id,
        lang: 'en',
        permVersion: 1,
      }),
    );
    const file = {
      fileId: newId(),
      name: 'x.pdf',
      contentType: 'application/pdf',
      size: 1,
      sha256: 'a'.repeat(64),
    };
    expect(await inChange((tx) => claimOutput(tx, { outputId: row.id, userId: stranger }))).toBe(
      null,
    );
    expect(
      await inChange((tx) => failOutput(tx, { outputId: row.id, userId: stranger, code: 'x' })),
    ).toBe(null);
    expect(
      await inChange((tx) => finishOutput(tx, { outputId: row.id, userId: stranger, file })),
    ).toBe(null);
    expect(await rowOf(row.id)).toEqual(row);
    expect(await readOutput(ws.db, row.id, stranger)).toBeNull();
    expect(await readOutput(other.db, row.id)).toBeNull();
    expect(await fileRowOf(file.fileId)).toBeNull();
  });
});

describe('print.render: the logo', () => {
  const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

  it("inlines the payload's logo and ignores another tenant's logo id", async () => {
    const before = readFakePdfs().length;
    await request(ws.members.admin.userId, logoId);
    expect(renders(await run())).toEqual(['done']);
    const withLogo = readFakePdfs().slice(before);
    expect(withLogo).toHaveLength(1);
    expect(withLogo[0]?.headerHtml ?? '').toContain(`data:image/png;base64,${b64(logo)}`);

    const id = await request(ws.members.admin.userId, otherLogoId);
    expect(renders(await run())).toEqual(['done']);
    expect((await rowOf(id)).state).toBe('done');
    const foreign = readFakePdfs().slice(before + 1);
    expect(foreign).toHaveLength(1);
    const text = JSON.stringify(foreign[0]);
    expect(text).not.toContain('data:image/');
    expect(text).toContain(DEAL_NAME);
  });
});

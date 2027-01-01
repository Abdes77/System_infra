// A stored file of a posted document that is lost for good (track T15D, step S5b): a deletion that meets one
// looks through all of them and says how many are missing and altered; `tenants.delete` with
// `acceptLostFiles` lets that one request go on without that many, and says so. Asked through the staff API: what the
// bundle, the certificate and the audit row then hold; that the word is on record before anything runs, in
// the request and in the tick; what it never covers (a storage that does not answer or is not set up, documents
// that keep changing); and that no later request uses it, a new one as little as one that takes the waiting
// deletion over. That the deletion stops without it is in documents.test.ts.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { S3Client } from '@aws-sdk/client-s3';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { rowCounts } from '../../../db/test/lifecycle/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import '../../src/index.ts';
import { staffAudit } from '../../src/audit.ts';
import { createDeleteRunner, type DeleteRunnerOptions } from '../../src/lifecycle/delete.ts';
import {
  type DocumentsCursor,
  keepDocuments,
  newDocuments,
} from '../../src/lifecycle/documents.ts';
import { createOperation, type LostFilesAccepted } from '../../src/lifecycle/operations.ts';
import { type OpsStore, opsStore } from '../../src/lifecycle/ops-store.ts';
import { tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  plantDocument,
  plantDocumentFile,
  platformCount,
  quietly,
  registered,
  runToEnd,
  stubStores,
} from './delete-support.ts';
import { untar } from './export-support.ts';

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

/**
 * The object store of this file: there, not set up, without an answer to a read, or behind something that
 * answers every read with a 404 of its own, which has no body.
 */
const files = vi.hoisted(() => ({
  is: 'there' as 'there' | 'none' | 'away' | 'bare 404',
  /** The address that answers 404. */
  at: '',
}));
vi.mock('@erp/server/adapters', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/server/adapters')>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (files.is === 'none' || !store) return null;
      if (files.is === 'there') return store;
      return new Proxy(store, {
        get(target, name, self) {
          if (name !== 'read') return Reflect.get(target, name, self);
          if (files.is === 'bare 404') {
            const client = new S3Client({
              region: 'eu-central-1',
              endpoint: files.at,
              forcePathStyle: true,
              credentials: { accessKeyId: 'k', secretAccessKey: 's' },
            });
            const s3 = real.createS3ObjectStore({ bucket: 'b', client });
            return s3.read.bind(s3);
          }
          return async () => {
            throw new Error('the object store does not answer');
          };
        },
      });
    },
  };
});
afterEach(() => {
  files.is = 'there';
});

let stores: ReturnType<typeof stubStores>;
const nothing = createServer((_req, res) => void res.writeHead(404).end());
beforeAll(async () => {
  stores = stubStores();
  await new Promise<void>((resolve) => nothing.listen(0, '127.0.0.1', resolve));
  files.at = `http://127.0.0.1:${(nothing.address() as AddressInfo).port}`;
});
afterAll(() => void nothing.close());

const OWNER = newId();
const REASON = 'The old bucket was emptied in 2024; no copy of these files exists.';
const session = { staffId: OWNER, roleKey: 'owner', secondFactor: true } as const;
const app = adminTestApp({ session, rolePermissions: tableRolePermissions() });

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

type Tenant = { tenantId: string; subdomain: string };
const plantFile = (tenantId: string, document: string, text: string) =>
  plantDocumentFile(stores, tenantId, document, 'pdf', text);

/** A closed tenant with one posted document whose file is gone. */
async function withoutFile(): Promise<Tenant & { gone: string }> {
  const t = await newTenant('dll');
  const gone = await plantDocument(t.tenantId, '2026-03-02T00:00:00Z');
  rmSync((await plantFile(t.tenantId, gone, '%PDF gone')).path);
  return { ...t, gone };
}

const request = (t: Tenant, posted: number, reason?: string, lost = 1) =>
  app.call('tenants.delete', {
    tenantId: t.tenantId,
    confirmSubdomain: t.subdomain,
    confirmPostedDocuments: posted,
    ...(reason === undefined ? {} : { acceptLostFiles: { reason, files: lost } }),
  });
const ask = (...of: Parameters<typeof request>) => quietly(() => request(...of));
const refusal = (res: { status: number; data: unknown }) => {
  expect(res.status, JSON.stringify(res.data)).toBe(409);
  return (res.data as { data: { reason: string; fields: string[] } }).data;
};

const runnerOf = (options: DeleteRunnerOptions = {}) =>
  createDeleteRunner({ onlyTables: ['file_objects'], cancelSubscriptions: false, ...options });
let runs = 0;
/** The tick, later: runs the deletion to its end, or as often as `maxRuns` says. */
const go = (
  id: string,
  options: DeleteRunnerOptions = {},
  more: Pick<Parameters<typeof runToEnd>[1], 'maxRuns' | 'budgetMs' | 'step' | 'between'> = {},
) => {
  runs += 1;
  const base = new Date(Date.now() + runs * 3_600_000);
  return quietly(() => runToEnd(id, { runner: runnerOf(options), base, ...more }));
};
/** The operation of an accepted request, at its end when the request did not get there. */
async function done(res: { status: number; data: unknown }): Promise<string> {
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const { operationId, deleted } = res.data as { operationId: string; deleted: boolean };
  if (!deleted) expect((await go(operationId)).state).toBe('done');
  return operationId;
}

/** No storage for the tail of the audit log: the deletion ends right after the objects went. */
async function failedPastLine(
  tenantId: string,
  word: Parameters<typeof createOperation>[2],
): Promise<string> {
  const { id } = await createOperation(tenantId, 'delete', word);
  const stop = await go(id, {
    afterPhase: (next) => {
      if (next === 'purge') vi.stubEnv('APP_ENV', 'production');
    },
  });
  vi.stubEnv('APP_ENV', 'test');
  expect(stop.state).toBe('failed');
  return id;
}

/** What the bundles of the deletion hold (of its last pass), by name. */
async function bundled(tenantId: string, id: string, pass = ''): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const f of await registered(tenantId)) {
    if (f.kind !== 'documentfiles' || !f.object_key.endsWith(`-${id}${pass}.tar.gz`)) continue;
    const bytes = await (opsStore() as OpsStore).read(f.object_key);
    const entries = untar(gunzipSync(bytes as Uint8Array));
    expect(Number(f.rows)).toBe(entries.length);
    for (const [name, data] of entries) out.set(name, data.toString('utf8'));
  }
  return out;
}

const COUNTED = ['rt_invoice', 'rt_invoice_line', 'document_renders', 'file_objects'];
/** Nothing of the tenant was removed by the deletion. */
async function expectWhole(tenantId: string, id: string, before: Record<string, number>) {
  expect((await operationRow(id))?.cursor.removalStartedAt ?? null).toBeNull();
  expect(await rowCounts('tenant', tenantId, COUNTED)).toEqual(before);
  expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
}

type Row = { action: string; detail: Record<string, unknown> };
const auditOf = (tenantId: string) =>
  sql<Row>(
    `select action, detail from platform.staff_audit
      where target = $1 and action in ('tenants.delete', 'lifecycle.delete') order by at, id`,
    [`tenant:${tenantId}`],
  );
type Retained = { key: string; rows: number; bytes: number; sha256: string; lost?: number };
async function certified(tenantId: string): Promise<Retained[]> {
  const res = await app.call('lifecycle.certificate', { tenantId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { retained: Retained[] }).retained;
}

describe('a deletion that staff ask for with a reason to give up lost files', () => {
  it('is refused without one; with it a missing file is noted, an altered one kept with a note, and both are counted', async () => {
    const t = await newTenant('dla');
    const whole = await plantDocument(t.tenantId, '2026-03-02T00:00:00Z');
    const gone = await plantDocument(t.tenantId, '2026-03-05T00:00:00Z');
    const changed = await plantDocument(t.tenantId, '2026-04-02T00:00:00Z');
    await plantFile(t.tenantId, whole, '%PDF whole');
    rmSync((await plantFile(t.tenantId, gone, '%PDF gone')).path);
    writeFileSync((await plantFile(t.tenantId, changed, '%PDF as it was')).path, '%PDF other');
    const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;

    const refused = refusal(await ask(t, 3));
    expect(refused.reason).toBe('document_file_missing');
    expect(refused.fields.slice(1)).toEqual(['1', '1', '3']);
    await expectWhole(t.tenantId, refused.fields[0] as string, before);
    expect(await auditOf(t.tenantId)).toEqual([]);

    const said: unknown[][] = [];
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...line) => void said.push(line)),
    );
    let id: string;
    try {
      files.is = 'away';
      const res = await request(t, 3, `  ${REASON} `, 2);
      expect(res.data).toMatchObject({ deleted: false });
      expect(said.length).toBeGreaterThan(0);
      files.is = 'there';
      id = await done(res);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    // Its reason is for the record: no log line has it, nor what staff see of the operation.
    expect(JSON.stringify(said)).not.toContain('emptied in 2024');
    const row = await operationRow(id);
    expect(JSON.stringify([row?.progress, row?.result])).not.toContain('emptied in 2024');
    // The one pass was enough: what was given up counts as written.
    expect(row?.progress).toMatchObject({
      documentsKept: 3,
      documentFilesKept: 1,
      documentFilesLost: 2,
    });
    expect(row?.progress).not.toHaveProperty('documentsPass');

    const entries = await bundled(t.tenantId, id);
    expect([...entries.keys()].sort()).toEqual(
      [
        `${whole}/pdf.pdf`,
        `${gone}/pdf.missing.json`,
        `${changed}/pdf.pdf`,
        `${changed}/pdf.altered.json`,
      ].sort(),
    );
    expect(entries.get(`${whole}/pdf.pdf`)).toBe('%PDF whole');
    expect(entries.get(`${changed}/pdf.pdf`)).toBe('%PDF other');
    expect(JSON.parse(entries.get(`${gone}/pdf.missing.json`) as string)).toEqual({
      entry: `${gone}/pdf.pdf`,
      contentType: 'application/pdf',
      expected: { bytes: 9, sha256: sha('%PDF gone') },
      reason: REASON,
    });
    expect(JSON.parse(entries.get(`${changed}/pdf.altered.json`) as string)).toEqual({
      entry: `${changed}/pdf.pdf`,
      contentType: 'application/pdf',
      expected: { bytes: 14, sha256: sha('%PDF as it was') },
      found: { bytes: 10, sha256: sha('%PDF other') },
      reason: REASON,
    });

    // One lost in the bundle of each month, in the certificate and in its copy outside the databases.
    const lostIn = (retained: Retained[]) =>
      retained
        .filter((f) => f.lost !== undefined)
        .map((f) => [f.key.split('/').slice(2).join('/'), f.lost])
        .sort();
    const expected = ['03', '04'].map((m) => [
      `documentfiles/2026-${m}-rt_invoice-deletion-${id}.tar.gz`,
      1,
    ]);
    expect(lostIn(await certified(t.tenantId))).toEqual(expected);
    const listed = join(stores.opsDir, 'deletions', t.tenantId, `${id}.json.gz`);
    const entry = JSON.parse(gunzipSync(readFileSync(listed)).toString('utf8'));
    expect(lostIn(entry.retained)).toEqual(expected);

    const [asked, deleted, ...more] = await auditOf(t.tenantId);
    expect(more).toEqual([]);
    expect(asked).toMatchObject({
      action: 'tenants.delete',
      detail: {
        operationId: id,
        postedDocuments: 3,
        acceptLostFiles: { reason: REASON, files: 2 },
      },
    });
    expect(deleted).toMatchObject({
      action: 'lifecycle.delete',
      detail: { operationId: id, documentFilesLost: 2 },
    });
  }, 60_000);

  it('a reason that is missing, empty, too short or too long is refused, and nothing is asked for', async () => {
    const t = await withoutFile();
    const operations = () =>
      platformCount('platform.tenant_operations where tenant_id = $1::uuid', t.tenantId);
    for (const accept of [{}, ...['', '123456789', ' '.repeat(12), 'r'.repeat(501)]]) {
      const res = await app.call('tenants.delete', {
        tenantId: t.tenantId,
        confirmSubdomain: t.subdomain,
        confirmPostedDocuments: 1,
        acceptLostFiles: typeof accept === 'string' ? { reason: accept, files: 1 } : accept,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(400);
    }
    // Nor one that does not say for how many files.
    for (const lost of [undefined, 0, -1, 1.5]) {
      const res = await app.call('tenants.delete', {
        tenantId: t.tenantId,
        confirmSubdomain: t.subdomain,
        confirmPostedDocuments: 1,
        acceptLostFiles: { reason: REASON, files: lost },
      });
      expect(res.status, JSON.stringify(res.data)).toBe(400);
    }
    expect(await operations()).toBe(0);
    expect(await auditOf(t.tenantId)).toEqual([]);
    // Characters the database cannot hold stop neither the request nor its audit row.
    const id = await done(await ask(t, 1, 'a r\u0000eason \ud800'));
    expect((await auditOf(t.tenantId))[0]?.detail.acceptLostFiles).toEqual({
      reason: 'a r\ufffdeason \ufffd',
      files: 1,
    });
    expect((await bundled(t.tenantId, id)).has(`${t.gone}/pdf.missing.json`)).toBe(true);
  }, 60_000);

  it('is on record before it runs: without its audit row nothing is asked for, and in the tick it stands', async () => {
    const t = await withoutFile();
    // The row fails, or is written and what comes after it in the same transaction fails.
    for (const written of [false, true]) {
      const unaudited = adminTestApp({
        session,
        rolePermissions: tableRolePermissions(),
        audit: async (...entry) => {
          if (written) await staffAudit(...entry);
          throw new Error('no audit row');
        },
      });
      const res = await quietly(() =>
        unaudited.call('tenants.delete', {
          tenantId: t.tenantId,
          confirmSubdomain: t.subdomain,
          confirmPostedDocuments: 1,
          acceptLostFiles: { reason: REASON, files: 1 },
        }),
      );
      expect(res.status).toBe(500);
      expect(
        await platformCount('platform.tenant_operations where tenant_id = $1::uuid', t.tenantId),
      ).toBe(0);
      expect(await auditOf(t.tenantId)).toEqual([]);
    }

    // The storage does not answer while the request runs, so the deletion is left to the tick.
    files.is = 'away';
    const asked = await ask(t, 1, REASON);
    expect(asked.data).toMatchObject({ deleted: false });
    const { operationId: id } = asked.data as { operationId: string };
    expect(await auditOf(t.tenantId)).toEqual([
      {
        action: 'tenants.delete',
        detail: expect.objectContaining({
          operationId: id,
          acceptLostFiles: { reason: REASON, files: 1 },
        }),
      },
    ]);
    expect((await bundled(t.tenantId, id)).size).toBe(0);
    files.is = 'there';
    expect((await go(id)).state).toBe('done');
    expect([...(await bundled(t.tenantId, id)).keys()]).toEqual([`${t.gone}/pdf.missing.json`]);
  }, 60_000);

  it('later deletions after one that failed past its line say that the first had given files up, and give up none it has kept', async () => {
    const t = await withoutFile();
    const whole = await plantDocument(t.tenantId, '2026-03-03T00:00:00Z');
    await plantFile(t.tenantId, whole, '%PDF whole');
    // Each with the reason again, as the runbook has staff do it after a failure.
    const word = {
      requestedBy: OWNER,
      acceptLostFiles: { reason: REASON, files: 1, by: OWNER },
    };
    const first = await failedPastLine(t.tenantId, word);
    const second = await failedPastLine(t.tenantId, word);
    const third = (await createOperation(t.tenantId, 'delete', word)).id;
    expect((await go(third)).state).toBe('done');
    for (const [id, before] of [
      [second, first],
      [third, second],
    ] as const) {
      const entries = await bundled(t.tenantId, id);
      expect([...entries.keys()]).toEqual([
        `${t.gone}/pdf.earlier.json`,
        `${whole}/pdf.earlier.json`,
      ]);
      for (const text of entries.values()) {
        expect(JSON.parse(text)).toMatchObject({ operation: before, lost: 1 });
      }
    }
    expect((await certified(t.tenantId)).filter((f) => f.lost).map((f) => f.key)).toEqual([
      expect.stringContaining(first),
    ]);
  }, 60_000);

  it('counts a lost file once in the part that has it, also when that part ends by its size', async () => {
    const t = await withoutFile();
    const whole = await plantDocument(t.tenantId, '2026-03-03T00:00:00Z');
    await plantFile(t.tenantId, whole, '%PDF whole');
    const { id } = await createOperation(t.tenantId, 'delete', {
      requestedBy: OWNER,
      acceptLostFiles: { reason: REASON, files: 1, by: OWNER },
    });
    expect((await go(id, { documents: { page: 1, fileBytes: 1 } })).state).toBe('done');
    expect((await operationRow(id))?.progress).toMatchObject({
      documentFilesKept: 1,
      documentFilesLost: 1,
    });
    const bundles = (await certified(t.tenantId)).filter((f) => f.key.includes('documentfiles'));
    expect(bundles.map((f) => f.lost)).toEqual([1, undefined]);
  }, 60_000);

  it('a file that comes after the documents were written is not taken for the lost one: all is written anew', async () => {
    const t = await withoutFile();
    const { id } = await createOperation(t.tenantId, 'delete', {
      requestedBy: OWNER,
      acceptLostFiles: { reason: REASON, files: 1, by: OWNER },
    });
    let late = true;
    const { state } = await go(id, {
      afterLine: async () => {
        if (late) await plantDocumentFile(stores, t.tenantId, t.gone, 'einvoice', '<Late/>');
        late = false;
      },
    });
    expect(state).toBe('done');
    expect([...(await bundled(t.tenantId, id, '-pass2')).keys()]).toEqual([
      `${t.gone}/einvoice.xml`,
      `${t.gone}/pdf.missing.json`,
    ]);
  }, 60_000);
});

describe('how many files are lost', () => {
  /** Seven files of six documents in two months: two missing, one altered. */
  async function several() {
    const t = await newTenant('dls');
    const paths: string[] = [];
    const ids: string[] = [];
    for (const [i, day] of ['03-02', '03-03', '03-04', '04-01', '04-02', '04-03'].entries()) {
      const id = await plantDocument(t.tenantId, `2026-${day}T00:00:00Z`);
      ids.push(id);
      paths.push((await plantFile(t.tenantId, id, `%PDF number ${i}`)).path);
    }
    await plantDocumentFile(stores, t.tenantId, ids[5] as string, 'einvoice', '<Invoice/>');
    const [, second = '', third = '', , fifth = '', sixth = ''] = paths;
    rmSync(second);
    rmSync(fifth);
    writeFileSync(third, '%PDF other');
    const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;
    return { ...t, ids, paths, second, sixth, before };
  }

  it('staff hear all of them at once, and no more is given up than the number they repeat', async () => {
    const t = await several();
    /** Refused, nothing given up or removed; the operation's progress has the numbers of the answer. */
    const stopped = async (res: Awaited<ReturnType<typeof ask>>, found: number[]) => {
      const { reason, fields } = refusal(res);
      expect([reason, ...fields.slice(1)]).toEqual(['document_file_missing', ...found.map(String)]);
      const id = fields[0] as string;
      await expectWhole(t.tenantId, id, t.before);
      const [missing, altered, inAll] = found;
      const progress = (await operationRow(id))?.progress;
      expect(progress).toMatchObject({
        documentFilesMissing: missing,
        documentFilesAltered: altered,
        documentFilesInAll: inAll,
      });
      expect(progress).not.toHaveProperty('documentFilesLookedAt');
      return progress;
    };
    const progress = await stopped(await ask(t, 6), [2, 1, 7]);
    expect(progress?.documentIds).toEqual([t.ids[1], t.ids[2], t.ids[4]]);
    await stopped(await ask(t, 6, REASON, 2), [2, 1, 7]);
    // One more was lost since staff were told of three.
    rmSync(t.sixth);
    await stopped(await ask(t, 6, REASON, 3), [3, 1, 7]);
    // One is put back: fewer than they gave up.
    writeFileSync(t.second, '%PDF number 1');
    const id = await done(await ask(t, 6, REASON, 4));
    expect((await operationRow(id))?.progress).toMatchObject({
      documentFilesKept: 4,
      documentFilesLost: 3,
    });
    expect(
      (await auditOf(t.tenantId))
        .filter((a) => a.action === 'tenants.delete')
        .map((a) => a.detail.acceptLostFiles),
    ).toEqual([2, 3, 4].map((n) => ({ reason: REASON, files: n })));
  }, 60_000);

  it('the look goes on where a slice ended, writes nothing, and ends also when every file is back', async () => {
    const t = await several();
    const cursor: DocumentsCursor = newDocuments();
    const written: string[] = [];
    let accepted: LostFilesAccepted | null = null;
    const slice = (rooms: number) => {
      let left = rooms;
      return keepDocuments({
        store: opsStore() as OpsStore,
        tenantId: t.tenantId,
        operationId: newId(),
        years: 7,
        cursor,
        accepted,
        room: () => {
          left -= 1;
          return left >= 0;
        },
        save: async () => {},
        registered: (file) => written.push(file.key),
        options: { page: 1 },
      });
    };
    const looked = [];
    let kept: Awaited<ReturnType<typeof slice>> = 'more';
    while (kept === 'more') {
      kept = await slice(2);
      if (cursor.look) looked.push(cursor.look.inAll);
    }
    expect(kept).toEqual({ failed: 'document_file_missing' });
    expect(looked.length).toBeGreaterThan(2);
    expect(looked).toEqual([...looked].sort((a, b) => a - b));
    expect(cursor).toMatchObject({
      step: 'files',
      lost: 0,
      look: null,
      problem: { files: { missing: 2, altered: 1, inAll: 7 } },
    });
    expect(written).toEqual([]);

    // A request that takes it over while it looks is asked about the file with its own word.
    Object.assign(cursor, newDocuments());
    while (!cursor.look) expect(await slice(2)).toBe('more');
    accepted = { reason: REASON, files: 3, by: OWNER };
    expect(await slice(100)).toBe('done');
    expect(cursor).toMatchObject({ pass: 1, files: 7, lost: 3 });

    // Put back while it looks: it ends with what it found, and does not begin again.
    Object.assign(cursor, newDocuments());
    accepted = null;
    while (!cursor.look) expect(await slice(2)).toBe('more');
    expect(cursor.look.inAll).toBeLessThan(2);
    for (const i of [1, 2, 4]) writeFileSync(t.paths[i] as string, `%PDF number ${i}`);
    expect(await slice(100)).toEqual({ failed: 'document_file_missing' });
    expect(cursor.problem?.files).toEqual({ missing: 0, altered: 0, inAll: 7 });
  }, 60_000);

  it('a look longer than a slice goes on from the position the database has, and ends with the right numbers', async () => {
    const t = await several();
    const { id } = await createOperation(t.tenantId, 'delete', { requestedBy: OWNER });
    const looked: number[] = [];
    const { state } = await go(
      id,
      { documents: { page: 1 } },
      {
        // A slice looks at the clock twenty times: enough for some of the files, not for all.
        budgetMs: 10_000,
        step: 500,
        maxRuns: 60,
        between: async () => {
          const at = (await operationRow(id))?.progress?.documentFilesLookedAt;
          if (typeof at === 'number') looked.push(at);
        },
      },
    );
    expect(state).toBe('failed');
    expect(new Set(looked).size).toBeGreaterThan(1);
    expect(looked).toEqual([...looked].sort((a, b) => a - b));
    expect((await operationRow(id))?.progress).toMatchObject({
      documentsProblem: 'document_file_missing',
      documentFilesMissing: 2,
      documentFilesAltered: 1,
      documentFilesInAll: 7,
    });
    await expectWhole(t.tenantId, id, t.before);
  }, 60_000);

  it('does not count the files an earlier deletion has kept', async () => {
    const t = await newTenant('dle');
    const [one, two] = [
      await plantDocument(t.tenantId, '2026-03-02T00:00:00Z'),
      await plantDocument(t.tenantId, '2026-03-03T00:00:00Z'),
    ];
    await plantFile(t.tenantId, one, '%PDF one');
    const { fileId } = await plantFile(t.tenantId, two, '%PDF two');
    await failedPastLine(t.tenantId, { requestedBy: OWNER });
    // Its objects are gone; something else stands in the place of one of them.
    await stores.objects.write({
      tenantId: t.tenantId,
      fileId,
      contentType: 'application/pdf',
      bytes: new Uint8Array(Buffer.from('%PDF other')),
    });
    const { reason, fields } = refusal(await ask(t, 2));
    expect([reason, ...fields.slice(1)]).toEqual(['document_file_altered', '0', '1', '1']);
  }, 60_000);

  it('names twenty documents at most, and counts them all', async () => {
    const t = await newTenant('dlm');
    const ids: string[] = [];
    for (let i = 0; i < 22; i++) {
      const at = `2026-03-02T00:00:${String(i).padStart(2, '0')}Z`;
      const id = await plantDocument(t.tenantId, at);
      ids.push(id);
      rmSync((await plantFile(t.tenantId, id, `%PDF ${i}`)).path);
    }
    const { fields } = refusal(await ask(t, 22));
    expect(fields.slice(1)).toEqual(['22', '0', '22']);
    expect((await operationRow(fields[0] as string))?.progress.documentIds).toEqual(
      ids.slice(0, 20),
    );
  }, 60_000);
});

describe('what the reason does not cover', () => {
  it('a storage that does not answer: tried again, at last failed, nothing given up or removed', async () => {
    const t = await withoutFile();
    const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;
    files.is = 'away';
    const res = await ask(t, 1, REASON);
    expect(res.data).toMatchObject({ deleted: false });
    const { operationId: id } = res.data as { operationId: string };
    expect((await go(id)).state).toBe('failed');
    await expectWhole(t.tenantId, id, before);
    expect((await bundled(t.tenantId, id)).size).toBe(0);
  }, 60_000);

  it('a 404 without a body, the file whole in the storage: nothing given up or removed, and kept whole later', async () => {
    const t = await newTenant('dlb');
    const whole = await plantDocument(t.tenantId, '2026-03-02T00:00:00Z');
    const { path } = await plantFile(t.tenantId, whole, '%PDF whole');
    const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;
    files.is = 'bare 404';
    const res = await ask(t, 1, REASON);
    expect(res.data).toMatchObject({ deleted: false });
    const { operationId: id } = res.data as { operationId: string };
    expect((await go(id)).state).toBe('failed');
    await expectWhole(t.tenantId, id, before);
    const row = await operationRow(id);
    // Not one page of it was kept.
    expect(row?.cursor.documents ?? null).toBeNull();
    expect(row?.progress).not.toHaveProperty('documentsProblem');
    expect((await bundled(t.tenantId, id)).size).toBe(0);
    expect(readFileSync(path, 'utf8')).toBe('%PDF whole');
    files.is = 'there';
    const later = await done(await ask(t, 1));
    expect((await bundled(t.tenantId, later)).get(`${whole}/pdf.pdf`)).toBe('%PDF whole');
  }, 60_000);

  it('no storage: no_file_store; and the next request, without a reason, is refused for the file', async () => {
    const t = await withoutFile();
    const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;
    files.is = 'none';
    const first = refusal(await ask(t, 1, REASON));
    expect(first.reason).toBe('no_file_store');
    await expectWhole(t.tenantId, first.fields[0] as string, before);
    // It ended without a deletion, and what staff said stands all the same.
    expect((await auditOf(t.tenantId)).map((a) => a.detail.acceptLostFiles)).toEqual([
      { reason: REASON, files: 1 },
    ]);
    files.is = 'there';
    const second = refusal(await ask(t, 1));
    expect(second.reason).toBe('document_file_missing');
    expect(second.fields).not.toEqual(first.fields);
    await expectWhole(t.tenantId, second.fields[0] as string, before);
  }, 60_000);

  it('documents that are never those that were written: documents_incomplete', async () => {
    const t = await withoutFile();
    const { id } = await createOperation(t.tenantId, 'delete', {
      requestedBy: OWNER,
      acceptLostFiles: { reason: REASON, files: 1, by: OWNER },
    });
    const { state } = await go(id, {
      afterLine: async () => {
        await plantDocument(t.tenantId, '2026-05-02T00:00:00Z');
      },
    });
    expect(state).toBe('failed');
    expect((await operationRow(id))?.error_code).toBe('documents_incomplete');
    expect((await rowCounts('tenant', t.tenantId, ['rt_invoice'])).rt_invoice).toBe(4);
  }, 60_000);
});

describe('a deletion with a reason that waits and is taken over', () => {
  /** It has written its documents, one of them without its file, and waits for a refund. */
  async function waiting() {
    const t = await withoutFile();
    const { id } = await createOperation(t.tenantId, 'delete', {
      requestedBy: OWNER,
      acceptLostFiles: { reason: REASON, files: 1, by: OWNER },
    });
    const { row, parents = [] } = tenantRows.payment_refunds?.(t.tenantId) ?? { row: {} };
    await go(id, {
      afterLine: async () => {
        await inTenant(t.tenantId, async (q) => {
          for (const one of [...parents, { table: 'payment_refunds', row }]) {
            const { text, params } = insertSql(one.table, one.row);
            await q(text, [...params]);
          }
        });
      },
    });
    expect(await operationRow(id)).toMatchObject({
      state: 'queued',
      cursor: {
        acceptLostFiles: { reason: REASON, files: 1 },
        documents: { step: 'done', lost: 1 },
      },
      progress: { waitingFor: 'refunds' },
    });
    await inTenant(t.tenantId, (q) =>
      q(
        `update tenant.payment_refunds set state = 'done', provider_refund_id = 're_1'
          where tenant_id = $1::uuid`,
        [t.tenantId],
      ),
    );
    return { ...t, id };
  }

  it('without a reason: what was given up for the first request is not given up for it', async () => {
    const t = await waiting();
    const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;
    expect(refusal(await ask(t, 1))).toEqual({
      reason: 'document_file_missing',
      fields: [t.id, '1', '0', '1'],
    });
    expect((await operationRow(t.id))?.cursor).not.toHaveProperty('acceptLostFiles');
    await expectWhole(t.tenantId, t.id, before);
  }, 60_000);

  it('with another reason: written anew, with that one; with the same: as it was', async () => {
    const [other, same] = [await waiting(), await waiting()];
    const words = 'The customer has the paper copies.';
    expect(await done(await ask(other, 1, words))).toBe(other.id);
    const entries = await bundled(other.tenantId, other.id, '-pass2');
    expect(JSON.parse(entries.get(`${other.gone}/pdf.missing.json`) as string).reason).toBe(words);
    expect((await auditOf(other.tenantId))[0]?.detail.acceptLostFiles).toEqual({
      reason: words,
      files: 1,
    });

    expect(await done(await ask(same, 1, REASON))).toBe(same.id);
    expect((await bundled(same.tenantId, same.id)).size).toBe(1);
    expect((await bundled(same.tenantId, same.id, '-pass2')).size).toBe(0);

    // The same words for another number are another word.
    const more = await waiting();
    expect(await done(await ask(more, 1, REASON, 2))).toBe(more.id);
    expect((await bundled(more.tenantId, more.id, '-pass2')).size).toBe(1);
  }, 60_000);

  it('by somebody else with the same reason: written anew, for it is their word now', async () => {
    const t = await waiting();
    const colleague = { ...session, staffId: newId() };
    const theirs = adminTestApp({
      session: colleague,
      rolePermissions: tableRolePermissions(),
    });
    const res = await quietly(() =>
      theirs.call('tenants.delete', {
        tenantId: t.tenantId,
        confirmSubdomain: t.subdomain,
        confirmPostedDocuments: 1,
        acceptLostFiles: { reason: REASON, files: 1 },
      }),
    );
    expect(await done(res)).toBe(t.id);
    expect((await operationRow(t.id))?.cursor).toMatchObject({
      acceptLostFiles: { reason: REASON, files: 1, by: colleague.staffId },
    });
    expect((await bundled(t.tenantId, t.id, '-pass2')).size).toBe(1);
  }, 60_000);

  it('in the middle of a bundle: that one is taken away, and all is written anew', async () => {
    const t = await withoutFile();
    const second = await plantDocument(t.tenantId, '2026-03-04T00:00:00Z');
    await plantFile(t.tenantId, second, '%PDF second');
    const operationId = newId();
    const cursor: DocumentsCursor = newDocuments();
    const write = (reason: string, slices: number) => {
      let left = slices;
      return keepDocuments({
        store: opsStore() as OpsStore,
        tenantId: t.tenantId,
        operationId,
        years: 7,
        cursor,
        accepted: { reason, files: 1, by: OWNER },
        room: () => {
          left -= 1;
          return left >= 0;
        },
        save: async () => {},
        registered: () => {},
        options: { page: 1 },
      });
    };
    const folder = join(stores.opsDir, 'retained', t.tenantId, 'documentfiles');
    expect(await write(REASON, 3)).toBe('more');
    expect(cursor).toMatchObject({ lost: 1, file: { rows: 1 } });
    expect(readdirSync(folder)).toHaveLength(1);
    expect(await write('Another reason altogether.', 100)).toBe('done');
    expect(readdirSync(folder)).toEqual([
      `2026-03-rt_invoice-deletion-${operationId}-pass2.tar.gz`,
    ]);
    expect(cursor).toMatchObject({ pass: 2, files: 2, lost: 1 });
    expect(existsSync(join(stores.objectsDir, 't', t.tenantId))).toBe(true);
  }, 60_000);
});

// A move keeps a deletion waiting in the phase it stands in (`delete.ts`), also right before its line.
describe('a deletion with a reason beside a move of the tenant to another database', () => {
  const database = `lf${newId().replaceAll('-', '').slice(-16)}`;
  beforeAll(() =>
    sql(
      `insert into platform.databases (id, region, state, accepts_new)
       values ($1, 'eu', 'retired', false)`,
      [database],
    ),
  );
  afterAll(async () => {
    await sql('delete from platform.tenant_moves where to_database_id = $1', [database]);
    await sql('delete from platform.databases where id = $1', [database]);
  });
  const OTHER = 'The customer has the paper copies.';
  const openMove = (tenantId: string, state: string) =>
    sql(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
       values ($1::uuid, $2::uuid, 'main', $3, $4, now(), 'lost files test')`,
      [newId(), tenantId, database, state],
    );
  const endMove = (tenantId: string) =>
    sql(`update platform.tenant_moves set state = 'done' where tenant_id = $1::uuid`, [tenantId]);

  it('that has not switched: refused, and neither the reason nor a deletion is kept', async () => {
    const t = await withoutFile();
    await openMove(t.tenantId, 'copying');
    expect(refusal(await ask(t, 1, REASON))).toEqual({ reason: 'move_open' });
    expect(await auditOf(t.tenantId)).toEqual([]);
    expect(
      await platformCount('platform.tenant_operations where tenant_id = $1::uuid', t.tenantId),
    ).toBe(0);
  }, 60_000);

  it('that has switched: the reason is on record at once and still counts after the wait', async () => {
    const t = await withoutFile();
    await openMove(t.tenantId, 'switched');
    const res = await ask(t, 1, REASON);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { operationId } = res.data as { operationId: string };
    expect(await operationRow(operationId)).toMatchObject({
      state: 'queued',
      cursor: { phase: 'check', acceptLostFiles: { reason: REASON, files: 1, by: OWNER } },
      progress: { waiting: 'move_open' },
    });
    expect((await auditOf(t.tenantId))[0]?.detail.acceptLostFiles).toEqual({
      reason: REASON,
      files: 1,
    });
    await endMove(t.tenantId);
    expect(await done(res)).toBe(operationId);
    const entries = await bundled(t.tenantId, operationId);
    expect(JSON.parse(entries.get(`${t.gone}/pdf.missing.json`) as string).reason).toBe(REASON);
  }, 60_000);

  it.each([
    ['without a reason: nothing is given up for it', undefined, 'failed', 'document_file_missing'],
    ['with another: written anew, for that one', OTHER, 'done', null],
    ['with the same: goes on with what is written', REASON, 'done', null],
  ] as const)(
    'that keeps it waiting right before its line, taken over %s',
    async (_, reason, state, code) => {
      const t = await withoutFile();
      const { id } = await createOperation(t.tenantId, 'delete', {
        requestedBy: OWNER,
        acceptLostFiles: { reason: REASON, files: 1, by: OWNER },
      });
      await go(id, {
        afterPhase: async (next) => {
          if (next === 'objects') await openMove(t.tenantId, 'switched');
        },
      });
      expect(await operationRow(id)).toMatchObject({
        state: 'queued',
        cursor: { phase: 'objects', documents: { step: 'done', lost: 1 } },
        progress: { waiting: 'move_open' },
      });
      const before = (await rowCounts('tenant', t.tenantId, COUNTED)) as Record<string, number>;
      const res = await ask(t, 1, reason);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({ deleted: false, operationId: id });

      await endMove(t.tenantId);
      expect((await go(id)).state).toBe(state);
      expect((await operationRow(id))?.error_code).toBe(code);
      if (state === 'failed') return expectWhole(t.tenantId, id, before);
      const entries = await bundled(t.tenantId, id);
      const anew = await bundled(t.tenantId, id, '-pass2');
      expect(anew.size).toBe(reason === REASON ? 0 : 1);
      const kept = reason === REASON ? entries : anew;
      expect(kept.size).toBe(1);
      expect(JSON.parse(kept.get(`${t.gone}/pdf.missing.json`) as string).reason).toBe(reason);
      expect((await auditOf(t.tenantId))[0]?.detail.acceptLostFiles).toEqual({ reason, files: 1 });
    },
    60_000,
  );
});

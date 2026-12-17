// F-09 (docs/security/findings.json): a body of more than 2 MB answers 413 before any handler
// runs; 100 kB still reaches the handler. The admin app is tested in
// packages/server-admin/test/security/F-07-08-09-admin-api.test.ts. The one exception is the
// upload of the local object store (T03S14): up to MAX_ATTACHMENT_BYTES, and never more than the
// size its link signed.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_ATTACHMENT_BYTES, type ObjectStore, objectStore } from '../../src/adapters/index.ts';
import { testApp } from '../../src/testing.ts';
import { sha256Hex, useLocalStore } from '../files/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const LIMIT = 2 * 1024 * 1024;
let ws: Workspace;
const app = testApp();

beforeAll(async () => {
  ws = await crmWorkspace();
});

const records = () =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select (select count(*) from ${testRecordTable()} where type_id = $1::uuid)::int as n`,
      [DEAL],
    );
    await c.query('rollback');
    return rows[0]?.n;
  });

const post = (path: string, body: string | ReadableStream<Uint8Array>): Request =>
  new Request(`https://${ws.host}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: ws.members.admin.session.cookie },
    body,
    // @ts-expect-error a streamed body needs it
    duplex: 'half',
  });

/** A JSON body of exactly `size` bytes whose one value is a long text. */
function jsonOfSize(size: number, wrap: (text: string) => unknown): string {
  const empty = JSON.stringify(wrap('')).length;
  return JSON.stringify(wrap('x'.repeat(size - empty)));
}
const create = (text: string) => ({ json: { typeId: DEAL, values: { [NAME]: text } } });

describe('F-09: request bodies are limited to 2 MB', () => {
  it('the record count reads the table the store writes (else an unchanged count proves nothing)', async () => {
    const before = await records();
    const res = await app.fetch(
      post(
        '/api/rpc/records/create',
        JSON.stringify({
          json: { typeId: DEAL, values: { [NAME]: 'F-09 deal', [STAGE]: 'lead' } },
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(await records()).toBe((before ?? 0) + 1);
  });

  it('F-09: 2 MB plus one byte to records/create and to sign-in answers 413 and no handler runs', async () => {
    const before = await records();
    const big = jsonOfSize(LIMIT + 1, create);
    expect(big.length).toBe(LIMIT + 1);
    const res = await app.fetch(post('/api/rpc/records/create', big));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      json: {
        defined: false,
        code: 'PAYLOAD_TOO_LARGE',
        status: 413,
        message: 'Request too large',
      },
      meta: [],
    });
    expect(res.headers.get('x-request-id')).toMatch(/^[\w.-]{8,64}$/);
    const signIn = await app.fetch(
      post(
        '/api/auth/sign-in/email-otp',
        jsonOfSize(LIMIT + 1, (t) => ({ email: 'a@example.test', otp: t })),
      ),
    );
    expect(signIn.status).toBe(413);
    expect(await records()).toBe(before);
  });

  it('F-09: a body without a length that grows past 2 MB is refused too', async () => {
    const before = await records();
    const chunk = new TextEncoder().encode('x'.repeat(256 * 1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > LIMIT) return controller.close();
        sent += chunk.length;
        controller.enqueue(chunk);
      },
    });
    const res = await app.fetch(post('/api/rpc/records/create', stream));
    expect(res.status).toBe(413);
    expect(await records()).toBe(before);
  });

  it('F-09: a body of exactly 2 MB and one of 100 kB still reach the handler', async () => {
    const before = await records();
    const small = await app.fetch(
      post('/api/rpc/records/create', JSON.stringify(create('x'.repeat(100 * 1024)))),
    );
    expect(small.status).not.toBe(413);
    expect(small.status).toBeLessThan(500);
    const exact = await app.fetch(post('/api/rpc/records/create', jsonOfSize(LIMIT, create)));
    expect(exact.status).not.toBe(413);
    expect(exact.status).toBeLessThan(500);
    const signIn = await app.fetch(
      post(
        '/api/auth/sign-in/email-otp',
        JSON.stringify({ email: 'a@example.test', otp: 'x'.repeat(100 * 1024) }),
      ),
    );
    expect(signIn.status).not.toBe(413);
    expect(signIn.status).toBeLessThan(500);
    // The small body was a valid record only when the field accepts that much text.
    expect(await records()).toBeGreaterThanOrEqual(before ?? 0);
  });
});

describe('F-09: the stand-in upload alone takes an attachment, up to its signed size', () => {
  afterEach(() => vi.unstubAllEnvs());

  const MB3 = 3 * 1024 * 1024;
  const put = (path: string, body: Uint8Array, method = 'PUT', headers = {}): Request =>
    new Request(`https://${ws.host}${path}`, {
      method,
      headers: { 'content-type': 'application/octet-stream', ...headers },
      body: body as BodyInit,
    });
  async function link(size: number) {
    const bytes = new Uint8Array(size).fill(7);
    const store = objectStore() as ObjectStore;
    const up = await store.signUpload({
      tenantId: ws.tenantId,
      fileId: newId(),
      contentType: 'application/octet-stream',
      size,
      sha256: sha256Hex(bytes),
      expiresInS: 600,
    });
    return { bytes, url: up.url };
  }

  it('F-09: 3 MB is accepted on the upload route when the link signed 3 MB; one byte more is 413', async () => {
    useLocalStore();
    const local = testApp();
    const { bytes, url } = await link(MB3);
    const more = new Uint8Array(MB3 + 1).fill(7);
    expect((await local.fetch(put(url, more))).status).toBe(413);
    expect(
      (await local.fetch(put(url, bytes, 'PUT', { 'content-length': String(MB3 + 1) }))).status,
    ).toBe(413);
    expect((await local.fetch(put(url, bytes))).status).toBe(200);
  });

  it('F-09: the upload route reads at most MAX_ATTACHMENT_BYTES, also for a link of that size', async () => {
    useLocalStore();
    const local = testApp();
    const { bytes, url } = await link(MAX_ATTACHMENT_BYTES);
    const over = new Uint8Array(MAX_ATTACHMENT_BYTES + 1).fill(7);
    const res = await local.fetch(put(url, over));
    expect(res.status).toBe(413);
    expect((await res.json()).json.code).toBe('PAYLOAD_TOO_LARGE');
    expect((await local.fetch(put(url, bytes))).status).toBe(200);
  });

  it('F-09: every other path keeps 2 MB: another method, a longer path, the download, the RPC router', async () => {
    useLocalStore();
    const local = testApp();
    const { url } = await link(MB3);
    const token = url.split('/').at(-1) as string;
    const big = new Uint8Array(LIMIT + 1).fill(7);
    for (const [path, method] of [
      [url, 'POST'],
      [url, 'PATCH'],
      [`${url}/x`, 'PUT'],
      [`/api/files/local/upload/x/${token}`, 'PUT'],
      [`/api/files/local/uploads/${token}`, 'PUT'],
      [`/api/files/local/download/${token}`, 'PUT'],
      [`/api/files/${token}`, 'PUT'],
      ['/api/rpc/records/create', 'PUT'],
      ['/api/rpc/records/create', 'POST'],
    ] as const) {
      const res = await local.fetch(put(path, big, method));
      expect(res.status, `${method} ${path}`).toBe(413);
    }
    // A body of more than 2 MB with a token that is not valid is refused before it is read.
    expect((await local.fetch(put(`/api/files/local/upload/${token}x`, big))).status).toBe(403);
  });

  it('F-09: in production or with a bucket the upload path keeps 2 MB (the stand-in is off)', async () => {
    useLocalStore();
    const { url } = await link(MB3);
    const big = new Uint8Array(LIMIT + 1).fill(7);
    vi.stubEnv('NODE_ENV', 'production');
    const production = testApp();
    const res = await production.fetch(put(url, big));
    expect(res.status).toBe(413);
    expect((await res.json()).json.code).toBe('PAYLOAD_TOO_LARGE');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('FILES_S3_BUCKET', 'erp-files-test');
    expect((await testApp().fetch(put(url, big))).status).toBe(413);
  });
});

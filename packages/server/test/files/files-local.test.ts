// The routes of the local object store (design part 3, section 4.5): the signed token of each
// link, one upload per file, size and hash, the host's tenant, the headers of a download, and
// no route at all in production or with a bucket.

import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../src/adapters/index.ts';
import { signLocalToken } from '../../src/adapters/object-store.ts';
import { testApp } from '../../src/testing.ts';
import { bytesOf, sha256Hex, useLocalStore, useS3Store } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
});
beforeEach(() => {
  useLocalStore();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const BYTES = bytesOf('the bytes of one upload');
const store = () => objectStore() as ObjectStore;

async function uploadLink(tenantId: string, bytes = BYTES, contentType = 'text/plain') {
  const fileId = newId();
  const link = await store().signUpload({
    tenantId,
    fileId,
    contentType,
    size: bytes.byteLength,
    sha256: sha256Hex(bytes),
    expiresInS: 600,
  });
  return { fileId, link };
}

const put = (host: string, url: string, body: Uint8Array | string, headers = {}) =>
  new Request(`https://${host}${url}`, {
    method: 'PUT',
    headers: { 'content-type': 'text/plain', ...headers },
    body: body as BodyInit,
  });
const get = (host: string, url: string) => new Request(`https://${host}${url}`);

/** The same token with one character replaced. */
function changedAt(token: string, i: number): string {
  const c = token[i] as string;
  const next = c === '.' ? 'A' : c === 'A' ? 'B' : 'A';
  return `${token.slice(0, i)}${next}${token.slice(i + 1)}`;
}

describe('the upload route', () => {
  it('stores the signed bytes once; a second upload of the file is refused', async () => {
    const app = testApp();
    const { fileId, link } = await uploadLink(a.tenantId);
    const first = await app.fetch(put(a.host, link.url, BYTES, link.headers));
    expect(first.status).toBe(200);
    expect(await store().read({ tenantId: a.tenantId, fileId })).toEqual(BYTES);
    expect(await store().stat({ tenantId: a.tenantId, fileId })).toEqual({
      size: BYTES.byteLength,
      contentType: 'text/plain',
      sha256: sha256Hex(BYTES),
    });
    const second = await app.fetch(put(a.host, link.url, BYTES, link.headers));
    expect(second.status).toBe(409);
    expect((await second.json()).json.data).toEqual({ reason: 'file_exists' });
    // A new link for the same file is refused as well.
    const again = await store().signUpload({
      tenantId: a.tenantId,
      fileId,
      contentType: 'text/plain',
      size: 3,
      sha256: sha256Hex(bytesOf('new')),
      expiresInS: 600,
    });
    expect((await app.fetch(put(a.host, again.url, 'new'))).status).toBe(409);
    expect(await store().read({ tenantId: a.tenantId, fileId })).toEqual(BYTES);
  });

  it('refuses a token changed in any character, and a payload changed and not signed again', async () => {
    const app = testApp();
    const { fileId, link } = await uploadLink(a.tenantId);
    const token = link.url.split('/').at(-1) as string;
    for (let i = 0; i < token.length; i++) {
      const res = await app.fetch(put(a.host, link.url.replace(token, changedAt(token, i)), BYTES));
      expect(res.status, `character ${i}`).toBe(403);
    }
    // Facts changed by hand keep the old signature.
    const [payload, mac] = token.split('.') as [string, string];
    const facts = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    for (const change of [{ t: b.tenantId }, { f: newId() }, { s: 999 }, { e: facts.e + 3600 }]) {
      const forged = `${Buffer.from(JSON.stringify({ ...facts, ...change })).toString('base64url')}.${mac}`;
      expect(
        (await app.fetch(put(a.host, `/api/files/local/upload/${forged}`, BYTES))).status,
      ).toBe(403);
    }
    // A token signed with another key is refused.
    vi.stubEnv('FILES_SIGNING_SECRET', 'another-secret-of-the-test');
    expect((await app.fetch(put(a.host, link.url, BYTES))).status).toBe(403);
    vi.stubEnv('FILES_SIGNING_SECRET', '');
    // Nothing was stored, so the genuine token still works once.
    expect(await store().stat({ tenantId: a.tenantId, fileId })).toBeNull();
    expect((await app.fetch(put(a.host, link.url, BYTES))).status).toBe(200);
  });

  it('refuses an expired token', async () => {
    const app = testApp();
    const fileId = newId();
    const expired = signLocalToken({
      purpose: 'upload',
      tenantId: a.tenantId,
      fileId,
      contentType: 'text/plain',
      size: BYTES.byteLength,
      sha256: sha256Hex(BYTES),
      expires: Math.floor(Date.now() / 1000) - 1,
    });
    expect((await app.fetch(put(a.host, `/api/files/local/upload/${expired}`, BYTES))).status).toBe(
      403,
    );
    const { link } = await uploadLink(a.tenantId);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 601_000);
    expect((await app.fetch(put(a.host, link.url, BYTES))).status).toBe(403);
    vi.useRealTimers();
    expect(await store().stat({ tenantId: a.tenantId, fileId })).toBeNull();
  });

  it('refuses a body of another size, another hash or another type', async () => {
    const app = testApp();
    const { fileId, link } = await uploadLink(a.tenantId);
    const shorter = await app.fetch(put(a.host, link.url, BYTES.slice(1)));
    expect(shorter.status).toBe(422);
    expect((await shorter.json()).json.data.issues).toEqual([{ path: 'body', code: 'file_size' }]);
    const longer = await app.fetch(put(a.host, link.url, bytesOf(`${'x'}the bytes of one upload`)));
    expect(longer.status).toBe(413);
    const declared = await app.fetch(
      put(a.host, link.url, BYTES, { 'content-length': String(BYTES.byteLength + 1) }),
    );
    expect(declared.status).toBe(413);
    const other = new Uint8Array(BYTES);
    other[0] = (other[0] as number) ^ 1;
    const hash = await app.fetch(put(a.host, link.url, other));
    expect(hash.status).toBe(422);
    expect((await hash.json()).json.data.issues).toEqual([{ path: 'body', code: 'file_hash' }]);
    const type = await app.fetch(put(a.host, link.url, BYTES, { 'content-type': 'text/html' }));
    expect(type.status).toBe(422);
    expect((await type.json()).json.data.issues).toEqual([
      { path: 'contentType', code: 'file_type' },
    ]);
    expect(await store().stat({ tenantId: a.tenantId, fileId })).toBeNull();
    expect((await app.fetch(put(a.host, link.url, BYTES))).status).toBe(200);
  });

  it("refuses a token of tenant A on tenant B's host", async () => {
    const app = testApp();
    const { fileId, link } = await uploadLink(a.tenantId);
    expect((await app.fetch(put(b.host, link.url, BYTES))).status).toBe(403);
    expect(await store().stat({ tenantId: a.tenantId, fileId })).toBeNull();
    expect(await store().stat({ tenantId: b.tenantId, fileId })).toBeNull();
  });
});

describe('the download route', () => {
  async function stored(tenantId: string, bytes = BYTES, contentType = 'text/plain') {
    const fileId = newId();
    await store().write({ tenantId, fileId, contentType, bytes });
    return fileId;
  }

  it('sends the bytes with the signed disposition, private no-store and nosniff', async () => {
    const app = testApp();
    const fileId = await stored(a.tenantId);
    const link = await store().signDownload({
      tenantId: a.tenantId,
      fileId,
      fileName: 'notes.txt',
      contentType: 'text/plain',
      inline: false,
      expiresInS: 60,
    });
    const res = await app.fetch(get(a.host, link.url));
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BYTES);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="notes.txt"; filename*=UTF-8''notes.txt`,
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const imageId = await stored(a.tenantId, png, 'image/png');
    const inline = await store().signDownload({
      tenantId: a.tenantId,
      fileId: imageId,
      fileName: 'logo.png',
      contentType: 'image/png',
      inline: true,
      expiresInS: 60,
    });
    const image = await app.fetch(get(a.host, inline.url));
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(image.headers.get('content-disposition')).toMatch(/^inline; filename="logo.png"/);
    expect(image.headers.get('cache-control')).toBe('private, no-store');
    expect(image.headers.get('x-content-type-options')).toBe('nosniff');

    // A page asked inline is still a download.
    const htmlId = await stored(a.tenantId, bytesOf('<script>1</script>'), 'text/html');
    const html = await store().signDownload({
      tenantId: a.tenantId,
      fileId: htmlId,
      fileName: 'x.html',
      contentType: 'text/html',
      inline: true,
      expiresInS: 60,
    });
    const page = await app.fetch(get(a.host, html.url));
    expect(page.headers.get('content-type')).toBe('application/octet-stream');
    expect(page.headers.get('content-disposition')).toMatch(/^attachment; /);
  });

  it('refuses an upload token, a changed or expired token and the host of another tenant', async () => {
    const app = testApp();
    const { link: up } = await uploadLink(a.tenantId);
    expect((await app.fetch(get(a.host, up.url.replace('/upload/', '/download/')))).status).toBe(
      403,
    );
    const fileId = await stored(a.tenantId);
    const link = await store().signDownload({
      tenantId: a.tenantId,
      fileId,
      fileName: 'a.txt',
      contentType: 'text/plain',
      inline: false,
      expiresInS: 60,
    });
    // A download token does not upload.
    expect(
      (await app.fetch(put(a.host, link.url.replace('/download/', '/upload/'), BYTES))).status,
    ).toBe(403);
    const token = link.url.split('/').at(-1) as string;
    for (let i = 0; i < token.length; i++) {
      const res = await app.fetch(get(a.host, link.url.replace(token, changedAt(token, i))));
      expect(res.status, `character ${i}`).toBe(403);
    }
    expect((await app.fetch(get(b.host, link.url))).status).toBe(403);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 61_000);
    expect((await app.fetch(get(a.host, link.url))).status).toBe(403);
    vi.useRealTimers();
    expect((await app.fetch(get(a.host, link.url))).status).toBe(200);
  });
});

describe('mounting', () => {
  it('the routes are not mounted with NODE_ENV=production, nor with a bucket', async () => {
    const { link } = await uploadLink(a.tenantId);
    const fileId = newId();
    await store().write({ tenantId: a.tenantId, fileId, contentType: 'text/plain', bytes: BYTES });
    const down = await store().signDownload({
      tenantId: a.tenantId,
      fileId,
      fileName: 'a.txt',
      contentType: 'text/plain',
      inline: false,
      expiresInS: 600,
    });

    vi.stubEnv('NODE_ENV', 'production');
    const production = testApp();
    expect((await production.fetch(put(a.host, link.url, BYTES))).status).toBe(404);
    expect((await production.fetch(get(a.host, down.url))).status).toBe(404);
    vi.stubEnv('NODE_ENV', 'test');

    useS3Store();
    const bucket = testApp();
    expect((await bucket.fetch(put(a.host, link.url, BYTES))).status).toBe(404);
    expect((await bucket.fetch(get(a.host, down.url))).status).toBe(404);
  });

  it('an app built while the stand-in was active answers 404 once production starts', async () => {
    const app = testApp();
    const { link } = await uploadLink(a.tenantId);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await app.fetch(put(a.host, link.url, BYTES))).status).toBe(404);
  });
});

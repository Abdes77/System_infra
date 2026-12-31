// The object-store adapter (design part 3, section 4.5): keys built from checked ids only, the
// choice of store, the local stand-in's reads and writes, and the S3 presigned links, signed
// offline with fake credentials.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  contentDisposition,
  createS3ObjectStore,
  MAX_ATTACHMENT_BYTES,
  type ObjectStore,
  ObjectStoreError,
  objectKey,
  objectStore,
} from '../../src/adapters/index.ts';
import { bytesOf, queryOf, sha256Hex, useLocalStore, useS3Store } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const ref = () => ({ tenantId: newId(), fileId: newId() });
const BAD_IDS = [
  '',
  'not-a-uuid',
  '../../etc/passwd',
  '0190D3F0-0000-7000-8000-000000000001',
  '0190d3f0-0000-7000-8000-000000000001/x',
  '0190d3f0-0000-7000-8000-00000000000',
  ' 0190d3f0-0000-7000-8000-000000000001',
  '0190d3f0-0000-7000-8000-000000000001\n',
];

async function refusal(run: () => Promise<unknown> | unknown): Promise<ObjectStoreError> {
  try {
    await run();
  } catch (e) {
    expect(e).toBeInstanceOf(ObjectStoreError);
    return e as ObjectStoreError;
  }
  throw new Error('expected a refusal');
}

describe('keys', () => {
  it('builds t/<tenant id>/<file id> from lower-case UUIDs', () => {
    const r = ref();
    expect(objectKey(r)).toBe(`t/${r.tenantId}/${r.fileId}`);
  });

  it('refuses every id that is not a lower-case UUID, in every method of both stores', async () => {
    const good = newId();
    for (const id of BAD_IDS) {
      expect(() => objectKey({ tenantId: id, fileId: good })).toThrow(ObjectStoreError);
      expect(() => objectKey({ tenantId: good, fileId: id })).toThrow(ObjectStoreError);
    }
    const sent: unknown[] = [];
    const s3 = createS3ObjectStore({
      bucket: 'b',
      client: { send: async (c) => sent.push(c) },
      presign: async () => 'https://example.invalid/',
    });
    useLocalStore();
    const local = objectStore() as ObjectStore;
    for (const store of [s3, local]) {
      for (const id of BAD_IDS) {
        const r = { tenantId: good, fileId: id };
        const t = { tenantId: id, fileId: good };
        for (const x of [r, t]) {
          await refusal(() =>
            store.signUpload({
              ...x,
              contentType: 'text/plain',
              size: 1,
              sha256: 'a'.repeat(64),
              expiresInS: 60,
            }),
          );
          await refusal(() => store.stat(x));
          await refusal(() => store.read(x));
          await refusal(() => store.readRange({ ...x, from: 0, to: 4 }));
          await refusal(() =>
            store.write({ ...x, contentType: 'text/plain', bytes: bytesOf('x') }),
          );
          await refusal(() =>
            store.signDownload({
              ...x,
              fileName: 'a.txt',
              contentType: 'text/plain',
              inline: false,
              expiresInS: 60,
            }),
          );
          await refusal(() => store.remove(x));
        }
        await refusal(() => store.removeTenant(id));
      }
    }
    expect(sent).toEqual([]);
  });

  it('refuses a bad size, hash, type or expiry of an upload link', async () => {
    useLocalStore();
    const store = objectStore() as ObjectStore;
    const base = {
      ...ref(),
      contentType: 'text/plain',
      size: 10,
      sha256: 'a'.repeat(64),
      expiresInS: 600,
    };
    for (const change of [
      { size: 0 },
      { size: MAX_ATTACHMENT_BYTES + 1 },
      { size: 1.5 },
      { sha256: 'A'.repeat(64) },
      { sha256: 'a'.repeat(63) },
      { contentType: 'text/html\r\nx-evil: 1' },
      { contentType: 'Text/Plain' },
      { contentType: 'text' },
      { expiresInS: 0 },
      { expiresInS: 8 * 24 * 3600 },
    ]) {
      expect((await refusal(() => store.signUpload({ ...base, ...change }))).code).toBe(
        'bad_input',
      );
    }
    await expect(store.signUpload({ ...base, size: MAX_ATTACHMENT_BYTES })).resolves.toBeTruthy();
  });
});

describe('the choice of store', () => {
  it('is null in production without a bucket (NODE_ENV or APP_ENV)', () => {
    useLocalStore();
    vi.stubEnv('NODE_ENV', 'production');
    expect(objectStore()).toBeNull();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ENV', 'production');
    expect(objectStore()).toBeNull();
  });

  it('is the local stand-in otherwise, and S3 whenever a bucket is set', () => {
    useLocalStore();
    expect(objectStore()?.kind).toBe('local');
    vi.stubEnv('APP_ENV', 'development');
    expect(objectStore()?.kind).toBe('local');
    useS3Store();
    expect(objectStore()?.kind).toBe('s3');
    vi.stubEnv('NODE_ENV', 'production');
    expect(objectStore()?.kind).toBe('s3');
  });
});

describe('the local stand-in', () => {
  it('writes the object at FILES_DIR/t/<tenant id>/<file id> and reads it, a range, its facts', async () => {
    const dir = useLocalStore();
    const store = objectStore() as ObjectStore;
    const r = ref();
    const bytes = bytesOf('hello, object store');
    expect(await store.stat(r)).toBeNull();
    expect(await store.read(r)).toBeNull();
    expect(await store.readRange({ ...r, from: 0, to: 4 })).toBeNull();
    await store.write({ ...r, contentType: 'text/plain', bytes });
    expect(readFileSync(join(dir, 't', r.tenantId, r.fileId), 'utf8')).toBe('hello, object store');
    expect(await store.stat(r)).toEqual({
      size: bytes.byteLength,
      contentType: 'text/plain',
      sha256: sha256Hex(bytes),
    });
    expect(await store.read(r)).toEqual(bytes);
    expect(new TextDecoder().decode((await store.readRange({ ...r, from: 0, to: 5 })) ?? [])).toBe(
      'hello',
    );
    expect(await store.readRange({ ...r, from: 7, to: 4096 })).toEqual(bytes.slice(7));
    expect(await store.readRange({ ...r, from: 1000, to: 2000 })).toEqual(new Uint8Array(0));
    await expect(store.readRange({ ...r, from: 4, to: 4 })).rejects.toThrow(ObjectStoreError);
    await store.remove(r);
    expect(await store.stat(r)).toBeNull();
    await store.remove(r);
  });

  it('removes every object of one tenant and none of another', async () => {
    const dir = useLocalStore();
    const store = objectStore() as ObjectStore;
    const a = newId();
    const b = newId();
    const files = [newId(), newId()];
    for (const tenantId of [a, b]) {
      for (const fileId of files) {
        await store.write({ tenantId, fileId, contentType: 'text/plain', bytes: bytesOf(fileId) });
      }
    }
    await store.removeTenant(a);
    expect(existsSync(join(dir, 't', a))).toBe(false);
    for (const fileId of files) {
      expect(await store.stat({ tenantId: a, fileId })).toBeNull();
      expect(await store.read({ tenantId: b, fileId })).toEqual(bytesOf(fileId));
    }
  });

  it('signs relative links of its own routes with the given expiry', async () => {
    useLocalStore();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T10:00:00.000Z'));
    const store = objectStore() as ObjectStore;
    const up = await store.signUpload({
      ...ref(),
      contentType: 'image/png',
      size: 10,
      sha256: 'b'.repeat(64),
      expiresInS: 600,
    });
    expect(up.url).toMatch(/^\/api\/files\/local\/upload\/[\w-]+\.[\w-]+$/);
    expect(up).toMatchObject({
      method: 'PUT',
      headers: { 'content-type': 'image/png' },
      expiresAt: '2026-12-09T10:10:00.000Z',
    });
    const down = await store.signDownload({
      ...ref(),
      fileName: 'a.png',
      contentType: 'image/png',
      inline: true,
      expiresInS: 60,
    });
    expect(down.url).toMatch(/^\/api\/files\/local\/download\/[\w-]+\.[\w-]+$/);
    expect(down.expiresAt).toBe('2026-12-09T10:01:00.000Z');
  });
});

describe('S3 presigned links (offline, fake credentials)', () => {
  it('the PUT signs content-length, content-type, if-none-match and the checksum, and expires in the given seconds', async () => {
    useS3Store('erp-files-test');
    const store = objectStore() as ObjectStore;
    const r = ref();
    const bytes = bytesOf('signed upload');
    const sha = sha256Hex(bytes);
    const up = await store.signUpload({
      ...r,
      contentType: 'application/pdf',
      size: bytes.byteLength,
      sha256: sha,
      expiresInS: 600,
    });
    const url = new URL(up.url);
    expect(url.hostname).toBe('erp-files-test.s3.eu-central-1.amazonaws.com');
    expect(url.pathname).toBe(`/t/${r.tenantId}/${r.fileId}`);
    const q = queryOf(up.url);
    expect(q['X-Amz-Expires']).toBe('600');
    expect(q['X-Amz-SignedHeaders']?.split(';')).toEqual([
      'content-length',
      'content-type',
      'host',
      'if-none-match',
      'x-amz-checksum-sha256',
    ]);
    expect(q['X-Amz-Credential']).toMatch(/^AKIAIOSFODNN7EXAMPLE\/\d{8}\/eu-central-1\/s3\//);
    // The checksum is a header the browser must send, never a query parameter.
    expect(q['x-amz-checksum-sha256']).toBeUndefined();
    const checksum = Buffer.from(sha, 'hex').toString('base64');
    expect(up.method).toBe('PUT');
    expect(up.headers).toEqual({
      'content-type': 'application/pdf',
      'if-none-match': '*',
      'x-amz-checksum-sha256': checksum,
    });
    const left = Date.parse(up.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(598_000);
    expect(left).toBeLessThanOrEqual(600_000);
    // The secret never appears in the link.
    expect(up.url).not.toContain('wJalrXUtnFEMI');
  });

  it('the GET carries the type, disposition and cache-control overrides', async () => {
    useS3Store('erp-files-test');
    const store = objectStore() as ObjectStore;
    const r = ref();
    const pdf = await store.signDownload({
      ...r,
      fileName: 'Offer 12.pdf',
      contentType: 'application/pdf',
      inline: true,
      expiresInS: 60,
    });
    const q = queryOf(pdf.url);
    expect(new URL(pdf.url).pathname).toBe(`/t/${r.tenantId}/${r.fileId}`);
    expect(q['X-Amz-Expires']).toBe('60');
    expect(q['response-content-type']).toBe('application/pdf');
    expect(q['response-content-disposition']).toBe(
      `inline; filename="Offer 12.pdf"; filename*=UTF-8''Offer%2012.pdf`,
    );
    expect(q['response-cache-control']).toBe('private, no-store');

    // Inline is honoured only for the inline types; everything else is an octet-stream download.
    for (const [contentType, inline] of [
      ['text/html', true],
      ['image/svg+xml', true],
      ['application/pdf', false],
      ['text/plain', false],
    ] as const) {
      const link = await store.signDownload({
        ...r,
        fileName: 'page.html',
        contentType,
        inline,
        expiresInS: 60,
      });
      const lq = queryOf(link.url);
      expect(lq['response-content-type']).toBe('application/octet-stream');
      expect(lq['response-content-disposition']).toMatch(/^attachment; /);
      expect(lq['response-cache-control']).toBe('private, no-store');
    }
  });
});

describe('S3 reads and deletes (fake client)', () => {
  it('maps stat, ranges, missing objects and a tenant removal over several pages', async () => {
    const sent: { name: string; input: Record<string, unknown> }[] = [];
    const tenantId = newId();
    const fileId = newId();
    const keys = Array.from({ length: 3 }, () => `t/${tenantId}/${newId()}`);
    const client = {
      async send(command: { constructor: { name: string }; input: Record<string, unknown> }) {
        sent.push({ name: command.constructor.name, input: command.input });
        if (command instanceof HeadObjectCommand) {
          if (command.input.Key !== `t/${tenantId}/${fileId}`) {
            throw Object.assign(new Error('https://bucket/?X-Amz-Signature=secret'), {
              name: 'NotFound',
              $metadata: { httpStatusCode: 404 },
            });
          }
          return {
            ContentLength: 5,
            ContentType: 'text/plain',
            ChecksumSHA256: Buffer.from('ab'.repeat(32), 'hex').toString('base64'),
          };
        }
        if (command instanceof GetObjectCommand) {
          if (command.input.Range === 'bytes=10-19') {
            throw Object.assign(new Error('range'), {
              name: 'InvalidRange',
              $metadata: { httpStatusCode: 416 },
            });
          }
          return { Body: { transformToByteArray: async () => bytesOf('hello') } };
        }
        if (command instanceof ListObjectsV2Command) {
          return command.input.ContinuationToken
            ? { Contents: [{ Key: keys[2] }], IsTruncated: false }
            : {
                Contents: [{ Key: keys[0] }, { Key: keys[1] }],
                IsTruncated: true,
                NextContinuationToken: 'next',
              };
        }
        if (command instanceof DeleteObjectsCommand) return {};
        throw Object.assign(new Error('denied https://bucket.s3.amazonaws.com/?sig=secret'), {
          name: 'AccessDenied',
          $metadata: { httpStatusCode: 403 },
        });
      },
    };
    const store = createS3ObjectStore({ bucket: 'b', client });
    expect(await store.stat({ tenantId, fileId })).toEqual({
      size: 5,
      contentType: 'text/plain',
      sha256: 'ab'.repeat(32),
    });
    expect(await store.stat({ tenantId, fileId: newId() })).toBeNull();
    expect(await store.readRange({ tenantId, fileId, from: 0, to: 4096 })).toEqual(
      bytesOf('hello'),
    );
    expect(sent.at(-1)?.input).toMatchObject({ Range: 'bytes=0-4095' });
    expect(await store.readRange({ tenantId, fileId, from: 10, to: 20 })).toEqual(
      new Uint8Array(0),
    );
    await store.removeTenant(tenantId);
    const lists = sent.filter((s) => s.name === 'ListObjectsV2Command');
    expect(lists.map((l) => l.input.Prefix)).toEqual([`t/${tenantId}/`, `t/${tenantId}/`]);
    const deleted = sent
      .filter((s) => s.name === 'DeleteObjectsCommand')
      .flatMap((s) => (s.input.Delete as { Objects: { Key: string }[] }).Objects.map((o) => o.Key));
    expect(deleted).toEqual(keys);
    // An S3 error becomes a store error with no URL or signature in it.
    const error = await refusal(() => store.remove({ tenantId, fileId }));
    expect(error.code).toBe('store_failed');
    expect(error.message).toBe('object-store: remove failed: AccessDenied (403)');
  });

  it('a read: only NoSuchKey is a missing object, every other 404 is a failure; a HEAD cannot tell (T15DS5b)', async () => {
    const xml = (code: string) =>
      `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>m</Message></Error>`;
    let answer: { type?: string; body: string } = { body: '' };
    const server = createServer((_req, res) => {
      res.writeHead(404, answer.type ? { 'content-type': answer.type } : {});
      res.end(answer.body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const client = new S3Client({
      region: 'eu-north-1',
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      forcePathStyle: true,
      credentials: { accessKeyId: 'k', secretAccessKey: 's' },
    });
    try {
      const store = createS3ObjectStore({ bucket: 'b', client });
      const ref = { tenantId: newId(), fileId: newId() };
      const reads = [
        () => store.read(ref),
        () => store.readRange({ ...ref, from: 0, to: 5 }),
        () => store.readShared('p/finder/one.bin'),
      ];
      answer = { type: 'application/xml', body: xml('NoSuchKey') };
      for (const read of reads) expect(await read()).toBeNull();
      expect(await store.stat(ref)).toBeNull();
      for (const other of [
        { body: '' },
        { type: 'text/html', body: '<html><body><h1>404 Not Found</h1></body></html>' },
        { type: 'text/html', body: '404 page not found' },
        { type: 'application/json', body: '{"error":"not found"}' },
        { type: 'application/xml', body: '' },
        ...['NoSuchBucket', 'NoSuchAccessPoint', 'NoSuchVersion', 'NotFound', 'SomethingNew'].map(
          (code) => ({ type: 'application/xml', body: xml(code) }),
        ),
      ]) {
        answer = other;
        for (const read of reads) {
          const error = await refusal(read);
          expect([error.code, other.body], error.message).toEqual(['store_failed', other.body]);
        }
        // The answer to a HEAD has no body: this null proves nothing, and `stat` says so.
        expect(await store.stat(ref)).toBeNull();
      }
    } finally {
      client.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('a write ends with its signal and is not tried again (TAS3S05)', async () => {
    // A store that takes the request and never answers.
    let asked = 0;
    let reached = () => {};
    const arrived = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const server = createServer(() => {
      asked += 1;
      reached();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const client = new S3Client({
      region: 'eu-north-1',
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      forcePathStyle: true,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    try {
      const store = createS3ObjectStore({ bucket: 'b', client });
      const stop = new AbortController();
      const write = refusal(() =>
        store.write({
          tenantId: newId(),
          fileId: newId(),
          contentType: 'audio/webm',
          bytes: bytesOf('sound'),
          signal: stop.signal,
        }),
      );
      await arrived;
      stop.abort();
      expect((await write).message).toBe('object-store: write failed: AbortError');
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(asked).toBe(1);
    } finally {
      client.destroy();
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('Content-Disposition', () => {
  it('keeps the name in filename* and an ASCII form that cannot break the header', () => {
    expect(contentDisposition('attachment', 'Résumé "final"\r\n.pdf')).toBe(
      `attachment; filename="R_sum_ _final___.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22final%22__.pdf`,
    );
    expect(contentDisposition('attachment', '../../etc/passwd')).toBe(
      `attachment; filename=".._.._etc_passwd"; filename*=UTF-8''.._.._etc_passwd`,
    );
    expect(contentDisposition('inline', '')).toBe(`inline; filename="file"; filename*=UTF-8''file`);
  });
});

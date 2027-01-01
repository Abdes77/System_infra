// The ops store (design part 11, 2.15): only the two key shapes (and the writer's `.pending`)
// pass, checked before any input or output; links open exactly their key for 15 minutes; the
// local route exists only outside production; `removeExports` touches `exports/<tenant>/` only.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createS3Client, signLinkToken } from '@erp/server/adapters';
import { Hono } from 'hono';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { mountOpsLocalRoute } from '../../src/lifecycle/ops-local-route.ts';
import {
  createLocalOpsStore,
  createS3OpsStore,
  exportKey,
  type LocalOpsStore,
  OPS_LINK_SECONDS,
  type OpsStore,
  opsStore,
  retainedKey,
} from '../../src/lifecycle/ops-store.ts';
import { adminTestApp } from '../../src/testing.ts';
import { fakeS3, tempDir } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const A = newId();
const B = newId();
const OP = newId();
const T0 = new Date('2026-12-19T10:00:00.000Z');

const devEnv = (dir: string): void => {
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('OPS_DIR', dir);
};
const production = (): void => {
  vi.stubEnv('NODE_ENV', 'production');
};

/** Every key shape the store must refuse. */
const REFUSED: unknown[] = [
  '',
  `t/${A}/${newId()}`,
  `t/${A}/x.jsonl.gz`,
  `retained/${A}/audit/../../${B}/audit/x.jsonl.gz`,
  `retained/${A}/../${B}/audit/x.jsonl.gz`,
  `exports/${A}/../${B}/${OP}.tar.gz`,
  `exports/${A}/../../t/${A}/${OP}.tar.gz`,
  `retained/${A}/${B}/x.jsonl.gz`,
  `exports/${A}/${B}/${OP}.tar.gz`,
  `retained/${A.toUpperCase()}/audit/x.jsonl.gz`,
  `exports/${A}/${OP.toUpperCase()}.tar.gz`,
  `retained/${A}/Audit/x.jsonl.gz`,
  `RETAINED/${A}/audit/x.jsonl.gz`,
  `/retained/${A}/audit/x.jsonl.gz`,
  `./retained/${A}/audit/x.jsonl.gz`,
  `retained/${A}/audit/x/y.jsonl.gz`,
  `retained/${A}/audit/.jsonl.gz`,
  `retained/${A}/audit/${'x'.repeat(121)}.jsonl.gz`,
  `retained/${A}/audit/x.jsonl`,
  `retained/${A}/audit/x.json.gz`,
  `retained/${A}/audit/x y.jsonl.gz`,
  `retained/${A}/audit/x.jsonl.gz\n`,
  `retained/${A}/audit/x.jsonl.gz/..`,
  `retained/${A}/audit/x.jsonl.gz.pending.pending`,
  `retained/${A}/x.jsonl.gz`,
  // Each kind has its one form: the bundles of stored files a tar, every other JSON lines.
  `retained/${A}/documentfiles/x.jsonl.gz`,
  `retained/${A}/audit/x.tar.gz`,
  `retained/${A}/documents/x.tar.gz`,
  `retained/not-a-uuid/audit/x.jsonl.gz`,
  `exports/${A}/${OP}.tar`,
  `exports/${A}/${OP}.jsonl.gz`,
  `exports/${A}/x.tar.gz`,
  `exports/${A}.tar.gz`,
  `exports/${A}/`,
  `retained/${A}/`,
  null,
  undefined,
  42,
];

function stores(): { local: LocalOpsStore; s3: OpsStore; fake: ReturnType<typeof fakeS3> } {
  const fake = fakeS3();
  return {
    local: createLocalOpsStore({ dir: tempDir(), secret: 'test-secret', now: () => T0 }),
    s3: createS3OpsStore({
      bucket: 'erp-ops-test',
      client: fake,
      presign: async () => 'https://example.invalid/',
      now: () => T0,
    }),
    fake,
  };
}

/** Each call of a store method with `key` in the key's place. */
function callsWith(store: OpsStore, key: unknown): (() => Promise<unknown>)[] {
  const k = key as string;
  const bytes = new Uint8Array([1, 2, 3]);
  const calls: (() => Promise<unknown>)[] = [
    () => store.put(k, bytes),
    () => store.remove(k),
    () => store.stat(k),
    () => store.read(k),
    () => store.readRange(k, 0, 2),
    () => store.signGet(k, 'export.tar.gz'),
  ];
  if (store.kind === 's3') {
    calls.push(
      () => store.createMultipart(k),
      () => store.uploadPart(k, 'u', 1, bytes),
      () => store.completeMultipart(k, 'u', [{ partNumber: 1, etag: 'e' }]),
      () => store.abortMultipart(k, 'u'),
    );
  } else {
    calls.push(
      () => store.resetPending(k, 0),
      () => store.writePending(k, 0, bytes),
      () => store.promotePending(k, 0, 0),
    );
  }
  return calls;
}

/** Whether a call throws a TypeError synchronously or as a rejection. */
async function refusedWithTypeError(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
  } catch (e) {
    return e instanceof TypeError;
  }
  return false;
}

describe('keys', () => {
  it('builds the two key shapes and refuses others', () => {
    expect(retainedKey(A, 'audit', '2026-01-deletion-x')).toBe(
      `retained/${A}/audit/2026-01-deletion-x.jsonl.gz`,
    );
    expect(retainedKey(A, 'documents', 'x')).toBe(`retained/${A}/documents/x.jsonl.gz`);
    expect(retainedKey(A, 'documentfiles', 'x')).toBe(`retained/${A}/documentfiles/x.tar.gz`);
    expect(exportKey(A, OP)).toBe(`exports/${A}/${OP}.tar.gz`);
    expect(() => retainedKey(A, '..', 'x')).toThrow(TypeError);
    expect(() => retainedKey(A, 'audit', '../x')).toThrow(TypeError);
    expect(() => exportKey(B.toUpperCase(), OP)).toThrow(TypeError);
  });

  it('refuses every other key shape in every method of both stores, before any input or output', async () => {
    const { local, s3, fake } = stores();
    for (const store of [local, s3]) {
      for (const key of REFUSED) {
        for (const call of callsWith(store, key)) {
          expect(await refusedWithTypeError(call), `${store.kind} ${String(key)}`).toBe(true);
        }
      }
    }
    expect(fake.commands).toEqual([]);
    expect(readdirSync(local.dir)).toEqual([]);
  });

  it('takes the writer’s .pending key for objects but never for links or uploads', async () => {
    const { local, s3, fake } = stores();
    const pending = `${exportKey(A, OP)}.pending`;
    for (const store of [local, s3]) {
      await store.put(pending, new Uint8Array([7]));
      expect(await store.stat(pending)).toEqual({ size: 1 });
      expect(await refusedWithTypeError(() => store.signGet(pending, 'x.tar.gz'))).toBe(true);
      await store.remove(pending);
      expect(await store.stat(pending)).toBeNull();
    }
    expect(
      await refusedWithTypeError(() =>
        (s3 as never as { createMultipart(k: string): Promise<string> }).createMultipart(pending),
      ),
    ).toBe(true);
    expect(fake.commands.map((c) => c.name)).not.toContain('CreateMultipartUploadCommand');
  });

  it('removeExports refuses a tenant id that is not a lower-case uuid', async () => {
    const { local, s3, fake } = stores();
    for (const store of [local, s3]) {
      for (const id of ['', '..', `${A}/..`, A.toUpperCase(), '*', null]) {
        expect(await refusedWithTypeError(() => store.removeExports(id as string))).toBe(true);
      }
    }
    expect(fake.commands).toEqual([]);
  });
});

describe('choice of store', () => {
  it('S3 with a bucket, the local stand-in outside production, none in production', () => {
    const dir = tempDir();
    devEnv(dir);
    const local = opsStore();
    expect(local?.kind).toBe('local');
    expect((local as LocalOpsStore).dir).toBe(dir);
    vi.stubEnv('OPS_S3_BUCKET', 'erp-ops-test');
    vi.stubEnv('VANYRE_AWS_ACCESS_KEY_ID', 'AKIAIOSFODNN7EXAMPLE');
    vi.stubEnv('VANYRE_AWS_SECRET_ACCESS_KEY', 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
    expect(opsStore()?.kind).toBe('s3');
    vi.stubEnv('OPS_S3_BUCKET', '');
    production();
    expect(opsStore()).toBeNull();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ENV', 'production');
    expect(opsStore()).toBeNull();
  });
});

describe('removeExports', () => {
  it('removes exports/<tenant>/ only, and aborts that tenant’s unfinished uploads', async () => {
    const { local, s3, fake } = stores();
    const keep = [
      exportKey(B, OP),
      retainedKey(A, 'audit', '2026-01'),
      retainedKey(B, 'audit', 'x'),
    ];
    const gone = [exportKey(A, OP), exportKey(A, newId()), `${exportKey(A, newId())}.pending`];
    for (const store of [local, s3]) {
      for (const key of [...keep, ...gone]) await store.put(key, new Uint8Array([1]));
    }
    const open = await (
      s3 as never as { createMultipart(k: string): Promise<string> }
    ).createMultipart(exportKey(A, newId()));
    const other = await (
      s3 as never as { createMultipart(k: string): Promise<string> }
    ).createMultipart(exportKey(B, newId()));
    // An object under the prefix that is no key of the store is left alone.
    fake.objects.set(`exports/${A}/stray`, Buffer.from('x'));
    for (const store of [local, s3]) {
      await store.removeExports(A);
      for (const key of keep) expect(await store.stat(key), key).toEqual({ size: 1 });
      for (const key of gone) expect(await store.stat(key), key).toBeNull();
    }
    expect(fake.uploads.has(open)).toBe(false);
    expect(fake.uploads.has(other)).toBe(true);
    expect(fake.objects.has(`exports/${A}/stray`)).toBe(true);
    expect(existsSync(join(local.dir, 'exports', B))).toBe(true);
  });
});

describe('links', () => {
  it('S3: a presigned GET of exactly the key, 15 minutes, as an attachment that is not stored', async () => {
    const store = createS3OpsStore({
      bucket: 'erp-ops-test',
      client: createS3Client({
        region: 'eu-central-1',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      }),
      now: () => T0,
    });
    const key = exportKey(A, OP);
    const link = await store.signGet(key, 'export.tar.gz');
    const url = new URL(link.url);
    expect(url.hostname).toBe('erp-ops-test.s3.eu-central-1.amazonaws.com');
    expect(decodeURIComponent(url.pathname)).toBe(`/${key}`);
    const q = Object.fromEntries(url.searchParams.entries());
    expect(q['X-Amz-Expires']).toBe(String(OPS_LINK_SECONDS));
    expect(q['X-Amz-Date']).toBe('20261219T100000Z');
    expect(q['response-content-disposition']).toContain('attachment');
    expect(q['response-content-disposition']).toContain('export.tar.gz');
    expect(q['response-cache-control']).toBe('private, no-store');
    expect(link.expiresAt).toBe('2026-12-19T10:15:00.000Z');
  });

  it('local: a token opens its key until 15 minutes have passed (injected clock)', async () => {
    let now = T0;
    const store = createLocalOpsStore({ dir: tempDir(), secret: 's', now: () => now });
    const key = retainedKey(A, 'audit', '2026-01-archive');
    const link = await store.signGet(key, 'audit-2026-01.jsonl.gz');
    expect(link.expiresAt).toBe('2026-12-19T10:15:00.000Z');
    const token = link.url.slice('/api/ops/local/'.length);
    expect(store.openLink(token)).toEqual({ key, fileName: 'audit-2026-01.jsonl.gz' });
    now = new Date(T0.getTime() + (OPS_LINK_SECONDS - 1) * 1000);
    expect(store.openLink(token)?.key).toBe(key);
    now = new Date(T0.getTime() + OPS_LINK_SECONDS * 1000);
    expect(store.openLink(token)).toBeNull();
  });

  it('local: a token for tenant A’s key cannot be turned into one for B’s prefix', async () => {
    const store = createLocalOpsStore({ dir: tempDir(), secret: 's', now: () => T0 });
    const keyA = exportKey(A, OP);
    const token = (await store.signGet(keyA, 'a.tar.gz')).url.slice('/api/ops/local/'.length);
    const [payload, mac] = token.split('.') as [string, string];
    const facts = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const forged = Buffer.from(JSON.stringify({ ...facts, k: exportKey(B, OP) })).toString(
      'base64url',
    );
    expect(store.openLink(`${forged}.${mac}`)).toBeNull();
    // Nor with a valid signature of another secret or of the files store's domain.
    expect(
      store.openLink(signLinkToken('other', 'erp-ops-local.v1', { ...facts, k: exportKey(B, OP) })),
    ).toBeNull();
    expect(store.openLink(signLinkToken('s', 'erp-files-local.v1', facts))).toBeNull();
    // A token that names something other than a store key is refused even when signed.
    expect(
      store.openLink(signLinkToken('s', 'erp-ops-local.v1', { ...facts, k: `t/${A}/${OP}` })),
    ).toBeNull();
    expect(
      store.openLink(signLinkToken('s', 'erp-ops-local.v1', { ...facts, k: `${keyA}.pending` })),
    ).toBeNull();
    expect(store.openLink(signLinkToken('s', 'erp-ops-local.v1', facts))?.key).toBe(keyA);
    expect(store.openLink(`${token}x`)).toBeNull();
    expect(store.openLink(token.replace('.', '..'))).toBeNull();
  });
});

describe('the local route', () => {
  async function seeded(): Promise<{ dir: string; keyA: string; keyB: string; tokenA: string }> {
    const dir = tempDir();
    devEnv(dir);
    const store = createLocalOpsStore({ dir });
    const keyA = exportKey(A, OP);
    const keyB = exportKey(B, OP);
    await store.put(keyA, new Uint8Array(Buffer.from('tenant A')));
    await store.put(keyB, new Uint8Array(Buffer.from('tenant B')));
    const tokenA = (await store.signGet(keyA, 'export A.tar.gz')).url;
    return { dir, keyA, keyB, tokenA };
  }

  it('serves exactly the token’s key on the admin app, before the sign-in and the gate', async () => {
    const { tokenA } = await seeded();
    const app = adminTestApp({ session: null });
    const res = await app.get(tokenA);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('tenant A');
    expect(res.headers.get('content-type')).toBe('application/gzip');
    expect(res.headers.get('content-length')).toBe('8');
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('content-disposition')).toContain('export A.tar.gz');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    // Tampered, unknown and missing-file tokens answer 404.
    expect((await app.get(`${tokenA}x`)).status).toBe(404);
    expect((await app.get('/api/ops/local/nothing')).status).toBe(404);
  });

  it('a token of one key never opens another, and an expired one opens nothing', async () => {
    const { dir, tokenA } = await seeded();
    const app = new Hono();
    expect(mountOpsLocalRoute(app)).toBe(true);
    const token = tokenA.slice('/api/ops/local/'.length);
    const [payload, mac] = token.split('.') as [string, string];
    const facts = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const toB = Buffer.from(JSON.stringify({ ...facts, k: exportKey(B, OP) })).toString(
      'base64url',
    );
    expect((await app.request(`/api/ops/local/${toB}.${mac}`)).status).toBe(404);
    expect(await (await app.request(tokenA)).text()).toBe('tenant A');
    // The same link once its 15 minutes passed.
    const later = new Hono();
    mountOpsLocalRoute(later, {
      store: () =>
        createLocalOpsStore({ dir, now: () => new Date(Date.now() + OPS_LINK_SECONDS * 1000) }),
    });
    expect((await later.request(tokenA)).status).toBe(404);
  });

  it('is refused in production: not mounted, and a mounted one answers 404', async () => {
    const { tokenA } = await seeded();
    const mounted = new Hono();
    expect(mountOpsLocalRoute(mounted)).toBe(true);
    production();
    expect((await mounted.request(tokenA)).status).toBe(404);
    const fresh = new Hono();
    expect(mountOpsLocalRoute(fresh)).toBe(false);
    expect((await fresh.request(tokenA)).status).toBe(404);
    // With a bucket the stand-in is off too.
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('OPS_S3_BUCKET', 'erp-ops-test');
    expect((await mounted.request(tokenA)).status).toBe(404);
  });
});

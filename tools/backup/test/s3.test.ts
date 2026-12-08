// The `s3` driver of the store with an injected client and upload (no AWS account in the build):
// what a put sends (bucket, key, Object Lock mode and retain-until date, storage class, the
// condition and the tag), an existing key refused before anything is uploaded, list across pages,
// remove refused without a request, and S3 errors passed on without URLs or credentials.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bucketOf, s3Driver } from '../s3.mjs';
import { drivers, openStore } from '../store.mjs';
import { awsError, fakeS3 } from './fake-s3.ts';
import { tempFolder } from './support.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-01T02:00:00.000Z');
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function fresh(options: { pageSize?: number } = {}) {
  const s3 = fakeS3(options);
  const store = openStore(`s3://${s3.bucket}`, {
    client: s3.client,
    upload: s3.upload,
    now: () => NOW,
  });
  return { s3, store };
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? `no code: ${(e as Error).message}`;
  }
  return 'resolved';
}

describe('s3 driver: put', () => {
  it('registers under the scheme s3 and takes s3://<bucket> only', async () => {
    expect(drivers.s3).toBe(s3Driver);
    expect(bucketOf('s3://erp-copies')).toBe('erp-copies');
    expect(bucketOf('s3://erp-copies/')).toBe('erp-copies');
    for (const spec of ['s3://', 's3://Bad_Bucket', 's3://erp-copies/daily', 's3:erp-copies']) {
      expect(() => openStore(spec, { client: fakeS3().client }), spec).toThrow(
        expect.objectContaining({ code: 'BAD_SPEC' }),
      );
    }
  });

  it('a daily copy: asks for the key, then one upload with lock, date, class, condition and tag', async () => {
    const { s3, store } = fresh();
    const result = await store.put('crm/daily/2026-12-01.dump', { body: 'dump bytes' });

    const until = new Date(NOW.getTime() + 30 * DAY);
    expect(result).toEqual({ key: 'crm/daily/2026-12-01.dump', size: 10, retainUntil: until });
    expect(s3.uploads).toHaveLength(1);
    const { Body, ...params } = s3.uploads[0];
    expect(params).toEqual({
      Bucket: 'erp-copies',
      Key: 'crm/daily/2026-12-01.dump',
      ObjectLockMode: 'COMPLIANCE',
      ObjectLockRetainUntilDate: until,
      StorageClass: 'STANDARD_IA',
      IfNoneMatch: '*',
      Tagging: 'copy=daily',
    });
    expect(String(Body)).toBe('dump bytes');
    // Only look-ups went out before the upload, and they asked for this key.
    expect(s3.sent.map((c) => c.name)).toEqual(['HeadObjectCommand', 'HeadObjectCommand']);
    expect(s3.sent.every((c) => c.input.Key === 'crm/daily/2026-12-01.dump')).toBe(true);
    expect(s3.sent.every((c) => c.input.Bucket === 'erp-copies')).toBe(true);
  });

  it('a monthly copy from a file: retained 93 days and tagged copy=monthly; the sidecar likewise', async () => {
    const { s3, store } = fresh();
    const { dir, remove } = tempFolder('s3');
    cleanups.push(remove);
    const file = join(dir, 'crm.dump');
    writeFileSync(file, Buffer.alloc(4096, 7));

    const until = new Date(NOW.getTime() + 93 * DAY);
    const result = await store.put('crm/monthly/2026-12.dump', { file });
    expect(result).toEqual({ key: 'crm/monthly/2026-12.dump', size: 4096, retainUntil: until });
    await store.put('crm/monthly/2026-12.dump.json', { body: '{}' });

    expect(s3.uploads.map((u) => [u.Key, u.Tagging, u.ObjectLockRetainUntilDate])).toEqual([
      ['crm/monthly/2026-12.dump', 'copy=monthly', until],
      ['crm/monthly/2026-12.dump.json', 'copy=monthly', until],
    ]);
    expect(s3.objects.get('crm/monthly/2026-12.dump')?.body.equals(Buffer.alloc(4096, 7))).toBe(
      true,
    );
  });

  it('an existing key is refused (KEY_EXISTS) before upload is called, through the store and the driver', async () => {
    const { s3, store } = fresh();
    s3.seed('crm/daily/2026-12-01.dump', 'the first copy');
    expect(await code(store.put('crm/daily/2026-12-01.dump', { body: 'another' }))).toBe(
      'KEY_EXISTS',
    );
    const driver = s3Driver(`//${s3.bucket}`, { client: s3.client, upload: s3.upload });
    const retainUntil = new Date(NOW.getTime() + 30 * DAY);
    expect(
      await code(driver.put('crm/daily/2026-12-01.dump', { body: 'another' }, { retainUntil })),
    ).toBe('KEY_EXISTS');
    expect(s3.uploads).toHaveLength(0);
    expect(s3.objects.get('crm/daily/2026-12-01.dump')?.body.toString()).toBe('the first copy');
  });

  it('a key that appears between the look-up and the upload is refused by the condition', async () => {
    const { s3, store } = fresh();
    const upload = s3.upload;
    const racing = openStore(`s3://${s3.bucket}`, {
      client: s3.client,
      now: () => NOW,
      upload: async (params: Parameters<typeof upload>[0]) => {
        s3.seed(params.Key, 'written by someone else meanwhile');
        return upload(params);
      },
    });
    expect(await code(racing.put('crm/daily/2026-12-01.dump', { body: 'mine' }))).toBe(
      'KEY_EXISTS',
    );
    expect(s3.uploads[0].IfNoneMatch).toBe('*');
    expect(s3.objects.get('crm/daily/2026-12-01.dump')?.body.toString()).toBe(
      'written by someone else meanwhile',
    );
    // 409 (a concurrent change won) counts the same.
    const conflict = openStore(`s3://${s3.bucket}`, {
      client: s3.client,
      now: () => NOW,
      upload: async () => {
        throw awsError('ConditionalRequestConflict', 409, 'conflict');
      },
    });
    expect(await code(conflict.put('crm/daily/2026-12-02.dump', { body: 'x' }))).toBe('KEY_EXISTS');
    expect(await code(store.head('crm/daily/2026-12-02.dump'))).toBe('resolved');
  });
});

describe('s3 driver: read, get, head, list', () => {
  it('reads, copies to a file (0600) and heads a key; a missing key is null or NOT_FOUND', async () => {
    const { s3, store } = fresh();
    await store.put('crm/daily/2026-12-01.dump', { body: 'the dump' });
    await store.put('crm/daily/2026-12-01.dump.json', { body: '{"version":1}' });

    expect((await store.read('crm/daily/2026-12-01.dump.json')).toString()).toBe('{"version":1}');
    const { dir, remove } = tempFolder('s3-get');
    cleanups.push(remove);
    const out = join(dir, 'copy.dump');
    await store.get('crm/daily/2026-12-01.dump', out);
    expect(readFileSync(out, 'utf8')).toBe('the dump');
    expect(statSync(out).mode & 0o777).toBe(0o600);
    expect(await store.head('crm/daily/2026-12-01.dump')).toEqual({
      size: 8,
      retainUntil: new Date(NOW.getTime() + 30 * DAY),
    });

    expect(await store.head('crm/daily/2026-11-30.dump')).toBeNull();
    expect(await code(store.read('crm/daily/2026-11-30.dump'))).toBe('NOT_FOUND');
    expect(await code(store.get('crm/daily/2026-11-30.dump', out))).toBe('NOT_FOUND');
    const names = s3.sent.map((c) => c.name);
    expect(names).toContain('GetObjectCommand');
    expect(names).toContain('HeadObjectCommand');
  });

  it('list follows every page and passes the prefix', async () => {
    const { s3, store } = fresh({ pageSize: 2 });
    const keys = [
      'crm/daily/2026-11-28.dump',
      'crm/daily/2026-11-29.dump',
      'crm/daily/2026-11-30.dump',
      'crm/daily/2026-12-01.dump',
      'crm/monthly/2026-12.dump',
    ];
    for (const k of keys) s3.seed(k, k);
    s3.seed('other/daily/2026-12-01.dump', 'x');

    expect(await store.list('crm/')).toEqual(keys);
    const lists = s3.sent.filter((c) => c.name === 'ListObjectsV2Command');
    expect(lists.map((c) => [c.input.Prefix, c.input.ContinuationToken])).toEqual([
      ['crm/', undefined],
      ['crm/', '2'],
      ['crm/', '4'],
    ]);
    expect(await store.list()).toEqual([...keys, 'other/daily/2026-12-01.dump']);
  });
});

describe('s3 driver: remove and errors', () => {
  it('remove sends nothing and rejects with DELETE_REFUSED', async () => {
    const s3 = fakeS3();
    s3.seed('crm/daily/2026-12-01.dump', 'the copy', new Date('2026-01-01T00:00:00Z'));
    const driver = s3Driver(`//${s3.bucket}`, { client: s3.client, upload: s3.upload });
    expect(await code(driver.remove('crm/daily/2026-12-01.dump'))).toBe('DELETE_REFUSED');
    expect(s3.sent).toHaveLength(0);

    // Through the store, after the retain-until date: only the look-up goes out, no delete.
    const store = openStore(`s3://${s3.bucket}`, {
      client: s3.client,
      upload: s3.upload,
      now: () => NOW,
    });
    expect(await code(store.remove('crm/daily/2026-12-01.dump'))).toBe('DELETE_REFUSED');
    expect(s3.sent.map((c) => c.name)).toEqual(['HeadObjectCommand']);
    expect(s3.objects.has('crm/daily/2026-12-01.dump')).toBe(true);
  });

  it('an S3 error is passed on without URL, host or credential', async () => {
    const { s3, store } = fresh();
    const secret =
      'Request to https://erp-copies.s3.eu-north-1.amazonaws.com/crm?X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20261201 ' +
      'failed; Signature=0123456789abcdef host erp-copies.s3.eu-north-1.amazonaws.com key ASIAIOSFODNN7EXAMPLE';
    for (const run of [
      () => store.head('crm/daily/2026-12-01.dump'),
      () => store.read('crm/daily/2026-12-01.dump'),
      () => store.list(),
    ]) {
      s3.state.failNext = Object.assign(awsError('InternalError', 500, secret), {
        $response: {
          headers: { authorization: 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE' },
        },
      });
      let caught: unknown;
      try {
        await run();
      } catch (e) {
        caught = e;
      }
      const e = caught as Error & { code?: string; cause?: unknown; $response?: unknown };
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBe('S3_FAILED');
      expect(e.message).toMatch(/InternalError \(HTTP 500\)/);
      const all = `${e.message}\n${e.stack}\n${JSON.stringify(e)}`;
      for (const bad of [
        'https://',
        'amazonaws',
        'AKIA',
        'ASIA',
        'Signature=0123',
        'Credential=',
      ]) {
        expect(all, bad).not.toContain(bad);
      }
      expect(e.cause).toBeUndefined();
      expect(e.$response).toBeUndefined();
    }

    const failing = openStore(`s3://${s3.bucket}`, {
      client: s3.client,
      now: () => NOW,
      upload: async () => {
        throw awsError('AccessDenied', 403, `denied at ${'https://erp-copies.s3.amazonaws.com/x'}`);
      },
    });
    let caught: Error | undefined;
    try {
      await failing.put('crm/daily/2026-12-01.dump', { body: 'x' });
    } catch (e) {
      caught = e as Error;
    }
    expect((caught as { code?: string }).code).toBe('S3_FAILED');
    expect(caught?.message).toMatch(/AccessDenied \(HTTP 403\)/);
    expect(caught?.message).not.toContain('amazonaws');
  });
});

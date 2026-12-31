// Shared reading (design part 39, section 9.2; TLFCS07): `readShared` of both stores answers the
// files under `p/finder/` byte for byte, and refuses every other key before anything is sent to
// S3 or asked of the disk. The attack cases with tenants' files are in
// test/isolation/finder-shared.test.ts.
import { execFileSync } from 'node:child_process';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Every call of the disk the store makes, in order: the function and its first argument. */
const disk = vi.hoisted(() => [] as string[]);
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(
    Object.entries(actual).map(([name, value]) => [
      name,
      typeof value === 'function'
        ? (...args: unknown[]) => {
            disk.push(`${name} ${String(args[0])}`);
            return value(...args);
          }
        : value,
    ]),
  );
});

const {
  createLocalObjectStore,
  createS3ObjectStore,
  MAX_SHARED_BYTES,
  ObjectStoreError,
  sharedKey,
} = await import('../../src/adapters/object-store.ts');
const { bytesOf } = await import('./support.ts');
const { GOOD_KEY, memoryBucket, refusedKeys, s3Error } = await import('./shared-support.ts');

const EVERY_BYTE = Uint8Array.from({ length: 1024 }, (_, i) => (i * 7) % 256);
const REFUSED = refusedKeys(`t/${newId()}/${newId()}`);
const GOOD = [
  GOOD_KEY,
  'p/finder/x',
  'p/finder/0',
  'p/finder/places/2026-12-17.0/no/8-134-74.json.gz',
  'p/finder/places/2026-12-17.0/us/postal-1.json.gz',
  'p/finder/A/b.c/d_e/f-g/h./i-',
  `p/finder/${'z'.repeat(80)}`,
  // the longest: 300 characters
  `p/finder/${['a', 'b', 'c'].map((c) => c.repeat(80)).join('/')}/${'d'.repeat(44)}/e/f`,
];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'erp-shared-'));
  disk.length = 0;
});

/** Puts a file at `key` under the folder of the local store, as the import would. */
function put(key: string, bytes: Uint8Array): string {
  const path = join(dir, key);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  return path;
}

/** Both stores, empty, each with the way to put a file into it. */
function stores() {
  const bucket = memoryBucket();
  return [
    {
      store: createS3ObjectStore({ bucket: 'erp-files-test', client: bucket }),
      put: (key: string, bytes: Uint8Array) => void bucket.objects.set(key, bytes),
    },
    { store: createLocalObjectStore(dir), put },
  ];
}

/** The code and message of the store error a promise fails with. */
async function refusal(run: Promise<unknown>): Promise<{ code: string; message: string }> {
  const e = await run.then(
    () => null,
    (error: unknown) => error,
  );
  expect(e).toBeInstanceOf(ObjectStoreError);
  return { code: (e as { code: string }).code, message: (e as Error).message };
}

const BAD = {
  code: 'bad_input',
  message: 'object-store: a shared key must be p/finder/ and 1 to 6 plain parts',
};

describe('the key of a shared file', () => {
  it('knows at least 60 refused spellings', () => {
    expect(REFUSED.length).toBeGreaterThanOrEqual(60);
  });

  it.each(REFUSED)(
    'refuses $name, with nothing sent to S3 and nothing asked of the disk',
    async ({ key }) => {
      const bucket = memoryBucket();
      const s3 = createS3ObjectStore({ bucket: 'erp-files-test', client: bucket });
      const local = createLocalObjectStore(dir);
      // One message for all of them, so it cannot repeat the key.
      expect(await refusal(s3.readShared(key as string))).toEqual(BAD);
      expect(await refusal(local.readShared(key as string))).toEqual(BAD);
      expect(bucket.sent).toEqual([]);
      expect(disk).toEqual([]);
    },
  );

  it('is used exactly as given', () => {
    for (const key of GOOD) expect(sharedKey(key)).toBe(key);
    expect(Math.max(...GOOD.map((key) => key.length))).toBe(300);
  });
});

describe('reading', () => {
  it('answers every good key byte for byte, on both stores', async () => {
    for (const { store, put: into } of stores()) {
      for (const key of GOOD) {
        // The key itself is part of the bytes, so one file is never taken for another.
        const bytes = new Uint8Array([...bytesOf(key), ...EVERY_BYTE]);
        into(key, bytes);
        expect(await store.readShared(key)).toEqual(bytes);
      }
    }
  });

  it('asks S3 once, for the key as given, in its own bucket, with the limit as the range', async () => {
    const bucket = memoryBucket();
    bucket.objects.set(GOOD_KEY, EVERY_BYTE);
    await createS3ObjectStore({ bucket: 'erp-files-test', client: bucket }).readShared(GOOD_KEY);
    expect(bucket.sent).toEqual([
      {
        name: 'GetObjectCommand',
        input: { Bucket: 'erp-files-test', Key: GOOD_KEY, Range: 'bytes=0-4194304' },
      },
    ]);
  });

  it('opens the one file of the key on disk', async () => {
    const path = put(GOOD_KEY, EVERY_BYTE);
    await createLocalObjectStore(dir).readShared(GOOD_KEY);
    expect(disk.filter((call) => call.startsWith('open '))).toEqual([`open ${realpathSync(path)}`]);
  });

  it('answers null for a missing file and an empty answer for an empty one', async () => {
    for (const { store, put: into } of stores()) {
      expect(await store.readShared(GOOD_KEY)).toBeNull();
      into(GOOD_KEY, new Uint8Array(0));
      expect(await store.readShared(GOOD_KEY)).toEqual(new Uint8Array(0));
      expect(await store.readShared('p/finder/places/other.json.gz')).toBeNull();
      // Below a file and at a folder there is no object, as on S3.
      expect(await store.readShared(`${GOOD_KEY}/x`)).toBeNull();
      expect(await store.readShared('p/finder/places')).toBeNull();
    }
  });

  it('reads a file of 4 MiB and refuses one of a byte more', async () => {
    expect(MAX_SHARED_BYTES).toBe(4_194_304);
    for (const { store, put: into } of stores()) {
      into(GOOD_KEY, new Uint8Array(MAX_SHARED_BYTES));
      expect((await store.readShared(GOOD_KEY))?.byteLength).toBe(MAX_SHARED_BYTES);
      into(GOOD_KEY, new Uint8Array(MAX_SHARED_BYTES + 1));
      expect(await refusal(store.readShared(GOOD_KEY))).toEqual({
        code: 'store_failed',
        message: 'object-store: a shared file is larger than 4194304 bytes',
      });
    }
  });

  it('looks at the size on disk before it reads', async () => {
    // 3 GiB of nothing: more than one buffer holds, so reading it first would fail differently.
    truncateSync(put(GOOD_KEY, new Uint8Array(0)), 3 * 1024 ** 3);
    expect((await refusal(createLocalObjectStore(dir).readShared(GOOD_KEY))).message).toBe(
      'object-store: a shared file is larger than 4194304 bytes',
    );
  });
});

describe('failures', () => {
  it('a refused or broken request to S3 is an error, never "no file", and names no address', async () => {
    const failing = (error: Error) =>
      createS3ObjectStore({
        bucket: 'b',
        client: {
          send: async () => {
            throw error;
          },
        },
      });
    // A bucket that may not be listed answers 403 for a missing key.
    expect(await refusal(failing(s3Error('AccessDenied', 403)).readShared(GOOD_KEY))).toEqual({
      code: 'store_failed',
      message: 'object-store: read failed: AccessDenied (403)',
    });
    expect(await refusal(failing(s3Error('SlowDown', 503)).readShared(GOOD_KEY))).toEqual({
      code: 'store_failed',
      message: 'object-store: read failed: SlowDown (503)',
    });
    expect(await refusal(failing(s3Error('TimeoutError')).readShared(GOOD_KEY))).toEqual({
      code: 'store_failed',
      message: 'object-store: read failed: TimeoutError',
    });
    const cut = createS3ObjectStore({
      bucket: 'b',
      client: {
        send: async () => ({
          Body: {
            transformToByteArray: async () => {
              throw s3Error('ECONNRESET');
            },
          },
        }),
      },
    });
    expect(await refusal(cut.readShared(GOOD_KEY))).toEqual({
      code: 'store_failed',
      message: 'object-store: read failed: ECONNRESET',
    });
  });

  it('on disk, what is no plain file of the folder is an error without a path', async () => {
    const store = createLocalObjectStore(dir);
    const real = put('p/finder/real', EVERY_BYTE);
    const outside = put('outside/file', bytesOf('outside'));
    const at = (name: string) => join(dir, 'p/finder', name);
    symlinkSync(real, at('inside'));
    symlinkSync(outside, at('absolute'));
    symlinkSync('../../outside/file', at('relative'));
    symlinkSync('../../outside', at('folder'));
    symlinkSync('absolute', at('chain'));
    symlinkSync('loop', at('loop'));
    symlinkSync('nowhere', at('dangling'));
    linkSync(outside, at('hard'));
    execFileSync('mkfifo', [at('pipe')]);

    // A link that stays in the folder is a shared file still.
    expect(await store.readShared('p/finder/inside')).toEqual(EVERY_BYTE);
    expect(await store.readShared('p/finder/dangling')).toBeNull();
    const out = 'object-store: a shared file leads out of its folder';
    const plain = 'object-store: a shared file is not a plain file';
    for (const [key, message] of [
      ['p/finder/absolute', out],
      ['p/finder/relative', out],
      ['p/finder/folder', out],
      ['p/finder/folder/file', out],
      ['p/finder/chain', out],
      ['p/finder/loop', 'object-store: read failed: ELOOP'],
      ['p/finder/hard', plain],
      ['p/finder/pipe', plain],
    ] as const) {
      expect(await refusal(store.readShared(key))).toEqual({ code: 'store_failed', message });
    }
  });

  it('refuses when p/finder itself is a link, and reads when the store folder is one', async () => {
    put('outside/file', bytesOf('outside'));
    mkdirSync(join(dir, 'p'));
    symlinkSync('../outside', join(dir, 'p/finder'));
    expect((await refusal(createLocalObjectStore(dir).readShared('p/finder/file'))).code).toBe(
      'store_failed',
    );
    const linked = join(mkdtempSync(join(tmpdir(), 'erp-shared-')), 'store');
    const target = mkdtempSync(join(tmpdir(), 'erp-shared-'));
    symlinkSync(target, linked);
    mkdirSync(join(target, 'p/finder'), { recursive: true });
    writeFileSync(join(target, 'p/finder/file'), EVERY_BYTE);
    expect(await createLocalObjectStore(linked).readShared('p/finder/file')).toEqual(EVERY_BYTE);
  });
});

describe('what the store offers', () => {
  it('is one method more for shared files: no write, size, link, list or removal', () => {
    const methods = [
      'kind',
      'read',
      'readRange',
      'readShared',
      'remove',
      'removeTenant',
      'signDownload',
      'signUpload',
      'stat',
      'write',
    ];
    const [s3, local] = stores();
    expect(Object.keys(s3?.store ?? {}).sort()).toEqual(methods);
    expect(Object.keys(local?.store ?? {}).sort()).toEqual([...methods, 'dir', 'writeOnce'].sort());
  });
});

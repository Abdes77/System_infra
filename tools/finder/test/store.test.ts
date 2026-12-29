// The import's store (TLFCS11): the commands it sends to the bucket, the folder it writes without
// one, what it refuses, and which variables it reads.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import {
  cityPartKey,
  indexFileKey,
  postalPartKey,
  regionPartKey,
  squareFileKey,
} from '../../../packages/server/src/finder/catalogue/format.ts';
import { DATABASE_FILE, openFinderStore } from '../store.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const made = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('@aws-sdk/client-s3', async (importActual) => {
  const actual = await importActual<typeof import('@aws-sdk/client-s3')>();
  class Recorded extends actual.S3Client {
    constructor(config: Record<string, unknown>) {
      super(config);
      made.push(config);
    }
  }
  return { ...actual, S3Client: Recorded };
});

const RELEASE = '2026-12-17.0';
const PREFIX = `p/finder/places/${RELEASE}/`;
const KEY = indexFileKey(RELEASE, 'NO');
const bytes = (text: string) => new Uint8Array(Buffer.from(text));
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const ENV = {
  FINDER_S3_BUCKET: 'the-finder-bucket',
  FINDER_S3_ACCESS_KEY_ID: 'AKIAFINDERFINDER1234',
  FINDER_S3_SECRET_ACCESS_KEY: 'finder-secret',
};
const APP = {
  FILES_S3_BUCKET: 'app-bucket',
  FILES_S3_REGION: 'app-region-1',
  FILES_S3_ACCESS_KEY_ID: 'AKIAAPPAPPAPPAPP1234',
  FILES_S3_SECRET_ACCESS_KEY: 'app-secret',
};

type Command = { input: Record<string, unknown> };
/** A client that records every command and answers with `answer`. */
function recording(answer: (command: Command, at: number) => unknown = () => ({})) {
  const sent: Command[] = [];
  return {
    sent,
    async send(command: unknown) {
      sent.push(command as Command);
      return answer(command as Command, sent.length - 1);
    },
  };
}
const s3Error = (name: string, status?: number, message = 'no') =>
  Object.assign(new Error(message), { name, $metadata: { httpStatusCode: status } });
const throwing = (error: Error) => () => {
  throw error;
};
const open = (client: ReturnType<typeof recording>) => openFinderStore(ENV, { client });

const FIVE_KINDS = [
  squareFileKey(RELEASE, 'US', '14-16383-0-2'),
  squareFileKey(RELEASE, 'NO', '8-135-74'),
  indexFileKey(RELEASE, 'NO'),
  regionPartKey(RELEASE, 'NO', 1),
  postalPartKey(RELEASE, 'SE', 12),
  cityPartKey(RELEASE, 'US', 30),
];

const BAD_KEYS = [
  't/tenant/file',
  `${PREFIX}NO/../../../../t/tenant/file`,
  `p/finder/places/../../t/index.json.gz`,
  `p/other/places/${RELEASE}/NO/index.json.gz`,
  `p/finder/${RELEASE}/NO/index.json.gz`,
  `/${KEY}`,
  `${KEY}\n`,
  `${PREFIX}no/index.json.gz`,
  `${PREFIX}NO/index-0.json.gz`,
  `${PREFIX}NO/regions.json.gz`,
  `${PREFIX}NO/7-1-1.json.gz`,
  `${PREFIX}NO/15-1-1.json.gz`,
  `${PREFIX}NO/8-256-1.json.gz`,
  `${PREFIX}NO/8-01-1.json.gz`,
  `${PREFIX}NO/index.json`,
  `p/finder/places/latest/NO/index.json.gz`,
];

const BAD_RELEASES = [
  '',
  '.',
  '..',
  '*',
  '2026-12-17',
  '2026-12-17.',
  '2026-12-17.0/',
  '2026-12-17.0/..',
  '../2026-12-17.0',
  '2026-12-17.0000',
  '1999-12-17.0',
  '2026-1-17.0',
  ' 2026-12-17.0',
  '2026-12-17.0\n',
  'latest',
];

describe('the bucket', () => {
  it('puts with the checksum and the type, and looks with the checksum on', async () => {
    const data = bytes('packed');
    const checksum = Buffer.from(sha(data), 'hex').toString('base64');
    const client = recording(() => ({ ContentLength: 6, ChecksumSHA256: checksum }));
    const store = open(client);
    expect(store.kind).toBe('s3');
    await store.put(KEY, data, sha(data));
    expect(await store.head(KEY)).toEqual({ size: 6, sha256: sha(data) });
    expect(client.sent[0]).toBeInstanceOf(PutObjectCommand);
    expect(client.sent[0]?.input).toEqual({
      Bucket: 'the-finder-bucket',
      Key: KEY,
      Body: data,
      ContentLength: 6,
      ContentType: 'application/gzip',
      ChecksumSHA256: checksum,
    });
    expect(client.sent[1]).toBeInstanceOf(HeadObjectCommand);
    expect(client.sent[1]?.input).toEqual({
      Bucket: 'the-finder-bucket',
      Key: KEY,
      ChecksumMode: 'ENABLED',
    });
  });

  it('answers a null hash without a checksum', async () => {
    const store = open(recording(() => ({ ContentLength: 3 })));
    expect(await store.head(KEY)).toEqual({ size: 3, sha256: null });
  });

  it('answers for a file over 4 MiB as the folder does', async () => {
    const checksum = Buffer.from(sha(bytes('large')), 'hex').toString('base64');
    const size = 4 * 1024 * 1024 + 1;
    const store = open(recording(() => ({ ContentLength: size, ChecksumSHA256: checksum })));
    expect(await store.head(KEY)).toEqual({ size, sha256: sha(bytes('large')) });
  });

  it('takes each of the five kinds of key', async () => {
    const client = recording();
    const store = open(client);
    for (const key of FIVE_KINDS) await store.put(key, bytes('a'), sha(bytes('a')));
    expect(client.sent.map((c) => c.input.Key)).toEqual(FIVE_KINDS);
  });

  it('reads at most 4 MiB', async () => {
    let size = 3;
    const client = recording(() => ({
      Body: { transformToByteArray: async () => new Uint8Array(size) },
    }));
    const store = open(client);
    expect(await store.get(KEY)).toHaveLength(3);
    expect(client.sent[0]).toBeInstanceOf(GetObjectCommand);
    expect(client.sent[0]?.input).toEqual({
      Bucket: 'the-finder-bucket',
      Key: KEY,
      Range: 'bytes=0-4194304',
    });
    size = 4 * 1024 * 1024;
    expect(await store.get(KEY)).toHaveLength(size);
    size += 1;
    await expect(store.get(KEY)).rejects.toThrow('larger than 4 MiB');
  });

  it('answers null for a missing file, but not for a missing bucket', async () => {
    const missing = open(recording(throwing(s3Error('NoSuchKey', 404))));
    expect(await missing.get(KEY)).toBeNull();
    const bare = open(recording(throwing(s3Error('NotFound', 404))));
    expect(await bare.head(KEY)).toBeNull();
    const noBucket = open(recording(throwing(s3Error('NoSuchBucket', 404))));
    await expect(noBucket.get(KEY)).rejects.toThrow('read failed: NoSuchBucket (404)');
  });

  it('lists 2,500 files by pages and deletes them in lots of 1,000', async () => {
    const keys = Array.from({ length: 2500 }, (_, i) => `${PREFIX}NO/index-${i + 1}.json.gz`);
    const foreign = [
      't/tenant/file',
      'p/finder/places/2026-11-19.0/NO/index.json.gz',
      `p/finder/places/${RELEASE}1/NO/index.json.gz`,
    ];
    const client = recording((command) => {
      if (!(command instanceof ListObjectsV2Command)) return {};
      const at = Number(command.input.ContinuationToken ?? 0);
      const more = at + 1000 < keys.length;
      return {
        Contents: [...keys.slice(at, at + 1000), ...foreign].map((Key) => ({ Key })),
        IsTruncated: more,
        NextContinuationToken: more ? String(at + 1000) : undefined,
      };
    });
    expect(await open(client).removeRelease(RELEASE)).toBe(2500);
    const lists = client.sent.filter((c) => c instanceof ListObjectsV2Command);
    expect(lists.map((c) => c.input)).toEqual(
      [undefined, '1000', '2000'].map((ContinuationToken) => ({
        Bucket: 'the-finder-bucket',
        Prefix: PREFIX,
        MaxKeys: 1000,
        ContinuationToken,
      })),
    );
    const deletes = client.sent.filter((c) => c instanceof DeleteObjectsCommand);
    const lots = deletes.map((c) => (c.input.Delete as { Objects: { Key: string }[] }).Objects);
    expect(lots.map((lot) => lot.length)).toEqual([1000, 1000, 500]);
    expect(lots.flat().map((o) => o.Key)).toEqual(keys);
  });

  const listing = (errors: (at: number) => object[]) => {
    let deletes = 0;
    return recording((command) => {
      if (command instanceof ListObjectsV2Command) {
        return { Contents: [{ Key: `${PREFIX}NO/a` }, { Key: `${PREFIX}NO/b` }] };
      }
      deletes += 1;
      return { Errors: errors(deletes) };
    });
  };

  it('fails on a partly failed delete', async () => {
    const client = listing(() => [{ Key: `${PREFIX}NO/b`, Code: 'AccessDenied' }]);
    await expect(open(client).removeRelease(RELEASE)).rejects.toThrow(
      'remove failed: AccessDenied',
    );
    expect(client.sent).toHaveLength(2);
  });

  it('sends the files that failed for a passing reason again', async () => {
    const client = listing((at) => (at === 1 ? [{ Key: `${PREFIX}NO/b`, Code: 'SlowDown' }] : []));
    expect(await open(client).removeRelease(RELEASE)).toBe(2);
    expect(client.sent[2]?.input.Delete).toEqual({
      Objects: [{ Key: `${PREFIX}NO/b` }],
      Quiet: true,
    });
  });

  it('sends the whole lot again when an error does not name its file', async () => {
    const client = listing((at) =>
      at === 1 ? [{ Key: `${PREFIX}NO/b`, Code: 'SlowDown' }, { Code: 'InternalError' }] : [],
    );
    expect(await open(client).removeRelease(RELEASE)).toBe(2);
    expect(client.sent[2]?.input.Delete).toEqual({
      Objects: [{ Key: `${PREFIX}NO/a` }, { Key: `${PREFIX}NO/b` }],
      Quiet: true,
    });
  });

  it('counts failed requests and failed files of a delete together: three tries', async () => {
    let deletes = 0;
    const client = recording((command) => {
      if (command instanceof ListObjectsV2Command) return { Contents: [{ Key: `${PREFIX}NO/a` }] };
      deletes += 1;
      if (deletes % 2) throw s3Error('SlowDown', 503);
      return { Errors: [{ Key: `${PREFIX}NO/a`, Code: 'InternalError' }] };
    });
    await expect(open(client).removeRelease(RELEASE)).rejects.toThrow('remove failed: SlowDown');
    expect(deletes).toBe(3);
  });

  it('waits for `before` ahead of every delete, and removes nothing more once it throws', async () => {
    const lost = new Error('the lock is lost');
    const keys = Array.from({ length: 2500 }, (_, i) => `${PREFIX}NO/${i}`);
    for (const passing of [false, true])
      for (const allowed of [0, 1, 2]) {
        const client = recording((command) => {
          if (command instanceof ListObjectsV2Command)
            return { Contents: keys.map((Key) => ({ Key })) };
          // The same lot again and again, or one lot after the other.
          if (passing) throw s3Error('SlowDown', 503);
          return {};
        });
        let asked = 0;
        const before = async () => {
          asked += 1;
          if (asked > allowed) throw lost;
        };
        await expect(open(client).removeRelease(RELEASE, before)).rejects.toBe(lost);
        const deletes = client.sent.filter((c) => c instanceof DeleteObjectsCommand);
        expect(deletes).toHaveLength(allowed);
      }
  });

  it('gives up on a delete after three tries', async () => {
    const client = listing(() => [{ Key: `${PREFIX}NO/b`, Code: 'InternalError' }]);
    await expect(open(client).removeRelease(RELEASE)).rejects.toThrow('InternalError');
    expect(client.sent).toHaveLength(4);
  });

  it('tries three times and then gives the error', async () => {
    const client = recording(throwing(s3Error('SlowDown', 503)));
    await expect(open(client).put(KEY, bytes('a'), sha(bytes('a')))).rejects.toThrow(
      'put failed: SlowDown (503)',
    );
    expect(client.sent).toHaveLength(3);
  });

  it('succeeds at the second try, and does not repeat a lasting reason', async () => {
    const once = recording((_, at) => {
      if (at === 0) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
      return {};
    });
    await open(once).put(KEY, bytes('a'), sha(bytes('a')));
    expect(once.sent).toHaveLength(2);
    const denied = recording(throwing(s3Error('AccessDenied', 403)));
    await expect(open(denied).put(KEY, bytes('a'), sha(bytes('a')))).rejects.toThrow('(403)');
    expect(denied.sent).toHaveLength(1);
  });

  it('shows no secret, key id, host or bucket in an error', async () => {
    const secrets = [
      ENV.FINDER_S3_ACCESS_KEY_ID,
      ENV.FINDER_S3_SECRET_ACCESS_KEY,
      ENV.FINDER_S3_BUCKET,
      'the-finder-bucket.s3.eu-central-1.amazonaws.com',
      '123456789012',
    ];
    const error = s3Error('AccessDenied', 403, secrets.join(' '));
    Object.assign(error, { Code: secrets.join(' '), $response: secrets, cause: secrets });
    const store = open(recording(throwing(error)));
    const calls = [
      () => store.head(KEY),
      () => store.get(KEY),
      () => store.put(KEY, bytes('a'), sha(bytes('a'))),
      () => store.removeRelease(RELEASE),
    ];
    const odd = open(recording(throwing(s3Error(secrets.join(' '), 400))));
    for (const call of [...calls, () => odd.head(KEY)]) {
      const thrown = await call().then(
        () => null,
        (e: Error) => e,
      );
      expect(thrown).toBeInstanceOf(Error);
      const shown = `${thrown?.stack} ${JSON.stringify(thrown)} ${String(thrown?.cause)}`;
      for (const secret of secrets) expect(shown).not.toContain(secret);
    }
  });
});

describe('the bucket and a key that may only list by prefix', () => {
  const denied = () => {
    throw s3Error('AccessDenied', 403);
  };

  it('takes a refused read for a missing file only when the list does not name it', async () => {
    for (const [listed, there] of [
      [[], false],
      [[{ Key: `${KEY}.other` }], false],
      [[{ Key: KEY }], true],
    ] as const) {
      const client = recording((command) =>
        command instanceof ListObjectsV2Command ? { Contents: listed } : denied(),
      );
      for (const read of [() => open(client).head(KEY), () => open(client).get(KEY)])
        if (there) await expect(read()).rejects.toThrow('AccessDenied (403)');
        else expect(await read()).toBeNull();
      expect(client.sent[1]?.input).toEqual({
        Bucket: 'the-finder-bucket',
        Prefix: KEY,
        MaxKeys: 1,
      });
    }
  });

  it('gives the refusal when the list is refused too', async () => {
    await expect(open(recording(denied)).head(KEY)).rejects.toThrow('head failed: AccessDenied');
  });
});

describe('the marker of the database', () => {
  const data = bytes('{}');

  it('is written only where none is, and one that is there already is no error', async () => {
    const client = recording();
    await open(client).put(DATABASE_FILE, data, sha(data));
    expect(client.sent[0]?.input).toMatchObject({
      Key: 'p/finder/database.json',
      IfNoneMatch: '*',
      ContentType: 'application/json',
    });
    const there = recording(throwing(s3Error('PreconditionFailed', 412)));
    await open(there).put(DATABASE_FILE, data, sha(data));
    // Of a file of a release that would be an error, and such a file is replaced.
    await expect(open(there).put(KEY, data, sha(data))).rejects.toThrow('(412)');
    expect(there.sent.at(-1)?.input).not.toHaveProperty('IfNoneMatch');
  });

  it('is the one key besides the releases', async () => {
    const store = open(recording());
    for (const key of [
      'p/finder/database.json ',
      '/p/finder/database.json',
      'p/finder/Database.json',
      'p/finder/places/database.json',
      `${PREFIX}database.json`,
      't/database.json',
      't/finder-canary',
    ])
      await expect(store.get(key), key).rejects.toThrow('not a key of the catalogue');
  });

  it('is not removed with a release, whatever the bucket lists', async () => {
    const client = recording((command) =>
      command instanceof ListObjectsV2Command
        ? { Contents: [{ Key: DATABASE_FILE }, { Key: KEY }] }
        : {},
    );
    expect(await open(client).removeRelease(RELEASE)).toBe(1);
    expect(JSON.stringify(client.sent.at(-1)?.input)).not.toContain('database.json');
    await expect(open(client).removeRelease('../database.json')).rejects.toThrow('not a release');
  });

  it('is looked for beside any file of the catalogue', async () => {
    const client = recording((_, at) => (at === 0 ? {} : { Contents: [{ Key: 'p/finder/x' }] }));
    expect(await open(client).isEmpty()).toBe(true);
    expect(await open(client).isEmpty()).toBe(false);
    expect(client.sent[0]?.input).toMatchObject({ Prefix: 'p/finder/', MaxKeys: 1 });
  });
});

describe('the folder', () => {
  let dir: string;
  const local = () => openFinderStore({ FILES_DIR: dir });
  const put = (key: string, text: string) => local().put(key, bytes(text), sha(bytes(text)));
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'finder-store-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('puts, looks, reads and replaces, and leaves nothing beside the file', async () => {
    expect(local().kind).toBe('local');
    expect(await local().head(KEY)).toBeNull();
    expect(await local().get(KEY)).toBeNull();
    await put(KEY, 'first');
    await put(KEY, 'second!');
    expect(await local().head(KEY)).toEqual({ size: 7, sha256: sha(bytes('second!')) });
    expect(await local().get(KEY)).toEqual(bytes('second!'));
    expect(readdirSync(join(dir, PREFIX, 'NO'))).toEqual(['index.json.gz']);
  });

  it('takes each of the five kinds of key', async () => {
    for (const key of FIVE_KINDS) {
      await put(key, key);
      expect(await local().get(key)).toEqual(bytes(key));
    }
  });

  it('refuses a hash that is not the bytes’ and a file over 4 MiB', async () => {
    await expect(local().put(KEY, bytes('a'), sha(bytes('b')))).rejects.toThrow('SHA-256');
    const large = new Uint8Array(4 * 1024 * 1024 + 1);
    await expect(local().put(KEY, large, sha(large))).rejects.toThrow('at most 4 MiB');
    expect(readdirSync(dir)).toEqual([]);
    mkdirSync(join(dir, PREFIX, 'NO'), { recursive: true });
    writeFileSync(join(dir, KEY), large);
    await expect(local().get(KEY)).rejects.toThrow('larger than 4 MiB');
  });

  it('answers for a file over 4 MiB, so that it is seen to be wrong and replaced', async () => {
    const large = new Uint8Array(4 * 1024 * 1024 + 1).fill(7);
    mkdirSync(join(dir, PREFIX, 'NO'), { recursive: true });
    writeFileSync(join(dir, KEY), large);
    expect(await local().head(KEY)).toEqual({ size: large.length, sha256: sha(large) });
    await put(KEY, 'wanted');
    expect(await local().head(KEY)).toEqual({ size: 6, sha256: sha(bytes('wanted')) });
  });

  it('removes one release and nothing else', async () => {
    const other = indexFileKey('2026-11-19.0', 'NO');
    await put(KEY, 'a');
    await put(cityPartKey(RELEASE, 'US', 1), 'b');
    await put(other, 'c');
    // A name that begins with the name of the removed release.
    const longer = indexFileKey(`${RELEASE}1`, 'NO');
    await put(longer, 'd');
    mkdirSync(join(dir, 't/tenant'), { recursive: true });
    writeFileSync(join(dir, 't/tenant/file'), 'tenant');
    const before = async () => {
      throw new Error('the lock is lost');
    };
    await expect(local().removeRelease(RELEASE, before)).rejects.toThrow('the lock is lost');
    expect(existsSync(join(dir, PREFIX))).toBe(true);
    expect(await local().removeRelease(RELEASE)).toBe(2);
    expect(existsSync(join(dir, PREFIX))).toBe(false);
    expect(await local().get(other)).toEqual(bytes('c'));
    expect(await local().get(longer)).toEqual(bytes('d'));
    expect(existsSync(join(dir, 't/tenant/file'))).toBe(true);
    expect(await local().removeRelease(RELEASE)).toBe(0);
  });
});

describe('what is refused', () => {
  const calls = (store: ReturnType<typeof openFinderStore>, key: string) => [
    store.head(key),
    store.get(key),
    store.put(key, bytes('a'), sha(bytes('a'))),
  ];

  it('refuses a key that is not one of the catalogue, with nothing sent', async () => {
    const client = recording();
    for (const key of BAD_KEYS) {
      for (const call of calls(open(client), key)) {
        await expect(call).rejects.toThrow('not a key of the catalogue');
      }
    }
    expect(client.sent).toEqual([]);
  });

  it('refuses a malformed release, with nothing sent', async () => {
    const client = recording();
    expect(BAD_RELEASES).toHaveLength(15);
    for (const release of BAD_RELEASES) {
      await expect(open(client).removeRelease(release)).rejects.toThrow('not a release');
    }
    expect(client.sent).toEqual([]);
  });

  it('opens nothing in the folder for them', async () => {
    const dir = join(tmpdir(), `finder-store-none-${process.pid}`);
    const store = openFinderStore({ FILES_DIR: dir });
    for (const key of BAD_KEYS) {
      for (const call of calls(store, key)) await expect(call).rejects.toThrow('not a key');
    }
    for (const release of BAD_RELEASES) {
      await expect(store.removeRelease(release)).rejects.toThrow('not a release');
    }
    expect(existsSync(dir)).toBe(false);
  });
});

describe('the variables', () => {
  it('is an error in production without the bucket, whatever the app has', () => {
    for (const env of [{ NODE_ENV: 'production' }, { APP_ENV: ' Production ' }]) {
      expect(() => openFinderStore({ ...APP, ...ENV, ...env, FINDER_S3_BUCKET: '' })).toThrow(
        'FINDER_S3_BUCKET is missing',
      );
    }
    expect(openFinderStore(APP).kind).toBe('local');
  });

  it('needs both key variables with a bucket', () => {
    for (const name of ['FINDER_S3_ACCESS_KEY_ID', 'FINDER_S3_SECRET_ACCESS_KEY']) {
      expect(() => openFinderStore({ ...APP, ...ENV, [name]: '' })).toThrow(`${name} is missing`);
    }
  });

  it('never reads a variable of the app, and gives the client only its own key', async () => {
    const read: string[] = [];
    const env = new Proxy<Record<string, string>>(
      { ...APP, ...ENV },
      {
        get(target, name: string) {
          read.push(name);
          return target[name];
        },
      },
    );
    made.length = 0;
    expect(openFinderStore(env).kind).toBe('s3');
    openFinderStore({ ...ENV, FINDER_S3_REGION: 'eu-north-1' });
    expect(read.filter((name) => name.startsWith('FILES_S3_'))).toEqual([]);
    expect(made.map((config) => config.region)).toEqual(['eu-central-1', 'eu-north-1']);
    expect(made[0]?.credentials).toEqual({
      accessKeyId: ENV.FINDER_S3_ACCESS_KEY_ID,
      secretAccessKey: ENV.FINDER_S3_SECRET_ACCESS_KEY,
    });
  });
});

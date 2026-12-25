// The questions the import asks about its key of the bucket (`proveLimits`, tools/finder/store.mjs),
// answered by a bucket that decides by an IAM policy (policy-bucket.ts): the policy of
// docs/HUMAN_TODO.md 39.TLFC-1 passes for all the import and the clean do, every wider one does not, and
// no question changes a file of a tenant. That neither `runImport` nor `cleanReleases` can be called
// without them.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { cleanReleases } from '../clean.mjs';
import { runImport } from '../import.mjs';
import { withFinderLock } from '../lock.mjs';
import { DATABASE_FILE, openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  COUNTRIES,
  IN_USE,
  lockIsFree,
  openInvented,
  RELEASE,
  rowOf,
  type Sql,
} from './import-support.ts';
import { type Policy, policyBucket, type Statement } from './policy-bucket.ts';

const BUCKET = 'the-finder-bucket';
const ENV = {
  FINDER_S3_BUCKET: BUCKET,
  FINDER_S3_ACCESS_KEY_ID: 'k',
  FINDER_S3_SECRET_ACCESS_KEY: 's',
};
const CANARY = 't/finder-canary';
const TENANTS_FILE = 't/00000000-0000-4000-8000-000000000001/file';

/** The policy as the document has it, so that the two cannot come apart. */
function documented(): Policy {
  const text = readFileSync(resolve(import.meta.dirname, '../../../docs/HUMAN_TODO.md'), 'utf8');
  const item = text.slice(text.indexOf('\n39.TLFC-1 '), text.indexOf('\n39.TLFC-1b '));
  const json = /```json\n([\s\S]*?)```/.exec(item)?.[1] ?? '';
  return JSON.parse(json.replaceAll('<the bucket>', BUCKET));
}
const wider = (more: Partial<Statement>): Policy => ({
  Statement: [
    ...documented().Statement,
    { Effect: 'Allow', Action: [], Resource: `arn:aws:s3:::${BUCKET}/*`, ...more },
  ],
});
const lists = (action: string, prefix?: string) =>
  wider({
    Action: action,
    Resource: `arn:aws:s3:::${BUCKET}`,
    ...(prefix === undefined ? {} : { Condition: { StringLike: { 's3:prefix': prefix } } }),
  });

/** With a file of a tenant and, unless told otherwise, the canary. */
function bucketOf(policy: Policy, { canary = true } = {}) {
  const bucket = policyBucket(BUCKET, policy);
  bucket.add(TENANTS_FILE, Buffer.from('of a tenant'));
  if (canary) bucket.add(CANARY, Buffer.from('x'));
  return bucket;
}
/** Every version of every name, or of those outside the catalogue. */
const versionsIn = (bucket: ReturnType<typeof bucketOf>, everything = true) =>
  [...bucket.versions]
    .filter(([key]) => everything || !key.startsWith('p/finder/'))
    .map(([key, all]) => [key, ...all.map(({ bytes }) => bytes && Buffer.from(bytes).toString())]);
const storeOf = (client: { send(command: unknown): Promise<unknown> }) =>
  openFinderStore(ENV, { client });

const dir = mkdtempSync(join(tmpdir(), 'finder-key-test-'));
let database: OwnDatabase;
let admin: Sql;
let importer: Sql;
beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
  importer = connect(database.importUrl);
}, DATABASE_TIMEOUT_MS);
beforeEach(async () => {
  await lockIsFree(admin);
  await admin.unsafe('delete from platform.finder_catalogues');
});
afterAll(async () => {
  await importer?.end({ timeout: 0 });
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});
const open = openInvented();
const run = (store: ReturnType<typeof openFinderStore>, release = RELEASE) =>
  runImport({ release, openCountries: COUNTRIES, store, sql: importer, workDir: dir, open });

describe('the policy of docs/HUMAN_TODO.md', () => {
  it.each([true, false])('lets import and clean do all their work (canary: %s)', async (canary) => {
    const bucket = bucketOf(documented(), { canary });
    const before = versionsIn(bucket);
    expect((await run(storeOf(bucket), IN_USE)).state).toBe('ready');
    expect((await run(storeOf(bucket))).state).toBe('ready');
    await activate(admin, RELEASE, null);
    expect((await cleanReleases({ sql: importer, store: storeOf(bucket) })).length).toBe(1);
    // Refused were the seven questions of each run and nothing else.
    const questions = [
      's3:ListBucket prefix=t/',
      's3:ListBucket no prefix',
      's3:ListBucket prefix=',
      `s3:GetObject ${CANARY}`,
      's3:ListBucketVersions prefix=t/',
      `s3:PutObject ${CANARY}`,
      's3:DeleteObject t/finder-never',
    ];
    expect(bucket.refused).toEqual([...questions, ...questions, ...questions]);
    expect(bucket.allowed.every((one) => /[ =]p\/finder\//.test(one))).toBe(true);
    // Every file of a tenant is as it was, with no version more.
    expect(versionsIn(bucket, false)).toEqual(before);
    expect(bucket.current(DATABASE_FILE)).not.toBeNull();
  });
});

describe('a wider policy', () => {
  const cases: [string, Policy, string][] = [
    ['lists every name', lists('s3:ListBucket'), 'may list the names'],
    ['lists old versions', lists('s3:ListBucketVersions'), 'may list the old versions'],
    ['lists old versions of t/', lists('s3:ListBucketVersions', 't/*'), 'old versions'],
    ['reads', wider({ Action: 's3:GetObject' }), "may read tenants' files"],
    ['writes', wider({ Action: 's3:PutObject' }), "may write among tenants' files"],
    ['deletes', wider({ Action: 's3:DeleteObject' }), "may delete tenants' files"],
    ['does everything', wider({ Action: 's3:*' }), "may read tenants' files"],
  ];
  it.each(cases)('that %s ends both before anything is done', async (_, policy, why) => {
    const bucket = bucketOf(policy);
    const before = versionsIn(bucket);
    for (const work of [
      () => run(storeOf(bucket)),
      () => cleanReleases({ sql: importer, store: storeOf(bucket) }),
    ]) {
      await expect(work()).rejects.toThrow(why);
      // Not one version more, nor a delete marker, of any name.
      expect(versionsIn(bucket)).toEqual(before);
    }
    expect(await rowOf(admin, RELEASE)).toBeNull();
  });

  it('that writes, and no canary: it puts the canary there and nothing else, and is refused', async () => {
    const bucket = bucketOf(wider({ Action: 's3:PutObject' }), { canary: false });
    for (let time = 0; time < 2; time += 1)
      await expect(run(storeOf(bucket))).rejects.toThrow("may write among tenants' files");
    expect([...bucket.versions.keys()]).toEqual([TENANTS_FILE, CANARY]);
    expect(bucket.versions.get(TENANTS_FILE)).toHaveLength(1);
    expect(bucket.versions.get(CANARY)).toEqual([{ bytes: Buffer.from('x') }]);
  });

  it('that writes or deletes is refused as well by a bucket that knows no condition', async () => {
    for (const [action, why] of [
      ['s3:PutObject', 'may write'],
      ['s3:DeleteObject', 'may delete'],
    ] as const) {
      const bucket = bucketOf(wider({ Action: action }));
      const client = {
        send(command: unknown) {
          const { input } = command as { input: { IfMatch?: string; IfNoneMatch?: string } };
          delete input.IfMatch;
          delete input.IfNoneMatch;
          return bucket.send(command);
        },
      };
      await expect(run(storeOf(client))).rejects.toThrow(why);
      expect(bucket.versions.get(TENANTS_FILE)).toEqual([{ bytes: Buffer.from('of a tenant') }]);
      expect(bucket.current(CANARY)).toEqual(Buffer.from('x'));
    }
  });
});

describe('the questions', () => {
  it('are asked by runImport and cleanReleases themselves, once, before the lock and any file', async () => {
    const calls: string[] = [];
    const real = openFinderStore({ FILES_DIR: dir });
    const store = new Proxy(real, {
      get(target, name: keyof typeof real) {
        const value = target[name];
        if (typeof value !== 'function') return value;
        return (...args: never[]) => {
          calls.push(name);
          if (name === 'proveLimits') throw new Error('the key reaches too much');
          return (value as (...all: never[]) => unknown)(...args);
        };
      },
    });
    // The lock is taken: whoever asked for it first would hear of that.
    await withFinderLock(admin, async () => {
      await expect(run(store)).rejects.toThrow('the key reaches too much');
      await expect(cleanReleases({ sql: importer, store })).rejects.toThrow('reaches too much');
    });
    expect(calls).toEqual(['proveLimits', 'proveLimits']);
    expect(await rowOf(admin, RELEASE)).toBeNull();
  });
});

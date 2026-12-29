// The clean-up (TLFCS13): which releases lose their files and which never do, a crash at every file
// removed, and a lost lock. On a database and a folder of its own, with a few small files a release.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import {
  cityPartKey,
  indexFileKey,
  postalPartKey,
  regionPartKey,
  squareFileKey,
} from '../../../packages/server/src/finder/catalogue/format.ts';
import { cleanReleases, releasesToClean } from '../clean.mjs';
import { FinderBusyError, FinderLockLostError, withFinderLock } from '../lock.mjs';
import { DATABASE_FILE, openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  cutLock,
  filesIn,
  lockIsFree,
  rowOf,
  type Sql,
  sha256,
} from './import-support.ts';

const dir = mkdtempSync(join(tmpdir(), 'finder-clean-test-'));
const store = openFinderStore({ FILES_DIR: dir });

let database: OwnDatabase | undefined;
let admin: Sql;
const opened: Sql[] = [];
const connection = (): Sql => {
  const sql = connect((database as OwnDatabase).url);
  opened.push(sql);
  return sql;
};

beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
}, DATABASE_TIMEOUT_MS);
afterEach(async () => {
  await Promise.all(opened.splice(0).map((sql) => sql.end({ timeout: 0 })));
  await lockIsFree(admin);
  await admin.unsafe('delete from platform.finder_catalogues');
  rmSync(join(dir, 'p'), { recursive: true, force: true });
});
afterAll(async () => {
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});

const keysOf = (release: string) => [
  squareFileKey(release, 'SE', '8-140-75'),
  squareFileKey(release, 'SE', '8-140-76'),
  regionPartKey(release, 'SE', 1),
  postalPartKey(release, 'SE', 1),
  cityPartKey(release, 'SE', 1),
  indexFileKey(release, 'SE'),
];
const FILES = keysOf('2000-01-01.0').length;

const put = (release: string, state: 'importing' | 'ready') =>
  admin.unsafe(
    `select platform_api.finder_catalogue_put($1::text, 'overture', $2::text, 1::int8,
       $3::text::jsonb, '{}'::jsonb)`,
    [release, state, JSON.stringify({ SE: { places: 1, files: FILES } })],
  );

/** Says, as an import does, that the files are of the database of these tests. */
async function mark() {
  const [row] = await admin.unsafe('select platform_api.finder_database_id() as id');
  const bytes = new TextEncoder().encode(JSON.stringify({ database: row?.id }));
  await store.put(DATABASE_FILE, bytes, sha256(bytes));
}

/** A release as an import leaves it. */
async function imported(release: string, state: 'importing' | 'ready' = 'ready') {
  await mark();
  for (const key of keysOf(release)) {
    const bytes = new TextEncoder().encode(key);
    await store.put(key, bytes, sha256(bytes));
  }
  await put(release, 'importing');
  if (state === 'ready') await put(release, 'ready');
}

/** Puts these in use one after the other: the last is in use, the one before it the way back. */
async function usedInTurn(...releases: string[]) {
  let before: string | null = null;
  for (const release of releases) {
    await activate(admin, release, before);
    before = release;
  }
}

const picture = async () => {
  const rows = await admin.unsafe<{ release: string }[]>(
    'select to_jsonb(t) as row, release from platform.finder_catalogues t order by release',
  );
  return rows.map((row) => ({ ...row, files: filesIn(dir, row.release) }));
};
const isWhole = (release: string) =>
  expect(Object.keys(filesIn(dir, release))).toEqual([...keysOf(release)].sort());
const isGone = async (release: string) => {
  expect(filesIn(dir, release)).toEqual({});
  const row = (await rowOf(admin, release)) as { cleaned_at?: string } | null;
  expect(row?.cleaned_at).toEqual(expect.any(String));
};

/** Every kind of release there can be. The day of one says nothing about when it was in use. */
async function everyKind() {
  await imported('2000-01-01.0'); // old
  await imported('2000-02-01.0'); // ready, older than the one in use
  await imported('2000-03-01.0', 'importing'); // the same
  await imported('2000-04-01.0'); // the way back
  await imported('2000-05-01.2'); // ready, older only by the number after the dot
  await imported('2000-05-01.10'); // in use
  await imported('2000-05-01.11'); // ready, newer
  await imported('2000-06-01.0'); // newer by its day, but in use before the way back
  await imported('2000-07-01.0', 'importing'); // newer
  await usedInTurn('2000-06-01.0', '2000-01-01.0', '2000-04-01.0', '2000-05-01.10');
}
const KEPT = ['2000-04-01.0', '2000-05-01.10', '2000-05-01.11', '2000-07-01.0'];
const REMOVED = ['2000-01-01.0', '2000-02-01.0', '2000-03-01.0', '2000-05-01.2', '2000-06-01.0'];

describe('cleanReleases', () => {
  it('keeps the release in use, the one before it and newer ones, and removes the others', async () => {
    await everyKind();
    const before = await picture();
    const lines: string[] = [];
    const cleaned = await cleanReleases({
      sql: connection(),
      store,
      log: (line: string) => lines.push(line),
    });
    expect(cleaned).toEqual(REMOVED.map((release) => ({ release, files: FILES })));
    expect(lines).toEqual(REMOVED.map((release) => `${release}: ${FILES} files removed`));
    for (const release of REMOVED) await isGone(release);
    const kept = (rows: typeof before) => rows.filter((row) => KEPT.includes(row.release));
    expect(kept(before)).toHaveLength(KEPT.length);
    expect(kept(await picture())).toEqual(kept(before));

    // The way back is open, a removed release is not.
    await expect(activate(admin, '2000-06-01.0', '2000-05-01.10')).rejects.toThrow(
      'CATALOGUE_NOT_READY',
    );
    await activate(admin, '2000-04-01.0', '2000-05-01.10');
    expect((await rowOf(admin, '2000-04-01.0'))?.state).toBe('active');
  });

  it('removes nothing but the files of old releases while none is in use', async () => {
    await imported('2000-01-01.0');
    await imported('2000-02-01.0');
    await imported('2000-03-01.0');
    await usedInTurn('2000-01-01.0', '2000-02-01.0');
    await activate(admin, null as never, '2000-02-01.0');
    expect(await cleanReleases({ sql: connection(), store })).toEqual([
      { release: '2000-01-01.0', files: FILES },
    ]);
    isWhole('2000-02-01.0');
    isWhole('2000-03-01.0');
  });

  it('marks a release before it touches a file, and the mark is there for others', async () => {
    await imported('2000-01-01.0');
    await imported('2000-02-01.0');
    await usedInTurn('2000-02-01.0');
    let seen: unknown;
    await cleanReleases({
      sql: connection(),
      store: {
        ...store,
        removeRelease: async (release: string) => {
          seen = await rowOf(admin, release);
          isWhole(release);
          await expect(activate(admin, release, '2000-02-01.0')).rejects.toThrow(
            'CATALOGUE_NOT_READY',
          );
          return store.removeRelease(release);
        },
      },
    });
    expect(seen).toMatchObject({ release: '2000-01-01.0', cleaned_at: expect.any(String) });
  });

  it('does nothing while the lock is taken', async () => {
    await everyKind();
    const before = await picture();
    await withFinderLock(connection(), async () => {
      await expect(cleanReleases({ sql: connection(), store })).rejects.toThrow(FinderBusyError);
    });
    expect(await picture()).toEqual(before);
  });

  it('is not done with a release when the lock was lost meanwhile', async () => {
    await everyKind();
    const lines: string[] = [];
    const result = cleanReleases({
      sql: connection(),
      store: {
        ...store,
        removeRelease: async (release: string) => {
          await cutLock(admin);
          await lockIsFree(admin);
          return store.removeRelease(release);
        },
      },
      log: (line: string) => lines.push(line),
    });
    await expect(result).rejects.toThrow(FinderLockLostError);
    expect(lines).toEqual([]);
    for (const release of REMOVED.slice(1)) isWhole(release);
  });
});

describe('a clean-up that loses the lock between two lots of the bucket', () => {
  /** A bucket that lists 2,500 files of a release and tells of every lot that is removed. */
  function bucket(onLot: (lot: number) => Promise<void>) {
    const files = new Set<string>();
    let lots = 0;
    const client = {
      async send(command: unknown) {
        // The questions about the key, refused as to one that is limited to the catalogue.
        const { Key, Prefix } = (command as { input: { Key?: string; Prefix?: string } }).input;
        const isLot = command instanceof DeleteObjectsCommand;
        if (!isLot && !(Key ?? Prefix ?? '').startsWith('p/finder/'))
          throw Object.assign(new Error('no'), {
            name: 'AccessDenied',
            $metadata: { httpStatusCode: 403 },
          });
        if (command instanceof ListObjectsV2Command)
          return { Contents: [...files].map((Key) => ({ Key })) };
        // The marker of this database, which is in the folder.
        if (command instanceof GetObjectCommand)
          return { Body: { transformToByteArray: () => store.get(DATABASE_FILE) } };
        const { Delete } = (command as DeleteObjectsCommand).input;
        for (const { Key } of Delete?.Objects ?? []) files.delete(Key as string);
        lots += 1;
        await onLot(lots);
        return {};
      },
    };
    const env = {
      FINDER_S3_BUCKET: 'b',
      FINDER_S3_ACCESS_KEY_ID: 'k',
      FINDER_S3_SECRET_ACCESS_KEY: 's',
    };
    return { files, lots: () => lots, store: openFinderStore(env, { client }) };
  }

  it('removes no file of an import of that release that began meanwhile', async () => {
    const release = '2000-01-01.0';
    await imported(release);
    await imported('2000-02-01.0');
    await usedInTurn('2000-02-01.0');
    const names = Array.from({ length: 2500 }, (_, i) => `p/finder/places/${release}/SE/${i}`);
    const own = bucket(async (lot) => {
      if (lot > 1) return;
      await cutLock(admin);
      await lockIsFree(admin);
      // Another run takes the lock and brings the release anew, under the same names.
      await withFinderLock(connection(), async () => {
        await put(release, 'importing');
        for (const name of names) own.files.add(name);
        await put(release, 'ready');
      });
    });
    for (const name of names) own.files.add(name);
    const lines: string[] = [];
    await expect(
      cleanReleases({
        sql: connection(),
        store: own.store,
        log: (line: string) => lines.push(line),
      }),
    ).rejects.toThrow(FinderLockLostError);
    expect(own.lots()).toBe(1);
    expect(own.files.size).toBe(names.length);
    expect(lines).toEqual([]);
    expect(await rowOf(admin, release)).toMatchObject({ state: 'ready', cleaned_at: null });
  });
});

describe('a clean-up that is killed', () => {
  /** Removes `count` files of a release, then neither the store nor the database is reached. */
  const dying = (sql: Sql, count: number, at: string) => ({
    ...store,
    async removeRelease(release: string) {
      if (release !== at) return store.removeRelease(release);
      for (const key of keysOf(release).slice(0, count)) rmSync(join(dir, key));
      await sql.end({ timeout: 0 });
      throw new Error('killed');
    },
  });

  // 0: right after the mark; FILES: after the last file, before the run could say so.
  it.each(Array.from({ length: FILES + 1 }, (_, count) => count))(
    'after %i files is finished by the next',
    async (count) => {
      await everyKind();
      const [first, at, ...later] = REMOVED as [string, string, ...string[]];
      const sql = connection();
      await expect(cleanReleases({ sql, store: dying(sql, count, at) })).rejects.toThrow('killed');
      await lockIsFree(admin);
      await isGone(first);
      expect(Object.keys(filesIn(dir, at))).toHaveLength(FILES - count);
      for (const release of later) isWhole(release);
      await expect(activate(admin, at, '2000-05-01.10')).rejects.toThrow('CATALOGUE_NOT_READY');

      expect(await cleanReleases({ sql: connection(), store })).toEqual([
        { release: first, files: 0 },
        { release: at, files: FILES - count },
        ...later.map((release) => ({ release, files: FILES })),
      ]);
      for (const release of REMOVED) await isGone(release);
      for (const release of KEPT) isWhole(release);
      expect(readdirSync(join(dir, 'p/finder/places')).sort()).toEqual(KEPT);
    },
  );
});

describe('releasesToClean', () => {
  it('names what a clean-up removes, and changes nothing', async () => {
    const both = async () => {
      const before = await picture();
      const told = await releasesToClean(connection());
      expect(await picture()).toEqual(before);
      const cleaned = await cleanReleases({ sql: connection(), store });
      expect(told.map(({ release }) => release)).toEqual(cleaned.map(({ release }) => release));
      return told;
    };
    expect(await both()).toEqual([]);
    await everyKind();
    expect(await both()).toEqual(
      REMOVED.map((release) => ({
        release,
        state:
          { '2000-02-01.0': 'ready', '2000-03-01.0': 'importing', '2000-05-01.2': 'ready' }[
            release
          ] ?? 'old',
        marked: false,
        files: FILES,
      })),
    );
    expect((await both()).every(({ marked }) => marked)).toBe(true);

    // The way back, then none in use: other answers for the same rows.
    await activate(admin, '2000-04-01.0', '2000-05-01.10');
    await activate(admin, '2000-05-01.11', '2000-04-01.0');
    expect((await both()).map(({ release }) => release)).toContain('2000-05-01.10');
    await imported('2000-05-01.2');
    await activate(admin, null as never, '2000-05-01.11');
    expect((await both()).map(({ release }) => release)).not.toContain('2000-05-01.2');
  });
});

// A release of the place catalogue is only switched on when its index files are those that were
// imported (TLFCS21): `finder.catalogue.activate`, and an undo that brings a release back, read them
// from the store first. One that is missing, differs or cannot be read: a clear refusal, and the
// release in use stays; so when the row names something else by the time the switch has its lock.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { indexesAreRight } from '../../../server/src/finder/catalogue/index.ts';
import {
  activateCatalogue,
  CatalogueFilesError,
  checkCatalogueFiles,
  FINDER_CHANGE_KINDS,
} from '../../src/finder/index.ts';
import {
  conflict,
  type GivenRelease,
  indexKey,
  invalid,
  person,
  REASON,
  type Scene,
  scene,
  writeRelease,
} from './support.ts';

const ACTIVATE = 'finder.catalogue.activate';
const UNDO = 'finder.changes.undo';
const A = '2026-08-19.0';
const B = '2026-09-17.0';

let dir: string;
let a: GivenRelease;
let b: GivenRelease;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'erp-finder-files-'));
  vi.stubEnv('FILES_DIR', dir);
  a = writeRelease(dir, A, 'active', ['SE', 'NO']);
  b = writeRelease(dir, B, 'ready', ['SE', 'NO']);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const fileOf = (release: string) => join(dir, indexKey(release, 'NO'));

/** What can be wrong with the file of one country, the second by name, while the other is right. */
const WRONG: Record<string, (release: string) => void> = {
  'is missing': (release) => rmSync(fileOf(release)),
  'is another file': (release) =>
    writeFileSync(fileOf(release), readFileSync(join(dir, indexKey(release, 'SE')))),
  'has one byte more': (release) =>
    writeFileSync(fileOf(release), Buffer.concat([readFileSync(fileOf(release)), Buffer.of(0)])),
  'is a folder': (release) => {
    rmSync(fileOf(release));
    writeRelease(fileOf(release), release, 'ready', ['SE']);
  },
  // No store at all, as in production before the bucket is set.
  'cannot be read': () => vi.stubEnv('NODE_ENV', 'production'),
};

describe('finder.catalogue.activate and the files', () => {
  it('switches when the index of every country is the one of the row', async () => {
    await scene([a, b], async (s) => {
      const owner = person('owner');
      expect(await owner.call(ACTIVATE, { release: B, reason: REASON })).toMatchObject({
        status: 200,
        data: { release: B, previous: A },
      });
      expect(await s.active()).toBe(B);
    });
  });

  it.each(Object.keys(WRONG))('one file %s: files_changed, and nothing changes', async (what) => {
    await scene([a, b], async (s) => {
      const before = await s.image();
      const owner = person('owner');
      WRONG[what]?.(B);
      expect(await owner.call(ACTIVATE, { release: B, reason: REASON })).toMatchObject(
        invalid('release', 'files_changed'),
      );
      expect(await s.image()).toBe(before);
      expect(await owner.audit()).toEqual([]);
    });
  });

  it.each([undefined, null, 'latest'])(
    'a country whose hash is %s in the row: files_changed',
    async (index) => {
      const without = {
        ...b.countries,
        NO: { places: 3, ...(index === undefined ? {} : { index }) },
      };
      await scene([a, { ...b, countries: without }], async (s) => {
        const before = await s.image();
        expect(await person('owner').call(ACTIVATE, { release: B, reason: REASON })).toMatchObject(
          invalid('release', 'files_changed'),
        );
        expect(await s.image()).toBe(before);
      });
    },
  );

  it('says what it said before of a release that cannot be switched on at all', async () => {
    await scene([a, b], async (s) => {
      const owner = person('owner');
      await s.c.query(
        'update platform.finder_catalogues set cleaned_at = now() where release = $1',
        [B],
      );
      rmSync(fileOf(B));
      expect(await owner.call(ACTIVATE, { release: B, reason: REASON })).toMatchObject(
        invalid('release', 'not_ready'),
      );
      expect(await owner.call(ACTIVATE, { release: '2000-01-01.0', reason: REASON })).toMatchObject(
        { status: 404 },
      );
    });
  });
});

describe('an undo and the files', () => {
  const switched = async (s: Scene) => {
    const owner = person('owner');
    expect((await owner.call(ACTIVATE, { release: B, reason: REASON })).status).toBe(200);
    return { owner, change: String((await s.changes()).at(-1)?.id) };
  };

  it('brings the release back whose files are right', async () => {
    await scene([a, b], async (s) => {
      const { owner, change } = await switched(s);
      expect((await owner.call(UNDO, { id: change, reason: REASON })).status).toBe(200);
      expect(await s.active()).toBe(A);
    });
  });

  it.each(Object.keys(WRONG))(
    'one file of the release before %s: not_undoable, and nothing changes; later it can be undone',
    async (what) => {
      await scene([a, b], async (s) => {
        const { owner, change } = await switched(s);
        const before = await s.image();
        if (what !== 'cannot be read') WRONG[what]?.(A);
        else vi.stubEnv('NODE_ENV', 'production');
        expect(await owner.call(UNDO, { id: change, reason: REASON })).toMatchObject(
          conflict('not_undoable'),
        );
        expect(await s.image()).toBe(before);
        // The refusal used nothing up.
        vi.stubEnv('NODE_ENV', 'test');
        rmSync(join(dir, 'p/finder/places', A), { recursive: true });
        writeRelease(dir, A, 'active', ['SE', 'NO']);
        expect((await owner.call(UNDO, { id: change, reason: REASON })).status).toBe(200);
      });
    },
  );

  it('back to no release needs no file and reads none', async () => {
    await scene([b], async (s) => {
      const { owner, change } = await switched(s);
      rmSync(join(dir, 'p'), { recursive: true });
      expect((await owner.call(UNDO, { id: change, reason: REASON })).status).toBe(200);
      expect(await s.active()).toBe(null);
    });
  });
});

describe('the row between the check and the lock', () => {
  it.each([
    ['names another hash', { NO: { places: 3, index: 'f'.repeat(64) } }],
    ['names no hash any more', { NO: { places: 3 } }],
    ['has a country more', { FI: { places: 3, index: 'f'.repeat(64) } }],
    ['has a country more without a hash', { FI: { places: 3 } }],
  ])('%s: neither the switch nor the undo goes through', async (_what, over) => {
    await scene([a, b], async (s) => {
      const checked = await checkCatalogueFiles(B);
      expect(checked.right).toBe(true);
      await s.c.query(
        'update platform.finder_catalogues set countries = $2::jsonb where release = $1',
        [B, JSON.stringify({ ...b.countries, ...over })],
      );
      const before = await s.image();
      const change = { release: B, reason: REASON, by: newId() };
      const run = (files?: typeof checked) =>
        authDb('admin').transaction((tx) => activateCatalogue(tx, change, files));
      await expect(run(checked)).rejects.toBeInstanceOf(CatalogueFilesError);
      // A caller that forgot the check is refused as well.
      await expect(run()).rejects.toBeInstanceOf(CatalogueFilesError);

      const answer = await authDb('admin').transaction(async (tx) => {
        await tx.query('savepoint undo');
        const said = await FINDER_CHANGE_KINDS.catalogue?.undo(
          tx,
          { subject: 'places', before: { release: B }, after: { release: A } },
          newId(),
          checked,
        );
        await tx.query('rollback to savepoint undo');
        return said;
      });
      expect(answer).toBe('not_undoable');
      expect(await s.image()).toBe(before);
    });
  });

  it('a country less than was compared is no longer what was compared', async () => {
    await scene([a, b], async (s) => {
      const checked = await checkCatalogueFiles(B);
      await s.c.query(
        `update platform.finder_catalogues set countries = countries - 'NO' where release = $1`,
        [B],
      );
      await expect(
        authDb('admin').transaction((tx) =>
          activateCatalogue(tx, { release: B, reason: REASON, by: newId() }, checked),
        ),
      ).rejects.toBeInstanceOf(CatalogueFilesError);
      expect(await s.active()).toBe(A);
    });
  });
});

describe('indexesAreRight', () => {
  it('asks for each index once, by its key, and is false for an error of the store', async () => {
    const asked: string[] = [];
    const hashes = Object.fromEntries(
      Object.entries(b.countries).map(([country, { index }]) => [country, String(index)]),
    );
    const store = {
      readShared: async (key: string) => {
        asked.push(key);
        return new Uint8Array(readFileSync(join(dir, key)));
      },
    };
    const release = { release: B, index: hashes };
    expect(await indexesAreRight(store, release, ['SE', 'NO'])).toBe(true);
    expect(asked).toEqual([indexKey(B, 'SE'), indexKey(B, 'NO')]);
    const down = { readShared: () => Promise.reject(new Error('down')) };
    expect(await indexesAreRight(down, release, ['SE'])).toBe(false);
    expect(await indexesAreRight(null, release, ['SE'])).toBe(false);
    // A country that is no country never becomes a key.
    expect(await indexesAreRight(store, { release: B, index: { '../x': 'f' } }, ['../x'])).toBe(
      false,
    );
    expect(asked).toHaveLength(2);
  });
});

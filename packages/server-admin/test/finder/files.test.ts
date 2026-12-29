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
  CatalogueChangedError,
  CatalogueFilesError,
  checkCatalogueFiles,
  contentOf,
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

/** What staff saw of the release: its name and what it holds. */
const seen = ({ release, countries }: GivenRelease) => ({
  release,
  content: contentOf(release, countries),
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
      expect(await owner.call(ACTIVATE, { ...seen(b), reason: REASON })).toMatchObject({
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
      expect(await owner.call(ACTIVATE, { ...seen(b), reason: REASON })).toMatchObject(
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
      const given = { ...b, countries: without };
      await scene([a, given], async (s) => {
        const before = await s.image();
        expect(
          await person('owner').call(ACTIVATE, { ...seen(given), reason: REASON }),
        ).toMatchObject(invalid('release', 'files_changed'));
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
      expect(await owner.call(ACTIVATE, { ...seen(b), reason: REASON })).toMatchObject(
        invalid('release', 'not_ready'),
      );
      expect(
        await owner.call(ACTIVATE, { ...seen(b), release: '2000-01-01.0', reason: REASON }),
      ).toMatchObject({ status: 404 });
    });
  });
});

describe('an undo and the files', () => {
  const switched = async (s: Scene) => {
    const owner = person('owner');
    expect((await owner.call(ACTIVATE, { ...seen(b), reason: REASON })).status).toBe(200);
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

describe('the release between looking, the check and the lock', () => {
  /** What the import may do to a release that is not in use: note it anew. */
  const noteAnew = (s: Scene, release: string, countries: unknown) =>
    s.c.query('update platform.finder_catalogues set countries = $2::jsonb where release = $1', [
      release,
      JSON.stringify(countries),
    ]);

  it.each([
    ['names another hash', { NO: { places: 3, index: 'f'.repeat(64) } }],
    ['names no hash any more', { NO: { places: 3 } }],
    ['has a country more', { FI: { places: 3, index: 'f'.repeat(64) } }],
    ['has a country more without a hash', { FI: { places: 3 } }],
    ['has a country less', { NO: undefined }],
  ])('%s: neither the switch nor the undo goes through', async (_what, over) => {
    await scene([a, b], async (s) => {
      const checked = await checkCatalogueFiles(B);
      expect(checked.right).toBe(true);
      const countries = { ...b.countries, ...over };
      await noteAnew(s, B, countries);
      const before = await s.image();
      const run = (content: string, files?: typeof checked) =>
        authDb('admin').transaction((tx) =>
          activateCatalogue(tx, { release: B, content, reason: REASON, by: newId() }, files),
        );
      const now = contentOf(B, JSON.parse(JSON.stringify(countries)));
      // Staff looked at what it was.
      await expect(run(seen(b).content, checked)).rejects.toBeInstanceOf(CatalogueChangedError);
      // Staff looked at what it is, and what was compared is what it was, or nothing.
      await expect(run(now, checked)).rejects.toBeInstanceOf(CatalogueFilesError);
      await expect(run(now)).rejects.toBeInstanceOf(CatalogueFilesError);

      const undo = (content: string) =>
        authDb('admin').transaction(async (tx) => {
          await tx.query('savepoint undo');
          const said = await FINDER_CHANGE_KINDS.catalogue?.undo(
            tx,
            { subject: 'places', before: { release: B, content }, after: seen(a) },
            newId(),
            checked,
          );
          await tx.query('rollback to savepoint undo');
          return said;
        });
      expect(await undo(seen(b).content)).toBe('changed_since');
      expect(await undo(now)).toBe('not_undoable');
      expect(await s.image()).toBe(before);
    });
  });

  it('imported again with right files between looking and pressing: changed_since; the new list goes', async () => {
    await scene([a, b], async (s) => {
      const owner = person('owner');
      const look = async () => {
        const { data } = await owner.call('finder.catalogue.list', {});
        const { releases } = data as { releases: { release: string; content: string }[] };
        return releases.find(({ release }) => release === B)?.content;
      };
      const old = await look();
      expect(old).toMatch(/^[0-9a-f]{32}$/);
      // Other bytes of the same release, and the row says so: the files are right.
      const anew = writeRelease(dir, B, 'ready', ['SE']);
      await noteAnew(s, B, anew.countries);
      const before = await s.image();
      expect(
        await owner.call(ACTIVATE, { release: B, content: old, reason: REASON }),
      ).toMatchObject(conflict('changed_since'));
      expect(await s.image()).toBe(before);
      expect(await owner.audit()).toEqual([]);
      // The value of another release is none of this one, and without one nothing is asked.
      expect(await owner.call(ACTIVATE, { ...seen(a), release: B, reason: REASON })).toMatchObject(
        conflict('changed_since'),
      );
      const { status } = await owner.call(ACTIVATE, { release: B, reason: REASON });
      expect(status).toBeGreaterThanOrEqual(400);
      expect(await s.image()).toBe(before);

      const content = await look();
      expect(content).not.toBe(old);
      expect((await owner.call(ACTIVATE, { release: B, content, reason: REASON })).status).toBe(
        200,
      );
      expect((await s.changes()).at(-1)).toMatchObject({
        before: seen(a),
        after: { release: B, content },
      });
    });
  });

  it.each([
    ['the one before it', A],
    ['the one it put into use', B],
  ])('an undo after %s was cleaned and imported again: changed_since', async (_what, again) => {
    await scene([a, b], async (s) => {
      const owner = person('owner');
      expect((await owner.call(ACTIVATE, { ...seen(b), reason: REASON })).status).toBe(200);
      const change = String((await s.changes()).at(-1)?.id);
      const anew = writeRelease(dir, again, 'active', ['SE']);
      await noteAnew(s, again, anew.countries);
      const before = await s.image();
      expect(await owner.call(UNDO, { id: change, reason: REASON })).toMatchObject(
        conflict('changed_since'),
      );
      expect(await s.image()).toBe(before);
    });
  });
});

describe('contentOf', () => {
  it('is made of the release and the hash of each index, in any order, and of nothing else', () => {
    const content = contentOf(B, { SE: { index: 'a' }, NO: { index: 'b' } });
    expect(contentOf(B, { NO: { index: 'b', places: 9 }, SE: { index: 'a' } })).toBe(content);
    const others = [
      contentOf(A, { SE: { index: 'a' }, NO: { index: 'b' } }),
      contentOf(B, { SE: { index: 'b' }, NO: { index: 'a' } }),
      contentOf(B, { SE: { index: 'a' } }),
      contentOf(B, { SE: { index: 'a' }, NO: {} }),
      contentOf(B, { SE: { index: 'a' }, NO: null }),
      contentOf(B, {}),
    ];
    // A country without a hash is one, however the row says it.
    expect(new Set([content, ...others]).size).toBe(6);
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

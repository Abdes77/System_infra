import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ObjectStoreError } from '../../../src/adapters/object-store';
import {
  CatalogueError,
  cityPartFile,
  createCatalogueFiles,
  indexFile,
  MAX_KEPT_BYTES,
  postalPartFile,
  regionPartFile,
  squareFile,
  type WantedFile,
} from '../../../src/finder/catalogue/files';
import {
  type IndexFile,
  indexFileKey,
  MAX_FILE_BYTES,
  regionPartKey,
} from '../../../src/finder/catalogue/format';
import { createCatalogueReader } from '../../../src/finder/catalogue/index';
import { area, type Invented, inventedCatalogue, memoryStore, rewrite } from './support';

let invented: Invented;
beforeAll(() => {
  invented = inventedCatalogue(200);
});

const filesOf = (store: ReturnType<typeof memoryStore>) => createCatalogueFiles(() => store);
const missing = { name: 'CatalogueError', code: 'catalogue_missing' };

describe('readFile', () => {
  it('reads the index, every part and every square of a country', async () => {
    const { release } = invented;
    const files = filesOf(memoryStore(invented.files));
    const index = await files.readFile(indexFile(release, 'SE'));
    expect(index.places).toBe(30);
    expect((await files.readFile(regionPartFile(index, 1))).regions.length).toBeGreaterThan(1);
    expect((await files.readFile(postalPartFile(index, 1))).postal.length).toBeGreaterThan(1);
    expect((await files.readFile(cityPartFile(index, 1))).cities.length).toBeGreaterThan(1);
    let places = 0;
    for (const [position, entry] of index.squares.entries()) {
      const square = await files.readFile(squareFile(index, position));
      expect(square.square).toBe(entry.key);
      places += square.places.length;
    }
    expect(places).toBe(30);
  });

  it('refuses a part or a square the index does not have, before anything is read', async () => {
    const store = memoryStore(invented.files);
    const index = await filesOf(store).readFile(indexFile(invented.release, 'SE'));
    expect(() => cityPartFile(index, 2)).toThrow(RangeError);
    expect(() => cityPartFile(index, 0)).toThrow(RangeError);
    expect(() => squareFile(index, index.squares.length)).toThrow(RangeError);
    expect(store.asked).toHaveLength(1);
  });
});

/** Each search needs the region part; each cause gives the same named error and never a number. */
describe('catalogue_missing', () => {
  const REGION = area('SE', { region: 'AB' });
  const search = { categories: [], places: [REGION] };
  const index = () => indexFileKey(invented.release, 'SE');
  const part = () => regionPartKey(invented.release, 'SE', 1);
  type Changed = Record<string, unknown>;

  const causes: Record<string, (store: ReturnType<typeof memoryStore>) => void> = {
    'the index is not there': (store) => store.files.delete(index()),
    'a part is not there': (store) => store.files.delete(part()),
    'the hash of a part differs': (store) => {
      const bytes = Uint8Array.from(store.files.get(part()) as Uint8Array);
      const at = bytes.length - 1;
      bytes[at] = (bytes[at] as number) ^ 1;
      store.files.set(part(), bytes);
    },
    'the length of a part differs': (store) => {
      const bytes = store.files.get(part()) as Uint8Array;
      store.files.set(part(), Uint8Array.from([...bytes, 0]));
    },
    'the index says another length of a part with the right hash': (store) =>
      rewrite(store, index(), (file: IndexFile) => {
        (file.regionParts[0] as { bytes: number }).bytes += 1;
        return file;
      }),
    'the index is not packed': (store) =>
      store.files.set(index(), new TextEncoder().encode('{"v":1}')),
    'the index is torn': (store) =>
      store.files.set(index(), (store.files.get(index()) as Uint8Array).subarray(0, 200)),
    'the index is empty': (store) => store.files.set(index(), new Uint8Array(0)),
    'the index is not JSON': (store) => store.files.set(index(), gzipSync('{"v":1,')),
    'the index is null': (store) => store.files.set(index(), gzipSync('null')),
    'the index is of version 2': (store) =>
      rewrite(store, index(), (file: Changed) => ({ ...file, v: 2 })),
    'the index is of another release': (store) =>
      rewrite(store, index(), (file: Changed) => ({ ...file, release: '2000-01-02.0' })),
    'the index is of another country': (store) =>
      store.files.set(index(), store.files.get(indexFileKey(invented.release, 'NO')) as Uint8Array),
    'the index lacks a list': (store) =>
      rewrite(store, index(), ({ regionParts: _, ...file }: Changed) => file),
    'the index unpacks to 5 MiB': (store) =>
      rewrite(store, index(), (file: Changed) => ({ ...file, pad: 'x'.repeat(5 * 1024 * 1024) })),
  };

  it.each(Object.keys(causes))('%s', async (cause) => {
    const store = memoryStore(invented.files);
    const reader = createCatalogueReader({ store, activeRelease: async () => invented.release });
    expect(await reader.count(search)).toBeGreaterThan(0);

    causes[cause]?.(store);
    const fresh = createCatalogueReader({ store, activeRelease: async () => invented.release });
    await expect(fresh.count(search)).rejects.toMatchObject(missing);
    await expect(fresh.count(search)).rejects.toBeInstanceOf(CatalogueError);
    await expect(fresh.describePlace(REGION)).rejects.toMatchObject(missing);
  });

  it('a part that has the right hash but says it is another', async () => {
    // The hash in the index is that of the postal part, which is also a good file of this release.
    const store = memoryStore(invented.files);
    const files = filesOf(store);
    const read = await files.readFile(indexFile(invented.release, 'SE'));
    const other = postalPartFile(read, 1);
    await expect(
      files.readFile({ ...regionPartFile(read, 1), key: other.key, entry: other.entry }),
    ).rejects.toMatchObject(missing);
    const square = squareFile(read, 0);
    const next = squareFile(read, 1);
    await expect(
      files.readFile({ ...square, key: next.key, entry: next.entry }),
    ).rejects.toMatchObject(missing);
  });

  it('no release, no store, a country without an index', async () => {
    const store = memoryStore(invented.files);
    const activeRelease = async () => invented.release;
    const none = createCatalogueReader({ store, activeRelease: async () => null });
    expect(await none.release()).toBeNull();
    await expect(none.count(search)).rejects.toMatchObject(missing);
    await expect(none.count({ categories: [], places: [] })).rejects.toMatchObject(missing);
    await expect(none.describePlace(REGION)).rejects.toMatchObject(missing);

    const noStore = createCatalogueReader({ store: null, activeRelease });
    await expect(noStore.count(search)).rejects.toMatchObject(missing);

    const reader = createCatalogueReader({ store, activeRelease });
    await expect(reader.count({ categories: [], places: [area('DE')] })).rejects.toMatchObject(
      missing,
    );
  });

  it('is not what a failure of the store or of the record gives: that passes through', async () => {
    const down = new ObjectStoreError('store_failed', 'read failed: 503');
    const activeRelease = async () => invented.release;
    const store = { readShared: () => Promise.reject(down) };
    await expect(createCatalogueReader({ store, activeRelease }).count(search)).rejects.toBe(down);
    // S3 answers 403 for a missing file to a key that may not list: here for the part, not the index.
    const refused = new ObjectStoreError('store_failed', 'read failed: 403');
    const good = memoryStore(invented.files);
    const reader = createCatalogueReader({
      store: {
        readShared: (key) =>
          key === regionPartKey(invented.release, 'SE', 1)
            ? Promise.reject(refused)
            : good.readShared(key),
      },
      activeRelease,
    });
    await expect(reader.count(search)).rejects.toBe(refused);
    await expect(reader.page(search, 'salt', null)).rejects.toBe(refused);
    await expect(reader.describePlace(REGION)).rejects.toBe(refused);
    const gone = new Error('no connection');
    await expect(
      createCatalogueReader({ store, activeRelease: () => Promise.reject(gone) }).count(search),
    ).rejects.toBe(gone);
  });
});

describe('memory', () => {
  /** A file that unpacks to `size` bytes. */
  const file = (key: string, size: number) => {
    const text = JSON.stringify({
      key,
      pad: 'x'.repeat(size - JSON.stringify({ key, pad: '' }).length),
    });
    const wanted: WantedFile<{ key: string }> = {
      key,
      entry: null,
      isRight: (content) => content.key === key,
    };
    return { wanted, bytes: new Uint8Array(gzipSync(text, { level: 1 })) };
  };
  const setUp = (sizes: number[]) => {
    const made = sizes.map((size, n) => file(`file-${n}`, size));
    const store = memoryStore(made.map(({ wanted, bytes }) => [wanted.key, bytes]));
    return { store, wanted: made.map(({ wanted }) => wanted) };
  };

  it('a ninth file drops the least used one', async () => {
    const { store, wanted } = setUp(Array(9).fill(100));
    const files = filesOf(store);
    const read = (n: number) => files.readFile(wanted[n] as WantedFile<unknown>);
    for (let n = 0; n < 8; n += 1) await read(n);
    await read(0); // Now file 1 is the least used.
    expect(store.asked).toHaveLength(8);
    await read(8);
    expect(files.kept()).toEqual({ files: 8, bytes: 800 });
    store.asked.length = 0;
    for (const n of [0, 2, 3, 4, 5, 6, 7, 8]) await read(n);
    expect(store.asked).toEqual([]);
    await read(1);
    expect(store.asked).toEqual(['file-1']);
  });

  it('nine files of 4 MiB never pass 32 MiB, and one of 5 MiB is refused and not held', async () => {
    const { store, wanted } = setUp([...Array(9).fill(MAX_FILE_BYTES), 5 * 1024 * 1024]);
    const files = filesOf(store);
    for (const one of wanted.slice(0, 9)) {
      await files.readFile(one);
      expect(files.kept().bytes).toBeLessThanOrEqual(MAX_KEPT_BYTES);
    }
    expect(files.kept()).toEqual({ files: 8, bytes: MAX_KEPT_BYTES });
    const before = files.kept();
    const refused = await files.readFile(wanted[9] as WantedFile<unknown>).catch((e: unknown) => e);
    expect(refused).toMatchObject(missing);
    // Stopped by the limit of unpacking, not looked at afterwards.
    expect((refused as Error).cause).toMatchObject({ code: 'ERR_BUFFER_TOO_LARGE' });
    expect(files.kept()).toEqual(before);
  });

  it('drops by size as well as by number', async () => {
    const { store, wanted } = setUp([400, 400, 400]);
    const files = createCatalogueFiles(() => store, { maxBytes: 1_000 });
    for (const one of wanted) await files.readFile(one);
    expect(files.kept()).toEqual({ files: 2, bytes: 800 });
  });

  it('20 callers at once cause one read, and get one answer', async () => {
    const { store, wanted } = setUp([100]);
    const files = filesOf(store);
    const one = wanted[0] as WantedFile<unknown>;
    const answers = await Promise.all(Array.from({ length: 20 }, () => files.readFile(one)));
    expect(store.asked).toHaveLength(1);
    expect(new Set(answers).size).toBe(1);
  });

  it('a failure reaches every caller, is not kept, and the file is asked again', async () => {
    const { store, wanted } = setUp([100]);
    const one = wanted[0] as WantedFile<unknown>;
    let asked = 0;
    const files = createCatalogueFiles(() => ({
      async readShared(key) {
        asked += 1;
        if (asked === 1) throw new Error('down');
        if (asked === 2) return null;
        return store.readShared(key);
      },
    }));
    const failed = await Promise.allSettled([files.readFile(one), files.readFile(one)]);
    expect(failed.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(asked).toBe(1);
    await expect(files.readFile(one)).rejects.toMatchObject(missing);
    expect(files.kept()).toEqual({ files: 0, bytes: 0 });
    expect(await files.readFile(one)).toMatchObject({ key: 'file-0' });
    expect(asked).toBe(3);
  });

  it('a file in memory is not answered to who expects another content', async () => {
    const store = memoryStore(invented.files);
    const files = filesOf(store);
    const index = await files.readFile(indexFile(invented.release, 'SE'));
    const wanted = regionPartFile(index, 1);
    await files.readFile(wanted);
    await expect(
      files.readFile({ ...wanted, entry: { bytes: 1, sha256: 'f'.repeat(64) } }),
    ).rejects.toMatchObject(missing);
  });
});

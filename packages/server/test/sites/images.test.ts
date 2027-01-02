// The pictures of a website (track TWS1, docs/design/part-45.md 4; autobuild/SPEC.md Q45.110): what
// `safePicture` made is stored once per site, read back byte for byte, served in the widths of
// `SITE_IMAGE_WIDTHS` and no other, and no change that fails or repeats leaves a file. Whose pictures
// are whose is in test/isolation/sites.test.ts. A tenant of this file only; made-up pictures.
import { readdirSync } from 'node:fs';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { pictureWidths, SITE_IMAGE_WIDTHS } from '@erp/site';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import { type SafePicture, safePicture } from '../../src/images/safe.ts';
import type { SiteRef as DoorSiteRef } from '../../src/sites/door/index.ts';
import type { SiteRef as HostSiteRef } from '../../src/sites/host.ts';
import {
  addSiteImage,
  dropStoredPicture,
  putSitePicture,
  SITE_IMAGE_KIND,
  type SiteRef,
  type StoredPicture,
  siteImage,
  siteImageIds,
} from '../../src/sites/index.ts';
import { measureTenantUsage } from '../../src/usage-sweep.ts';
import { sha256Hex, useLocalStore } from '../files/support.ts';
import { jpegOf, pngOfRaster, quarters, webpOf } from '../images/files.ts';
import { inChange } from './seams-support.ts';
import { makeSite, platformSql, tenantSql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Which write of the store fails, counted from 1; 0: none. */
const failing = vi.hoisted(() => ({ write: 0, seen: 0 }));
/** How often the store was asked for, an object read from it, and a tenant's database asked for. */
const counted = vi.hoisted(() => ({ store: 0, reads: 0, db: 0 }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      counted.db += 1;
      return real.getTenantDb(...args);
    },
  };
});
vi.mock('../../src/adapters/object-store.ts', async (original) => {
  const real = await original<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...real,
    objectStore: (): ObjectStore | null => {
      counted.store += 1;
      const store = real.objectStore();
      return (
        store && {
          ...store,
          read: (ref) => {
            counted.reads += 1;
            return store.read(ref);
          },
          write: async (input) => {
            failing.seen += 1;
            if (failing.seen === failing.write) throw new Error('the store is full');
            await store.write(input);
          },
        }
      );
    },
  };
});

let t: TestTenant;
let dir: string;
let wide: SafePicture;
let narrow: SafePicture;

async function made(bytes: Uint8Array, width: number): Promise<SafePicture> {
  const answer = await safePicture(bytes, { widths: pictureWidths(width) });
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}

beforeAll(async () => {
  t = await createTestTenant();
  wide = await made(pngOfRaster(quarters(2000, 100)), 2000);
  narrow = await made(pngOfRaster(quarters(300, 200)), 300);
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});
beforeEach(() => {
  dir = useLocalStore();
  failing.write = 0;
  failing.seen = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const db = () => getTenantDb(t.tenantId);
const actor = () => ({ userId: null, staffId: null, requestId: `pictures-${newId()}` });
const from = { source: 'upload', url: null };

/** A site of its own for each case, so that no case sees another's pictures. */
async function newSite(): Promise<SiteRef> {
  const { siteId } = await makeSite(t);
  return { tenantId: t.tenantId, siteId, host: 'pictures.example.test' };
}

const change = (
  siteId: string,
  stored: StoredPicture,
  fail = false,
  /** What the change waits for once the rows are written. */
  hold: () => Promise<void> = async () => {},
) =>
  commitChange(db(), {
    actor: actor(),
    action: 'site.image.add',
    object: { kind: 'site', id: siteId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const added = await addSiteImage(tx, siteId, stored, from);
      await hold();
      if (fail) throw new Error('the change fails');
      return added;
    },
    audit: () => ({ siteId }),
    events: () => [{ topic: 'site.image.added', payload: { siteId } }],
  });

/** Puts, adds and drops as a caller does. */
async function add(site: SiteRef, picture: SafePicture) {
  const stored = await putSitePicture(db(), site.siteId, picture);
  const added = await change(site.siteId, stored);
  if (added.repeated) await dropStoredPicture(t.tenantId, stored);
  return added;
}

/** The objects in the folder of the local store: each is its bytes and a `.json` beside them. */
const filesInStore = (): number =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length / 2;

const rowsOf = (siteId: string) =>
  db().read((tx) =>
    tx.query<{ id: string; sha256: string; width: number; height: number; source: string }>(
      `select id::text as id, sha256, width, height, source from tenant.site_images
        where tenant_id = $1::uuid and site_id = $2::uuid`,
      [tx.tenantId, siteId],
    ),
  );

const objectRows = (fileIds: string[]) =>
  db().read((tx) =>
    tx.query<{ kind: string; content_type: string; status: string; size: string; sha256: string }>(
      `select kind, content_type, status, size::text as size, sha256 from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[]) order by size`,
      [tx.tenantId, fileIds],
    ),
  );

it('the host and the door mean the same by a site', () => {
  expectTypeOf<HostSiteRef>().toEqualTypeOf<DoorSiteRef>();
});

describe('a picture is stored and served', () => {
  const picture = quarters(640, 400);
  it.each([
    ['a JPEG', () => jpegOf(picture)],
    ['a PNG', async () => pngOfRaster(picture)],
    ['a WebP', () => webpOf(picture)],
  ])('made from %s, byte for byte', async (_, file) => {
    const site = await newSite();
    const safe = await made(await file(), 640);
    const stored = await putSitePicture(db(), site.siteId, safe);
    expect(stored).toMatchObject({ sha256: safe.sha256, width: 640, height: 400, existing: null });
    const added = await change(site.siteId, stored);
    expect(added.repeated).toBe(false);

    // Its own width, 640, is none that is asked for: the next one of the list gives that file.
    expect(safe.files.map(({ width }) => width)).toEqual([480, 640]);
    for (const [n, one] of safe.files.entries()) {
      const served = await siteImage(site, added.id, SITE_IMAGE_WIDTHS[n] ?? 0);
      expect(served?.width).toBe(one.width);
      expect(Buffer.from(served?.bytes ?? []).equals(Buffer.from(one.bytes))).toBe(true);
      expect(served?.etag).toBe(`"${safe.sha256}-${one.width}"`);
    }
    expect(await rowsOf(site.siteId)).toEqual([
      { id: added.id, sha256: safe.sha256, width: 640, height: 400, source: 'upload' },
    ]);
    expect(await objectRows(stored.sizes.map((s) => s.fileId))).toEqual(
      safe.files
        .map((f) => ({
          kind: SITE_IMAGE_KIND,
          content_type: 'image/webp',
          status: 'clean',
          size: String(f.bytes.length),
          sha256: sha256Hex(f.bytes),
        }))
        .sort((a, b) => Number(a.size) - Number(b.size)),
    );
    expect(await db().read((tx) => siteImageIds(tx, site.siteId))).toEqual(new Set([added.id]));
  });

  it('in the widths of the list, each by the next file there is, and in no other', async () => {
    const site = await newSite();
    const big = await add(site, wide);
    const small = await add(site, narrow);
    for (const [asked, given] of [
      [480, 480],
      [960, 960],
      [1440, 1440],
      [1920, 1920],
    ] as const) {
      expect((await siteImage(site, big.id, asked))?.width, `${asked}`).toBe(given);
    }
    for (const asked of SITE_IMAGE_WIDTHS) {
      expect((await siteImage(site, small.id, asked))?.width, `${asked}`).toBe(300);
    }
    for (const asked of [0, -1, 1.5, 480.5, 1921, 1e9, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await siteImage(site, big.id, asked), `${asked}`).toBeNull();
    }
    // Not in the width of its own file either.
    expect(await siteImage(site, small.id, 300)).toBeNull();
    for (const id of ['', 'x', `${big.id}'`, big.id.toUpperCase(), newId()]) {
      expect(await siteImage(site, id, 480), id).toBeNull();
    }
  });

  it('asked for in every number from 1 to 1,920: four reads, and the others ask nobody', async () => {
    const site = await newSite();
    const { id } = await add(site, wide);
    const count = async (widths: readonly number[]) => {
      Object.assign(counted, { store: 0, reads: 0, db: 0 });
      const given: number[] = [];
      for (const width of widths) {
        const served = await siteImage(site, id, width);
        if (served) given.push(served.width);
      }
      return { given, ...counted };
    };
    const all = Array.from({ length: 1920 }, (_, n) => n + 1);
    const four = { given: [480, 960, 1440, 1920], store: 4, reads: 4, db: 4 };
    expect(await count(all)).toEqual(four);
    const others = all.filter((width) => !four.given.includes(width));
    expect(others).toHaveLength(1916);
    expect(await count(others)).toEqual({ given: [], store: 0, reads: 0, db: 0 });
    expect(await count(four.given)).toEqual(four);
  });

  it('is null when its object is gone', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, narrow);
    const added = await change(site.siteId, stored);
    dir = useLocalStore();
    expect(await siteImage(site, added.id, 480)).toBeNull();
  });

  it('is still there when its file_objects rows are gone (a tenant restore)', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, narrow);
    const added = await change(site.siteId, stored);
    const fileIds = stored.sizes.map((s) => s.fileId);
    await tenantSql(t, 'migrator', [
      [
        'delete from tenant.file_objects where tenant_id = $1::uuid and id = any($2::uuid[])',
        [t.tenantId, fileIds],
      ],
    ]);
    expect(await objectRows(fileIds)).toEqual([]);
    expect((await siteImage(site, added.id, 480))?.width).toBe(300);
  });
});

describe('a picture is stored once', () => {
  it('the same twice: the first id, and nothing more is written', async () => {
    const site = await newSite();
    const first = await add(site, wide);
    expect(filesInStore()).toBe(4);
    const stored = await putSitePicture(db(), site.siteId, wide);
    expect(stored).toMatchObject({ existing: first.id, width: 2000, height: 100 });
    expect(await change(site.siteId, stored)).toEqual({ id: first.id, repeated: true });
    await dropStoredPicture(t.tenantId, stored);
    expect(filesInStore()).toBe(4);
    expect(await rowsOf(site.siteId)).toHaveLength(1);
    expect((await siteImage(site, first.id, 1920))?.width).toBe(1920);
  });

  it('eight times at once: one row, and no file left over', async () => {
    const site = await newSite();
    const stored = await Promise.all(
      Array.from({ length: 8 }, () => putSitePicture(db(), site.siteId, wide)),
    );
    expect(filesInStore()).toBe(32);
    const added = await Promise.all(stored.map((one) => change(site.siteId, one)));
    expect(added.filter((a) => !a.repeated)).toHaveLength(1);
    expect(new Set(added.map((a) => a.id)).size).toBe(1);
    await Promise.all(
      stored.map((one, i) =>
        added[i]?.repeated ? dropStoredPicture(t.tenantId, one) : Promise.resolve(),
      ),
    );
    expect(await rowsOf(site.siteId)).toHaveLength(1);
    expect(filesInStore()).toBe(4);
    expect(await objectRows(stored.flatMap((s) => s.sizes.map((f) => f.fileId)))).toHaveLength(4);
    const id = added[0]?.id ?? '';
    for (const width of [480, 960, 1440, 1920]) {
      expect((await siteImage(site, id, width))?.width).toBe(width);
    }
  });
});

describe('a failure leaves no file', () => {
  it('a change that fails: no row, and the files go when they are dropped', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, wide);
    await expect(change(site.siteId, stored, true)).rejects.toThrow('the change fails');
    await dropStoredPicture(t.tenantId, stored);
    expect(filesInStore()).toBe(0);
    expect(await rowsOf(site.siteId)).toEqual([]);
    expect(await objectRows(stored.sizes.map((s) => s.fileId))).toEqual([]);
  });

  it('a drop after a change that did commit takes nothing away', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, wide);
    const added = await change(site.siteId, stored);
    await dropStoredPicture(t.tenantId, stored);
    expect(filesInStore()).toBe(4);
    expect((await siteImage(site, added.id, 480))?.width).toBe(480);
  });

  it('a write that fails takes the others with it', async () => {
    const site = await newSite();
    failing.write = 3;
    await expect(putSitePicture(db(), site.siteId, wide)).rejects.toThrow('the store is full');
    expect(failing.seen).toBe(4);
    expect(filesInStore()).toBe(0);
  });

  it('a picture that is gone when it is added is refused', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, narrow);
    await expect(change(site.siteId, { ...stored, existing: newId() })).rejects.toMatchObject({
      code: 'gone',
    });
    await dropStoredPicture(t.tenantId, stored);
  });
});

describe('no order of calls takes a file from a picture that is there', () => {
  /** A change that has written its rows and then waits: `end` lets it go on. */
  function open(siteId: string, stored: StoredPicture, fail = false) {
    let end = () => {};
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    let result: ReturnType<typeof change> | undefined;
    const written = new Promise<void>((resolve, reject) => {
      result = change(siteId, stored, fail, () => {
        resolve();
        return ended;
      });
      // When the rows are never written the case fails and does not hang.
      result.catch(reject);
    });
    return { written, end, result: result as ReturnType<typeof change> };
  }
  const soon = () => new Promise<void>((resolve) => setTimeout(resolve, 300));

  async function whole(site: SiteRef, id: string) {
    for (const width of [480, 960, 1440, 1920]) {
      expect((await siteImage(site, id, width))?.width, `${width}`).toBe(width);
    }
  }

  it('one add fails while the other waits for it: the other is the picture', async () => {
    const site = await newSite();
    const one = await putSitePicture(db(), site.siteId, wide);
    const two = await putSitePicture(db(), site.siteId, wide);
    const first = open(site.siteId, one, true);
    await first.written;
    const second = change(site.siteId, two);
    await soon();
    first.end();
    await expect(first.result).rejects.toThrow('the change fails');
    const added = await second;
    expect(added.repeated).toBe(false);
    // Every way to call the drop too often: of both, twice, at once.
    await Promise.all([one, two, one, two].map((s) => dropStoredPicture(t.tenantId, s)));
    expect(filesInStore()).toBe(4);
    await whole(site, added.id);
  });

  it('one add answers repeated while the other commits', async () => {
    const site = await newSite();
    const one = await putSitePicture(db(), site.siteId, wide);
    const two = await putSitePicture(db(), site.siteId, wide);
    const first = open(site.siteId, one);
    await first.written;
    const second = change(site.siteId, two);
    await soon();
    first.end();
    const added = await first.result;
    expect(added.repeated).toBe(false);
    expect(await second).toEqual({ id: added.id, repeated: true });
    // Forgotten, the second's files stay beside the picture and do no harm.
    expect(filesInStore()).toBe(8);
    await whole(site, added.id);
    await dropStoredPicture(t.tenantId, two);
    await dropStoredPicture(t.tenantId, two);
    expect(filesInStore()).toBe(4);
    await whole(site, added.id);
  });

  it('a drop while the change is not over waits for its end', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, wide);
    // As after a connection lost at the commit: the caller has an error, the row still comes.
    const late = open(site.siteId, stored);
    await late.written;
    const dropped = dropStoredPicture(t.tenantId, stored);
    await Promise.race([dropped, soon()]);
    late.end();
    const added = await late.result;
    await dropped;
    expect(filesInStore()).toBe(4);
    await whole(site, added.id);
  });

  it('what was dropped is not added again, and what was kept is found', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, wide);
    await expect(change(site.siteId, stored, true)).rejects.toThrow('the change fails');
    await dropStoredPicture(t.tenantId, stored);
    await expect(change(site.siteId, stored)).rejects.toMatchObject({ code: 'gone' });
    expect(await rowsOf(site.siteId)).toEqual([]);
    const added = await add(site, wide);
    expect(added.repeated).toBe(false);
    await whole(site, added.id);
    expect(await change(site.siteId, stored)).toEqual({ id: added.id, repeated: true });
  });

  it("another site's picture of the same content keeps its files", async () => {
    const [here, there] = [await newSite(), await newSite()];
    const mine = await putSitePicture(db(), here.siteId, wide);
    const theirs = await putSitePicture(db(), there.siteId, wide);
    const added = await change(there.siteId, theirs);
    // What was put for one site cannot be the picture of a second one as well.
    await expect(change(here.siteId, theirs)).rejects.toMatchObject({ code: '23505' });
    await Promise.all([mine, theirs].map((s) => dropStoredPicture(t.tenantId, s)));
    expect(filesInStore()).toBe(4);
    await whole(there, added.id);
    expect(await rowsOf(here.siteId)).toEqual([]);
  });
});

it('storage_bytes counts each stored file once, a repeated picture never, a dropped one not at all', async () => {
  const own = await createTestTenant();
  try {
    const ownDb = getTenantDb(own.tenantId);
    const run = (siteId: string, stored: StoredPicture, fail = false) =>
      inChange(own, async (tx) => {
        const added = await addSiteImage(tx, siteId, stored, from);
        if (fail) throw new Error('the change fails');
        return added;
      });
    const put = (siteId: string, picture: SafePicture) => putSitePicture(ownDb, siteId, picture);
    /** What the daily sweep writes to `usage_daily`, read back from there. */
    const counted = async () => {
      const { day, storageBytes } = await measureTenantUsage(own.tenantId);
      const [row] = await platformSql(
        `select value::text as value from platform.usage_daily
          where tenant_id = $1::uuid and day = $2::date and metric = 'storage_bytes'`,
        [own.tenantId, day],
      );
      expect(Number(row?.value)).toBe(storageBytes);
      return storageBytes;
    };
    const bytesIn = (picture: SafePicture) =>
      picture.files.reduce((sum, file) => sum + file.bytes.length, 0);
    expect(wide.files).toHaveLength(4);
    const [one, two] = [(await makeSite(own)).siteId, (await makeSite(own)).siteId];
    expect(await counted()).toBe(0);

    // Eight at once, of which seven are repeated; before their files are dropped, and after.
    const stored = await Promise.all(Array.from({ length: 8 }, () => put(one, wide)));
    expect(await counted()).toBe(0);
    const added = await Promise.all(stored.map((s) => run(one, s)));
    expect(added.filter((a) => a.repeated)).toHaveLength(7);
    expect(await counted()).toBe(bytesIn(wide));
    await Promise.all(stored.map((s) => dropStoredPicture(own.tenantId, s)));
    expect(await counted()).toBe(bytesIn(wide));

    // Once more, the ordinary way.
    const again = await put(one, wide);
    expect((await run(one, again)).repeated).toBe(true);
    expect(await counted()).toBe(bytesIn(wide));

    // A change that failed.
    const lost = await put(one, narrow);
    await expect(run(one, lost, true)).rejects.toThrow('the change fails');
    expect(await counted()).toBe(bytesIn(wide));
    await dropStoredPicture(own.tenantId, lost);
    expect(await counted()).toBe(bytesIn(wide));

    // Another picture, and the first one at a second site, which stores files of its own.
    await run(one, await put(one, narrow));
    expect(await counted()).toBe(bytesIn(wide) + bytesIn(narrow));
    await run(two, await put(two, wide));
    expect(await counted()).toBe(2 * bytesIn(wide) + bytesIn(narrow));
    expect(filesInStore()).toBe(9);
  } finally {
    await purgeTenant(own.tenantId);
  }
});

describe('without an object store', () => {
  it('nothing is stored or served', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, narrow);
    const added = await change(site.siteId, stored);
    vi.stubEnv('APP_ENV', 'production');
    const missing = { name: 'SitePictureError', code: 'store_missing' };
    await expect(putSitePicture(db(), site.siteId, wide)).rejects.toMatchObject(missing);
    await expect(siteImage(site, added.id, 480)).rejects.toMatchObject(missing);
    await expect(dropStoredPicture(t.tenantId, stored)).resolves.toBeUndefined();
  });
});

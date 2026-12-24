// The pictures of a website (track TWS1, docs/design/part-45.md 4; autobuild/SPEC.md Q45.110): what
// `safePicture` made is stored once per site, read back byte for byte, served in the nearest width
// there is, and no change that fails or repeats leaves a file. Whose pictures are whose is in
// test/isolation/sites.test.ts. A tenant of this file only; made-up pictures.
import { readdirSync } from 'node:fs';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { pictureWidths } from '@erp/site';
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
import { sha256Hex, useLocalStore } from '../files/support.ts';
import { jpegOf, pngOfRaster, quarters, webpOf } from '../images/files.ts';
import { makeSite, tenantSql } from './support.ts';

/** Which write of the store fails, counted from 1; 0: none. */
const failing = vi.hoisted(() => ({ write: 0, seen: 0 }));
vi.mock('../../src/adapters/object-store.ts', async (original) => {
  const real = await original<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...real,
    objectStore: (): ObjectStore | null => {
      const store = real.objectStore();
      return (
        store && {
          ...store,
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

const change = (siteId: string, stored: StoredPicture, fail = false) =>
  commitChange(db(), {
    actor: actor(),
    action: 'site.image.add',
    object: { kind: 'site', id: siteId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const added = await addSiteImage(tx, siteId, stored, from);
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

    for (const one of safe.files) {
      const served = await siteImage(site, added.id, one.width);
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

  it('in the nearest width there is, and in no other', async () => {
    const site = await newSite();
    const big = await add(site, wide);
    const small = await add(site, narrow);
    for (const [asked, given] of [
      [1, 480],
      [480, 480],
      [481, 960],
      [961, 1440],
      [1920, 1920],
    ] as const) {
      expect((await siteImage(site, big.id, asked))?.width, `${asked}`).toBe(given);
    }
    for (const asked of [1, 300, 301, 1920]) {
      expect((await siteImage(site, small.id, asked))?.width, `${asked}`).toBe(300);
    }
    for (const asked of [0, -1, 1.5, 1921, 1e9, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await siteImage(site, big.id, asked), `${asked}`).toBeNull();
    }
    for (const id of ['', 'x', `${big.id}'`, big.id.toUpperCase(), newId()]) {
      expect(await siteImage(site, id, 480), id).toBeNull();
    }
  });

  it('is null when its object is gone', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, narrow);
    const added = await change(site.siteId, stored);
    dir = useLocalStore();
    expect(await siteImage(site, added.id, 300)).toBeNull();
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
    expect((await siteImage(site, added.id, 300))?.width).toBe(300);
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

describe('without an object store', () => {
  it('nothing is stored or served', async () => {
    const site = await newSite();
    const stored = await putSitePicture(db(), site.siteId, narrow);
    const added = await change(site.siteId, stored);
    vi.stubEnv('APP_ENV', 'production');
    const missing = { name: 'SitePictureError', code: 'store_missing' };
    await expect(putSitePicture(db(), site.siteId, wide)).rejects.toMatchObject(missing);
    await expect(siteImage(site, added.id, 300)).rejects.toMatchObject(missing);
    await expect(dropStoredPicture(t.tenantId, stored)).resolves.toBeUndefined();
  });
});

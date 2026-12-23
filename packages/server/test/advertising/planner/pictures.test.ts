// Clean files and the size of a picture (Q41.1422): the four formats, a size behind metadata,
// large, cut-off and wrong bytes, the 2 % of a ratio, and files that are not to be taken.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../../src/adapters/object-store.ts';
import { cleanFile, pictureSize, ratioOf } from '../../../src/advertising/planner/pictures.ts';
import { inTenant } from '../../files/jobs-support.ts';
import { useLocalStore } from '../../files/support.ts';

const MIB6 = 6 * 1024 * 1024;

const be16 = (n: number) => [n >> 8, n & 0xff];
const be32 = (n: number) => [...be16(n >>> 16), ...be16(n & 0xffff)];
const le16 = (n: number) => [n & 0xff, n >> 8];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, n >> 16];
const text = (s: string) => [...Buffer.from(s, 'latin1')];

const png = (w: number, h: number) =>
  Uint8Array.from([
    0x89,
    ...text('PNG\r\n\x1a\n'),
    ...be32(13),
    ...text('IHDR'),
    ...be32(w),
    ...be32(h),
    8,
    6,
    0,
    0,
    0,
  ]);
const gif = (w: number, h: number) => Uint8Array.from([...text('GIF89a'), ...le16(w), ...le16(h)]);
const webp = (w: number, h: number) =>
  Uint8Array.from([
    ...text('RIFF'),
    22,
    0,
    0,
    0,
    ...text('WEBPVP8X'),
    10,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    ...le24(w - 1),
    ...le24(h - 1),
  ]);

/** The frame header of a JPEG. */
const frame = (w: number, h: number) =>
  Uint8Array.from([0xff, 0xc0, ...be16(11), 8, ...be16(h), ...be16(w), 1, 1, 0x11, 0]);

/** A JPEG whose frame header starts `before` bytes into the file, behind metadata segments. */
function jpeg(w: number, h: number, before = 2): Uint8Array {
  const header = frame(w, h);
  const out = new Uint8Array(before + header.length);
  out.set([0xff, 0xd8]);
  for (let at = 2; at < before; ) {
    let length = Math.min(before - at, 0xffff);
    // A segment takes four bytes at least: leave room for the next one.
    if (before - at - length > 0 && before - at - length < 4) length -= 4;
    out.set([0xff, 0xe1, ...be16(length - 2)], at);
    at += length;
  }
  out.set(header, before);
  return out;
}

let store: ObjectStore;
let tenant: TestTenant;
let other: TestTenant;
let db: TenantDb;

beforeAll(async () => {
  tenant = await createTestTenant();
  other = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
  await purgeTenant(other.tenantId);
});
beforeEach(() => {
  useLocalStore();
  store = objectStore() as ObjectStore;
});
afterEach(() => vi.unstubAllEnvs());

/** A file row of `t` with its bytes; answers the id. */
async function fileOf(
  contentType: string,
  bytes: Uint8Array | null,
  over: { t?: TestTenant; status?: string; deleted?: boolean } = {},
): Promise<string> {
  const t = over.t ?? tenant;
  const id = newId();
  await inTenant(
    t,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by, deleted_at)
     values ($1::uuid, $2::uuid, 'attachment', 'picture', $3, $4, $5, $6::uuid,
             case when $7 then now() end)`,
    [
      t.tenantId,
      id,
      contentType,
      bytes?.length ?? 1,
      over.status ?? 'clean',
      newId(),
      over.deleted === true,
    ],
  );
  if (bytes) await store.write({ tenantId: t.tenantId, fileId: id, contentType, bytes });
  return id;
}

/** The size of a stored clean file of these bytes. */
async function sizeOf(contentType: string, bytes: Uint8Array | null) {
  const file = await cleanFile(db, await fileOf(contentType, bytes));
  if (!file) throw new Error('the file is not clean');
  return pictureSize(db, file);
}

describe('cleanFile', () => {
  it('gives a clean file of the tenant with its type and size', async () => {
    const id = await fileOf('image/png', png(3, 2));
    const expected = { id, contentType: 'image/png', size: png(3, 2).length };
    expect(await cleanFile(db, id)).toEqual(expected);
    expect(await cleanFile(db, id.toUpperCase())).toEqual(expected);
  });

  it('gives nothing for a file not clean, deleted, of another tenant, unknown or malformed', async () => {
    for (const status of ['uploading', 'scanning', 'infected', 'failed']) {
      const id = await fileOf('image/png', png(3, 2), { status });
      expect(await cleanFile(db, id), status).toBeNull();
    }
    const deleted = await fileOf('image/png', png(3, 2), { deleted: true });
    const theirs = await fileOf('image/png', png(3, 2), { t: other });
    for (const id of [deleted, theirs, newId(), '', 'not-an-id']) {
      expect(await cleanFile(db, id), id).toBeNull();
    }
    expect(await cleanFile(getTenantDb(other.tenantId), theirs)).not.toBeNull();
  });
});

describe('pictureSize', () => {
  it.each([
    ['image/png', png(1200, 628)],
    ['image/jpeg', jpeg(1200, 628)],
    ['image/gif', gif(1200, 628)],
    ['image/webp', webp(1200, 628)],
  ])('reads %s', async (type, bytes) => {
    expect(await sizeOf(type, bytes)).toEqual({ width: 1200, height: 628 });
  });

  it('reads a JPEG whose size stands behind 65,536 bytes of metadata', async () => {
    expect(await sizeOf('image/jpeg', jpeg(640, 480, 200_000))).toEqual({
      width: 640,
      height: 480,
    });
  });

  it('looks at a file of 6 MiB to its end and gives up on a larger one', async () => {
    const atLimit = jpeg(640, 480, MIB6 - frame(1, 1).length);
    expect(atLimit).toHaveLength(MIB6);
    expect(await sizeOf('image/jpeg', atLimit)).toEqual({ width: 640, height: 480 });
    const over = new Uint8Array(MIB6 + 1);
    over.set(atLimit);
    expect(await sizeOf('image/jpeg', over)).toBeNull();
    expect(await sizeOf('image/jpeg', jpeg(640, 480, MIB6 + 100))).toBeNull();
  });

  it('gives the size the first bytes show, also of a file over 6 MiB', async () => {
    const large = new Uint8Array(MIB6 + 1);
    large.set(png(10, 20));
    expect(await sizeOf('image/png', large)).toEqual({ width: 10, height: 20 });
  });

  it.each([
    ['a PNG cut off', 'image/png', png(1200, 628).slice(0, 20)],
    ['a GIF cut off', 'image/gif', gif(1200, 628).slice(0, 8)],
    ['a WebP cut off', 'image/webp', webp(1200, 628).slice(0, 26)],
    ['a JPEG cut off', 'image/jpeg', jpeg(1200, 628, 1000).slice(0, 500)],
    ['a long JPEG without a frame', 'image/jpeg', jpeg(1200, 628, 100_000).slice(0, 90_000)],
    ['text', 'image/png', Uint8Array.from(text('not a picture at all'))],
    ['zeros', 'image/webp', new Uint8Array(100_000)],
    ['no bytes', 'image/png', new Uint8Array(1)],
    ['a width of 0', 'image/png', png(0, 628)],
    ['a file that is no picture by its type', 'application/pdf', png(3, 2)],
    ['a picture of a fifth type', 'image/avif', png(3, 2)],
  ])('gives nothing for %s', async (_, type, bytes) => {
    expect(await sizeOf(type, bytes)).toBeNull();
  });

  it('gives nothing when the bytes are missing, the store fails or there is none', async () => {
    expect(await sizeOf('image/png', null)).toBeNull();
    const file = await cleanFile(db, await fileOf('image/png', png(3, 2)));
    if (!file) throw new Error('the file is not clean');
    expect(await pictureSize(db, { ...file, id: 'not-an-id' })).toBeNull();
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    expect(objectStore()).toBeNull();
    expect(await pictureSize(db, file)).toBeNull();
  });

  it('reads the bytes of this tenant only, whatever file it is handed', async () => {
    const id = await fileOf('image/png', png(3, 2), { t: other });
    expect(await pictureSize(db, { id, contentType: 'image/png', size: 33 })).toBeNull();
  });
});

describe('ratioOf', () => {
  const RATIOS = ['1:1', '1.91:1', '4:5', '9:16'] as const;

  it.each([
    [1200, 628, '1.91:1'],
    [1080, 1350, '4:5'],
    [1080, 1920, '9:16'],
    [1019, 1000, '1:1'],
    [1020, 1000, '1:1'],
    [1021, 1000, null],
    [981, 1000, '1:1'],
    [980, 1000, '1:1'],
    [979, 1000, null],
    [300, 100, null],
    [0, 100, null],
    [100, 0, null],
    [0, 0, null],
  ])('%i by %i is %s', (width, height, ratio) => {
    expect(ratioOf({ width, height }, RATIOS)).toBe(ratio);
  });

  it('takes the nearest of two within, and only one of the list it is given', () => {
    expect(ratioOf({ width: 101, height: 100 }, ['1:1', '1.015:1'])).toBe('1.015:1');
    expect(ratioOf({ width: 101, height: 100 }, ['1.015:1', '1:1'])).toBe('1.015:1');
    expect(ratioOf({ width: 100, height: 100 }, ['4:5'])).toBeNull();
    expect(ratioOf({ width: 100, height: 100 }, ['square', '1:1'])).toBe('1:1');
    expect(ratioOf({ width: 100, height: 100 }, [])).toBeNull();
  });
});

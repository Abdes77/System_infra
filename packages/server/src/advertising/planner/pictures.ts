// Is a file a clean one of this tenant, and which aspect ratio do a picture's bytes have
// (Q41.1422). Both only read. The size comes from the package `image-dimensions`.
import type { TenantDb } from '@erp/db';
import { imageDimensionsFromData } from 'image-dimensions';
import { objectStore } from '../../adapters/object-store.ts';

export interface CleanFile {
  id: string;
  contentType: string;
  /** Bytes, as the file's row has it. */
  size: number;
}
export interface PictureSize {
  width: number;
  height: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);
const PICTURE_FORMATS: ReadonlySet<string> = new Set(['png', 'jpeg', 'gif', 'webp']);
const HEAD_BYTES = 65_536;
const MAX_PICTURE_BYTES = 6 * 1024 * 1024;
const TOLERANCE = 0.02;
/** A side exactly 2 % off stays within, whatever the last digit of the division says. */
const ROUNDING = 1e-12;

/** The tenant's file when it is scanned as clean and not deleted, else null. */
export async function cleanFile(db: TenantDb, id: string): Promise<CleanFile | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<{ id: string; content_type: string; size: string }>(
      `select id::text, content_type, size::text from tenant.file_objects
        where tenant_id = $1::uuid and id = $2::uuid and status = 'clean' and deleted_at is null`,
      [tx.tenantId, id.toLowerCase()],
    ),
  );
  return row ? { id: row.id, contentType: row.content_type, size: Number(row.size) } : null;
}

/** The size the bytes show, or null: no picture of the four formats, cut off, or a side of 0. */
function sizeIn(bytes: Uint8Array): PictureSize | null {
  const found = imageDimensionsFromData(bytes);
  if (!found || !PICTURE_FORMATS.has(found.type) || !found.width || !found.height) return null;
  return { width: found.width, height: found.height };
}

/**
 * The width and height of a PNG, JPEG, GIF or WebP file, from its first 64 KiB, else from the
 * whole file up to 6 MiB. Null when it is larger, unreadable or there is no object store.
 *
 * The size is the stored one: `image-dimensions` does not apply a JPEG's orientation, so a phone
 * photo turned by its metadata is reported with width and height swapped.
 */
export async function pictureSize(db: TenantDb, file: CleanFile): Promise<PictureSize | null> {
  if (!PICTURE_TYPES.has(file.contentType)) return null;
  try {
    const store = objectStore();
    if (!store) return null;
    const ref = { tenantId: db.tenantId, fileId: file.id };
    const head = await store.readRange({ ...ref, from: 0, to: HEAD_BYTES });
    if (!head) return null;
    const found = sizeIn(head);
    // A head shorter than asked for is the whole file: there is no more to look at.
    if (found || head.length < HEAD_BYTES) return found;
    // One byte more than allowed shows a file that is too large, whatever its row says.
    const whole = await store.readRange({ ...ref, from: 0, to: MAX_PICTURE_BYTES + 1 });
    return whole && whole.length <= MAX_PICTURE_BYTES ? sizeIn(whole) : null;
  } catch {
    // A store that fails or bytes the parser cannot take: unknown size, never a stopped run.
    return null;
  }
}

/**
 * The ratio of `ratios` (such as `1.91:1`) nearest to the size, when it is within 2 % of it, else
 * null. Of two equally near ones the first.
 */
export function ratioOf<T extends string>(size: PictureSize, ratios: readonly T[]): T | null {
  let nearest: T | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (const ratio of ratios) {
    const sides = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio);
    if (!sides) continue;
    const wanted = size.height * Number(sides[1]);
    const off = Math.abs(size.width * Number(sides[2]) - wanted) / wanted;
    // A side of 0 makes `off` 1, infinite or no number: none of them is within.
    if (off <= TOLERANCE + ROUNDING && off < least) {
      nearest = ratio;
      least = off;
    }
  }
  return nearest;
}

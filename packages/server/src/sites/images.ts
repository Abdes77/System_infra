// The pictures of a website (track TWS1, docs/design/part-45.md 4; autobuild/SPEC.md Q45.110).
// What `safePicture` made belongs to one site, is stored once under its SHA-256 and served in the
// widths of `SITE_IMAGE_WIDTHS` only. Adding takes two calls, because the object store may not be
// asked inside a transaction:
//
//   const stored = await putSitePicture(db, siteId, picture);          // no transaction open
//   const added = await commitChange(db, { apply: (tx) => addSiteImage(tx, siteId, stored, from) });
//   after a change that failed, and after one that answered `repeated`: dropStoredPicture
//
// A process that stops between the two leaves files that no row names: they are never served and
// go with the tenant (`removeTenant`).
//
// Serving reads `site_images` and the object only, never `file_objects`: a tenant restore rewinds
// that table and keeps this one, and pictures of a live site must not vanish with it. The
// `file_objects` rows are there for the storage count, the staff export and tenant deletion.
import { createHash } from 'node:crypto';
import { getTenantDb, type SqlRunner, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { SITE_IMAGE_WIDTHS } from '@erp/site';
import { type ObjectStore, objectStore } from '../adapters/object-store.ts';
import type { SafePicture } from '../images/safe.ts';
import type { SiteRef } from './host.ts';

/** The kind in `tenant.file_objects`. */
export const SITE_IMAGE_KIND = 'site_image';

const CONTENT_TYPE = 'image/webp';
/** The widths that are answered. */
const SERVED: ReadonlySet<number> = new Set(SITE_IMAGE_WIDTHS);
/** How many files go to the object store at once. */
const AT_ONCE = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface StoredFile {
  width: number;
  fileId: string;
  bytes: number;
  /** Hex SHA-256 of the file's bytes. */
  sha256: string;
}

export interface StoredPicture {
  sha256: string;
  width: number;
  height: number;
  /** Rising by width. */
  sizes: readonly StoredFile[];
  /** The id of this picture when the site has it already (nothing was written), else null. */
  existing: string | null;
}

/** Where a picture came from: a short code (`upload`, `website`, `knowledge`) and its address. */
export interface SiteImageSource {
  source: string;
  url: string | null;
}

export type SitePictureErrorCode = 'store_missing' | 'gone';

export class SitePictureError extends Error {
  readonly code: SitePictureErrorCode;
  constructor(code: SitePictureErrorCode) {
    super(`site pictures: ${code}`);
    this.name = 'SitePictureError';
    this.code = code;
  }
}

function theStore(): ObjectStore {
  const store = objectStore();
  if (!store) throw new SitePictureError('store_missing');
  return store;
}

type ImageRow = { id: string; width: number; height: number; sizes: StoredFile[] };

const bySha = (run: SqlRunner, tenantId: string, siteId: string, sha256: string) =>
  run.query<ImageRow>(
    `select id::text as id, width, height, sizes from tenant.site_images
      where tenant_id = $1::uuid and site_id = $2::uuid and sha256 = $3`,
    [tenantId, siteId, sha256],
  );

/**
 * The files of the pictures that were dropped in this process: no row may name them any more. Kept
 * by the list of files, which a copy of the picture shares, and only as long as that list lives.
 */
const dropped = new WeakSet<readonly StoredFile[]>();

/**
 * Waits for whoever adds or drops this very picture, until the transaction ends. So a drop sees the
 * row of a change that is still being committed, also when its caller lost the connection at the
 * commit and took the change for a failed one. Every put has file ids of its own, so nobody else
 * waits. The next statement sees what was committed meanwhile.
 */
async function lockPicture(run: SqlRunner, tenantId: string, sizes: readonly StoredFile[]) {
  await run.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `tenant.site_images:${tenantId}:${sizes[0]?.fileId}`,
  ]);
}

/** The picture of this content the site has already, or null. */
export async function sitePictureOf(
  db: TenantDb,
  siteId: string,
  sha256: string,
): Promise<{ id: string; width: number; height: number } | null> {
  const [had] = await db.read((tx) => bySha(tx, tx.tenantId, siteId, sha256));
  return had ? { id: had.id, width: had.width, height: had.height } : null;
}

/** Removes the files; one that cannot be removed is left, as a file no row names does no harm. */
async function removeFiles(
  store: ObjectStore,
  tenantId: string,
  fileIds: readonly string[],
): Promise<void> {
  await Promise.allSettled(fileIds.map((fileId) => store.remove({ tenantId, fileId })));
}

/**
 * Writes the files of `picture` to the object store, or answers `existing` when this site has the
 * picture already. Call it with no transaction open. It leaves no file behind when it rejects.
 */
export async function putSitePicture(
  db: TenantDb,
  siteId: string,
  picture: SafePicture,
): Promise<StoredPicture> {
  const store = theStore();
  const { tenantId } = db;
  const { sha256 } = picture;
  const [had] = await db.read((tx) => bySha(tx, tenantId, siteId, sha256));
  if (had) {
    const { id, width, height, sizes } = had;
    return { sha256, width, height, sizes, existing: id };
  }

  const files = picture.files.map(({ width, bytes }) => ({
    width,
    fileId: newId(),
    content: bytes,
  }));
  const sizes: StoredFile[] = files.map(({ width, fileId, content }) => ({
    width,
    fileId,
    bytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex'),
  }));
  for (let from = 0; from < files.length; from += AT_ONCE) {
    const written = await Promise.allSettled(
      files
        .slice(from, from + AT_ONCE)
        .map(({ fileId, content }) =>
          store.write({ tenantId, fileId, contentType: CONTENT_TYPE, bytes: content }),
        ),
    );
    const failed = written.find((one) => one.status === 'rejected');
    if (failed) {
      // Every write has ended, so nothing arrives after the removal.
      await removeFiles(
        store,
        tenantId,
        files.map((f) => f.fileId),
      );
      throw failed.reason;
    }
  }
  return { sha256, width: picture.width, height: picture.height, sizes, existing: null };
}

/**
 * The rows of a stored picture, inside the caller's change: one of `site_images`, and one of
 * `file_objects` for each file. The same picture again answers the first id with `repeated`, also
 * when both were put at the same time; the files of the second are then the caller's to drop.
 * Throws `SitePictureError('gone')` when `picture.existing` is no picture of this site, and when the
 * picture was dropped: its files are removed, so it has to be put again.
 */
export async function addSiteImage(
  tx: TenantWriteTx,
  siteId: string,
  picture: StoredPicture,
  source: SiteImageSource,
): Promise<{ id: string; repeated: boolean }> {
  const { tenantId } = tx;
  if (picture.existing === null) await lockPicture(tx, tenantId, picture.sizes);
  if (picture.existing === null && !dropped.has(picture.sizes)) {
    const [made] = await tx.query<{ id: string }>(
      `insert into tenant.site_images
         (tenant_id, id, site_id, sha256, width, height, sizes, source, source_url)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb, $8, $9)
       on conflict (tenant_id, site_id, sha256) do nothing
       returning id::text as id`,
      [
        tenantId,
        newId(),
        siteId,
        picture.sha256,
        picture.width,
        picture.height,
        JSON.stringify(picture.sizes),
        source.source,
        source.url,
      ],
    );
    if (made) {
      for (const file of picture.sizes) {
        await tx.query(
          `insert into tenant.file_objects
             (tenant_id, id, kind, name, content_type, size, sha256, status)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, $7, 'clean')`,
          [
            tenantId,
            file.fileId,
            SITE_IMAGE_KIND,
            `${picture.sha256.slice(0, 16)}-${file.width}.webp`,
            CONTENT_TYPE,
            file.bytes,
            file.sha256,
          ],
        );
      }
      return { id: made.id, repeated: false };
    }
  }
  const [first] = await bySha(tx, tenantId, siteId, picture.sha256);
  if (!first) throw new SitePictureError('gone');
  return { id: first.id, repeated: true };
}

/**
 * Removes the files that `putSitePicture` wrote for a picture whose change failed, or answered
 * `repeated`. A file that a row names stays, so a change that did commit after all loses nothing;
 * one that is not over yet is waited for, so call it with no transaction open. A dropped picture
 * cannot be added any more. Never rejects: it is called on the way out of a failure, which it must
 * not hide.
 */
export async function dropStoredPicture(tenantId: string, picture: StoredPicture): Promise<void> {
  // Nothing was written for it: the files are those of the picture the site has.
  if (picture.existing !== null) return;
  // Before the lock: an add that gets it later finds the mark, one that had it left its row.
  dropped.add(picture.sizes);
  try {
    const store = objectStore();
    if (!store) return;
    const rows = await getTenantDb(tenantId).read(async (tx) => {
      await lockPicture(tx, tenantId, picture.sizes);
      return tx.query<{ sizes: StoredFile[] }>(
        'select sizes from tenant.site_images where tenant_id = $1::uuid and sha256 = $2',
        [tenantId, picture.sha256],
      );
    });
    const named = new Set(rows.flatMap((row) => row.sizes.map((file) => file.fileId)));
    const unnamed = picture.sizes.map((f) => f.fileId).filter((fileId) => !named.has(fileId));
    await removeFiles(store, tenantId, unnamed);
  } catch {
    // Without the rows, or while a change holds the picture, nobody knows what is named: the files
    // stay.
  }
}

/** The ids of the pictures of a site, for `checkSite`; `run` is a tenant's transaction. */
export async function siteImageIds(run: SqlRunner, siteId: string): Promise<ReadonlySet<string>> {
  const rows = await run.query<{ id: string }>(
    `select id::text as id from tenant.site_images
      where tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
        and site_id = $1::uuid`,
    [siteId],
  );
  return new Set(rows.map((row) => row.id));
}

/**
 * The picture `id` of this site in its smallest file at least `width` wide, else in its widest.
 * Null for a `width` that is not one of `SITE_IMAGE_WIDTHS`, before the store or the database is
 * asked: a made-up width costs nothing. Nothing is kept here, so each call for a width of the list
 * reads the object. Null too for an id that is no picture of this site, and for a missing object.
 */
export async function siteImage(
  site: SiteRef,
  id: string,
  width: number,
): Promise<{ bytes: Uint8Array; width: number; etag: string } | null> {
  if (!SERVED.has(width)) return null;
  const store = theStore();
  // The id is a visitor's: nothing but a uuid reaches the database.
  if (!UUID.test(id)) return null;
  const { tenantId, siteId } = site;
  const [row] = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ sha256: string; sizes: StoredFile[] }>(
      `select sha256, sizes from tenant.site_images
        where tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid`,
      [tenantId, siteId, id],
    ),
  );
  if (!row) return null;
  const rising = [...row.sizes].sort((a, b) => a.width - b.width);
  const file = rising.find((one) => one.width >= width) ?? rising.at(-1);
  if (!file) return null;
  const bytes = await store.read({ tenantId, fileId: file.fileId });
  if (bytes === null) return null;
  return { bytes, width: file.width, etag: `"${row.sha256}-${file.width}"` };
}

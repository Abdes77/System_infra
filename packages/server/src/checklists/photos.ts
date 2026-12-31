// The photos of a checklist (docs/design/part-50.md 4 "Files", 5.1 and 6.1; autobuild/SPEC.md
// Q50.107, Q50.108, Q50.123): the only code that writes `tenant.checklist_photos`, but for what
// removes a whole checklist and for the small pictures of the report.
//
// - A photo is a file taken into the keeping of the checklist (`../files/take.ts`), so no record,
//   no other module and no other photo has it. It is never replaced and never removed alone: a
//   wrong one is set aside with a reason, stays and is marked.
// - A photo id names one photo. The same one again for the same point adds nothing, also when the
//   file was uploaded a second time: that upload is left to the sweep.
// - A photo is shown only while its file is `clean`, through an address of 60 seconds, to who may
//   read the checklist. One that is not shown says so with a code.
// - Without the feature `files.attachments` or a file store there are no photos here; checklists
//   work without them.
//
// Order of locks: the command, the record, the checklist, the files (`access.ts`). Every count is
// made under the lock on the checklist, so two calls at once cannot pass a limit together. Audit
// rows and events hold ids, keys and counts: never the reason or the name of a file.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import { CHECKLIST_LIMITS, type ChecklistDoc } from '@erp/preparation';
import { NotFoundError } from '@erp/records';
import { INLINE_TYPES, objectStore } from '../adapters/object-store.ts';
import { DOWNLOAD_LINK_SECONDS } from '../files/held.ts';
import { type TakenFrom, takeFiles } from '../files/take.ts';
import { unstorableText } from '../storable-text.ts';
import {
  accessTo,
  type ChecklistCaller,
  type ChecklistRow,
  checklistRow,
  holdChecklist,
  storedId,
} from './access.ts';
import type { ChecklistChange } from './origins.ts';
import { CHECKLIST_KIND } from './start.ts';

/** The topics of this file; the payload of both is `{ id }`, the checklist's. */
export const CHECKLIST_PHOTOS_ADDED = 'checklist.photos.added';
export const CHECKLIST_PHOTO_SET_ASIDE = 'checklist.photo.set_aside';
/** The most addresses of one call of `photoLinks`. */
export const PHOTO_LINKS_MAX = 60;
/** The key under which the links of partners register as who holds their uploads (TPREP4). */
export const LINK_FILE_HOLDER = 'action_links';

const { itemPhotos, checklistPhotos, savePhotos, noteChars } = CHECKLIST_LIMITS;
/** What a photo may be: the pictures a browser shows. */
const PICTURE_TYPES = INLINE_TYPES.filter((type) => type.startsWith('image/'));

const refuse = (path: string, code: string, message?: string): ValidationError =>
  new ValidationError([{ path, code, ...(message === undefined ? {} : { message }) }]);

/** Who asks, by what the workspace has: its feature keys. */
export interface PhotoContext {
  features: readonly string[];
}

/** Whether the workspace takes and shows photos. */
export const photosPossible = (ctx: PhotoContext): boolean =>
  ctx.features.includes('files.attachments') && objectStore() !== null;

// ---------- adding ----------

export interface PhotoInput {
  /** Made by who adds it; the same id again is the same photo. */
  id: string;
  itemKey: string;
  fileId: string;
  /** When the device says it was taken; its clock may be wrong. */
  takenAt: Date | null;
}
/** Whose uploads the photos are: a person's, or those of a link. */
export type PhotosFrom = { userId: string | null } | { linkId: string };

/** The points of the version a checklist was started from, by key. */
async function pointsOf(tx: TenantWriteTx, versionId: string) {
  const [row] = await tx.query<{ doc: ChecklistDoc }>(
    `select doc from tenant.checklist_template_versions
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, versionId],
  );
  if (row === undefined) throw new Error('checklist: its version of the template is not there');
  return new Map(row.doc.sections.flatMap(({ items }) => items).map((item) => [item.key, item]));
}

type StoredPhoto = {
  id: string;
  /** It is a photo of this checklist. */
  here: boolean;
  itemKey: string;
  position: number;
  /** It counts for its point, as `incomplete` counts: not set aside and not refused. */
  counts: boolean;
};

/** The photos of the checklist, and those of others that have one of `ids`. */
const photosNow = (
  tx: TenantWriteTx,
  checklistId: string,
  ids: readonly string[],
): Promise<StoredPhoto[]> =>
  tx.query<StoredPhoto>(
    `select p.id::text as id, p.checklist_id = $2::uuid as here, p.item_key as "itemKey",
            p.position,
            p.set_aside_at is null and coalesce(f.status, 'failed') not in ('infected', 'failed')
              as counts
       from tenant.checklist_photos p
       left join tenant.file_objects f on f.tenant_id = p.tenant_id and f.id = p.file_id
      where p.tenant_id = $1::uuid and (p.checklist_id = $2::uuid or p.id = any($3::uuid[]))`,
    [tx.tenantId, checklistId, [...ids]],
  );

/** A year of more than four digits is written in a way the database does not read. */
const LAST_TIME = Date.UTC(9999, 0);
/** The device's time for `ADD`, which makes one that is still to come now; null for no time. */
const takenAtOf = (at: Date | null): string | null => {
  const ms = at === null ? Number.NaN : at.getTime();
  return Number.isNaN(ms) || ms < 0 ? null : new Date(Math.min(ms, LAST_TIME)).toISOString();
};

const ADD = `insert into tenant.checklist_photos
    (tenant_id, id, checklist_id, item_key, file_id, position, taken_at, added_by, link_id)
  select $1::uuid, n.id, $2::uuid, n."itemKey", n."fileId", n.position,
         case when n."takenAt" is not null then least(n."takenAt", now()) end, $4::uuid, $5::uuid
    from jsonb_to_recordset($3::jsonb)
           as n(id uuid, "itemKey" text, "fileId" uuid, position int, "takenAt" timestamptz)
  on conflict (tenant_id, id) do nothing
  returning id::text as id`;

/**
 * Adds photos to a checklist whose row the caller holds, after it asked for the right to fill it in,
 * and answers the ids of those that are new. All or none: every refusal is thrown and ends the
 * change. The caller raises the version of the checklist and writes the audit row and the event.
 */
export async function addPhotos(
  c: PhotoContext & { tx: TenantWriteTx },
  i: {
    checklist: Pick<ChecklistRow, 'id' | 'templateVersionId' | 'state' | 'locked'>;
    photos: readonly PhotoInput[];
    from: PhotosFrom;
  },
): Promise<string[]> {
  const { tx } = c;
  const { checklist, photos, from } = i;
  if (photos.length === 0) return [];
  if (checklist.locked) throw refuse('id', 'locked');
  if (checklist.state === 'complete') throw refuse('id', 'complete');
  if (!photosPossible(c)) throw refuse('photos', 'no_photos_here');
  if (photos.length > savePhotos) {
    throw refuse('photos', 'too_many_in_call', `at most ${savePhotos} photos in one call`);
  }

  const points = await pointsOf(tx, checklist.templateVersionId);
  const asked = photos.map((photo, at) => {
    const id = storedId(photo.id);
    const fileId = storedId(photo.fileId);
    if (id === null) throw refuse(`photos.${at}.id`, 'invalid_format');
    if (fileId === null) throw refuse(`photos.${at}.fileId`, 'unknown_file');
    const point = points.get(photo.itemKey);
    if (point === undefined) throw refuse(`photos.${at}.itemKey`, 'unknown_item');
    const { itemKey, takenAt } = photo;
    // A point that says nothing of photos takes as many as any point may.
    return { at, id, fileId, itemKey, takenAt, most: point.photos?.most ?? itemPhotos };
  });

  const stored = await photosNow(
    tx,
    checklist.id,
    asked.map(({ id }) => id),
  );
  const mine = stored.filter(({ here }) => here);
  const known = new Map(stored.map(({ id, here, itemKey }) => [id, here ? itemKey : null]));
  const fresh = asked.filter(({ at, id, itemKey }) => {
    const there = known.get(id);
    known.set(id, there === undefined ? itemKey : there);
    if (there !== undefined && there !== itemKey) throw refuse(`photos.${at}.id`, 'photo_id_taken');
    return there === undefined;
  });
  if (fresh.length === 0) return [];

  if (mine.length + fresh.length > checklistPhotos) {
    throw refuse('photos', 'too_many_photos', `at most ${checklistPhotos} photos in a checklist`);
  }
  const counted = new Map<string, number>();
  for (const { itemKey, counts } of mine) {
    if (counts) counted.set(itemKey, (counted.get(itemKey) ?? 0) + 1);
  }
  for (const { at, itemKey, most } of fresh) {
    const count = (counted.get(itemKey) ?? 0) + 1;
    if (count > most) {
      throw refuse(`photos.${at}.itemKey`, 'too_many_for_item', `at most ${most} photos`);
    }
    counted.set(itemKey, count);
  }

  const linkId = 'linkId' in from ? from.linkId : null;
  const userId = 'userId' in from ? from.userId : null;
  const by: TakenFrom | null = linkId === null ? userId : { holder: LINK_FILE_HOLDER, id: linkId };
  // Who is no person has uploaded nothing (an API key).
  if (by === null) throw refuse('photos', 'unknown_file');
  const files = await takeFiles({ tx }, { fileIds: fresh.map(({ fileId }) => fileId), by });
  files.forEach(({ contentType }, n) => {
    if (PICTURE_TYPES.includes(contentType)) return;
    throw refuse(`photos.${fresh[n]?.at}.fileId`, 'file_type', 'a photo is a picture');
  });

  const next = Math.max(-1, ...mine.map(({ position }) => Number(position))) + 1;
  const rows = fresh.map(({ id, itemKey, fileId, takenAt }, n) => ({
    ...{ id, itemKey, fileId, position: next + n, takenAt: takenAtOf(takenAt) },
  }));
  const params = [tx.tenantId, checklist.id, JSON.stringify(rows), userId, linkId];
  const added = await tx.query<{ id: string }>(ADD, params);
  // Another checklist took one of the ids since they were looked up.
  if (added.length !== fresh.length) throw refuse('photos', 'photo_id_taken');
  return fresh.map(({ id }) => id);
}

/** Something of the checklist changed: its version goes up by one and is answered. */
async function raiseVersion(tx: TenantWriteTx, checklistId: string): Promise<number> {
  const [row] = await tx.query<{ version: number }>(
    `update tenant.checklists set version = version + 1
      where tenant_id = $1::uuid and id = $2::uuid returning version`,
    [tx.tenantId, checklistId],
  );
  if (row === undefined) throw new Error('checklist: the row that is held is not there');
  return Number(row.version);
}

/**
 * Adds photos that came through a link, inside the change of the module whose link it is. The
 * right comes from the link and from no record: the module has asked for it, holds the link, and
 * names only the checklist the link is for. The files are those of the link that `LINK_FILE_HOLDER`
 * gives up. A photo has the id of its file, so the same file again for the same point is one photo.
 */
export async function addChecklistPhotos(
  c: ChecklistChange & PhotoContext,
  i: {
    id: string;
    itemKey: string;
    files: readonly { fileId: string; takenAt: Date | null }[];
    linkId: string;
  },
): Promise<void> {
  const { tx, actor } = c;
  const { itemKey, linkId } = i;
  const id = storedId(i.id);
  const checklist = id === null ? null : await checklistRow(tx, id, true);
  if (checklist === null) throw new NotFoundError();
  const photos = i.files.map(({ fileId, takenAt }) => ({ id: fileId, itemKey, fileId, takenAt }));
  const added = await addPhotos(c, { checklist, photos, from: { linkId } });
  if (added.length === 0) return;
  const version = await raiseVersion(tx, checklist.id);
  await writeAuditEntry(tx, {
    actor,
    action: 'checklist.photos.add',
    object: { kind: CHECKLIST_KIND, id: checklist.id },
    detail: { checklistId: checklist.id, itemKey, linkId, count: added.length, version },
  });
  await writeEvent(tx, { topic: CHECKLIST_PHOTOS_ADDED, payload: { id: checklist.id } });
}

// ---------- looking ----------

/**
 * Why a photo is not shown: `unknown` it is no photo of this checklist; `scanning` its file is still
 * being checked; `refused` the check refused it, or its bytes are gone; `no_photos_here` the
 * workspace shows none.
 */
export type NoPhotoReason = 'unknown' | 'scanning' | 'refused' | 'no_photos_here';
export type PhotoLink = { url: string; expiresAt: string } | { reason: NoPhotoReason };

/**
 * `checklists.photoLinks`: for each of `photoIds`, in their order, an address of 60 seconds or the
 * reason why there is none.
 */
export async function photoLinks(
  c: ChecklistCaller & PhotoContext,
  i: { id: string; photoIds: readonly string[] },
): Promise<PhotoLink[]> {
  const { checklist } = await accessTo(c, i.id);
  if (i.photoIds.length > PHOTO_LINKS_MAX) throw refuse('photoIds', 'too_many');
  const ids = i.photoIds.map(storedId);
  const store = photosPossible(c) ? objectStore() : null;
  if (store === null) return ids.map(() => ({ reason: 'no_photos_here' }));
  const rows = await c.db.read((tx) =>
    tx.query<{
      id: string;
      fileId: string;
      name: string | null;
      contentType: string | null;
      status: string | null;
      held: boolean | null;
    }>(
      `select p.id::text as id, p.file_id::text as "fileId", f.name,
              f.content_type as "contentType", f.status,
              f.kind = 'attachment' and f.record_id is null and f.attached_at is not null
                and f.detached_at is null and f.deleted_at is null as held
         from tenant.checklist_photos p
         left join tenant.file_objects f on f.tenant_id = p.tenant_id and f.id = p.file_id
        where p.tenant_id = $1::uuid and p.checklist_id = $2::uuid and p.id = any($3::uuid[])`,
      [tx.tenantId, checklist.id, ids.filter((id) => id !== null)],
    ),
  );
  const links = new Map(
    await Promise.all(
      rows.map(async (row): Promise<[string, PhotoLink]> => {
        const { id, fileId, name, contentType, status, held } = row;
        if (held !== true || name === null || contentType === null) {
          return [id, { reason: 'refused' }];
        }
        if (status !== 'clean') {
          return [id, { reason: status === 'scanning' ? 'scanning' : 'refused' }];
        }
        const { url, expiresAt } = await store.signDownload({
          tenantId: c.db.tenantId,
          fileId,
          fileName: name,
          contentType,
          inline: true,
          expiresInS: DOWNLOAD_LINK_SECONDS,
        });
        return [id, { url, expiresAt }];
      }),
    ),
  );
  return ids.map((id) => (id !== null && links.get(id)) || { reason: 'unknown' });
}

// ---------- setting aside ----------

/** A photo that was set aside, with the reason that is stored. */
export type PhotoSetAside = { photoId: string; setAside: string };

/** Ends a change that has nothing to write: the transaction rolls back and the photo is answered. */
class SetAsideBefore extends Error {
  constructor(readonly photo: PhotoSetAside) {
    super('the photo was set aside before');
    this.name = 'SetAsideBefore';
  }
}

/**
 * A reason a person gives, 1 to `most` characters (2,000) that can be stored; it is kept as it was
 * typed.
 */
export function checkedReason(reason: string, most: number = noteChars): string {
  if (reason.trim() === '') throw refuse('reason', 'empty');
  if (reason.length > most * 2 || [...reason].length > most) {
    throw refuse('reason', 'too_long');
  }
  if (unstorableText(reason)) throw refuse('reason', 'characters');
  return reason;
}

/**
 * `checklists.setPhotoAside`: until the checklist is locked, by who may change it; the photo of a
 * complete one too. A photo that is set aside already stays as it is, with its first reason, and
 * the same command again answers the photo as it is, also after the lock.
 */
export async function setPhotoAside(
  c: ChecklistCaller,
  i: { commandId: string; id: string; photoId: string; reason: string },
): Promise<PhotoSetAside> {
  const { checklist, rights } = await accessTo(c, i.id);
  if (!rights.change) throw new ForbiddenError();
  const photoId = storedId(i.photoId);
  if (photoId === null) throw new NotFoundError();
  const reason = checkedReason(i.reason);
  const { actor, access } = c;
  const { commandId } = i;
  const action = 'checklist.photo.set_aside';
  const { id } = checklist;
  let carriedOut = false;
  const change: Change<PhotoSetAside & { itemKey: string; version: number }> = {
    actor,
    action,
    object: { kind: CHECKLIST_KIND, id },
    authorize: async () => {},
    validate: async (tx) => {
      const object = { kind: 'checklist_photo', id: photoId };
      carriedOut = (await claimCommand(tx, { commandId, actor, action, object })).replay;
    },
    apply: async (tx) => {
      const held = await holdChecklist(tx, { actor, access }, id, 'change');
      // The row of the checklist is held, and nobody changes a photo without it.
      const [photo] = await tx.query<{ itemKey: string; setAside: string | null }>(
        `select item_key as "itemKey", set_aside_reason as "setAside" from tenant.checklist_photos
          where tenant_id = $1::uuid and checklist_id = $2::uuid and id = $3::uuid`,
        [tx.tenantId, id, photoId],
      );
      if (photo === undefined) throw new NotFoundError();
      const { itemKey, setAside } = photo;
      if (carriedOut && setAside !== null) throw new SetAsideBefore({ photoId, setAside });
      if (held.locked) throw refuse('id', 'locked');
      if (setAside !== null) throw new SetAsideBefore({ photoId, setAside });
      await tx.query(
        `update tenant.checklist_photos
            set set_aside_at = now(), set_aside_by = $4::uuid, set_aside_reason = $5
          where tenant_id = $1::uuid and checklist_id = $2::uuid and id = $3::uuid`,
        [tx.tenantId, id, photoId, actor.userId, reason],
      );
      const version = await raiseVersion(tx, id);
      await completeCommand(tx, commandId, { typeId: held.through.typeId, id: photoId, version });
      return { photoId, setAside: reason, itemKey, version };
    },
    audit: ({ itemKey, version }) => ({ checklistId: id, photoId, itemKey, version }),
    events: () => [{ topic: CHECKLIST_PHOTO_SET_ASIDE, payload: { id } }],
  };
  try {
    const { setAside } = await commitChange(c.db, change);
    return { photoId, setAside };
  } catch (error) {
    if (error instanceof SetAsideBefore) return error.photo;
    throw error;
  }
}

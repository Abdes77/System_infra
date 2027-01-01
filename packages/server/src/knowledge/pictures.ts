// What a person does with the pictures of the own website, and how one goes for good
// (docs/design/part-45.md section 6; TWS11S06b). The job that brings them in is ./brand-pictures.ts.
//
// A picture is a row of `tenant.knowledge_images` and, with the same id, a file: the object of the
// store and its row of `tenant.file_objects` (kind `knowledge_image`), so the stored bytes, the
// staff export, the restore's look for missing objects and the tenant's deletion cover it.
//   shown               not hidden; its file is there; one of the 60 of a website.
//   hidden by a person  its file stays; it leaves its place.
//   removed by a person hidden, `object_key` says `removed`, no text and no address. The row stays
//                       for its `sha256`: the same bytes never come back by themselves.
//   cleared away        the site dropped it and another needed its place, or the website was
//                       removed: nothing is left of it, and the site may show it again.
// Nothing but a person hides a picture, and nothing but a person shows one again.
//
// Bytes go by the job `knowledge.pictures.clear { fileIds }`, never inside a change: the object
// first, then `deleted_at`, so no row says "gone" of bytes that are there. A change that clears a
// picture away leaves its row with `cleared` in `object_key` until the job deletes it: that is the
// one place a row of the table is deleted, so one audit action names the last version of every one
// (`REMOVALS` of the tenant restore, docs/DECISIONS.md KR3-18). The row holds the picture's hash no
// longer, so the same bytes can have a new row at once.
//
// A tenant restore brings rows back whose bytes went meanwhile. The same job runs once for each restore
// (`tenant.restore.applied`), asks the store once for each picture that is shown or hidden, and clears
// away those it says are not there (`checkRestored`).
//
// Every write here holds the tenant's knowledge lock (`lockActiveItems`), under which the pictures
// are counted. Audit rows and events carry ids and states only.
import {
  type Actor,
  type Change,
  commitChange,
  type Json,
  type OutboxEvent,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { type JobContext, type JobResult, jobEvent } from '@erp/jobs';
import { type ObjectStore, objectStore } from '../adapters/object-store.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';
import { lockActiveItems } from './items.ts';
import {
  CLEARED,
  CLEARED_COLUMNS,
  clearLostPictures,
  GONE_COLUMNS,
  NAMES_PICTURE,
  REMOVED,
} from './public-pages-restore.ts';

/** The kind of a picture's row of `tenant.file_objects`. No reader hands one out by its id. */
export const PICTURE_FILE_KIND = 'knowledge_image';
/** Its name there: nothing of the page. */
export const PICTURE_FILE_NAME = 'picture.webp';
/** A tenant shows at most this many pictures of its website. */
export const MAX_WEBSITE_PICTURES = 60;
/** The job that removes the files; also run once a day for those whose event was lost. */
export const KNOWLEDGE_PICTURES_CLEAR_JOB = 'knowledge.pictures.clear';
/** The audit action of that job's change: the one that deletes rows (`REMOVALS`). */
export const PICTURES_CLEAR_ACTION = 'knowledge.pictures.clear';
export const PICTURES_CLEAR_EVERY_SECONDS = 86_400;
/** Pictures one event, and one change of the job, names. */
export const CLEAR_PAGE = 100;
/** The event of the swap of a tenant restore (`@erp/server-admin`, which this package cannot import). */
export const RESTORE_APPLIED = 'tenant.restore.applied';
/** Pictures the store is asked for between two looks at the clock, after a restore. */
export const CHECK_PAGE = 40;
/** Objects removed, or asked for, at the same time. */
const STORE_CONCURRENCY = 8;
/** After this much of its 20 s a run starts no further page. */
const CLEAR_WITHIN_MS = 10_000;
/** Pictures a person is shown in one list. */
export const MAX_LISTED = 200;
/** How long the link to a picture works: that of an attachment. */
const LINK_SECONDS = 60;

/** One event per change of a picture by a person: `{ id }`. */
export const KNOWLEDGE_PICTURE_CHANGED = 'knowledge.picture.changed';
/** One event per page of files that are gone: `{ fileIds }`. */
export const KNOWLEDGE_PICTURES_CLEARED = 'knowledge.pictures.cleared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- counting and clearing, inside another change ----------

/** The pictures of its website the tenant shows. */
export async function shownPictures(tx: TenantReadTx | TenantWriteTx): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.knowledge_images
      where tenant_id = $1::uuid and source = 'website' and not hidden`,
    [tx.tenantId],
  );
  return Number(row?.n ?? 0);
}

/**
 * The picture that goes first when a new one needs its place: shown, of the website, named by no
 * page of it whatever became of that page, and not the profile's logo. Photos before logos, then
 * the one longest there. Null when the site still shows them all.
 */
export async function droppedPicture(
  tx: TenantReadTx | TenantWriteTx,
  sourceId: string,
): Promise<string | null> {
  const [row] = await tx.query<{ id: string }>(
    `select i.id::text from tenant.knowledge_images i
      where i.tenant_id = $1::uuid and i.source = 'website' and not i.hidden
        and not exists (select 1 from tenant.knowledge_crawl_pages p
                         where p.tenant_id = i.tenant_id and p.source_id = $2::uuid
                           and p.pictures @> jsonb_build_array(jsonb_build_object('image', i.id::text)))
        and not exists (select 1 from tenant.knowledge_profile f
                         where f.tenant_id = i.tenant_id
                           and lower(f.fields #>> '{logoId,value}') = i.id::text)
      order by i.role = 'logo', i.created_at, i.id limit 1`,
    [tx.tenantId, sourceId],
  );
  return row?.id ?? null;
}

/** Clears one shown picture away for another; its file goes by the job (`clearEvents`). */
export async function clearPicture(tx: TenantWriteTx, id: string): Promise<void> {
  await tx.query(
    `update tenant.knowledge_images i set ${CLEARED_COLUMNS}
      where i.tenant_id = $1::uuid and i.id = $2::uuid and not i.hidden`,
    [tx.tenantId, id],
  );
}

/**
 * What removing the website does with its pictures, under the knowledge lock: the shown ones are
 * cleared away but for the logo a person chose, the ones a person hid become removed. Answers the
 * ids of both; their files go by the job.
 */
export async function dropWebsitePictures(
  tx: TenantWriteTx,
): Promise<{ cleared: string[]; removed: string[] }> {
  const removed = await tx.query<{ id: string }>(
    `update tenant.knowledge_images i set ${GONE_COLUMNS}, object_key = '${REMOVED}'
      where i.tenant_id = $1::uuid and i.source = 'website' and i.hidden
        and i.object_key not in ('${REMOVED}', '${CLEARED}')
      returning i.id::text`,
    [tx.tenantId],
  );
  const cleared = await tx.query<{ id: string }>(
    `update tenant.knowledge_images i set ${CLEARED_COLUMNS}
      where i.tenant_id = $1::uuid and i.source = 'website' and not i.hidden
        and not exists (select 1 from tenant.knowledge_profile p
                         where p.tenant_id = i.tenant_id
                           and p.fields #>> '{logoId,from}' = 'person'
                           and lower(p.fields #>> '{logoId,value}') = i.id::text)
      returning i.id::text`,
    [tx.tenantId],
  );
  return { cleared: cleared.map(({ id }) => id), removed: removed.map(({ id }) => id) };
}

/** The events that ask for the files of these pictures to go. */
export function clearEvents(ids: readonly string[]): OutboxEvent[] {
  const events: OutboxEvent[] = [];
  for (let at = 0; at < ids.length; at += CLEAR_PAGE) {
    events.push(
      jobEvent(KNOWLEDGE_PICTURES_CLEAR_JOB, { fileIds: ids.slice(at, at + CLEAR_PAGE) }),
    );
  }
  return events;
}

// ---------- what a person sees and does ----------

/** A picture as a person sees it; never where its file lies or the hash of its bytes. */
export interface ListedPicture {
  id: string;
  source: 'website' | 'file';
  role: string;
  alt: string | null;
  width: number;
  height: number;
  pageUrl: string | null;
  hidden: boolean;
  version: number;
  /** Ends soon; null without an object store. */
  url: string | null;
}

/** The tenant's pictures but the removed ones: those shown first, each part oldest first. */
export async function listPictures(db: TenantDb): Promise<ListedPicture[]> {
  const rows = await db.read((tx) =>
    tx.query<{ [K in keyof Omit<ListedPicture, 'url'>]: ListedPicture[K] }>(
      `select id::text, source, role, alt, width, height, page_url as "pageUrl", hidden, version
         from tenant.knowledge_images
        where tenant_id = $1::uuid and object_key not in ('${REMOVED}', '${CLEARED}')
        order by hidden, created_at, id limit ${MAX_LISTED}`,
      [tx.tenantId],
    ),
  );
  const store = objectStore();
  // The key is made of the tenant of the handle and the id of its own row, never of a stored key.
  const linkOf = async (fileId: string): Promise<string | null> => {
    if (store === null) return null;
    const { url } = await store.signDownload({
      tenantId: db.tenantId,
      fileId,
      fileName: PICTURE_FILE_NAME,
      contentType: 'image/webp',
      inline: true,
      expiresInS: LINK_SECONDS,
    });
    return url;
  };
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      version: Number(row.version),
      url: await linkOf(row.id),
    })),
  );
}

type PictureRow = { source: string; hidden: boolean; version: number };

/** Locks a picture that is not gone, under the knowledge lock; `NOT_FOUND`, then `CONFLICT`. */
async function lockPicture(
  tx: TenantWriteTx,
  id: string,
  expectedVersion: number,
): Promise<PictureRow> {
  if (!UUID.test(id)) throw new KnowledgeNotFoundError();
  await lockActiveItems(tx);
  const [row] = await tx.query<PictureRow>(
    `select source, hidden, version from tenant.knowledge_images
      where tenant_id = $1::uuid and id = $2::uuid
        and object_key not in ('${REMOVED}', '${CLEARED}') for update`,
    [tx.tenantId, id],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
  if (Number(row.version) !== expectedVersion) throw new KnowledgeConflictError();
  return row;
}

/**
 * Hides a picture from every reader, or shows it again. Showing one of the website needs a free
 * place (`knowledge_picture_limit`) and clears nothing away for it.
 */
export async function hidePicture(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; hidden: boolean },
): Promise<{ id: string; hidden: boolean; version: number }> {
  const { hidden, expectedVersion } = input;
  const id = input.id.toLowerCase();
  return commitChange(db, {
    actor,
    action: 'knowledge.picture.hide',
    object: { kind: 'knowledge_image', id },
    authorize: async () => {},
    validate: async (tx) => {
      const row = await lockPicture(tx, id, expectedVersion);
      if (hidden || !row.hidden || row.source !== 'website') return;
      if ((await shownPictures(tx)) >= MAX_WEBSITE_PICTURES) {
        throw new ValidationError([{ path: 'hidden', code: 'knowledge_picture_limit' }]);
      }
    },
    apply: async (tx) => {
      const [row] = await tx.query<{ id: string; version: number }>(
        `update tenant.knowledge_images
            set hidden = $3::boolean, version = version + 1, updated_at = now(),
                updated_by = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid
          returning id::text, version`,
        [tx.tenantId, id, hidden, actor.userId],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return { id: row.id, hidden, version: Number(row.version) };
    },
    audit: () => ({ hidden }),
    events: () => [{ topic: KNOWLEDGE_PICTURE_CHANGED, payload: { id } }],
  });
}

/** Removes a picture for good, the logo too: only the hash of its bytes stays, so none comes back. */
export async function removePicture(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number },
): Promise<{ id: string }> {
  const { expectedVersion } = input;
  const id = input.id.toLowerCase();
  return commitChange(db, {
    actor,
    action: 'knowledge.picture.remove',
    object: { kind: 'knowledge_image', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockPicture(tx, id, expectedVersion);
    },
    apply: async (tx) => {
      const [row] = await tx.query<{ id: string }>(
        `update tenant.knowledge_images i
            set ${GONE_COLUMNS}, object_key = '${REMOVED}', updated_by = $3::uuid
          where i.tenant_id = $1::uuid and i.id = $2::uuid
          returning i.id::text`,
        [tx.tenantId, id, actor.userId],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return { id: row.id };
    },
    audit: () => ({ state: REMOVED }),
    events: (row) => [
      { topic: KNOWLEDGE_PICTURE_CHANGED, payload: { id: row.id } },
      ...clearEvents([row.id]),
    ],
  });
}

// ---------- the job that removes the files ----------

/** The files an event names: at most `CLEAR_PAGE` ids; null for the daily run, which has none. */
function filesOf(payload: Json | undefined): string[] | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { fileIds } = payload as Record<string, unknown>;
  if (!Array.isArray(fileIds)) return null;
  return fileIds
    .filter((id): id is string => typeof id === 'string' && UUID.test(id))
    .slice(0, CLEAR_PAGE);
}

/** A picture that is shown or only hidden names the file `f`: its bytes stay. */
const IS_NAMED = `exists (select 1 from tenant.knowledge_images n
  where n.tenant_id = f.tenant_id and n.id = f.id
    and n.object_key not in ('${REMOVED}', '${CLEARED}'))`;

/**
 * The tenant's pictures of which something is left to go, among `ids` or (null) all: files that no
 * picture names any more, and rows that were cleared away.
 */
async function toClear(
  ctx: JobContext,
  ids: readonly string[] | null,
  skip: readonly string[],
): Promise<string[]> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text from (
         select f.id from tenant.file_objects f
          where f.tenant_id = $1::uuid and f.kind = '${PICTURE_FILE_KIND}' and f.deleted_at is null
            and not ${IS_NAMED}
         union
         select i.id from tenant.knowledge_images i
          where i.tenant_id = $1::uuid and i.object_key = '${CLEARED}') as left_over
        where ($2::uuid[] is null or id = any($2::uuid[])) and id <> all($3::uuid[])
        order by id limit ${CLEAR_PAGE}`,
      [tx.tenantId, ids === null ? null : [...ids], [...skip]],
    ),
  );
  return rows.map(({ id }) => id);
}

/** Does the work for each file, a few at a time; answers those it failed at, and its first error. */
async function eachFile(ids: readonly string[], work: (fileId: string) => Promise<void>) {
  const failed: string[] = [];
  let error: unknown;
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const fileId = ids[next++] as string;
      try {
        await work(fileId);
      } catch (reason) {
        error ??= reason;
        failed.push(fileId);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(STORE_CONCURRENCY, ids.length) }, worker));
  return { failed, error };
}

/** After the objects: the file rows say so, and the rows that were cleared away are deleted. */
function clearedChange(ctx: JobContext, ids: readonly string[]): Change<number> {
  return {
    actor: ctx.actor,
    action: PICTURES_CLEAR_ACTION,
    object: { kind: 'knowledge_image', id: ctx.tenantId },
    authorize: async () => {},
    validate: (tx) => lockActiveItems(tx),
    apply: async (tx) => {
      await tx.query(
        `update tenant.file_objects f set deleted_at = now()
          where f.tenant_id = $1::uuid and f.id = any($2::uuid[])
            and f.kind = '${PICTURE_FILE_KIND}' and f.deleted_at is null and not ${IS_NAMED}`,
        [tx.tenantId, [...ids]],
      );
      const rows = await tx.query<{ version: number }>(
        `delete from tenant.knowledge_images
          where tenant_id = $1::uuid and id = any($2::uuid[]) and object_key = '${CLEARED}'
          returning version`,
        [tx.tenantId, [...ids]],
      );
      return Math.max(0, ...rows.map(({ version }) => Number(version)));
    },
    // The greatest version of the deleted rows, 0 without one: a tenant restore that brings one
    // back reads it here (`REMOVALS`), so it comes back above it.
    audit: (version) => ({ fileIds: [...ids], version }),
    events: () => [{ topic: KNOWLEDGE_PICTURES_CLEARED, payload: { fileIds: [...ids] } }],
  };
}

// ---------- after a tenant restore ----------

const NO_ID = '00000000-0000-0000-0000-000000000000';

/**
 * After which picture a run that follows a restore goes on: from the first one for the restore's own
 * event, else where the run before it stopped. Null: the event is no restore's.
 */
function restoredAfter(event: JobContext['event']): string | null {
  if (event?.topic === RESTORE_APPLIED) return NO_ID;
  const payload = event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { restoredAfter: after } = payload as Record<string, unknown>;
  return typeof after === 'string' && UUID.test(after) ? after : null;
}

/** The tenant's next pictures that are shown or only hidden, by their ids. */
async function picturesAfter(db: TenantDb, after: string): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text from tenant.knowledge_images
        where tenant_id = $1::uuid and id > $2::uuid
          and object_key not in ('${REMOVED}', '${CLEARED}')
        order by id limit ${CHECK_PAGE}`,
      [tx.tenantId, after],
    ),
  );
  return rows.map(({ id }) => id);
}

/**
 * Clears away the pictures `ids`, whose files are not there; their rows go by the job's own event.
 * `next`: the picture after which another run goes on, null when all were asked for.
 */
function lostChange(
  ctx: JobContext,
  ids: readonly string[],
  next: string | null,
): Change<string[]> {
  return {
    actor: ctx.actor,
    action: 'knowledge.pictures.lost',
    object: { kind: 'knowledge_image', id: ctx.tenantId },
    authorize: async () => {},
    validate: async (tx) => {
      // The sources, their pages, the knowledge lock: the order at the head of ./profile.ts.
      await tx.query(
        `select id from tenant.knowledge_sources
          where tenant_id = $1::uuid and kind = 'website' order by created_at, id for share`,
        [tx.tenantId],
      );
      await tx.query(
        `select p.url_hash from tenant.knowledge_crawl_pages p
          where p.tenant_id = $1::uuid and ${NAMES_PICTURE}
          order by p.source_id, p.url_hash for update`,
        [tx.tenantId, [...ids]],
      );
      await lockActiveItems(tx);
    },
    apply: (tx) => clearLostPictures(tx, ids),
    audit: (cleared) => ({ fileIds: cleared, state: CLEARED }),
    events: (cleared) => [
      { topic: KNOWLEDGE_PICTURES_CLEARED, payload: { fileIds: cleared } },
      ...clearEvents(cleared),
      ...(next === null ? [] : [jobEvent(KNOWLEDGE_PICTURES_CLEAR_JOB, { restoredAfter: next })]),
    ],
  };
}

/**
 * Asks the store once for each picture a restore may have brought back without its bytes. Only its
 * clear answer that there is no such object counts: with an error nothing of the run is written, and
 * the run fails with it, so it is tried again later and ends with the attempts of the job. What is
 * left after its time is another event, written in the same change: no picture is asked for twice.
 */
async function checkRestored(
  ctx: JobContext,
  store: ObjectStore,
  from: string,
  started: number,
): Promise<void> {
  const lost: string[] = [];
  let after = from;
  for (;;) {
    const ids = await picturesAfter(ctx.db, after);
    const { failed, error } = await eachFile(ids, async (fileId) => {
      const ref = { tenantId: ctx.tenantId, fileId };
      if ((await store.stat(ref)) !== null) return;
      // Asked in the other way too: of a bucket that is not there `stat` answers the same.
      if ((await store.readRange({ ...ref, from: 0, to: 1 })) === null) lost.push(fileId);
    });
    if (failed.length > 0) throw error;
    const isOver = ids.length < CHECK_PAGE;
    after = ids.at(-1) ?? after;
    const isPaused = performance.now() - started > CLEAR_WITHIN_MS || lost.length >= CLEAR_PAGE;
    if (!isOver && !isPaused) continue;
    if (isOver && lost.length === 0) return;
    if (ctx.signal.aborted) throw new Error(`${ctx.job}: run cut off`);
    await ctx.commit(lostChange(ctx, lost.sort(), isOver ? null : after));
    return;
  }
}

/**
 * The handler of `knowledge.pictures.clear`: removes the objects of the pictures the event names, or
 * in the daily run of all that were left behind, then writes that they are gone. Only for pictures
 * of the job's own tenant that nothing shows and nobody could show again. An object the store fails
 * to remove keeps its rows, and the run fails with the store's error once the others are done, so it
 * is tried again. A second run finds nothing. After a tenant restore it looks for the pictures whose
 * bytes are gone instead (`checkRestored`).
 */
export async function clearPictures(
  ctx: JobContext,
  options: { store?: () => ObjectStore | null } = {},
): Promise<JobResult> {
  const started = performance.now();
  const named = ctx.event ? (filesOf(ctx.event.payload) ?? []) : null;
  const store = (options.store ?? objectStore)();
  // Nothing was ever stored without one; the daily run finds what is left once there is one again.
  if (store === null) return;
  const restored = restoredAfter(ctx.event);
  if (restored !== null) return checkRestored(ctx, store, restored, started);
  const failed: string[] = [];
  let error: unknown;
  for (let page = 0; ; page += 1) {
    if (page > 0 && (ctx.signal.aborted || performance.now() - started > CLEAR_WITHIN_MS)) {
      // `again` is a new job at once, with all its attempts: a store that is away and slow would be
      // asked without a pause and without an end. As a failure it waits longer each time, and ends.
      if (failed.length > 0) break;
      return { again: {} };
    }
    const ids = await toClear(ctx, named, failed);
    if (ids.length === 0) break;
    const removal = await eachFile(ids, (fileId) =>
      store.remove({ tenantId: ctx.tenantId, fileId }),
    );
    error ??= removal.error;
    failed.push(...removal.failed);
    const gone = ids.filter((id) => !removal.failed.includes(id));
    if (gone.length === 0) continue;
    if (ctx.signal.aborted) throw new Error(`${ctx.job}: run cut off`);
    await commitChange(ctx.db, clearedChange(ctx, gone));
  }
  if (failed.length > 0) throw error;
}

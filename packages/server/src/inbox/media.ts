// The job `inbox.media.fetch` (docs/design/part-36.md D1, D3; autobuild/SPEC.md QINB.29; step
// TINB2S08b): the pictures and files a customer sends arrive as attachments of the message record,
// scanned and downloadable through the record like every other attachment.
//
// The ingest writes the event `job.inbox.media.fetch { messageId, commandId, items }` in the
// transaction that marks the staged message `stored` (`mediaFetchEvent`), for at most
// `MEDIA_MAX_ITEMS` attachments: per item its index, kind, declared type, name and size and its
// `source` (`AttachmentSource`). The job, on the queue `bulk`:
//   1. Reads the message's row again in the run's tenant: only an inbound row that is `stored` is
//      worked on, and only while its record exists. The event names nothing else that is trusted.
//   2. Takes the first item that is neither stored nor failed and downloads it through the
//      channel's connection (`connectorTransport`, source `inbox`, the gate's bounds of TINB2S03):
//      WhatsApp's `provider_media` by `media_info` then `media_download`, a Meta `url` by
//      `media_download`. A declared size over `MAX_ATTACHMENT_BYTES` (25 MiB) is refused before
//      anything is downloaded; the download stops at the same limit (`response_too_large`). The
//      bytes go to `storeSystemAttachment`, the one writer of system files, which judges them by
//      their content and queues their scan, unless the workspace has no room for them under its
//      storage limit (`inboundRoom`, TINB4S08g: the bytes that came count, not a declared size).
//      A stored item becomes `{ type: 'storage', fileId }`
//      and the run ends with one `ctx.commit` that writes the same event again with that item
//      stored: the run's "done" mark and the reference to the file commit together, so a retry
//      never downloads or stores an item that was stored and checkpointed.
//   3. When every item is stored (by this job, or by the poll or the widget, which write their
//      files with the same writer) or failed, the inbox's system store adds the file ids to the
//      message's `attachments` and one catalog note (`message.attachmentNotStored`) per refused,
//      oversize or undownloadable item to its `body`, in one update that carries the event's
//      `commandId` (records.md §6.14): a retry after it changes nothing. A message whose binding
//      has no `attachments` field (an optional key, `binding.ts`) gets the notes instead.
//      A stored file the record cannot claim (one the scan found `infected` before the update, or
//      a file swept before the ingest) is a note too; the message's other files are attached.
// A transient download failure (a timeout, a 5xx or 429 answer) fails the run, so the runner tries
// the event again; on the last attempt it is a note, and so is a file for which the limits could not be
// read then. A file there was no room for is not tried again, as any other that failed: its mark is
// written with the run's end while others are still to fetch, else with the record's update, and only a
// run cut off before that asks anew.
import type { Json, OutboxEvent, TenantDb } from '@erp/db';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, type JobResult, jobEvent } from '@erp/jobs';
import { ConflictError, type RecordStore, type ValuesPatch } from '@erp/records';
import { z } from 'zod';
import { MAX_ATTACHMENT_BYTES } from '../adapters/object-store.ts';
import type { ConnectorCallResult } from '../connectors/call.ts';
import { storeSystemAttachment } from '../files/system-file.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { type ConnectorTransport, connectorTransport } from './channels/connector-transport.ts';
import {
  AttachmentKind,
  AttachmentSource,
  type InboundAttachment,
  Uuid,
} from './channels/contract.ts';
import { checkDeclaredSize, mediaTypeOf } from './meta/media.ts';
import { inboxRecords } from './records.ts';
import { tenantFeatures } from './send/job.ts';
import { inboundRoom } from './storage.ts';
import { inboxText } from './text.ts';

export const INBOX_MEDIA_FETCH_JOB = 'inbox.media.fetch';
/** The outbox topic of a message whose media were attached: `{ messageId, files, notes }`. */
export const INBOX_MEDIA_ATTACHED = 'inbox.media.attached';
/** The most attachments of one message the job stores. */
export const MEDIA_MAX_ITEMS = 10;
/**
 * Why an item was not stored; each is a catalog note in the message's body, the same for all: a
 * visitor reads that body, and the AI answers from it. `store`: no object store, or no room in it.
 */
export const MEDIA_FAILURES = ['too_large', 'type', 'download', 'store', 'unbound'] as const;
export type MediaFailure = (typeof MEDIA_FAILURES)[number];

/** The most characters of a message record's `body` (the record store's `longText` limit). */
const BODY_MAX = 20_000;
/** The most characters of an item's declared type and name in the event. */
const ITEM_TEXT_MAX = 255;

export const MediaItem = z.object({
  index: z
    .number()
    .int()
    .min(0)
    .max(MEDIA_MAX_ITEMS - 1),
  kind: AttachmentKind,
  /** The type the provider or the sender declared; a hint only, the bytes decide. */
  type: z.string().max(ITEM_TEXT_MAX).nullable(),
  name: z.string().max(ITEM_TEXT_MAX).nullable(),
  /** The size the provider declared, in bytes. */
  size: z.number().int().nonnegative().nullable(),
  source: AttachmentSource,
  /** Set by the job when the item was not stored. */
  failed: z.enum(MEDIA_FAILURES).optional(),
});
export type MediaItem = z.infer<typeof MediaItem>;

export const MediaFetchPayload = z.object({
  messageId: Uuid,
  /** The command id of the message record's one update (records.md §6.14). */
  commandId: Uuid,
  items: z.array(MediaItem).min(1).max(MEDIA_MAX_ITEMS),
});
export type MediaFetchPayload = z.infer<typeof MediaFetchPayload>;

/**
 * The named test seam of this job: `beforeAttach`, when set, is called with the message id after
 * every item is stored or failed and before the message record is updated. A test sets it to
 * throw to cut a run off between the files' writes and the record's update. Null outside tests.
 */
export const mediaHooks: { beforeAttach: ((messageId: string) => unknown) | null } = {
  beforeAttach: null,
};

/** A download that failed for now (a timeout, a 5xx or 429 answer): the run is tried again. */
export class MediaDownloadError extends Error {
  readonly code = 'inbox_media_download';
  constructor(readonly reason: string) {
    super(`inbox.media.fetch: the download failed for now (${reason})`);
    this.name = 'MediaDownloadError';
  }
}

/**
 * The event that starts `inbox.media.fetch` for a stored message with `attachments` (the first
 * `MEDIA_MAX_ITEMS`), or null when it has none. Written by the ingest in the transaction that
 * marks the message `stored`.
 */
export function mediaFetchEvent(
  messageId: string,
  attachments: readonly InboundAttachment[],
): OutboxEvent | null {
  if (attachments.length === 0) return null;
  const items: MediaItem[] = attachments.slice(0, MEDIA_MAX_ITEMS).map((a, index) => ({
    index,
    kind: a.kind,
    type: a.mimeType === null ? null : a.mimeType.slice(0, ITEM_TEXT_MAX),
    name: a.fileName === null ? null : a.fileName.slice(0, ITEM_TEXT_MAX),
    size: a.sizeBytes,
    source: a.source,
  }));
  const payload: MediaFetchPayload = { messageId, commandId: newId(), items };
  return jobEvent(INBOX_MEDIA_FETCH_JOB, payload as unknown as Json);
}

/** The row of `tenant.inbox_messages` the job works on. */
interface MessageRow {
  channelId: string;
  direction: string;
  state: string;
}

/** The handler of `inbox.media.fetch` for the event `job.inbox.media.fetch`. */
export async function fetchMedia(ctx: JobContext): Promise<JobResult> {
  const parsed = MediaFetchPayload.safeParse(ctx.event?.payload);
  if (!parsed.success) return;
  const { messageId, commandId } = parsed.data;
  const items = parsed.data.items.map((item) => ({ ...item }));

  // 1. The message's row, read again in this tenant: an inbound message that is stored.
  const row = await readMessage(ctx.db, messageId);
  if (row?.direction !== 'in' || row.state !== 'stored') return;
  const { store, bindings } = await inboxRecords(ctx.tenantId, {
    requestId: ctx.idempotencyKey,
  });
  const b = bindings.inbox_message;
  if (!(await store.get(b.typeId, messageId))) return;
  const attachmentsField = b.fields.attachments;
  if (attachmentsField === undefined) {
    for (const item of items) item.failed ??= 'unbound';
  }

  // 2. The first item still to fetch: downloaded, stored, and checkpointed with the run's end.
  const toFetch = (item: MediaItem) => item.failed === undefined && item.source.type !== 'storage';
  /** The run's end: the same event again with the items as they are now. */
  const checkpoint = (action: string, detail: Json) => {
    const next: MediaFetchPayload = { messageId, commandId, items };
    return ctx.commit({
      actor: ctx.actor,
      action,
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => detail,
      events: () => [jobEvent(INBOX_MEDIA_FETCH_JOB, next as unknown as Json)],
    });
  };
  const hasRoom = inboundRoom(ctx.db);
  let transport: ConnectorTransport | null | undefined;
  for (const item of items) {
    if (!toFetch(item)) continue;
    if (transport === undefined) transport = await transportOf(ctx, row.channelId);
    const got = transport ? await download(ctx, transport, messageId, item) : failed('download');
    if ('failed' in got) {
      item.failed = got.failed;
      continue;
    }
    const room = await hasRoom(got.bytes.byteLength).catch((error: unknown) => {
      // The limits cannot be read: the next attempt asks again. After the last one nobody would
      // tell the members of the file, so there it counts as one there is no room for; but not while
      // the database only lets the workspace wait: that run comes again.
      if (!ctx.lastAttempt || waitsForDatabase(error)) throw error;
      return false;
    });
    if (!room) {
      item.failed = 'store';
      // A run for each, as for a stored one: a full workspace never downloads all in one run's time.
      if (!items.some(toFetch)) continue;
      await checkpoint('inbox.media.no_room', { index: item.index });
      return;
    }
    const stored = await storeSystemAttachment(ctx.db, ctx.actor, {
      bytes: got.bytes,
      name: item.name ?? '',
      declaredType: got.type,
    });
    if ('refused' in stored) {
      item.failed = REFUSALS[stored.refused];
      continue;
    }
    const fileId = stored.fileId;
    item.source = { type: 'storage', fileId };
    await checkpoint('inbox.media.store', { index: item.index, fileId });
    return;
  }

  // 3. Every item is stored or failed: the record's one update, then the run's end.
  await mediaHooks.beforeAttach?.(messageId);
  const outcome = await attach(ctx.db, store, b.typeId, messageId, {
    attachments: attachmentsField,
    body: b.fields.body,
    items,
    commandId,
  });
  await ctx.commit({
    actor: ctx.actor,
    action: 'inbox.media.attach',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({ ...outcome }),
    events: () => [{ topic: INBOX_MEDIA_ATTACHED, payload: { messageId, ...outcome } }],
  });
}

/** The failure of each refusal of `storeSystemAttachment`. */
const REFUSALS: Record<'too_large' | 'type' | 'store_missing', MediaFailure> = {
  too_large: 'too_large',
  type: 'type',
  store_missing: 'store',
};

async function readMessage(db: TenantDb, messageId: string): Promise<MessageRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ channel_id: string; direction: string; state: string }>(
      `select channel_id::text as channel_id, direction, state from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [tx.tenantId, messageId],
    ),
  );
  return row ? { channelId: row.channel_id, direction: row.direction, state: row.state } : null;
}

/** The transport of the channel's connection; null for a channel without one. */
async function transportOf(ctx: JobContext, channelId: string): Promise<ConnectorTransport | null> {
  const [channel] = await ctx.db.read((tx) =>
    tx.query<{ connection_id: string | null }>(
      `select connection_id::text as connection_id from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channelId],
    ),
  );
  if (!channel?.connection_id) return null;
  return connectorTransport(ctx.db, ctx.actor, {
    connectionId: channel.connection_id,
    features: await tenantFeatures(ctx.tenantId),
  });
}

type Downloaded = { bytes: Uint8Array; type: string } | { failed: MediaFailure };

const failed = (failure: MediaFailure): Downloaded => ({ failed: failure });

/** A failed connector call: a transient one fails the run (but on the last attempt). */
function callFailed(
  ctx: JobContext,
  result: Extract<ConnectorCallResult, { ok: false }>,
): Downloaded {
  if (result.code === 'response_too_large') return failed('too_large');
  if (result.transient && !ctx.lastAttempt) throw new MediaDownloadError(result.code);
  return failed('download');
}

/** The bytes of a provider's item, through the channel's connection; never over the limit. */
async function download(
  ctx: JobContext,
  transport: ConnectorTransport,
  messageId: string,
  item: MediaItem,
): Promise<Downloaded> {
  if (item.size !== null && item.size > MAX_ATTACHMENT_BYTES) return failed('too_large');
  const key = (step: string) => `${INBOX_MEDIA_FETCH_JOB}:${messageId}:${item.index}:${step}`;
  let url: string;
  let recorded: string | null = item.type;
  const source = item.source;
  if (source.type === 'provider_media') {
    const info = await transport.call('media_info', { mediaId: source.mediaId }, key('info'));
    if (!info.ok) return callFailed(ctx, info);
    const out = info.output;
    const declared = checkDeclaredSize(
      typeof out.fileSize === 'number' ? { file_size: out.fileSize } : {},
      MAX_ATTACHMENT_BYTES,
    );
    if (!declared.ok) return failed('too_large');
    if (typeof out.url !== 'string' || out.url === '') return failed('download');
    url = out.url;
    if (typeof out.mimeType === 'string' && out.mimeType !== '') recorded = out.mimeType;
  } else if (source.type === 'url') {
    url = source.url;
  } else {
    return failed('download');
  }
  const got = await transport.call('media_download', { url }, key('download'));
  if (!got.ok) return callFailed(ctx, got);
  const bytes = got.body;
  if (bytes === undefined) return failed('download');
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return failed('too_large');
  return { bytes, type: mediaTypeOf(recorded, got.contentType) };
}

/** What the record's update added: file ids and notes. */
interface AttachOutcome {
  files: number;
  notes: number;
}

/** The ids of a stored attachment value. */
function idsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * The ids of `fileIds` the message's system write can claim now: a system file (`uploaded_by`
 * null) of the tenant of `db` that is an attachment, held by no record, not deleted, and
 * `scanning` or `clean` (the claim's conditions, records.md §6.8). A file the scan found
 * `infected` (or `failed`) before the record's update is not among them.
 */
async function claimable(db: TenantDb, fileIds: readonly string[]): Promise<Set<string>> {
  if (fileIds.length === 0) return new Set();
  const found = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text as id from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
          and uploaded_by is null and record_id is null and deleted_at is null
          and status in ('scanning', 'clean')`,
      [tx.tenantId, [...fileIds]],
    ),
  );
  return new Set(found.map((r) => r.id));
}

/**
 * Adds the stored items' file ids to the message's `attachments` and a note per failed item to
 * its `body`, in one update with `commandId`; again on a conflicting save (at most 5 times). A
 * file the record cannot claim (one the scan found `infected` meanwhile, or swept) is a note,
 * and the message's other files are attached all the same; when the save still refuses the
 * files (`unknown_file`, a file that changed between the check and the save) after 5 tries,
 * every new file is a note.
 */
async function attach(
  db: TenantDb,
  store: RecordStore,
  typeId: string,
  messageId: string,
  input: {
    attachments: string | undefined;
    body: string;
    items: readonly MediaItem[];
    commandId: string;
  },
): Promise<AttachOutcome> {
  const field = input.attachments;
  let fileIds = field
    ? input.items.flatMap((item) =>
        item.failed === undefined && item.source.type === 'storage' ? [item.source.fileId] : [],
      )
    : [];
  let notes = input.items.filter((item) => item.failed !== undefined).length;
  for (let attempt = 0; ; attempt++) {
    const row = await store.get(typeId, messageId);
    if (!row) return { files: 0, notes: 0 };
    const held = field ? idsOf(row.values[field]) : [];
    const fresh = fileIds.filter((id) => !held.includes(id));
    const usable = await claimable(db, fresh);
    const lost = fresh.filter((id) => !usable.has(id));
    if (lost.length > 0) {
      notes += lost.length;
      fileIds = fileIds.filter((id) => !lost.includes(id));
    }
    const added = fresh.filter((id) => usable.has(id));
    const values: Record<string, unknown> = {};
    if (field && added.length > 0) values[field] = [...held, ...added];
    if (notes > 0) values[input.body] = withNotes(row.values[input.body], notes);
    if (Object.keys(values).length === 0) return { files: 0, notes: 0 };
    try {
      await store.update(typeId, messageId, {
        expectedVersion: row.version,
        values: values as ValuesPatch,
        commandId: input.commandId,
      });
      return { files: added.length, notes };
    } catch (error) {
      if (error instanceof ConflictError && attempt < 4) continue;
      if (
        field &&
        added.length > 0 &&
        error instanceof ValidationError &&
        error.issues.some((issue) => issue.path === field)
      ) {
        // A file changed between the check and the save: check again, then give up on them.
        if (attempt < 4) continue;
        notes += added.length;
        fileIds = fileIds.filter((id) => held.includes(id));
        continue;
      }
      throw error;
    }
  }
}

/** `body` with `count` catalog notes after it, cut so the whole fits the field. */
export function withNotes(body: unknown, count: number): string {
  const notes = Array.from({ length: count }, () => inboxText('message.attachmentNotStored')).join(
    '\n',
  );
  const text = typeof body === 'string' ? body.trimEnd() : '';
  if (text === '') return notes.slice(0, BODY_MAX);
  const room = BODY_MAX - notes.length - 2;
  if (room <= 0) return notes.slice(0, BODY_MAX);
  return `${cut(text, room)}\n\n${notes}`;
}

/** `text` cut to at most `max` UTF-16 units, never inside a character. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = '';
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trimEnd();
}

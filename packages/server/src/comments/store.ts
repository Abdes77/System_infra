// The comment store (docs/design/part-07.md 3.2, 4.5 and 5; autobuild/SPEC.md Q7.42 and Q7.45):
// comments on a record and the record's timeline entries, always behind the reader's record
// store. Every function first reads the record with `c.store.get(typeId, recordId)`: a record
// it does not answer (or a type the caller may not read) is `NotFoundError`, so a comment body
// leaves the server only for someone who may read its record. The refusals come in the order
// not found, forbidden, invalid. A write reads the record once more in its own transaction and holds
// it until the commit (`holdRecord`), so no comment is written, changed or removed on a record that
// went, or left the caller's sight, after that first read. Writes go through `commitChange` only; the audit rows and the
// events hold identifiers, never a body or a mention.
import {
  type Actor,
  type Change,
  COMMAND_ID,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type Json,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { holdReadable, NotFoundError, type RecordStore, type RecordStoreDeps } from '@erp/records';
import { type ActivityKind, activityKinds } from '../activity/log.ts';
import { activityText } from '../activity/text.ts';
import { COMMENTS_NOTIFY_JOB } from './jobs.ts';
import { MENTION_MAX, parseMentions } from './mentions.ts';

/** Who reads or writes comments, and through what. */
export interface CommentCaller {
  /** The tenant's database. */
  db: TenantDb;
  /** The caller's record store; its `get` decides everything. */
  store: RecordStore;
  /** What `store` was made with: a write judges the record by them again, in its transaction. */
  access: Pick<RecordStoreDeps, 'schema' | 'policy'>;
  /** `actor.userId` is the author; a staff actor writes nothing. */
  actor: Actor;
  /** The tenant's feature keys. */
  features: readonly string[];
  /** Language of the event texts. */
  lang: string;
  /** The caller holds the grant `customize`: they may remove anyone's comment. */
  canRemoveAny: boolean;
  /** Names of those of `ids` who are members now. */
  people(ids: readonly string[]): Promise<Map<string, string>>;
}

export type TimelineEntry =
  | {
      k: 'comment';
      id: string;
      at: string;
      author: { id: string; name: string };
      body: string;
      mentions: { id: string; name: string }[];
      parentId: string | null;
      editedAt: string | null;
      deleted: boolean;
      mine: boolean;
    }
  | {
      k: 'event';
      id: string;
      at: string;
      kind: string;
      actor: { id: string; name: string } | null;
      text: string;
    };
export type CommentEntry = Extract<TimelineEntry, { k: 'comment' }>;

export const TIMELINE_LIMIT_DEFAULT = 25,
  TIMELINE_LIMIT_MAX = 50,
  COMMENT_BODY_MAX = 10_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** A time as the API gives it: UTC to the millisecond (as `records.history` does). */
const MS_TEXT = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
/** A time as the cursor holds it: UTC to the microsecond. */
const US_TEXT = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

// ---------- the record and the caller ----------

/**
 * Reads the record through the caller's store; resolves to its ids in lower case. Null, an
 * unknown type, or a type the caller may not read at all (the store's `ForbiddenError`) is
 * `NotFoundError`: the comment store answers exactly when `get` answers.
 */
async function readRecord(
  c: CommentCaller,
  typeId: unknown,
  recordId: unknown,
): Promise<{ typeId: string; recordId: string }> {
  if (!isUuid(typeId) || !isUuid(recordId)) throw new NotFoundError();
  let row: Awaited<ReturnType<RecordStore['get']>>;
  try {
    row = await c.store.get(typeId, recordId);
  } catch (error) {
    if (error instanceof ForbiddenError) throw new NotFoundError();
    throw error;
  }
  if (!row) throw new NotFoundError();
  return { typeId: typeId.toLowerCase(), recordId: recordId.toLowerCase() };
}

/**
 * The first step of a write after its locks on the comment or the command: the record as
 * `readRecord` asks for it, read again in the write's transaction and held until it ends.
 */
async function holdRecord(
  tx: TenantWriteTx,
  c: CommentCaller,
  typeId: string,
  recordId: string,
): Promise<void> {
  const deps = { db: c.db, actor: c.actor, ...c.access };
  if (!(await holdReadable(tx, deps, typeId, recordId))) throw new NotFoundError();
}

/** The author of a write: the caller's user id. A staff actor, or none, writes nothing. */
function writerOf(c: CommentCaller): string {
  if (c.actor.staffId) throw new ForbiddenError('a support session writes no comment');
  if (!isUuid(c.actor.userId)) throw new ForbiddenError('a comment needs a member as author');
  return c.actor.userId.toLowerCase();
}

// ---------- rows ----------

type CommentRow = {
  id: string;
  type_id: string;
  record_id: string;
  parent_id: string | null;
  author_id: string;
  body: string;
  mentions: unknown;
  at: string;
  edited_at: string | null;
  deleted: boolean;
};

const COMMENT_COLUMNS = `id::text as id, type_id::text as type_id, record_id::text as record_id,
  parent_id::text as parent_id, author_id::text as author_id, body,
  to_jsonb(mentions) as mentions,
  to_char(created_at at time zone 'UTC', ${MS_TEXT}) as at,
  to_char(edited_at at time zone 'UTC', ${MS_TEXT}) as edited_at,
  deleted_at is not null as deleted`;

/** A JSON array of ids as the driver returns it (parsed, or as text). */
function idsOf(value: unknown): string[] {
  const parsed = typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
}

/** A JSON object as the driver returns it (parsed, or as text). */
function objectOf(value: unknown): Record<string, unknown> {
  const parsed = typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

/** The comment `id` of the caller's tenant, or undefined. */
async function commentById(
  tx: SqlRunner & { readonly tenantId: string },
  id: string,
  lock = false,
): Promise<CommentRow | undefined> {
  const [row] = await tx.query<CommentRow>(
    `select ${COMMENT_COLUMNS} from tenant.comments
      where tenant_id = $1::uuid and id = $2::uuid${lock ? ' for update' : ''}`,
    [tx.tenantId, id],
  );
  return row;
}

/** The entry of a comment row for `userId`; `names` holds the names of members. */
function commentEntry(
  row: CommentRow,
  names: ReadonlyMap<string, string>,
  userId: string | null,
): CommentEntry {
  const deleted = row.deleted === true;
  return {
    k: 'comment',
    id: row.id,
    at: row.at,
    author: { id: row.author_id, name: names.get(row.author_id) ?? '' },
    body: deleted ? '' : row.body,
    mentions: deleted ? [] : idsOf(row.mentions).map((id) => ({ id, name: names.get(id) ?? '' })),
    parentId: row.parent_id,
    editedAt: row.edited_at,
    deleted,
    mine: userId !== null && row.author_id === userId.toLowerCase(),
  };
}

/** The caller's user id in lower case, or null. */
const userOf = (c: CommentCaller): string | null =>
  isUuid(c.actor.userId) ? c.actor.userId.toLowerCase() : null;

/** The names of the author and the mentions of `row`, from one `people` call. */
async function namesFor(c: CommentCaller, row: CommentRow): Promise<Map<string, string>> {
  return c.people([...new Set([row.author_id, ...idsOf(row.mentions)])]);
}

// ---------- the body ----------

interface CheckedBody {
  issues: ValidationIssue[];
  /** The mentioned ids `people` named, in order of first use. */
  mentions: string[];
  /** Names of the author and the mentioned members. */
  names: Map<string, string>;
}

/**
 * The refusals of a body (`empty`, `too_long`, `too_many_mentions`, path `body`) and its stored
 * mentions: the ids of its tokens that `people` names; a token of anyone else stays as text.
 */
async function checkBody(c: CommentCaller, body: unknown, authorId: string): Promise<CheckedBody> {
  const none = { mentions: [], names: new Map<string, string>() };
  if (typeof body !== 'string' || body.trim() === '') {
    return { issues: [{ path: 'body', code: 'empty' }], ...none };
  }
  // The column counts characters (code points), not UTF-16 units.
  if (body.length > COMMENT_BODY_MAX * 2 || [...body].length > COMMENT_BODY_MAX) {
    return { issues: [{ path: 'body', code: 'too_long' }], ...none };
  }
  const parsed = parseMentions(body);
  const names = await c.people([...new Set([authorId, ...parsed])]);
  const mentions = parsed.filter((id) => names.has(id));
  if (mentions.length > MENTION_MAX) {
    return { issues: [{ path: 'body', code: 'too_many_mentions' }], ...none };
  }
  return { issues: [], mentions, names };
}

// ---------- the cursor: where a page ended ----------

interface Position {
  /** The entry's time to the microsecond, as UTC text. */
  at: string;
  id: string;
}
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
/**
 * Whether `at` (of the form `AT`) names a moment that exists, from 1970 on: `Date.parse` alone
 * takes 30 February and the year 0000, which the database refuses as a `timestamptz`.
 */
const isMoment = (at: string): boolean => {
  const ms = Date.parse(at);
  return (
    !Number.isNaN(ms) && ms >= 0 && new Date(ms).toISOString().slice(0, 19) === at.slice(0, 19)
  );
};

/** `base64url(JSON.stringify({ v: 1, f, at, id }))`: opaque to the client. */
const encodeCursor = (filter: string, p: Position): string =>
  Buffer.from(JSON.stringify({ v: 1, f: filter, at: p.at, id: p.id }), 'utf8').toString(
    'base64url',
  );

/** The position of `cursor`, or null when it is not a cursor of this list. */
function decodeCursor(cursor: unknown, filter: string): Position | null {
  if (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const c = parsed as { v?: unknown; f?: unknown; at?: unknown; id?: unknown } | null;
  if (
    typeof c !== 'object' ||
    c === null ||
    c.v !== 1 ||
    c.f !== filter ||
    typeof c.at !== 'string' ||
    !AT.test(c.at) ||
    !isMoment(c.at) ||
    typeof c.id !== 'string' ||
    !UUID.test(c.id)
  ) {
    return null;
  }
  return { at: c.at, id: c.id };
}

// ---------- the timeline ----------

type TimelineRow = {
  k: 'comment' | 'event';
  id: string;
  at: string;
  at_us: string;
  actor_id: string | null;
  body: string | null;
  mentions: unknown;
  parent_id: string | null;
  edited_at: string | null;
  deleted: boolean;
  kind: string | null;
  data: unknown;
};

/**
 * The statement of a page: the record's comments (a deleted one only while it has a reply that
 * is not deleted) and its activity entries of `$4` (a JSON array of kinds), newest first by
 * `(at, id)`, after the position `$6`, `$7` when `keyset`; at most `$5` rows.
 */
function timelineSql(keyset: boolean): string {
  const after = (at: string, id: string) =>
    keyset ? `and (${at}, ${id}) < ($6::timestamptz, $7::uuid)` : '';
  return `select k, id::text as id,
         to_char(ts at time zone 'UTC', ${MS_TEXT}) as at,
         to_char(ts at time zone 'UTC', ${US_TEXT}) as at_us,
         actor_id::text as actor_id, body, mentions, parent_id::text as parent_id,
         to_char(edited_at at time zone 'UTC', ${MS_TEXT}) as edited_at, deleted, kind, data
    from (
      (select 'comment'::text as k, c.id, c.created_at as ts, c.author_id as actor_id,
              c.body, to_jsonb(c.mentions) as mentions, c.parent_id, c.edited_at,
              c.deleted_at is not null as deleted, null::text as kind, null::jsonb as data
         from tenant.comments c
        where c.tenant_id = $1::uuid and c.type_id = $2::uuid and c.record_id = $3::uuid
          ${after('c.created_at', 'c.id')}
          and (c.deleted_at is null or exists (
                select 1 from tenant.comments r
                 where r.tenant_id = $1::uuid and r.parent_id = c.id and r.deleted_at is null))
        order by c.created_at desc, c.id desc
        limit $5)
      union all
      (select 'event'::text, a.id, a.at, a.actor_user_id, null::text, null::jsonb, null::uuid,
              null::timestamptz, false, a.kind, a.data
         from tenant.activity a
        where a.tenant_id = $1::uuid and a.type_id = $2::uuid and a.record_id = $3::uuid
          and a.kind in (select jsonb_array_elements_text($4::jsonb))
          ${after('a.at', 'a.id')}
        order by a.at desc, a.id desc
        limit $5)
    ) entries
   order by ts desc, id desc
   limit $5`;
}

/**
 * A page of the record's timeline, newest first: its comments and the activity entries of the
 * kinds defined now whose feature the tenant has, in one statement, keyset on `(at, id)`.
 */
export async function listTimeline(
  c: CommentCaller,
  q: { typeId: string; recordId: string; cursor?: string | undefined; limit?: number | undefined },
): Promise<{ entries: TimelineEntry[]; nextCursor: string | null }> {
  const { typeId, recordId } = await readRecord(c, q.typeId, q.recordId);
  const issues: ValidationIssue[] = [];
  const limit = q.limit ?? TIMELINE_LIMIT_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1 || limit > TIMELINE_LIMIT_MAX) {
    issues.push({ path: 'limit', code: 'invalid_limit' });
  }
  const after = q.cursor !== undefined ? decodeCursor(q.cursor, recordId) : null;
  if (q.cursor !== undefined && after === null) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (issues.length > 0) throw new ValidationError(issues);

  const kinds = new Map<string, ActivityKind>(
    activityKinds()
      .filter((k) => c.features.includes(k.feature))
      .map((k) => [k.key, k]),
  );
  const rows = await c.db.read((tx) => {
    const params: unknown[] = [
      tx.tenantId,
      typeId,
      recordId,
      JSON.stringify([...kinds.keys()]),
      limit + 1,
    ];
    if (after) params.push(after.at, after.id);
    return tx.query<TimelineRow>(timelineSql(after !== null), params);
  });
  const page = rows.slice(0, limit);

  const ids = new Set<string>();
  for (const row of page) {
    if (row.actor_id) ids.add(row.actor_id);
    if (row.k === 'comment' && !row.deleted) for (const id of idsOf(row.mentions)) ids.add(id);
  }
  const names = await c.people([...ids]);
  const userId = userOf(c);
  const someone = activityText('actor.unknown', c.lang);

  const entries = page.map((row): TimelineEntry => {
    if (row.k === 'comment') {
      return commentEntry(
        {
          id: row.id,
          type_id: typeId,
          record_id: recordId,
          parent_id: row.parent_id,
          author_id: row.actor_id ?? '',
          body: row.body ?? '',
          mentions: row.mentions,
          at: row.at,
          edited_at: row.edited_at,
          deleted: row.deleted,
        },
        names,
        userId,
      );
    }
    const kind = kinds.get(row.kind ?? '');
    if (!kind) throw new Error(`listTimeline: the kind "${String(row.kind)}" is not defined`);
    const actor = row.actor_id ? { id: row.actor_id, name: names.get(row.actor_id) ?? '' } : null;
    const values: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(objectOf(row.data))) {
      if (typeof value === 'number') values[name] = value;
    }
    values.actor = actor?.name || someone;
    return {
      k: 'event',
      id: row.id,
      at: row.at,
      kind: kind.key,
      actor,
      text: activityText(kind.textKey, c.lang, values),
    };
  });

  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last ? encodeCursor(recordId, { at: last.at_us, id: last.id }) : null;
  return { entries, nextCursor };
}

// ---------- the writes ----------

/** The audit detail of a comment change: identifiers only. */
const detailOf = (row: CommentRow): Json => ({
  typeId: row.type_id,
  recordId: row.record_id,
  commentId: row.id,
  ...(row.parent_id ? { parentId: row.parent_id } : {}),
});

/** The event payload of a comment change: identifiers only. */
const payloadOf = (row: CommentRow): Json => ({
  typeId: row.type_id,
  recordId: row.record_id,
  commentId: row.id,
});

/** A comment change through `commitChange`, with the audit detail and event of `action`. */
const changeOf = (
  c: CommentCaller,
  action: 'comment.created' | 'comment.edited' | 'comment.deleted',
  id: string,
  steps: Pick<Change<CommentRow>, 'authorize' | 'validate' | 'apply'>,
): Change<CommentRow> => ({
  actor: c.actor,
  action,
  object: { kind: 'comment', id },
  ...steps,
  audit: detailOf,
  events: (row) => [{ topic: action, payload: payloadOf(row) }],
});

/** Thrown inside the transaction when the command was carried out before; never leaves here. */
class CommentReplay extends Error {
  constructor(readonly commentId: string | null) {
    super('the command was carried out before');
    this.name = 'CommentReplay';
  }
}

/** The comment id `completeCommand` stored, or null. */
function storedCommentId(result: Json | null): string | null {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return null;
  const id = (result as Record<string, unknown>).id;
  return isUuid(id) ? id : null;
}

/** Whether `parentId` is a comment of the record without a parent of its own, not deleted. */
async function isParent(
  tx: TenantWriteTx,
  parentId: string,
  typeId: string,
  recordId: string,
): Promise<boolean> {
  const [row] = await tx.query<{ ok: boolean }>(
    `select parent_id is null and deleted_at is null as ok from tenant.comments
      where tenant_id = $1::uuid and id = $2::uuid and type_id = $3::uuid
        and record_id = $4::uuid
      for share`,
    [tx.tenantId, parentId, typeId, recordId],
  );
  return row?.ok === true;
}

/**
 * Posts a comment, or a reply to a comment of the same record. With a `commandId` seen before
 * from the same caller for the same record it writes nothing and answers the first comment as
 * it is now.
 */
export async function createComment(
  c: CommentCaller,
  i: {
    typeId: string;
    recordId: string;
    body: string;
    parentId?: string | undefined;
    commandId?: string | undefined;
  },
): Promise<CommentEntry> {
  const { typeId, recordId } = await readRecord(c, i.typeId, i.recordId);
  const authorId = writerOf(c);
  const checked = await checkBody(c, i.body, authorId);
  const parentId = i.parentId ?? null;
  const commandId = i.commandId;
  const commandOk = typeof commandId === 'string' && COMMAND_ID.test(commandId);
  const id = newId();
  const change = changeOf(c, 'comment.created', id, {
    authorize: async (tx) => {
      if (commandId !== undefined && commandOk) {
        const claim = await claimCommand(tx, {
          commandId,
          actor: c.actor,
          action: 'comment.created',
          object: { kind: 'record', id: recordId },
        });
        // Stops the write: the transaction rolls back, and nothing was written yet.
        if (claim.replay) throw new CommentReplay(storedCommentId(claim.result));
      }
      await holdRecord(tx, c, typeId, recordId);
    },
    validate: async (tx) => {
      const issues = [...checked.issues];
      if (
        parentId !== null &&
        !(isUuid(parentId) && (await isParent(tx, parentId.toLowerCase(), typeId, recordId)))
      ) {
        issues.push({ path: 'parentId', code: 'invalid_parent' });
      }
      if (commandId !== undefined && !commandOk) {
        issues.push({ path: 'commandId', code: 'invalid_format' });
      }
      if (issues.length > 0) throw new ValidationError(issues);
    },
    apply: async (tx) => {
      const [row] = await tx.query<CommentRow>(
        `insert into tenant.comments
           (tenant_id, id, type_id, record_id, parent_id, author_id, body, mentions)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7,
                 array(select x::uuid from jsonb_array_elements_text($8::jsonb) x))
         returning ${COMMENT_COLUMNS}`,
        [
          tx.tenantId,
          id,
          typeId,
          recordId,
          parentId === null ? null : parentId.toLowerCase(),
          authorId,
          i.body,
          JSON.stringify(checked.mentions),
        ],
      );
      if (!row) throw new Error('createComment: the insert returned no row');
      // The people the comment concerns are told by `comments.notify`, queued here so the job
      // exists exactly when the comment does. Its payload key is `id`, not `commentId`: the
      // comment's own events are the outbox rows that carry `commentId` (docs/DECISIONS.md).
      await enqueueJob(tx, COMMENTS_NOTIFY_JOB, { id });
      if (commandId !== undefined) {
        await completeCommand(tx, commandId, { typeId, id, version: 1 });
      }
      return row;
    },
  });
  let row: CommentRow;
  try {
    row = await commitChange(c.db, change);
  } catch (error) {
    if (!(error instanceof CommentReplay)) throw error;
    const firstId = error.commentId;
    const first = firstId ? await c.db.read((tx) => commentById(tx, firstId)) : undefined;
    if (!first || first.type_id !== typeId || first.record_id !== recordId) {
      throw new NotFoundError();
    }
    return commentEntry(first, await namesFor(c, first), authorId);
  }
  return commentEntry(row, checked.names, authorId);
}

/**
 * The comment `id` of the caller's tenant that is not deleted and whose record the caller's
 * store answers; `NotFoundError` otherwise.
 */
export async function readableComment(c: CommentCaller, id: unknown): Promise<CommentRow> {
  if (!isUuid(id)) throw new NotFoundError();
  const row = await c.db.read((tx) => commentById(tx, id));
  if (!row || row.deleted) throw new NotFoundError();
  await readRecord(c, row.type_id, row.record_id);
  return row;
}

/** Changes the body of a comment; for its author only. The mentions are read again. */
export async function editComment(
  c: CommentCaller,
  i: { id: string; body: string },
): Promise<CommentEntry> {
  const found = await readableComment(c, i.id);
  const userId = writerOf(c);
  if (found.author_id !== userId) throw new ForbiddenError('only the author edits a comment');
  const checked = await checkBody(c, i.body, userId);
  const row = await commitChange(
    c.db,
    changeOf(c, 'comment.edited', found.id, {
      authorize: async (tx) => {
        const now = await commentById(tx, found.id, true);
        if (!now || now.deleted) throw new NotFoundError();
        await holdRecord(tx, c, now.type_id, now.record_id);
        if (now.author_id !== userId) throw new ForbiddenError('only the author edits a comment');
      },
      validate: async () => {
        if (checked.issues.length > 0) throw new ValidationError(checked.issues);
      },
      apply: async (tx) => {
        const [updated] = await tx.query<CommentRow>(
          `update tenant.comments
              set body = $3,
                  mentions = array(select x::uuid from jsonb_array_elements_text($4::jsonb) x),
                  edited_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and deleted_at is null
           returning ${COMMENT_COLUMNS}`,
          [tx.tenantId, found.id, i.body, JSON.stringify(checked.mentions)],
        );
        if (!updated) throw new NotFoundError();
        return updated;
      },
    }),
  );
  return commentEntry(row, checked.names, userId);
}

/**
 * Deletes a comment: its author, or a caller with `customize`. The row stays with `deleted_at`
 * set and its body and mentions emptied, so its replies keep their place.
 */
export async function deleteComment(c: CommentCaller, i: { id: string }): Promise<{ ok: true }> {
  const found = await readableComment(c, i.id);
  const userId = writerOf(c);
  const allowed = (authorId: string) => authorId === userId || c.canRemoveAny === true;
  if (!allowed(found.author_id)) throw new ForbiddenError('only the author removes a comment');
  await commitChange(
    c.db,
    changeOf(c, 'comment.deleted', found.id, {
      authorize: async (tx) => {
        const now = await commentById(tx, found.id, true);
        if (!now || now.deleted) throw new NotFoundError();
        await holdRecord(tx, c, now.type_id, now.record_id);
        if (!allowed(now.author_id)) throw new ForbiddenError('only the author removes a comment');
      },
      validate: async () => {},
      apply: async (tx) => {
        const [deleted] = await tx.query<CommentRow>(
          `update tenant.comments
              set deleted_at = now(), body = '', mentions = '{}'
            where tenant_id = $1::uuid and id = $2::uuid and deleted_at is null
           returning ${COMMENT_COLUMNS}`,
          [tx.tenantId, found.id],
        );
        if (!deleted) throw new NotFoundError();
        return deleted;
      },
    }),
  );
  return { ok: true };
}

// The one function that creates notifications (docs/design/part-07.md sections 2.3 and 4.1). It
// runs inside the caller's `commitChange`, so a notification exists exactly when the change
// exists, and queues `notifications.deliver` in the same transaction for each row with a channel
// to deliver. The row holds identifiers, never record data (2.4). The check `notify-only`
// (tools/checks/notify-only.mjs) fails on an insert into `tenant.notifications` anywhere else.
import type { LocalizedText } from '@erp/config';
import {
  type Actor,
  commitChange,
  type Json,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { requireKind } from './kinds.ts';
import { CHANNEL_FEATURES, effectiveChannels } from './prefs.ts';

/** The job that delivers a notification's email and push (`../jobs/notifications-deliver.ts`). */
export const NOTIFICATIONS_DELIVER_JOB = 'notifications.deliver';
/** The most recipients one call may name, after duplicates and the actor are removed. */
export const MAX_RECIPIENTS = 200;
/** The most bytes of `subject` as JSON text (the column's check). */
export const MAX_SUBJECT_BYTES = 2000;
/** The longest `dedupeKey` (the column's check). */
export const MAX_DEDUPE_KEY = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface NotifyInput {
  kind: string;
  /** At most 200 after duplicates and the actor are removed. */
  userIds: string[];
  /** Who caused it (never notified); null or absent for the system. */
  actorUserId?: string | null;
  typeId?: string;
  recordId?: string;
  /** Identifiers and counts only; at most 2,000 bytes as JSON. */
  subject?: Json;
  /** Author text, only for a kind defined with `authorText`. */
  text?: { title: LocalizedText; body?: LocalizedText };
  /** A second call with the same key creates nothing for a user who has it already. */
  dedupeKey?: string;
}
export interface NotifyResult {
  created: number;
  ids: string[];
}
export interface NotifyOptions {
  /** The tenant's features, when the caller has them; read from `tenant_runtime` otherwise. */
  features?: readonly string[];
  /**
   * The rows are written with no channel on: a notice its caller holds back, kept for the caller's own
   * count and never shown or sent. The same recipients as without it (at least one channel on).
   */
  heldBack?: boolean;
}

const fail = (path: string, code: string): never => {
  throw new ValidationError([{ path, code }]);
};

const isText = (v: unknown): v is LocalizedText =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((s) => typeof s === 'string');

/** The recipients of `n`: uuids, duplicates removed, the actor dropped, at most 200. */
function recipientsOf(n: NotifyInput): string[] {
  if (!Array.isArray(n.userIds)) fail('userIds', 'invalid');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of n.userIds) {
    if (typeof id !== 'string' || !UUID.test(id)) fail('userIds', 'invalid');
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  const actor = n.actorUserId?.toLowerCase();
  const recipients = actor ? out.filter((id) => id !== actor) : out;
  if (recipients.length > MAX_RECIPIENTS) fail('userIds', 'too_many');
  return recipients;
}

function checkInput(n: NotifyInput, authorText: boolean): void {
  for (const path of ['actorUserId', 'typeId', 'recordId'] as const) {
    const v = n[path];
    if (v !== undefined && v !== null && (typeof v !== 'string' || !UUID.test(v))) {
      fail(path, 'invalid');
    }
  }
  if (n.recordId && !n.typeId) fail('typeId', 'required');
  if (n.subject !== undefined) {
    const s = n.subject;
    if (typeof s !== 'object' || s === null || Array.isArray(s)) fail('subject', 'invalid');
    if (Buffer.byteLength(JSON.stringify(s), 'utf8') > MAX_SUBJECT_BYTES) {
      fail('subject', 'too_large');
    }
  }
  if (n.text !== undefined) {
    if (!authorText) fail('text', 'not_allowed');
    if (!isText(n.text?.title) || (n.text.body !== undefined && !isText(n.text.body))) {
      fail('text', 'invalid');
    }
  }
  if (n.dedupeKey !== undefined) {
    if (typeof n.dedupeKey !== 'string' || n.dedupeKey.length === 0) fail('dedupeKey', 'invalid');
    if (n.dedupeKey.length > MAX_DEDUPE_KEY) fail('dedupeKey', 'too_long');
  }
}

/**
 * The size check of `subject` as the column counts it: `octet_length(subject::text)` of the
 * stored jsonb, whose text has a space after each `:` and `,`, so it is longer than
 * `JSON.stringify`. Without this a subject just under the limit fails the insert with a check
 * violation instead of a `ValidationError`.
 */
async function checkStoredSubject(tx: TenantWriteTx, subject: Json): Promise<void> {
  const [row] = await tx.query<{ bytes: number }>('select octet_length($1::jsonb::text) as bytes', [
    JSON.stringify(subject),
  ]);
  if (Number(row?.bytes) > MAX_SUBJECT_BYTES) fail('subject', 'too_large');
}

/** The tenant's features: the caller's, or `tenant_runtime`'s. */
async function featuresOf(tenantId: string, options: NotifyOptions): Promise<readonly string[]> {
  if (options.features) return options.features;
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime?.features ?? [];
}

/**
 * Creates the notifications of `n` in `tx` (the caller's change, stage `apply`): one row per
 * recipient with at least one channel on, the states set from the channels, and the job
 * `notifications.deliver` queued for each row with a `queued` state. Nothing for a tenant
 * without `notifications.inbox` or the kind's feature; no channel at all with `heldBack`. Throws for an unknown kind and
 * `ValidationError` for input out of bounds (more than 200 recipients: `userIds`, `too_many`).
 */
export async function notify(
  tx: TenantWriteTx,
  n: NotifyInput,
  options: NotifyOptions = {},
): Promise<NotifyResult> {
  const kind = requireKind(n.kind);
  const recipients = recipientsOf(n);
  checkInput(n, kind.authorText === true);
  if (n.subject !== undefined) await checkStoredSubject(tx, n.subject);
  const none: NotifyResult = { created: 0, ids: [] };
  if (recipients.length === 0) return none;
  const features = await featuresOf(tx.tenantId, options);
  if (!features.includes(CHANNEL_FEATURES.inbox) || !features.includes(kind.feature)) return none;
  const channels = await effectiveChannels(tx, recipients, kind.key, features);
  const rows: { id: string; userId: string; inbox: boolean; email: string; push: string }[] = [];
  for (const userId of recipients) {
    const c = channels.get(userId);
    if (!c || (!c.inbox && c.email === 'off' && !c.push)) continue;
    const held = options.heldBack === true;
    rows.push({
      id: newId(),
      userId,
      inbox: !held && c.inbox,
      email: held || c.email === 'off' ? 'none' : c.email === 'instant' ? 'queued' : 'digest',
      push: !held && c.push ? 'queued' : 'none',
    });
  }
  if (rows.length === 0) return none;
  const inserted = await tx.query<{ id: string; email_state: string; push_state: string }>(
    `insert into tenant.notifications
       (tenant_id, id, user_id, kind, actor_user_id, type_id, record_id, subject, text,
        dedupe_key, inbox, email_state, push_state)
     select $1::uuid, r.id, r.user_id, $2, $3::uuid, $4::uuid, $5::uuid, $6::jsonb, $7::jsonb,
            $8, r.inbox, r.email_state, r.push_state
     from unnest($9::uuid[], $10::uuid[], $11::boolean[], $12::text[], $13::text[])
       as r(id, user_id, inbox, email_state, push_state)
     on conflict (tenant_id, user_id, dedupe_key) where dedupe_key is not null do nothing
     returning id::text as id, email_state, push_state`,
    [
      tx.tenantId,
      kind.key,
      n.actorUserId ?? null,
      n.typeId ?? null,
      n.recordId ?? null,
      JSON.stringify(n.subject ?? {}),
      n.text === undefined ? null : JSON.stringify(n.text),
      n.dedupeKey ?? null,
      rows.map((r) => r.id),
      rows.map((r) => r.userId),
      rows.map((r) => r.inbox),
      rows.map((r) => r.email),
      rows.map((r) => r.push),
    ],
  );
  const made = new Map(inserted.map((r) => [r.id, r]));
  const ids: string[] = [];
  for (const row of rows) {
    const got = made.get(row.id);
    if (!got) continue;
    ids.push(row.id);
    if (got.email_state === 'queued' || got.push_state === 'queued') {
      await enqueueJob(tx, NOTIFICATIONS_DELIVER_JOB, { notificationId: row.id });
    }
  }
  return { created: ids.length, ids };
}

/**
 * `notify` for a list that can be longer than `MAX_RECIPIENTS` (all administrators of a tenant): the
 * same notification in groups of that size, all in `tx`, so everybody is told or nobody. Not for a
 * list a tenant's author chose: there the limit is the point.
 */
export async function notifyAll(
  tx: TenantWriteTx,
  n: NotifyInput,
  options: NotifyOptions = {},
): Promise<NotifyResult> {
  // Each id once and in one form, so that nobody stands in two groups.
  const userIds = [...new Set(n.userIds.map((id) => id.toLowerCase()))];
  if (userIds.length <= MAX_RECIPIENTS) return notify(tx, { ...n, userIds }, options);
  const features = await featuresOf(tx.tenantId, options);
  const ids: string[] = [];
  for (let at = 0; at < userIds.length; at += MAX_RECIPIENTS) {
    const group = { ...n, userIds: userIds.slice(at, at + MAX_RECIPIENTS) };
    ids.push(...(await notify(tx, group, { ...options, features })).ids);
  }
  return { created: ids.length, ids };
}

/**
 * Archives the unarchived notifications of `kind` with `dedupeKey` (of `userIds`, when given),
 * for a reason that has gone (part 8, T07C). Resolves to the number of rows archived.
 */
export async function archiveNotifications(
  tx: TenantWriteTx,
  q: { kind: string; dedupeKey: string; userIds?: string[] },
): Promise<number> {
  requireKind(q.kind);
  if (typeof q.dedupeKey !== 'string' || q.dedupeKey.length === 0) fail('dedupeKey', 'invalid');
  if (q.userIds !== undefined) {
    if (
      !Array.isArray(q.userIds) ||
      q.userIds.some((id) => typeof id !== 'string' || !UUID.test(id))
    ) {
      fail('userIds', 'invalid');
    }
    if (q.userIds.length === 0) return 0;
  }
  const rows = await tx.query(
    `update tenant.notifications set archived_at = now()
     where tenant_id = $1::uuid and kind = $2 and dedupe_key = $3 and archived_at is null
       and ($4::uuid[] is null or user_id = any($4::uuid[]))
     returning id`,
    [tx.tenantId, q.kind, q.dedupeKey, q.userIds ?? null],
  );
  return rows.length;
}

/**
 * `notify` as a change of its own, for a caller with no change of its own: audit action
 * `notification.created` (object kind `notification`, detail `{ kind, count }`) and the event
 * `notification.created` `{ kind, count }`.
 */
export function commitNotify(
  db: TenantDb,
  actor: Actor,
  n: NotifyInput,
  options: NotifyOptions = {},
): Promise<NotifyResult> {
  return commitChange(db, {
    actor,
    action: 'notification.created',
    object: { kind: 'notification', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => notify(tx, n, options),
    audit: (r) => ({ kind: n.kind, count: r.created }),
    events: (r) => [{ topic: 'notification.created', payload: { kind: n.kind, count: r.created } }],
  });
}

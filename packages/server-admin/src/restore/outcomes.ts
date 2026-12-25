// What was done outside the database stays done (docs/DECISIONS.md F12-7, F12-8). The rows that say
// so are restored with the data around them, so after a restore a mail that went out would be sent
// once more, and the AI would answer in a conversation a person had taken over since. Two built-in
// steps of the swap read what was in force under its lock and put it over the restored rows:
// - `notifications.sent.keep`: a notification the restore point still had to mail or push gets the
//   delivery it has now; one that is gone now is not sent (`skipped`). A person's last digest day
//   never goes back. A workflow step that sent its mail since is not without one again.
// - `inbox.takeover.keep`: a conversation keeps the later pause of the AI (with who paused it and
//   why), counts the messages of the time undone as handled, and an AI that is switched off now is
//   not switched on again.
// `sendsAtPoint` reads the restore point's side once, before the lock. Ids and states only.
import type { JsonObject, Row, TenantDb } from '@erp/db';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

export const SENT_KEEP = 'notifications.sent.keep';
export const TAKEOVER_KEEP = 'inbox.takeover.keep';

const TABLES = [
  'notifications',
  'notification_users',
  'workflow_step_runs',
  'inbox_threads',
  'inbox_settings',
] as const;

/** Which of the tables are there: a snapshot may be older than one of them. */
async function presentOf(q: Query): Promise<ReadonlySet<string>> {
  const rows = await q(
    `select t.name from unnest($1::text[]) t(name)
      where to_regclass(format('tenant.%I', t.name)) is not null`,
    [[...TABLES]],
  );
  return new Set(rows.map((r) => String(r.name)));
}

/** What the restore point still had to send. */
export interface SendsAtPoint {
  notifications: string[];
  steps: string[];
}

export async function sendsAtPoint(snapshot: TenantDb): Promise<SendsAtPoint> {
  return snapshot.read(async (tx) => {
    const q: Query = (text, params) => tx.query(text, params ?? []);
    const present = await presentOf(q);
    const ids = async (table: string, where: string): Promise<string[]> => {
      if (!present.has(table)) return [];
      const rows = await q(
        `select t.id::text as id from tenant.${table} t where t.tenant_id = $1::uuid and ${where}`,
        [snapshot.tenantId],
      );
      return rows.map((r) => String(r.id));
    };
    return {
      notifications: await ids(
        'notifications',
        `(t.email_state in ('queued', 'sending', 'digest') or t.push_state = 'queued')`,
      ),
      steps: await ids(
        'workflow_step_runs',
        `t.status in ('queued', 'running', 'waiting') and t.email_state in ('none', 'sending')`,
      ),
    };
  });
}

/** The live rows the two steps put back, as JSON the database made and takes again. */
export interface LiveOutcomes {
  present: ReadonlySet<string>;
  notifications: string;
  digests: string;
  steps: string;
  threads: string;
  aiOff: boolean;
}

const EMPTY = '[]';

/** Under the swap's lock, before the rows are replaced. */
export async function liveOutcomes(
  q: Query,
  tenantId: string,
  sends: SendsAtPoint,
): Promise<LiveOutcomes> {
  const present = await presentOf(q);
  const json = async (table: string, columns: string, where: string, ids?: readonly string[]) => {
    if (!present.has(table) || ids?.length === 0) return EMPTY;
    const [row] = await q(
      `select coalesce(jsonb_agg(to_jsonb(s)), '[]')::text as rows
         from (select ${columns} from tenant.${table} t
                where t.tenant_id = $1::uuid and ${where}) s`,
      ids === undefined ? [tenantId] : [tenantId, ids],
    );
    return String(row?.rows ?? EMPTY);
  };
  const [ai] = present.has('inbox_settings')
    ? await q(
        `select t.ai ->> 'enabled' = 'true' as on from tenant.inbox_settings t
          where t.tenant_id = $1::uuid`,
        [tenantId],
      )
    : [];
  return {
    present,
    notifications: await json(
      'notifications',
      't.id, t.email_state, t.push_state, t.email_at',
      't.id = any($2::uuid[])',
      sends.notifications,
    ),
    digests: await json(
      'notification_users',
      't.user_id, t.last_digest_on',
      't.last_digest_on is not null',
    ),
    steps: await json(
      'workflow_step_runs',
      't.id, t.email_state',
      `t.id = any($2::uuid[]) and t.email_state in ('sending', 'sent')`,
      sends.steps,
    ),
    threads: await json(
      'inbox_threads',
      `t.conversation_id, t.message_seq, t.handled_through_seq, t.ai_paused_until, t.ai_paused_by,
       t.ai_paused_reason, t.last_human_reply_at`,
      'true',
    ),
    aiOff: ai?.on !== true,
  };
}

/** After the rows are replaced: `notifications.sent.keep`. */
export async function keepSent(
  q: Query,
  tenantId: string,
  sends: SendsAtPoint,
  live: LiveOutcomes,
): Promise<void> {
  if (sends.notifications.length > 0 && live.present.has('notifications')) {
    await q(
      `update tenant.notifications t
          set email_state = case when t.email_state in ('queued', 'sending', 'digest')
                                 then coalesce(l.email_state, 'skipped') else t.email_state end,
              push_state = case when t.push_state = 'queued'
                                then coalesce(l.push_state, 'skipped') else t.push_state end,
              email_at = coalesce(l.email_at, t.email_at)
         from unnest($2::uuid[]) s(id)
         left join jsonb_to_recordset($3::text::jsonb)
           l(id uuid, email_state text, push_state text, email_at timestamptz) on l.id = s.id
        where t.tenant_id = $1::uuid and t.id = s.id`,
      [tenantId, sends.notifications, live.notifications],
    );
  }
  if (live.digests !== EMPTY) {
    await q(
      `update tenant.notification_users t
          set last_digest_on = greatest(t.last_digest_on, l.last_digest_on)
         from jsonb_to_recordset($2::text::jsonb) l(user_id uuid, last_digest_on date)
        where t.tenant_id = $1::uuid and t.user_id = l.user_id`,
      [tenantId, live.digests],
    );
  }
  if (live.steps !== EMPTY) {
    await q(
      `update tenant.workflow_step_runs t set email_state = l.email_state
         from jsonb_to_recordset($2::text::jsonb) l(id uuid, email_state text)
        where t.tenant_id = $1::uuid and t.id = l.id`,
      [tenantId, live.steps],
    );
  }
}

/** After the rows are replaced: `inbox.takeover.keep`. */
export async function keepTakeovers(q: Query, tenantId: string, live: LiveOutcomes): Promise<void> {
  if (live.threads !== EMPTY) {
    // `t.message_seq` on the right is the restored one: a greater live one has messages the restore
    // undid, whose records are gone, so the AI must not answer them.
    await q(
      `update tenant.inbox_threads t
          set message_seq = greatest(t.message_seq, l.message_seq),
              handled_through_seq = case when l.message_seq > t.message_seq then l.message_seq
                else greatest(t.handled_through_seq, l.handled_through_seq) end,
              ai_paused_until = case when p.later then l.ai_paused_until else t.ai_paused_until end,
              ai_paused_by = case when p.later then l.ai_paused_by else t.ai_paused_by end,
              ai_paused_reason = case when p.later then l.ai_paused_reason
                else t.ai_paused_reason end,
              last_human_reply_at = greatest(t.last_human_reply_at, l.last_human_reply_at)
         from (select l.*, l.ai_paused_until is not null as paused
                 from jsonb_to_recordset($2::text::jsonb)
                   l(conversation_id uuid, message_seq int, handled_through_seq int,
                     ai_paused_until timestamptz, ai_paused_by uuid, ai_paused_reason text,
                     last_human_reply_at timestamptz)) l
         join tenant.inbox_threads r
           on r.tenant_id = $1::uuid and r.conversation_id = l.conversation_id
        cross join lateral (
          select l.paused and (r.ai_paused_until is null or l.ai_paused_until >= r.ai_paused_until)
            as later) p
        where t.tenant_id = $1::uuid and t.conversation_id = l.conversation_id`,
      [tenantId, live.threads],
    );
  }
  if (live.aiOff && live.present.has('inbox_settings')) {
    await q(
      `update tenant.inbox_settings t set ai = jsonb_set(t.ai, '{enabled}', 'false')
        where t.tenant_id = $1::uuid and t.ai ->> 'enabled' = 'true'`,
      [tenantId],
    );
  }
}

// ---- events an earlier restore set aside ----

/**
 * The events an undo sends after all (docs/DECISIONS.md F12-9): those an earlier swap of the tenant
 * set aside after this run's restore point, and that the snapshot holds as not yet sent. A swap
 * marks them with the time of its transaction, which its entry names (`swappedAt`), so an event
 * that was sent is never among them. Asked before the lock: no such event can become unsent.
 */
export async function setAsideSince(
  live: TenantDb,
  snapshot: TenantDb,
  at: Date,
  tables: { outbox: readonly string[]; audit: string; action: string; staffTopic: string },
): Promise<string[]> {
  const found = await live.read(async (tx) => {
    const swaps = await tx.query(
      `select a.detail ->> 'swappedAt' as at from ${tables.audit} a
        where a.tenant_id = $1::uuid and a.at >= $2::timestamptz and a.action = $3
          and a.detail ? 'swappedAt'`,
      [live.tenantId, at.toISOString(), tables.action],
    );
    const times = swaps.map((r) => String(r.at));
    const ids: string[] = [];
    if (times.length === 0) return ids;
    for (const table of tables.outbox) {
      const rows = await tx.query(
        `select o.id::text as id from ${table} o
          where o.tenant_id = $1::uuid and o.processed_at = any($2::timestamptz[])
            and o.created_at <= $3::timestamptz
            and left(o.topic, length($4::text)) <> $4::text`,
        [live.tenantId, times, at.toISOString(), tables.staffTopic],
      );
      for (const row of rows) ids.push(String(row.id));
    }
    return ids;
  });
  if (found.length === 0) return [];
  return snapshot.read(async (tx) => {
    const pending: string[] = [];
    for (const table of tables.outbox) {
      const [there] = await tx.query('select to_regclass($1) is not null as present', [table]);
      if (there?.present !== true) continue;
      const rows = await tx.query(
        `select o.id::text as id from ${table} o
          where o.tenant_id = $1::uuid and o.id = any($2::uuid[]) and o.processed_at is null`,
        [snapshot.tenantId, found],
      );
      for (const row of rows) pending.push(String(row.id));
    }
    return pending;
  });
}

/** In the swap, after its own events are set aside: the events `setAsideSince` named wait again. */
export async function reopenEvents(
  q: Query,
  tenantId: string,
  ids: readonly string[],
  outbox: readonly string[],
): Promise<JsonObject> {
  if (ids.length === 0) return {};
  let reopened = 0;
  for (const table of outbox) {
    const rows = await q(
      `update ${table} o set processed_at = null
        where o.tenant_id = $1::uuid and o.id = any($2::uuid[]) and o.processed_at is not null
        returning 1 as one`,
      [tenantId, ids],
    );
    reopened += rows.length;
  }
  return reopened > 0 ? { reopened } : {};
}

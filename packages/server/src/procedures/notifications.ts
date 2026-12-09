// `notifications`: the caller's own inbox (docs/design/part-07.md 2.4, 2.9, 4.1). The request
// path has already checked the feature `notifications.inbox` (else NOT_FOUND). Every statement
// filters on the request's tenant and `user_id = <the caller>`, so an id of another user, or of
// another tenant, changes and returns nothing. Titles are built for the caller when the list is
// read, through the caller's record store (`renderMany`); a record the caller may not read gives
// a neutral title and null `typeId`, `recordId` and `link`.
import { commitChange, type SqlRunner, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { tenantContext } from '../middleware/context.ts';
import { getKind } from '../notifications/kinds.ts';
import { commitNotify } from '../notifications/notify.ts';
import { readUserSettings } from '../notifications/prefs.ts';
import { type RenderRow, renderMany } from '../notifications/render.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A language tag as `notification_users.locale` holds it. */
const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

type Tx = SqlRunner & { readonly tenantId: string };

/** Notifications in a page of `list` without `limit` (the contract's default). */
const NOTIFICATIONS_LIMIT_DEFAULT = 25;
/** The unread count stops here (the contract's `NOTIFICATIONS_UNREAD_MAX`). */
const NOTIFICATIONS_UNREAD_MAX = 100;

/** The uuids among `ids`, lower case, each once; any other text matches no row. */
const uuidsOf = (ids: readonly string[]): string[] => [
  ...new Set(ids.filter((id) => UUID.test(id)).map((id) => id.toLowerCase())),
];

/**
 * The caller's unread notifications in the inbox, counted up to 100 on
 * `notifications_unread_idx` (`me.get` and `notifications.list`).
 */
export async function unreadCount(tx: Tx, userId: string): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from (
       select 1 from tenant.notifications
       where tenant_id = $1::uuid and user_id = $2::uuid
         and read_at is null and archived_at is null and inbox
       limit ${NOTIFICATIONS_UNREAD_MAX}) x`,
    [tx.tenantId, userId],
  );
  return Number(row?.n ?? 0);
}

/** `me.get`'s `inbox` member: the caller's unread count. */
export function inboxOf(db: TenantDb, userId: string): Promise<{ unread: number }> {
  return db.read(async (tx) => ({ unread: await unreadCount(tx, userId) }));
}

/** The first language of an `Accept-Language` header, or undefined. */
function headerLocale(headers: Headers): string | undefined {
  const first = headers.get('accept-language')?.split(',')[0]?.split(';')[0]?.trim();
  return first && first !== '*' && LOCALE.test(first) ? first : undefined;
}

// ---------- the cursor: where a page ended ----------

interface Position {
  /** `created_at` to the microsecond, as UTC text. */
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
const invalidCursor = () => new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);

/** `base64url(JSON.stringify({ v: 1, f, at, id }))`: opaque to the client. */
const encodeCursor = (filter: string, p: Position): string =>
  Buffer.from(JSON.stringify({ v: 1, f: filter, at: p.at, id: p.id }), 'utf8').toString(
    'base64url',
  );

function decodeCursor(cursor: string, filter: string): Position {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw invalidCursor();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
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
    throw invalidCursor();
  }
  return { at: c.at, id: c.id };
}

type ListRow = {
  id: string;
  kind: string;
  created_at: Date;
  at: string;
  read_at: Date | null;
  actor_user_id: string | null;
  type_id: string | null;
  record_id: string | null;
  subject: unknown;
  text: unknown;
};

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

export const notifications = {
  list: impl.notifications.list.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const filter = input.filter ?? 'all';
      const limit = input.limit ?? NOTIFICATIONS_LIMIT_DEFAULT;
      const after = input.cursor !== undefined ? decodeCursor(input.cursor, filter) : null;
      const { rows, unread, locale } = await t.db.read(async (tx) => {
        const params: unknown[] = [tx.tenantId, t.user.id, limit + 1];
        const where = [
          'tenant_id = $1::uuid',
          'user_id = $2::uuid',
          'archived_at is null',
          'inbox',
        ];
        if (filter === 'unread') where.push('read_at is null');
        if (after) {
          params.push(after.at, after.id);
          where.push('(created_at, id) < ($4::timestamptz, $5::uuid)');
        }
        const found = await tx.query<ListRow>(
          `select id::text as id, kind, created_at,
                  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
                  read_at, actor_user_id::text as actor_user_id, type_id::text as type_id,
                  record_id::text as record_id, subject, text
           from tenant.notifications
           where ${where.join(' and ')}
           order by created_at desc, id desc
           limit $3`,
          params,
        );
        const settings = await readUserSettings(tx, t.user.id);
        return { rows: found, unread: await unreadCount(tx, t.user.id), locale: settings.locale };
      });
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      const nextCursor =
        rows.length > limit && last ? encodeCursor(filter, { at: last.at, id: last.id }) : null;
      const renderRows: RenderRow[] = page.map((r) => ({
        id: r.id,
        kind: r.kind,
        actorUserId: r.actor_user_id,
        typeId: r.type_id,
        recordId: r.record_id,
        subject: r.subject,
        text: r.text,
      }));
      const lang = locale ?? headerLocale(t.headers) ?? 'en';
      const rendered = await renderMany(renderRows, t.store, lang, t.tenant.id);
      const items = page.map((r, i) => {
        const text = rendered[i] as (typeof rendered)[number];
        const aboutRecord = r.type_id !== null && r.record_id !== null;
        // About a record the caller may not read: no identifier of it, no link.
        const hidden = aboutRecord && !text.hasRecord;
        const kind = getKind(r.kind);
        const link = hidden
          ? null
          : (kind?.link?.({
              id: r.id,
              kind: r.kind,
              typeId: r.type_id,
              recordId: r.record_id,
              subject: r.subject,
            }) ?? null);
        return {
          id: r.id,
          kind: r.kind,
          createdAt: iso(r.created_at) as string,
          readAt: iso(r.read_at),
          actor: text.actor,
          title: text.title,
          body: text.body,
          typeId: hidden ? null : r.type_id,
          recordId: hidden ? null : r.record_id,
          link,
        };
      });
      return { items, nextCursor, unread };
    }),
  ),

  markRead: impl.notifications.markRead.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const all = input.all === true;
      if (!all && input.ids === undefined) {
        throw new ValidationError([{ path: 'ids', code: 'required' }]);
      }
      const ids = all ? [] : uuidsOf(input.ids ?? []);
      if (!all && ids.length === 0) return { changed: 0 };
      const changedIds = await commitChange(t.db, {
        actor: t.actor,
        action: 'notification.read',
        object: { kind: 'notification', id: ids.length === 1 ? (ids[0] as string) : newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const rows = await tx.query<{ id: string }>(
            `update tenant.notifications
                set read_at = case when $3::boolean then now() else null end
              where tenant_id = $1::uuid and user_id = $2::uuid
                and (case when $3::boolean then read_at is null else read_at is not null end)
                and (case when $4::boolean then archived_at is null and inbox
                          else id = any($5::uuid[]) end)
              returning id::text as id`,
            [tx.tenantId, t.user.id, input.read, all, ids],
          );
          return rows.map((r) => r.id);
        },
        audit: (r) => ({ count: r.length }),
        events: (r) => [{ topic: 'notification.read', payload: { ids: r } }],
      });
      return { changed: changedIds.length };
    }),
  ),

  archive: impl.notifications.archive.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const ids = uuidsOf(input.ids);
      if (ids.length === 0) return { changed: 0 };
      const changedIds = await commitChange(t.db, {
        actor: t.actor,
        action: 'notification.archived',
        object: { kind: 'notification', id: ids.length === 1 ? (ids[0] as string) : newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const rows = await tx.query<{ id: string }>(
            `update tenant.notifications set archived_at = now()
              where tenant_id = $1::uuid and user_id = $2::uuid and archived_at is null
                and id = any($3::uuid[])
              returning id::text as id`,
            [tx.tenantId, t.user.id, ids],
          );
          return rows.map((r) => r.id);
        },
        audit: (r) => ({ count: r.length }),
        events: (r) => [{ topic: 'notification.archived', payload: { ids: r } }],
      });
      return { changed: changedIds.length };
    }),
  ),

  test: impl.notifications.test.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // For the caller only, as the system: the actor is never notified.
      await commitNotify(
        t.db,
        t.actor,
        { kind: 'system.test', userIds: [t.user.id], actorUserId: null },
        { features: t.features },
      );
      return { ok: true as const };
    }),
  ),
};

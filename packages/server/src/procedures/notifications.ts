// `notifications`: the caller's own inbox (docs/design/part-07.md 2.4, 2.9, 4.1). The request
// path has already checked the feature `notifications.inbox` (else NOT_FOUND). Every statement
// filters on the request's tenant and `user_id = <the caller>`, so an id of another user, or of
// another tenant, changes and returns nothing. Titles are built for the caller when the list is
// read, through the caller's record store (`renderMany`); a record the caller may not read gives
// a neutral title and null `typeId`, `recordId` and `link`.
//
// `test` is capped per user (T07AS14): it makes the platform send the caller an email and a push,
// so a member may ask for at most `TEST_NOTIFICATIONS_PER_HOUR` an hour, counted with the
// sign-in library's request counter before anything is written. `markRead` with `all` names no
// ids in its event (`{ all, read, count }`), so one call over 10,000 rows writes no list of
// 10,000 ids into one outbox payload; with `ids` (at most 100) the event lists the changed ids.
import {
  authDb,
  commitChange,
  type Json,
  type SqlRunner,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { countRequest } from '../auth/rate-limit.ts';
import { tenantContext } from '../middleware/context.ts';
import {
  type EmailChannel,
  getKind,
  type NotificationReader,
  notificationKinds,
} from '../notifications/kinds.ts';
import { commitNotify } from '../notifications/notify.ts';
import {
  CHANNEL_FEATURES,
  type ChannelSettings,
  effectiveChannels,
  readDefaults,
  readUserSettings,
  writeDefaults,
  writePrefs,
  writeUserSettings,
} from '../notifications/prefs.ts';
import { type RenderRow, renderMany } from '../notifications/render.ts';
import { hasNotificationText, notificationText } from '../notifications/text.ts';
import { vapidConfig } from '../notifications/vapid.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

registerShellEntries({
  key: 'notifications',
  place: 'menu',
  labelKey: 'notifications:menu',
  icon: 'bell',
  opens: { route: '/inbox' },
  feature: 'notifications.inbox',
  order: 90,
  number: {
    textKey: 'notifications:unread',
    count: (_ctx, known) => known.inboxUnread ?? 0,
  },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A language tag as `notification_users.locale` holds it. */
const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

type Tx = SqlRunner & { readonly tenantId: string };

/** Notifications in a page of `list` without `limit` (the contract's default). */
const NOTIFICATIONS_LIMIT_DEFAULT = 25;
/** The unread count stops here (the contract's `NOTIFICATIONS_UNREAD_MAX`). */
const NOTIFICATIONS_UNREAD_MAX = 100;

/** The most `notifications.test` calls of one user in `TEST_WINDOW_SECONDS`. */
export const TEST_NOTIFICATIONS_PER_HOUR = 5;
const TEST_WINDOW_SECONDS = 3600;

/**
 * Counts one `notifications.test` call of `userId` in `tenantId`; false when the user has used
 * up the hour's calls (the counter of `auth/rate-limit.ts`, as `countDaily` of `ai.ts` uses it).
 */
export async function countTestCall(tenantId: string, userId: string): Promise<boolean> {
  const decision = await countRequest(
    authDb(),
    'auth',
    `notifications-test:${tenantId}:${userId}`,
    {
      window: TEST_WINDOW_SECONDS,
      max: TEST_NOTIFICATIONS_PER_HOUR,
    },
  );
  return decision.allowed;
}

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

// ---------- preferences (design 2.5, 2.7) ----------

/** The kinds a tenant with `features` offers, in the order of definition. */
const offeredKinds = (features: readonly string[]) =>
  notificationKinds().filter((k) => features.includes(k.feature));

/** The label of a kind in `lang`; the key itself for a kind the catalog has no label for. */
const kindLabel = (key: string, lang: string): string =>
  hasNotificationText(`${key}.label`) ? notificationText(`${key}.label`, lang) : key;

/** True when `zone` is a time zone `Intl.DateTimeFormat` accepts. */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

interface KindWrite {
  key: string;
  inbox?: boolean | null;
  email?: EmailChannel | null;
  push?: boolean | null;
  locked?: boolean;
}

/**
 * The issues of `kinds` before anything is read: a key no offered kind has is `unknown_kind`, a
 * key named twice `duplicate`, each at `kinds.<i>`.
 */
function kindIssues(
  kinds: readonly KindWrite[],
  features: readonly string[],
): { path: string; code: string }[] {
  const offered = new Set(offeredKinds(features).map((k) => k.key));
  const seen = new Set<string>();
  const issues: { path: string; code: string }[] = [];
  kinds.forEach((k, i) => {
    if (!offered.has(k.key)) issues.push({ path: `kinds.${i}`, code: 'unknown_kind' });
    else if (seen.has(k.key)) issues.push({ path: `kinds.${i}`, code: 'duplicate' });
    seen.add(k.key);
  });
  return issues;
}

/** The `PrefWrite` rows of `kinds`: only the members the caller named. */
const writesOf = (kinds: readonly KindWrite[]) =>
  kinds.map((k) => ({
    kind: k.key,
    ...(k.inbox !== undefined ? { inbox: k.inbox } : {}),
    ...(k.email !== undefined ? { email: k.email } : {}),
    ...(k.push !== undefined ? { push: k.push } : {}),
    ...(k.locked !== undefined ? { locked: k.locked } : {}),
  }));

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
      // For this answer alone: no mail, digest or push asks for it (`notifications/kinds.ts`).
      const { db, grants, features, schema, policy } = t;
      const reader: NotificationReader = { db, grants, features, schema, policy, locale: lang };
      const details = await Promise.all(
        page.map((r) => getKind(r.kind)?.openDetail?.(r.subject, reader) ?? null),
      );
      const items = page.map((r, i) => {
        const text = rendered[i] as (typeof rendered)[number];
        const detail = details[i] ?? null;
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
          body: detail === null ? text.body : [text.body, detail].filter(Boolean).join('\n\n'),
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
        // With `all` the changed rows can be many thousands: the event counts them, names none.
        events: (r) => {
          const payload: Json = all ? { all: true, read: input.read, count: r.length } : { ids: r };
          return [{ topic: 'notification.read', payload }];
        },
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
      // Counted before anything is written: over the cap nothing is created and nothing is sent.
      if (!(await countTestCall(t.tenant.id, t.user.id))) {
        throw new ValidationError([{ path: 'test', code: 'rate_limit' }]);
      }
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

  prefsGet: impl.notifications.prefsGet.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const kinds = offeredKinds(t.features);
      const { settings, defaults, effective } = await t.db.read(async (tx) => {
        const effective = new Map<string, Awaited<ReturnType<typeof effectiveChannels>>>();
        for (const k of kinds) {
          effective.set(k.key, await effectiveChannels(tx, [t.user.id], k.key, t.features));
        }
        return {
          settings: await readUserSettings(tx, t.user.id),
          defaults: await readDefaults(tx),
          effective,
        };
      });
      const lang = settings.locale ?? 'en';
      const locked = new Set(defaults.filter((d) => d.locked).map((d) => d.kind));
      const vapid = vapidConfig();
      const pushEnabled = t.features.includes(CHANNEL_FEATURES.push) && vapid !== null;
      return {
        kinds: kinds.map((k) => {
          const own = effective.get(k.key)?.get(t.user.id) ?? k.defaults;
          return {
            key: k.key,
            label: kindLabel(k.key, lang),
            inbox: own.inbox,
            email: own.email,
            push: own.push,
            locked: locked.has(k.key),
          };
        }),
        digestHour: settings.digestHour,
        timeZone: settings.timeZone,
        emailEnabled: t.features.includes(CHANNEL_FEATURES.email),
        push: { enabled: pushEnabled, publicKey: pushEnabled ? (vapid?.publicKey ?? null) : null },
      };
    }),
  ),

  prefsSet: impl.notifications.prefsSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const kinds = input.kinds ?? [];
      const issues = kindIssues(kinds, t.features);
      if (input.timeZone !== undefined && !isTimeZone(input.timeZone)) {
        issues.push({ path: 'timeZone', code: 'invalid_time_zone' });
      }
      if (issues.length > 0) throw new ValidationError(issues);
      const keys = kinds.map((k) => k.key);
      const detail = {
        kinds: keys,
        ...(input.digestHour !== undefined ? { digestHour: input.digestHour } : {}),
        ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
      };
      await commitChange(t.db, {
        actor: t.actor,
        action: 'notification.prefs_set',
        object: { kind: 'notification_prefs', id: t.user.id },
        authorize: async () => {},
        validate: async (tx) => {
          // A kind the workspace locked is not the member's to change: the whole call is refused.
          const locked = new Set(
            (await readDefaults(tx)).filter((d) => d.locked).map((d) => d.kind),
          );
          const refused = kinds.flatMap((k, i) =>
            locked.has(k.key) ? [{ path: `kinds.${i}`, code: 'locked' }] : [],
          );
          if (refused.length > 0) throw new ValidationError(refused);
        },
        apply: async (tx) => {
          await writePrefs(tx, t.user.id, writesOf(kinds));
          if (
            input.digestHour !== undefined ||
            input.timeZone !== undefined ||
            input.locale !== undefined
          ) {
            await writeUserSettings(tx, t.user.id, {
              ...(input.digestHour !== undefined ? { digestHour: input.digestHour } : {}),
              ...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
              ...(input.locale !== undefined ? { locale: input.locale } : {}),
            });
          }
        },
        audit: () => detail,
        events: () => [{ topic: 'notification.prefs_set', payload: detail }],
      });
      return { ok: true as const };
    }),
  ),

  defaultsGet: impl.notifications.defaultsGet.handler(({ context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const { rows, locale } = await t.db.read(async (tx) => ({
        rows: await readDefaults(tx),
        locale: (await readUserSettings(tx, t.user.id)).locale,
      }));
      const byKind = new Map(rows.map((r) => [r.kind, r]));
      const lang = locale ?? 'en';
      return {
        kinds: offeredKinds(t.features).map((k) => {
          const row = byKind.get(k.key);
          const pick = <C extends keyof ChannelSettings>(c: C) => row?.[c] ?? k.defaults[c];
          return {
            key: k.key,
            label: kindLabel(k.key, lang),
            inbox: pick('inbox') as boolean,
            email: pick('email') as EmailChannel,
            push: pick('push') as boolean,
            locked: row?.locked === true,
          };
        }),
      };
    }),
  ),

  defaultsSet: impl.notifications.defaultsSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const issues = kindIssues(input.kinds, t.features);
      if (issues.length > 0) throw new ValidationError(issues);
      const keys = input.kinds.map((k) => k.key);
      await commitChange(t.db, {
        actor: t.actor,
        action: 'notification.defaults_set',
        object: { kind: 'notification_defaults', id: t.tenant.id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => writeDefaults(tx, t.user.id, writesOf(input.kinds)),
        audit: () => ({ kinds: keys }),
        events: () => [{ topic: 'notification.defaults_set', payload: { kinds: keys } }],
      });
      return { ok: true as const };
    }),
  ),
};

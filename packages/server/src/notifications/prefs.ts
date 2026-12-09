// Notification preferences (docs/design/part-07.md section 2.5): which channels a user gets for a
// kind. Kinds are code (`kinds.ts`); what users and the tenant chose are rows of
// `tenant.notification_prefs` and `tenant.notification_defaults`, and each user's digest hour,
// time zone and language a row of `tenant.notification_users`. Every function runs in the
// caller's transaction; every statement on per-user rows filters on `tenant_id` and `user_id`.
import { type SqlRunner, ValidationError } from '@erp/db';
import { type Channels, EMAIL_CHANNELS, type EmailChannel, requireKind } from './kinds.ts';
import { vapidConfig } from './vapid.ts';

type Tx = SqlRunner & { readonly tenantId: string };

/** One channel column: null means "not set" and the next level decides. */
export interface ChannelSettings {
  inbox: boolean | null;
  email: EmailChannel | null;
  push: boolean | null;
}
/** A row of `tenant.notification_prefs`. */
export interface PrefRow extends ChannelSettings {
  kind: string;
}
/** A row of `tenant.notification_defaults`. */
export interface DefaultRow extends ChannelSettings {
  kind: string;
  locked: boolean;
}
/** What a write names: a member left out keeps its value, null clears it. */
export interface PrefWrite {
  kind: string;
  inbox?: boolean | null;
  email?: EmailChannel | null;
  push?: boolean | null;
}
export interface DefaultWrite extends PrefWrite {
  locked?: boolean;
}
/** A row of `tenant.notification_users`, or its defaults when the user has none. */
export interface UserSettings {
  digestHour: number;
  timeZone: string;
  locale: string | null;
  lastDigestOn: string | null;
}

const CHANNELS = ['inbox', 'email', 'push'] as const;
type ChannelName = (typeof CHANNELS)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The feature each channel needs; push also needs the platform's VAPID keys. */
export const CHANNEL_FEATURES: Record<ChannelName, string> = {
  inbox: 'notifications.inbox',
  email: 'notifications.email',
  push: 'notifications.push',
};

const settingsOf = (row: Record<string, unknown> | undefined): ChannelSettings => ({
  inbox: (row?.inbox as boolean | null | undefined) ?? null,
  email: (row?.email as EmailChannel | null | undefined) ?? null,
  push: (row?.push as boolean | null | undefined) ?? null,
});

/**
 * The effective channels of each of `userIds` for `kind` (rule 2.5), per channel: the tenant
 * default if it is locked; else the user's row; else the tenant default; else the kind's
 * default. A null column falls through. A channel whose feature `features` lacks is off.
 */
export async function effectiveChannels(
  tx: Tx,
  userIds: readonly string[],
  kind: string,
  features: readonly string[],
): Promise<Map<string, Channels>> {
  const def = requireKind(kind);
  const ids = [...new Set(userIds)];
  const out = new Map<string, Channels>();
  if (ids.length === 0) return out;
  const [defaultRow] = await tx.query(
    `select inbox, email, push, locked from tenant.notification_defaults
     where tenant_id = $1::uuid and kind = $2`,
    [tx.tenantId, kind],
  );
  const tenantDefault = settingsOf(defaultRow);
  const locked = defaultRow?.locked === true;
  const prefRows = await tx.query(
    `select user_id::text as user_id, inbox, email, push from tenant.notification_prefs
     where tenant_id = $1::uuid and user_id = any($2::uuid[]) and kind = $3`,
    [tx.tenantId, ids, kind],
  );
  const prefs = new Map(prefRows.map((r) => [String(r.user_id), settingsOf(r)]));
  const allowed = {
    inbox: features.includes(CHANNEL_FEATURES.inbox),
    email: features.includes(CHANNEL_FEATURES.email),
    push: features.includes(CHANNEL_FEATURES.push) && vapidConfig() !== null,
  };
  for (const userId of ids) {
    const own = prefs.get(userId) ?? settingsOf(undefined);
    const pick = <C extends ChannelName>(c: C): Channels[C] =>
      ((locked ? tenantDefault[c] : null) ??
        own[c] ??
        tenantDefault[c] ??
        def.defaults[c]) as Channels[C];
    out.set(userId, {
      inbox: allowed.inbox && pick('inbox'),
      email: allowed.email ? pick('email') : 'off',
      push: allowed.push && pick('push'),
    });
  }
  return out;
}

function checkWrites(rows: readonly PrefWrite[]): void {
  const issues: { path: string; code: string }[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    try {
      requireKind(row.kind);
    } catch {
      issues.push({ path: `${i}.kind`, code: 'unknown_kind' });
    }
    if (seen.has(row.kind)) issues.push({ path: `${i}.kind`, code: 'duplicate' });
    seen.add(row.kind);
    for (const c of ['inbox', 'push'] as const) {
      const v = row[c];
      if (v !== undefined && v !== null && typeof v !== 'boolean') {
        issues.push({ path: `${i}.${c}`, code: 'invalid' });
      }
    }
    if (row.email !== undefined && row.email !== null && !EMAIL_CHANNELS.includes(row.email)) {
      issues.push({ path: `${i}.email`, code: 'invalid' });
    }
  });
  if (issues.length > 0) throw new ValidationError(issues);
}

const merged = (was: ChannelSettings, row: PrefWrite): ChannelSettings => ({
  inbox: row.inbox === undefined ? was.inbox : row.inbox,
  email: row.email === undefined ? was.email : row.email,
  push: row.push === undefined ? was.push : row.push,
});

/** The rows of `userId`, one per kind the user set something for. */
export async function readPrefs(tx: Tx, userId: string): Promise<PrefRow[]> {
  const rows = await tx.query(
    `select kind, inbox, email, push from tenant.notification_prefs
     where tenant_id = $1::uuid and user_id = $2::uuid order by kind`,
    [tx.tenantId, userId],
  );
  return rows.map((r) => ({ kind: String(r.kind), ...settingsOf(r) }));
}

/** Writes `userId`'s rows: a member left out keeps its value, null clears it. */
export async function writePrefs(
  tx: Tx,
  userId: string,
  rows: readonly PrefWrite[],
): Promise<void> {
  checkWrites(rows);
  if (rows.length === 0) return;
  const existing = await tx.query(
    `select kind, inbox, email, push from tenant.notification_prefs
     where tenant_id = $1::uuid and user_id = $2::uuid and kind = any($3::text[])`,
    [tx.tenantId, userId, rows.map((r) => r.kind)],
  );
  const was = new Map(existing.map((r) => [String(r.kind), settingsOf(r)]));
  for (const row of rows) {
    const next = merged(was.get(row.kind) ?? settingsOf(undefined), row);
    await tx.query(
      `insert into tenant.notification_prefs (tenant_id, user_id, kind, inbox, email, push, updated_at)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6, now())
       on conflict (tenant_id, user_id, kind) do update
         set inbox = excluded.inbox, email = excluded.email, push = excluded.push,
             updated_at = excluded.updated_at
       where tenant.notification_prefs.tenant_id = $1::uuid
         and tenant.notification_prefs.user_id = $2::uuid`,
      [tx.tenantId, userId, row.kind, next.inbox, next.email, next.push],
    );
  }
}

/** The tenant's default rows, one per kind it set something for. */
export async function readDefaults(tx: Tx): Promise<DefaultRow[]> {
  const rows = await tx.query(
    `select kind, inbox, email, push, locked from tenant.notification_defaults
     where tenant_id = $1::uuid order by kind`,
    [tx.tenantId],
  );
  return rows.map((r) => ({ kind: String(r.kind), ...settingsOf(r), locked: r.locked === true }));
}

/** Writes the tenant's defaults; `actorUserId` is kept as `updated_by`. */
export async function writeDefaults(
  tx: Tx,
  actorUserId: string | null,
  rows: readonly DefaultWrite[],
): Promise<void> {
  checkWrites(rows);
  const badLock = rows.findIndex((r) => r.locked !== undefined && typeof r.locked !== 'boolean');
  if (badLock >= 0) throw new ValidationError([{ path: `${badLock}.locked`, code: 'invalid' }]);
  if (rows.length === 0) return;
  const existing = await tx.query(
    `select kind, inbox, email, push, locked from tenant.notification_defaults
     where tenant_id = $1::uuid and kind = any($2::text[])`,
    [tx.tenantId, rows.map((r) => r.kind)],
  );
  const was = new Map(existing.map((r) => [String(r.kind), r]));
  for (const row of rows) {
    const old = was.get(row.kind);
    const next = merged(settingsOf(old), row);
    const locked = row.locked ?? old?.locked === true;
    await tx.query(
      `insert into tenant.notification_defaults
         (tenant_id, kind, inbox, email, push, locked, updated_at, updated_by)
       values ($1::uuid, $2, $3, $4, $5, $6, now(), $7::uuid)
       on conflict (tenant_id, kind) do update
         set inbox = excluded.inbox, email = excluded.email, push = excluded.push,
             locked = excluded.locked, updated_at = excluded.updated_at,
             updated_by = excluded.updated_by
       where tenant.notification_defaults.tenant_id = $1::uuid`,
      [tx.tenantId, row.kind, next.inbox, next.email, next.push, locked, actorUserId],
    );
  }
}

const USER_DEFAULTS: UserSettings = {
  digestHour: 7,
  timeZone: 'UTC',
  locale: null,
  lastDigestOn: null,
};

/** `userId`'s digest hour, time zone and language; the column defaults when there is no row. */
export async function readUserSettings(tx: Tx, userId: string): Promise<UserSettings> {
  const [row] = await tx.query(
    `select digest_hour, time_zone, locale, to_char(last_digest_on, 'YYYY-MM-DD') as last_digest_on
     from tenant.notification_users where tenant_id = $1::uuid and user_id = $2::uuid`,
    [tx.tenantId, userId],
  );
  if (!row) return { ...USER_DEFAULTS };
  return {
    digestHour: Number(row.digest_hour),
    timeZone: String(row.time_zone),
    locale: (row.locale as string | null) ?? null,
    lastDigestOn: (row.last_digest_on as string | null) ?? null,
  };
}

/** True when `zone` is an IANA time zone this runtime knows. */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Writes `userId`'s settings: a member left out keeps its value. */
export async function writeUserSettings(
  tx: Tx,
  userId: string,
  settings: { digestHour?: number; timeZone?: string; locale?: string | null },
): Promise<void> {
  const issues: { path: string; code: string }[] = [];
  const { digestHour, timeZone, locale } = settings;
  if (!UUID.test(userId)) issues.push({ path: 'userId', code: 'invalid' });
  if (
    digestHour !== undefined &&
    (!Number.isInteger(digestHour) || digestHour < 0 || digestHour > 23)
  ) {
    issues.push({ path: 'digestHour', code: 'invalid' });
  }
  if (
    timeZone !== undefined &&
    (typeof timeZone !== 'string' || timeZone.length > 64 || !isTimeZone(timeZone))
  ) {
    issues.push({ path: 'timeZone', code: 'invalid' });
  }
  if (
    locale !== undefined &&
    locale !== null &&
    (typeof locale !== 'string' || locale.length > 35 || !LOCALE.test(locale))
  ) {
    issues.push({ path: 'locale', code: 'invalid' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  const was = await readUserSettings(tx, userId);
  await tx.query(
    `insert into tenant.notification_users (tenant_id, user_id, digest_hour, time_zone, locale)
     values ($1::uuid, $2::uuid, $3, $4, $5)
     on conflict (tenant_id, user_id) do update
       set digest_hour = excluded.digest_hour, time_zone = excluded.time_zone,
           locale = excluded.locale
     where tenant.notification_users.tenant_id = $1::uuid
       and tenant.notification_users.user_id = $2::uuid`,
    [
      tx.tenantId,
      userId,
      digestHour ?? was.digestHour,
      timeZone ?? was.timeZone,
      locale === undefined ? was.locale : locale,
    ],
  );
}

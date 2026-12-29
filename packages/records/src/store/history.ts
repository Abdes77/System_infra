// The history of records (docs/contracts/records.md §6.13, permissions.md §3.4, §3.9; design
// part 03, D3 and D4). Every create, update and remove of the store writes one row of
// `tenant.record_versions` inside its own `commitChange` (`writeVersion`); `history` reads them
// back through the read rule and the field modes of the reader at the time of reading:
//
// - the record must be one `get` finds for the reader now, otherwise `NotFoundError`;
// - each entry's `changes` keeps only the fields the reader may see now that are still fields of
//   the type (the filter `readAccessOrNull(...).values` applies to a row);
// - an update entry with nothing left is left out before paging: it does not count against
//   `limit`, and no count, cursor or empty page tells that it existed;
// - the staff id of a write never leaves the database, only whether there was one.
//
// A type whose table is registered `history: false` (`writtenOnce`, model/typed-tables.ts) keeps
// none: its rows are written once and never changed. `afterSave`, `afterSaveMany` and `afterRemove`
// write no version of such a type and `history` returns no entry. The readers of one version below
// (`changedSince`, `commandIdOf`, `versionActorOf`) hence find no row of such a record. What
// follows: a save is never merged (there is none), and no workflow is started by such a record,
// because its trigger runs as the person `versionActorOf` names.
import {
  AUDIT_LOG_SOURCE,
  type JsonObject,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  type FieldChanges,
  HISTORY_LIMIT_DEFAULT,
  HISTORY_LIMIT_MAX,
  type HistoryCause,
  type HistoryEntry,
  type HistoryOptions,
  type HistoryPage,
  NotFoundError,
  type RecordTypeDef,
  type Values,
} from '../contract.ts';
import { TYPED_TABLES, writtenOnce } from '../model/typed-tables.ts';
import { invalidCursor } from './cursor.ts';
import {
  IDENT,
  type ReadAccess,
  readAccessOrNull,
  readSettings,
  type StoreContext,
  tableOf,
  typeOf,
  UUID,
} from './get.ts';

/** One version of a record as the store writes it; the optional members are `null` when absent. */
export interface VersionRow {
  typeId: string;
  recordId: string;
  /** The record's version after the write. */
  version: number;
  action: HistoryEntry['action'];
  /** The `changes` of the write's audit row (records.md §6.12). */
  changes: FieldChanges;
  /** Set when a save was merged: the `expectedVersion` it came with. */
  baseVersion?: number | null;
  /** Set for system writes. */
  cause?: HistoryCause | null;
  actorUserId?: string | null;
  actorStaffId?: string | null;
  /** The `commandId` of the save, if any. */
  commandId?: string | null;
}

/** Inserts the history row of one write, in the write's own transaction (design D3). */
export async function writeVersion(tx: TenantWriteTx, row: VersionRow): Promise<void> {
  await tx.query(
    `insert into tenant.record_versions
       (tenant_id, type_id, record_id, version, action, changes, base_version, cause,
        actor_user_id, actor_staff_id, command_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4::int, $5::text, $6::jsonb, $7::int, $8::jsonb,
             $9::uuid, $10::uuid, $11::uuid)`,
    [
      tx.tenantId,
      row.typeId,
      row.recordId,
      row.version,
      row.action,
      JSON.stringify(row.changes),
      row.baseVersion ?? null,
      row.cause ? JSON.stringify(row.cause) : null,
      row.actorUserId ?? null,
      row.actorStaffId ?? null,
      row.commandId ?? null,
    ],
  );
}

/** The tables without history of the registry, as they stand in SQL text. */
function tablesWithoutHistory(): string[] {
  return TYPED_TABLES.filter((t) => t.history === false).map(({ table }) => {
    if (!IDENT.test(table)) throw new Error(`${table} is no valid table name`);
    return `tenant."${table}"`;
  });
}

/** `writeVersion` for the rows of one write of several records, in one statement. */
export async function writeVersions(tx: TenantWriteTx, rows: readonly VersionRow[]): Promise<void> {
  const sent = rows.map((row) => ({
    type_id: row.typeId,
    record_id: row.recordId,
    version: row.version,
    action: row.action,
    changes: row.changes,
    base_version: row.baseVersion ?? null,
    cause: row.cause ?? null,
    actor_user_id: row.actorUserId ?? null,
    actor_staff_id: row.actorStaffId ?? null,
    command_id: row.commandId ?? null,
  }));
  await tx.query(
    `insert into tenant.record_versions
       (tenant_id, type_id, record_id, version, action, changes, base_version, cause,
        actor_user_id, actor_staff_id, command_id)
     select $1::uuid, e.type_id, e.record_id, e.version, e.action, e.changes, e.base_version,
            e.cause, e.actor_user_id, e.actor_staff_id, e.command_id
       from jsonb_to_recordset($2::jsonb) as e(type_id uuid, record_id uuid, version int,
              action text, changes jsonb, base_version int, cause jsonb, actor_user_id uuid,
              actor_staff_id uuid, command_id uuid)`,
    [tx.tenantId, JSON.stringify(sent)],
  );
}

/** The last delete row of a record, whole, as `carryDeletes` takes it. */
export interface DeleteRow {
  recordId: string;
  row: JsonObject;
}

/** Inside a tenant transaction: the last delete row of each record (`typeIds` and `ids` in step). */
export async function lastDeletes(
  tx: SqlRunner & { readonly tenantId: string },
  typeIds: readonly string[],
  ids: readonly string[],
): Promise<DeleteRow[]> {
  if (ids.length === 0) return [];
  const rows = await tx.query<{ id: string; row: JsonObject }>(
    `select r.id::text as id, d.row
       from unnest($2::uuid[], $3::uuid[]) as r(type_id, id)
       join lateral (
         select to_jsonb(v) as row from tenant.record_versions v
          where v.tenant_id = $1::uuid and v.type_id = r.type_id and v.record_id = r.id
            and v.action = 'delete'
          order by v.version desc limit 1) d on true`,
    [tx.tenantId, [...typeIds], [...ids]],
  );
  return rows.map((r) => ({ recordId: r.id, row: r.row }));
}

/**
 * Writes delete rows of `lastDeletes` as they were, for a tenant restore that replaced the history
 * and keeps the records deleted (docs/DECISIONS.md F12-23). A row that is there already stays.
 */
export async function carryDeletes(
  tx: SqlRunner & { readonly tenantId: string },
  rows: readonly JsonObject[],
): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(
    `insert into tenant.record_versions
     select v.* from jsonb_populate_recordset(null::tenant.record_versions, $2::text::jsonb) v
      where v.tenant_id = $1::uuid and v.action = 'delete'
     on conflict do nothing`,
    [tx.tenantId, JSON.stringify(rows)],
  );
}

/**
 * Inside a tenant transaction: the ids of `typeIds` under which somebody other than `userId` ever
 * wrote a record, deleted ones too (every write leaves its history row, records.md §6.13, and no
 * row is ever removed); a write without a user counts as somebody else's. Each once, sorted. It
 * reads by the primary key and answers no value and no record id. The tables registered `history:
 * false` leave no history row, so they are asked themselves: a row is written once, by the user in
 * `created_by`. Which of the types are on them is not known here; a type has rows in its own table
 * only, so each of these tables is asked for every id.
 */
export async function typesWrittenByOthers(
  tx: SqlRunner & { readonly tenantId: string },
  typeIds: readonly string[],
  userId: string,
): Promise<string[]> {
  if (typeIds.length === 0) return [];
  const written = tablesWithoutHistory().map(
    (table) => `
         or exists (select 1 from ${table} r
                     where r.tenant_id = $1::uuid and r.type_id = t.id
                       and r.created_by is distinct from $3::uuid)`,
  );
  const rows = await tx.query(
    `select t.id::text as id from unnest($2::text[]::uuid[]) as t(id)
      where exists (select 1 from tenant.record_versions v
                     where v.tenant_id = $1::uuid and v.type_id = t.id
                       and v.actor_user_id is distinct from $3::uuid)${written.join('')}`,
    [tx.tenantId, typeIds, userId],
  );
  return [...new Set(rows.map((r) => String(r.id)))].sort();
}

/** The history row of a write the store's caller made: the actor of the store, nothing optional. */
export function callerVersion(
  ctx: StoreContext,
  type: RecordTypeDef,
  id: string,
  version: number,
  action: HistoryEntry['action'],
  changes: FieldChanges,
): VersionRow {
  return {
    typeId: type.id,
    recordId: id,
    version,
    action,
    changes,
    actorUserId: ctx.actor.userId,
    actorStaffId: ctx.actor.staffId,
  };
}

/**
 * The field ids named in the `changes` of the versions `fromVersion + 1` to `toVersion` of a
 * record, and the number of history rows found for that range (a caller compares it with
 * `toVersion - fromVersion` to know whether the history is complete; a type without history has
 * none, so its answer never is).
 */
export async function changedSince(
  tx: SqlRunner,
  type: RecordTypeDef,
  id: string,
  fromVersion: number,
  toVersion: number,
): Promise<{ fields: Set<string>; rows: number }> {
  const rows = await tx.query<{ changes: Record<string, unknown> | null }>(
    `select changes from tenant.record_versions
     where type_id = $1::uuid and record_id = $2::uuid and version > $3::int and version <= $4::int`,
    [type.id, id, fromVersion, toVersion],
  );
  const fields = new Set<string>();
  for (const r of rows) for (const field of Object.keys(r.changes ?? {})) fields.add(field);
  return { fields, rows: rows.length };
}

// ---------- one version, without its values ----------

/** The version a history row may have (a stored `int`). */
const isVersion = (version: unknown): version is number =>
  typeof version === 'number' &&
  Number.isInteger(version) &&
  version >= 1 &&
  version <= 2_147_483_647;

/**
 * The `commandId` of the save that wrote version `version` of the record (docs/design/part-08.md
 * 2.33, 4.5): one read of `tenant.record_versions` by its primary key, no value of the record.
 * Null when the save came without one, and when the tenant of `db` has no such version (a record
 * of a type without history never has one).
 */
export async function commandIdOf(
  db: TenantDb,
  typeId: string,
  recordId: string,
  version: number,
): Promise<string | null> {
  if (!UUID.test(typeId) || !UUID.test(recordId) || !isVersion(version)) return null;
  return db.read(async (tx) => {
    const [row] = await tx.query<{ command_id: string | null }>(
      `select command_id::text as command_id from tenant.record_versions
       where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
         and version = $4::int`,
      [tx.tenantId, typeId, recordId, version],
    );
    return row?.command_id ?? null;
  });
}

/** A save looked for in the history: the command it came with, its record and who sent it. */
export interface CommandWrite {
  commandId: string;
  typeId: string;
  recordId: string;
  userId: string;
}

/**
 * The version each of `writes` gave its record, by command id: the first version of that record
 * that carries the command id and has the user as its actor (docs/design/part-13.md 4.5). A write
 * that was not made, or was made by someone else, is not in it. One statement, on the primary key of
 * `tenant.record_versions`; no value of a record. Unlike the command log, the history is not swept.
 */
export async function versionOfCommand(
  tx: SqlRunner & { readonly tenantId: string },
  writes: readonly CommandWrite[],
): Promise<Map<string, number>> {
  const asked = writes.filter((w) =>
    [w.commandId, w.typeId, w.recordId, w.userId].every((id) => UUID.test(id)),
  );
  if (asked.length === 0) return new Map();
  const rows = await tx.query<{ command_id: string; version: number }>(
    `select v.command_id::text as command_id, min(v.version) as version
       from jsonb_to_recordset($2::jsonb)
              as w("commandId" uuid, "typeId" uuid, "recordId" uuid, "userId" uuid)
       join tenant.record_versions v
         on v.tenant_id = $1::uuid and v.type_id = w."typeId" and v.record_id = w."recordId"
        and v.command_id = w."commandId" and v.actor_user_id = w."userId"
      group by v.command_id`,
    [tx.tenantId, JSON.stringify(asked)],
  );
  return new Map(rows.map((r) => [r.command_id, Number(r.version)]));
}

/**
 * Who wrote version `version` of the record: the user id of the write (null for a system or a
 * staff write) and the staff id of it (set for a staff write, and beside the user for a write of
 * a support session), or null when the tenant of `db` has no such version. One read of
 * `tenant.record_versions` by its primary key, no value of the record (the person a record
 * trigger's run acts as, design part 08 2.35). So null for every record of a type without history:
 * a workflow is not started by one.
 */
export async function versionActorOf(
  db: TenantDb,
  typeId: string,
  recordId: string,
  version: number,
): Promise<{ userId: string | null; staffId: string | null } | null> {
  if (!UUID.test(typeId) || !UUID.test(recordId) || !isVersion(version)) return null;
  return db.read(async (tx) => {
    const [row] = await tx.query<{ actor_user_id: string | null; actor_staff_id: string | null }>(
      `select actor_user_id::text as actor_user_id, actor_staff_id::text as actor_staff_id
         from tenant.record_versions
       where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
         and version = $4::int`,
      [tx.tenantId, typeId, recordId, version],
    );
    return row ? { userId: row.actor_user_id ?? null, staffId: row.actor_staff_id ?? null } : null;
  });
}

// ---------- reading ----------

/** History rows read per statement; entries left out are skipped and the next rows read. */
const BATCH = 200;
const VERSION_MAX = 2_147_483_647;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const CURSOR_MEMBERS = ['b', 'r', 't', 'v'];

/** `base64url(JSON.stringify({ v: 1, t, r, b }))`: type, record and the lowest version returned. */
function encodeHistoryCursor(typeId: string, recordId: string, before: number): string {
  return Buffer.from(JSON.stringify({ v: 1, t: typeId, r: recordId, b: before }), 'utf8').toString(
    'base64url',
  );
}

/** The version a cursor of this record's history ends at; `invalid_cursor` otherwise. */
function decodeHistoryCursor(cursor: unknown, typeId: string, recordId: string): number {
  if (typeof cursor !== 'string' || !BASE64URL.test(cursor)) throw invalidCursor();
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw invalidCursor();
  const c = data as Record<string, unknown>;
  const ok =
    Object.keys(c).sort().join() === CURSOR_MEMBERS.join() &&
    c.v === 1 &&
    c.t === typeId &&
    c.r === recordId &&
    typeof c.b === 'number' &&
    Number.isInteger(c.b) &&
    c.b >= 1 &&
    c.b <= VERSION_MAX;
  if (!ok) throw invalidCursor();
  return c.b as number;
}

/** `limit` of a history page: an integer from 1 to 100, 25 when absent. */
function limitOf(limit: unknown): number {
  if (limit === undefined) return HISTORY_LIMIT_DEFAULT;
  if (
    typeof limit === 'number' &&
    Number.isInteger(limit) &&
    limit >= 1 &&
    limit <= HISTORY_LIMIT_MAX
  ) {
    return limit;
  }
  throw new ValidationError([{ path: 'limit', code: 'out_of_range' }]);
}

interface VersionRaw {
  version: number;
  action: HistoryEntry['action'];
  changes: Record<string, unknown> | null;
  cause: unknown;
  actor_user_id: string | null;
  staff: boolean;
  at: string;
}

/** The members of a stored cause that an entry carries. */
function causeOf(raw: unknown): HistoryCause | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const c = raw as Record<string, unknown>;
  if (c.kind !== 'link' && c.kind !== 'number') return undefined;
  const cause: HistoryCause = { kind: c.kind };
  if (typeof c.typeId === 'string') cause.typeId = c.typeId;
  if (typeof c.recordId === 'string') cause.recordId = c.recordId;
  return cause;
}

/**
 * A stored version as the reader may see it now, or null when it is an update of which nothing
 * is left: its `changes` pass the same filter as the `values` of a row (permissions.md §3.4).
 */
function entryOf(raw: VersionRaw, read: ReadAccess): HistoryEntry | null {
  const changes = read.values((raw.changes ?? {}) as Values) as unknown as FieldChanges;
  if (raw.action === 'update' && Object.keys(changes).length === 0) return null;
  const staff = raw.staff === true;
  const entry: HistoryEntry = {
    version: Number(raw.version),
    at: raw.at,
    action: raw.action,
    actor: { userId: raw.actor_user_id, staff, system: raw.actor_user_id === null && !staff },
    changes,
  };
  const cause = causeOf(raw.cause);
  if (cause) entry.cause = cause;
  return entry;
}

/**
 * records.md §6.13: the readable history of a record, newest first. A type whose table is
 * registered `history: false` has no entry, after the same checks of the record and the options.
 */
export async function history(
  ctx: StoreContext,
  typeId: string,
  id: string,
  options: HistoryOptions = {},
): Promise<HistoryPage> {
  const type = typeOf(ctx, typeId);
  // A record the reader may not read now has no history for them, on an unreadable type too.
  const read = readAccessOrNull(ctx, type);
  if (!read || typeof id !== 'string' || !UUID.test(id))
    throw new NotFoundError('record not found');
  return ctx.db.read(async (tx) => {
    await readSettings(tx);
    const params: unknown[] = [type.id, id];
    const where = [
      'r.type_id = $1::uuid',
      'r.id = $2::uuid',
      'r.deleted_at is null',
      ...read.conditions(params),
    ];
    const found = await tx.query(
      `select 1 from ${tableOf(type)} r where ${where.join(' and ')}`,
      params,
    );
    if (found.length === 0) throw new NotFoundError('record not found');

    const opts = options ?? {};
    const limit = limitOf(opts.limit);
    let before =
      opts.cursor === undefined ? VERSION_MAX + 1 : decodeHistoryCursor(opts.cursor, type.id, id);
    if (writtenOnce(type)) return { entries: [] };
    const entries: HistoryEntry[] = [];
    let more = false;
    for (;;) {
      const rows = await tx.query<VersionRaw & Record<string, unknown>>(
        `select v.version, v.action, v.changes, v.cause, v.actor_user_id::text as actor_user_id,
                (v.actor_staff_id is not null) as staff,
                to_char(v.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
         from tenant.record_versions v
         where v.type_id = $1::uuid and v.record_id = $2::uuid and v.version < $3::bigint
         order by v.version desc
         limit ${BATCH}`,
        [type.id, id, before],
      );
      for (const raw of rows) {
        const entry = entryOf(raw, read);
        if (!entry) continue;
        // One more visible entry than the page holds: only then is there a next page.
        if (entries.length === limit) {
          more = true;
          break;
        }
        entries.push(entry);
      }
      const last = rows[rows.length - 1];
      if (more || rows.length < BATCH || !last) break;
      before = Number(last.version);
    }
    const lowest = entries[entries.length - 1];
    return more && lowest
      ? { entries, nextCursor: encodeHistoryCursor(type.id, id, lowest.version) }
      : { entries };
  });
}

// ---------- the history of records written before it existed (online step 0300) ----------

/** What one call of `backfillVersionsFromAudit` read and wrote. */
export interface AuditBackfillPage {
  /** The id of the last audit row the call read; null when it read none. */
  lastAuditId: string | null;
  /** The record audit rows the call read (at most `limit`). */
  read: number;
  /** The history rows it inserted; a version that already has a row is left as it is. */
  written: number;
}

/** The record actions of the store whose audit rows become history rows (`record.` is cut off). */
const AUDIT_ACTIONS = "('record.create', 'record.update', 'record.delete')";

/**
 * Turns up to `limit` audit rows of records of the tenant of `tx` into history rows, in one
 * statement (docs/design/part-03.md 3.2): the rows with `object_kind = 'record'` and an action of
 * `AUDIT_ACTIONS`, ordered by `id`, after `afterAuditId` (from the first when null). Each becomes
 * `type_id = detail->>'typeId'`, `record_id = object_id`, `version = detail->>'version'`,
 * `changes = detail->'changes'`, the actor ids and `at` of the audit row and the action without
 * its prefix; `on conflict do nothing`, so a version the store wrote itself keeps its row (with
 * its `cause`, `base_version` and `command_id`) and a repeated page changes nothing. An audit row
 * whose detail does not name a type, a record id and a version is read and skipped. The audit log
 * is read only by a role that may (the migrator of the online step); the app roles cannot.
 */
export async function backfillVersionsFromAudit(
  tx: TenantWriteTx,
  options: { afterAuditId: string | null; limit: number },
): Promise<AuditBackfillPage> {
  const { afterAuditId, limit } = options;
  if (afterAuditId !== null && !UUID.test(afterAuditId)) {
    throw new TypeError('backfillVersionsFromAudit: afterAuditId must be a UUID or null');
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('backfillVersionsFromAudit: limit must be a positive integer');
  }
  const uuid = `'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`;
  const [row] = await tx.query<{ last_id: string | null; read: string; written: string }>(
    `with page as (
       select a.id, a.at, a.actor_user_id, a.actor_staff_id, a.action, a.object_id, a.detail
       from ${AUDIT_LOG_SOURCE} a
       where a.tenant_id = $1::uuid and a.object_kind = 'record'
         and a.action in ${AUDIT_ACTIONS}
         and ($2::uuid is null or a.id > $2::uuid)
       order by a.id
       limit $3::int
     ), usable as (
       select p.* from page p
       where p.object_id ~ ${uuid}
         and coalesce(p.detail->>'typeId', '') ~ ${uuid}
         and coalesce(p.detail->>'version', '') ~ '^[1-9][0-9]{0,8}$'
         and coalesce(jsonb_typeof(p.detail->'changes'), 'object') = 'object'
     ), written as (
       insert into tenant.record_versions
         (tenant_id, type_id, record_id, version, action, changes, actor_user_id, actor_staff_id, at)
       select $1::uuid, (u.detail->>'typeId')::uuid, u.object_id::uuid, (u.detail->>'version')::int,
              substr(u.action, 8), coalesce(u.detail->'changes', '{}'::jsonb),
              u.actor_user_id, u.actor_staff_id, u.at
       from usable u
       order by u.id
       on conflict do nothing
       returning 1
     )
     select (select p.id::text from page p order by p.id desc limit 1) as last_id,
            (select count(*) from page)::text as read,
            (select count(*) from written)::text as written`,
    [tx.tenantId, afterAuditId, limit],
  );
  return {
    lastAuditId: row?.last_id ?? null,
    read: Number(row?.read ?? 0),
    written: Number(row?.written ?? 0),
  };
}

/** True when the tenant of `tx` has a record audit row after `afterAuditId` (from the first when null). */
export async function hasAuditAfter(
  tx: TenantReadTx,
  afterAuditId: string | null,
): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from ${AUDIT_LOG_SOURCE} a
     where a.tenant_id = $1::uuid and a.object_kind = 'record' and a.action in ${AUDIT_ACTIONS}
       and ($2::uuid is null or a.id > $2::uuid)
     limit 1`,
    [tx.tenantId, afterAuditId],
  );
  return rows.length > 0;
}

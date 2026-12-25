// The counting phase of a tenant restore (docs/design/part-38.md §2.6, §2.9, §2.11, §3.3, §4.2;
// TRST1S05b): what a run would do, before anything changes. It fills the run's report:
// - `tables`: per `restore`, `guard` and `counter` table of the manifest, the tenant's rows by
//   primary key: only live (`removed`), only in the snapshot (`added`), in both (`kept`), found by
//   merging the sorted keys of live and snapshot page by page; `absentAtPoint` when the snapshot
//   has no such table;
// - `records`: per type id of the record table of the tenant's layout (design part-02 2.15:
//   `records_v2` once `split`, else `records`), the same counts. Each page of a record table reads
//   the layout live and in the snapshot again and refuses the run as the check phase would
//   (`records_copying`, `changed_since:storage_state`) when they no longer agree, so a layout
//   that changes after the check never gives a report counted per type in two tables;
// - `keepLive`: the live row count of every `keep` table;
// - `outbox`: the unprocessed events made after the restore point (point.ts) that the swap sets
//   aside (topic not `job.staff.*`): `setAside`, `byTopic`, up to 10,000 `ids`;
// - `access.tenantRolesChanged`: user ids whose rows of `user_roles`, `user_group_members` or
//   `user_org_units` differ; `access.roleDefinitionsChanged`: the roles the restore gives back
//   otherwise than they are now, with the API keys and portal users bound to each (roles.ts); and the lists of the sign-in plan (access.ts, TRST1S07):
//   `membersRemoved`, `membersNotRestored` (`membersGone`: those no option gives back),
//   `membersRestored`, `rolesLowered`, `rolesRaised`, `rolesKeptLive`, `invitationsRemoved` (ids) and `sessionsEnded`, nothing written;
// - `objects`: `stat` of every restored, not deleted `file_objects` row of the snapshot (`missing`,
//   up to 1,000 `missingIds`), and the live rows not in the snapshot (`newerKept`, up to 1,000
//   `newerIds`); `checked: false` when no object store is configured. Nothing is written to or
//   removed from the store;
// - `schema`: migrations and online steps live but not in the snapshot, in both databases.
// Counts and ids only, never a value of a record. Everything is read only: live through
// `getTenantDb(tenantId, 'admin')` and the admin platform role, the snapshot through its
// read-only handles.
//
// A step reads at most `countPageKeys` keys (500), crossing table ends, then saves its position in
// `phase_cursor` with the report (which renews the lease); a stop resumes at the saved page.
import {
  authDb,
  getTenantDb,
  type Json,
  type JsonObject,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  type Row,
  type SqlRunner,
  type TenantDb,
} from '@erp/db';
import type { ObjectStore } from '@erp/server/adapters';
import { accessLists, accessPlan } from './access.ts';
import type { PhaseContext, RestorePhase } from './engine.ts';
import { RestoreRefusal } from './errors.ts';
import { afterPoint, eventsAtPoint } from './point.ts';
import { layoutRefusals, recordLayoutOf } from './replay.ts';
import { accessToReview, roleDefinitionsChanged } from './roles.ts';

/** Keys per page of the counting phase. */
export const COUNT_PAGE_KEYS = 500;
/** At most this many outbox ids in the report. */
export const OUTBOX_IDS_MAX = 10_000;
/** At most this many file ids in each list of `objects`. */
export const OBJECT_IDS_MAX = 1_000;
/** Object `stat` calls at once. */
const STAT_CONCURRENCY = 8;
/** The tables whose rows name a user's access in the tenant. */
export const ACCESS_TABLES: readonly string[] = [
  'user_roles',
  'user_group_members',
  'user_org_units',
];
const COUNTED = new Set(['restore', 'guard', 'counter']);
const TABLE = /^[a-z_][a-z0-9_]{0,62}$/;
const SCHEMA = /^[a-z_][a-z0-9_]{0,62}$/;
const MISSING_RELATION = new Set(['42P01', '3F000']);

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;
type Step = 'tables' | 'keep' | 'outbox' | 'access' | 'objects' | 'schema' | 'done';

interface Cursor {
  step: Step;
  /** `tables`: the table being counted. */
  table?: string;
  /** `tables`, `objects`: the last key counted (text of each key column); null at the start. */
  after?: string[] | null;
}

interface StepResult {
  used: number;
  cursor: Cursor;
}

// ---- reading ----

/** One read-only transaction on a tenant database, times in UTC. */
async function onDb<T>(db: TenantDb, fn: (q: Query) => Promise<T>): Promise<T> {
  return db.read(async (tx) => {
    await tx.query(`select set_config('TimeZone', 'UTC', true)`);
    return fn((text, params) => tx.query(text, params ?? []));
  });
}

const live = (ctx: PhaseContext) => getTenantDb(ctx.run.tenantId, 'admin');

/** The tables of the record layout (design part-02 2.15) whose rows are counted per type. */
const RECORD_TABLES: ReadonlySet<string> = new Set(['records', 'records_v2']);

/**
 * The record table whose rows are counted per type: the one of the tenant's layout, which must be
 * the same live and in the snapshot (as the check phase found it); a refusal of the check phase's
 * layout guard otherwise. Read again for every page of a record table, as the layout can change
 * after the check (the copy engine's begin or flip).
 */
async function typedTable(ctx: PhaseContext): Promise<'records' | 'records_v2'> {
  const now = await recordLayoutOf(live(ctx));
  const then = await recordLayoutOf(await ctx.snapshotTenant());
  const refusals = layoutRefusals(now, then);
  if (refusals.length > 0) throw new RestoreRefusal(refusals[0] as string);
  return now === 'split' ? 'records_v2' : 'records';
}

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

function tableName(table: string): string {
  if (!TABLE.test(table)) throw new TypeError(`restore count: "${table}" is not a table name`);
  return `tenant.${ident(table)}`;
}

/** How a key column is ordered and compared: as the database orders it, text by bytes. */
type KeyKind = 'uuid' | 'int' | 'text' | 'other';
interface KeyColumn {
  name: string;
  kind: KeyKind;
}

function kindOf(type: string): KeyKind {
  if (type === 'uuid') return 'uuid';
  if (type === 'smallint' || type === 'integer' || type === 'bigint') return 'int';
  if (type === 'text' || type === 'character varying') return 'text';
  return 'other';
}

/** The key columns of `tenant.<table>` after `tenant_id`, or null when the table is not there. */
async function keyColumns(q: Query, table: string): Promise<KeyColumn[] | null> {
  const rows = await q(
    `select c.oid is not null as present, a.attname::text as name,
            pg_catalog.format_type(a.atttypid, null) as type
       from (select to_regclass(format('tenant.%I', $1::text)) as oid) c
       left join pg_catalog.pg_index i on i.indrelid = c.oid and i.indisprimary
       left join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord) on true
       left join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
      order by k.ord`,
    [table],
  );
  if (rows.length === 0 || rows[0]?.present !== true) return null;
  const columns = rows.filter((r) => typeof r.name === 'string');
  if (columns.length === 0) throw new Error(`restore count: tenant.${table} has no primary key`);
  return columns
    .filter((r) => r.name !== 'tenant_id')
    .map((r) => ({ name: String(r.name), kind: kindOf(String(r.type)) }));
}

/** The column names of `tenant.<table>` in order, or null when the table is not there. */
async function columnsOf(q: Query, table: string): Promise<string[] | null> {
  const rows = await q(
    `select a.attname::text as name, c.oid is not null as present
       from (select to_regclass(format('tenant.%I', $1::text)) as oid) c
       left join pg_catalog.pg_attribute a
         on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [table],
  );
  if (rows.length === 0 || rows[0]?.present !== true) return null;
  return rows.filter((r) => typeof r.name === 'string').map((r) => String(r.name));
}

const orderExpr = (c: KeyColumn): string =>
  c.kind === 'uuid' || c.kind === 'int'
    ? `t.${ident(c.name)}`
    : c.kind === 'text'
      ? `t.${ident(c.name)} collate "C"`
      : `(t.${ident(c.name)})::text collate "C"`;

const paramExpr = (c: KeyColumn, n: number): string =>
  c.kind === 'uuid'
    ? `$${n}::uuid`
    : c.kind === 'int'
      ? `$${n}::bigint`
      : `$${n}::text collate "C"`;

/** Orders two keys as the database's `order by` of `orderExpr` does. */
function compareKeys(a: readonly string[], b: readonly string[], columns: KeyColumn[]): number {
  for (let i = 0; i < columns.length; i++) {
    const x = a[i] as string;
    const y = b[i] as string;
    let c: number;
    if (columns[i]?.kind === 'int') {
      const bx = BigInt(x);
      const by = BigInt(y);
      c = bx < by ? -1 : bx > by ? 1 : 0;
    } else {
      c = Buffer.compare(Buffer.from(x, 'utf8'), Buffer.from(y, 'utf8'));
    }
    if (c !== 0) return c;
  }
  return 0;
}

interface Item {
  key: string[];
  /** The type id of a `records` row. */
  extra: string | null;
}

/** Up to `limit` keys of the tenant's rows after `after`, in key order; null when no table. */
async function keyPage(
  q: Query,
  table: string,
  tenantId: string,
  after: string[] | null,
  limit: number,
  extra: string | null,
): Promise<{ columns: KeyColumn[]; items: Item[] } | null> {
  const columns = await keyColumns(q, table);
  if (columns === null) return null;
  const withExtra = extra !== null && ((await columnsOf(q, table)) ?? []).includes(extra);
  const select = columns.map((c, i) => `(t.${ident(c.name)})::text as k${i}`);
  if (withExtra) select.push(`(t.${ident(extra as string)})::text as x`);
  select.push('1 as one');
  const params: unknown[] = [tenantId];
  let where = 't.tenant_id = $1::uuid';
  if (after !== null && columns.length > 0) {
    where += ` and (${columns.map(orderExpr).join(', ')}) > (${columns
      .map((c, i) => paramExpr(c, i + 2))
      .join(', ')})`;
    params.push(...after);
  }
  const order = columns.length > 0 ? `order by ${columns.map(orderExpr).join(', ')}` : '';
  const rows = await q(
    `select ${select.join(', ')} from ${tableName(table)} t where ${where} ${order} limit ${limit}`,
    params,
  );
  return {
    columns,
    items: rows.map((r) => ({
      key: columns.map((_, i) => String(r[`k${i}`])),
      extra: withExtra && r.x !== null && r.x !== undefined ? String(r.x) : null,
    })),
  };
}

// ---- the report ----

const asObject = (value: Json | undefined): JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
const num = (value: Json | undefined): number => (typeof value === 'number' ? value : 0);
const strings = (value: Json | undefined): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** The parts of the report the counting phase fills, empty. */
function emptyCount(): JsonObject {
  return {
    tables: {},
    records: {},
    keepLive: {},
    outbox: { setAside: 0, byTopic: {}, ids: [] },
    access: { tenantRolesChanged: [], roleDefinitionsChanged: [] },
    objects: { checked: false, missing: 0, missingIds: [], newerKept: 0, newerIds: [] },
    schema: { migrationsSince: [], onlineStepsSince: [] },
  };
}

/** Changes one part of the run's report (saved with the next save). */
function setPart(ctx: PhaseContext, part: string, value: JsonObject): void {
  ctx.run.report = { ...ctx.run.report, [part]: value };
}

const part = (ctx: PhaseContext, name: string): JsonObject => asObject(ctx.run.report[name]);

function readCursor(value: JsonObject): Cursor | null {
  const steps: Step[] = ['tables', 'keep', 'outbox', 'access', 'objects', 'schema', 'done'];
  if (typeof value.step !== 'string' || !steps.includes(value.step as Step)) return null;
  const cursor: Cursor = { step: value.step as Step };
  if (typeof value.table === 'string') cursor.table = value.table;
  cursor.after = Array.isArray(value.after) ? strings(value.after) : null;
  return cursor;
}

function cursorJson(cursor: Cursor): JsonObject {
  const out: JsonObject = { step: cursor.step };
  if (cursor.table !== undefined) out.table = cursor.table;
  if (cursor.after !== undefined) out.after = cursor.after;
  return out;
}

// ---- tables ----

/** The tables the merge counts, in name order. */
function countedTables(ctx: PhaseContext): string[] {
  return Object.entries(ctx.manifest)
    .filter(([, info]) => COUNTED.has(info.restore))
    .map(([name]) => name)
    .sort();
}

/** One page of one table: the keys of live and snapshot after the cursor, merged. */
async function tablesStep(ctx: PhaseContext, cursor: Cursor, budget: number): Promise<StepResult> {
  const names = countedTables(ctx);
  const table = cursor.table ?? names[0];
  if (table === undefined || !names.includes(table)) return { used: 0, cursor: { step: 'keep' } };
  const info = ctx.manifest[table];
  const after = cursor.after ?? null;
  const limit = Math.max(1, budget);
  const tenantId = ctx.run.tenantId;
  const typed = RECORD_TABLES.has(table) && (await typedTable(ctx)) === table;
  const extra = typed ? 'type_id' : null;

  const livePage = await onDb(live(ctx), (q) => keyPage(q, table, tenantId, after, limit, extra));
  const snapPage = await onDb(await ctx.snapshotTenant(), (q) =>
    keyPage(q, table, tenantId, after, limit, extra),
  );
  const columns = livePage?.columns ?? snapPage?.columns ?? [];
  const l = livePage?.items ?? [];
  const s = snapPage?.items ?? [];

  // The bound of the page: every key up to it is in both pages read (a full page ends early).
  const lastL = l.length >= limit && columns.length > 0 ? (l.at(-1) as Item).key : null;
  const lastS = s.length >= limit && columns.length > 0 ? (s.at(-1) as Item).key : null;
  const bound =
    lastL && lastS ? (compareKeys(lastL, lastS, columns) <= 0 ? lastL : lastS) : (lastL ?? lastS);
  const within = (items: Item[]) =>
    bound === null ? items : items.filter((i) => compareKeys(i.key, bound, columns) <= 0);
  const inL = within(l);
  const inS = within(s);

  const tables = { ...part(ctx, 'tables') };
  const counts =
    after === null
      ? ({
          kind: info?.restore ?? 'restore',
          live: 0,
          snapshot: 0,
          removed: 0,
          added: 0,
          kept: 0,
        } as JsonObject)
      : { ...asObject(tables[table]) };
  if (snapPage === null) counts.absentAtPoint = true;

  const onlyLive: Item[] = [];
  const onlySnap: Item[] = [];
  let kept = 0;
  let i = 0;
  let j = 0;
  while (i < inL.length || j < inS.length) {
    const a = inL[i];
    const b = inS[j];
    const c = a && b ? compareKeys(a.key, b.key, columns) : a ? -1 : 1;
    if (c === 0) {
      kept++;
      i++;
      j++;
    } else if (c < 0) {
      onlyLive.push(a as Item);
      i++;
    } else {
      onlySnap.push(b as Item);
      j++;
    }
  }
  counts.live = num(counts.live) + inL.length;
  counts.snapshot = num(counts.snapshot) + inS.length;
  counts.removed = num(counts.removed) + onlyLive.length;
  counts.added = num(counts.added) + onlySnap.length;
  counts.kept = num(counts.kept) + kept;
  tables[table] = counts;
  setPart(ctx, 'tables', tables);

  if (typed) {
    const records = { ...part(ctx, 'records') };
    const add = (item: Item, field: 'live' | 'snapshot' | 'removed' | 'added') => {
      if (item.extra === null) return;
      const t = {
        live: 0,
        snapshot: 0,
        removed: 0,
        added: 0,
        ...asObject(records[item.extra]),
      } as JsonObject;
      t[field] = num(t[field]) + 1;
      records[item.extra] = t;
    };
    for (const item of inL) add(item, 'live');
    for (const item of inS) add(item, 'snapshot');
    for (const item of onlyLive) add(item, 'removed');
    for (const item of onlySnap) add(item, 'added');
    setPart(ctx, 'records', records);
  }
  if (table === 'file_objects' && onlyLive.length > 0) {
    const objects = { ...part(ctx, 'objects') };
    const ids = strings(objects.newerIds);
    for (const item of onlyLive) {
      if (ids.length < OBJECT_IDS_MAX && item.key[0] !== undefined) ids.push(item.key[0]);
    }
    objects.newerKept = num(objects.newerKept) + onlyLive.length;
    objects.newerIds = ids;
    setPart(ctx, 'objects', objects);
  }

  const used = Math.max(1, kept + onlyLive.length + onlySnap.length);
  if (bound !== null) return { used, cursor: { step: 'tables', table, after: bound } };
  const next = names[names.indexOf(table) + 1];
  return {
    used,
    cursor: next === undefined ? { step: 'keep' } : { step: 'tables', table: next, after: null },
  };
}

// ---- keep, outbox, access ----

async function keepStep(ctx: PhaseContext): Promise<StepResult> {
  const names = Object.entries(ctx.manifest)
    .filter(([, info]) => info.restore === 'keep')
    .map(([name]) => name)
    .sort();
  const keepLive = await onDb(live(ctx), async (q) => {
    const out: JsonObject = {};
    for (const name of names) {
      const [present] = await q(
        `select to_regclass(format('tenant.%I', $1::text)) is not null as present`,
        [name],
      );
      if (present?.present !== true) {
        out[name] = 0;
        continue;
      }
      const [row] = await q(
        `select count(*)::int as n from ${tableName(name)} where tenant_id = $1::uuid`,
        [ctx.run.tenantId],
      );
      out[name] = Number(row?.n ?? 0);
    }
    return out;
  });
  setPart(ctx, 'keepLive', keepLive);
  return { used: 0, cursor: { step: 'outbox' } };
}

async function outboxStep(ctx: PhaseContext): Promise<StepResult> {
  const known = await eventsAtPoint(
    live(ctx),
    await ctx.snapshotTenant(),
    ctx.run.tenantId,
    ctx.run.at,
  );
  const outbox = await onDb(live(ctx), async (q) => {
    const [present] = await q(
      `select bool_and(to_regclass(t) is not null) as present from unnest($1::text[]) t`,
      [[...OUTBOX_TABLES]],
    );
    if (present?.present !== true) return { setAside: 0, byTopic: {}, ids: [] } as JsonObject;
    const where = `o.tenant_id = $1::uuid and o.processed_at is null
      and ${afterPoint('o', 2, 3)} and o.topic not like 'job.staff.%'`;
    const params = [ctx.run.tenantId, ctx.run.at.toISOString(), known];
    const topics = await q(
      `select o.topic, count(*)::int as n from ${OUTBOX_SOURCE} o where ${where}
        group by o.topic order by o.topic collate "C"`,
      params,
    );
    const ids = await q(
      `select o.id::text as id from ${OUTBOX_SOURCE} o where ${where}
        order by o.created_at, o.id limit ${OUTBOX_IDS_MAX}`,
      params,
    );
    const byTopic: JsonObject = {};
    let setAside = 0;
    for (const t of topics) {
      byTopic[String(t.topic)] = Number(t.n);
      setAside += Number(t.n);
    }
    return { setAside, byTopic, ids: ids.map((r) => String(r.id)) } as JsonObject;
  });
  setPart(ctx, 'outbox', outbox);
  return { used: 0, cursor: { step: 'access' } };
}

/** Per user, one hash of the user's rows of `table`, the columns in `leaveOut` left out. */
async function accessPrints(
  q: Query,
  table: string,
  tenantId: string,
  leaveOut: readonly string[],
): Promise<Map<string, string>> {
  const rows = await q(
    `select s.user_id, md5(string_agg(s.r, '|' order by s.r collate "C")) as h
       from (select t.user_id::text as user_id, (to_jsonb(t) - $2::text[])::text as r
               from ${tableName(table)} t where t.tenant_id = $1::uuid) s
      group by s.user_id`,
    [tenantId, [...leaveOut]],
  );
  return new Map(rows.map((r) => [String(r.user_id), String(r.h)]));
}

async function accessStep(ctx: PhaseContext): Promise<StepResult> {
  const tenantId = ctx.run.tenantId;
  const changed = new Set<string>();
  for (const table of ACCESS_TABLES) {
    const before = await onDb(await ctx.snapshotTenant(), async (q) => {
      const columns = await columnsOf(q, table);
      return {
        columns,
        prints:
          columns === null ? new Map<string, string>() : await accessPrints(q, table, tenantId, []),
      };
    });
    const now = await onDb(live(ctx), async (q) => {
      const columns = await columnsOf(q, table);
      if (columns === null) return new Map<string, string>();
      // Columns added since the restore point are left out: the snapshot's rows lack them.
      const known = new Set(before.columns ?? columns);
      return accessPrints(
        q,
        table,
        tenantId,
        columns.filter((c) => !known.has(c)),
      );
    });
    for (const [user, print] of now) if (before.prints.get(user) !== print) changed.add(user);
    for (const user of before.prints.keys()) if (!now.has(user)) changed.add(user);
  }
  setPart(ctx, 'access', {
    ...part(ctx, 'access'),
    tenantRolesChanged: [...changed].sort(),
    roleDefinitionsChanged: await roleDefinitionsChanged(live(ctx), await ctx.snapshotTenant()),
    ...accessLists(await accessPlan(ctx)),
  });
  return { used: 0, cursor: { step: 'objects', after: null } };
}

// ---- objects ----

async function objectsStep(ctx: PhaseContext, cursor: Cursor, budget: number): Promise<StepResult> {
  const store: ObjectStore | null = ctx.objectStore();
  const objects = { ...part(ctx, 'objects') };
  if (store === null) {
    setPart(ctx, 'objects', { ...objects, checked: false, missing: 0, missingIds: [] });
    return { used: 0, cursor: { step: 'schema' } };
  }
  const after = cursor.after?.[0] ?? null;
  if (after === null) {
    objects.checked = true;
    objects.missing = 0;
    objects.missingIds = [];
  }
  const limit = Math.max(1, budget);
  const ids = await onDb(await ctx.snapshotTenant(), async (q) => {
    const [present] = await q(`select to_regclass('tenant.file_objects') is not null as present`);
    if (present?.present !== true) return [] as string[];
    const rows = await q(
      `select id::text as id from tenant.file_objects
        where tenant_id = $1::uuid and deleted_at is null
          ${after === null ? '' : 'and id > $2::uuid'}
        order by id limit ${limit}`,
      after === null ? [ctx.run.tenantId] : [ctx.run.tenantId, after],
    );
    return rows.map((r) => String(r.id));
  });
  const missing: string[] = [];
  for (let k = 0; k < ids.length; k += STAT_CONCURRENCY) {
    const chunk = ids.slice(k, k + STAT_CONCURRENCY);
    const stats = await Promise.all(
      chunk.map((fileId) => store.stat({ tenantId: ctx.run.tenantId, fileId })),
    );
    stats.forEach((stat, n) => {
      if (stat === null) missing.push(chunk[n] as string);
    });
  }
  const missingIds = strings(objects.missingIds);
  for (const id of missing) if (missingIds.length < OBJECT_IDS_MAX) missingIds.push(id);
  objects.missing = num(objects.missing) + missing.length;
  objects.missingIds = missingIds;
  setPart(ctx, 'objects', objects);
  const used = Math.max(1, ids.length);
  if (ids.length >= limit) {
    return { used, cursor: { step: 'objects', after: [ids.at(-1) as string] } };
  }
  return { used, cursor: { step: 'schema' } };
}

// ---- schema ----

/** The rows of one bookkeeping query; empty when the database has no such table. */
async function bookkeeping(q: Query, text: string): Promise<string[]> {
  try {
    return (await q(text)).map((r) => String(r.v));
  } catch (error) {
    if (MISSING_RELATION.has(String((error as { code?: unknown }).code))) return [];
    throw error;
  }
}

async function schemaStep(ctx: PhaseContext): Promise<StepResult> {
  const metaSchema = ctx.metaSchema ?? 'meta';
  if (!SCHEMA.test(metaSchema)) throw new TypeError('restore count: the meta schema is not a name');
  const migrations = 'select name as v from meta.schema_migrations';
  const steps = `select id as v from ${ident(metaSchema)}.online_steps where status = 'done'`;
  const livePlatform = authDb('admin');
  const snapPlatform = await ctx.snapshotPlatform();
  const onPlatform =
    (runner: SqlRunner) =>
    (text: string): Promise<string[]> =>
      bookkeeping((t, p) => runner.query(t, p), text);
  const pairs: [string, string[], string[]][] = [];
  for (const [kind, text] of [
    ['migrations', migrations],
    ['steps', steps],
  ] as const) {
    pairs.push([kind, await onPlatform(livePlatform)(text), await onPlatform(snapPlatform)(text)]);
    pairs.push([
      kind,
      await onDb(live(ctx), (q) => bookkeeping(q, text)),
      await onDb(await ctx.snapshotTenant(), (q) => bookkeeping(q, text)),
    ]);
  }
  const since = { migrations: new Set<string>(), steps: new Set<string>() };
  for (const [kind, now, then] of pairs) {
    const before = new Set(then);
    for (const v of now) if (!before.has(v)) since[kind as 'migrations' | 'steps'].add(v);
  }
  setPart(ctx, 'schema', {
    migrationsSince: [...since.migrations].sort(),
    onlineStepsSince: [...since.steps].sort(),
  });
  return { used: 0, cursor: { step: 'done' } };
}

// ---- the phase ----

async function runStep(ctx: PhaseContext, cursor: Cursor, budget: number): Promise<StepResult> {
  switch (cursor.step) {
    case 'tables':
      return tablesStep(ctx, cursor, budget);
    case 'keep':
      return keepStep(ctx);
    case 'outbox':
      return outboxStep(ctx);
    case 'access':
      return accessStep(ctx);
    case 'objects':
      return objectsStep(ctx, cursor, budget);
    case 'schema':
      return schemaStep(ctx);
    default:
      return { used: 0, cursor: { step: 'done' } };
  }
}

/**
 * A real run's access review (design 2.7; TRST1S12, KR3-26): `tenantRestore.start` asked
 * `confirmAccessChanges` for the users and roles its dry run listed (`accessToReview`), so that
 * review covers those only. The real run counts again; when its own lists name a user or a role
 * the dry run's did not (a role row or a role changed between the dry run and the start), or they
 * name any and the run was started without `confirmAccessChanges`, the run is refused
 * `access_review_required` before anything is staged: nothing of the kind is given back unseen.
 */
async function checkAccessReviewed(ctx: PhaseContext): Promise<void> {
  const run = ctx.run;
  if (run.dryRun) return;
  const changed = accessToReview(part(ctx, 'access'));
  if (changed.length === 0) return;
  const reviewed = new Set<string>();
  if (run.previewId !== null) {
    const [row] = await authDb('admin').query(
      `select report -> 'access' as access from platform.tenant_restore_runs
        where id = $1::uuid and tenant_id = $2::uuid and dry_run`,
      [run.previewId, run.tenantId],
    );
    const value = typeof row?.access === 'string' ? JSON.parse(row.access) : row?.access;
    for (const one of accessToReview(asObject(value as Json | undefined))) reviewed.add(one);
  }
  if (run.options.confirmAccessChanges !== true || changed.some((one) => !reviewed.has(one))) {
    throw new RestoreRefusal('access_review_required');
  }
}

/**
 * The `counting` phase: pages of at most `countPageKeys` keys, each saved with the report; on to
 * `finishing` (a dry run) or `staging` once everything is counted (a real run only when its
 * access changes were reviewed, `checkAccessReviewed`).
 */
export const countingPhase: RestorePhase = async (ctx) => {
  const pageKeys = ctx.countPageKeys;
  let cursor = readCursor(ctx.run.phaseCursor);
  if (cursor === null) {
    ctx.run.report = { ...ctx.run.report, ...emptyCount() };
    cursor = { step: 'tables' };
  }
  for (;;) {
    let used = 0;
    while (used < pageKeys && cursor.step !== 'done') {
      const result = await runStep(ctx, cursor, pageKeys - used);
      used += result.used;
      cursor = result.cursor;
    }
    if (cursor.step === 'done') {
      if (ctx.run.dryRun) return { next: 'finishing' };
      await checkAccessReviewed(ctx);
      return { next: 'staging' };
    }
    await ctx.saveCursor(cursorJson(cursor));
    if (ctx.outOfTime()) return { again: true };
  }
};

// The database side of `pnpm kpi:move` (tools/kpi/move.mjs), which loads this file once the process
// environment names the databases of target `multi`: the three workspaces, the old slice that goes
// between the bulk copy and the window, and the comparison of rows afterwards. Tools only.
//
// What is compared. A move copies the tables of `MOVE_POLICIES`; `hosting.tenants` and the others with
// `skip` are not looked at. The source stays as it was when the tenant became read-only, while the
// target is worked on after the switch. So the rows of the target that were written since the switch are
// left out on both sides, by their primary key, and every other row must be the same. A row counts
// as written since then when a time column of it lies between the switch and now, or when it has an id
// of that time in a column its policy goes by. A row that belongs to a record counts only when the
// ledger wrote that record since then as well: so a row of a record that nobody wrote is compared
// whatever its time, and so are the earlier versions of one that was written. How many were left out is in the answer, per table. One table differs on purpose: the switch raises
// `change_feed_epoch` by one, which is checked as such.
import { join } from 'node:path';
import type postgres from 'postgres';
import type { ConfigDoc, ConfigObject } from '../../packages/config/src/index.ts';
import { commitVersion } from '../../packages/config/src/server/index.ts';
import type { Row, SqlRunner } from '../../packages/db/src/contract.ts';
import { copiedTables, tableSql, tablesToRead } from '../../packages/db/src/copy/bulk.ts';
import { openCopySide } from '../../packages/db/src/copy/open.ts';
import { type CatalogTable, policyOf } from '../../packages/db/src/copy/policies.ts';
import { type CopySide, readTenant } from '../../packages/db/src/copy/session.ts';
import { bucketSql, rowHashSql } from '../../packages/db/src/copy/verify.ts';
import { maintainDatedPartsOn } from '../../packages/db/src/dated-parts.ts';
import { type Env, loadDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  type Change,
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  sweepCommands,
  sweepOldLogs,
} from '../../packages/db/src/index.ts';
import { connect, quoteIdent } from '../../packages/db/src/migrate.ts';
import { endTenantPools } from '../../packages/db/src/tenant-db.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import { ensureDefaultEntity } from '../../packages/records/src/store/entities.ts';
import {
  createAuth,
  findOrCreateUser,
  provisionOrganization,
} from '../../packages/server/src/auth/index.ts';
import { instanceOf } from '../../packages/server/src/auth/instance.ts';
import { INDEXED_KEYS, type PerfState, schemaOf, USER_COUNT } from '../perf/model.ts';
import { HISTORY_DAYS, newState, OLD_SLICE_DAYS, seedHistory, seedTenant } from '../perf/seed.ts';
import { connectSeed } from '../seed/connect.mjs';
import { STANDARD_PLAN, seedPlatform } from '../seed/platform.mjs';
import { readTemplate, seedTemplate, templatesDir } from '../seed/templates.mjs';

type Log = (line: string) => void;
const DAY = 86_400_000;
const REGION = 'eu';
const actor: Actor = { userId: null, staffId: null, requestId: 'kpi-move' };

const urlsOf = () => {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', process.env);
  return { platform: platformUrl, tenant: (id: string) => tenantUrls[id] as string };
};

async function onUrl<T>(url: string, fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = connect(url);
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Ends the pools of this process to the tenant databases, before those are dropped. */
export const closePools = async (): Promise<void> => {
  await endTenantPools();
};

// ---------- the workspaces ----------

/** One workspace of the run; `listKey`: the record type its lists read instead of the deals. */
export interface Workspace {
  name: 'big' | 'near' | 'far';
  tenantId: string;
  databaseId: string;
  email: string;
  host: string;
  listKey?: string;
}

/** The key of the big tenant's own record type, which holds its many records. */
export const PERF_TYPE = 'x_perf_item';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
function adminRoleId(): string {
  const role = (crm.doc.objects as ConfigObject[]).find(
    (o) => o.kind === 'role' && o.key === 'admin',
  );
  if (!role) throw new Error('the CRM template has no role "admin"');
  return role.id;
}

/** The type of the seeded records as configuration, and a role that may work with it. */
export function perfObjects(state: PerfState): { objects: ConfigObject[]; roleId: string } {
  const type = schemaOf(state).types[0];
  if (!type) throw new Error('the perf data set has no record type');
  const text = (en: string) => ({ en });
  const yes = { allow: true };
  const roleId = newId();
  const objects = [
    {
      id: type.id,
      kind: 'record_type',
      key: PERF_TYPE,
      rev: 1,
      body: {
        name: text('Perf item'),
        pluralName: text('Perf items'),
        storage: 'json',
        labelFieldId: type.labelFieldId,
      },
    },
    ...type.fields.map((field, i) => ({
      id: field.id,
      kind: 'field',
      key: `x_${field.key}`,
      rev: 1,
      body: {
        typeId: type.id,
        type: field.type,
        name: text(field.key),
        order: (i + 1) * 10,
        ...((INDEXED_KEYS as readonly string[]).includes(field.key) ? { indexed: true } : {}),
        ...(field.options
          ? { options: field.options.map(({ id }) => ({ id, label: text(id) })) }
          : {}),
      },
    })),
    {
      id: roleId,
      kind: 'role',
      key: 'x_perf',
      rev: 1,
      body: {
        name: text('Perf'),
        grants: {},
        rules: { [type.id]: { read: yes, create: yes, update: yes, delete: yes } },
      },
    },
  ];
  return { objects: objects as unknown as ConfigObject[], roleId };
}

/** A user who has proven the address, as one who signed in before. */
async function userOf(email: string): Promise<string> {
  const id = await findOrCreateUser(email);
  const context = await instanceOf(createAuth()).$context;
  await context.internalAdapter.updateUser(id, { emailVerified: true });
  return id;
}

/**
 * The plan and the CRM template, then three workspaces with one administrator each: `big` with
 * `records` records in `main`, with the history rows of `seedHistory`, and the two that stay where they
 * are, `near` in `main` and `far` in `b`. The databases are migrated, empty, and `b` is registered.
 */
export async function seedWorkspaces({
  records,
  domain,
  log,
}: {
  records: number;
  domain: string;
  log: Log;
}): Promise<{ workspaces: Workspace[]; history: Record<string, number> }> {
  const admin = connectSeed(loadDbEnv('admin', process.env).platformUrl);
  let version: number;
  try {
    await seedPlatform(admin);
    const conn = {
      query: async (text: string, params: unknown[] = []) =>
        (await admin.unsafe(text, params as never[])).map((row) => ({ ...row })),
    };
    ({ version } = await seedTemplate(conn, actor, join(templatesDir, 'crm')));
  } finally {
    await admin.end({ timeout: 5 });
  }

  const urls = urlsOf();
  const userIds: Record<string, string> = {};
  for (const name of ['big', 'near', 'far']) userIds[name] = await userOf(`${name}@move.test`);
  const state: PerfState = {
    ...newState(),
    userIds: Array.from({ length: USER_COUNT }, () => userIds.big as string),
  };

  const place = async (
    platform: postgres.Sql,
    name: Workspace['name'],
    databaseId: string,
    known?: string,
  ): Promise<Workspace> => {
    const tenantId = known ?? newId();
    const host = `${name}.${domain}`;
    if (!known) {
      const [row] = await platform.unsafe(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         values ($1::uuid, $2::text, $2::text, 'active', $3::text, $4::text, $5::text)
         returning database_id as id`,
        [tenantId, name, REGION, databaseId, STANDARD_PLAN.key],
      );
      if (row?.id !== databaseId) throw new Error(`${name} was placed in "${row?.id}"`);
    }
    await platform.unsafe(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       values ($1, $2::uuid, 'subdomain', 'active', now())`,
      [host, tenantId],
    );
    return { name, tenantId, databaseId, email: `${name}@move.test`, host };
  };

  const seeded = await onUrl(urls.platform, async (platform) => {
    const regions = await platform.unsafe('select id, region from platform.databases order by id');
    const seen = regions.map((r) => `${r.id} ${r.region}`).join(', ');
    if (seen !== `b ${REGION}, main ${REGION}`) throw new Error(`the databases are: ${seen}`);
    return onUrl(urls.tenant('main'), async (main) => {
      // The parts of the days the history rows are of; the move makes them in the target.
      await maintainDatedPartsOn(main, {
        from: new Date(Date.now() - (HISTORY_DAYS + 1) * DAY),
      });
      const target = { platform, region: REGION, databaseId: 'main', planKey: STANDARD_PLAN.key };
      const wanted = { subdomain: 'big', records };
      const { tenantId } = await seedTenant(main, state, wanted, log, target);
      const history = await seedHistory(main, state, tenantId, log);
      const workspaces = [
        { ...(await place(platform, 'big', 'main', tenantId)), listKey: PERF_TYPE },
        await place(platform, 'near', 'main'),
        await place(platform, 'far', 'b'),
      ];
      return { workspaces, history };
    });
  });

  const perf = perfObjects(state);
  for (const { name, tenantId, host, listKey } of seeded.workspaces) {
    const db = getTenantDb(tenantId);
    const owner = userIds[name] as string;
    const as: Actor = { ...actor, userId: owner };
    await provisionOrganization(tenantId, name, owner, undefined, host);
    await ensureDefaultEntity(db, as, { name });
    await commitVersion(db, as, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId: crm.id, version }],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: listKey ? perf.objects : [] },
      storage: 2,
    });
    await setUserRoles(db, as, owner, [adminRoleId(), ...(listKey ? [perf.roleId] : [])]);
    log(`workspace ${name} (${tenantId}) is ready`);
  }
  return seeded;
}

// ---------- the old slice, between the bulk copy and the window ----------

export interface Swept {
  commandLog: number;
  jobsDone: number;
  startedAt: number;
  endedAt: number;
}

const POLL_MS = 200;
const SWEPT_TABLES = ['tenant.command_log', 'tenant.jobs_done'];
/** Between the rows of the history and those of the old slice. */
const SWEEP_DAYS = OLD_SLICE_DAYS - 1;
/** The age `sweepOldLogs` asks for; it has no other setting than its clock. */
const JOBS_DONE_DAYS = 15;
const SWEEP_BATCH = 1_000;

/**
 * Waits until the move has copied the two tables of the old slice, and deletes that slice from the
 * source with the two functions of the daily jobs (`sweepCommands`, `sweepOldLogs`), at an earlier age
 * than theirs: so no daily job of the worker takes the slice first. The bulk copy goes by the names of
 * the tables, so the records and their versions are still to be copied then. `ended` answers why the
 * wait is over without a copy, or undefined.
 */
export async function sweepAfterCopy(
  moveId: string,
  tenantId: string,
  ended: () => string | undefined,
): Promise<Swept> {
  setTransactionLimitMs(30_000);
  await onUrl(urlsOf().platform, async (platform) => {
    for (;;) {
      const why = ended();
      if (why) throw new Error(`the old slice was not deleted: ${why}`);
      const [row] = await platform.unsafe(
        `select coalesce(cursor->'copy'->'copied' = 'true'::jsonb, false)
                or coalesce(cursor->'copy'->'progress'->'done' @> $2::jsonb, false) as copied
           from platform.tenant_moves where id = $1::uuid`,
        [moveId, JSON.stringify(SWEPT_TABLES)],
      );
      if (row?.copied) return;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  });
  const startedAt = Date.now();
  const db = getTenantDb(tenantId);
  const commandLog = await sweepCommands(db, SWEEP_DAYS);
  const now = new Date(startedAt + (JOBS_DONE_DAYS - SWEEP_DAYS) * DAY);
  let jobsDone = 0;
  for (let last = SWEEP_BATCH; last >= SWEEP_BATCH; ) {
    // As the job `lifecycle.sweep` of @erp/server commits a batch.
    const change: Change<Awaited<ReturnType<typeof sweepOldLogs>>> = {
      actor,
      action: 'lifecycle.sweep',
      object: { kind: 'lifecycle', id: tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => sweepOldLogs(tx, { now, limit: SWEEP_BATCH }),
      audit: (counts) => ({ ...counts }),
      events: (counts) => [{ topic: 'lifecycle.swept', payload: { ...counts } }],
    };
    const counts = await commitChange(db, change);
    jobsDone += counts.jobsDone;
    last = counts.jobsDone + counts.outbox;
  }
  return { commandLog, jobsDone, startedAt, endedAt: Date.now() };
}

// ---------- comparing ----------

/** What was written since `since` is left out; `ids`: the records the ledger wrote since then. */
export interface Cut {
  since: Date;
  ids: readonly string[];
}

export interface TableResult {
  table: string;
  /** Rows compared, on the side the comparison starts from. */
  rows: number;
  /** Rows written since the cut, which are not compared; `replaced`: those of them that were there before. */
  leftOut: number;
  replaced: number;
  differing: number;
}

const EPOCH = 'tenant.change_feed_epoch';
const BUCKETS = 1_024;

/** The primary key of a row `t` as text: the same words as `bucketSql` hashes. */
const keySql = (table: CatalogTable): string =>
  `row(${table.primaryKey.map((name) => `t.${quoteIdent(name)}`).join(', ')})::text`;

const from = (table: CatalogTable): string =>
  `from ${tableSql(table)} t where t.tenant_id = $1::uuid`;

/** The condition for a row `t` written since the cut ($2 a time, $3 record ids); null: none can tell. */
export function writtenSinceSql(table: CatalogTable): string | null {
  const types = new Map(table.columns.map((c) => [c.name, c.type]));
  const policy = policyOf(table.name);
  const terms = table.columns
    .filter(({ type }) => type === 'timestamp with time zone')
    .map(({ name }) => `t.${quoteIdent(name)} between $2::timestamptz and clock_timestamp()`);
  if (policy?.policy === 'append') {
    for (const name of policy.since ?? []) {
      if (types.get(name) !== 'uuid') continue;
      terms.push(`t.${quoteIdent(name)} >= tenant_fn.uuid7_floor($2::timestamptz)`);
    }
  }
  // Both parameters are named, whatever the terms use: the server wants a type for each.
  const named = '$2::timestamptz is not null and $3::text[] is not null';
  const since = terms.length > 0 ? ` and (${terms.join(' or ')})` : '';
  if (policy?.policy === 'record') {
    const own = policy.keys.map(({ id }) => `t.${quoteIdent(id)}::text = any($3::text[])`);
    return `(${named} and (${own.join(' or ')})${since})`;
  }
  return since ? `(${named}${since})` : null;
}

type Reader = <T extends Row>(text: string, params?: readonly string[]) => Promise<T[]>;

const laneOf = ({ databaseId, lanes: [lane] }: CopySide): SqlRunner => {
  if (!lane) throw new Error(`no connection to "${databaseId}"`);
  return lane;
};

/** Reads as the tenant ($1), each statement in a transaction of its own. */
const readerOf =
  (side: CopySide, tenantId: string): Reader =>
  <T extends Row>(text: string, params: readonly string[] = []): Promise<T[]> =>
    readTenant(laneOf(side), tenantId, (tx) => tx.query<T>(text, [tenantId, ...params]));

/** The text of an array parameter, as the engine sends its own (`replaceRows` of catchup.ts). */
export const arrayText = (values: readonly (string | number)[]): string =>
  `{${values.map((v) => `"${String(v).replace(/["\\]/g, '\\$&')}"`).join(',')}}`;

async function writtenSince(read: Reader, table: CatalogTable, cut: Cut): Promise<string[]> {
  const condition = writtenSinceSql(table);
  if (condition === null) return [];
  const rows = await read<{ key: string }>(
    `select ${keySql(table)} as key ${from(table)} and ${condition}`,
    [cut.since.toISOString(), arrayText(cut.ids)],
  );
  return rows.map(({ key }) => key);
}

const others = (table: CatalogTable): string => `${keySql(table)} <> all($2::text[])`;

/** Count and sum per bucket, of the rows whose key is not among `without`. */
async function sumsOf(
  read: Reader,
  table: CatalogTable,
  without: readonly string[],
): Promise<Map<number, { rows: number; sum: string }>> {
  const found = await read<{ bucket: number; rows: string; sum: string }>(
    `select bucket, count(*)::text as rows, sum(hash::numeric)::text as sum
       from (select ${bucketSql(table, BUCKETS)} as bucket, ${rowHashSql(table)} as hash
               ${from(table)} and ${others(table)} offset 0) r
      group by bucket`,
    [arrayText(without)],
  );
  return new Map(found.map(({ bucket, rows, sum }) => [bucket, { rows: Number(rows), sum }]));
}

type Hashes = Map<string, string>;

/** The hash of each row by its key, of the named buckets or of all. */
async function hashesOf(
  read: Reader,
  table: CatalogTable,
  without: readonly string[],
  buckets?: readonly number[],
): Promise<Hashes> {
  const some = buckets ? ` and ${bucketSql(table, BUCKETS)} = any($3::int[])` : '';
  const rows = await read<{ key: string; hash: string }>(
    `select ${keySql(table)} as key, ${rowHashSql(table)}::text as hash
       ${from(table)} and ${others(table)}${some}`,
    [arrayText(without), ...(buckets ? [arrayText(buckets)] : [])],
  );
  return new Map(rows.map(({ key, hash }) => [key, hash]));
}

/** The keys whose row is missing on one side or not the same on both. */
export function differingKeys(a: Hashes, b: Hashes): string[] {
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].filter((key) => a.get(key) !== b.get(key));
}

const epochOf = async (read: Reader): Promise<number> => {
  const [row] = await read<{ epoch: number }>(
    `select epoch from ${EPOCH} where tenant_id = $1::uuid`,
  );
  return Number(row?.epoch ?? 1);
};

/** The rows of the moved tenant in both databases; the cut is the switch. */
export async function compareSides(
  {
    tenantId,
    sourceId,
    targetId,
    cut,
  }: { tenantId: string; sourceId: string; targetId: string; cut: Cut },
  log: Log,
  env: Env = process.env,
): Promise<TableResult[]> {
  const source = await openCopySide(sourceId, env, 1);
  try {
    const target = await openCopySide(targetId, env, 1);
    try {
      const [here, there] = [readerOf(source, tenantId), readerOf(target, tenantId)];
      const tables = await copiedTables({ source, target, tenantId });
      const held = await Promise.all(
        [source, target].map((side) => tablesToRead(laneOf(side), tenantId, tables)),
      );
      const results: TableResult[] = [];
      for (const table of tables) {
        if (!held.some((names) => names.has(table.name))) continue;
        if (table.name === EPOCH) {
          const [before, after] = [await epochOf(here), await epochOf(there)];
          const differing = after === before + 1 ? 0 : 1;
          results.push({ table: EPOCH, rows: 1, leftOut: 0, replaced: 0, differing });
          continue;
        }
        const without = await writtenSince(there, table, cut);
        const [a, b] = await Promise.all([
          sumsOf(here, table, without),
          sumsOf(there, table, without),
        ]);
        const buckets = [...new Set([...a.keys(), ...b.keys()])].filter((bucket) => {
          const [x, y] = [a.get(bucket), b.get(bucket)];
          return x?.rows !== y?.rows || x?.sum !== y?.sum;
        });
        let differing = 0;
        if (buckets.length > 0) {
          const keys = differingKeys(
            await hashesOf(here, table, without, buckets),
            await hashesOf(there, table, without, buckets),
          );
          differing = keys.length;
          log(
            `${table.name}: ${differing} differing rows, the first ${keys.slice(0, 3).join(' ')}`,
          );
        }
        const [old] = await here<{ rows: string }>(
          `select count(*)::text as rows ${from(table)} and ${keySql(table)} = any($2::text[])`,
          [arrayText(without)],
        );
        results.push({
          table: table.name,
          rows: [...a.values()].reduce((sum, { rows }) => sum + rows, 0),
          leftOut: without.length,
          replaced: Number(old?.rows),
          differing,
        });
      }
      return results;
    } finally {
      await target.close();
    }
  } finally {
    await source.close();
  }
}

/** Every row of a workspace that stays, by table; small enough to hold. */
export interface Snapshot {
  at: Date;
  tables: Map<string, Hashes>;
}

type Stays = Pick<Workspace, 'tenantId' | 'databaseId'>;

async function onStaying<T>(
  { tenantId, databaseId }: Stays,
  env: Env,
  fn: (read: Reader, tables: CatalogTable[]) => Promise<T>,
): Promise<T> {
  const side = await openCopySide(databaseId, env, 1);
  try {
    const tables = await copiedTables({ source: side, target: side, tenantId });
    return await fn(readerOf(side, tenantId), tables);
  } finally {
    await side.close();
  }
}

export const snapshotOf = (stays: Stays, env: Env = process.env): Promise<Snapshot> =>
  onStaying(stays, env, async (read, tables) => {
    const [now] = await read<{ at: Date }>(
      'select clock_timestamp() as at where $1::uuid is not null',
    );
    const snapshot: Snapshot = { at: new Date(now?.at as Date), tables: new Map() };
    for (const table of tables) {
      const hashes = await hashesOf(read, table, []);
      if (hashes.size > 0) snapshot.tables.set(table.name, hashes);
    }
    return snapshot;
  });

/** The rows of a workspace that stays now against `before`; the cut is the time of the snapshot. */
export const compareStaying = (
  stays: Stays,
  before: Snapshot,
  ids: readonly string[],
  log: Log,
  env: Env = process.env,
): Promise<TableResult[]> =>
  onStaying(stays, env, async (read, tables) => {
    const results: TableResult[] = [];
    for (const table of tables) {
      const without = await writtenSince(read, table, { since: before.at, ids });
      const old = new Map(before.tables.get(table.name) ?? []);
      const count = old.size;
      for (const key of without) old.delete(key);
      const keys = differingKeys(old, await hashesOf(read, table, without));
      if (count === 0 && without.length === 0 && keys.length === 0) continue;
      if (keys.length > 0) {
        log(
          `${table.name}: ${keys.length} differing rows, the first ${keys.slice(0, 3).join(' ')}`,
        );
      }
      results.push({
        table: table.name,
        rows: old.size,
        leftOut: without.length,
        replaced: count - old.size,
        differing: keys.length,
      });
    }
    return results;
  });

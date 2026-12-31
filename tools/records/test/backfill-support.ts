// What the tests of the online steps 0300_record_versions and 0301_record_links share (step
// T03S11): tenants whose records were written through the store and then made "pre-T03" (their
// history and link rows deleted, as the migrator; the audit rows and the reference values stay),
// readings of the two tables, and the runner's context for a few tenants whose state and tenant
// cursor survive a stop, as in `runOnline`.
import type { ConfigDoc } from '../../../packages/config/src/index.ts';
import { effectiveConfig, toSchemaView } from '../../../packages/config/src/index.ts';
import { commitVersion } from '../../../packages/config/src/server/index.ts';
import { newId } from '../../../packages/db/src/id.ts';
import type {
  Json,
  OnlineStepContext,
  TenantDb,
  TestTenant,
} from '../../../packages/db/src/index.ts';
import { getTenantDb, platformApi } from '../../../packages/db/src/index.ts';
import { createTestTenant, purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../../packages/records/src/index.ts';
import { sampleSchema } from '../../../packages/records/src/testing.ts';

const base = sampleSchema();
const typeIn = (schema: SchemaView, storage: 'json' | 'table'): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found;
};
/** The target of every link field: the `json` sample type. */
export const TARGET_ID = typeIn(base, 'json').id;
const MANY = { json: newId(), table: newId() };

/** The sample schema (a `json` and a `table` type) with a `multiReference` field `many` on each. */
export function linkSchema(): SchemaView {
  return {
    types: base.types.map((t) => {
      const many: FieldDef = {
        id: MANY[t.storage],
        key: 'many',
        type: 'multiReference',
        targetTypeId: TARGET_ID,
      };
      return { ...t, fields: [...t.fields, many] };
    }),
  };
}
export const SCHEMA = linkSchema();
export const JSON_TYPE = typeIn(SCHEMA, 'json');
export const TABLE_TYPE = typeIn(SCHEMA, 'table');
export const fieldOf = (t: RecordTypeDef, key: string): string => {
  const field = t.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};

/** Reads and writes everything: the policy of the test's own saves. */
function allowAll(): AccessPolicy {
  const yes = { allow: true };
  const all: TypePolicy = {
    read: yes,
    create: yes,
    update: yes,
    delete: yes,
    hidden: [],
    readonly: [],
  };
  return { types: {}, all };
}

export const USER = newId();
export function storeOf(db: TenantDb, schema: SchemaView = SCHEMA): RecordStore {
  return createRecordStore({
    db,
    schema,
    policy: allowAll(),
    actor: { userId: USER, staffId: null, requestId: 'backfill-test' },
  });
}

const created: string[] = [];
/** Deletes every tenant the tests made. */
export async function purgeAll(): Promise<void> {
  for (const id of created.splice(0)) await purgeTenant(id);
}

export interface Seeded {
  tenant: TestTenant;
  tenantId: string;
  db: TenantDb;
  store: RecordStore;
  /** The live records of the `json` type (the targets) and of the `table` type, by creation. */
  targets: string[];
  pointing: string[];
}

/**
 * A tenant with `targets` records of the `json` type and `pointing` records of the `table` type,
 * each with a `reference` and a `many` value (one in five without), every third one updated
 * (reference and name), every seventh pointing one deleted, all through the store: so audit
 * rows, history rows and link rows of every kind.
 */
export async function seed(targets = 9, pointing = 24): Promise<Seeded> {
  const tenant = await createTestTenant();
  created.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  const store = storeOf(db);
  const ref = (t: RecordTypeDef) => fieldOf(t, 'reference');
  const many = (t: RecordTypeDef) => fieldOf(t, 'many');
  const text = (t: RecordTypeDef) => fieldOf(t, 'text');
  const made: string[] = [];
  for (let i = 0; i < targets; i++) {
    const values: Record<string, unknown> = { [text(JSON_TYPE)]: `target ${i}` };
    if (i > 0 && i % 5 !== 0) {
      values[ref(JSON_TYPE)] = made[i - 1];
      values[many(JSON_TYPE)] = [made[0], made[i - 1]];
    }
    made.push((await store.create(JSON_TYPE.id, { values: values as never })).id);
  }
  const live: string[] = [];
  for (let i = 0; i < pointing; i++) {
    const values: Record<string, unknown> = { [text(TABLE_TYPE)]: `pointing ${i}` };
    if (i % 5 !== 0) {
      values[ref(TABLE_TYPE)] = made[i % made.length];
      values[many(TABLE_TYPE)] = [made[(i + 1) % made.length], made[(i + 2) % made.length]];
    }
    const row = await store.create(TABLE_TYPE.id, { values: values as never });
    let version = row.version;
    if (i % 3 === 0) {
      const next = await store.update(TABLE_TYPE.id, row.id, {
        expectedVersion: version,
        values: {
          [text(TABLE_TYPE)]: `pointing ${i} again`,
          [ref(TABLE_TYPE)]: made[(i + 3) % made.length],
        } as never,
      });
      version = next.version;
    }
    if (i % 7 === 6) await store.remove(TABLE_TYPE.id, row.id, { expectedVersion: version });
    else live.push(row.id);
  }
  return { tenant, tenantId: tenant.tenantId, db, store, targets: made, pointing: live };
}

/** Runs `sql` in the tenant as `role`, under its row security, and commits. */
export const asRole = <T>(
  role: 'admin' | 'migrator',
  s: Pick<Seeded, 'tenant'>,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> =>
  withConn(role, s.tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [s.tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** The history rows of the tenant, every column, as text lines in key order. */
export async function versions(s: Pick<Seeded, 'tenant'>): Promise<string[]> {
  const rows = await asRole<{ line: string }>(
    'admin',
    s,
    `select concat_ws(' ', tenant_id, type_id, record_id, version, action, changes::text,
              coalesce(base_version::text, '-'), coalesce(cause::text, '-'),
              coalesce(actor_user_id::text, '-'), coalesce(actor_staff_id::text, '-'),
              coalesce(command_id::text, '-'),
              to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')) as line
     from tenant.record_versions order by type_id, record_id, version`,
  );
  return rows.map((r) => r.line);
}

/** The link rows of the tenant, as `tenant from_type from_record field to_record` lines. */
export async function links(s: Pick<Seeded, 'tenant'>): Promise<string[]> {
  const rows = await asRole<{ line: string }>(
    'admin',
    s,
    `select concat_ws(' ', tenant_id, from_type_id, from_record_id, field_id, to_record_id) as line
     from tenant.record_links order by 1`,
  );
  return rows.map((r) => r.line);
}

/** The link rows the live records' values call for now, in the form of `links`. */
export async function linksOfValues(s: Seeded, schema: SchemaView = SCHEMA): Promise<string[]> {
  const out: string[] = [];
  for (const type of schema.types) {
    const fields = type.fields.filter((f) => f.type === 'reference' || f.type === 'multiReference');
    if (fields.length === 0) continue;
    const page = await s.store.list({ typeId: type.id, limit: 200 });
    for (const row of page.rows) {
      for (const f of fields) {
        const v = row.values[f.id];
        const ids = typeof v === 'string' ? [v] : Array.isArray(v) ? (v as string[]) : [];
        for (const to of new Set(ids)) {
          out.push([s.tenantId, type.id, row.id, f.id, to].join(' '));
        }
      }
    }
  }
  return out.sort();
}

/** Makes the tenant's data pre-T03: its history and link rows go, as the migrator. */
export async function makePreT03(s: Pick<Seeded, 'tenant'>): Promise<void> {
  await asRole(
    'migrator',
    s,
    `with history as (delete from tenant.record_versions)
     delete from tenant.record_links`,
  );
}

/** The maintenance audit rows the steps wrote in the tenant (`action`, `rows` of the detail). */
export async function maintenance(s: Pick<Seeded, 'tenant'>, action: string): Promise<number[]> {
  const rows = await asRole<{ n: number }>(
    'migrator',
    s,
    `select (detail->>'rows')::int as n from tenant.audit_log where action = $1 order by id`,
    [action],
  );
  return rows.map((r) => Number(r.n));
}

export interface RunnerHooks {
  /** Stops the run (throws) after this many saves of the state, the state saved. */
  stopAfterSaves?: number;
  /** Stops the run (throws) at this save of the state, before it is saved. */
  stopBeforeSave?: number;
  /** Called after each save of the state, with the count so far. */
  onSave?: (count: number) => Promise<void>;
}

/**
 * The runner's context for a few tenants only: the saved state and the tenant cursor survive a
 * stop, as in `runOnline` (the cursor is set after a tenant is finished, cleared after the last).
 */
export function runner(tenantIds: string[]) {
  const ids = [...tenantIds].sort();
  const kept = { state: null as Json | null, cursor: '' };
  const make = (hooks: RunnerHooks = {}): OnlineStepContext => {
    let saves = 0;
    const ctx: OnlineStepContext = {
      state: kept.state,
      async saveState(state) {
        if (hooks.stopBeforeSave === saves + 1) throw new Error('interrupted');
        kept.state = state;
        ctx.state = state;
        saves++;
        await hooks.onSave?.(saves);
        if (hooks.stopAfterSaves === saves) throw new Error('interrupted');
      },
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        for (const id of ids) {
          if (kept.cursor !== '' && id <= kept.cursor) continue;
          await fn(getTenantDb(id, 'migrator'), id);
          kept.cursor = id;
        }
        kept.cursor = '';
      },
    };
    return ctx;
  };
  return { kept, make };
}

/**
 * A tenant with a published configuration of its own (no template): a `json` type `x_firm` and a
 * `json` type `x_deal` with a `reference` and a `multiReference` field to `x_firm`, and the
 * schema view it makes. For the step files, which read the published configuration.
 */
export async function publishedTenant(): Promise<{
  s: Seeded;
  schema: SchemaView;
  firm: RecordTypeDef;
  deal: RecordTypeDef;
}> {
  const id = () => newId();
  const FIRM = id();
  const DEAL = id();
  const [firmName, dealName, dealFirm, dealFirms] = [id(), id(), id(), id()];
  const type = (tid: string, key: string, label: string) => ({
    id: tid,
    kind: 'record_type',
    key,
    rev: 1,
    body: {
      name: { en: key },
      pluralName: { en: `${key}s` },
      storage: 'json',
      labelFieldId: label,
    },
  });
  const field = (
    fid: string,
    typeId: string,
    key: string,
    t: string,
    order: number,
    more = {},
  ) => ({
    id: fid,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, type: t, name: { en: key }, order, ...more },
  });
  const doc = {
    schemaVersion: 1,
    objects: [
      type(FIRM, 'x_firm', firmName),
      type(DEAL, 'x_deal', dealName),
      field(firmName, FIRM, 'x_name', 'text', 10),
      field(dealName, DEAL, 'x_name', 'text', 10),
      field(dealFirm, DEAL, 'x_firm', 'reference', 20, { targetTypeId: FIRM }),
      field(dealFirms, DEAL, 'x_firms', 'multiReference', 30, { targetTypeId: FIRM }),
    ],
  } as unknown as ConfigDoc;
  const tenant = await createTestTenant();
  created.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(
    db,
    { userId: null, staffId: newId(), requestId: 'backfill-test' },
    { source: 'provision', expectedVersion: null, pins: [], doc },
  );
  const schema = toSchemaView(effectiveConfig({ layers: [], doc }));
  const firm = schema.types.find((t) => t.id === FIRM) as RecordTypeDef;
  const deal = schema.types.find((t) => t.id === DEAL) as RecordTypeDef;
  const store = storeOf(db, schema);
  const firms: string[] = [];
  for (let i = 0; i < 4; i++) {
    firms.push((await store.create(FIRM, { values: { [firmName]: `firm ${i}` } as never })).id);
  }
  const deals: string[] = [];
  for (let i = 0; i < 5; i++) {
    const row = await store.create(DEAL, {
      values: {
        [dealName]: `deal ${i}`,
        [dealFirm]: firms[i % 4],
        [dealFirms]: [firms[(i + 1) % 4], firms[(i + 2) % 4]],
      } as never,
    });
    deals.push(row.id);
  }
  const s: Seeded = {
    tenant,
    tenantId: tenant.tenantId,
    db,
    store,
    targets: firms,
    pointing: deals,
  };
  return { s, schema, firm, deal };
}

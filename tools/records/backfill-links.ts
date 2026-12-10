// The online step 0301_record_links (packages/db/online): gives the records that existed before
// `tenant.record_links` their link rows (docs/design/part-03.md 3.2). Which keys of a record's
// values point at records is known only from the configuration, so this cannot be SQL. Per tenant
// (`forEachTenant` resumes after the last finished one): the published schema, as
// tools/search/backfill.ts reads it; for each type with a `reference` or `multiReference` field,
// pages of 200 live records listed through the record store with a policy that reads everything
// and writes nothing (never `systemPolicy`), to find the page's ids. Then one `commitChange` per
// page locks those rows (`for update`, in id order), reads their values again in the same
// transaction and brings their link rows in line with what it read (`syncLinks`: the missing rows
// are inserted `on conflict do nothing`). A save that came between the list and the lock has
// committed by then, so the rows follow its value, never the listed one; a save that comes later
// waits for the lock and then puts the rows of its own value. A record deleted in between is not
// locked and gets nothing. A repeated or resumed run changes nothing: every row it would insert
// exists. No step state: a tenant stopped halfway is done again from its first page.
import { effectiveConfig, toSchemaView } from '../../packages/config/src/index.ts';
import { getPublished } from '../../packages/config/src/server/tenant-store.ts';
import { newId } from '../../packages/db/src/id.ts';
import type { OnlineStepContext, TenantDb, TenantWriteTx } from '../../packages/db/src/index.ts';
import { commitChange } from '../../packages/db/src/index.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  type FieldValue,
  type RecordTypeDef,
  syncLinks,
  type TypePolicy,
  type Values,
} from '../../packages/records/src/index.ts';
import { rowColumns, tableOf } from '../../packages/records/src/store/get.ts';

/** Records listed per page and `commitChange`. */
export const LINKS_PAGE = 200;
const ACTOR = { userId: null, staffId: null, requestId: 'record-links-backfill' };
const LINK_TYPES: ReadonlySet<string> = new Set(['reference', 'multiReference']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface BackfillLinksOptions {
  /** Records per page; default `LINKS_PAGE`. */
  page?: number;
  /** Called with the listed ids before the page's `commitChange` (tests: a save in between, a stop). */
  afterList?: (type: RecordTypeDef, ids: readonly string[]) => Promise<void>;
}

/** Reads everything and writes nothing: the policy of a reader that sees all fields. */
function readEverything(): AccessPolicy {
  const none = { allow: false };
  const all: TypePolicy = {
    read: { allow: true },
    create: none,
    update: none,
    delete: none,
    hidden: [],
    readonly: [],
  };
  return { types: {}, all };
}

type Platform = OnlineStepContext['platform'];

/** The record types of the published configuration of a tenant; none before it has one. */
async function typesOf(
  db: TenantDb,
  platform: Platform,
  layers: Map<string, unknown>,
): Promise<RecordTypeDef[]> {
  const published = await getPublished(db);
  if (!published) return [];
  const stack = [];
  for (const pin of published.pins) {
    const key = `${pin.templateId}:${pin.version}`;
    let layer = layers.get(key) as
      | { templateId: string; version: number; doc: unknown }
      | undefined;
    if (!layer) {
      const found = await platform.template_version(pin.templateId, pin.version);
      if (!found) throw new Error(`template version ${key} is missing`);
      layer = { templateId: found.templateId, version: found.version, doc: found.doc };
      layers.set(key, layer);
    }
    stack.push(layer);
  }
  return toSchemaView(effectiveConfig({ layers: stack, doc: published.doc })).types;
}

/** The record ids of a stored link value, each once (the rule of `syncLinks`). */
function idsOf(value: FieldValue | null | undefined): string[] {
  const list: unknown[] = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  return [...new Set(list.filter((v): v is string => typeof v === 'string' && UUID.test(v)))];
}

/**
 * In the transaction of a page: locks the live rows of `ids`, reads their values and brings their
 * link rows in line with them. Returns the link rows that were missing (and are inserted now).
 */
async function relinkPage(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  fields: readonly FieldDef[],
  ids: readonly string[],
): Promise<number> {
  const rows = await tx.query<{ id: string; vals: Values | null }>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
     where r.type_id = $1::uuid and r.deleted_at is null
       and r.id in (select jsonb_array_elements_text($2::jsonb)::uuid)
     order by r.id
     for update of r`,
    [type.id, JSON.stringify(ids)],
  );
  const wanted: { r: string; f: string; t: string }[] = [];
  for (const row of rows) {
    for (const field of fields) {
      for (const to of idsOf(row.vals?.[field.id])) wanted.push({ r: row.id, f: field.id, t: to });
    }
  }
  let missing = 0;
  if (wanted.length > 0) {
    const [count] = await tx.query<{ n: string }>(
      `select count(*)::text as n
       from jsonb_to_recordset($2::jsonb) as x(r uuid, f uuid, t uuid)
       where not exists (
         select 1 from tenant.record_links l
         where l.tenant_id = $1::uuid and l.from_record_id = x.r and l.field_id = x.f
           and l.to_record_id = x.t)`,
      [tx.tenantId, JSON.stringify(wanted)],
    );
    missing = Number(count?.n ?? 0);
  }
  for (const row of rows) {
    const changes: Record<string, [FieldValue | null, FieldValue | null]> = {};
    for (const field of fields) changes[field.id] = [null, row.vals?.[field.id] ?? null];
    await syncLinks(tx, type, row.id, changes);
  }
  return missing;
}

/** Puts the missing link rows of the records of one tenant; returns how many it inserted. */
export async function backfillTenantLinks(
  db: TenantDb,
  platform: Platform,
  layers: Map<string, unknown> = new Map(),
  options: BackfillLinksOptions = {},
): Promise<number> {
  return backfillTypesLinks(db, await typesOf(db, platform, layers), options);
}

/** As `backfillTenantLinks`, for the record types `types` of the tenant's schema. */
export async function backfillTypesLinks(
  db: TenantDb,
  types: RecordTypeDef[],
  options: BackfillLinksOptions = {},
): Promise<number> {
  const limit = options.page ?? LINKS_PAGE;
  const store = createRecordStore({
    db,
    schema: { types },
    policy: readEverything(),
    actor: ACTOR,
  });
  let written = 0;
  for (const type of types) {
    const fields = type.fields.filter((f) => LINK_TYPES.has(f.type));
    if (fields.length === 0) continue;
    let cursor: string | undefined;
    do {
      const page = await store.list({
        typeId: type.id,
        limit,
        ...(cursor ? { cursor } : {}),
      });
      const ids = page.rows.map((row) => row.id);
      if (ids.length > 0) {
        await options.afterList?.(type, ids);
        written += await commitChange(db, {
          actor: ACTOR,
          action: 'records.links.backfill',
          object: { kind: 'record_links', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) => relinkPage(tx, type, fields, ids),
          audit: (rows) => ({ typeId: type.id, records: ids.length, rows }),
          events: (rows) => [
            { topic: 'records.links.backfilled', payload: { typeId: type.id, rows } },
          ],
        });
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }
  return written;
}

/**
 * The whole step: every active tenant in id order, resuming after the last finished one. The
 * handle of each tenant is opened here, in the copy of `packages/db` this module was loaded with
 * (see tools/search/backfill.ts). Returns the link rows inserted by this run.
 */
export async function backfillRecordLinks(
  ctx: OnlineStepContext,
  options: BackfillLinksOptions = {},
): Promise<number> {
  const layers = new Map<string, unknown>();
  let written = 0;
  await ctx.forEachTenant(async (_db, tenantId) => {
    written += await backfillTenantLinks(
      tenantDbFor(tenantId, 'migrator', ctx.env),
      ctx.platform,
      layers,
      options,
    );
  });
  return written;
}

// The online step 0002_search_index (packages/db/online): puts the records that existed before
// the search index into it. Per tenant: the types of its published configuration, then the
// records of each type with an indexed text field, page by page through the record store with a
// policy that reads everything (the index holds every indexed field; the reader of the index
// removes what a caller may not see). Each page is one `commitChange`. A row that is already in
// the index stays as it is, so a record written while the step runs keeps its newer entry, and a
// repeated or resumed run changes nothing. Tools only: the packages cannot import each other
// this way, and the step file in packages/db/online only calls `backfillSearchIndex`.
import { effectiveConfig, toSchemaView } from '../../packages/config/src/index.ts';
import { type LayerSource, layersOf } from '../../packages/config/src/server/layers.ts';
import { getPublished } from '../../packages/config/src/server/store.ts';
import { newId } from '../../packages/db/src/id.ts';
import type { OnlineStepContext, TenantDb } from '../../packages/db/src/index.ts';
import { commitChange } from '../../packages/db/src/index.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type RecordTypeDef,
  SEARCH_FIELD_TYPES,
  syncSearchIndex,
  type TypePolicy,
} from '../../packages/records/src/index.ts';

const PAGE = 200;
const ACTOR = { userId: null, staffId: null, requestId: 'search-backfill' };

/** Reads everything and writes nothing the step needs: the policy of a reader that sees all fields. */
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
async function typesOf(db: TenantDb, source: LayerSource): Promise<RecordTypeDef[]> {
  const published = await getPublished(db);
  if (!published) return [];
  const layers = await layersOf(published.pins, source);
  return toSchemaView(effectiveConfig({ layers, doc: published.doc })).types;
}

/**
 * Indexes the records of one tenant; returns how many rows it looked at. `source` says where its
 * layers are read (default the role of the process); `_platform` is of the older form of the call.
 */
export async function backfillTenant(
  db: TenantDb,
  _platform: Platform,
  source: LayerSource = {},
): Promise<number> {
  const types = await typesOf(db, source);
  const store = createRecordStore({
    db,
    schema: { types },
    policy: readEverything(),
    actor: ACTOR,
  });
  let seen = 0;
  for (const type of types) {
    if (!type.fields.some((f) => SEARCH_FIELD_TYPES.includes(f.type))) continue;
    let cursor: string | undefined;
    do {
      const page = await store.list({
        typeId: type.id,
        limit: PAGE,
        ...(cursor ? { cursor } : {}),
      });
      if (page.rows.length > 0) {
        await commitChange(db, {
          actor: ACTOR,
          action: 'search.reindex',
          object: { kind: 'search_index', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async (tx) => {
            for (const row of page.rows) {
              await syncSearchIndex(tx, type, row.id, row.values, { ifMissing: true });
            }
            return page.rows.length;
          },
          audit: (rows) => ({ typeId: type.id, rows }),
          events: (rows) => [{ topic: 'search.indexed', payload: { typeId: type.id, rows } }],
        });
        seen += page.rows.length;
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }
  return seen;
}

/**
 * The whole step: every active tenant in id order, resuming after the last finished one. The
 * step file is loaded through `tsImport`, so this module and its `commitChange` are a separate
 * copy of `packages/db` that does not accept the runner's handle (`forEachTenant`'s `db`): the
 * handle of each tenant is opened here, in this copy, on the runner's target.
 */
export async function backfillSearchIndex(ctx: OnlineStepContext): Promise<void> {
  const source: LayerSource = { role: 'migrator', env: ctx.env };
  await ctx.forEachTenant(async (_db, tenantId) => {
    await backfillTenant(tenantDbFor(tenantId, 'migrator', ctx.env), ctx.platform, source);
  });
}

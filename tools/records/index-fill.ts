// The online step 0101_launch_record_index_fill (packages/db/online): fills the shared record
// index for the records that existed before it, for the first release. Later flags are picked up
// by the daily pass 1 of the job `record-index-fill`; both call the same two functions of the
// record store (`ensureRecordIndexFields`, `fillRecordIndex`).
// 1. Pass 1, every tenant with a published configuration (`ctx.forEachTenant`, resumable): a state
//    row for every flagged, supported field. Then the state `{ pass: 2 }` is saved.
// 2. One wait until the newest not-ready state row pass 1 saw is 60 seconds old (none when it left
//    none), so the fill of no tenant waits on its own.
// 3. Pass 2, every tenant: the fill with an unlimited budget until it is done. A state row made
//    later by a write is held by the 60-second rule: the fill says `waiting`, and the step sleeps
//    until it is due. A call that made no progress and is not waiting ends the tenant, so the step
//    never loops. A run resumed with the state `{ pass: 2 }` skips pass 1 and the wait.
// Each page is one `commitChange`, so a stop anywhere loses nothing: `fill_after` and the tenant
// cursor of `forEachTenant` say where to continue. Tools only, like tools/search/backfill.ts: the
// handle of each tenant is opened here with `tenantDbFor(tenantId, 'migrator', ctx.env)`, in the
// copy of `packages/db` the step file was loaded with.
import { effectiveConfig, toSchemaView } from '../../packages/config/src/index.ts';
import { getPublished } from '../../packages/config/src/server/tenant-store.ts';
import type { OnlineStepContext, TenantDb } from '../../packages/db/src/index.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import {
  ensureRecordIndexFields,
  FILL_DELAY_MS,
  type FillBudget,
  fillRecordIndex,
  type SchemaView,
} from '../../packages/records/src/index.ts';

export interface FillStepOptions {
  /** The clock; default the real time. */
  now?: () => Date;
  /** Waits `ms` milliseconds; default a timer. */
  sleep?: (ms: number) => Promise<void>;
}

type Platform = OnlineStepContext['platform'];

const UNLIMITED: FillBudget = {
  remainingMs: () => Number.POSITIVE_INFINITY,
  expired: () => false,
};
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The record types of the published configuration of a tenant; null before it has one. */
async function schemaOf(
  db: TenantDb,
  platform: Platform,
  layers: Map<string, unknown>,
): Promise<SchemaView | null> {
  const published = await getPublished(db);
  if (!published) return null;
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
  return toSchemaView(effectiveConfig({ layers: stack, doc: published.doc }));
}

/** The `created_at` (epoch milliseconds) of the newest or oldest not-ready state row; null when none. */
async function openRowAt(db: TenantDb, which: 'max' | 'min'): Promise<number | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ at: string | null }>(
      `select (extract(epoch from ${which}(created_at)) * 1000)::text as at
         from tenant.record_index_fields where tenant_id = $1::uuid and not ready`,
      [db.tenantId],
    ),
  );
  return row?.at == null ? null : Number(row.at);
}

/** Fills one tenant until no fillable not-ready state row is left. */
export async function fillTenant(
  db: TenantDb,
  view: SchemaView,
  options: FillStepOptions = {},
): Promise<void> {
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? realSleep;
  for (;;) {
    const result = await fillRecordIndex(db, view, UNLIMITED, options.now ? { now } : {});
    if (result.done) return;
    if (result.waiting) {
      const oldest = await openRowAt(db, 'min');
      const due = oldest === null ? 0 : oldest + FILL_DELAY_MS - now().getTime();
      await sleep(Math.min(FILL_DELAY_MS, Math.max(1_000, due)));
      continue;
    }
    // An unlimited budget never stops a fill early; a call without progress ends the tenant.
    if (result.pages === 0) return;
  }
}

const inPass2 = (state: OnlineStepContext['state']): boolean =>
  typeof state === 'object' && state !== null && !Array.isArray(state) && state.pass === 2;

/** The whole step: pass 1 for every tenant, one wait, pass 2 for every tenant. */
export async function fillRecordIndexStep(
  ctx: OnlineStepContext,
  options: FillStepOptions = {},
): Promise<void> {
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? realSleep;
  const layers = new Map<string, unknown>();
  const dbOf = (tenantId: string) => tenantDbFor(tenantId, 'migrator', ctx.env);

  if (!inPass2(ctx.state)) {
    let newest: number | null = null;
    await ctx.forEachTenant(async (_db, tenantId) => {
      const db = dbOf(tenantId);
      const view = await schemaOf(db, ctx.platform, layers);
      if (!view) return;
      await ensureRecordIndexFields(db, view);
      const at = await openRowAt(db, 'max');
      if (at !== null && (newest === null || at > newest)) newest = at;
    });
    await ctx.saveState({ pass: 2 });
    if (newest !== null) {
      const wait = newest + FILL_DELAY_MS - now().getTime();
      if (wait > 0) await sleep(wait);
    }
  }

  await ctx.forEachTenant(async (_db, tenantId) => {
    const db = dbOf(tenantId);
    const view = await schemaOf(db, ctx.platform, layers);
    if (!view) return;
    await fillTenant(db, view, options);
  });
}

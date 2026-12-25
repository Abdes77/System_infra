// K1, the online steps of the configuration storage (docs/design/part-04.md 5, case 7): two
// customized tenants in one database, with the same object ids and different entries, are moved
// by step 0400 and converted by step 0401 as `pnpm db:online` loads them. Afterwards each
// tenant's versions, rows and draft rows hold only its own entries, compared with what its
// documents held before (a patch entry of 0401 makes, on the template, exactly the body the
// tenant's own override had), and nothing of the other tenant: every row the tenant sees names
// it, and no text of the other tenant appears.
import './faults.ts';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigDoc, LiveObject, PatchEntry } from '../../../config/src/contract.ts';
import { patchedObject } from '../../../config/src/format/stack.ts';
import { effectiveConfig, isPatchEntry } from '../../../config/src/index.ts';
import { getPublished, getStoredDraft } from '../../../config/src/server/index.ts';
import { layersOf } from '../../../config/src/server/tenant-store.ts';
import { purgeTenants, type Tenant } from '../../../config/test/contract/helpers.ts';
import {
  asTenantAdmin,
  buildStorage1,
  type ConvertFixture,
  convertFixture,
  publishConvertTemplates,
  readsOf,
} from '../../../config/test/server/convert-support.ts';
import { loadSteps } from '../../../db/src/online.ts';
import { platformApi } from '../../../db/src/platform-api.ts';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';

/**
 * The steps `ids` as `pnpm db:online` loads them (`loadSteps`), from a directory that holds only
 * links to their files: the step directory itself would load every other step with its packages.
 */
async function stepsOf(...ids: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'online-step-'));
  try {
    for (const id of ids) {
      symlinkSync(resolve(__dirname, `../../../db/online/${id}.ts`), join(dir, `${id}.ts`));
    }
    return await loadSteps(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The fixture with every text of a label map marked as the tenant's: `Deals of B`. */
function markedAs(fx: ConvertFixture, mark: string): ConvertFixture {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = k === 'en' && typeof v === 'string' ? `${v} ${mark}` : walk(v);
      }
      return out;
    }
    return value;
  };
  return walk(fx) as ConvertFixture;
}

/** Every entry the tenant's documents and draft held before, as JSON text. */
const entriesOf = (docs: (ConfigDoc | null | undefined)[]) =>
  new Set(docs.flatMap((d) => d?.objects ?? []).map((o) => JSON.stringify(o)));
/** The same object with its keys in one order, for a comparison of JSON text. */
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
};
const text = (value: unknown) => JSON.stringify(canonical(value));

let a: Tenant;
let b: Tenant;
const fixture = 'open-draft';

beforeAll(async () => {
  await publishConvertTemplates();
  a = await buildStorage1(markedAs(convertFixture(fixture), 'of A'));
  b = await buildStorage1(markedAs(convertFixture(fixture), 'of B'));
}, 120_000);
afterAll(() => purgeTenants());

/** The live objects below the tenant's published version, by id. */
async function belowOf(t: Tenant): Promise<Map<string, LiveObject>> {
  const published = await getPublished(t.db);
  const layers = await layersOf(published?.pins ?? []);
  const live = effectiveConfig({ layers, doc: { schemaVersion: 2, objects: [] } }).objects;
  return new Map(live.map((o) => [o.id, o]));
}

/** What a person sees of a stack: per live object its kind, key and body. */
async function seenOf(t: Tenant) {
  const published = await getPublished(t.db);
  const layers = await layersOf(published?.pins ?? []);
  const stored = await getStoredDraft(t.db);
  const live = (doc: ConfigDoc | null) =>
    doc &&
    effectiveConfig({ layers, doc })
      .objects.map((o) => text({ id: o.id, kind: o.kind, key: o.key, body: o.body }))
      .sort();
  return { published: live(published?.doc ?? null), draft: live(stored) };
}

describe('config conversion (steps 0400 and 0401) between two tenants', () => {
  it("online steps 0400_config_object_rows and 0401_config_overrides: each tenant's versions and rows hold only its own entries", async () => {
    const before = { a: await readsOf(a), b: await readsOf(b) };
    const own = {
      a: entriesOf([...before.a.versions.values(), before.a.draft?.doc]),
      b: entriesOf([...before.b.versions.values(), before.b.draft?.doc]),
    };
    const seen = { a: await seenOf(a), b: await seenOf(b) };
    const steps = await stepsOf('0400_config_object_rows', '0401_config_overrides');
    expect(steps.map((s) => s.id)).toEqual(['0400_config_object_rows', '0401_config_overrides']);
    const log = console.log;
    console.log = () => {};
    const states: unknown[] = [];
    try {
      for (const step of steps) {
        await step.run({
          state: null,
          async saveState(state) {
            states.push(state);
          },
          platform: platformApi('migrator'),
          env: process.env,
          async forEachTenant(fn) {
            for (const t of [a, b]) await fn(tenantDbFor(t.tenantId, 'migrator'), t.tenantId);
          },
        });
      }
    } finally {
      console.log = log;
    }
    // No tenant failed or was skipped.
    expect(states).toEqual([]);

    for (const [name, t, other] of [
      ['a', a, 'of B'],
      ['b', b, 'of A'],
    ] as const) {
      const mine = new Set([...own[name]].map((e) => text(JSON.parse(e))));
      const below = await belowOf(t);
      /** The tenant's own bodies of an object, from its documents before. */
      const bodiesOf = (objectId: string) =>
        [...own[name]]
          .map((e) => JSON.parse(e) as { id: string; body?: unknown })
          .filter((o) => o.id === objectId && o.body !== undefined)
          .map((o) => text(o.body));
      let patches = 0;
      const rows = await asTenantAdmin(t, async (c) => ({
        revs: await c.query(
          `select tenant_id::text as tenant, object_id::text as id, entry
             from tenant.config_object_revs`,
        ),
        drafts: await c.query(
          `select tenant_id::text as tenant, object_id::text as id, entry
             from tenant.config_draft_entries`,
        ),
        versions: await c.query(
          `select tenant_id::text as tenant, doc::text as doc from tenant.config_versions`,
        ),
        state: await c.query(`select tenant_id::text as tenant, storage from tenant.config_state`),
      }));
      expect(rows.revs.length, `${name} has rows`).toBeGreaterThan(0);
      expect(rows.drafts.length, `${name} has draft rows`).toBeGreaterThan(0);
      expect(rows.state).toEqual([{ tenant: t.tenantId, storage: 2 }]);
      for (const row of [...rows.revs, ...rows.drafts, ...rows.versions]) {
        expect(row.tenant, `a row of ${name} names its tenant`).toBe(t.tenantId);
      }
      for (const row of [...rows.revs, ...rows.drafts]) {
        if (row.entry === null) continue;
        expect(JSON.stringify(row.entry)).not.toContain(other);
        const entry = row.entry as PatchEntry;
        if (isPatchEntry(entry)) {
          // A patch entry of 0401: on the template it makes the tenant's own body, no other.
          patches += 1;
          expect(entry.id).toBe(row.id);
          const made = patchedObject(entry, below.get(entry.id));
          expect(made, `${name}: the patch of ${row.id} applies`).not.toBeNull();
          expect(bodiesOf(row.id), `${name}: patch ${row.id} makes its own body`).toContain(
            text(made?.body),
          );
          continue;
        }
        expect(mine.has(text(row.entry)), `${name}: entry ${row.id} is one of its own`).toBe(true);
      }
      expect(patches, `${name} has patch entries`).toBeGreaterThan(0);
      for (const row of rows.versions) expect(String(row.doc)).not.toContain(other);
      // Every version from before reads back as before; what the tenant sees is unchanged.
      const after = await readsOf(t);
      for (const [version, doc] of before[name].versions) {
        expect(after.versions.get(version), `${name}: version ${version}`).toEqual(doc);
      }
      expect(after.versions.size).toBe(before[name].versions.size + 1);
      expect(await seenOf(t)).toEqual(seen[name]);
    }
  });
});

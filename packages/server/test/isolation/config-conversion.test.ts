// K1, the online step that moves configurations to rows (docs/design/part-04.md 5, case 7): two
// customized tenants in one database, with the same object ids and different entries, are moved
// by step 0400 as `pnpm db:online` loads it. Afterwards each tenant's versions, rows and draft
// rows hold only its own entries, compared with what its documents held before, and nothing of
// the other tenant: every row the tenant sees names it, and no text of the other tenant appears.
import './faults.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigDoc } from '../../../config/src/contract.ts';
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

describe('config conversion (step 0400) between two tenants', () => {
  it("online step 0400_config_object_rows: each tenant's versions and rows hold only its own entries", async () => {
    const before = { a: await readsOf(a), b: await readsOf(b) };
    const own = {
      a: entriesOf([...before.a.versions.values(), before.a.draft?.doc]),
      b: entriesOf([...before.b.versions.values(), before.b.draft?.doc]),
    };
    const step = (await loadSteps()).find((s) => s.id === '0400_config_object_rows');
    expect(step).toBeDefined();
    const log = console.log;
    console.log = () => {};
    try {
      await step?.run({
        state: null,
        async saveState() {},
        platform: platformApi('migrator'),
        env: process.env,
        async forEachTenant(fn) {
          for (const t of [a, b]) await fn(tenantDbFor(t.tenantId, 'migrator'), t.tenantId);
        },
      });
    } finally {
      console.log = log;
    }

    for (const [name, t, other] of [
      ['a', a, 'of B'],
      ['b', b, 'of A'],
    ] as const) {
      const mine = new Set([...own[name]].map((e) => text(JSON.parse(e))));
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
        expect(mine.has(text(row.entry)), `${name}: entry ${row.id} is one of its own`).toBe(true);
        expect(JSON.stringify(row.entry)).not.toContain(other);
      }
      for (const row of rows.versions) expect(String(row.doc)).not.toContain(other);
      // And each reads back as before.
      expect(await readsOf(t)).toEqual(before[name]);
    }
  });
});

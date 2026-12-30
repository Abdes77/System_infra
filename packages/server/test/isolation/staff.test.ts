// K1, the staff boundary: a session of the client app is refused every procedure of the staff
// contract (401), and the staff role `support` is refused every procedure outside its permissions
// (403) without a `platform.staff_audit` row. Both lists are generated from the staff contract
// and the staff roles, so a procedure added to the contract is attacked at once. The staff
// procedures that read one tenant's database answer with that tenant's rows alone
// (`recordStorage.tenant`, T02BS17; `totalsRollups.*`, TS9BS11).
import './faults.ts';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_ROLES,
} from '../../../api-contract-admin/src/index.ts';
import { staffApp } from '../../../server-admin/src/testing.ts';
import { adminTestApp, useOwnDatabase } from '../../../server-admin/test/staff-tasks/beside.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { PLAN } from './world.ts';

useOwnDatabase();

type Schema = { type?: string; properties?: Record<string, Schema>; required?: string[] };

/** The smallest valid value of a JSON Schema made of objects, strings, numbers, booleans, arrays. */
function sample(schema: Schema | null): unknown {
  if (!schema) return undefined;
  switch (schema.type) {
    case 'object':
      return Object.fromEntries(
        (schema.required ?? []).map((k) => [k, sample(schema.properties?.[k] ?? {})]),
      );
    case 'string':
      return 'x';
    case 'integer':
    case 'number':
      return 1;
    case 'boolean':
      return true;
    case 'array':
      return [];
    default:
      return null;
  }
}

const procedures = contractToJson(adminContract).procedures.map((p) => ({
  path: p.path,
  meta: p.meta as unknown as AdminMeta,
  input: sample(p.input as Schema | null),
}));
const supportHolds = (permission: string): boolean =>
  (STAFF_ROLES.support as readonly string[]).includes(permission);

let client: TestSession;
beforeAll(async () => {
  const email = `staff.attacker.${crypto.randomUUID().slice(-12)}@example.test`;
  const tenant = await seedTenant({
    subdomain: `k1st${crypto.randomUUID().replaceAll('-', '').slice(-12)}`,
    plan: PLAN,
    users: [email],
  });
  client = await signInAs(email, tenant.host);
}, 120_000);

describe('the staff boundary', () => {
  const staff = staffApp();
  it('reads the staff contract', () => {
    expect(procedures.length).toBeGreaterThan(0);
  });
  for (const p of procedures) {
    it(`staff procedure ${p.path}: a session of the client app is refused (401)`, async () => {
      const res = await staff.call(p.path, p.input, client.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(401);
    });
  }
  for (const p of procedures.filter((x) => !supportHolds(x.meta.permission))) {
    it(`staff procedure ${p.path}: the role support is refused (403), with no audit row`, async () => {
      const written: unknown[] = [];
      const app = adminTestApp({
        session: { staffId: crypto.randomUUID(), roleKey: 'support', secondFactor: true },
        audit: async (entry) => void written.push(entry),
      });
      const res = await app.call(p.path, p.input);
      expect(res.status, JSON.stringify(res.data)).toBe(403);
      expect(written).toEqual([]);
    });
  }
});

describe('the staff procedures that read one tenant', () => {
  const made: string[] = [];
  afterAll(async () => {
    for (const id of made) await purgeTenant(id);
  });

  /** A tenant in `layout` with one counted type and one field being indexed, all its own. */
  async function storedTenant(layout: 'legacy' | 'split', count: number) {
    const t = await createTestTenant();
    made.push(t.tenantId);
    await setRecordStorage(t.tenantId, layout);
    const own = { typeId: crypto.randomUUID(), fieldId: crypto.randomUUID(), count };
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
         values ($1::uuid, $2::uuid, $3::bigint, now())`,
        [t.tenantId, own.typeId, String(count)],
      );
      await c.query(
        `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, created_at)
         values ($1::uuid, $2::uuid, $3::uuid, false, now())`,
        [t.tenantId, own.typeId, own.fieldId],
      );
      await c.query('commit');
    });
    return { ...t, layout, own };
  }

  /** A tenant with one definition of stored totals of its own, with counts no other has. */
  async function tenantWithRollup(count: number) {
    const t = await createTestTenant();
    made.push(t.tenantId);
    const own = { id: crypto.randomUUID(), typeId: crypto.randomUUID(), count };
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into tenant.totals_rollups (tenant_id, id, type_id, grain, def_hash, source,
           cursor_txid, member_count)
         values ($1::uuid, $2::uuid, $3::uuid, 'none', 'k1', 'plan', 0, $4::bigint)`,
        [t.tenantId, own.id, own.typeId, String(count)],
      );
      await c.query('commit');
    });
    return { ...t, own };
  }

  it("staff procedures totalsRollups.*: list the named tenant's rollups alone, and refuse another tenant's id", async () => {
    const a = await tenantWithRollup(731_593);
    const b = await tenantWithRollup(842_617);
    const app = adminTestApp({
      session: { staffId: crypto.randomUUID(), roleKey: 'owner', secondFactor: true },
      audit: async () => {},
    });
    const listed = async (tenantId: string) => {
      const res = await app.call('totalsRollups.tenant', { tenantId });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data;
    };
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      const before = await listed(theirs.tenantId);
      const data = await listed(mine.tenantId);
      expect(data).toMatchObject({
        rollups: [{ id: mine.own.id, typeId: mine.own.typeId, memberCount: mine.own.count }],
      });
      const text = JSON.stringify(data);
      for (const value of [theirs.own.id, theirs.own.typeId, String(theirs.own.count)]) {
        expect(text).not.toContain(value);
      }
      const ids = { tenantId: mine.tenantId, rollupId: theirs.own.id };
      for (const [procedure, input] of [
        ['totalsRollups.rebuild', ids],
        ['totalsRollups.setEnabled', { ...ids, enabled: false }],
        ['totalsRollups.setEnabled', { ...ids, enabled: true }],
      ] as const) {
        const res = await app.call(procedure, input);
        expect(res.status, JSON.stringify(res.data)).toBe(404);
      }
      expect(await listed(theirs.tenantId)).toEqual(before);
    }
  }, 60_000);

  it("staff procedure recordStorage.tenant: answers with the named tenant's layout, counts and fields being indexed, never another tenant's", async () => {
    const a = await storedTenant('legacy', 731_591);
    const b = await storedTenant('split', 842_613);
    const app = adminTestApp({
      session: { staffId: crypto.randomUUID(), roleKey: 'support', secondFactor: true },
    });
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      const res = await app.call('recordStorage.tenant', { tenantId: mine.tenantId });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({
        records: mine.layout,
        types: [{ typeId: mine.own.typeId, key: null, count: mine.own.count }],
        filling: [{ typeId: mine.own.typeId, fieldId: mine.own.fieldId }],
      });
      const text = JSON.stringify(res.data);
      for (const value of [theirs.own.typeId, theirs.own.fieldId, String(theirs.own.count)]) {
        expect(text).not.toContain(value);
      }
    }
  }, 60_000);
});

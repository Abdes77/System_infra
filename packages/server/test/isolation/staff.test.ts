// K1, the staff boundary: a session of the client app is refused every procedure of the staff
// contract (401), and the staff role `support` is refused every procedure outside its permissions
// (403) without a `platform.staff_audit` row. Both lists are generated from the staff contract
// and the staff roles, so a procedure added to the contract is attacked at once.
import './faults.ts';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type AdminMeta,
  adminContract,
  contractToJson,
  STAFF_ROLES,
} from '../../../api-contract-admin/src/index.ts';
import { adminTestApp, staffApp } from '../../../server-admin/src/testing.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { PLAN } from './world.ts';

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

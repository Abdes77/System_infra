// `staff.sites.*` (TWS12S02): who may call what, what a call takes, and that no answer has a field for a
// person, a visitor, an entry or an order of the company.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { adminContract, contractToJson, STAFF_ROLES, siteStopCodeSchema } from '../src/index.ts';

const { sites } = adminContract.staff;
const inputOf = (procedure: unknown): z.ZodType =>
  (procedure as { '~orpc': { inputSchema: z.ZodType } })['~orpc'].inputSchema;
const own = contractToJson(adminContract).procedures.filter((p) =>
  p.path.startsWith('staff.sites.'),
);

/** The names of all fields in a JSON schema, at any depth. */
const fieldsOf = (schema: unknown): string[] => {
  if (schema === null || typeof schema !== 'object') return [];
  if (Array.isArray(schema)) return schema.flatMap(fieldsOf);
  return Object.entries(schema).flatMap(([key, value]) => [
    ...(key === 'properties' ? Object.keys(value as object) : []),
    ...fieldsOf(value),
  ]);
};

describe('staff.sites', () => {
  it('reads with sites.read, stops with sites.manage, and the switch has a permission of its own', () => {
    expect(
      Object.fromEntries(
        own.map((p) => [p.path, (p.meta as unknown as { permission: string }).permission]),
      ),
    ).toEqual({
      'staff.sites.list': 'sites.read',
      'staff.sites.get': 'sites.read',
      'staff.sites.stop': 'sites.manage',
      'staff.sites.endStop': 'sites.manage',
      'staff.sites.getSwitch': 'sites.read',
      'staff.sites.switch': 'sites.switch',
    });
    expect(STAFF_ROLES.support).toContain('sites.read');
    expect(STAFF_ROLES.support).not.toContain('sites.manage');
    expect(STAFF_ROLES.support).not.toContain('sites.switch');
  });

  it('names a website by its tenant and its id, never by the id alone', () => {
    const tenantId = '0190f200-0000-7000-8000-00000000c076';
    const more = { code: 'fraud', expectedRev: 1, reason: 'why' };
    for (const procedure of [sites.get, sites.stop, sites.endStop]) {
      const input = inputOf(procedure);
      expect(input.safeParse({ siteId: tenantId, ...more }).success).toBe(false);
      expect(input.safeParse({ tenantId, ...more }).success).toBe(false);
      expect(input.safeParse({ tenantId, siteId: tenantId, ...more }).success).toBe(true);
    }
  });

  it('stops with one of seven codes; the switch needs the state the person saw', () => {
    expect(siteStopCodeSchema.options).toHaveLength(7);
    const named = { tenantId: 't', siteId: 's', reason: 'why' };
    expect(inputOf(sites.stop).safeParse({ ...named, code: 'fake_bank' }).success).toBe(false);
    expect(inputOf(sites.switch).safeParse({ on: false, reason: 'why' }).success).toBe(false);
  });

  it('no answer has a field for a person, a visitor, a record or a page somebody came to', () => {
    const fields = new Set(own.flatMap((p) => fieldsOf(p.output)));
    expect(fields).toContain('lastYes');
    expect(
      [...fields].filter((f) => /user|visitor|record|source|landing|page|email/i.test(f)),
    ).toEqual([]);
  });
});

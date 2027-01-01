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
  it('reads with sites.read, stops with sites.manage, and the switch and the main domain have permissions of their own', () => {
    expect(
      Object.fromEntries(
        own.map((p) => [p.path, (p.meta as unknown as { permission: string }).permission]),
      ),
    ).toEqual({
      'staff.sites.list': 'sites.read',
      'staff.sites.get': 'sites.read',
      'staff.sites.look': 'sites.manage',
      'staff.sites.clear': 'sites.manage',
      'staff.sites.stop': 'sites.manage',
      'staff.sites.endStop': 'sites.manage',
      'staff.sites.giveMainDomain': 'sites.mainDomain',
      'staff.sites.reports.list': 'sites.read',
      'staff.sites.reports.close': 'sites.manage',
      'staff.sites.build': 'sites.manage',
      'staff.sites.getSwitch': 'sites.read',
      'staff.sites.switch': 'sites.switch',
    });
    expect(STAFF_ROLES.support).toContain('sites.read');
    expect(STAFF_ROLES.support).not.toContain('sites.manage');
    expect(STAFF_ROLES.support).not.toContain('sites.switch');
    expect(STAFF_ROLES.support).not.toContain('sites.mainDomain');
  });

  it('names a website by its tenant and its id, never by the id alone', () => {
    const tenantId = '0190f200-0000-7000-8000-00000000c076';
    const more = {
      ...{ code: 'fraud', expectedRev: 1, on: true, reason: 'why' },
      ...{ versionId: 'v', flagId: 'f' },
    };
    const { get, look, clear, stop, endStop, giveMainDomain } = sites;
    for (const procedure of [get, look, clear, stop, endStop, giveMainDomain]) {
      const input = inputOf(procedure);
      expect(input.safeParse({ siteId: tenantId, ...more }).success).toBe(false);
      expect(input.safeParse({ tenantId, ...more }).success).toBe(false);
      expect(input.safeParse({ tenantId, siteId: tenantId, ...more }).success).toBe(true);
    }
  });

  it('a clearing names the version and the flag the person saw, and why', () => {
    const named = { tenantId: 't', siteId: 's', versionId: 'v', flagId: 'f', reason: 'why' };
    expect(inputOf(sites.clear).safeParse(named).success).toBe(true);
    for (const missing of ['versionId', 'flagId', 'reason'] as const) {
      const { [missing]: _, ...rest } = named;
      expect(inputOf(sites.clear).safeParse(rest).success, missing).toBe(false);
    }
  });

  it('stops with one of seven codes; the switch needs the state the person saw', () => {
    expect(siteStopCodeSchema.options).toHaveLength(7);
    const named = { tenantId: 't', siteId: 's', reason: 'why' };
    expect(inputOf(sites.stop).safeParse({ ...named, code: 'fake_bank' }).success).toBe(false);
    expect(inputOf(sites.switch).safeParse({ on: false, reason: 'why' }).success).toBe(false);
  });

  it('the main domain is given or taken: no input names a domain, and one that is sent is dropped', () => {
    const input = inputOf(sites.giveMainDomain);
    const given = { tenantId: 't', siteId: 's', on: true, reason: 'why' };
    expect(fieldsOf(own.find((p) => p.path.endsWith('.giveMainDomain'))?.input).sort()).toEqual(
      Object.keys(given).sort(),
    );
    const more = { domain: 'app.example.test', hostname: 'app.example.test', hostnames: ['x'] };
    expect(input.parse({ ...given, ...more })).toEqual(given);
    for (const on of [undefined, null, 'true', 1]) {
      expect(input.safeParse({ ...given, on }).success, String(on)).toBe(false);
    }
  });

  it('no answer has a field for a person, a visitor, a record or a page somebody came to', () => {
    // `look` shows the website's own document by page: its fields are these and no other.
    const look = own.find((p) => p.path === 'staff.sites.look');
    expect([...new Set(fieldsOf(look?.output))].sort()).toEqual(
      ['codes', 'code', 'cut', 'findings', 'flagId', 'key', 'links', 'number', 'page', 'pages']
        .concat(['section', 'text', 'texts', 'versionId', 'waits'])
        .sort(),
    );
    // A report is what a stranger typed, and says what page they were on: these fields and no other.
    const reports = own.filter((p) => p.path.startsWith('staff.sites.reports.'));
    expect(reports).toHaveLength(2);
    expect([...new Set(reports.flatMap((p) => fieldsOf(p.output)))].sort()).toEqual(
      ['at', 'doneAt', 'doneBy', 'email', 'id', 'mainAddress', 'newSender', 'nextCursor', 'note']
        .concat(['page', 'private', 'reason', 'reports', 'siteId', 'state', 'suspect'])
        .concat(['tenantId', 'tenantName', 'text', 'versionId'])
        .sort(),
    );
    const fields = new Set(
      own.filter((p) => p !== look && !reports.includes(p)).flatMap((p) => fieldsOf(p.output)),
    );
    expect(fields).toContain('lastYes');
    expect(
      [...fields].filter((f) => /user|visitor|record|source|landing|page|email/i.test(f)),
    ).toEqual([]);
  });
});

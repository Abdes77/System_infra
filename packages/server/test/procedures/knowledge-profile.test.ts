// The business profile's procedures (step TWS5S08, Q45.502): who may call them (the feature key
// `knowledge.core`, the grant `customize`), every field written and answered as a person's own,
// a field cleared with null, a stale version `CONFLICT`, a wrong value `VALIDATION` at
// `fields.<name>` with nothing written, an input that cannot say where a value came from, name a
// tenant or add a field, and a person's value kept when the web is read afterwards.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { PROFILE_FIELDS } from '@erp/knowledge';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProfile, saveProfile } from '../../src/knowledge/profile.ts';
import type { TestSession } from '../../src/testing.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Field {
  value: unknown;
  from: string;
  url: string | null;
  at: string;
}
interface Profile {
  version: number | null;
  fields: Record<string, Field>;
}
interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const GET = 'knowledge.profile.get';
const UPDATE = 'knowledge.profile.update';
const PAGE = 'https://example.test/contact';
const CLOSED = {
  monday: [],
  tuesday: [],
  wednesday: [],
  thursday: [],
  friday: [],
  saturday: [],
  sunday: [],
};
/** A valid value of every field, as the store keeps it. */
const VALUES = {
  names: ['Acme Plumbing', 'Acme'],
  legalName: 'Acme Plumbing Ltd',
  registerNumber: 'HRB 1234',
  vatNumber: 'DE123456789',
  address: {
    lines: ['1 Main Street'],
    postalCode: '10115',
    city: 'Berlin',
    region: null,
    country: 'DE',
  },
  phone: '+1 555 010 0100',
  email: 'info@example.test',
  hours: { ...CLOSED, monday: [{ open: '08:00', close: '17:00' }] },
  languages: ['en', 'de'],
  colors: ['#0a0b0c'],
  logoId: newId(),
  social: ['https://social.example.test/acme'],
};

const app = testApp();
let ws: Workspace;
/** A second workspace with the same key. */
let other: Workspace;
/** `knowledge.crawl` without `knowledge.core`. */
let crawlOnly: Workspace;

const call = <T = Profile>(path: string, input?: unknown, w: Workspace = ws, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));
const issuesOf = (data: unknown) =>
  ((data as Refusal).data?.issues ?? []).map((i) => [i.path, i.code]);

/** Runs SQL in the workspace as the migrator (`$1` is the tenant id). */
const sql = <R = Record<string, unknown>>(w: Workspace, text: string): Promise<R[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = (await c.query(text, [w.tenantId])) as R[];
    await c.query('commit');
    return rows;
  });
const storedRows = (w: Workspace) =>
  sql<{ version: number; fields: Record<string, Field>; updated_by: string }>(
    w,
    `select version, fields, updated_by::text from tenant.knowledge_profile
      where tenant_id = $1::uuid`,
  );
const auditRows = (w: Workspace) =>
  sql<{ action: string; actor_user_id: string; detail: unknown }>(
    w,
    `select action, actor_user_id::text, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_profile' order by at, id`,
  );
/** What a call leaves behind: the row and the number of audit rows. */
const traces = async (w: Workspace) => ({
  rows: await storedRows(w),
  audit: (await auditRows(w)).length,
});

/** Writes the first profile and answers it. */
async function first(fields: Record<string, unknown>): Promise<Profile> {
  const res = await call(UPDATE, { expectedVersion: null, fields });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

beforeAll(async () => {
  [ws, other, crawlOnly] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  // The runtime of a tenant is cached by the request path: the keys are set before any call.
  await Promise.all([
    grantFeatures(ws.tenantId, ['knowledge.core']),
    grantFeatures(other.tenantId, ['knowledge.core']),
    grantFeatures(crawlOnly.tenantId, ['knowledge.crawl']),
  ]);
}, 120_000);

/** Every case starts without a profile. */
beforeEach(async () => {
  for (const w of [ws, other]) {
    await sql(w, 'delete from tenant.knowledge_profile where tenant_id = $1::uuid');
  }
});

describe('who may read and change the profile', () => {
  it('answers NOT_FOUND without knowledge.core and writes nothing', async () => {
    const input = { expectedVersion: null, fields: { phone: VALUES.phone } };
    expect((await call(GET, undefined, crawlOnly)).status).toBe(404);
    expect((await call(UPDATE, input, crawlOnly)).status).toBe(404);
    expect(await storedRows(crawlOnly)).toEqual([]);
  });

  it('answers FORBIDDEN to every member without customize, shows nothing and writes nothing', async () => {
    await first({ phone: VALUES.phone });
    const before = await traces(ws);
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const { session } = ws.members[role];
      const read = await call(GET, undefined, ws, session);
      const input = { expectedVersion: 1, fields: { phone: null } };
      const write = await call(UPDATE, input, ws, session);
      expect([read.status, write.status], role).toEqual([403, 403]);
      expect(JSON.stringify(read.data), role).not.toContain(VALUES.phone);
    }
    expect(await traces(ws)).toEqual(before);
  });
});

describe('knowledge.profile.get and .update', () => {
  it('answers no version and no field before the first write', async () => {
    const res = await call(GET);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ version: null, fields: {} });
  });

  it("writes every field as a person's own, and get answers the same; no answer names the person", async () => {
    expect(Object.keys(VALUES).sort()).toEqual([...PROFILE_FIELDS].sort());
    const audited = (await auditRows(ws)).length;
    const start = Date.now();
    const written = await first(VALUES);
    expect(written).toEqual({
      version: 1,
      fields: Object.fromEntries(
        Object.entries(VALUES).map(([name, value]) => [
          name,
          { value, from: 'person', url: null, at: expect.any(String) },
        ]),
      ),
    });
    const at = Date.parse(written.fields.phone?.at as string);
    expect(at).toBeGreaterThanOrEqual(start);
    expect(at).toBeLessThanOrEqual(Date.now());

    const read = await call(GET);
    expect(read.data).toEqual(written);
    for (const m of Object.values(ws.members)) {
      expect(JSON.stringify([written, read.data])).not.toContain(m.userId);
    }
    // The one who called is the actor of the one audit row, which holds no value.
    const { userId } = ws.members.admin;
    expect((await storedRows(ws))[0]?.updated_by).toBe(userId);
    const audit = (await auditRows(ws)).slice(audited);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'knowledge.profile.update', actor_user_id: userId });
    expect(JSON.stringify(audit[0]?.detail)).not.toContain('Acme');
  });

  it('answers the tidied value', async () => {
    const written = await first({ names: ['  Acme\n Plumbing '], colors: ['#ABCDEF'] });
    expect(written.fields.names?.value).toEqual(['Acme Plumbing']);
    expect(written.fields.colors?.value).toEqual(['#abcdef']);
  });

  it('clears a field with null and leaves the fields that are not named', async () => {
    const written = await first({ phone: VALUES.phone, email: VALUES.email });
    const cleared = await call(UPDATE, { expectedVersion: 1, fields: { phone: null } });
    expect(cleared.status, JSON.stringify(cleared.data)).toBe(200);
    expect(cleared.data).toEqual({ version: 2, fields: { email: written.fields.email } });
    expect((await call(GET)).data).toEqual(cleared.data);
  });

  it('writes nothing for a change that names no field', async () => {
    const before = await traces(ws);
    const none = await call(UPDATE, { expectedVersion: null, fields: {} });
    expect(none.status).toBe(200);
    expect(none.data).toEqual({ version: null, fields: {} });
    expect(await traces(ws)).toEqual(before);
  });

  it('keeps the profiles of two workspaces apart', async () => {
    await first({ phone: VALUES.phone });
    expect((await call(GET, undefined, other)).data).toEqual({ version: null, fields: {} });
  });
});

describe('the refusals', () => {
  it('answers CONFLICT for any version but the one that is there, and writes nothing', async () => {
    const fields = { phone: '+1 555 010 0199' };
    const early = await call<Refusal>(UPDATE, { expectedVersion: 1, fields });
    expect([early.status, early.data.code]).toEqual([409, 'CONFLICT']);
    expect(await storedRows(ws)).toEqual([]);

    await first({ phone: VALUES.phone });
    await call(UPDATE, { expectedVersion: 1, fields: { email: VALUES.email } });
    const before = await traces(ws);
    for (const expectedVersion of [null, 1, 3]) {
      const stale = await call<Refusal>(UPDATE, { expectedVersion, fields });
      expect([stale.status, stale.data.code], String(expectedVersion)).toEqual([409, 'CONFLICT']);
    }
    expect(await traces(ws)).toEqual(before);
  });

  const invalid: Record<keyof typeof VALUES, unknown> = {
    names: [],
    legalName: '   ',
    registerNumber: 'x'.repeat(61),
    vatNumber: '',
    address: { lines: [], postalCode: null, city: null, region: null, country: null },
    phone: '1'.repeat(41),
    email: 'no address',
    hours: { ...CLOSED, monday: [{ open: '17:00', close: '08:00' }] },
    languages: ['not a language'],
    colors: ['red'],
    logoId: 'no-id',
    social: ['http://social.example.test/acme'],
  };
  it.each(Object.entries(invalid))(
    'answers VALIDATION at fields.%s for a wrong value and writes no other field either',
    async (name, value) => {
      const good = name === 'phone' ? { email: VALUES.email } : { phone: VALUES.phone };
      const res = await call<Refusal>(UPDATE, {
        expectedVersion: null,
        fields: { ...good, [name]: value },
      });
      expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
      expect(issuesOf(res.data)).toEqual([[`fields.${name}`, 'knowledge_profile_invalid']]);
      expect(await storedRows(ws)).toEqual([]);
    },
  );

  it('refuses an input of another shape and a missing expectedVersion', async () => {
    const { sunday: _, ...sixDays } = CLOSED;
    for (const input of [
      undefined,
      { fields: { phone: VALUES.phone } },
      { expectedVersion: null },
      { expectedVersion: null, fields: { phone: 5 } },
      { expectedVersion: null, fields: { hours: sixDays } },
    ]) {
      const res = await call<Refusal>(UPDATE, input);
      expect([res.status, res.data.code], JSON.stringify(input)).toEqual([400, 'BAD_REQUEST']);
    }
    expect(await storedRows(ws)).toEqual([]);
  });
});

describe('where a value came from', () => {
  it('an input naming from, url, at, tenantId or an unknown field changes nothing for it', async () => {
    const start = Date.now();
    const says = {
      from: 'website',
      url: PAGE,
      at: '2020-01-01T00:00:00.000Z',
      tenantId: other.tenantId,
      tenant_id: other.tenantId,
    };
    const res = await call(UPDATE, {
      ...says,
      expectedVersion: null,
      fields: { ...says, slogan: 'We fix it', address: { ...VALUES.address, ...says } },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      version: 1,
      fields: {
        address: { value: VALUES.address, from: 'person', url: null, at: expect.any(String) },
      },
    });
    expect(Date.parse(res.data.fields.address?.at as string)).toBeGreaterThanOrEqual(start);
    expect((await storedRows(ws)).map((r) => Object.keys(r.fields))).toEqual([['address']]);
    expect(await storedRows(other)).toEqual([]);
  });

  it('refuses a field given as a value with its origin', async () => {
    const phone = { value: VALUES.phone, from: 'website', url: PAGE };
    const res = await call(UPDATE, { expectedVersion: null, fields: { phone } });
    expect(res.status).toBe(400);
    expect(await storedRows(ws)).toEqual([]);
  });

  it("keeps a person's value, and a field a person cleared, when the web is read afterwards", async () => {
    const actor = { userId: null, staffId: null, requestId: 'knowledge-profile-test' };
    // What the web said first is answered with its origin, and a person replaces it.
    await saveProfile(ws.db, actor, {
      phone: { value: '+1 555 010 0001', from: 'website', url: PAGE },
      email: { value: 'old@example.test', from: 'website', url: PAGE },
    });
    expect((await call(GET)).data.fields.phone).toMatchObject({ from: 'website', url: PAGE });
    const mine = await call(UPDATE, {
      expectedVersion: 1,
      fields: { phone: VALUES.phone, email: null },
    });
    expect(mine.data.fields).toEqual({
      phone: { value: VALUES.phone, from: 'person', url: null, at: expect.any(String) },
    });

    const again = await saveProfile(ws.db, actor, {
      phone: { value: '+1 555 010 0002', from: 'website', url: PAGE },
      email: { value: 'new@example.test', from: 'website', url: PAGE },
    });
    expect([...again.kept].sort()).toEqual(['email', 'phone']);
    expect((await call(GET)).data).toEqual(mine.data);
    expect((await readProfile(ws.db)).profile).toEqual(mine.data.fields);
  });
});

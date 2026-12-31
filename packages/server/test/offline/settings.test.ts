// The tenant's offline settings and working sets (T21BS02, docs/design/part-21.md 2.4, 2.5, 2.7,
// 4.2, 5.2 cases 5, 7 and 8; SPEC Q21.17, Q21.18, Q21.23): `offline.settingsGet`,
// `offline.settingsSet`, `offline.workingSetSet` and `offline.workingSetRemove` need the feature
// `offline.use` (given here through `platform.tenant_overrides`) and the grant `customize`; the
// three writes are refused in a support session and in a preview; every refusal is `VALIDATION`
// with a path and a code (nothing written) or `FORBIDDEN`; every write is one `commitChange` with
// one audit row and one event; turning offline use off revokes every active device of the tenant,
// and of no other tenant, in the change that writes the audit row.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  asMigrator,
  grantOffline,
  offlineAudits,
  offlineEvents,
  rpc,
  seedDevice,
  tenantRows,
} from './support.ts';

afterAll(removeSupportStaff);

const app = testApp();
/** The tenant most cases run in. */
let a: Workspace;
/** A second tenant: never given the feature; its devices must stay untouched. */
let b: Workspace;
/** A tenant with the feature and no row: the two first writes, then the bounds. */
let fresh: Workspace;
/** A tenant with the feature and a role whose read of companies names a role variable. */
let scoped: Workspace;

interface Settings {
  allowed: boolean;
  maxDays: number;
  roleIds: string[] | null;
  consentAt: string | null;
  workingSets: { typeId: string; filter: unknown; maxRows: number }[];
}
interface Issues {
  code: string;
  data: { issues: { path: string; code: string }[] };
}

const call = <T = unknown>(w: Workspace, procedure: string, input?: unknown) =>
  rpc<T>(app, w.members.admin.session, w.host, procedure, input);

const MINE = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };
const nameIs = (value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: NAME }, right: { value } },
});
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const nameOf = (field: string, value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});

/**
 * A role that reads the companies of colleagues only (a condition with a role variable) and never
 * sees their name: a member holding it lists companies with `name` hidden.
 */
const COLLEAGUES_ROLE = '0190f300-0000-7000-8000-000000002101';
const colleaguesRole = {
  id: COLLEAGUES_ROLE,
  kind: 'role',
  key: 'x_colleagues',
  rev: 1,
  body: {
    name: { en: 'Colleagues' },
    grants: {},
    rules: {
      [COMPANY]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
          },
        },
        fields: { [COMPANY_NAME]: 'hidden' },
      },
    },
  },
} as ConfigObject;

const settingsRows = (tenantId: string) =>
  tenantRows(
    tenantId,
    `select allowed, max_days, role_ids::text[] as role_ids, consent_at, consent_by::text as consent_by,
            updated_by::text as updated_by
       from tenant.offline_settings`,
  );
const workingSetRows = (tenantId: string) =>
  tenantRows(
    tenantId,
    'select type_id::text as type_id, filter, max_rows from tenant.offline_working_sets order by type_id',
  );
const deviceRows = (tenantId: string) =>
  tenantRows<{
    id: string;
    revoked_at: Date | null;
    revoked_by: string | null;
    revoked_reason: string | null;
  }>(
    tenantId,
    `select id::text as id, revoked_at, revoked_by::text as revoked_by, revoked_reason
       from tenant.offline_devices order by created_at, id`,
  );

/** Everything a refused call must leave as it was. */
const snapshot = async (tenantId: string) => ({
  settings: await settingsRows(tenantId),
  workingSets: await workingSetRows(tenantId),
  devices: await deviceRows(tenantId),
  audits: await offlineAudits(tenantId),
  events: await offlineEvents(tenantId),
});

/** The answer is `VALIDATION` with exactly these issues, and nothing was written. */
async function refusedWith(
  w: Workspace,
  procedure: string,
  input: unknown,
  issues: { path: string; code: string }[],
): Promise<void> {
  const before = await snapshot(w.tenantId);
  const r = await call<Issues>(w, procedure, input);
  expect(r.status, JSON.stringify(r.data)).toBe(422);
  expect(r.data.code).toBe('VALIDATION');
  expect(r.data.data.issues.map(({ path, code }) => ({ path, code }))).toEqual(issues);
  expect(await snapshot(w.tenantId)).toEqual(before);
}

beforeAll(async () => {
  [a, b, fresh, scoped] = await Promise.all([
    crmWorkspace(),
    crmWorkspace(),
    crmWorkspace(),
    crmWorkspace('standard', [colleaguesRole]),
  ]);
  await grantOffline(a.tenantId);
  await grantOffline(fresh.tenantId);
  await grantOffline(scoped.tenantId);
}, 180_000);

describe('offline settings', () => {
  it('answers the defaults for a tenant without a row', async () => {
    expect(await settingsRows(a.tenantId)).toEqual([]);
    const r = await call<Settings>(a, 'offline.settingsGet');
    expect(r.status).toBe(200);
    expect(r.data).toEqual({
      allowed: false,
      maxDays: 3,
      roleIds: null,
      consentAt: null,
      workingSets: [],
    });
  });

  it('refuses every out-of-range value with VALIDATION, a path and a code, and writes nothing', async () => {
    await refusedWith(a, 'offline.settingsSet', { allowed: true, maxDays: 0, roleIds: null }, [
      { path: 'maxDays', code: 'out_of_range' },
    ]);
    await refusedWith(a, 'offline.settingsSet', { allowed: true, maxDays: 14, roleIds: null }, [
      { path: 'maxDays', code: 'out_of_range' },
    ]);
    const unknown = newId();
    await refusedWith(
      a,
      'offline.settingsSet',
      { allowed: true, maxDays: 3, roleIds: [ROLE_IDS.admin, unknown] },
      [{ path: 'roleIds', code: 'unknown_role' }],
    );
    // 101 ids: over the bound, and every id not a role is named too; one VALIDATION has them all.
    const many = Array.from({ length: 101 }, () => newId());
    const r = await call<Issues>(a, 'offline.settingsSet', {
      allowed: true,
      maxDays: 20,
      roleIds: many,
    });
    expect(r.status).toBe(422);
    const codes = r.data.data.issues.map((i) => `${i.path}:${i.code}`);
    expect(codes.slice(0, 2)).toEqual(['maxDays:out_of_range', 'roleIds:out_of_range']);
    expect(codes.filter((c) => c === 'roleIds:unknown_role')).toHaveLength(101);
    expect(await settingsRows(a.tenantId)).toEqual([]);
    // A shape the contract refuses is a 400 of its own; nothing reaches the handler.
    expect((await call(a, 'offline.settingsSet', { allowed: 'yes', maxDays: 3 })).status).toBe(400);
  });

  it('turns consent on, keeps it while on, and clears it when off', async () => {
    const on = await call<Settings>(a, 'offline.settingsSet', {
      allowed: true,
      maxDays: 5,
      roleIds: [ROLE_IDS.viewer, ROLE_IDS.admin, ROLE_IDS.viewer],
    });
    expect(on.status).toBe(200);
    expect(on.data).toMatchObject({
      allowed: true,
      maxDays: 5,
      roleIds: [ROLE_IDS.admin, ROLE_IDS.viewer].sort(),
      workingSets: [],
    });
    expect(on.data.consentAt).toEqual(expect.any(String));
    const [row] = await settingsRows(a.tenantId);
    expect(row).toMatchObject({
      allowed: true,
      max_days: 5,
      role_ids: [ROLE_IDS.admin, ROLE_IDS.viewer].sort(),
      consent_by: a.members.admin.userId,
      updated_by: a.members.admin.userId,
    });
    expect(new Date(row?.consent_at as Date).toISOString()).toBe(on.data.consentAt);

    // Still allowed: the consent of the first write stays.
    const kept = await call<Settings>(a, 'offline.settingsSet', {
      allowed: true,
      maxDays: 7,
      roleIds: null,
    });
    expect(kept.status).toBe(200);
    expect(kept.data).toMatchObject({ allowed: true, maxDays: 7, roleIds: null });
    expect(kept.data.consentAt).toBe(on.data.consentAt);
    expect((await call<Settings>(a, 'offline.settingsGet')).data).toEqual(kept.data);

    // Off: the consent is cleared; `[]` is kept (nobody eligible).
    const off = await call<Settings>(a, 'offline.settingsSet', {
      allowed: false,
      maxDays: 7,
      roleIds: [],
    });
    expect(off.status).toBe(200);
    expect(off.data).toMatchObject({ allowed: false, maxDays: 7, roleIds: [], consentAt: null });
    expect(await settingsRows(a.tenantId)).toEqual([
      expect.objectContaining({ allowed: false, consent_at: null, consent_by: null, role_ids: [] }),
    ]);

    // On again: a new consent.
    const again = await call<Settings>(a, 'offline.settingsSet', {
      allowed: true,
      maxDays: 3,
      roleIds: null,
    });
    expect(again.data.consentAt).toEqual(expect.any(String));
    expect(new Date(again.data.consentAt as string).getTime()).toBeGreaterThan(
      new Date(on.data.consentAt as string).getTime(),
    );
  });

  it('writes one audit row and one event per settings write', async () => {
    const before = {
      audits: await offlineAudits(a.tenantId),
      events: await offlineEvents(a.tenantId),
    };
    expect(
      (await call(a, 'offline.settingsSet', { allowed: true, maxDays: 4, roleIds: null })).status,
    ).toBe(200);
    const audits = await offlineAudits(a.tenantId);
    const events = await offlineEvents(a.tenantId);
    expect(audits).toHaveLength(before.audits.length + 1);
    expect(events).toHaveLength(before.events.length + 1);
    expect(audits.at(-1)).toMatchObject({
      action: 'offline.settings_set',
      actor_user_id: a.members.admin.userId,
      detail: {
        before: { allowed: true, maxDays: 3, roleIds: null },
        after: { allowed: true, maxDays: 4, roleIds: null },
      },
    });
    expect(events.at(-1)).toEqual({
      topic: 'offline.settings_changed',
      payload: { allowed: true, maxDays: 4, revoked: 0 },
    });
  });

  it("T21B 7: turning offline use off revokes every active device of the tenant, in the change that writes the audit row, and none of another tenant's", async () => {
    const mine = await seedDevice(a, a.members.admin.userId);
    const theirs = await seedDevice(a, a.members.viewer.userId);
    const revokedByUser = await seedDevice(a, a.members.sales.userId, 'user');
    const other = await seedDevice(b, b.members.admin.userId);
    const userRevoked = (await deviceRows(a.tenantId)).find((d) => d.id === revokedByUser);

    const r = await call<Settings>(a, 'offline.settingsSet', {
      allowed: false,
      maxDays: 4,
      roleIds: null,
    });
    expect(r.status).toBe(200);
    const audit = (await offlineAudits(a.tenantId)).at(-1);
    expect(audit).toMatchObject({
      action: 'offline.settings_set',
      detail: { before: { allowed: true }, after: { allowed: false } },
    });
    expect((await offlineEvents(a.tenantId)).at(-1)).toEqual({
      topic: 'offline.settings_changed',
      payload: { allowed: false, maxDays: 4, revoked: 2 },
    });
    const devices = await deviceRows(a.tenantId);
    for (const id of [mine, theirs]) {
      const d = devices.find((x) => x.id === id);
      expect(d).toMatchObject({ revoked_by: null, revoked_reason: 'settings' });
      // One transaction: the revocation and the audit row carry the same `now()`.
      expect(new Date(d?.revoked_at as Date).getTime()).toBe(new Date(audit?.at as Date).getTime());
    }
    // A device revoked before keeps its own revocation.
    expect(devices.find((x) => x.id === revokedByUser)).toEqual(userRevoked);
    // The other tenant's device stays active.
    expect(await deviceRows(b.tenantId)).toEqual([
      expect.objectContaining({ id: other, revoked_at: null, revoked_reason: null }),
    ]);

    // Off again with nothing active: no device changes, the event says so.
    const after = await deviceRows(a.tenantId);
    expect(
      (await call(a, 'offline.settingsSet', { allowed: false, maxDays: 4, roleIds: null })).status,
    ).toBe(200);
    expect(await deviceRows(a.tenantId)).toEqual(after);
    expect((await offlineEvents(a.tenantId)).at(-1)).toMatchObject({ payload: { revoked: 0 } });
  });

  it('leaves one row when two first writes arrive together', async () => {
    expect(await settingsRows(fresh.tenantId)).toEqual([]);
    const answers = await Promise.all([
      call(fresh, 'offline.settingsSet', { allowed: true, maxDays: 6, roleIds: null }),
      call(fresh, 'offline.settingsSet', { allowed: true, maxDays: 6, roleIds: null }),
    ]);
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect(await settingsRows(fresh.tenantId)).toHaveLength(1);
    const audits = (await offlineAudits(fresh.tenantId)) as {
      detail: { before: { allowed: boolean } };
    }[];
    // One write found no row; the other waited for it and found what it stored.
    expect(audits.map((x) => x.detail.before.allowed).sort()).toEqual([false, true]);
    expect(await offlineEvents(fresh.tenantId)).toHaveLength(2);
  });
});

describe('offline working sets', () => {
  it('refuses each invalid working set with its path and code, and writes nothing', async () => {
    await refusedWith(a, 'offline.workingSetSet', { typeId: newId(), filter: null, maxRows: 10 }, [
      { path: 'typeId', code: 'unknown_type' },
    ]);
    await refusedWith(a, 'offline.workingSetSet', { typeId: 'deal', filter: null, maxRows: 10 }, [
      { path: 'typeId', code: 'unknown_type' },
    ]);
    await refusedWith(a, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 0 }, [
      { path: 'maxRows', code: 'out_of_range' },
    ]);
    await refusedWith(a, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 2001 }, [
      { path: 'maxRows', code: 'out_of_range' },
    ]);
    await refusedWith(a, 'offline.workingSetSet', { typeId: DEAL, filter: 'all', maxRows: 10 }, [
      { path: 'filter', code: 'invalid_shape' },
    ]);
    await refusedWith(
      a,
      'offline.workingSetSet',
      { typeId: DEAL, filter: { ...MINE, v: 2 }, maxRows: 10 },
      [{ path: 'filter', code: 'unsupported_version' }],
    );
    // A field of another type of the same tenant.
    await refusedWith(
      a,
      'offline.workingSetSet',
      {
        typeId: DEAL,
        filter: { v: 1, root: { op: 'eq', left: { field: COMPANY_NAME }, right: { value: 'x' } } },
        maxRows: 10,
      },
      [{ path: 'filter', code: 'unknown_field' }],
    );
    // A field the role `limited` may not see, though it reads deals: as `records.list` answers it.
    await refusedWith(
      a,
      'offline.workingSetSet',
      {
        typeId: DEAL,
        filter: { v: 1, root: { op: 'gt', left: { field: AMOUNT }, right: { value: 1 } } },
        maxRows: 10,
      },
      [{ path: 'filter', code: 'unknown_field' }],
    );
    await refusedWith(
      a,
      'offline.workingSetSet',
      {
        typeId: DEAL,
        filter: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 3 } } },
        maxRows: 10,
      },
      [{ path: 'filter', code: 'type_mismatch' }],
    );
    // One VALIDATION names every issue.
    await refusedWith(a, 'offline.workingSetSet', { typeId: newId(), filter: null, maxRows: 0 }, [
      { path: 'typeId', code: 'unknown_type' },
      { path: 'maxRows', code: 'out_of_range' },
    ]);
    // The filter must be present (null is every record).
    expect((await call(a, 'offline.workingSetSet', { typeId: DEAL, maxRows: 10 })).status).toBe(
      400,
    );
  });

  it('counts a field hidden by a role whose read condition names a role variable', async () => {
    // `records.list` refuses this filter to a member of `x_colleagues` (the name is hidden from
    // them), whatever units and groups they belong to; so the working set refuses it too.
    await refusedWith(
      scoped,
      'offline.workingSetSet',
      { typeId: COMPANY, filter: nameOf(COMPANY_NAME, 'Acme'), maxRows: 10 },
      [{ path: 'filter', code: 'unknown_field' }],
    );
    // A field that role sees stays accepted.
    const mine = await call(scoped, 'offline.workingSetSet', {
      typeId: COMPANY,
      filter: MINE,
      maxRows: 10,
    });
    expect(mine.status, JSON.stringify(mine.data)).toBe(200);
  });

  it('stores, replaces and removes a working set with one audit row and one event each', async () => {
    const base = {
      audits: (await offlineAudits(a.tenantId)).length,
      events: (await offlineEvents(a.tenantId)).length,
    };
    const set = await call<{ workingSets: Settings['workingSets'] }>(a, 'offline.workingSetSet', {
      typeId: DEAL,
      filter: MINE,
      maxRows: 300,
    });
    expect(set.status).toBe(200);
    expect(set.data.workingSets).toEqual([{ typeId: DEAL, filter: MINE, maxRows: 300 }]);
    expect(await workingSetRows(a.tenantId)).toEqual([
      { type_id: DEAL, filter: MINE, max_rows: 300 },
    ]);

    const company = await call<{ workingSets: Settings['workingSets'] }>(
      a,
      'offline.workingSetSet',
      { typeId: COMPANY, filter: null, maxRows: 50 },
    );
    expect(company.data.workingSets).toEqual(
      [
        { typeId: DEAL, filter: MINE, maxRows: 300 },
        { typeId: COMPANY, filter: null, maxRows: 50 },
      ].sort((x, y) => x.typeId.localeCompare(y.typeId)),
    );

    const replaced = await call<{ workingSets: Settings['workingSets'] }>(
      a,
      'offline.workingSetSet',
      { typeId: DEAL, filter: nameIs('Acme'), maxRows: 200 },
    );
    expect(replaced.status).toBe(200);
    expect(replaced.data.workingSets.find((s) => s.typeId === DEAL)).toEqual({
      typeId: DEAL,
      filter: nameIs('Acme'),
      maxRows: 200,
    });
    expect((await call<Settings>(a, 'offline.settingsGet')).data.workingSets).toEqual(
      replaced.data.workingSets,
    );

    const removed = await call<{ workingSets: Settings['workingSets'] }>(
      a,
      'offline.workingSetRemove',
      { typeId: DEAL },
    );
    expect(removed.status).toBe(200);
    expect(removed.data.workingSets).toEqual([{ typeId: COMPANY, filter: null, maxRows: 50 }]);
    expect((await call<Settings>(a, 'offline.settingsGet')).data.workingSets).toEqual(
      removed.data.workingSets,
    );

    const audits = await offlineAudits(a.tenantId);
    const events = await offlineEvents(a.tenantId);
    expect(audits.slice(base.audits).map((x) => [x.action, x.detail])).toEqual([
      [
        'offline.working_set_set',
        { typeId: DEAL, before: null, after: { filter: MINE, maxRows: 300 } },
      ],
      [
        'offline.working_set_set',
        { typeId: COMPANY, before: null, after: { filter: null, maxRows: 50 } },
      ],
      [
        'offline.working_set_set',
        {
          typeId: DEAL,
          before: { filter: MINE, maxRows: 300 },
          after: { filter: nameIs('Acme'), maxRows: 200 },
        },
      ],
      [
        'offline.working_set_remove',
        { typeId: DEAL, before: { filter: nameIs('Acme'), maxRows: 200 } },
      ],
    ]);
    expect(events.slice(base.events)).toEqual(
      [DEAL, COMPANY, DEAL, DEAL].map((typeId) => ({
        topic: 'offline.settings_changed',
        payload: { typeId },
      })),
    );

    // Removing a type without a working set answers the list and writes nothing.
    const before = await snapshot(a.tenantId);
    for (const typeId of [DEAL, newId(), 'deal']) {
      const again = await call<{ workingSets: Settings['workingSets'] }>(
        a,
        'offline.workingSetRemove',
        { typeId },
      );
      expect(again.status).toBe(200);
      expect(again.data.workingSets).toEqual(removed.data.workingSets);
    }
    expect(await snapshot(a.tenantId)).toEqual(before);

    // A removed working set can be set again: `before` is null.
    const back = await call<{ workingSets: Settings['workingSets'] }>(a, 'offline.workingSetSet', {
      typeId: DEAL,
      filter: null,
      maxRows: 100,
    });
    expect(back.data.workingSets.find((s) => s.typeId === DEAL)).toEqual({
      typeId: DEAL,
      filter: null,
      maxRows: 100,
    });
    expect((await offlineAudits(a.tenantId)).at(-1)?.detail).toEqual({
      typeId: DEAL,
      before: null,
      after: { filter: null, maxRows: 100 },
    });
  });

  it('refuses more than 20 types and more than 5,000 rows in all, counted after the write', async () => {
    // Twenty working sets of other types, written as migrator (the table does not check types).
    const others = Array.from({ length: 20 }, () => newId());
    await asMigrator(fresh.tenantId, async (query) => {
      for (const typeId of others) {
        await query(
          `insert into tenant.offline_working_sets (tenant_id, type_id, filter, max_rows)
           values ($1, $2, null, 100)`,
          [fresh.tenantId, typeId],
        );
      }
    });
    await refusedWith(fresh, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 10 }, [
      { path: 'typeId', code: 'too_many_types' },
    ]);
    // Replacing one of the twenty is no new type.
    await asMigrator(fresh.tenantId, async (query) => {
      await query(`update tenant.offline_working_sets set type_id = $2 where type_id = $1`, [
        others[0],
        DEAL,
      ]);
    });
    expect(
      (await call(fresh, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 10 }))
        .status,
    ).toBe(200);
    // 19 other types of 250 rows each (4,750) and 251 more: 5,001.
    await asMigrator(fresh.tenantId, async (query) => {
      await query('update tenant.offline_working_sets set max_rows = 250 where type_id <> $1', [
        DEAL,
      ]);
    });
    await refusedWith(
      fresh,
      'offline.workingSetSet',
      { typeId: DEAL, filter: null, maxRows: 251 },
      [{ path: 'maxRows', code: 'too_many_rows' }],
    );
    expect(
      (await call(fresh, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 250 }))
        .status,
    ).toBe(200);
    // A removed working set counts for neither bound.
    expect((await call(fresh, 'offline.workingSetRemove', { typeId: DEAL })).status).toBe(200);
    await asMigrator(fresh.tenantId, async (query) => {
      await query(
        `insert into tenant.offline_working_sets (tenant_id, type_id, filter, max_rows)
         values ($1, $2, null, 250)`,
        [fresh.tenantId, COMPANY],
      );
    });
    // 20 live types now (19 + company): a 21st is refused, the removed one included.
    await refusedWith(fresh, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 1 }, [
      { path: 'typeId', code: 'too_many_types' },
      { path: 'maxRows', code: 'too_many_rows' },
    ]);
  });
});

describe('offline refusals', () => {
  const writes = [
    ['offline.settingsSet', { allowed: true, maxDays: 3, roleIds: null }],
    ['offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 10 }],
    ['offline.workingSetRemove', { typeId: COMPANY }],
  ] as const;

  it('T21B 8: without customize every settings procedure is FORBIDDEN and nothing is written', async () => {
    const before = await snapshot(a.tenantId);
    for (const [procedure, input] of [['offline.settingsGet', undefined], ...writes] as const) {
      const r = await rpc<{ code: string }>(
        app,
        a.members.viewer.session,
        a.host,
        procedure,
        input,
      );
      expect(r.status, procedure).toBe(403);
      expect(r.data.code).toBe('FORBIDDEN');
    }
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('without the feature offline.use every procedure is NOT_FOUND and nothing is written', async () => {
    const before = await snapshot(b.tenantId);
    for (const [procedure, input] of [['offline.settingsGet', undefined], ...writes] as const) {
      expect((await call(b, procedure, input)).status, procedure).toBe(404);
    }
    expect(await snapshot(b.tenantId)).toEqual(before);
  });

  it('a support session may read the settings and is refused every write, before the input is checked', async () => {
    const support = await supportSession(app, a.members.admin.userId, a);
    expect((await rpc(app, support, a.host, 'offline.settingsGet')).status).toBe(200);
    const before = await snapshot(a.tenantId);
    for (const [procedure, input] of writes) {
      const r = await rpc<{ code: string }>(app, support, a.host, procedure, input);
      expect(r.status, procedure).toBe(403);
      expect(r.data.code).toBe('FORBIDDEN');
    }
    // An invalid input is FORBIDDEN too: the refusal comes first.
    const invalid = await rpc<{ code: string }>(app, support, a.host, 'offline.settingsSet', {
      allowed: true,
      maxDays: 0,
      roleIds: null,
    });
    expect(invalid.status).toBe(403);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('a preview, honoured or not and with either value, is refused every write', async () => {
    const before = await snapshot(a.tenantId);
    for (const value of ['1', 'live']) {
      for (const member of [a.members.admin, a.members.viewer]) {
        for (const [procedure, input] of writes) {
          const r = await rpc<{ code: string }>(app, member.session, a.host, procedure, input, {
            [PREVIEW_HEADER]: value,
          });
          expect(r.status, `${procedure} ${value} ${member.role}`).toBe(403);
          expect(r.data.code).toBe('FORBIDDEN');
        }
      }
      // Reading in a preview is allowed for the admin.
      const read = await rpc(
        app,
        a.members.admin.session,
        a.host,
        'offline.settingsGet',
        undefined,
        {
          [PREVIEW_HEADER]: value,
        },
      );
      expect(read.status).toBe(200);
    }
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('needs a session', async () => {
    expect((await rpc(app, null, a.host, 'offline.settingsGet')).status).toBe(401);
  });
});

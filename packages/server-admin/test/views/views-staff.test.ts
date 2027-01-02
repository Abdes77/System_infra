// Views and staff (T09BS04; design part 9, 2.34 to 2.36; configuration.md §5.11, §7.3, §10). A
// template upgrade may bring a view: the tenant's users are given it only when the tenant has
// `views.core`, and then only by the keep rule (a view naming a field hidden from the user is not
// given). The feature rule of an edited view is `packages/server/test/procedures/builder-views.test.ts`.
import { commitVersion, loadAccess, resetLoaderCaches } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import type { RoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { ensureFeatures, unique } from '../overrides/support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

useOwnDatabase();

const app = staffApp();
const VIEWS = 'views.core';
const TYPE = newId();
const SUBJECT = newId();
const SECRET = newId();
const CHIEF = newId();
const CLERK = newId();
const V_SUBJECT = newId();
const V_SECRET = newId();
const provisioner = { userId: null, staffId: null, requestId: 'views-staff-test' };

const add = (id: string, kind: string, key: string, body: unknown) => ({
  op: 'add',
  object: { id, kind, key, body },
});
const subjectsBody = (name = 'Subjects') => ({
  name: { en: name },
  typeId: TYPE,
  sort: [{ field: SUBJECT, dir: 'asc' }],
  columns: [SUBJECT, 'createdAt'],
});

let owner: StaffTestSession;
let templateId = '';
const tenants: string[] = [];
const call = (name: string, input: unknown) => app.call(name, input, owner.cookie);
async function ok<T>(res: Promise<{ status: number; data: unknown }>, label = ''): Promise<T> {
  const r = await res;
  expect(r.status, `${label} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}

/** A role cache that knows the roles of each user as given. */
const rolesOf = (table: Record<string, string[]>): RoleCache => ({
  get: async (_db, userId) => [...(table[userId] ?? [])],
  clear: () => undefined,
});
const [CHIEF_USER, CLERK_USER] = [newId(), newId()];
/** The views each user of the tenant is given on its published version. */
async function viewsOf(tenantId: string, features: string[]) {
  resetLoaderCaches();
  const roles = rolesOf({ [CHIEF_USER]: [CHIEF], [CLERK_USER]: [CLERK] });
  const of = async (user: string) =>
    (await loadAccess({ tenantId, user: { id: user }, features, roles })).config.views;
  return { chief: await of(CHIEF_USER), clerk: await of(CLERK_USER) };
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  await ensureFeatures(VIEWS);
  const key = unique('vw_').slice(0, 20);
  const made = await ok<{ id: string }>(call('templates.create', { key, name: `Template ${key}` }));
  templateId = made.id;
  await ok(
    call('templates.draftApply', {
      templateId,
      draftRev: 0,
      ops: [
        add(TYPE, 'record_type', 'ticket', {
          name: { en: 'Ticket' },
          pluralName: { en: 'Tickets' },
          storage: 'json',
        }),
        add(SUBJECT, 'field', 'subject', {
          typeId: TYPE,
          name: { en: 'Subject' },
          type: 'text',
          order: 10,
        }),
        add(SECRET, 'field', 'secret', {
          typeId: TYPE,
          name: { en: 'Secret' },
          type: 'number',
          order: 20,
        }),
        add(CHIEF, 'role', 'chief', {
          name: { en: 'Chief' },
          grants: {},
          rules: { [TYPE]: { read: { allow: true } } },
        }),
        add(CLERK, 'role', 'clerk', {
          name: { en: 'Clerk' },
          grants: {},
          rules: { [TYPE]: { read: { allow: true }, fields: { [SECRET]: 'hidden' } } },
        }),
      ],
    }),
    'template version 1',
  );
  await ok(call('templates.publish', { templateId }), 'publish 1');
  // Version 2 brings two views: one of the subjects, one that sums the secret.
  await ok(
    call('templates.draftApply', {
      templateId,
      draftRev: 1,
      ops: [
        add(V_SUBJECT, 'view', 'subjects', subjectsBody()),
        add(V_SECRET, 'view', 'secret_sum', {
          name: { en: 'Secret sum' },
          typeId: TYPE,
          measures: [{ fn: 'count' }, { fn: 'sum', field: SECRET }],
        }),
      ],
    }),
    'template version 2',
  );
  await ok(call('templates.publish', { templateId }), 'publish 2');
}, 120_000);

afterAll(async () => {
  resetLoaderCaches();
  for (const id of tenants) await purgeTenant(id);
});

/** A tenant on version 1 of the template with an empty document of its own. */
async function provisioned(): Promise<string> {
  const { tenantId } = await createTestTenant();
  tenants.push(tenantId);
  await commitVersion(getTenantDb(tenantId), provisioner, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
  return tenantId;
}

describe('a template upgrade that brings a view', () => {
  it('gives the view only with views.core, and only to the users who see every field it names', async () => {
    const tenantId = await provisioned();
    const applied = await ok<{
      results: { ok: boolean; items?: { id: string; change: string }[] }[];
    }>(
      call('upgrades.apply', { tenantIds: [tenantId], target: { templateId, version: 2 } }),
      'upgrade',
    );
    const [result] = applied.results;
    expect(result?.ok).toBe(true);
    expect(
      result?.items
        ?.filter((i) => i.change === 'added')
        .map((i) => i.id)
        .sort(),
    ).toEqual([V_SUBJECT, V_SECRET].sort());

    // Without the feature (the tenant's plan has none): no user is given a view.
    expect(await viewsOf(tenantId, [])).toEqual({ chief: undefined, clerk: undefined });
    // With it: the keep rule. The clerk never sees the secret, so not its sum either.
    const keyed = await viewsOf(tenantId, [VIEWS]);
    expect(keyed.chief?.map((v) => v.id)).toEqual([V_SECRET, V_SUBJECT]);
    expect(keyed.clerk?.map((v) => v.id)).toEqual([V_SUBJECT]);
    expect(JSON.stringify(keyed.clerk)).not.toContain(SECRET);
  }, 120_000);
});

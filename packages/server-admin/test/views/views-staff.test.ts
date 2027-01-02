// Views and staff (T09BS04; design part 9, 2.34 to 2.36; configuration.md §5.11, §7.3, §10). A
// template upgrade may bring a view: the tenant's users are given it only when the tenant has
// `views.core`, and then only by the keep rule (a view naming a field hidden from the user is not
// given). Staff edit a tenant's views through `tenantConfig.draftApply`, which runs the tenant's own
// `builder.draftApply` with every grant but the tenant's own features, so the feature rule of a
// view is the tenant's: without `views.core` an operation that touches a view, the one the upgrade
// brought included, is VALIDATION `feature_off` and nothing of the call is applied. The staff
// resolutions: the context of the staff handlers resolves the empty stack (no record type, no
// view); the admin app's preview (`apps/admin/src/views/tenants/config-source.ts`) resolves the
// draft over its layers with every role for the tenant's features, as this test does below.
import { type ConfigDoc, type ConfigLayer, effectiveConfig, resolveConfig } from '@erp/config';
import { commitVersion, loadAccess, resetLoaderCaches } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import type { RoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { staffAuditScope } from '../../src/audit.ts';
import type { AdminContext } from '../../src/procedures/base.ts';
import { staffTenantContext } from '../../src/procedures/tenant-config.ts';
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

const setFeature = (tenantId: string, enabled: boolean | null) =>
  ok(call('overrides.setFeature', { tenantId, key: VIEWS, enabled }), 'setFeature');
async function staffApply(tenantId: string, ops: unknown[]) {
  const got = await ok<{ draft: { rev: number } }>(call('tenantConfig.draftGet', { tenantId }));
  const res = await call('tenantConfig.draftApply', { tenantId, expectedRev: got.draft.rev, ops });
  return { ...res, rev: got.draft.rev };
}
async function featureOffAt(tenantId: string, ops: unknown[], index: number, label: string) {
  const res = await staffApply(tenantId, ops);
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
  expect(res.data, label).toMatchObject({
    data: { issues: [{ path: `ops.${index}`, code: 'feature_off', message: VIEWS }] },
  });
  const after = await ok<{ draft: { rev: number } }>(call('tenantConfig.draftGet', { tenantId }));
  expect(after.draft.rev, `${label}: nothing applied`).toBe(res.rev);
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

describe('tenantConfig.draftApply and the feature rule of views', () => {
  it("judges a view by the tenant's features, the one the upgrade brought included", async () => {
    const tenantId = await provisioned();
    await ok(call('upgrades.apply', { tenantIds: [tenantId], target: { templateId, version: 2 } }));
    const pageBody = () => ({
      title: { en: 'P' },
      params: [],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: {} },
    });
    const page = add(newId(), 'page', 'x_staff_page', pageBody());
    const own = add(newId(), 'view', 'x_staff_view', subjectsBody('Own'));
    try {
      // The view live below (from the template): update, remove, restore; an add of a view; an
      // add of a page under the id of the view; a mixed call refused at the view.
      await featureOffAt(
        tenantId,
        [{ op: 'update', id: V_SUBJECT, body: subjectsBody('Ours') }],
        0,
        'update',
      );
      await featureOffAt(tenantId, [{ op: 'remove', id: V_SUBJECT }], 0, 'remove');
      await featureOffAt(tenantId, [{ op: 'restore', id: V_SUBJECT }], 0, 'restore');
      await featureOffAt(tenantId, [own], 0, 'add');
      await featureOffAt(
        tenantId,
        [add(V_SECRET, 'page', 'x_over', pageBody())],
        0,
        'a page under the id',
      );
      await featureOffAt(tenantId, [page, own], 1, 'mixed');

      await setFeature(tenantId, true);
      const updated = await staffApply(tenantId, [
        { op: 'update', id: V_SUBJECT, body: subjectsBody('Ours') },
        own,
      ]);
      expect(updated.status, JSON.stringify(updated.data)).toBe(200);
      const removed = await staffApply(tenantId, [{ op: 'remove', id: V_SECRET }]);
      expect(removed.status, JSON.stringify(removed.data)).toBe(200);

      // The admin app's preview: the draft over its layers, with every role, for the tenant's
      // features (config-source.ts `resolved`).
      const { draft, layers } = await ok<{ draft: { doc: ConfigDoc }; layers: ConfigLayer[] }>(
        call('tenantConfig.draftGet', { tenantId }),
      );
      const enabled = async () =>
        (
          await ok<{ features: { key: string; enabled: boolean }[] }>(
            call('overrides.get', { tenantId }),
          )
        ).features
          .filter((f) => f.enabled)
          .map((f) => f.key);
      const resolvedAsStaff = async () => {
        const input = { layers, doc: draft.doc, features: await enabled() };
        const roleIds = effectiveConfig(input)
          .objects.filter((o) => o.kind === 'role')
          .map((o) => o.id);
        return resolveConfig(input, roleIds, { id: owner.staffId });
      };
      const on = await resolvedAsStaff();
      expect(on.views?.map((v) => [v.id, v.name.en])).toEqual([
        [V_SUBJECT, 'Ours'],
        [own.object.id, 'Own'],
      ]);
      await setFeature(tenantId, null);
      expect('views' in (await resolvedAsStaff())).toBe(false);
    } finally {
      await setFeature(tenantId, null);
    }
  }, 120_000);

  it('runs the handlers in a context that resolves no record type and no view', async () => {
    const tenantId = await provisioned();
    await ok(call('upgrades.apply', { tenantIds: [tenantId], target: { templateId, version: 2 } }));
    await setFeature(tenantId, true);
    try {
      const requestId = 'views-staff-context';
      const context = {
        requestId,
        staff: { staffId: owner.staffId, roleKey: 'owner', secondFactor: true },
        permissions: [],
        audit: staffAuditScope({
          staffId: owner.staffId,
          procedure: 'tenantConfig.draftGet',
          input: { tenantId },
          requestId,
        }),
      } as unknown as AdminContext;
      const ctx = await staffTenantContext(tenantId, context, {}, 'config_read');
      expect(ctx.features).toContain(VIEWS);
      expect(ctx.config.recordTypes).toEqual([]);
      expect('views' in ctx.config).toBe(false);
    } finally {
      await setFeature(tenantId, null);
    }
  });
});

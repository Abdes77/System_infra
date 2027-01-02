// `tenants.objectNames` (T12HS11): the names of objects of a tenant's configuration by their ids, for a staff
// page that holds the ids. They come from the draft over the template, as the tenant's own builder shows
// them; what the tenant does not have, another tenant's object among it, is left out, and nothing else of the
// configuration is answered. The staff task leaves one row `staff_access.config_read` in that tenant's log.
import { applyDraftOps, commitVersion } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { useOwnDatabase } from './beside.ts';

useOwnDatabase();

const [TYPE, FIELD, ROLE, PAGE] = [newId(), newId(), newId(), newId()];
const [WORKFLOW, STEP, LATER, GONE] = [newId(), newId(), newId(), newId()];
const actor = { userId: null, staffId: newId(), requestId: 'object-names-test' };
const app = staffApp();
let owner: StaffTestSession;
let a = '';
let b = '';
/** A role of tenant B. */
const FOREIGN = newId();
let templateId = '';

const role = (id: string, name: string) => ({
  ...{ id, kind: 'role', key: `x_${id.slice(-8)}` },
  body: { name: { en: name }, grants: {}, rules: {} },
});

/** A tenant on the template, with `objects` of its own published. */
async function tenantWith(objects: unknown[]): Promise<string> {
  const { tenantId } = await createTestTenant();
  await commitVersion(getTenantDb(tenantId), actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: objects.map((o) => ({ ...(o as object), rev: 1 })) },
  } as Parameters<typeof commitVersion>[2]);
  return tenantId;
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  const key = `k_${newId().replaceAll('-', '').slice(-12)}`;
  templateId = await withConn('admin', 'platform', async (conn) => {
    const { id } = await createTemplate(conn, actor, { key, name: key });
    const objects = [
      {
        ...{ id: TYPE, kind: 'record_type', key: 'ticket' },
        body: {
          name: { en: 'Ticket', nl: 'Melding' },
          pluralName: { en: 'Tickets', nl: 'Meldingen' },
          storage: 'json',
        },
      },
      {
        ...{ id: FIELD, kind: 'field', key: 'subject' },
        body: { typeId: TYPE, name: { en: 'Subject' }, type: 'text', order: 10 },
      },
      { ...role(ROLE, 'Clerk'), key: 'clerk' },
    ];
    await saveTemplateDraft(
      conn,
      actor,
      id,
      objects.map((object) => ({ op: 'add', object })) as never,
    );
    await publishTemplateVersion(conn, actor, id);
    return id;
  });
  a = await tenantWith([role(GONE, 'Removed in the draft')]);
  b = await tenantWith([role(FOREIGN, 'Of the other tenant')]);
  // The open draft of A: a template's role by another name, a workflow, a page, a role that goes.
  await applyDraftOps(getTenantDb(a), actor, {
    expectedRev: 0,
    ops: [
      { op: 'update', id: ROLE, body: { name: { en: 'Front desk' }, grants: {}, rules: {} } },
      {
        op: 'add',
        object: {
          ...{ id: WORKFLOW, kind: 'workflow', key: 'x_tell' },
          body: {
            name: { en: 'Tell the desk' },
            enabled: false,
            trigger: { kind: 'record', typeId: TYPE, on: ['created'] },
            runAs: { kind: 'role', roleId: ROLE },
            start: STEP,
            steps: [{ id: STEP, type: 'notify', to: { roles: [ROLE] }, title: { en: 'New' } }],
          },
        },
      },
      {
        op: 'add',
        object: {
          ...{ id: PAGE, kind: 'page', key: 'x_board' },
          body: {
            title: { en: 'Board' },
            params: [],
            vars: [],
            root: { id: newId(), type: 'text', v: 1, settings: {} },
          },
        },
      },
      { op: 'remove', id: GONE },
    ] as never,
  });
}, 60_000);
afterAll(async () => {
  for (const id of [a, b]) await purgeTenant(id);
});

const names = (input: unknown, cookie = owner.cookie) =>
  app.call('tenants.objectNames', input, cookie);

/** What staff left in the log of a tenant. */
const staffRows = (tenantId: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<{ action: string; detail: unknown }>(
      `select a.action, a.detail from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action like 'staff_access.%' order by a.at, a.id`,
      [tenantId],
    ),
  );

describe('tenants.objectNames', () => {
  it('names a type, a role, a field, a workflow and a page of the draft over its template', async () => {
    const ids = [TYPE, ROLE, FIELD, WORKFLOW, PAGE];
    const res = await names({ tenantId: a, ids });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    // The whole answer: nothing else of an object, and nothing of the tenant.
    expect(res.data).toEqual({
      names: {
        [TYPE]: {
          name: { en: 'Ticket', nl: 'Melding' },
          pluralName: { en: 'Tickets', nl: 'Meldingen' },
        },
        [ROLE]: { name: { en: 'Front desk' } },
        [FIELD]: { name: { en: 'Subject' } },
        [WORKFLOW]: { name: { en: 'Tell the desk' } },
        [PAGE]: { name: { en: 'Board' } },
      },
    });
  });

  it('leaves out an unknown id, one of another tenant, one the draft removed and what is no id', async () => {
    const ids = [ROLE, LATER, FOREIGN, GONE, 'x', '\u0000', '__proto__', ROLE];
    const res = await names({ tenantId: a, ids });
    expect(res).toMatchObject({ status: 200 });
    expect(res.data).toEqual({ names: { [ROLE]: { name: { en: 'Front desk' } } } });
    // The other tenant has it, and the template's own name of the role.
    expect((await names({ tenantId: b, ids })).data).toEqual({
      names: {
        [ROLE]: { name: { en: 'Clerk' } },
        [FOREIGN]: { name: { en: 'Of the other tenant' } },
      },
    });
  });

  it('knows no name in a workspace without a configuration', async () => {
    const { tenantId } = await createTestTenant();
    try {
      expect(await names({ tenantId, ids: [TYPE] })).toMatchObject({
        status: 200,
        data: { names: {} },
      });
    } finally {
      await purgeTenant(tenantId);
    }
  });

  it('leaves one row in the log of its tenant and none in another', async () => {
    const before = { a: await staffRows(a), b: await staffRows(b) };
    expect((await names({ tenantId: a, ids: [TYPE, FOREIGN] })).status).toBe(200);
    expect(await staffRows(a)).toEqual([
      ...before.a,
      {
        action: 'staff_access.config_read',
        detail: { procedure: 'tenants.objectNames', staffName: 'owner' },
      },
    ]);
    expect(await staffRows(b)).toEqual(before.b);
  });

  it('takes 1 to 500 ids', async () => {
    const before = await staffRows(a);
    const many = Array.from({ length: 501 }, () => newId());
    expect((await names({ tenantId: a, ids: many })).status).toBe(400);
    expect((await names({ tenantId: a, ids: [] })).status).toBe(400);
    expect(await staffRows(a)).toEqual(before);
    expect((await names({ tenantId: a, ids: many.slice(1) })).status).toBe(200);
  });

  it('refuses who may not edit the configuration, an id that is none and a tenant nobody has', async () => {
    const before = await staffRows(a);
    const without = adminTestApp({
      session: { staffId: newId(), roleKey: 'nobody', secondFactor: true },
      rolePermissions: () => ['tenants.read', 'audit.read', 'upgrades.run', 'tenants.restore'],
    });
    const input = { tenantId: a, ids: [TYPE] };
    expect(await without.call('tenants.objectNames', input)).toMatchObject({
      status: 403,
      data: { code: 'FORBIDDEN' },
    });
    expect((await names(input, '')).status).toBe(401);
    expect(await names({ tenantId: 'x', ids: [TYPE] })).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } },
    });
    expect((await names({ tenantId: newId(), ids: [TYPE] })).status).toBe(404);
    expect(await staffRows(a)).toEqual(before);
  });
});

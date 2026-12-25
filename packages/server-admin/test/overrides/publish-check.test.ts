// Staff publishing and rolling back a tenant's configuration through `tenantConfig.publish` and
// `tenantConfig.rollback` (T08CS07, design part 8, 2.25): staff wrote what they publish, so no
// cover check and no hidden-field check applies to them, though their context holds no record
// right at all; the limit `workflows.active` still does (`too_many_active`, nothing written). Nor
// is their rollback judged by the features of the workspace (TUI02-F2), as that of a member is.
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  ADMIN_ROLE,
  auditRows,
  COMPANY,
  crmWorkspace,
  ensureFeatures,
  type Workspace,
} from './support.ts';

const staff = staffApp();
let owner: StaffTestSession;
let ws: Workspace;

const call = (name: string, input: Record<string, unknown> = {}) =>
  staff.call(name, { tenantId: ws.tenantId, ...input }, owner.cookie);

interface Draft {
  rev: number;
  baseVersion: number;
}
const draftOf = async (): Promise<Draft> =>
  ((await call('tenantConfig.draftGet')).data as { draft: Draft }).draft;

/** An enabled workflow on companies that runs as `roleId`, with a condition on the name. */
function workflow(roleId: string) {
  const step = newId();
  const id = newId();
  return {
    op: 'add' as const,
    object: {
      id,
      kind: 'workflow' as const,
      key: `x_staff_wf_${id.slice(-8)}`,
      body: {
        name: { en: 'W' },
        enabled: true,
        start: step,
        trigger: {
          kind: 'record',
          typeId: COMPANY,
          on: ['created'],
          when: { formula: 'name = "Acme"' },
        },
        runAs: { kind: 'role', roleId },
        steps: [{ id: step, type: 'notify', to: { roles: [ADMIN_ROLE] }, title: { en: 'T' } }],
      },
    },
  };
}

/** Applies `ops` to the current draft as staff and publishes it. */
async function publishOps(ops: unknown[]) {
  await discard();
  const start = await draftOf();
  const applied = await call('tenantConfig.draftApply', { expectedRev: start.rev, ops });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const view = applied.data as Draft;
  return call('tenantConfig.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
}
async function discard() {
  const d = (await call('tenantConfig.draftGet')).data as { draft: Draft & { open: boolean } };
  if (d.draft.open) {
    const res = await call('tenantConfig.draftDiscard', { expectedRev: d.draft.rev });
    expect(res.status).toBe(200);
  }
}
/** What a refused write must leave as it was: the versions and the config audit rows. */
const traceOf = async () => ({
  versions: (await call('tenantConfig.versions')).data,
  audit: await auditRows(ws.tenantId, `object_kind = 'config'`),
});

beforeAll(async () => {
  owner = await signInStaff('owner');
  ws = await crmWorkspace();
  await ensureFeatures('workflows.core');
  const on = await staff.call(
    'overrides.setFeature',
    { tenantId: ws.tenantId, key: 'workflows.core', enabled: true },
    owner.cookie,
  );
  expect(on.status, JSON.stringify(on.data)).toBe(200);
});

describe('the staff path through tenantConfig.publish and tenantConfig.rollback', () => {
  it('publishes and rolls back workflows beyond any member, with no cover check; the limit applies', async () => {
    // A role of the tenant that reads a type only this draft adds and holds manageMembers: no
    // member's published rights hold all of it, and staff's context holds no right at all.
    const typeId = newId();
    const roleId = newId();
    const wide = workflow(roleId);
    const res = await publishOps([
      {
        op: 'add',
        object: {
          id: typeId,
          kind: 'record_type',
          key: 'x_staff_type',
          body: { name: { en: 'T' }, pluralName: { en: 'Ts' }, storage: 'json' },
        },
      },
      {
        op: 'add',
        object: {
          id: roleId,
          kind: 'role',
          key: 'x_staff_role',
          body: {
            name: { en: 'Wide' },
            grants: { manageMembers: true },
            rules: { [typeId]: { read: { allow: true } }, [COMPANY]: { read: { allow: true } } },
          },
        },
      },
      wide,
      workflow(ADMIN_ROLE),
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const withTwo = (res.data as { version: number }).version;

    // Remove the wide one, then roll back to the version that has it: no cover check.
    const removed = await publishOps([{ op: 'remove', id: wide.object.id }]);
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    const back = await call('tenantConfig.rollback', { toVersion: withTwo });
    expect(back.status, JSON.stringify(back.data)).toBe(200);

    // The limit: two enabled workflows are live; with `workflows.active` at 2 a third is refused.
    const limit = await staff.call(
      'overrides.setLimit',
      { tenantId: ws.tenantId, key: 'workflows.active', value: 2 },
      owner.cookie,
    );
    expect(limit.status, JSON.stringify(limit.data)).toBe(200);
    await discard();
    const start = await draftOf();
    const applied = await call('tenantConfig.draftApply', {
      expectedRev: start.rev,
      ops: [workflow(ADMIN_ROLE)],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as Draft;
    const before = await traceOf();
    const third = await call('tenantConfig.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(third.status, JSON.stringify(third.data)).toBe(422);
    expect(third.data).toMatchObject({
      data: { issues: [{ path: 'objects', code: 'too_many_active' }] },
    });
    expect(await traceOf()).toEqual(before);
    await discard();

    // A rollback that makes three enabled workflows live is refused as well.
    const three = await staff.call(
      'overrides.setLimit',
      { tenantId: ws.tenantId, key: 'workflows.active', value: 3 },
      owner.cookie,
    );
    expect(three.status).toBe(200);
    const withThree = await publishOps([workflow(ADMIN_ROLE)]);
    expect(withThree.status, JSON.stringify(withThree.data)).toBe(200);
    const threeVersion = (withThree.data as { version: number }).version;
    const fewer = await publishOps([{ op: 'remove', id: wide.object.id }]);
    expect(fewer.status, JSON.stringify(fewer.data)).toBe(200);
    expect(
      (
        await staff.call(
          'overrides.setLimit',
          { tenantId: ws.tenantId, key: 'workflows.active', value: 2 },
          owner.cookie,
        )
      ).status,
    ).toBe(200);
    const beforeRollback = await traceOf();
    const refused = await call('tenantConfig.rollback', { toVersion: threeVersion });
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(refused.data).toMatchObject({
      data: { issues: [{ path: 'objects', code: 'too_many_active' }] },
    });
    expect(await traceOf()).toEqual(beforeRollback);
  }, 120_000);

  it('a rollback by staff is not judged by the features of the workspace', async () => {
    await discard();
    await ensureFeatures('access.rules');
    const rules = async (enabled: boolean) => {
      const res = await staff.call(
        'overrides.setFeature',
        { tenantId: ws.tenantId, key: 'access.rules', enabled },
        owner.cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    const id = newId();
    const body = { typeId: COMPANY, type: 'orgUnit', name: { en: 'Branch' }, order: 90 };
    await rules(true);
    const object = { id, kind: 'field', key: `x_staff_${id.slice(-8)}`, body };
    const first = await publishOps([{ op: 'add', object }]);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const changed = await publishOps([
      { op: 'update', id, body: { ...body, orgUnitDefault: 'creator' } },
    ]);
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
    await rules(false);
    const { version } = first.data as { version: number };
    const back = await call('tenantConfig.rollback', { toVersion: version });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
  }, 120_000);
});

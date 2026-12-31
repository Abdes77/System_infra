// Staff publishing and rolling back a tenant's configuration through `tenantConfig.publish` and
// `tenantConfig.rollback` (T08CS07, design part 8, 2.25): staff wrote what they publish, so no
// cover check and no hidden-field check applies to them, though their context holds no record
// right at all; the limit `workflows.active` still does (`too_many_active`, nothing written). Their
// rollback is asked for the feature keys `access.rules` and `access.tags`, as that of a member is
// (TUI02-F3).
import { getDraft, getPublished, listVersions } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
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
    // Decided before that publish: what was published meanwhile stays.
    const late = { toVersion: withTwo, expectedVersion: withTwo };
    const stale = await call('tenantConfig.rollback', late);
    expect([stale.status, stale.data]).toMatchObject([409, { data: { reason: 'stale_base' } }]);
    const live = (removed.data as { version: number }).version;
    expect((await getPublished(ws.db))?.version).toBe(live);
    const seen = { toVersion: withTwo, expectedVersion: live };
    const back = await call('tenantConfig.rollback', seen);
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
});

/** Per key: a field without and with parts the key governs. */
const GOVERNED = {
  'access.rules': {
    bare: { typeId: COMPANY, type: 'orgUnit', name: { en: 'Branch' }, order: 90 },
    part: { orgUnitDefault: 'creator' },
  },
  'access.tags': {
    bare: { typeId: COMPANY, type: 'text', name: { en: 'Text' }, order: 90 },
    part: { tags: ['secret'] },
  },
} as const;

/**
 * `tenantConfig.rollback` asks the feature keys of the workspace, as `tenantConfig.draftApply` does
 * (TUI02-F3): with `access.rules` or `access.tags` off, a rollback that would take away or change
 * what the key governs is refused like a member's, and the refusal names the key.
 */
describe.each([
  ['access.rules', 1],
  ['access.rules', 2],
  ['access.tags', 1],
  ['access.tags', 2],
] as const)('tenantConfig.rollback and the feature key %s, storage %i', (KEY, storage) => {
  /** The other key is on throughout, so what is refused is refused for `KEY`. */
  const OTHER = KEY === 'access.rules' ? 'access.tags' : 'access.rules';
  const switchKey = async (key: string, enabled: boolean) => {
    const input = { tenantId: ws.tenantId, key, enabled };
    const res = await staff.call('overrides.setFeature', input, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  };
  const governing = (enabled: boolean) => switchKey(KEY, enabled);
  const { bare, part } = GOVERNED[KEY];
  const held = { ...bare, ...part };
  const text = { typeId: COMPANY, type: 'text', name: { en: 'Note' }, order: 91 };
  const add = (kind: string, body: Record<string, unknown>) => {
    const id = newId();
    return { op: 'add' as const, object: { id, kind, key: `x_staff_${id.slice(-8)}`, body } };
  };
  /** A version with `ops`, published by staff with the key on, which is then off. */
  async function version(...ops: unknown[]): Promise<number> {
    await governing(true);
    const res = await publishOps(ops);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await governing(false);
    return (res.data as { version: number }).version;
  }
  const back = (toVersion: number) => call('tenantConfig.rollback', { toVersion });
  const passes = async (toVersion: number, label: string) => {
    const from = (await getPublished(ws.db))?.version ?? 0;
    const res = await back(toVersion);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
    expect((await getPublished(ws.db))?.version, label).toBe(from + 1);
  };
  /**
   * What a refused rollback must leave as it was: versions, draft, audit rows and outbox entries.
   * The request's own row of the staff access log, written before anything is judged, is left out.
   */
  const trace = async () => ({
    versions: await listVersions(ws.db),
    published: await getPublished(ws.db),
    draft: await getDraft(ws.db),
    audit: await auditRows(ws.tenantId, `action not like 'staff_access.%'`),
    outbox: await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(
        `select id::text as id from tenant.outbox
          where tenant_id = $1::uuid and topic <> 'staff_access.logged'
         union all
         select id::text from tenant.outbox_v2
          where tenant_id = $1::uuid and topic <> 'staff_access.logged'
         order by id`,
        [ws.tenantId],
      );
      await c.query('commit');
      return rows;
    }),
  });
  const refused = async (toVersion: number, ids: string[], label: string) => {
    const before = await trace();
    expect(before.audit.length, label).toBeGreaterThan(0);
    expect(before.outbox.length, label).toBeGreaterThan(0);
    const res = await back(toVersion);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    const { code, data } = res.data as { code: string; data: { issues: { path: string }[] } };
    expect(code, label).toBe('VALIDATION');
    const issues = [...data.issues].sort((a, b) => (a.path < b.path ? -1 : 1));
    expect(issues, label).toEqual(
      [...ids].sort().map((id) => ({ path: `objects.${id}`, code: 'feature_off', message: KEY })),
    );
    expect(await trace(), `${label}: nothing written`).toEqual(before);
  };

  beforeAll(async () => {
    await ensureFeatures(KEY, OTHER);
    ws = await crmWorkspace();
    await switchKey(OTHER, true);
    if (storage === 2) await toRows(ws.db);
    expect(await storageOf(ws.db)).toBe(storage);
  }, 120_000);

  it('refused with the key off, naming the key and writing nothing; passes once staff switch it on', async () => {
    const field = add('field', bare);
    const { id } = field.object;
    const without = await version(field);
    const withIt = await version({ op: 'update', id, body: held });
    await refused(without, [id], 'the governed part would go');
    // The draft route says the same of the same change, at its operation.
    const { rev } = await draftOf();
    const ops = [{ op: 'update', id, body: bare }];
    const draft = await call('tenantConfig.draftApply', { expectedRev: rev, ops });
    expect(draft.status, JSON.stringify(draft.data)).toBe(422);
    expect((draft.data as { data: unknown }).data).toEqual({
      issues: [{ path: 'ops.0', code: 'feature_off', message: KEY }],
    });
    await governing(true);
    await passes(without, 'with the key on');
    await passes(withIt, 'and back');
    await governing(false);
    await refused(without, [id], 'the key off again');
  }, 120_000);

  it('passes with the key off when it takes nothing away', async () => {
    const [field, plain] = [add('field', held), add('field', text)];
    const { id } = field.object;
    const none = (await getPublished(ws.db))?.version ?? 0;
    const first = await version(field, plain);
    const renamed = { ...held, name: { en: 'Office' } };
    await version(
      { op: 'update', id, body: renamed },
      { op: 'update', id: plain.object.id, body: { ...text, name: { en: 'Remark' } } },
    );
    await passes(first, 'the same governed parts');
    // An object the target version does not have is removed, and comes back as it last was.
    await passes(none, 'the object goes');
    await passes(first, 'the object comes back');
  }, 120_000);

  it('the delegation rule is still not asked of staff', async () => {
    // Roles beyond the rights staff's context holds, which is none: nothing a key governs.
    const wide = (more: Record<string, unknown>) => ({
      name: { en: 'Wide' },
      grants: { manageMembers: true, ...more },
      rules: { [COMPANY]: { read: { allow: true }, delete: { allow: true } } },
    });
    const role = add('role', wide({ customize: true }));
    const first = await version(role);
    await version({ op: 'update', id: role.object.id, body: wide({}) });
    await passes(first, 'the wider role comes back');
  }, 120_000);
});

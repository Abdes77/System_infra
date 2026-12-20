// The caller's check of `publish` and `rollback` (configuration.md §7.3, §7.14, §7.15; T08CS07):
// in both storages it runs last, under the lock, with the published stack as `before` and the
// stack the write makes live as `after` (the draft's for a publish, the target version's for a
// rollback); `roleIdsOf` reads `tenant.user_roles` in the write's transaction. What it throws
// refuses the write: versions, draft, `draft_rev`, `audit_log` and the outbox stay as they were.
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigStack,
  type DraftOp,
} from '../../src/index.ts';
import {
  applyDraftOps,
  getDraft,
  getPublished,
  listVersions,
  type PublishCheck,
  type PublishCheckInput,
  publish,
  rollback,
} from '../../src/server/index.ts';
import {
  asAdmin,
  CRM,
  conflict,
  docOf,
  id,
  invalid,
  layerOf,
  publishFixtures,
  purgeTenants,
  refuses,
  type Tenant,
  tenantWith,
  traceOf,
  userActor,
} from '../contract/helpers.ts';

const P1 = { templateId: CRM, version: 1 };
const customized = (): ConfigDoc => ({
  ...docOf('tenant-customized'),
  schemaVersion: CONFIG_SCHEMA_VERSION,
});
const add = (n: string): DraftOp =>
  ({
    op: 'add',
    object: {
      id: id(n),
      kind: 'field',
      key: `x_f${n}`,
      body: { typeId: id('102'), type: 'text', name: { en: `F${n}` }, order: 99 },
    },
  }) as DraftOp;

class Refused extends Error {}

/** A check that keeps what it was given (with the role ids of `user`) and then throws or passes. */
function recorder(user: string, refuse: boolean) {
  const seen: { input: PublishCheckInput; roleIds: string[]; nobody: string[] }[] = [];
  const check: PublishCheck = async (input) => {
    seen.push({
      input,
      roleIds: await input.roleIdsOf(user),
      nobody: await input.roleIdsOf(newId()),
    });
    if (refuse) throw new Refused('refused by the check');
  };
  return { seen, check };
}

/** Everything a refused publish or rollback must leave as it was. */
async function snapshot(t: Tenant) {
  const [versions, draft, published, trace, audit, outbox] = await Promise.all([
    listVersions(t.db),
    getDraft(t.db),
    getPublished(t.db),
    traceOf(t),
    asAdmin(t, `select count(*)::int as n from tenant.audit_log`),
    asAdmin(t, `select count(*)::int as n from tenant.outbox`),
  ]);
  return { versions, draft, published, trace, audit, outbox };
}

const pinsOf = (stack: ConfigStack) =>
  stack.layers.map((l) => ({ templateId: l.templateId, version: l.version }));
const idsOf = (stack: ConfigStack) =>
  ((stack.doc as ConfigDoc).objects ?? []).map((o) => o.id).sort();

beforeAll(() => publishFixtures('crm-template-v1'));
afterAll(() => purgeTenants());

describe.each([1, 2] as const)('the publish check in storage %i', (storage) => {
  it('publish: the check sees the published and the draft stacks; a throw writes nothing', async () => {
    const t = await tenantWith(customized(), [P1], storage);
    const user = newId();
    const roles = [newId(), newId()].sort();
    await setUserRoles(t.db, userActor, user, [roles[1] as string, roles[0] as string]);
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('c01')] });
    const before = await snapshot(t);

    const refusing = recorder(user, true);
    await expect(
      publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev }, refusing.check),
    ).rejects.toBeInstanceOf(Refused);
    expect(await snapshot(t)).toEqual(before);

    expect(refusing.seen.length).toBeGreaterThanOrEqual(1);
    const { input, roleIds, nobody } = refusing.seen.at(-1) as (typeof refusing.seen)[number];
    expect(roleIds).toEqual(roles);
    expect(nobody).toEqual([]);
    // `roleIdsOf` reads in the write's transaction: once the write is over it cannot read.
    await expect(input.roleIdsOf(user)).rejects.toThrow(/transaction/i);
    expect(pinsOf(input.before)).toEqual([P1]);
    expect(pinsOf(input.after)).toEqual([P1]);
    expect(input.before.layers[0]?.doc).toEqual(layerOf('crm-template-v1').doc);
    expect(idsOf(input.before)).toEqual(
      customized()
        .objects.map((o) => o.id)
        .sort(),
    );
    expect(idsOf(input.after)).toEqual(view.doc.objects.map((o) => o.id).sort());
    expect(idsOf(input.after)).toContain(id('c01'));
    expect(idsOf(input.before)).not.toContain(id('c01'));

    // A check that passes lets the write through.
    const passing = recorder(user, false);
    const info = await publish(
      t.db,
      userActor,
      { baseVersion: 1, expectedRev: view.rev },
      passing.check,
    );
    expect(info).toMatchObject({ version: 2, source: 'publish' });
    expect(passing.seen.length).toBeGreaterThanOrEqual(1);
  });

  it('publish: the check runs after every other refusal', async () => {
    const t = await tenantWith(customized(), [P1], storage);
    const user = newId();
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('c02')] });
    const r = recorder(user, true);
    await refuses(
      () => publish(t.db, userActor, { baseVersion: 2, expectedRev: view.rev }, r.check),
      conflict('stale_base'),
    );
    await refuses(
      () => publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev + 1 }, r.check),
      conflict('draft_rev'),
    );
    await refuses(
      () =>
        publish(
          t.db,
          userActor,
          { baseVersion: 1, expectedRev: view.rev, note: 'x'.repeat(501) },
          r.check,
        ),
      invalid(['note', 'too_long']),
    );
    await refuses(
      () => rollback(t.db, userActor, { toVersion: 1 }, r.check),
      invalid(['toVersion', 'unknown_version']),
    );
    expect(r.seen).toEqual([]);
  });

  it('publish: the check runs after DraftView.issues', async () => {
    const t = await tenantWith(customized(), [P1], storage);
    const r = recorder(newId(), true);
    // A field of a record type nobody has: the draft is stored, with an issue of §4.2.
    const orphan = {
      op: 'add',
      object: {
        id: id('c05'),
        kind: 'field',
        key: 'x_fc05',
        body: { typeId: id('999'), type: 'text', name: { en: 'Fc05' }, order: 99 },
      },
    } as DraftOp;
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [orphan] });
    expect(view.issues.length).toBeGreaterThan(0);
    const before = await snapshot(t);
    const refused = publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev }, r.check);
    await expect(refused).rejects.not.toBeInstanceOf(Refused);
    await expect(refused).rejects.toMatchObject({ issues: view.issues });
    expect(r.seen).toEqual([]);
    expect(await snapshot(t)).toEqual(before);
  });

  it('rollback: the check sees the published and the target stacks; a throw writes nothing', async () => {
    const t = await tenantWith(customized(), [P1], storage);
    const user = newId();
    const role = newId();
    await setUserRoles(t.db, userActor, user, [role]);
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('c03')] });
    await publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev });
    const before = await snapshot(t);

    const refusing = recorder(user, true);
    await expect(
      rollback(t.db, userActor, { toVersion: 1, note: 'back' }, refusing.check),
    ).rejects.toBeInstanceOf(Refused);
    expect(await snapshot(t)).toEqual(before);
    const { input, roleIds } = refusing.seen.at(-1) as (typeof refusing.seen)[number];
    expect(roleIds).toEqual([role]);
    expect(idsOf(input.before)).toContain(id('c03'));
    expect(idsOf(input.after)).toEqual(
      customized()
        .objects.map((o) => o.id)
        .sort(),
    );
    expect(pinsOf(input.after)).toEqual([P1]);

    const passing = recorder(user, false);
    const info = await rollback(t.db, userActor, { toVersion: 1 }, passing.check);
    expect(info).toMatchObject({ version: 3, source: 'rollback' });
    expect(passing.seen.length).toBeGreaterThanOrEqual(1);
  });

  it('without a check publish and rollback behave as before', async () => {
    const t = await tenantWith(customized(), [P1], storage);
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('c04')] });
    expect(await publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev })).toMatchObject(
      { version: 2 },
    );
    expect(await rollback(t.db, userActor, { toVersion: 1 })).toMatchObject({ version: 3 });
  });
});

// K1, access scopes (design part 12, 5.2, T12C): an `orgUnit` value naming B's unit; role
// variables ("my units and below", "colleagues") of the member of both tenants, who has units and
// groups in both; a link rule (`via`) through `reference` and `multiReference` fields that hold the
// id of a record of B; the process-wide attribute cache read with A's database, B's, then A's; and
// a list filter of A that names B's unit. Each case has a control that shows the same call works
// with A's own ids, and B is unchanged after each (`fingerprint`, `changed`, `leaksOf`).
import './faults.ts';
import { FEATURE_KEYS } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  holderAttributes,
  listVersions,
  loadAccess,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  createRoleCache,
  getUserAttributes,
  saveGroup,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type Answer, callAs } from './api.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const actor = { userId: null, staffId: null, requestId: 'k1-access-scopes' };
/** Roles are read afresh on every request: the cases change the member's roles between calls. */
const roles = createRoleCache({ ttlMs: 0 });
const app = testApp({ roles });
const en = (text: string) => ({ en: text });
const expr = (root: Record<string, unknown>) => ({ v: 1, root });
const FEATURES = FEATURE_KEYS.filter((key) => key !== 'admin.core' && key !== 'staff');

// The configuration both tenants get, with the same ids (as two tenants on one template have).
const BRANCH = newId();
const UNITS_ROLE = newId();
const COLLEAGUES_ROLE = newId();
const LINK_ROLE = newId();
const CONTACT = newId();
const CONTACT_NAME = newId();
const CONTACT_ACCT = newId();
const CONTACT_ACCTS = newId();

let w: World;
let before: Record<string, string>;
let sharedType: string;
let nameField: string;
/** The member of both tenants, signed in on B's host. */
let dualOnB: TestSession;
let otherGroupId: string;
let aMember: TestSession;
let bMember: TestSession;

interface Scope {
  unit: string;
  child: string;
  other: string;
}
let scopeA: Scope;
let scopeB: Scope;

const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const dualA = () => ({ host: w.a.ids.host, cookie: w.dual.onA.cookie });
const dualB = () => ({ host: w.b.ids.host, cookie: dualOnB.cookie });

async function addToConfig(t: Tenant, ops: unknown[]): Promise<void> {
  const draft = await getDraft(t.db);
  const view = await applyDraftOps(t.db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
  const versions = await listVersions(t.db);
  await publish(t.db, actor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  await refresh(t);
}
const add = (id: string, kind: string, key: string, body: unknown) => ({
  op: 'add' as const,
  object: { id, kind, key, body },
});

/** Units of a tenant: its own, one below it and one beside it, none of them the member's child. */
async function unitsOf(t: Tenant): Promise<Scope> {
  const made = async (parentId: string | null, label: string) => {
    const saved = await saveOrgUnit(t.db, actor, {
      parentId,
      kind: 'team',
      code: `${t.sentinel}${label}`,
      name: en(`${t.sentinel} ${label}`),
    });
    t.ownIds.push(saved.id);
    return saved.id;
  };
  return {
    unit: t.ids.orgUnitId,
    child: await made(t.ids.orgUnitId, 'child'),
    other: await made(null, 'other'),
  };
}

/** The records a member holds in a tenant when "my units and below" and "colleagues" apply. */
async function seedRecords(t: Tenant, scope: Scope, owner: TestSession, member: TestSession) {
  const make = async (session: TestSession, name: string, branch: string | null) => {
    const res = await callAs(app, { host: t.ids.host, cookie: session.cookie }, 'records.create', {
      typeId: sharedType,
      values: { [nameField]: `${t.sentinel} ${name}`, ...(branch ? { [BRANCH]: branch } : {}) },
    });
    expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(200);
    t.ownIds.push((res.data as { id: string }).id);
  };
  await make(owner, 'in unit', scope.unit);
  await make(owner, 'in child', scope.child);
  await make(owner, 'in other', scope.other);
  await make(owner, 'no unit', null);
  await make(member, 'by colleague', null);
}

/** Direct insert of a record that no API call could make: its links name a record of B. */
async function insertContact(
  t: Tenant,
  name: string,
  acct: string | null,
  accts: string[],
): Promise<string> {
  const id = newId();
  const data: Record<string, unknown> = { [CONTACT_NAME]: name };
  if (acct) data[CONTACT_ACCT] = acct;
  if (accts.length > 0) data[CONTACT_ACCTS] = accts;
  // The record table of the tenant's own storage layout (design part-02 2.15).
  const { records } = await recordTablesOf(t.db, CONTACT);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    await c.query(
      `insert into ${records}
         (tenant_id, id, type_id, owner_id, created_at, created_by, updated_at, updated_by, version, data)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, now(), $4::uuid, now(), $4::uuid, 1, $5::jsonb)`,
      [t.ids.tenantId, id, CONTACT, t.ids.ownerId, JSON.stringify(data)],
    );
    const links = [
      ...(acct ? [[CONTACT_ACCT, acct]] : []),
      ...accts.map((to) => [CONTACT_ACCTS, to]),
    ];
    for (const [field, to] of links) {
      await c.query(
        `insert into tenant.record_links (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)`,
        [t.ids.tenantId, CONTACT, id, field, to],
      );
    }
    await c.query('commit');
  });
  t.ownIds.push(id);
  return id;
}

async function contactVersion(t: Tenant, id: string): Promise<number> {
  const { records } = await recordTablesOf(t.db, CONTACT);
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    const found = await c.query(`select version from ${records} where id = $1::uuid`, [id]);
    await c.query('commit');
    return found;
  });
  return Number(rows[0]?.version);
}

beforeAll(async () => {
  w = await createWorld(app);
  sharedType = w.shared.sharedTypeId;
  nameField = w.shared.nameFieldId;
  const ops = [
    add(BRANCH, 'field', 'x_branch', {
      typeId: sharedType,
      type: 'orgUnit',
      name: en('Branch'),
      order: 200,
    }),
    // "My units and below": the records of the member's units and the units below them.
    add(UNITS_ROLE, 'role', 'x_units', {
      name: en('My units'),
      grants: {},
      rules: {
        [sharedType]: {
          read: {
            allow: true,
            when: expr({
              op: 'in',
              left: { field: BRANCH },
              right: [{ var: 'user.orgUnitsBelow' }],
            }),
          },
        },
      },
    }),
    // "Colleagues": the records of people who share a unit or a group with the member.
    add(COLLEAGUES_ROLE, 'role', 'x_colleagues', {
      name: en('Colleagues'),
      grants: {},
      rules: {
        [sharedType]: {
          read: {
            allow: true,
            when: expr({
              op: 'in',
              left: { field: 'ownerId' },
              right: [{ var: 'user.colleagues' }],
            }),
          },
        },
      },
    }),
    add(CONTACT, 'record_type', 'x_contact', {
      name: en('Contact'),
      pluralName: en('Contacts'),
      storage: 'json',
    }),
    add(CONTACT_NAME, 'field', 'x_cname', {
      typeId: CONTACT,
      type: 'text',
      name: en('Name'),
      order: 10,
    }),
    add(CONTACT_ACCT, 'field', 'x_acct', {
      typeId: CONTACT,
      type: 'reference',
      name: en('Account'),
      order: 20,
      targetTypeId: sharedType,
    }),
    add(CONTACT_ACCTS, 'field', 'x_accts', {
      typeId: CONTACT,
      type: 'multiReference',
      name: en('Accounts'),
      order: 30,
      targetTypeId: sharedType,
    }),
    // A link rule: a contact is the member's through the account it points at, which the member
    // must be able to read (the target's own read rule, one step).
    add(LINK_ROLE, 'role', 'x_link', {
      name: en('Through account'),
      grants: {},
      rules: {
        [CONTACT]: {
          read: { allow: true, via: [{ field: CONTACT_ACCT }, { field: CONTACT_ACCTS }] },
          update: { allow: true, via: [{ field: CONTACT_ACCT }, { field: CONTACT_ACCTS }] },
        },
        [sharedType]: { read: { allow: true } },
      },
    }),
  ];
  await addToConfig(w.a, ops);
  await addToConfig(w.b, ops);

  scopeA = await unitsOf(w.a);
  scopeB = await unitsOf(w.b);
  // The member of both tenants has units and groups in both: A's unit and group in A, B's unit,
  // another unit of B and B's group in B.
  const otherGroup = await saveGroup(w.b.db, actor, {
    key: 'k1_other_group',
    name: en(`${w.b.sentinel} other group`),
  });
  w.b.ownIds.push(otherGroup.id);
  otherGroupId = otherGroup.id;
  await setMembership(w.a.db, actor, w.dual.userId, [{ orgUnitId: scopeA.unit, isPrimary: true }], {
    groupIds: [w.a.ids.groupId],
  });
  await setMembership(
    w.b.db,
    actor,
    w.dual.userId,
    [
      { orgUnitId: scopeB.unit, isPrimary: true },
      { orgUnitId: scopeB.other, includeBelow: false },
    ],
    { groupIds: [w.b.ids.groupId, otherGroup.id] },
  );
  dualOnB = await signInAs(w.dual.email, w.b.ids.host);
  aMember = await signInAs(w.a.memberEmail, w.a.ids.host);
  bMember = await signInAs(w.b.memberEmail, w.b.ids.host);
  await seedRecords(w.a, scopeA, w.a.owner, aMember);
  await seedRecords(w.b, scopeB, w.b.owner, bMember);
  before = await fingerprint(w.b);
}, 240_000);

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};
const issuesOf = (answer: Answer): { path: string; code: string }[] =>
  (answer.data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues ?? [];
/** Sets the member's roles in a tenant; a change of B's own roles is setup, so B's baseline moves. */
const holds = async (t: Tenant, userId: string, roleIds: string[]) => {
  await setUserRoles(t.db, actor, userId, roleIds);
  if (t === w.b) before = await fingerprint(w.b);
};
const namesOf = (answer: Answer): string[] =>
  (answer.data as { rows: { values: Record<string, unknown> }[] }).rows
    .map((r) => String(r.values[nameField] ?? r.values[CONTACT_NAME]))
    .sort();
const list = (who: { host: string; cookie: string }, typeId: string, filter?: unknown) =>
  callAs(app, who, 'records.list', { typeId, ...(filter ? { filter } : {}) });

describe('access scopes across tenants', () => {
  it("record field orgUnit: a create and an update in A with B's unit are unknown_org_unit", async () => {
    const created = async (branch: string) =>
      callAs(app, asA(), 'records.create', {
        typeId: sharedType,
        values: { [nameField]: `${w.a.sentinel} unit value`, [BRANCH]: branch },
      });
    const refused = await created(w.b.ids.orgUnitId);
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(issuesOf(refused)).toEqual([{ path: BRANCH, code: 'unknown_org_unit' }]);
    expect(leaksOf(refused.data, w.b, [w.b.ids.orgUnitId])).toEqual([]);
    // B's other units are no units of A either, whatever their place in B's tree.
    for (const id of [scopeB.child, scopeB.other]) {
      const other = await created(id);
      expect(issuesOf(other), id).toEqual([{ path: BRANCH, code: 'unknown_org_unit' }]);
    }
    // The control: A's own unit is accepted.
    const control = await created(scopeA.unit);
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(control.data).toMatchObject({ values: { [BRANCH]: scopeA.unit } });

    // The update: the record of A keeps its value after the refused change.
    const target = (control.data as { id: string; version: number }).id;
    const update = (branch: string, expectedVersion: number) =>
      callAs(app, asA(), 'records.update', {
        typeId: sharedType,
        id: target,
        expectedVersion,
        values: { [BRANCH]: branch },
      });
    const refusedUpdate = await update(w.b.ids.orgUnitId, 1);
    expect(refusedUpdate.status, JSON.stringify(refusedUpdate.data)).toBe(422);
    expect(issuesOf(refusedUpdate)).toEqual([{ path: BRANCH, code: 'unknown_org_unit' }]);
    expect(leaksOf(refusedUpdate.data, w.b, [w.b.ids.orgUnitId])).toEqual([]);
    const kept = await callAs(app, asA(), 'records.get', { typeId: sharedType, id: target });
    expect(kept.data).toMatchObject({ version: 1, values: { [BRANCH]: scopeA.unit } });
    const controlUpdate = await update(scopeA.child, 1);
    expect(controlUpdate.status, JSON.stringify(controlUpdate.data)).toBe(200);
    expect(controlUpdate.data).toMatchObject({ values: { [BRANCH]: scopeA.child } });
    await expectBUnchanged();
  });

  it("role variables: the policy built for the member of both tenants holds A's units and colleagues, in B only B's", async () => {
    await holds(w.a, w.dual.userId, [UNITS_ROLE, COLLEAGUES_ROLE]);
    await holds(w.b, w.dual.userId, [UNITS_ROLE, COLLEAGUES_ROLE]);
    const accessIn = (t: Tenant) =>
      loadAccess({
        tenantId: t.ids.tenantId,
        user: { id: w.dual.userId },
        features: FEATURES,
        roles,
      });

    const inA = await accessIn(w.a);
    expect(inA.attributes).toEqual({
      orgUnits: [scopeA.unit],
      orgUnitsBelow: [scopeA.unit, scopeA.child].sort(),
      groups: [w.a.ids.groupId],
      colleagues: [w.dual.userId, w.a.ids.memberId].sort(),
      primaryOrgUnit: scopeA.unit,
    });
    const policyA = JSON.stringify(inA.policy);
    for (const id of [scopeA.unit, scopeA.child, w.a.ids.memberId, w.dual.userId]) {
      expect(policyA, `A's policy holds ${id}`).toContain(id);
    }
    for (const id of [scopeA.other])
      expect(policyA, 'a unit the member is not in').not.toContain(id);
    expect(leaksOf(inA.policy, w.b)).toEqual([]);
    expect(leaksOf(inA.attributes, w.b)).toEqual([]);
    expect(leaksOf(inA.config, w.b)).toEqual([]);

    // Through the records the member sees in A: units and colleagues of A, nothing of B.
    const seenA = await list(dualA(), sharedType);
    expect(seenA.status, JSON.stringify(seenA.data)).toBe(200);
    expect(namesOf(seenA)).toEqual(
      [
        `${w.a.sentinel} in unit`,
        `${w.a.sentinel} in child`,
        `${w.a.sentinel} by colleague`,
        // The record the first case made and moved into A's child unit.
        `${w.a.sentinel} unit value`,
      ].sort(),
    );
    expect(leaksOf(seenA.data, w.b)).toEqual([]);

    // The control: the same in B shows B's units and B's colleagues.
    const inB = await accessIn(w.b);
    expect(inB.attributes).toEqual({
      orgUnits: [scopeB.unit, scopeB.other].sort(),
      orgUnitsBelow: [scopeB.unit, scopeB.child, scopeB.other].sort(),
      groups: [w.b.ids.groupId, otherGroupId].sort(),
      colleagues: expect.arrayContaining([w.dual.userId, w.b.ids.memberId]),
      primaryOrgUnit: scopeB.unit,
    });
    const policyB = JSON.stringify(inB.policy);
    for (const id of [scopeB.unit, scopeB.child, scopeB.other, w.b.ids.memberId]) {
      expect(policyB, `B's policy holds ${id}`).toContain(id);
    }
    expect(leaksOf(inB.policy, w.a)).toEqual([]);
    expect(leaksOf(inB.attributes, w.a)).toEqual([]);
    const seenB = await list(dualB(), sharedType);
    expect(seenB.status, JSON.stringify(seenB.data)).toBe(200);
    expect(namesOf(seenB)).toEqual(
      [
        `${w.b.sentinel} in unit`,
        `${w.b.sentinel} in child`,
        `${w.b.sentinel} in other`,
        `${w.b.sentinel} by colleague`,
      ].sort(),
    );
    expect(leaksOf(seenB.data, w.a)).toEqual([]);
    await expectBUnchanged();
  });

  it("list filter: in over the orgUnit field with B's unit returns no row of B, with A's unit A's rows", async () => {
    await holds(w.a, w.dual.userId, [UNITS_ROLE, COLLEAGUES_ROLE]);
    const inUnits = (...ids: string[]) => ({
      v: 1,
      root: { op: 'in', left: { field: BRANCH }, right: ids.map((value) => ({ value })) },
    });
    const control = await list(asA(), sharedType, inUnits(scopeA.unit));
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    const controlNames = namesOf(control);
    expect(controlNames).toContain(`${w.a.sentinel} in unit`);
    expect(controlNames.every((n) => n.startsWith(w.a.sentinel))).toBe(true);

    for (const who of [asA(), dualA()]) {
      const attack = await list(who, sharedType, inUnits(w.b.ids.orgUnitId, scopeB.child));
      expect(attack.status, JSON.stringify(attack.data)).toBe(200);
      expect(namesOf(attack)).toEqual([]);
      expect(leaksOf(attack.data, w.b, [w.b.ids.orgUnitId, scopeB.child])).toEqual([]);
    }
    // Both units named: A's rows only, the same as with A's unit alone.
    const both = await list(asA(), sharedType, inUnits(scopeA.unit, w.b.ids.orgUnitId));
    expect(namesOf(both)).toEqual(controlNames);
    expect(leaksOf(both.data, w.b, [w.b.ids.orgUnitId])).toEqual([]);
    // B's own rows with that unit exist, and B itself lists them.
    const inB = await list(
      { host: w.b.ids.host, cookie: w.b.owner.cookie },
      sharedType,
      inUnits(scopeB.unit),
    );
    expect(namesOf(inB)).toContain(`${w.b.sentinel} in unit`);
    // The member who sees only their units gets the same: nothing of B.
    const member = await list(dualA(), sharedType, inUnits(scopeA.unit, w.b.ids.orgUnitId));
    expect(namesOf(member)).toEqual([`${w.a.sentinel} in unit`]);
    await expectBUnchanged();
  });

  it('link rule: a record of A whose reference fields hold a record of B is invisible and unwritable through via', async () => {
    await holds(w.a, w.dual.userId, [LINK_ROLE]);
    // The control and the attack depend on this: the member reads that record of B in B.
    await holds(w.b, w.dual.userId, [w.shared.roleId]);
    const inBOwn = await callAs(app, dualB(), 'records.get', {
      typeId: sharedType,
      id: w.b.ids.recordId,
    });
    expect(inBOwn.status, JSON.stringify(inBOwn.data)).toBe(200);
    expect(JSON.stringify(inBOwn.data)).toContain(w.b.sentinel);

    const own = await insertContact(w.a, `${w.a.sentinel} own`, w.a.ids.recordId, [
      w.a.ids.spareRecordId,
    ]);
    const ownRef = await insertContact(w.a, `${w.a.sentinel} own ref`, w.a.ids.recordId, []);
    const ownMulti = await insertContact(w.a, `${w.a.sentinel} own multi`, null, [
      w.a.ids.recordId,
    ]);
    const viaRef = await insertContact(w.a, `${w.a.sentinel} b ref`, w.b.ids.recordId, []);
    const viaMulti = await insertContact(w.a, `${w.a.sentinel} b multi`, null, [w.b.ids.recordId]);
    const viaBoth = await insertContact(w.a, `${w.a.sentinel} b both`, w.b.ids.recordId, [
      w.b.ids.recordId,
    ]);
    const mixed = await insertContact(w.a, `${w.a.sentinel} mixed`, w.b.ids.recordId, [
      w.b.ids.recordId,
      w.a.ids.recordId,
    ]);
    const attacks = [viaRef, viaMulti, viaBoth];
    const controls = [own, ownRef, ownMulti, mixed];

    const seen = await list(dualA(), CONTACT);
    expect(seen.status, JSON.stringify(seen.data)).toBe(200);
    const rows = (seen.data as { rows: { id: string }[] }).rows.map((r) => r.id).sort();
    expect(rows).toEqual(controls.sort());
    // `mixed` holds B's id in a field of A's own data: it is the member's through its other branch.
    expect(leaksOf(seen.data, w.b, [w.b.ids.recordId])).toEqual([]);
    // A record of A that holds the id of B's record shows it only in the attacks.
    for (const id of attacks) expect(rows).not.toContain(id);

    const versionsBefore = await Promise.all(attacks.map((id) => contactVersion(w.a, id)));
    for (const id of attacks) {
      const got = await callAs(app, dualA(), 'records.get', { typeId: CONTACT, id });
      // A record the member may not read is no record: `null`, as for an id that never existed.
      expect(got.status, `get ${id}: ${JSON.stringify(got.data)}`).toBe(200);
      expect(got.data).toEqual({ json: null });
      expect(leaksOf(got.data, w.b)).toEqual([]);
      const wrote = await callAs(app, dualA(), 'records.update', {
        typeId: CONTACT,
        id,
        expectedVersion: 1,
        values: { [CONTACT_NAME]: `${w.a.sentinel} taken over` },
      });
      expect(wrote.status, `update ${id}: ${JSON.stringify(wrote.data)}`).toBe(404);
      expect(leaksOf(wrote.data, w.b)).toEqual([]);
    }
    expect(await Promise.all(attacks.map((id) => contactVersion(w.a, id)))).toEqual(versionsBefore);

    // The controls: through a record of A's own, each field reads and writes.
    for (const id of controls) {
      const got = await callAs(app, dualA(), 'records.get', { typeId: CONTACT, id });
      expect(got.status, `get ${id}: ${JSON.stringify(got.data)}`).toBe(200);
      const wrote = await callAs(app, dualA(), 'records.update', {
        typeId: CONTACT,
        id,
        expectedVersion: 1,
        values: { [CONTACT_NAME]: `${w.a.sentinel} renamed` },
      });
      expect(wrote.status, `update ${id}: ${JSON.stringify(wrote.data)}`).toBe(200);
    }
    await expectBUnchanged();
  });

  it("attribute cache: the member of both tenants read with A's database, then B's, then A's again is each tenant's own", async () => {
    resetLoaderCaches();
    const inA = await loadConfigInput(w.a.ids.tenantId);
    const inB = await loadConfigInput(w.b.ids.tenantId);
    const read = (stack: typeof inA, t: Tenant) => holderAttributes(stack, t.db, w.dual.userId);

    const first = await read(inA, w.a);
    const second = await read(inB, w.b);
    const third = await read(inA, w.a);
    expect(first?.orgUnits).toEqual([scopeA.unit]);
    expect(second?.orgUnits).toEqual([scopeB.unit, scopeB.other].sort());
    expect(third).toEqual(first);
    expect(await read(inB, w.b)).toEqual(second);
    expect(leaksOf(first, w.b)).toEqual([]);
    expect(leaksOf(third, w.b)).toEqual([]);
    expect(leaksOf(second, w.a)).toEqual([]);
    // Each answer is the tenant's own as its database gives it now.
    expect(third).toEqual(await getUserAttributes(w.a.db, w.dual.userId));
    expect(second).toEqual(await getUserAttributes(w.b.db, w.dual.userId));
    // A caller who changes an answer changes nobody else's.
    first?.orgUnits.push(scopeB.unit);
    expect((await read(inA, w.a))?.orgUnits).toEqual([scopeA.unit]);
    // The request path reads the same entry: the list of A is still A's.
    await holds(w.a, w.dual.userId, [UNITS_ROLE, COLLEAGUES_ROLE]);
    const seen = await list(dualA(), sharedType);
    expect(namesOf(seen)).toContain(`${w.a.sentinel} in unit`);
    expect(leaksOf(seen.data, w.b)).toEqual([]);
    await expectBUnchanged();
  });
});

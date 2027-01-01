// permissions.md §2.17 over every door by which a role reaches people: a field that one role shows is
// not opened by it on the records of another role that keeps it back, unless who gives it has the right
// over those. Members, invitations, the default roles of a sign-on connection, the map of the
// directory's groups, a publish and a rollback; whichever of the two roles comes first.
import type { ConfigObject } from '@erp/config';
import { getDraft, listVersions } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { rolesHeldTogether } from '../../src/procedures/publishing.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { testApp } from '../../src/testing.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { clientOf, type Directory, roleEntry } from '../scim/support.ts';
import { verifyDomain } from '../sso/support.ts';
import { answer, crmWorkspace, DEAL, type Member, objectOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'opened-fields-doors' };
const [LESSER, FULL, BLIND, KEEPS, SHOWS] = [newId(), newId(), newId(), newId(), newId()];
const PAY = newId();
const NAME = objectOf('field', 'name', DEAL).id;
const en = (text: string) => ({ en: text });
const all = { allow: true };
const some = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'Ours' } } },
};
const GRANTS = { manageMembers: true, 'config.edit.roles': true, 'config.publish': true };
const body = (rule: object, grants: object = {}) => ({
  name: en('Role'),
  grants,
  rules: { [DEAL]: rule },
});
const role = (id: string, key: string, rule: object, grants?: object) =>
  ({ id, kind: 'role', key, rev: 1, body: body(rule, grants) }) as unknown as ConfigObject;
const hidden = { fields: { [PAY]: 'hidden' } };
const objects = [
  {
    id: PAY,
    kind: 'field',
    key: 'x_pay',
    rev: 1,
    body: { typeId: DEAL, name: en('Pay'), order: 91, type: 'text' },
  } as ConfigObject,
  role(LESSER, 'x_lesser', { read: some }, GRANTS),
  role(FULL, 'x_full', { read: all }, GRANTS),
  role(BLIND, 'x_blind', { read: all, ...hidden }, GRANTS),
  role(KEEPS, 'x_keeps', { read: all, ...hidden }),
  role(SHOWS, 'x_shows', { read: some }),
];

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const { group } = clientOf(app);
let w: Directory;
let giver: Member;
let friend: Member;
const give = (who: Member, ...roleIds: string[]) => setUserRoles(w.db, actor, who.userId, roleIds);

beforeAll(async () => {
  const plan = ['core', 'builder', 'signin.scim', 'signin.sso', 'org.units'];
  const seeded = await crmWorkspace(await seedPlan(plan), objects);
  const domain = `${unique('d')}.example`;
  await verifyDomain(seeded, domain);
  w = { ...seeded, domain, token: await createScimToken(seeded.db, actor, 'directory') };
  giver = w.mover;
  friend = w.members.sales;
  for (const m of Object.values(w.members)) await give(m);
}, 180_000);
beforeEach(async () => {
  await give(giver, LESSER);
  await give(friend, KEEPS);
});

/** The status of a call, and the issues of a refusal. */
const ask = async (path: string, input: unknown) => {
  const res = await answer<{ data?: { issues?: unknown } }>(
    app.as(giver.session, w.host).call(path, input),
  );
  return [res.status, res.status === 200 ? undefined : res.data.data?.issues];
};
const DONE = [200, undefined];
const refused = (at: string, id: string, named = true) => [
  422,
  [
    {
      path: `${at}.${id}`,
      code: 'exceeds_own_rights',
      message: 'field_opened',
      ...(named ? { fieldId: PAY } : {}),
    },
  ],
];
const setRoles = (...roleIds: string[]) =>
  ask('members.setRoles', { userId: friend.userId, roleIds });

describe('a field that a role opens on the records of another', () => {
  it('a member: refused with the role and the field, done by who reads every record', async () => {
    expect(await setRoles(KEEPS, SHOWS)).toEqual(refused('roleIds', SHOWS));
    await give(giver, FULL);
    expect(await setRoles(KEEPS, SHOWS)).toEqual(DONE);
  });

  it('a member who has nothing else, or sees the field already, gets the role', async () => {
    await give(friend);
    expect(await setRoles(SHOWS)).toEqual(DONE);
    await give(friend, KEEPS, FULL);
    expect(await setRoles(KEEPS, FULL, SHOWS)).toEqual(DONE);
  });

  it('the other order: who does not see the field is refused, and not told which it is', async () => {
    await give(giver, BLIND);
    await give(friend, SHOWS);
    expect(await setRoles(SHOWS, KEEPS)).toEqual(refused('roleIds', KEEPS, false));
    // Who holds it alone sees no field that they did not see.
    expect(await setRoles()).toEqual([
      422,
      [{ path: `roleIds.${SHOWS}`, code: 'exceeds_own_rights' }],
    ]);
    await give(friend);
    expect(await setRoles(KEEPS)).toEqual(DONE);
  });

  it('a sign-on connection and the map of the directory: both roles together', async () => {
    const entry = async (id: string) => roleEntry((await group(w)).id, id);
    const entries = [await entry(SHOWS), await entry(KEEPS)];
    // The lesser one does not cover the other role itself; who reads every record gives both.
    expect((await ask('signin.directoryMapSet', { entries }))[0]).toBe(422);
    await give(giver, FULL);
    expect(await ask('signin.directoryMapSet', { entries })).toEqual(DONE);
    // One of the groups was mapped by somebody else: the next role is judged beside it.
    expect(await ask('signin.directoryMapSet', { entries: entries.slice(1) })).toEqual(DONE);
    await give(giver, LESSER);
    await give(friend);
    expect(await ask('signin.directoryMapSet', { entries })).toEqual(refused('roleIds', SHOWS));
    const { certificate } = samlTestCredentials();
    const connection = (defaultRoleIds: string[]) => ({
      protocol: 'saml',
      name: 'Company ID',
      status: 'active',
      saml: {
        entityId: 'https://idp.example/entity',
        ssoUrl: 'https://idp.example/sso',
        certificates: [certificate],
      },
      defaultRoleIds,
    });
    expect((await ask('signin.ssoSave', connection([KEEPS, SHOWS])))[0]).toBe(422);
    await give(giver, FULL);
    expect(await ask('signin.ssoSave', connection([KEEPS, SHOWS]))).toEqual(DONE);
    // What others have together, as a publish reads it.
    const sets = await w.db.read((tx) => rolesHeldTogether(tx as never, null));
    expect(sets.map((ids) => [...ids].sort())).toContainEqual([KEEPS, SHOWS].sort());
  });
});

describe('publishing and taking back', () => {
  const draft = async () => {
    const view = await getDraft(w.db);
    if (!view) throw new Error('the workspace has no configuration');
    return view;
  };
  const publish = async (rule: object) => {
    const ops = [{ op: 'update', id: SHOWS, body: body(rule) }];
    expect(await ask('builder.draftApply', { expectedRev: (await draft()).rev, ops })).toEqual(
      DONE,
    );
    const { baseVersion, rev } = await draft();
    const out = await ask('builder.publish', { baseVersion, expectedRev: rev });
    if (out[0] !== 200) await ask('builder.draftDiscard', { expectedRev: rev });
    return out;
  };
  const newest = async () => (await listVersions(w.db))[0]?.version as number;

  it('a role that a member has beside the other is refused, by publish and by rollback', async () => {
    // Nobody has both by the connection or the map of the case above.
    await give(giver, FULL);
    expect(await ask('signin.directoryMapSet', { entries: [] })).toEqual(DONE);
    const [connection] = await w.db.read((tx) =>
      tx.query<{ id: string }>('select id from tenant.sso_connections where tenant_id = $1::uuid', [
        w.tenantId,
      ]),
    );
    if (connection) expect(await ask('signin.ssoRemove', { id: connection.id })).toEqual(DONE);
    await give(giver, LESSER);
    await give(friend, KEEPS);
    const open = await newest();
    expect(await publish({ read: some, ...hidden })).toEqual(DONE);
    // Nobody has both roles: it is open again, and shut again.
    expect(await ask('builder.rollback', { toVersion: open })).toEqual(DONE);
    expect(await publish({ read: some, ...hidden })).toEqual(DONE);
    await give(friend, KEEPS, SHOWS);
    expect(await publish({ read: some })).toEqual(refused('objects', SHOWS));
    expect(await ask('builder.rollback', { toVersion: open })).toEqual(refused('objects', SHOWS));
    await give(giver, FULL);
    expect(await ask('builder.rollback', { toVersion: open })).toEqual(DONE);
  });
});

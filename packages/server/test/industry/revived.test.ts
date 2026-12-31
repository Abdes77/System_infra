// A role that comes back with a layer: what a rollback left in somebody's hands never wakes up by an
// install (Q48.807; docs/design/part-48.md D5).
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type InstallInput,
  installLayers,
  retireDeadAssignments,
} from '../../src/industry/index.ts';
import { setInstallSeam } from '../../src/industry/install.ts';
import {
  ALPHA_ADMIN,
  ALPHA_CALLER,
  ALPHA_CLERK,
  alpha,
  at,
  BETA_PORTAL,
  beta,
  give,
  input,
  outcome,
  pins,
  plant,
  publishLayers,
  purgeWorkspaces,
  ROLES,
  refusedWith,
  rolesOf,
  rollBackTo,
  STAFF,
  seedActor,
  stateOf,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The seam and the role of the process are module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

beforeAll(() => publishLayers());
afterEach(() => {
  setInstallSeam(null);
  setDbRole('client');
});
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

const sorted = (...ids: string[]) => ids.toSorted();
/** alpha was there and was rolled back; `mover` still has its two roles to choose. */
async function rolledBack(storage: 1 | 2): Promise<Workspace> {
  const w = await workspace({ storage });
  const roles = [{ userId: w.users.mover, roleIds: [ALPHA_CLERK, ALPHA_CALLER] }];
  expect((await installLayers(input(w, { roles }))).refused).toEqual([]);
  await rollBackTo(w, 1);
  expect(await rolesOf(w, 'mover')).toEqual(sorted(ALPHA_CLERK, ALPHA_CALLER));
  return w;
}
const again = (w: Workspace, over: Partial<InstallInput> = {}) =>
  input(w, { expectedVersion: 3, ...over });
const repair = (w: Workspace, over: Partial<InstallInput> = {}) =>
  again(w, { by: { system: 'repair' }, commandId: 'repair:3', ...over });
const bySomebody = (w: Workspace, who: 'office' | 'builder') => ({ by: { user: w.users[who] } });
const byUser = <T extends { userId: string }>(sets: readonly T[]) =>
  sets.toSorted((a, b) => a.userId.localeCompare(b.userId));
/** What a rollback of alpha left, person by person. */
const LEFT = (w: Workspace) =>
  byUser([
    { userId: w.users.owner, roleIds: [ALPHA_ADMIN] },
    { userId: w.users.office, roleIds: [ALPHA_ADMIN] },
    { userId: w.users.mover, roleIds: sorted(ALPHA_CLERK, ALPHA_CALLER) },
  ]);

describe.each([1, 2] as const)('storage %i', (storage) => {
  it('revived: a role to choose is off after the layer came back, and named', async () => {
    const w = await rolledBack(storage);
    const answer = await installLayers(again(w));
    expect(answer).toMatchObject({ version: 4, refused: [], widened: [], stillAssigned: [] });
    expect(byUser(answer.revoked)).toEqual(LEFT(w));
    expect(await rolesOf(w, 'mover')).toEqual([]);
    // The acting person's own was taken off too, and came as to every admin.
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
    const audit = await w.db.read((tx) =>
      tx.query<{ actor: string; detail: { before: string[]; after: string[] } }>(
        `select actor_user_id::text as actor, detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'roles.assign' and object_id = $2
          order by at desc, id desc limit 1`,
        [tx.tenantId, w.users.mover],
      ),
    );
    expect(audit).toEqual([
      {
        actor: w.users.owner,
        detail: { before: sorted(ALPHA_CLERK, ALPHA_CALLER), after: [] },
      },
    ]);
  });

  it('revived: by staff and by a signup it is off as well', async () => {
    const [w, other] = [await rolledBack(storage), await rolledBack(storage)];
    const signup = await installLayers(again(other, { by: { system: 'signup' } }));
    expect(byUser(signup.revoked)).toEqual(LEFT(other));
    setDbRole('admin');
    const { revoked } = await installLayers(again(w, { by: { staff: STAFF } }));
    expect(byUser(revoked)).toEqual(LEFT(w));
    expect([await rolesOf(w, 'mover'), await rolesOf(other, 'mover')]).toEqual([[], []]);
  });

  it('revived: named again by a person who covers it, it is given', async () => {
    const w = await rolledBack(storage);
    const roles = [{ userId: w.users.mover, roleIds: [ALPHA_CALLER] }];
    const answer = await installLayers(again(w, { roles }));
    expect(answer.refused).toEqual([]);
    expect(byUser(answer.revoked)).toEqual(LEFT(w));
    expect(await rolesOf(w, 'mover')).toEqual([ALPHA_CALLER]);
  });

  it('revived: named again by a person who does not cover it, it is refused', async () => {
    const w = await rolledBack(storage);
    const roles = [{ userId: w.users.mover, roleIds: [ALPHA_CALLER] }];
    const answer = await installLayers(again(w, { ...bySomebody(w, 'office'), roles }));
    const { mover: userId } = w.users;
    expect(answer.refused).toEqual([{ userId, roleId: ALPHA_CALLER, code: 'exceeds_own_rights' }]);
    expect(await rolesOf(w, 'mover')).toEqual([]);
  });

  it('revived: a repair keeps it', async () => {
    const w = await rolledBack(storage);
    const { held } = await stateOf(w);
    expect(await installLayers(repair(w))).toMatchObject({ version: 4, revoked: [] });
    expect((await stateOf(w)).held).toEqual(held);
  });

  it('revived: a repair after a restore takes it off', async () => {
    const w = await rolledBack(storage);
    const answer = await installLayers(repair(w, { by: { system: 'repair', restored: true } }));
    expect(byUser(answer.revoked)).toEqual(LEFT(w));
    expect(await rolesOf(w, 'mover')).toEqual([]);
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN));
  });

  it('revived: a row written between the look and the lock is taken off too', async () => {
    const w = await rolledBack(storage);
    at('checked', 1, () => give(w, 'seller', ROLES.seller, ALPHA_CLERK));
    const { revoked } = await installLayers(again(w));
    expect(byUser(revoked)).toEqual(
      byUser([...LEFT(w), { userId: w.users.seller, roleIds: [ALPHA_CLERK] }]),
    );
    expect(await rolesOf(w, 'seller')).toEqual([ROLES.seller]);
    expect(await versionsOf(w)).toEqual([4, 3, 2, 1]);
  });

  it('revived: what was taken off before a stop stands in the answer after it', async () => {
    const w = await rolledBack(storage);
    const command = again(w);
    at('checked');
    await expect(installLayers(command)).rejects.toThrow('stopped');
    expect(await rolesOf(w, 'mover')).toEqual([]);
    setInstallSeam(null);
    expect(byUser((await installLayers(command)).revoked)).toEqual(LEFT(w));
  });

  const places: [string, string, string, Record<string, unknown>][] = [
    ["in the directory's map", 'directory_group_map', 'directory', { target_id: ALPHA_CLERK }],
    ['with an API key', 'api_keys', 'api_key', { role_id: ALPHA_CLERK }],
    ['with a portal user', 'portal_users', 'portal', { role_ids: [BETA_PORTAL] }],
  ];
  it.each(places)(
    'revived: it stands %s and the person does not cover it: refused',
    async (_, table, place, row) => {
      const w = await workspace({ storage });
      const add = pins(alpha, beta);
      await installLayers(input(w, { add }));
      await rollBackTo(w, 1);
      // What the acting person had of it themselves counts for nothing.
      await give(w, 'builder', ROLES.builder, ALPHA_CLERK, ALPHA_ADMIN);
      await plant(w, table, row);
      const { held } = await stateOf(w);
      const roleId = place === 'portal' ? BETA_PORTAL : ALPHA_CLERK;
      const command = again(w, { ...bySomebody(w, 'builder'), add });
      expect(await outcome(installLayers(command))).toEqual(
        refusedWith(`objects.${roleId} role_still_assigned`),
      );
      await expect(installLayers(command)).rejects.toMatchObject({ issues: [{ message: place }] });
      // Refused before anything is taken off.
      expect(await stateOf(w)).toMatchObject({ versions: [3, 2, 1], held });
      // The office covers both by the roles for admins it is given with the layers.
      const answer = await installLayers(again(w, { ...bySomebody(w, 'office'), add }));
      expect(answer.stillAssigned).toEqual([{ roleId, places: [place] }]);
    },
  );

  it('revived: for staff a key with such a role stands in the answer, and stays', async () => {
    const w = await rolledBack(storage);
    await plant(w, 'api_keys', { role_id: ALPHA_CALLER });
    expect(await outcome(installLayers(again(w, bySomebody(w, 'office'))))).toEqual(
      refusedWith(`objects.${ALPHA_CALLER} role_still_assigned`),
    );
    setDbRole('admin');
    expect(await installLayers(again(w, { by: { staff: STAFF } }))).toMatchObject({
      version: 4,
      stillAssigned: [{ roleId: ALPHA_CALLER, places: ['api_key'] }],
    });
  });
});

it('retireDeadAssignments takes off no role that is live, whoever asks', async () => {
  const w = await workspace();
  const unknown = newId();
  await give(w, 'seller', ROLES.seller, unknown);
  const asked = [ROLES.seller, unknown];
  expect(await retireDeadAssignments(w.db, seedActor, asked)).toEqual([
    { userId: w.users.seller, roleIds: [unknown] },
  ]);
  expect(await rolesOf(w, 'seller')).toEqual([ROLES.seller]);
  expect(await retireDeadAssignments(w.db, seedActor, asked)).toEqual([]);
});

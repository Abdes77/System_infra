// K1, installing layers (track TIP8, step TIP8S09): the rows of the commands and the list of held roles
// stay in their company, a person installs only in their own, and one command id names a command per
// company. The table itself is also a case of tables.test.ts, by its row factory.
import { ForbiddenError } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { assignedRolesOf, installLayers } from '../../src/industry/index.ts';
import { publishedStackOf } from '../../src/industry/roles.ts';
import {
  ALPHA_CLERK,
  changesOf,
  input,
  publishLayers,
  purgeWorkspaces,
  ROLES,
  stateOf,
  type Workspace,
  workspace,
} from '../industry/support.ts';

// The support file reaches the seam of `installLayers`: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

let a: Workspace;
let b: Workspace;
beforeAll(async () => {
  await publishLayers();
  [a, b] = await Promise.all([workspace(), workspace({ people: ['owner', 'office', 'guest'] })]);
});
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

describe('industry changes', () => {
  it('TIP8S09 case 1: a person of A cannot install in B, and nothing is written there', async () => {
    const before = await stateOf(b);
    const roles = [{ userId: a.users.owner, roleIds: [ALPHA_CLERK] }];
    for (const over of [{}, { roles }]) {
      const command = { ...input(b, over), by: { user: a.users.owner } };
      await expect(installLayers(command)).rejects.toThrow(ForbiddenError);
    }
    expect(await stateOf(b)).toEqual(before);
    expect(await changesOf(b)).toEqual([]);
  });

  it('TIP8S09 case 2: a person of B gets no role in A, though the owner of A asks for it', async () => {
    const own = await workspace();
    const roles = [{ userId: b.users.mover, roleIds: [ALPHA_CLERK] }];
    const { refused } = await installLayers(input(own, { roles }));
    expect(refused).toEqual([{ userId: b.users.mover, roleId: ALPHA_CLERK, code: 'not_member' }]);
    const held = await own.db.read((tx) =>
      tx.query('select 1 from tenant.user_roles where user_id = $1::uuid', [b.users.mover]),
    );
    expect(held).toEqual([]);
  });

  it('TIP8S09 case 3: one command id is a command of its own in each company', async () => {
    const [one, two] = await Promise.all([workspace(), workspace()]);
    const commandId = 'the-same-id';
    const first = await installLayers(input(one, { commandId }));
    const second = await installLayers(input(two, { commandId }));
    expect(second.changeId).not.toBe(first.changeId);
    expect(second.given.map((g) => g.userId)).not.toContain(one.users.owner);
    // Without a tenant in the question, each reads its own row alone.
    for (const [w, answer] of [[one, first] as const, [two, second] as const]) {
      const rows = await w.db.read((tx) =>
        tx.query(
          'select tenant_id::text as t, id::text as id from tenant.industry_changes where command_id = $1',
          [commandId],
        ),
      );
      expect(rows).toEqual([{ t: w.tenantId, id: answer.changeId }]);
    }
  });

  it('TIP8S09 case 4: a role held in B is not held in A', async () => {
    const heldIn = async (w: Workspace) => {
      const { effective } = await publishedStackOf(w.tenantId);
      const list = await w.db.read((tx) => assignedRolesOf(tx, effective));
      return list.map((held) => held.roleId);
    };
    expect(await heldIn(b)).toContain(ROLES.guest);
    expect(await heldIn(a)).not.toContain(ROLES.guest);
    // So an install that widens this role, by somebody who sees no customers, is refused in B and passes in A.
    const byOffice = (w: Workspace) => input(w, { by: { user: w.users.office } });
    await expect(installLayers(byOffice(b))).rejects.toMatchObject({ code: 'VALIDATION' });
    expect((await installLayers(byOffice(a))).widened).toEqual([]);
  });
});

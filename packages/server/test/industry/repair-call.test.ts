// The repair: layers that a rollback took away though they had data come back, raised ones included, in
// one version, and it can be tried again until it is done (Q48.805, Q48.807; docs/design/part-48.md D2).
import type { RawLayer } from '@erp/config';
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InstallInput, installLayers } from '../../src/industry/index.ts';
import { setInstallSeam } from '../../src/industry/install.ts';
import {
  ALPHA_ADMIN,
  addRole,
  alpha,
  at,
  BETA_ADMIN,
  base,
  beta,
  changed,
  changesOf,
  formerPack,
  give,
  input,
  outcome,
  pack,
  pinOf,
  pins,
  pinsOf,
  publishLayers,
  publishOwn,
  purgeWorkspaces,
  ROLES,
  refusedWith,
  rolesOf,
  rollBackTo,
  STAFF,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The seam and the role of the process are module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

const newer: RawLayer = changed(alpha, 2, () => {});
beforeAll(() => publishLayers(newer));
afterEach(() => {
  setInstallSeam(null);
  setDbRole('client');
});
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

const repair = (w: Workspace, over: Partial<InstallInput> = {}) =>
  input(w, { by: { system: 'repair' }, commandId: 'repair:7', ...over });
const publishSomething = (w: Workspace) =>
  publishOwn(w, addRole(newId(), `x_${newId().slice(-8)}`, {}));
/** The repair stops at its first look and is not done. */
async function stopped(command: InstallInput, point: 'planned' | 'written'): Promise<void> {
  at(point);
  await expect(installLayers(command)).rejects.toThrow('stopped');
  setInstallSeam(null);
}

describe.each([1, 2] as const)('storage %i', (storage) => {
  it('upgrade: a repair adds two layers and raises a third in one version', async () => {
    const w = await workspace({ storage, layers: [base, alpha] });
    const command = repair(w, { add: pins(beta, pack), upgrade: pins(newer) });
    const answer = await installLayers(command);
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await pinsOf(w)).toEqual(pins(base, newer, beta, pack));
    expect(await changesOf(w)).toMatchObject([
      {
        ...{ state: 'done', kind: 'repair', by_user: null, by_staff: null, answer },
        ...{ from_version: 1, to_version: 2, modules_added: [beta.key] },
        asked: { by: { system: 'repair' }, upgrade: pins(newer) },
      },
    ]);
    // The roles for admins of what came back are given as by every install.
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner, BETA_ADMIN].toSorted());
  });

  it('upgrade: the pack that is active now stays active', async () => {
    const w = await workspace({ storage, layers: [base, alpha, formerPack] });
    await installLayers(repair(w, { add: pins(pack), upgrade: pins(newer) }));
    expect(await pinsOf(w)).toEqual(pins(base, newer, pack, formerPack));
    // Also when the company chose it after the repair had looked.
    const other = await workspace({ storage, layers: [base, alpha, formerPack, pack] });
    const activate = formerPack.templateId;
    await installLayers(input(other, { add: [], activate }));
    await installLayers(repair(other, { add: pins(beta), activate: pack.templateId }));
    expect(await pinsOf(other)).toEqual(pins(base, alpha, beta, pack, formerPack));
  });

  it('upgrade: a person, staff or a signup with `upgrade` is refused', async () => {
    const w = await workspace({ storage, layers: [base, alpha] });
    const upgrade = pins(newer);
    const refused = refusedWith('upgrade invalid_shape');
    expect(await outcome(installLayers(input(w, { add: pins(beta), upgrade })))).toEqual(refused);
    const by = { system: 'signup' } as const;
    expect(await outcome(installLayers(input(w, { by, add: [], upgrade })))).toEqual(refused);
    setDbRole('admin');
    expect(
      await outcome(installLayers(input(w, { by: { staff: STAFF }, add: [], upgrade: [] }))),
    ).toEqual(refused);
    expect(await changesOf(w)).toEqual([]);
  });

  it('upgrade: the id of a repair is no other command and the other way round', async () => {
    const w = await workspace({ storage });
    expect(await outcome(installLayers(input(w, { commandId: 'repair:7' })))).toEqual(
      refusedWith('commandId invalid_shape'),
    );
    expect(await outcome(installLayers(repair(w, { commandId: newId() })))).toEqual({
      code: 'FORBIDDEN',
    });
    expect(await changesOf(w)).toEqual([]);
  });

  it('try again: stopped after `planned`, it is done with the content given then', async () => {
    const w = await workspace({ storage, layers: [base, formerPack] });
    await stopped(repair(w), 'planned');
    await publishSomething(w);
    const next = { add: pins(alpha, beta, pack), activate: pack.templateId, expectedVersion: 2 };
    const answer = await installLayers(repair(w, next));
    expect(answer.version).toBe(3);
    expect(await pinsOf(w)).toEqual(pins(base, alpha, beta, formerPack, pack));
    expect(await changesOf(w)).toMatchObject([
      {
        ...{ state: 'done', from_version: 2, to_version: 3, pack_after: pack.templateId },
        asked: { add: pins(alpha, beta, pack), activate: pack.templateId },
      },
    ]);
  });

  it('try again: one that was refused is planned anew', async () => {
    const w = await workspace({ storage });
    const lacks = await outcome(installLayers(repair(w, { add: pins(beta) })));
    expect(lacks).toMatchObject({ code: 'VALIDATION' });
    expect(await changesOf(w)).toMatchObject([{ state: 'undone', reason: 'requires' }]);
    // A new refusal is the one of now.
    const unknown = { ...pinOf(alpha), version: 99 };
    expect(await outcome(installLayers(repair(w, { add: [unknown] })))).toEqual(
      refusedWith('add unknown_template_version'),
    );
    const answer = await installLayers(repair(w, { add: pins(alpha, beta) }));
    expect(await pinsOf(w)).toEqual(pins(base, alpha, beta));
    expect(await changesOf(w)).toMatchObject([{ state: 'done', reason: null, answer }]);
  });

  it('try again: one that is done answers what it answered, whatever is given', async () => {
    const w = await workspace({ storage });
    const answer = await installLayers(repair(w));
    const next = repair(w, { add: pins(beta), upgrade: pins(newer), expectedVersion: 9 });
    expect(await installLayers(next)).toEqual(answer);
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await pinsOf(w)).toEqual(pins(base, alpha));
  });

  it('try again: one that wrote its version gives its roles and nothing more', async () => {
    const w = await workspace({ storage });
    await stopped(repair(w), 'written');
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner]);
    const answer = await installLayers(repair(w, { add: pins(alpha, beta), expectedVersion: 2 }));
    expect(answer.version).toBe(2);
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await pinsOf(w)).toEqual(pins(base, alpha));
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner, ALPHA_ADMIN].toSorted());
  });

  it("try again: a person's command with other content is a conflict as before", async () => {
    const w = await workspace({ storage });
    const command = input(w);
    await stopped(command, 'planned');
    expect(await outcome(installLayers({ ...command, add: pins(alpha, beta) }))).toEqual({
      code: 'CONFLICT',
      reason: 'command_reused',
    });
    expect(await installLayers(command)).toMatchObject({ version: 2 });
  });

  it('try again: a version published meanwhile, or a rollback, is no conflict for a repair', async () => {
    const w = await workspace({ storage });
    at('checked', 1, () => publishSomething(w));
    expect(await installLayers(repair(w))).toMatchObject({ version: 3 });
    const other = await workspace({ storage });
    await give(other, 'office', ROLES.seller);
    at('written', 1, () => rollBackTo(other, 1));
    expect(await installLayers(repair(other))).toMatchObject({ version: 4 });
    expect(await pinsOf(other)).toEqual(pins(base, alpha));
    expect(await changesOf(other)).toMatchObject([{ state: 'done', from_version: 3 }]);
  });

  it('try again: a layer that was raised and is lowered before the roles is raised again', async () => {
    const w = await workspace({ storage, layers: [base, alpha] });
    at('written', 1, () => rollBackTo(w, 1));
    await installLayers(repair(w, { add: [], upgrade: pins(newer) }));
    expect(await pinsOf(w)).toEqual(pins(base, newer));
    expect(await versionsOf(w)).toEqual([4, 3, 2, 1]);
  });

  it('try again: the same repair twice at once is one version', async () => {
    const w = await workspace({ storage });
    const answers = await Promise.all([1, 2, 3].map(() => installLayers(repair(w))));
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(await versionsOf(w)).toEqual([2, 1]);
  });
});

// One command can stop anywhere and be sent again: the end is the same as without the stop. And two at
// once leave no half state (docs/design/part-48.md D6).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installLayers } from '../../src/industry/index.ts';
import { type InstallSeamPoint, setInstallSeam } from '../../src/industry/install.ts';
import {
  ALPHA_ADMIN,
  ALPHA_CALLER,
  ALPHA_CLERK,
  alpha,
  at,
  base,
  beta,
  changesOf,
  give,
  input,
  outcome,
  pins,
  pinsOf,
  publishLayers,
  purgeWorkspaces,
  ROLES,
  rolesOf,
  rollBackTo,
  stateOf,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The seam is module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

beforeAll(() => publishLayers());
afterEach(() => setInstallSeam(null));
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

/** Gives roles to both admins, to two people who asked for some, and refuses one. */
const commandOf = (w: Workspace) =>
  input(w, {
    by: { user: w.users.office },
    add: pins(alpha, beta),
    roles: [
      { userId: w.users.mover, roleIds: [ALPHA_CLERK] },
      { userId: w.users.builder, roleIds: [ALPHA_CALLER] },
      { userId: w.users.seller, roleIds: [ALPHA_CLERK] },
    ],
  });
/** The end of a command with names in the place of the ids of people. */
async function endOf(w: Workspace) {
  const names = new Map(Object.entries(w.users).map(([name, id]) => [id, name]));
  const name = (id: string) => names.get(id);
  const [change, ...more] = await changesOf(w);
  if (!change) throw new Error('no row');
  const { given, refused, version } = change.answer as Awaited<ReturnType<typeof installLayers>>;
  return {
    ...(await stateOf(w)),
    ...{ state: change.state, rows: more.length + 1, version },
    given: Object.fromEntries(given.map((g) => [name(g.userId), g.roleIds])),
    refused: refused.map((r) => ({ ...r, userId: name(r.userId) })),
  };
}
const ROLLED_BACK = { code: 'CONFLICT', reason: 'rolled_back' };

describe.each([1, 2] as const)('storage %i', (storage) => {
  const stops: [string, InstallSeamPoint, number][] = [
    ['before anything is planned', 'planned', 1],
    ['before the version is written', 'checked', 1],
    ['before the roles', 'written', 1],
    ['between two admins', 'person', 2],
    ['between two people who asked', 'person', 4],
    ['before the last person', 'person', 5],
    ['after the last step', 'done', 1],
  ];
  it.each(stops)('again: it stops %s, and the same command ends it', async (_, point, nth) => {
    const [whole, w] = await Promise.all([workspace({ storage }), workspace({ storage })]);
    await installLayers(commandOf(whole));
    const expected = await endOf(whole);
    expect(expected).toMatchObject({
      ...{ versions: [2, 1], state: 'done', rows: 1, version: 2 },
      refused: [{ userId: 'builder', roleId: ALPHA_CALLER, code: 'exceeds_own_rights' }],
    });
    expect(expected.held.mover).toEqual([ALPHA_CLERK]);

    const command = commandOf(w);
    at(point, nth);
    await expect(installLayers(command)).rejects.toThrow('stopped');
    setInstallSeam(null);
    const answer = await installLayers(command);
    expect(await endOf(w)).toEqual(expected);
    expect(await installLayers(command)).toEqual(answer);
  });

  it('again: a rollback between version and roles, and nobody gets a role', async () => {
    const w = await workspace({ storage });
    const { held } = await stateOf(w);
    const command = commandOf(w);
    at('written');
    await expect(installLayers(command)).rejects.toThrow('stopped');
    setInstallSeam(null);
    await rollBackTo(w, 1);
    expect(await outcome(installLayers(command))).toEqual(ROLLED_BACK);
    expect(await stateOf(w)).toEqual({ versions: [3, 2, 1], pins: pins(base), held });
    expect(await changesOf(w)).toMatchObject([{ state: 'undone', reason: 'rolled_back' }]);
    expect(await outcome(installLayers(command))).toEqual(ROLLED_BACK);
  });

  it('again: a rollback in the middle of the people gives nothing more', async () => {
    const w = await workspace({ storage });
    at('person', 4, () => rollBackTo(w, 1));
    expect(await outcome(installLayers(commandOf(w)))).toEqual(ROLLED_BACK);
    expect(await rolesOf(w, 'mover')).toEqual([ALPHA_CLERK]);
    expect(await rolesOf(w, 'seller')).toEqual([ROLES.seller]);
  });

  it('again: a role that was taken off is not given a second time', async () => {
    const w = await workspace({ storage });
    const command = input(w);
    at('done');
    await expect(installLayers(command)).rejects.toThrow('stopped');
    await give(w, 'owner', ROLES.owner);
    setInstallSeam(null);
    await installLayers(command);
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner]);
  });

  it('two at once: one of two commands writes, the other goes on with the newer version', async () => {
    const w = await workspace({ storage });
    const one = input(w);
    const two = input(w, { by: { user: w.users.office } });
    const [a, b] = await Promise.all([outcome(installLayers(one)), outcome(installLayers(two))]);
    const stale = { code: 'CONFLICT', reason: 'stale_base' };
    expect([a, b]).toContainEqual(stale);
    expect([a, b]).toContainEqual(expect.objectContaining({ version: 2 }));
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await pinsOf(w)).toEqual(pins(base, alpha));
    const lost = 'version' in (a as object) ? two : one;
    const next = { ...lost, add: pins(beta), expectedVersion: 2 };
    expect(await outcome(installLayers(next))).toEqual({
      code: 'CONFLICT',
      reason: 'command_reused',
    });
    expect(await outcome(installLayers({ ...lost, expectedVersion: 2 }))).toMatchObject({
      issues: ['targets[0] already_pinned'],
    });
  });

  it('two at once: the same command twice is one version and one answer', async () => {
    const w = await workspace({ storage });
    const command = commandOf(w);
    const answers = await Promise.all([1, 2, 3].map(() => installLayers(command)));
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await changesOf(w)).toHaveLength(1);
    expect(await rolesOf(w, 'owner')).toContain(ALPHA_ADMIN);
  });
});

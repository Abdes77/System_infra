// `installLayers`: one version for all layers, in both storages, and one command is one command
// (Q48.807; docs/design/part-48.md D6 and 4.2).
import type { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { installLayers } from '../../src/industry/index.ts';
import {
  ALPHA_ADMIN,
  addRole,
  alpha,
  base,
  beta,
  changesOf,
  formerPack,
  input,
  outcome,
  pack,
  pinOf,
  pins,
  pinsOf,
  publishLayers,
  publishOwn,
  purgeWorkspaces,
  refusedWith,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The support file reaches the seam of `installLayers`: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

beforeAll(() => publishLayers());
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

/** Raises the version of the company by a publish of its own. */
const publishSomething = (w: Workspace) =>
  publishOwn(w, addRole(newId(), `x_${newId().slice(-8)}`, {}));

describe.each([1, 2] as const)('storage %i', (storage) => {
  it('install: a module, the version, its pins and the row of the command', async () => {
    const w = await workspace({ storage });
    const answer = await installLayers(input(w));
    expect(await pinsOf(w)).toEqual(pins(base, alpha));
    expect(await versionsOf(w)).toEqual([2, 1]);
    const [change, ...others] = await changesOf(w);
    expect(others).toEqual([]);
    expect(change).toMatchObject({
      ...{ state: 'done', reason: null, kind: 'add_modules', from_version: 1, to_version: 2 },
      ...{ by_user: w.users.owner, by_staff: null, modules_added: [alpha.key] },
      ...{ pack_before: null, pack_after: null, answer },
      asked: { by: { user: w.users.owner }, add: pins(alpha), activate: null, roles: [] },
    });
    expect(answer).toMatchObject({ version: 2, refused: [], revoked: [], widened: [] });
    // The storage of the company stays the one it has.
    const rows = await w.db.read((tx) =>
      tx.query('select storage from tenant.config_state where tenant_id = $1::uuid', [tx.tenantId]),
    );
    expect(rows.map((r) => Number(r.storage))).toEqual([storage]);
  });

  it('install: two modules named in the wrong order go in one version, by rank', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w, { add: pins(beta, alpha) }));
    expect(await pinsOf(w)).toEqual(pins(base, alpha, beta));
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await changesOf(w)).toMatchObject([{ modules_added: [alpha.key, beta.key] }]);
  });

  it('install: a module with a pack', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w, { add: pins(pack, alpha) }));
    expect(await pinsOf(w)).toEqual(pins(base, alpha, pack));
    expect(await changesOf(w)).toMatchObject([
      { kind: 'apply', pack_before: null, pack_after: pack.templateId, modules_added: [alpha.key] },
    ]);
  });

  it('install: a pack only', async () => {
    const w = await workspace({ storage, layers: [base, alpha, formerPack] });
    const answer = await installLayers(input(w, { add: pins(pack) }));
    expect(answer.given).toEqual([]);
    expect(await pinsOf(w)).toEqual(pins(base, alpha, formerPack, pack));
    expect(await changesOf(w)).toMatchObject([
      { kind: 'change', pack_before: formerPack.templateId, pack_after: pack.templateId },
    ]);
  });

  it('install: the former pack is chosen again, and an added one can stay behind it', async () => {
    const w = await workspace({ storage, layers: [base, alpha, formerPack, pack] });
    await installLayers(input(w, { add: [], activate: formerPack.templateId }));
    expect(await pinsOf(w)).toEqual(pins(base, alpha, pack, formerPack));
    const other = await workspace({ storage, layers: [base, alpha, formerPack] });
    await installLayers(input(other, { add: pins(pack), activate: formerPack.templateId }));
    expect(await pinsOf(other)).toEqual(pins(base, alpha, pack, formerPack));
  });

  it('install: a module that lacks what it requires is refused with both names', async () => {
    const w = await workspace({ storage });
    const command = input(w, { add: pins(beta) });
    const refusal = await installLayers(command).catch((error: unknown) => error);
    expect(refusal).toMatchObject({ code: 'VALIDATION' });
    // First what is missing, with both names; then what its absence leaves open.
    expect((refusal as ValidationError).issues[0]).toMatchObject({
      ...{ path: `pins.${beta.key}`, code: 'requires' },
      message: expect.stringContaining(alpha.key),
    });
    expect(await versionsOf(w)).toEqual([1]);
    expect(await changesOf(w)).toMatchObject([
      { state: 'undone', reason: 'requires', to_version: null },
    ]);
    // The command stays refused, also when it would pass now.
    await installLayers(input(w));
    await expect(installLayers({ ...command, expectedVersion: 2 })).rejects.toMatchObject({
      issues: (refusal as ValidationError).issues,
    });
  });

  it('install: a version nobody published, and a layer that is there already', async () => {
    const w = await workspace({ storage });
    const unknown = { ...pinOf(alpha), version: 99 };
    expect(await outcome(installLayers(input(w, { add: [unknown] })))).toEqual(
      refusedWith('add unknown_template_version'),
    );
    expect(await outcome(installLayers(input(w, { add: pins(base) })))).toEqual(
      refusedWith('targets[0] already_pinned'),
    );
    expect(await versionsOf(w)).toEqual([1]);
  });

  it('install: the same command twice is one version and one answer', async () => {
    const w = await workspace({ storage });
    const command = input(w, { roles: [{ userId: w.users.mover, roleIds: [ALPHA_ADMIN] }] });
    const answer = await installLayers(command);
    expect(await installLayers(command)).toEqual(answer);
    // The version it was planned on is no part of what it is.
    expect(await installLayers({ ...command, expectedVersion: 2 })).toEqual(answer);
    expect(await versionsOf(w)).toEqual([2, 1]);
    expect(await changesOf(w)).toHaveLength(1);
  });

  it('install: the same command with other content is a conflict', async () => {
    const w = await workspace({ storage });
    const command = input(w);
    await installLayers(command);
    const reused = { code: 'CONFLICT', reason: 'command_reused' };
    const others = [
      { add: pins(alpha, beta) },
      { roles: [{ userId: w.users.mover, roleIds: [ALPHA_ADMIN] }] },
      { by: { user: w.users.office } },
    ];
    for (const other of others) {
      expect(await outcome(installLayers({ ...command, ...other }))).toEqual(reused);
    }
    expect(await versionsOf(w)).toEqual([2, 1]);
  });

  it('install: an old version is stale_base, and the same command goes on with the newer one', async () => {
    const w = await workspace({ storage });
    await publishSomething(w);
    const command = input(w);
    const stale = { code: 'CONFLICT', reason: 'stale_base' };
    expect(await outcome(installLayers(command))).toEqual(stale);
    expect(await changesOf(w)).toMatchObject([{ state: 'planned', from_version: 1 }]);
    const answer = await installLayers({ ...command, expectedVersion: 2 });
    expect(answer.version).toBe(3);
    expect(await changesOf(w)).toMatchObject([
      { state: 'done', from_version: 2, to_version: 3, asked: { expectedVersion: 2 } },
    ]);
  });

  it('install: an input that says nothing or is of another shape leaves no row', async () => {
    const w = await workspace({ storage });
    const bad: [Parameters<typeof input>[1], string][] = [
      [{ add: [] }, 'add invalid_shape'],
      [{ commandId: '' }, 'commandId invalid_shape'],
      [{ commandId: 'x'.repeat(101) }, 'commandId invalid_shape'],
      [{ expectedVersion: 0 }, 'expectedVersion invalid_shape'],
      [{ activate: 'pack' }, 'activate invalid_id'],
      [{ roles: [{ userId: 'x', roleIds: [] }] }, 'roles[0].userId invalid_id'],
    ];
    for (const [over, issue] of bad) {
      expect(await outcome(installLayers(input(w, over)))).toEqual(refusedWith(issue));
    }
    expect(await changesOf(w)).toEqual([]);
  });
});

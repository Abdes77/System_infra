// Roles in somebody's hands: what an install that touches one does, and the one list of the places
// where a role is held (Q48.807; docs/design/part-48.md D5).
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HOLDING_COLUMNS, HOLDS_NOTHING } from '../../src/industry/holders.ts';
import { assignedRolesOf, installLayers, type RolePlace } from '../../src/industry/index.ts';
import { setInstallSeam } from '../../src/industry/install.ts';
import { publishedStackOf } from '../../src/industry/roles.ts';
import {
  ALPHA_ADMIN,
  ALPHA_CALLER,
  ALPHA_UNIT,
  alpha,
  at,
  base,
  changesOf,
  give,
  input,
  outcome,
  plant,
  publishLayers,
  purgeWorkspaces,
  ROLES,
  refusedWith,
  role,
  rolesOf,
  rollBackTo,
  STAFF,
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

// The role `guest` of the base reads customers as soon as the module alpha is there.
const WIDENED = refusedWith(`objects.${ROLES.guest} exceeds_own_rights`);
const nothingWritten = async (w: Workspace, reason: string) => {
  expect(await versionsOf(w)).toEqual([1]);
  expect(await changesOf(w)).toMatchObject([{ state: 'undone', reason, to_version: null }]);
};

describe.each([1, 2] as const)('storage %i', (storage) => {
  it('held: a role people hold gets a rule on customers, by a member: refused', async () => {
    const w = await workspace({ storage, people: ['owner', 'guest'] });
    expect(await outcome(installLayers(input(w)))).toEqual(WIDENED);
    await nothingWritten(w, 'exceeds_own_rights');
  });

  it('held: the same by staff goes on and is listed', async () => {
    const w = await workspace({ storage, people: ['owner', 'guest'] });
    setDbRole('admin');
    const answer = await installLayers(input(w, { by: { staff: STAFF } }));
    expect(answer).toMatchObject({ version: 2, widened: [ROLES.guest] });
    expect(await changesOf(w)).toMatchObject([{ state: 'done', answer }]);
  });

  it('held: a role only an API key holds', async () => {
    const w = await workspace({ storage });
    await plant(w, 'api_keys', { role_id: ROLES.guest });
    expect(await outcome(installLayers(input(w)))).toEqual(WIDENED);
    await nothingWritten(w, 'exceeds_own_rights');
  });

  it('held: a role only a webhook holds, a paused one too', async () => {
    const w = await workspace({ storage });
    await plant(w, 'webhook_endpoints', { role_id: ROLES.guest, status: 'paused' });
    expect(await outcome(installLayers(input(w)))).toEqual(WIDENED);
    await nothingWritten(w, 'exceeds_own_rights');
  });

  it('held: a role that comes back while a key still names it refuses everybody', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w));
    await rollBackTo(w, 1);
    // The admins' own role stays in their hands after the rollback; it is taken off here.
    await give(w, 'owner', ROLES.owner);
    await give(w, 'office', ROLES.office);
    await plant(w, 'api_keys', { role_id: ALPHA_CALLER });
    const back = refusedWith(`objects.${ALPHA_CALLER} role_still_assigned`);
    const command = input(w, { by: { user: w.users.office }, expectedVersion: 3 });
    expect(await outcome(installLayers(command))).toEqual(back);
    await expect(installLayers(command)).rejects.toMatchObject({
      issues: [{ message: 'api_key' }],
    });
    const signup = input(w, { by: { system: 'signup' }, expectedVersion: 3 });
    expect(await outcome(installLayers(signup))).toEqual(back);
    setDbRole('admin');
    const staff = input(w, { by: { staff: STAFF }, expectedVersion: 3 });
    expect(await outcome(installLayers(staff))).toEqual(back);
    expect(await versionsOf(w)).toEqual([3, 2, 1]);
  });

  it('held: after a rollback the admins still hold their role, and nothing old wakes up', async () => {
    const w = await workspace({ storage });
    await installLayers(input(w));
    await rollBackTo(w, 1);
    expect(await rolesOf(w, 'owner')).toContain(ALPHA_ADMIN);
    const again = installLayers(input(w, { expectedVersion: 3 }));
    await expect(again).rejects.toMatchObject({
      issues: [{ path: `objects.${ALPHA_ADMIN}`, code: 'role_still_assigned', message: 'member' }],
    });
  });

  it('held: a changed role that nobody holds passes', async () => {
    const w = await workspace({ storage });
    expect(await installLayers(input(w))).toMatchObject({ version: 2, widened: [] });
  });

  it('held: a role given between the plan and the version is seen under the lock', async () => {
    const w = await workspace({ storage });
    at('checked', 1, () => give(w, 'seller', ROLES.guest));
    expect(await outcome(installLayers(input(w)))).toEqual(WIDENED);
    await nothingWritten(w, 'exceeds_own_rights');
  });
});

describe('places', () => {
  const RUN_AS = newId();
  let w: Workspace;
  beforeAll(async () => {
    const step = newId();
    const flow = {
      ...{ name: { en: 'Own flow' }, enabled: false, start: step },
      trigger: { kind: 'record', typeId: ALPHA_UNIT, on: ['created'] },
      runAs: { kind: 'role', roleId: RUN_AS },
      steps: [{ id: step, type: 'wait', hours: 1 }],
    };
    w = await workspace({
      layers: [base, alpha],
      own: [
        role(RUN_AS, 'x_service', {}),
        { id: newId(), kind: 'workflow', key: 'x_own_flow', rev: 1, body: flow },
      ],
    });
  });
  const assigned = async () => {
    const { effective } = await publishedStackOf(w.tenantId);
    return w.db.read((tx) => assignedRolesOf(tx, effective));
  };
  /** Plants a row for each state and asks for which of them the list has the role. */
  const counts = async (
    place: RolePlace,
    rows: { table: string; row: (roleId: string) => Record<string, unknown>; holds: boolean }[],
  ) => {
    const planted: { roleId: string; holds: boolean }[] = [];
    for (const { table, row, holds } of rows) {
      const roleId = newId();
      await plant(w, table, row(roleId));
      planted.push({ roleId, holds });
    }
    const list = await assigned();
    for (const { roleId, holds } of planted) {
      expect(list.filter((a) => a.roleId === roleId)).toEqual(holds ? [{ roleId, place }] : []);
    }
  };
  const past = '2020-01-01T00:00:00Z';

  it('places: member', () =>
    counts('member', [
      {
        table: 'user_roles',
        row: (id) => ({ role_id: id, user_id: w.users.seller }),
        holds: true,
      },
    ]));

  it('places: api_key, for a key that still works', () =>
    counts('api_key', [
      { table: 'api_keys', row: (id) => ({ role_id: id }), holds: true },
      {
        table: 'api_keys',
        row: (id) => ({ role_id: id, status: 'revoked', revoked_at: past }),
        holds: false,
      },
      { table: 'api_keys', row: (id) => ({ role_id: id, expires_at: past }), holds: false },
    ]));

  it('places: webhook, a paused one too', () =>
    counts('webhook', [
      { table: 'webhook_endpoints', row: (id) => ({ role_id: id }), holds: true },
      { table: 'webhook_endpoints', row: (id) => ({ role_id: id, status: 'paused' }), holds: true },
    ]));

  it('places: portal, a portal user and a public link that opens', () =>
    counts('portal', [
      { table: 'portal_users', row: (id) => ({ role_ids: [id] }), holds: true },
      { table: 'portal_links', row: (id) => ({ role_id: id }), holds: true },
      { table: 'portal_links', row: (id) => ({ role_id: id, revoked_at: past }), holds: false },
      {
        table: 'portal_links',
        row: (id) => ({ role_id: id, created_at: '2019-01-01T00:00:00Z', expires_at: past }),
        holds: false,
      },
    ]));

  it('places: directory, a group that brings a role', () =>
    counts('directory', [
      { table: 'directory_group_map', row: (id) => ({ target_id: id }), holds: true },
      {
        table: 'directory_group_map',
        row: (id) => ({ target_id: id, target_kind: 'org_unit' }),
        holds: false,
      },
    ]));

  it('places: sign_on, a connection that is a draft too', () =>
    counts('sign_on', [
      { table: 'sso_connections', row: (id) => ({ default_role_ids: [id] }), holds: true },
    ]));

  it('places: workflow, a live one that runs as a role', async () => {
    const list = await assigned();
    expect(list.filter((a) => a.roleId === RUN_AS)).toEqual([
      { roleId: RUN_AS, place: 'workflow' },
    ]);
    expect(list.filter((a) => a.place === 'workflow')).toHaveLength(1);
  });

  it('places: run, one that has not ended', () => {
    const row = (status: string) => (id: string) => ({
      ...{ principal_kind: 'role', principal_role_id: id, principal_user_id: null, status },
    });
    return counts('run', [
      { table: 'workflow_runs', row: row('running'), holds: true },
      { table: 'workflow_runs', row: row('waiting'), holds: true },
      { table: 'workflow_runs', row: row('paused'), holds: true },
      { table: 'workflow_runs', row: row('done'), holds: false },
      { table: 'workflow_runs', row: row('failed'), holds: false },
      { table: 'workflow_runs', row: row('cancelled'), holds: false },
    ]);
  });

  it('places: every column with role ids is in the list or among its exceptions', async () => {
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query<{ name: string }>(
        `select c.relname || '.' || a.attname as name
           from pg_attribute a join pg_class c on c.oid = a.attrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
            and a.attnum > 0 and not a.attisdropped and a.attname ~ 'role_ids?$'
          order by 1`,
      ),
    );
    // `directory_group_map.target_id` names a role by its kind, not by its name.
    const listed = [...Object.keys(HOLDING_COLUMNS), ...Object.keys(HOLDS_NOTHING)].filter(
      (name) => name !== 'directory_group_map.target_id',
    );
    expect(rows.map((row) => row.name).toSorted()).toEqual(listed.toSorted());
  });
});

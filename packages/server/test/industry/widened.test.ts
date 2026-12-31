// A version that makes a role in somebody's hands give more: refused only when it gives what the acting
// person may not give, wherever the role is held (Q48.807; docs/design/part-48.md D5).
import type { LayerManifest, RawLayer } from '@erp/config';
import { type SqlRunner, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApiKey } from '../../src/api-keys/store.ts';
import { installLayers } from '../../src/industry/index.ts';
import { setInstallSeam } from '../../src/industry/install.ts';
import {
  ALPHA_CALLER,
  ALPHA_UNIT,
  allow,
  alpha,
  asMigrator,
  at,
  base,
  beta,
  CUSTOMER,
  changed,
  changesOf,
  give,
  input,
  objectOf,
  outcome,
  pins,
  plant,
  publishLayers,
  purgeWorkspaces,
  ROLES,
  refusedWith,
  role,
  rolesOf,
  STAFF,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The seam and the role of the process are module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

const BETA_JOB = objectOf(beta, 'beta_job').id as string;
/** A base of its own: `base` with one object more and what `when` says of it. */
const baseWith = (object: object, when: LayerManifest['when'] = {}): RawLayer =>
  changed(base, 1, (copy) => {
    copy.templateId = newId();
    copy.key = `base_${newId().replaceAll('-', '').slice(-10)}`;
    (copy.doc as { objects: object[] }).objects.push(object);
    const manifest = base.manifest as LayerManifest;
    copy.manifest = { ...manifest, when: { ...manifest.when, ...when } };
  });
/** Reads units once alpha is there, and jobs, which lie in a table of their own, once beta is. */
const HELPER = newId();
const reads = { [ALPHA_UNIT]: { read: allow }, [BETA_JOB]: { read: allow } };
const helped = baseWith(role(HELPER, 'helper', { rules: reads }), {
  [`${HELPER}:${ALPHA_UNIT}`]: [alpha.key],
  [`${HELPER}:${BETA_JOB}`]: [beta.key],
});
const step = newId();
/** Its workflow runs as the role `guest`. */
const working = baseWith({
  ...{ id: newId(), kind: 'workflow', key: 'greeting', rev: 1 },
  body: {
    ...{ name: { en: 'Greeting' }, enabled: true, start: step },
    trigger: { kind: 'record', typeId: CUSTOMER, on: ['created'] },
    runAs: { kind: 'role', roleId: ROLES.guest },
    steps: [{ id: step, type: 'wait', hours: 1 }],
  },
});

beforeAll(() => publishLayers(helped, working));
afterEach(() => {
  setInstallSeam(null);
  setDbRole('client');
});
afterAll(async () => {
  await purgeWorkspaces();
  vi.resetModules();
});

// The role `guest` of the base reads customers as soon as alpha is there; `office` sees none.
const WIDENED = refusedWith(`objects.${ROLES.guest} exceeds_own_rights`);
const byOffice = (w: Workspace, over: Parameters<typeof input>[1] = {}) =>
  input(w, { by: { user: w.users.office }, ...over });
/** Refused for the office, with nothing written; the owner, who sees customers, installs the same. */
async function onlyTheOwnerMay(w: Workspace): Promise<void> {
  expect(await outcome(installLayers(byOffice(w)))).toEqual(WIDENED);
  expect(await versionsOf(w)).toEqual([1]);
  expect(await changesOf(w)).toMatchObject([
    { state: 'undone', reason: 'exceeds_own_rights', to_version: null },
  ]);
  expect(await installLayers(input(w))).toMatchObject({ version: 2, widened: [ROLES.guest] });
}

/** Waits until a transaction of the database waits for the row of another one. */
async function somebodyWaits(): Promise<void> {
  await vi.waitFor(async () => {
    const [row] = await withConn('migrator', 'tenant', (c) =>
      c.query<{ n: number }>('select count(*)::int as n from pg_locks where not granted'),
    );
    expect(Number(row?.n)).toBeGreaterThan(0);
  });
}

describe.each([1, 2] as const)('storage %i', (storage) => {
  it('widened: a role people hold gets a rule on customers, by a person without them', async () => {
    await onlyTheOwnerMay(await workspace({ storage, people: ['owner', 'office', 'guest'] }));
  });

  it('widened: the same by staff and by a signup goes on and is listed', async () => {
    const [w, other] = await Promise.all(
      [1, 2].map(() => workspace({ storage, people: ['owner', 'guest'] })),
    );
    if (!w || !other) throw new Error('no workspace');
    const signup = await installLayers(input(other, { by: { system: 'signup' } }));
    expect(signup.widened).toEqual([ROLES.guest]);
    setDbRole('admin');
    const answer = await installLayers(input(w, { by: { staff: STAFF } }));
    expect(answer).toMatchObject({ version: 2, widened: [ROLES.guest] });
    expect(await changesOf(w)).toMatchObject([{ state: 'done', answer }]);
  });

  it('widened: a rule of the base on a type the change brings passes', async () => {
    const w = await workspace({ storage, layers: [helped], people: ['builder'] });
    await give(w, 'mover', HELPER);
    const answer = await installLayers(input(w, { by: { user: w.users.builder } }));
    expect(answer).toMatchObject({ version: 2, widened: [] });
  });

  it('widened: a rule of the base on a new type in a table of its own passes', async () => {
    const w = await workspace({ storage, layers: [helped, alpha], people: ['builder'] });
    await give(w, 'mover', HELPER);
    const answer = await installLayers(
      input(w, { by: { user: w.users.builder }, add: pins(beta) }),
    );
    expect(answer).toMatchObject({ version: 2, widened: [] });
  });

  it('widened: a role to choose that nobody holds: installed, and giving it is refused', async () => {
    const w = await workspace({ storage });
    const roles = [{ userId: w.users.mover, roleIds: [ALPHA_CALLER] }];
    expect(await installLayers(byOffice(w, { roles }))).toMatchObject({
      version: 2,
      refused: [{ userId: w.users.mover, roleId: ALPHA_CALLER, code: 'exceeds_own_rights' }],
      widened: [],
    });
    expect(await rolesOf(w, 'mover')).toEqual([]);
  });

  it('widened: a role nobody holds changes without a question', async () => {
    const w = await workspace({ storage });
    expect(await installLayers(byOffice(w))).toMatchObject({ version: 2, widened: [] });
  });

  const places: [string, string, (roleId: string) => Record<string, unknown>][] = [
    ["only in the directory's map", 'directory_group_map', (id) => ({ target_id: id })],
    ['only with an API key', 'api_keys', (id) => ({ role_id: id })],
    ['only with a webhook', 'webhook_endpoints', (id) => ({ role_id: id, status: 'paused' })],
    ['only with a portal user', 'portal_users', (id) => ({ role_ids: [id] })],
    ['only with a connection', 'sso_connections', (id) => ({ default_role_ids: [id] })],
    [
      'only in a waiting run',
      'workflow_runs',
      (id) => ({
        ...{ principal_kind: 'role', principal_role_id: id, principal_user_id: null },
        status: 'waiting',
      }),
    ],
  ];
  it.each(places)('widened: a role that stands %s', async (_, table, row) => {
    const w = await workspace({ storage });
    await plant(w, table, row(ROLES.guest));
    await onlyTheOwnerMay(w);
  });

  it('widened: a role that stands only in the runAs of a workflow', async () => {
    await onlyTheOwnerMay(await workspace({ storage, layers: [working] }));
  });

  it('widened: a role given, or rights lost, between the plan and the version', async () => {
    const w = await workspace({ storage });
    at('checked', 1, () => give(w, 'seller', ROLES.guest));
    await onlyTheOwnerMay(w);
    const other = await workspace({ storage, people: ['owner', 'guest'] });
    at('checked', 1, () => give(other, 'owner', ROLES.office));
    expect(await outcome(installLayers(input(other)))).toEqual(WIDENED);
    expect(await versionsOf(other)).toEqual([1]);
  });

  it('window: an API key made after the last look waits, and is judged by the new version', async () => {
    const w = await workspace({ storage });
    let key: Promise<unknown> | undefined;
    at('looked', 1, async () => {
      const actor = { userId: w.users.office, staffId: null, requestId: 'window' };
      const wanted = { id: newId(), name: 'Feed', roleId: ROLES.guest, limit: 5 };
      key = createApiKey(w.db, actor, wanted).catch((error: unknown) => error);
      await somebodyWaits();
    });
    await installLayers(byOffice(w));
    expect(await key).toMatchObject({ issues: [{ path: 'roleId', code: 'run_as_exceeds' }] });
  });

  it('window: an API key that is being made is waited for, and seen', async () => {
    const w = await workspace({ storage });
    let install: Promise<unknown> | undefined;
    await asMigrator(w, async (c: SqlRunner) => {
      // As `createApiKey` does: it holds the published version until its key is written.
      await c.query('select 1 from tenant.config_state where tenant_id = $1::uuid for share', [
        w.tenantId,
      ]);
      let checked = false;
      at('checked', 1, async () => {
        checked = true;
      });
      install = outcome(installLayers(byOffice(w)));
      await vi.waitFor(() => expect(checked).toBe(true));
      await somebodyWaits();
      await c.query(
        `insert into tenant.api_keys (tenant_id, id, name, role_id, secret_hash, last4, created_by)
         values ($1::uuid, $2::uuid, 'Feed', $3::uuid, repeat('a', 64), 'aaaa', $4::uuid)`,
        [w.tenantId, newId(), ROLES.guest, w.users.office],
      );
    });
    expect(await install).toEqual(WIDENED);
  });
});

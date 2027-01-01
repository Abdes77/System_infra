// The job `industry.admins`: the roles for admins where a version of the configuration makes somebody an
// admin, or brings a module's new role to those who are admins already, and no role is written (Q48.807;
// docs/design/part-48.md D5). What a person publishes gives nobody more than that person covers.
import type { ConfigDoc, LayerManifest, Pin, RawLayer } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  loadConfigInput,
  publish,
  rollback,
} from '@erp/config/server';
import { type Actor, commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { jobByName, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { giveDueRoles, INDUSTRY_ADMINS_JOB } from '../../src/industry/admins-job.ts';
import { installLayers } from '../../src/industry/index.ts';
import { setInstallSeam } from '../../src/industry/install.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { countStatements } from '../support/statements.ts';
import {
  ALPHA_ADMIN,
  ALPHA_UNIT,
  allow,
  alpha,
  asMigrator,
  at,
  BETA_ADMIN,
  base,
  beta,
  CUSTOMER,
  changed,
  give,
  input,
  leave,
  objectOf,
  pins,
  publishLayer,
  publishLayers,
  publishOwn,
  purgeWorkspaces,
  ROLES,
  role,
  rolesOf,
  seedActor,
  type Workspace,
  workspace,
} from './support.ts';

/** Runs once between the look of a role write and its lock. */
const hooks = vi.hoisted(() => ({ write: null as (() => Promise<unknown>) | null }));
vi.mock('@erp/permissions/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/permissions/server')>();
  const setUserRoles: typeof real.setUserRoles = async (...args) => {
    const run = hooks.write;
    hooks.write = null;
    await run?.();
    return real.setUserRoles(...args);
  };
  return { ...real, setUserRoles };
});

// The list of jobs is module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

/** A role for admins that the second version of alpha brings. */
const ALPHA_KEEPER = newId();
const newer: RawLayer = changed(alpha, 2, (copy) => {
  const doc = copy.doc as ConfigDoc;
  const keeper = role(ALPHA_KEEPER, 'alpha_keeper', { rules: { [ALPHA_UNIT]: { read: allow } } });
  copy.doc = { ...doc, objects: [...doc.objects, keeper as never] };
  const manifest = copy.manifest as LayerManifest;
  copy.manifest = { ...manifest, roles: [...manifest.roles, { id: ALPHA_KEEPER, for: 'admins' }] };
});

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  await publishLayers();
  await publishLayer(newer);
});
afterAll(async () => {
  await closeJobsHarness();
  await purgeWorkspaces();
  resetJobs();
  vi.resetModules();
});

type Who = Parameters<typeof rolesOf>[1];
const sorted = (...ids: string[]) => ids.toSorted();
/** A role of the company's own, which the mover holds: it gives nothing until a version says more. */
const LEAD = newId();
const lead = (grants: object = {}) => ({ name: { en: 'Lead' }, grants, rules: {} });

/** A company with alpha on this version, whose admins hold what `held` says and the mover `LEAD`. */
async function company(
  held: Partial<Record<Who, string[]>> = {},
  on = alpha,
  storage: 1 | 2 = 2,
): Promise<Workspace> {
  const own = [role(LEAD, 'x_lead', lead())];
  const w = await workspace({ layers: [base, on], own, storage });
  await give(w, 'mover', LEAD);
  for (const [who, roleIds] of Object.entries(held)) await give(w, who as Who, ...roleIds);
  await run(w);
  return w;
}
/** Runs what waits in the company; how the runs of the job ended. */
const run = async (w: Workspace): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [w.tenantId] }))
    .filter((ran) => ran.job === INDUSTRY_ADMINS_JOB)
    .map((ran) => ran.outcome);

const actorOf = (w: Workspace, who?: Who): Actor =>
  who ? { ...seedActor, userId: w.users[who] } : seedActor;
/** `who` publishes the role `LEAD` with these grants; without: the system. */
async function publishLead(w: Workspace, grants: object, who?: Who): Promise<void> {
  const actor = actorOf(w, who);
  const draft = await getDraft(w.db);
  const op = { op: 'update', id: LEAD, body: lead(grants) };
  const { baseVersion, rev } = await applyDraftOps(w.db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: [op] as never,
  });
  await publish(w.db, actor, { baseVersion, expectedRev: rev });
}
const MANAGES = { manageMembers: true };
const SELLS = { grants: { manageMembers: true }, rules: {} };
/** A version with these pins, as an upgrade writes it. */
async function upgradeTo(w: Workspace, to: Pin[]): Promise<void> {
  const now = await getPublished(w.db);
  if (!now) throw new Error('no version');
  const { version: expectedVersion, doc } = now;
  await commitVersion(w.db, seedActor, { source: 'upgrade', expectedVersion, pins: to, doc });
}
/** The event of this version once more. */
const again = (w: Workspace, version: number) =>
  commitChange(w.db, {
    ...{ actor: seedActor, action: 'test.event', object: { kind: 'config', id: w.tenantId } },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [{ topic: 'config.published', payload: { version, source: 'publish' } }],
  });

describe('a version that makes somebody an admin', () => {
  it('admins job: a publish gives `manageMembers` to a role that is held', async () => {
    const w = await company({ owner: [ROLES.owner, ALPHA_ADMIN] });
    await publishLead(w, MANAGES);
    expect(await run(w)).toEqual(['done']);
    expect(await rolesOf(w, 'mover')).toEqual(sorted(LEAD, ALPHA_ADMIN));
    // Nobody else became an admin by it, and who is none gets nothing.
    expect(await rolesOf(w, 'office')).toEqual([ROLES.office]);
    expect(await rolesOf(w, 'builder')).toEqual([ROLES.builder]);

    // In the name of a person who covers the role it is the same.
    const named = await company({ owner: [ROLES.owner, ALPHA_ADMIN] });
    await publishLead(named, MANAGES, 'owner');
    await run(named);
    expect(await rolesOf(named, 'mover')).toEqual(sorted(LEAD, ALPHA_ADMIN));
  });

  it('admins job: a publisher without the role for admins of the module gives it to nobody', async () => {
    const w = await company({ seller: [LEAD] });
    await publishLead(w, MANAGES, 'office');
    expect(await run(w)).toEqual(['done']);
    expect([await rolesOf(w, 'mover'), await rolesOf(w, 'seller')]).toEqual([[LEAD], [LEAD]]);
  });

  it('admins job: a publisher who left covers nothing', async () => {
    const w = await company({ owner: [ROLES.owner, ALPHA_ADMIN] });
    await publishLead(w, MANAGES, 'owner');
    await leave(w, 'owner');
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: a publisher who loses the role between the look and the write gives nothing', async () => {
    const w = await company({ owner: [ROLES.owner, ALPHA_ADMIN] });
    await publishLead(w, MANAGES, 'owner');
    hooks.write = () => give(w, 'owner', ROLES.owner);
    expect(await run(w)).toEqual(['done']);
    expect(hooks.write).toBeNull();
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: the grant taken from the own role and published again regains nothing', async () => {
    const w = await company();
    await publishLead(w, MANAGES);
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual(sorted(LEAD, ALPHA_ADMIN));
    await give(w, 'mover', LEAD);
    await publishLead(w, {}, 'mover');
    await publishLead(w, MANAGES, 'mover');
    expect(await run(w)).toEqual(['done', 'done']);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: the changed role is not given', async () => {
    const w = await company();
    const { body } = objectOf(alpha, 'alpha_admin');
    const rules = { ...body.rules, [CUSTOMER]: { read: allow } };
    await publishOwn(w, { op: 'update', id: ALPHA_ADMIN, body: { ...body, rules } });
    await publishLead(w, MANAGES);
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: somebody who is no member any more gets nothing', async () => {
    const w = await company();
    await publishLead(w, MANAGES);
    await leave(w, 'mover');
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: a gap in the version numbers, and the nearest lower one is compared', async () => {
    const w = await company({}, alpha, 1);
    await publishLead(w, MANAGES);
    await asMigrator(w, async (c) => {
      const [tables, where] = [['config_versions', 'config_state'], 'where tenant_id = $1::uuid'];
      const columns = ['version', 'published_version'];
      for (const [i, table] of tables.entries()) {
        const column = columns[i];
        await c.query(`update tenant.${table} set ${column} = 7 ${where} and ${column} = 2`, [
          w.tenantId,
        ]);
      }
    });
    // The event names a version that is not there.
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
    await again(w, 7);
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual(sorted(LEAD, ALPHA_ADMIN));
  });
});

describe('a version that brings a role for admins', () => {
  it('admins job: an upgrade brings a new one, and every admin gets that one alone', async () => {
    const w = await company({ owner: [ROLES.owner, ALPHA_ADMIN] });
    await upgradeTo(w, pins(base, newer));
    expect(await run(w)).toEqual(['done']);
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_ADMIN, ALPHA_KEEPER));
    // The office took the other one off some time ago.
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, ALPHA_KEEPER));
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: a rollback that brings it back does likewise', async () => {
    const w = await company();
    await upgradeTo(w, pins(base, newer));
    await rollback(w.db, seedActor, { toVersion: 1 });
    await run(w);
    expect(await rolesOf(w, 'office')).toEqual([ROLES.office]);
    await rollback(w.db, seedActor, { toVersion: 2 });
    await run(w);
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, ALPHA_KEEPER));
    expect(await rolesOf(w, 'owner')).toEqual(sorted(ROLES.owner, ALPHA_KEEPER));
  });

  it('admins job: a version of `installLayers` is passed over, its command gives the roles', async () => {
    const w = await company();
    const command = input(w, { add: pins(beta) });
    at('written');
    await expect(installLayers(command)).rejects.toThrow('stopped');
    setInstallSeam(null);
    expect(await run(w)).toEqual(['done']);
    expect(await rolesOf(w, 'office')).toEqual([ROLES.office]);
    await installLayers(command);
    expect(await rolesOf(w, 'office')).toEqual(sorted(ROLES.office, BETA_ADMIN));
  });
});

describe('what was given already', () => {
  it('admins job: a role taken off by hand stays off at the next publish', async () => {
    const w = await company();
    await publishLead(w, MANAGES);
    await run(w);
    await give(w, 'mover', LEAD);
    await publishLead(w, { ...MANAGES, customize: true });
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });

  it('admins job: twice is once, also when the role was taken off in between', async () => {
    const w = await company();
    await publishLead(w, MANAGES);
    await run(w);
    const given = () =>
      w.db.read((tx) =>
        tx.query(
          `select 1 from tenant.audit_log where tenant_id = $1::uuid and action = 'roles.assign'`,
          [tx.tenantId],
        ),
      );
    const before = (await given()).length;
    await again(w, 2);
    expect(await run(w)).toEqual(['done']);
    expect(await given()).toHaveLength(before);
    await give(w, 'mover', LEAD);
    await again(w, 2);
    await run(w);
    expect(await rolesOf(w, 'mover')).toEqual([LEAD]);
  });
});

describe('the job', () => {
  it('admins job: it runs for every new version, in every stage of the account', () => {
    registerServerJobs();
    const job = jobByName(INDUSTRY_ADMINS_JOB);
    expect(job).toMatchObject({ queue: 'interactive', feature: 'core', account: 'records' });
    expect(subscribersOf('config.published').filter((j) => j === job)).toHaveLength(1);
  });

  it('admins job: a company without a module asks for its version and for nothing else', async () => {
    const w = await workspace();
    await publishOwn(w, {
      op: 'update',
      id: ROLES.seller,
      body: { name: { en: 'Seller' }, ...SELLS },
    });
    const event = { id: newId(), topic: 'config.published', payload: { version: 2 } };
    const ctx = {
      ...{ job: INDUSTRY_ADMINS_JOB, tenantId: w.tenantId, db: w.db, actor: seedActor },
      ...{ attempt: 1, lastAttempt: false, signal: new AbortController().signal },
      ...{ idempotencyKey: 'test', event: { ...event, createdAt: new Date() } },
      commit: () => Promise.reject(new Error('the job commits nothing by itself')),
    };
    const count = (fn: () => Promise<unknown>) => countStatements(async () => void (await fn()));
    await loadConfigInput(w.tenantId);
    const asked = await count(() => giveDueRoles(ctx));
    expect(asked).toBe(await count(() => loadConfigInput(w.tenantId)));
  });
});

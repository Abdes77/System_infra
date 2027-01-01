// The job `industry.finish`: what a stop left of a command is ended by nobody but the job, in every stage
// of the account, and gives nobody what the acting person may no longer give (Q48.807; docs/design/
// part-48.md D5, D6). No case waits: the row and the event are made older instead.
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { rebuildPointers } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InstallInput, installLayers } from '../../src/industry/index.ts';
import {
  INDUSTRY_FINISH_JOB,
  type InstallSeamPoint,
  setInstallSeam,
} from '../../src/industry/install.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  ALPHA_ADMIN,
  ALPHA_CALLER,
  ALPHA_CLERK,
  addRole,
  alpha,
  asMigrator,
  at,
  BETA_ADMIN,
  base,
  beta,
  changesOf,
  give,
  input,
  leave,
  pins,
  pinsOf,
  publishLayers,
  publishOwn,
  purgeWorkspaces,
  ROLES,
  rolesOf,
  rollBackTo,
  STAFF,
  stateOf,
  versionsOf,
  type Workspace,
  workspace,
} from './support.ts';

// The seam, the role of the process and the list of jobs are module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  await publishLayers();
});
afterEach(() => {
  setInstallSeam(null);
  setDbRole('client');
});
afterAll(async () => {
  await closeJobsHarness();
  await purgeWorkspaces();
  resetJobs();
  vi.resetModules();
});

const MINUTE = 60_000;
/** What every admin of the company gets, two people who asked for a role, and one who is refused. */
const commandOf = (w: Workspace, over: Partial<InstallInput> = {}) =>
  input(w, {
    by: { user: w.users.office },
    add: pins(alpha, beta),
    roles: [
      { userId: w.users.mover, roleIds: [ALPHA_CLERK] },
      { userId: w.users.builder, roleIds: [ALPHA_CALLER] },
      { userId: w.users.seller, roleIds: [ALPHA_CLERK] },
    ],
    ...over,
  });
const repairOf = (w: Workspace) =>
  input(w, { by: { system: 'repair' }, commandId: 'repair:7', add: pins(alpha) });

/** The command stops there, as when the process ends. */
async function stopped(command: InstallInput, point: InstallSeamPoint, nth = 1): Promise<void> {
  at(point, nth);
  await expect(installLayers(command)).rejects.toThrow('stopped');
  setInstallSeam(null);
}

/** Makes the commands and what waits for its time this much older. */
async function pass(w: Workspace, ms: number): Promise<void> {
  await asMigrator(w, (c) =>
    c.query(
      `update tenant.industry_changes set at = at - $2 * interval '1 ms' where tenant_id = $1::uuid`,
      [w.tenantId, ms],
    ),
  );
  await withConn('dispatch', 'tenant', (c) =>
    c.query(
      `update jobs.due set run_at = run_at - $2 * interval '1 ms' where tenant_id = $1::uuid`,
      [...[w.tenantId, ms]],
    ),
  );
}
/** Runs what is due in the company; how the runs of the job ended. */
const run = async (w: Workspace): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [w.tenantId] }))
    .filter((ran) => ran.job === INDUSTRY_FINISH_JOB)
    .map((ran) => ran.outcome);
/** Runs the job as it runs after a stop, once its time has come. */
async function later(w: Workspace, ms = 2 * MINUTE): Promise<void> {
  await pass(w, ms);
  const outcomes = await run(w);
  expect(new Set(outcomes)).toEqual(new Set(['done']));
}

/** The end of the company's one command, with names in the place of the ids of people. */
async function endOf(w: Workspace) {
  const names = new Map(Object.entries(w.users).map(([name, id]) => [id, name]));
  const [change, ...more] = await changesOf(w);
  if (!change || more.length > 0) throw new Error('not one row');
  const { given, refused, version } = change.answer as Awaited<ReturnType<typeof installLayers>>;
  return {
    ...(await stateOf(w)),
    ...{ state: change.state, reason: change.reason, version },
    given: Object.fromEntries(given.map((g) => [names.get(g.userId), g.roleIds])),
    refused: refused.map((r) => ({ ...r, userId: names.get(r.userId) })),
  };
}
const undone = (reason: string) => [{ state: 'undone', reason, to_version: null }];
/** Every set of the command, not given because the acting person may not. */
const FORBIDDEN_SETS = [
  { userId: 'mover', roleId: ALPHA_CLERK, code: 'forbidden' },
  { userId: 'builder', roleId: ALPHA_CALLER, code: 'forbidden' },
  { userId: 'seller', roleId: ALPHA_CLERK, code: 'forbidden' },
];
const ADMINS = [ALPHA_ADMIN, BETA_ADMIN];
const withAdmins = (role: string) => [role, ...ADMINS].toSorted();

describe('a stop', () => {
  const stops: [string, InstallSeamPoint, number][] = [
    ['before the version is planned', 'planned', 1],
    ['before the version is written', 'checked', 1],
    ['in the transaction of the version', 'looked', 1],
    ['before the roles', 'written', 1],
    ['between two admins', 'person', 2],
    ['in the middle of the members', 'person', 4],
    ['before the last person', 'person', 5],
    ['after the last step', 'done', 1],
  ];
  it.each(stops)('kill: %s, and the job ends it as without a stop', async (_, point, nth) => {
    const [whole, w] = await Promise.all([workspace(), workspace()]);
    await installLayers(commandOf(whole));
    const expected = await endOf(whole);
    expect(expected).toMatchObject({
      ...{ versions: [2, 1], pins: pins(base, alpha, beta), state: 'done', reason: null },
      refused: [{ userId: 'builder', roleId: ALPHA_CALLER, code: 'exceeds_own_rights' }],
    });
    expect(expected.held.mover).toEqual([ALPHA_CLERK]);

    await stopped(commandOf(w), point, nth);
    await later(w);
    expect(await endOf(w)).toEqual(expected);
  });

  it('kill: the job stops as well, and its next run ends it', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    await pass(w, 2 * MINUTE);
    // Between two admins: the first run has written something by then.
    at('person', 2);
    const outcomes = await run(w);
    expect(outcomes).toContain('failed');
    expect(outcomes.at(-1)).toBe('done');
    expect(await endOf(w)).toMatchObject({
      ...{ state: 'done', versions: [2, 1] },
      held: { owner: withAdmins(ROLES.owner), office: withAdmins(ROLES.office) },
    });
  });

  it('kill: a run that is cut off gives the next person nothing, and the job ends it', async () => {
    const [whole, w] = await Promise.all([workspace(), workspace()]);
    await installLayers(commandOf(whole));
    const cut = new AbortController();
    at('person', 1, async () => cut.abort(new Error('cut off')));
    await expect(installLayers(commandOf(w), { signal: cut.signal })).rejects.toThrow('cut off');
    setInstallSeam(null);
    // One of the two admins has the roles by then, and nobody after them.
    const given = (await changesOf(w)).map(({ state, answer }) => [
      state,
      (answer as Awaited<ReturnType<typeof installLayers>>).given.length,
    ]);
    expect(given).toEqual([['written', 1]]);
    await later(w);
    expect(await endOf(w)).toEqual(await endOf(whole));
  });

  it('kill: the same command is sent again while the job runs, and there is one end', async () => {
    const [whole, w] = await Promise.all([workspace(), workspace()]);
    await installLayers(commandOf(whole));
    const command = commandOf(w);
    await stopped(command, 'planned');
    await pass(w, 2 * MINUTE);
    const [answer] = await Promise.all([installLayers(command), run(w)]);
    expect(await endOf(w)).toEqual(await endOf(whole));
    expect(await changesOf(w)).toMatchObject([{ answer }]);
  });

  it('kill: in the first storage too', async () => {
    const w = await workspace({ storage: 1 });
    await stopped(commandOf(w), 'written');
    await later(w);
    expect(await endOf(w)).toMatchObject({ state: 'done', versions: [2, 1] });
    expect(await rolesOf(w, 'owner')).toEqual(withAdmins(ROLES.owner));
  });

  it('kill: rolled back meanwhile, it is undone and nobody gets a role', async () => {
    const w = await workspace();
    const { held } = await stateOf(w);
    await stopped(commandOf(w), 'written');
    await rollBackTo(w, 1);
    await later(w);
    expect(await stateOf(w)).toEqual({ versions: [3, 2, 1], pins: pins(base), held });
    expect(await changesOf(w)).toMatchObject([{ state: 'undone', reason: 'rolled_back' }]);
  });

  it('kill: the acting person lost `manageMembers`, and only the admins get their roles', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    await give(w, 'office', ROLES.builder);
    await later(w);
    expect(await endOf(w)).toMatchObject({
      ...{ state: 'done', given: { owner: ADMINS.toSorted() }, refused: FORBIDDEN_SETS },
      held: { owner: withAdmins(ROLES.owner), office: [ROLES.builder], mover: [] },
    });
  });

  it('kill: the acting person left between version and roles, and the admins have their roles', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    await leave(w, 'office');
    await later(w);
    expect(await endOf(w)).toMatchObject({
      ...{ state: 'done', given: { owner: ADMINS.toSorted() }, refused: FORBIDDEN_SETS },
      held: { owner: withAdmins(ROLES.owner), office: [ROLES.office], mover: [] },
    });
  });

  it('kill: the acting person left before the version, and nothing is installed', async () => {
    const w = await workspace();
    const before = await stateOf(w);
    await stopped(commandOf(w), 'planned');
    await leave(w, 'office');
    await later(w);
    expect(await stateOf(w)).toEqual(before);
    expect(await changesOf(w)).toMatchObject(undone('forbidden'));
  });

  it('kill: another version was published before its own, and it is undone', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'planned');
    await publishOwn(w, addRole(newId(), `x_${newId().slice(-8)}`, {}));
    await later(w);
    expect(await pinsOf(w)).toEqual(pins(base));
    expect(await changesOf(w)).toMatchObject([
      {
        ...{ state: 'undone', reason: 'stale_base' },
        answer: { issues: [{ path: 'expectedVersion', code: 'stale_base' }] },
      },
    ]);
  });

  it('kill: of staff, whose right no job can ask, only the roles for admins are given', async () => {
    const [live, w] = await Promise.all([workspace(), workspace()]);
    setDbRole('admin');
    const by = { staff: STAFF };
    await stopped(commandOf(live, { by }), 'written');
    await stopped(commandOf(w, { by }), 'planned');
    setDbRole('client');
    await later(live);
    await later(w);
    expect(await endOf(live)).toMatchObject({
      ...{ state: 'done', refused: FORBIDDEN_SETS },
      given: { owner: ADMINS.toSorted(), office: ADMINS.toSorted() },
    });
    expect(await pinsOf(w)).toEqual(pins(base));
    expect(await changesOf(w)).toMatchObject(undone('forbidden'));
  });

  it('kill: a command of less than 60 seconds is left to whoever sent it', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    // The event alone is due, as by a clock that is ahead.
    await withConn('dispatch', 'tenant', (c) =>
      c.query('update jobs.due set run_at = now() where tenant_id = $1::uuid', [w.tenantId]),
    );
    expect(new Set(await run(w))).toEqual(new Set(['again']));
    expect(await changesOf(w)).toMatchObject([{ state: 'written' }]);
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner]);
  });
});

describe('the account', () => {
  const platform = (text: string, w: Workspace) =>
    withConn('migrator', 'platform', (c) => c.query(text, [w.tenantId]));
  /** Unpaid for longer than the grace: read-only. */
  const restrict = (w: Workspace) =>
    platform(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, now() - interval '20 days')`,
      w,
    );
  const setStatus = (w: Workspace, status: 'active' | 'closed') =>
    platform(`update platform.tenants set status = '${status}' where id = $1::uuid`, w);
  const openEvents = (w: Workspace) =>
    w.db.read((tx) =>
      tx.query(
        `select topic from tenant.outbox
          where tenant_id = $1::uuid and topic = $2 and processed_at is null
         union all
         select topic from tenant.outbox_v2
          where tenant_id = $1::uuid and topic = $2 and processed_at is null`,
        [tx.tenantId, `job.${INDUSTRY_FINISH_JOB}`],
      ),
    );

  it('account: a planned row of a repair is left as it is, restricted and two hours old', async () => {
    const w = await workspace();
    await stopped(repairOf(w), 'planned');
    await restrict(w);
    const before = await changesOf(w);
    await later(w, 120 * MINUTE);
    expect(before).toMatchObject([{ state: 'planned', kind: 'repair' }]);
    expect(await changesOf(w)).toEqual(before);
    expect(await versionsOf(w)).toEqual([1]);
  });

  it('account: a written row of a repair is ended', async () => {
    const w = await workspace();
    await stopped(repairOf(w), 'written');
    await restrict(w);
    await later(w, 120 * MINUTE);
    expect(await changesOf(w)).toMatchObject([{ state: 'done', kind: 'repair' }]);
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner, ALPHA_ADMIN].toSorted());
  });

  it('account: restricted between version and roles, it is ended', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    await restrict(w);
    await later(w);
    expect(await changesOf(w)).toMatchObject([{ state: 'done' }]);
    expect(await rolesOf(w, 'mover')).toEqual([ALPHA_CLERK]);
  });

  it('account: restricted with a planned row, nothing is installed', async () => {
    const w = await workspace();
    const before = await stateOf(w);
    await stopped(commandOf(w), 'planned');
    await restrict(w);
    await later(w);
    expect(await stateOf(w)).toEqual(before);
    expect(await changesOf(w)).toMatchObject(undone('account_not_open'));
  });

  it('account: a closed workspace is passed by and the event stays open', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    const before = await changesOf(w);
    const events = await openEvents(w);
    expect(events).toHaveLength(2);
    await setStatus(w, 'closed');
    await pass(w, 2 * MINUTE);
    expect(new Set(await run(w))).toEqual(new Set(['skipped']));
    expect(await openEvents(w)).toEqual(events);
    expect(await changesOf(w)).toMatchObject([{ ...before[0], state: 'written' }]);
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner]);
  });

  it('account: opened again and its pointers written again, it is ended', async () => {
    const w = await workspace();
    await stopped(commandOf(w), 'written');
    await setStatus(w, 'closed');
    await pass(w, 2 * MINUTE);
    await run(w);
    await setStatus(w, 'active');
    await rebuildPointers({ tenantId: w.tenantId });
    await later(w, 120 * MINUTE);
    expect(await openEvents(w)).toEqual([]);
    expect(await changesOf(w)).toMatchObject([{ state: 'done' }]);
    expect(await rolesOf(w, 'owner')).toEqual(withAdmins(ROLES.owner));
  });

  it('account: a planned row of two hours is never carried out', async () => {
    const w = await workspace();
    const before = await stateOf(w);
    await stopped(commandOf(w), 'planned');
    await later(w, 120 * MINUTE);
    expect(await stateOf(w)).toEqual(before);
    expect(await changesOf(w)).toMatchObject(undone('too_late'));
  });
});

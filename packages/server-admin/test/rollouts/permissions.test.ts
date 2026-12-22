// The staff rows of the fourteen rollout and change set procedures (T11ES04, Q11.63 "K2 rows"):
// no session is 401 on each; the owner, through a fake session and signed in for real, passes the
// gate on each; the seeded `support` role is refused the nine `rollouts.*` and the two change set
// writes and passes `changeSets.list`, `get` and `preview`; a custom role with `upgrades.run` only
// passes the nine and is refused the five change set procedures; one with `templates.read` only is
// refused `create` and `apply`; each 403 leaves no audit row. Each of the eight writes, done for
// real by a signed-in owner, leaves one `platform.staff_audit` row whose action is the procedure
// and whose target is `rollout:<id>` or `changeSet:<id>`. One template of this file's own; the
// rollout selects tenant ids of no tenant and its targets are written directly; everything written
// is deleted.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import type { DraftOp } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changesSomething, type StaffAuditEntry } from '../../src/audit.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const maker = { userId: null, staffId: newId(), requestId: 't11e-permissions-test' };

const ROLLOUT_READS = ['rollouts.list', 'rollouts.get', 'rollouts.targets'];
const ROLLOUT_WRITES = [
  'rollouts.create',
  'rollouts.start',
  'rollouts.pause',
  'rollouts.resume',
  'rollouts.cancel',
  'rollouts.rollback',
];
const ROLLOUTS = [...ROLLOUT_READS, ...ROLLOUT_WRITES];
const SET_READS = ['changeSets.list', 'changeSets.get', 'changeSets.preview'];
const SET_WRITES = ['changeSets.create', 'changeSets.apply'];
const SETS = [...SET_READS, ...SET_WRITES];
const ALL = [...ROLLOUTS, ...SETS];

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
const TYPE = newId();
/** An op that fits the template: a new field on its record type. */
const fieldOp = () =>
  add(newId(), 'field', `f${newId().replaceAll('-', '').slice(-8)}`, {
    typeId: TYPE,
    name: { en: 'Code' },
    type: 'text',
    order: 10,
  });

/**
 * Inputs that pass the gate and are refused or harmless after it: unknown ids (`NOT_FOUND`), a
 * version the template does not have (`VALIDATION`), an op `draftOpSchema` refuses.
 */
const gateInputs = (): Record<string, unknown> => ({
  'rollouts.create': { templateId, version: 99, selector: { tenantIds: [newId()] } },
  'rollouts.list': { limit: 1 },
  'rollouts.get': { rolloutId: newId() },
  'rollouts.targets': { rolloutId: newId(), limit: 1 },
  'rollouts.start': { rolloutId: newId() },
  'rollouts.pause': { rolloutId: newId() },
  'rollouts.resume': { rolloutId: newId() },
  'rollouts.cancel': { rolloutId: newId() },
  'rollouts.rollback': { rolloutId: newId() },
  'changeSets.create': { name: `refused ${SUFFIX}`, ops: [{ op: 'nope' }] },
  'changeSets.list': { limit: 1 },
  'changeSets.get': { changeSetId: newId() },
  'changeSets.preview': { changeSetId: newId(), templateIds: [templateId] },
  'changeSets.apply': { changeSetId: newId(), templateIds: [templateId] },
});

const fakeSession = (roleKey: string) => ({
  staffId: newId(),
  roleKey,
  secondFactor: true as const,
});

const auditRowsOf = (staffId: string) =>
  platform<{ action: string; target: string | null }>(
    'select action, target from platform.staff_audit where staff_id = $1 order by at',
    [staffId],
  );

beforeAll(async () => {
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (
      await createTemplate(conn, maker, { key: `t11e_perm_${SUFFIX}`, name: 'Permissions' })
    ).id;
    await saveTemplateDraft(conn, maker, templateId, [
      add(TYPE, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, maker, templateId);
  });
}, 20_000);

afterAll(async () => {
  const rollouts = (
    await platform<{ id: string }>(
      'select id::text as id from platform.rollouts where template_id = $1::uuid',
      [templateId],
    )
  ).map((r) => r.id);
  await platform('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [
    rollouts,
  ]);
  await platform('delete from platform.rollouts where id = any($1::uuid[])', [rollouts]);
  const sets = (
    await platform<{ id: string }>(
      `select distinct change_set_id::text as id from platform.change_set_runs
        where template_id = $1::uuid`,
      [templateId],
    )
  ).map((r) => r.id);
  await platform('delete from platform.change_set_runs where change_set_id = any($1::uuid[])', [
    sets,
  ]);
  await platform('delete from platform.change_sets where id = any($1::uuid[])', [sets]);
}, 20_000);

/** Calls each path and expects the gate to let it through (no 401, 403, 501 or 5xx). */
async function passes(
  call: (path: string, input: unknown) => Promise<{ status: number; data: unknown }>,
  paths: string[],
) {
  const given = gateInputs();
  for (const path of paths) {
    const res = await call(path, given[path]);
    expect(res.status, `${path}: ${JSON.stringify(res.data)}`).not.toBe(401);
    expect(res.status, path).not.toBe(403);
    expect(res.status, path).not.toBe(501);
    expect(res.status, path).toBeLessThan(500);
  }
}

/** Calls each path and expects 403 `FORBIDDEN`. */
async function refused(
  call: (path: string, input: unknown) => Promise<{ status: number; data: unknown }>,
  paths: string[],
) {
  const given = gateInputs();
  for (const path of paths) {
    const res = await call(path, given[path]);
    expect(res.status, path).toBe(403);
    expect(res.data, path).toMatchObject({ code: 'FORBIDDEN', status: 403 });
  }
}

describe('rollouts and change sets: the gate', () => {
  it('names upgrades.run on the nine rollouts, templates.read and templates.write on change sets', () => {
    const named = Object.fromEntries(
      contractToJson(adminContract)
        .procedures.filter((p) => /^(rollouts|changeSets)\./.test(p.path))
        .map((p) => [p.path, p.meta]),
    );
    const meta = (permission: string) => ({ feature: 'admin.core', permission });
    expect(named).toEqual({
      ...Object.fromEntries(ROLLOUTS.map((p) => [p, meta('upgrades.run')])),
      ...Object.fromEntries(SET_READS.map((p) => [p, meta('templates.read')])),
      ...Object.fromEntries(SET_WRITES.map((p) => [p, meta('templates.write')])),
    });
    for (const path of [...ROLLOUT_READS, ...SET_READS])
      expect(changesSomething(path), path).toBe(false);
    for (const path of [...ROLLOUT_WRITES, ...SET_WRITES])
      expect(changesSomething(path), path).toBe(true);
  });

  it('refuses each procedure without a session with 401', async () => {
    const app = adminTestApp({ session: null });
    const given = gateInputs();
    for (const path of ALL) {
      const res = await app.call(path, given[path]);
      expect(res.status, path).toBe(401);
      expect(res.data, path).toMatchObject({ code: 'UNAUTHENTICATED' });
    }
  });

  it('a fake owner session passes the gate on each procedure', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('owner'),
      audit: async (entry) => void written.push(entry),
    });
    await passes((p, i) => app.call(p, i), ALL);
    // Every write was refused after the gate: no row.
    expect(written).toEqual([]);
  });

  it('a fake support session is refused the rollouts and the two writes, and reads change sets', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('support'),
      audit: async (entry) => void written.push(entry),
    });
    await refused((p, i) => app.call(p, i), [...ROLLOUTS, ...SET_WRITES]);
    await passes((p, i) => app.call(p, i), SET_READS);
    expect(written).toEqual([]);
  });

  it('a role with upgrades.run only passes the nine and is refused the five change set procedures', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('rollouts-only'),
      rolePermissions: () => ['upgrades.run'],
      audit: async (entry) => void written.push(entry),
    });
    await passes((p, i) => app.call(p, i), ROLLOUTS);
    await refused((p, i) => app.call(p, i), SETS);
    expect(written).toEqual([]);
  });

  it('a role with templates.read only reads change sets and is refused create and apply', async () => {
    const written: StaffAuditEntry[] = [];
    const app = adminTestApp({
      session: fakeSession('reader'),
      rolePermissions: () => ['templates.read'],
      audit: async (entry) => void written.push(entry),
    });
    await passes((p, i) => app.call(p, i), SET_READS);
    await refused((p, i) => app.call(p, i), [...SET_WRITES, ...ROLLOUTS]);
    expect(written).toEqual([]);
    // Nothing reached the create handler.
    expect(
      await platform('select 1 from platform.change_sets where name = $1', [`refused ${SUFFIX}`]),
    ).toEqual([]);
  });
});

describe('rollouts and change sets: signed in for real', () => {
  const staff = staffApp();

  it('the seeded support role is refused the rollouts and the two writes, without an audit row', async () => {
    const support = await signInStaff('support');
    const given = gateInputs();
    for (const path of [...ROLLOUTS, ...SET_WRITES]) {
      const res = await staff.call(path, given[path], support.cookie);
      expect(res.status, path).toBe(403);
    }
    for (const path of SET_READS) {
      const res = await staff.call(path, given[path], support.cookie);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).not.toBe(403);
      expect(res.status, path).toBeLessThan(500);
    }
    expect(await auditRowsOf(support.staffId)).toEqual([]);
  });

  describe('owner', () => {
    let owner: StaffTestSession;
    beforeAll(async () => {
      owner = await signInStaff('owner');
    });

    it('passes the gate on each procedure', async () => {
      await passes((p, i) => staff.call(p, i, owner.cookie), ALL);
      // Each write was refused after the gate (unknown ids, an unpublished version, a bad op).
      // The template store adds rows of its own (`template.*`); the procedures' rows are these.
      const rows = (await auditRowsOf(owner.staffId)).filter((r) => ALL.includes(r.action));
      expect(rows).toEqual([]);
    });

    it('each of the eight writes leaves one audit row with its action and target', async () => {
      const call = async (path: string, input: unknown) => {
        const res = await staff.call(path, input, owner.cookie);
        expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
        return res.data as Record<string, unknown>;
      };
      // Reads leave no row.
      await call('rollouts.list', { limit: 1 });
      await call('changeSets.list', { limit: 1 });

      const created = await call('rollouts.create', {
        templateId,
        version: 1,
        selector: { tenantIds: [newId()] },
        observeMinutes: 0,
      });
      const rolloutId = String(created.id);
      expect(created.state).toBe('planning');
      // Planned without a tick: one target of no tenant, written directly.
      await platform(
        `insert into platform.rollout_targets (rollout_id, tenant_id, wave, state, from_version, planned_at)
         values ($1::uuid, $2::uuid, 1, 'planned', 1, now())`,
        [rolloutId, newId()],
      );
      await platform(
        `update platform.rollouts set state = 'ready', planned_at = now() where id = $1::uuid`,
        [rolloutId],
      );
      await call('rollouts.get', { rolloutId });
      await call('rollouts.targets', { rolloutId });
      expect((await call('rollouts.start', { rolloutId })).state).toBe('running');
      expect((await call('rollouts.pause', { rolloutId, reason: 'checking' })).state).toBe(
        'paused',
      );
      expect((await call('rollouts.resume', { rolloutId })).state).toBe('running');
      expect((await call('rollouts.cancel', { rolloutId })).state).toBe('cancelled');
      // `tenantIds` is given, the target stays the rollout.
      expect(await call('rollouts.rollback', { rolloutId, tenantIds: [newId()] })).toEqual({
        rolledBack: 0,
        refused: [],
        left: 0,
      });

      const set = await call('changeSets.create', { name: `Perm ${SUFFIX}`, ops: [fieldOp()] });
      const changeSetId = String(set.id);
      await call('changeSets.get', { changeSetId });
      await call('changeSets.preview', { changeSetId, templateIds: [templateId] });
      const applied = await call('changeSets.apply', { changeSetId, templateIds: [templateId] });
      expect(applied).toEqual({ results: [{ templateId, state: 'applied', version: 2 }] });

      const rollout = `rollout:${rolloutId}`;
      // The template store adds rows of its own (`template.*`); the procedures' rows are these.
      const rows = (await auditRowsOf(owner.staffId)).filter((r) => ALL.includes(r.action));
      expect(rows).toEqual([
        { action: 'rollouts.create', target: rollout },
        { action: 'rollouts.start', target: rollout },
        { action: 'rollouts.pause', target: rollout },
        { action: 'rollouts.resume', target: rollout },
        { action: 'rollouts.cancel', target: rollout },
        { action: 'rollouts.rollback', target: rollout },
        { action: 'changeSets.create', target: `changeSet:${changeSetId}` },
        { action: 'changeSets.apply', target: `changeSet:${changeSetId}` },
      ]);
    });
  });
});

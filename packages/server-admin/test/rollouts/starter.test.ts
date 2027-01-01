// Keeper repairs 18 (LS-1): a rollout upgrades nobody in the name of a person who is no longer staff or may not
// run upgrades any more. Two people of the role `owner`, signed in for real; the staff API and the tick.
import { commitVersion, getPublished } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { ROLLOUT_PAUSED_RULE, runRolloutTick } from '../../src/fleet/rollouts/index.ts';
import { alertText } from '../../src/fleet/text.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const unique = () => newId().replaceAll('-', '').slice(-10);
const SUFFIX = unique();
const app = staffApp();
const seed = { userId: null, staffId: newId(), requestId: 'kr18-starter' };
const tenants: string[] = [];
const rollouts: string[] = [];
let keeper: StaffTestSession;

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));
const call = async <T>(name: string, input: unknown, as: StaffTestSession): Promise<T> => {
  const res = await app.call(name, input, as.cookie);
  expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
};
const tick = (id: string) =>
  runRolloutTick({
    budgetMs: 60_000,
    now: new Date(),
    clock: () => 0,
    cursorPrefix: `kr18_${SUFFIX}`,
    rolloutIds: [id],
    deps: { alert: { env: {} }, queueOf: null },
  });
const pinned = async (tenantId: string) =>
  (await getPublished(getTenantDb(tenantId)))?.pins[0]?.version;
const rowOf = async (id: string) =>
  (
    await sql<{ state: string; pause_reason: string | null }>(
      'select state, pause_reason from platform.rollouts where id = $1::uuid',
      [id],
    )
  )[0];

beforeAll(async () => {
  keeper = await signInStaff('owner');
}, 30_000);
afterAll(async () => {
  await sql('delete from platform.alerts where key = any($1::text[])', [
    rollouts.map((id) => `rollout_paused:${id}`),
  ]);
  await sql('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [rollouts]);
  await sql('delete from platform.rollouts where id = any($1::uuid[])', [rollouts]);
  await sql('delete from platform.job_cursors where name like $1', [`kr18_${SUFFIX}%`]);
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

/** A template of its own (one rollout may be open per template), with two versions. */
async function template(): Promise<string> {
  let templateId = '';
  const TYPE = newId();
  await withConn('admin', 'platform', async (conn) => {
    templateId = (await createTemplate(conn, seed, { key: `kr18_${unique()}`, name: 'Starter' }))
      .id;
    const type = {
      op: 'add',
      object: {
        id: TYPE,
        kind: 'record_type',
        key: 'thing',
        body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
      },
    } as const;
    const field = {
      op: 'add',
      object: {
        id: newId(),
        kind: 'field',
        key: 'code',
        body: { typeId: TYPE, name: { en: 'Code' }, type: 'text', order: 10 },
      },
    } as const;
    for (const op of [type, field]) {
      await saveTemplateDraft(conn, seed, templateId, [op as never]);
      await publishTemplateVersion(conn, seed, templateId);
    }
  });
  return templateId;
}

/** A rollout over two new tenants, started by a new person; ready to upgrade at the next tick. */
async function started(roleKey = 'owner') {
  const starter = await signInStaff(roleKey);
  const templateId = await template();
  const mine: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    mine.push(tenantId);
    await commitVersion(getTenantDb(tenantId), seed, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
  const { id } = await call<{ id: string }>(
    'rollouts.create',
    { templateId, version: 2, selector: { tenantIds: mine }, observeMinutes: 0 },
    starter,
  );
  rollouts.push(id);
  expect((await tick(id)).rollouts[id]?.state).toBe('ready');
  await call('rollouts.start', { rolloutId: id }, starter);
  return { id, starter, tenants: mine };
}
const alerts = (id: string) => ROLLOUT_PAUSED_RULE.evaluate({ now: new Date(), rolloutIds: [id] });
const expectStopped = async (id: string, of: string[]) => {
  expect((await tick(id)).errors).toEqual([]);
  expect(await rowOf(id)).toEqual({ state: 'paused', pause_reason: 'starter_gone' });
  for (const tenantId of of) expect(await pinned(tenantId)).toBe(1);
  expect(await alerts(id)).toMatchObject([
    { key: `rollout_paused:${id}`, code: 'rollout_starter_gone', params: { rolloutId: id } },
  ]);
};

describe('a rollout whose person is no longer staff', () => {
  it('stops when they are disabled; whoever resumes it is its person from then on', async () => {
    const r = await started();
    await call('staffUsers.setDisabled', { staffId: r.starter.staffId, disabled: true }, keeper);
    // At once, with the change itself, and its audit row names it.
    expect((await rowOf(r.id))?.state).toBe('paused');
    const [audit] = await sql<{ detail: { pausedRollouts?: string[] } }>(
      `select detail from platform.staff_audit
        where action = 'staffUsers.setDisabled' and target = $1`,
      [`staff:${r.starter.staffId}`],
    );
    expect(audit?.detail.pausedRollouts).toEqual([r.id]);
    await expectStopped(r.id, r.tenants);
    await call('rollouts.resume', { rolloutId: r.id }, keeper);
    for (let i = 0; i < 4 && (await rowOf(r.id))?.state === 'running'; i += 1) await tick(r.id);
    expect((await rowOf(r.id))?.state).toBe('done');
    for (const tenantId of r.tenants) {
      expect(await pinned(tenantId)).toBe(2);
      const named = await getTenantDb(tenantId, 'admin').read((c) =>
        c.query(
          `select distinct a.actor_staff_id::text as id from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.action = 'config.upgrade'`,
          [tenantId],
        ),
      );
      expect(named).toEqual([{ id: keeper.staffId }]);
    }
    expect(await alerts(r.id)).toEqual([]);
  });

  it('stops when their role may not run upgrades any more', async () => {
    const r = await started();
    await call('staffUsers.setRole', { staffId: r.starter.staffId, roleKey: 'support' }, keeper);
    expect((await rowOf(r.id))?.state).toBe('paused');
    await expectStopped(r.id, r.tenants);
  });

  it('stops when the role itself loses the right, and staff cannot give that reason themselves', async () => {
    const key = `waves_${unique()}`;
    const permissions = ['tenants.read', 'upgrades.run'];
    await call('staffRoles.save', { key, name: 'Waves', permissions }, keeper);
    const r = await started(key);
    const own = await app.call(
      'rollouts.pause',
      { rolloutId: r.id, reason: 'starter_gone' },
      r.starter.cookie,
    );
    expect(own.status).toBe(422);
    expect((await rowOf(r.id))?.state).toBe('running');
    await call(
      'staffRoles.save',
      { key, name: 'Waves', permissions: ['tenants.read'], version: 1 },
      keeper,
    );
    expect((await rowOf(r.id))?.state).toBe('paused');
    await expectStopped(r.id, r.tenants);
  });

  it('is asked before each batch too: the right went another way, without the change that pauses', async () => {
    const r = await started();
    await sql(`update staff."user" set banned = true where id = $1::uuid`, [r.starter.staffId]);
    expect((await rowOf(r.id))?.state).toBe('running');
    await expectStopped(r.id, r.tenants);
    // The alert that the pause itself raised, in words.
    const [row] = await sql<{ code: string }>(
      'select code from platform.alerts where key = $1 and resolved_at is null',
      [`rollout_paused:${r.id}`],
    );
    expect(row?.code).toBe('rollout_starter_gone');
    const { title, body } = alertText('rollout_starter_gone', { rolloutId: r.id });
    expect(`${title} ${body}`).not.toContain('{{');
  });

  it('a role that keeps the right pauses nothing, nor is the rollout of somebody else touched', async () => {
    const r = await started();
    const other = await started();
    await call('staffUsers.setRole', { staffId: r.starter.staffId, roleKey: 'owner' }, keeper);
    await call(
      'staffUsers.setDisabled',
      { staffId: other.starter.staffId, disabled: true },
      keeper,
    );
    expect((await rowOf(r.id))?.state).toBe('running');
    await tick(r.id);
    expect(await pinned(r.tenants[0] as string)).toBe(2);
  });
});

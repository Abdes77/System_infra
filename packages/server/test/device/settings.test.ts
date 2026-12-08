// The tenant's switch for the device copy (T13AS01, docs/design/part-13.md §2.8, §4.1; SPEC
// Q13.6): `device.settingsGet` and `device.settingsSet` need the feature `device.copy` (given here
// through `platform.tenant_overrides`) and the grant `customize`; every set writes one audit row
// `device.settings_set` and one outbox event `device.settings_changed` through `commitChange`.
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan } from '../request-path/support.ts';

const app = testApp();
let a: Workspace;
/** A tenant that never gets the feature. */
let plain: Workspace;
/** A tenant with the feature and no row, for the two first writes that arrive together. */
let fresh: Workspace;

async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'device.copy',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"device.copy": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"device.copy": true}'::jsonb`,
      [tenantId],
    );
  });
}

const call = <T>(w: Workspace, procedure: string, input?: unknown, role = 'admin' as const) =>
  answer<T>(app.as(w.members[role].session, w.host).call(procedure, input));

/** Rows of the tenant's own tables, read as staff inside the tenant's context. */
const tenantRows = (tenantId: string, sql: string, params: unknown[] = []) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });
const audits = (tenantId: string) =>
  tenantRows(
    tenantId,
    `select action, detail, actor_user_id from tenant.audit_log
     where action = 'device.settings_set' order by at, id`,
  );
const events = (tenantId: string) =>
  tenantRows(
    tenantId,
    `select topic, payload from tenant.outbox where topic = 'device.settings_changed'
     order by created_at, id`,
  );
const settingRows = (tenantId: string) =>
  tenantRows(tenantId, 'select mode, updated_by from tenant.device_settings');

beforeAll(async () => {
  a = await crmWorkspace();
  plain = await crmWorkspace(await seedPlan(['core', 'builder']));
  fresh = await crmWorkspace();
  await grant(a.tenantId);
  await grant(fresh.tenantId);
}, 180_000);

describe('device settings', () => {
  it('answers device for a tenant without a row', async () => {
    expect(await settingRows(a.tenantId)).toEqual([]);
    const r = await call<{ mode: string }>(a, 'device.settingsGet');
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ mode: 'device' });
  });

  it('T13A 11: device.settingsSet without customize is FORBIDDEN', async () => {
    const viewer = app.as(a.members.viewer.session, a.host);
    const before = { audits: await audits(a.tenantId), events: await events(a.tenantId) };
    expect((await viewer.call('device.settingsSet', { mode: 'memory' })).status).toBe(403);
    expect((await viewer.call('device.settingsGet')).status).toBe(403);
    expect(await settingRows(a.tenantId)).toEqual([]);
    expect(await audits(a.tenantId)).toEqual(before.audits);
    expect(await events(a.tenantId)).toEqual(before.events);
  });

  it('stores memory with one audit row and one event, and reads it back', async () => {
    const set = await call<{ mode: string }>(a, 'device.settingsSet', { mode: 'memory' });
    expect(set.status).toBe(200);
    expect(set.data).toEqual({ mode: 'memory' });
    expect((await call<{ mode: string }>(a, 'device.settingsGet')).data).toEqual({
      mode: 'memory',
    });
    expect(await settingRows(a.tenantId)).toEqual([
      { mode: 'memory', updated_by: a.members.admin.userId },
    ]);
    const rows = await audits(a.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'device.settings_set',
      detail: { before: 'device', after: 'memory' },
      actor_user_id: a.members.admin.userId,
    });
    expect(await events(a.tenantId)).toEqual([
      { topic: 'device.settings_changed', payload: { mode: 'memory' } },
    ]);
  });

  it('writes one audit row again when the stored mode is set again', async () => {
    expect((await call(a, 'device.settingsSet', { mode: 'memory' })).status).toBe(200);
    const rows = await audits(a.tenantId);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ detail: { before: 'memory', after: 'memory' } });
    expect((await call(a, 'device.settingsSet', { mode: 'device' })).status).toBe(200);
    expect((await call<{ mode: string }>(a, 'device.settingsGet')).data).toEqual({
      mode: 'device',
    });
    expect((await audits(a.tenantId))[2]).toMatchObject({
      detail: { before: 'memory', after: 'device' },
    });
    expect(await settingRows(a.tenantId)).toHaveLength(1);
  });

  it('names the mode the other write stored as `before` when two first writes arrive together', async () => {
    expect(await settingRows(fresh.tenantId)).toEqual([]);
    const answers = await Promise.all([
      call(fresh, 'device.settingsSet', { mode: 'memory' }),
      call(fresh, 'device.settingsSet', { mode: 'memory' }),
    ]);
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect(await settingRows(fresh.tenantId)).toHaveLength(1);
    // One write found no row (`device`); the other waited for it and found `memory`. Neither
    // audit row names a mode that was not the stored one when its write was applied.
    const rows = (await audits(fresh.tenantId)) as { detail: { before: string; after: string } }[];
    expect(rows.map((r) => r.detail.before).sort()).toEqual(['device', 'memory']);
    expect(rows.map((r) => r.detail.after)).toEqual(['memory', 'memory']);
    expect(await events(fresh.tenantId)).toHaveLength(2);
  });

  it('refuses a mode that is not device or memory', async () => {
    expect((await call(a, 'device.settingsSet', { mode: 'disk' })).status).toBe(400);
  });

  it('answers NOT_FOUND for a tenant without device.copy, and writes nothing', async () => {
    expect((await call(plain, 'device.settingsGet')).status).toBe(404);
    expect((await call(plain, 'device.settingsSet', { mode: 'memory' })).status).toBe(404);
    expect(await settingRows(plain.tenantId)).toEqual([]);
    expect(await audits(plain.tenantId)).toEqual([]);
  });

  it('needs a session', async () => {
    expect((await app.as(null, a.host).call('device.settingsGet')).status).toBe(401);
  });
});

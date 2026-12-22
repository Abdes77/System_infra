// The workspace's own design pack (TDSNS08, QDSN.3, QDSN.6): `design.settingsGet` and
// `design.settingsSet` need the feature `design.packs` (given here through
// `platform.tenant_overrides`) and the grant `customize`; a key the registry does not know is
// refused with `VALIDATION` `unknown_pack`; every set writes the row, one audit row
// `design.settings_set` and one outbox event `design.settings_changed` through `commitChange`; in
// the read-only stage the set is refused by its `effect`. The platform default is shared by every
// test file of a run, so each case that reads or asserts it runs inside `withPlatformDesignPack`.
import { designPackList } from '@erp/config/design';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { DESIGN_PACKS_FEATURE } from '../../src/design.ts';
import { testApp, withPlatformDesignPack } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';

const PACK = 'compact-dark-topbar';
/** A key of the right shape that names no pack of the registry. */
const UNKNOWN = 'no-such-pack';

interface Settings {
  pack: string | null;
  mode: 'light' | 'dark' | null;
  effective: string;
  platform: string;
  packs: { key: string; nameKey: string }[];
}

let a: Workspace;
/** A tenant that never gets the feature. */
let plain: Workspace;
/** A tenant with the feature and no row, for the two first writes that arrive together. */
let fresh: Workspace;
/** A tenant with the feature that is put in the read-only stage. */
let unpaid: Workspace;

async function grant(tenantId: string): Promise<void> {
  const patch = JSON.stringify({ [DESIGN_PACKS_FEATURE]: true });
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      DESIGN_PACKS_FEATURE,
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, patch],
    );
  });
}

/** A fresh app per call, so a stage or feature changed a moment ago is seen (no 30 s cache). */
const call = <T>(w: Workspace, procedure: string, input?: unknown, role = 'admin' as const) =>
  answer<T>(testApp().as(w.members[role].session, w.host).call(procedure, input));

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
    `select action, object_kind, object_id, detail, actor_user_id, at from tenant.audit_log
     where action = 'design.settings_set' order by at, id`,
  );
const events = (tenantId: string) =>
  tenantRows(
    tenantId,
    `select topic, payload, created_at from tenant.outbox
     where topic = 'design.settings_changed' order by created_at, id`,
  );
const settingRows = (tenantId: string) =>
  tenantRows(tenantId, 'select pack, updated_by, updated_at from tenant.design_settings');
/** What of the tenant this procedure family writes: the row, the audit rows and the events. */
const written = async (tenantId: string) => ({
  rows: await settingRows(tenantId),
  audits: await audits(tenantId),
  events: await events(tenantId),
});

const DAY = 86_400_000;
/** Puts the tenant's payment 15 days overdue (`restricted`), or back to paid (`ok`). */
async function setStage(tenantId: string, stage: 'ok' | 'restricted'): Promise<void> {
  const since = stage === 'ok' ? null : new Date(Date.now() - 15 * DAY);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, since],
    ),
  );
  expect((await platformApi().billing_stage(tenantId)).stage).toBe(stage);
}

beforeAll(async () => {
  [a, plain, fresh, unpaid] = await Promise.all([
    crmWorkspace(),
    crmWorkspace(),
    crmWorkspace(),
    crmWorkspace(),
  ]);
  await grant(a.tenantId);
  await grant(fresh.tenantId);
  await grant(unpaid.tenantId);
}, 180_000);

describe('design settings', () => {
  it('answers NOT_FOUND for a tenant without design.packs, and writes nothing', async () => {
    const get = await call<{ code: string }>(plain, 'design.settingsGet');
    expect(get.status).toBe(404);
    expect(get.data.code).toBe('NOT_FOUND');
    const set = await call<{ code: string }>(plain, 'design.settingsSet', { pack: PACK });
    expect(set.status).toBe(404);
    expect(set.data.code).toBe('NOT_FOUND');
    expect(await written(plain.tenantId)).toEqual({ rows: [], audits: [], events: [] });
  });

  it('answers FORBIDDEN without customize, and writes nothing', async () => {
    for (const role of ['viewer', 'sales', 'limited'] as const) {
      const as = testApp().as(a.members[role].session, a.host);
      const get = await answer<{ code: string }>(as.call('design.settingsGet'));
      expect(get.status, role).toBe(403);
      expect(get.data.code, role).toBe('FORBIDDEN');
      const set = await answer<{ code: string }>(as.call('design.settingsSet', { pack: PACK }));
      expect(set.status, role).toBe(403);
      expect(set.data.code, role).toBe('FORBIDDEN');
    }
    expect(await written(a.tenantId)).toEqual({ rows: [], audits: [], events: [] });
  });

  it('needs a session', async () => {
    expect((await testApp().as(null, a.host).call('design.settingsGet')).status).toBe(401);
  });

  it('effective follows the platform default while the tenant has no choice', async () => {
    await withPlatformDesignPack(PACK, async () => {
      const r = await call<Settings>(a, 'design.settingsGet');
      expect(r.status).toBe(200);
      expect(r.data).toEqual({
        pack: null,
        mode: null,
        effective: PACK,
        platform: PACK,
        packs: designPackList(),
      });
    });
    await withPlatformDesignPack(null, async () => {
      const r = await call<Settings>(a, 'design.settingsGet');
      expect(r.data).toEqual({
        pack: null,
        mode: null,
        effective: 'default',
        platform: 'default',
        packs: designPackList(),
      });
      expect(r.data.packs.map((p) => p.key)).toContain(PACK);
    });
    expect(await settingRows(a.tenantId)).toEqual([]);
  });

  it('refuses an unknown key with VALIDATION unknown_pack, and writes nothing', async () => {
    const before = await written(a.tenantId);
    for (const pack of [UNKNOWN, 'Default', '', 'x'.repeat(100)]) {
      const r = await call<{ code: string; data: unknown }>(a, 'design.settingsSet', { pack });
      expect(r.status, pack).toBe(422);
      expect(r.data.code, pack).toBe('VALIDATION');
      expect(r.data.data, pack).toEqual({ issues: [{ path: 'pack', code: 'unknown_pack' }] });
    }
    // Not a string at all is refused by the input schema.
    expect((await call(a, 'design.settingsSet', { pack: 7 })).status).toBe(400);
    expect((await call(a, 'design.settingsSet', {})).status).toBe(400);
    expect(await written(a.tenantId)).toEqual(before);
  });

  it('a set writes the row, one audit row and one event in one transaction', async () => {
    await withPlatformDesignPack(null, async () => {
      const set = await call<Settings>(a, 'design.settingsSet', { pack: PACK });
      expect(set.status).toBe(200);
      expect(set.data).toEqual({
        pack: PACK,
        mode: null,
        effective: PACK,
        platform: 'default',
        packs: designPackList(),
      });
      expect((await call<Settings>(a, 'design.settingsGet')).data).toEqual(set.data);
    });
    const rows = await settingRows(a.tenantId);
    expect(rows).toEqual([
      { pack: PACK, updated_by: a.members.admin.userId, updated_at: expect.any(Date) },
    ]);
    const logged = await audits(a.tenantId);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      action: 'design.settings_set',
      object_kind: 'design_settings',
      object_id: a.tenantId,
      detail: { before: null, after: PACK, modeBefore: null, modeAfter: null },
      actor_user_id: a.members.admin.userId,
    });
    const sent = await events(a.tenantId);
    expect(sent).toEqual([
      {
        topic: 'design.settings_changed',
        payload: { pack: PACK, mode: null },
        created_at: expect.any(Date),
      },
    ]);
    // `now()` is the start of the transaction: the row, the audit row and the event share it.
    const at = (logged[0] as { at: Date }).at.getTime();
    expect((rows[0] as { updated_at: Date }).updated_at.getTime()).toBe(at);
    expect((sent[0] as { created_at: Date }).created_at.getTime()).toBe(at);
  });

  it('null resets to the platform default; the row stays and every set is audited', async () => {
    await withPlatformDesignPack(PACK, async () => {
      const reset = await call<Settings>(a, 'design.settingsSet', { pack: null });
      expect(reset.status).toBe(200);
      expect(reset.data).toEqual({
        pack: null,
        mode: null,
        effective: PACK,
        platform: PACK,
        packs: designPackList(),
      });
      expect((await call<Settings>(a, 'design.settingsGet')).data).toEqual(reset.data);
    });
    await withPlatformDesignPack(null, async () => {
      expect((await call<Settings>(a, 'design.settingsGet')).data).toMatchObject({
        pack: null,
        effective: 'default',
        platform: 'default',
      });
      const own = await call<Settings>(a, 'design.settingsSet', { pack: 'default' });
      expect(own.data).toMatchObject({ pack: 'default', effective: 'default' });
    });
    await withPlatformDesignPack(PACK, async () => {
      // The tenant's own `default` wins over the platform's other pack.
      expect((await call<Settings>(a, 'design.settingsGet')).data).toMatchObject({
        pack: 'default',
        effective: 'default',
        platform: PACK,
      });
    });
    expect(await settingRows(a.tenantId)).toEqual([
      { pack: 'default', updated_by: a.members.admin.userId, updated_at: expect.any(Date) },
    ]);
    const logged = (await audits(a.tenantId)) as { detail: unknown }[];
    expect(logged.map((r) => r.detail)).toEqual([
      { before: null, after: PACK, modeBefore: null, modeAfter: null },
      { before: PACK, after: null, modeBefore: null, modeAfter: null },
      { before: null, after: 'default', modeBefore: null, modeAfter: null },
    ]);
    expect(((await events(a.tenantId)) as { payload: unknown }[]).map((e) => e.payload)).toEqual([
      { pack: PACK, mode: null },
      { pack: null, mode: null },
      { pack: 'default', mode: null },
    ]);
  });

  it('names the pack the other write stored as `before` when two first writes arrive together', async () => {
    expect(await settingRows(fresh.tenantId)).toEqual([]);
    const answers = await Promise.all([
      call(fresh, 'design.settingsSet', { pack: PACK }),
      call(fresh, 'design.settingsSet', { pack: PACK }),
    ]);
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect(await settingRows(fresh.tenantId)).toHaveLength(1);
    const rows = (await audits(fresh.tenantId)) as { detail: { before: unknown; after: string } }[];
    expect(rows.map((r) => r.detail.before)).toEqual(expect.arrayContaining([null, PACK]));
    expect(rows.map((r) => r.detail.after)).toEqual([PACK, PACK]);
    expect(await events(fresh.tenantId)).toHaveLength(2);
  });

  it('in the read-only stage the get answers and the set is refused and writes nothing', async () => {
    await setStage(unpaid.tenantId, 'restricted');
    try {
      await withPlatformDesignPack(null, async () => {
        const get = await call<Settings>(unpaid, 'design.settingsGet');
        expect(get.status).toBe(200);
        expect(get.data).toMatchObject({ pack: null, effective: 'default' });
      });
      const set = await call<{ code: string }>(unpaid, 'design.settingsSet', { pack: PACK });
      expect(set.status).toBe(402);
      expect(set.data.code).toBe('TENANT_READ_ONLY');
      expect(await written(unpaid.tenantId)).toEqual({ rows: [], audits: [], events: [] });
    } finally {
      await setStage(unpaid.tenantId, 'ok');
    }
    // Control: once paid, the same set is stored.
    expect((await call(unpaid, 'design.settingsSet', { pack: PACK })).status).toBe(200);
    expect(await settingRows(unpaid.tenantId)).toHaveLength(1);
  });
});

describe('the mode of the design (owner, mockup 28)', () => {
  /** A tenant with the feature, for the mode cases only. */
  let m: Workspace;
  beforeAll(async () => {
    m = await crmWorkspace();
    await grant(m.tenantId);
  }, 120_000);

  const modeRow = async (tenantId: string) =>
    (await tenantRows(tenantId, 'select pack, mode from tenant.design_settings')) as {
      pack: string | null;
      mode: string | null;
    }[];

  it('stores a fixed mode with the pack, audits it and sends it with the event', async () => {
    await withPlatformDesignPack(null, async () => {
      const set = await call<Settings>(m, 'design.settingsSet', { pack: PACK, mode: 'light' });
      expect(set.status).toBe(200);
      expect(set.data).toMatchObject({ pack: PACK, mode: 'light', effective: PACK });
      expect((await call<Settings>(m, 'design.settingsGet')).data).toEqual(set.data);
    });
    expect(await modeRow(m.tenantId)).toEqual([{ pack: PACK, mode: 'light' }]);
    const logged = (await audits(m.tenantId)) as { detail: unknown }[];
    expect(logged.map((r) => r.detail)).toEqual([
      { before: null, after: PACK, modeBefore: null, modeAfter: 'light' },
    ]);
    expect(((await events(m.tenantId)) as { payload: unknown }[]).map((e) => e.payload)).toEqual([
      { pack: PACK, mode: 'light' },
    ]);
  });

  it('keeps the stored mode when a set omits it, and changes or clears it when given', async () => {
    await withPlatformDesignPack(null, async () => {
      const kept = await call<Settings>(m, 'design.settingsSet', { pack: null });
      expect(kept.data).toMatchObject({ pack: null, mode: 'light', effective: 'default' });
      expect(await modeRow(m.tenantId)).toEqual([{ pack: null, mode: 'light' }]);
      const dark = await call<Settings>(m, 'design.settingsSet', { pack: null, mode: 'dark' });
      expect(dark.data).toMatchObject({ pack: null, mode: 'dark' });
      const own = await call<Settings>(m, 'design.settingsSet', { pack: PACK, mode: null });
      expect(own.data).toMatchObject({ pack: PACK, mode: null });
    });
    expect(await modeRow(m.tenantId)).toEqual([{ pack: PACK, mode: null }]);
    const logged = (await audits(m.tenantId)) as { detail: unknown }[];
    expect(logged.slice(1).map((r) => r.detail)).toEqual([
      { before: PACK, after: null, modeBefore: 'light', modeAfter: 'light' },
      { before: null, after: null, modeBefore: 'light', modeAfter: 'dark' },
      { before: null, after: PACK, modeBefore: 'dark', modeAfter: null },
    ]);
  });

  it('refuses a mode that is neither light, dark nor null, and writes nothing', async () => {
    const before = await written(m.tenantId);
    for (const mode of ['dim', 'LIGHT', 1, true]) {
      const set = await call<{ code: string }>(m, 'design.settingsSet', { pack: PACK, mode });
      expect(set.status, String(mode)).toBe(400);
    }
    expect(await written(m.tenantId)).toEqual(before);
  });

  it('the database refuses a mode that is not light or dark', async () => {
    await expect(
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        try {
          await c.query(`select set_config('app.tenant_id', $1, true)`, [m.tenantId]);
          await c.query(`update tenant.design_settings set mode = 'dim' where tenant_id = $1`, [
            m.tenantId,
          ]);
        } finally {
          await c.query('rollback');
        }
      }),
    ).rejects.toThrow(/design_settings_mode_check/);
  });
});

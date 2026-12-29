// Review of the design selection, tenant side (TDSNS10, QDSN.7): the ways tried against
// `design.settingsGet`/`settingsSet` that settings.test.ts does not already hold. The feature
// `design.packs` is in no seeded or test plan; a support session acts within the member's grants and its audit
// row names the staff member; the shut stage refuses both procedures; a malformed, oversized or
// look-alike key (41 characters, a path, upper case, `__proto__`, an object) is refused before any
// write; a session of tenant A gets nothing on B's host and A's writes never reach B's row.
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSupportSession } from '../../src/auth/index.ts';
import { DESIGN_PACKS_FEATURE } from '../../src/design.ts';
import { testApp, withPlatformDesignPack } from '../../src/testing.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const PACK = 'compact-dark-topbar';

let a: Workspace;
let b: Workspace;
/** A tenant with the feature that is put in the shut stage. */
let locked: Workspace;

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

const tenantRows = (tenantId: string, sql: string) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql);
    await c.query('commit');
    return rows;
  });
/** What of the tenant this procedure family writes: the row, the audit rows and the events. */
const written = async (tenantId: string) => ({
  rows: await tenantRows(tenantId, 'select pack, updated_by from tenant.design_settings'),
  audits: await tenantRows(
    tenantId,
    `select detail, actor_user_id, actor_staff_id from tenant.audit_log
      where action = 'design.settings_set' order by at, id`,
  ),
  events: await tenantRows(
    tenantId,
    `select payload from tenant.outbox where topic = 'design.settings_changed'
      order by created_at, id`,
  ),
});

beforeAll(async () => {
  [a, b, locked] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await Promise.all([grant(a.tenantId), grant(b.tenantId), grant(locked.tenantId)]);
}, 180_000);

describe('design.packs starts off', () => {
  it('is in no seeded plan and in no test plan', async () => {
    // The tenants above are seeded on `standard` (ensured as the seed writes it) and `crmWorkspace`
    // makes sure of the test plan; only the K1 world's own plan `isolation` holds every tenant key
    // on purpose, so that its procedure walk reaches `design.*`.
    const plans = await withConn('migrator', 'platform', (c) =>
      c.query<{ plan_key: string }>(
        `select plan_key from platform.plan_features
          where feature_key = $1 and plan_key in ('standard', 'testing')`,
        [DESIGN_PACKS_FEATURE],
      ),
    );
    expect(plans).toEqual([]);
    // A tenant on `standard` without the override: the procedures are not found.
    const plain = await crmWorkspace();
    const r = await answer<{ code: string }>(
      testApp().as(plain.members.admin.session, plain.host).call('design.settingsGet'),
    );
    expect(r.status).toBe(404);
    expect(r.data.code).toBe('NOT_FOUND');
  }, 120_000);
});

describe('a support session', () => {
  it("acts within the member's grants, and the audit row names the staff member", async () => {
    // As the viewer (no `customize`): refused like the viewer.
    const viewer = a.members.viewer;
    const vh = await redeemedSupportHandoff(viewer.userId, a.tenantId);
    const vs = await createSupportSession(viewer.userId, a.tenantId, vh.id, vh.staffId);
    const vCookie = { cookie: vs.setCookie.split(';')[0] as string };
    for (const [path, input] of [
      ['design.settingsGet', undefined],
      ['design.settingsSet', { pack: PACK }],
    ] as const) {
      const r = await answer<{ code: string }>(testApp().as(vCookie, a.host).call(path, input));
      expect(r.status, path).toBe(403);
      expect(r.data.code, path).toBe('FORBIDDEN');
    }
    expect(await written(a.tenantId)).toEqual({ rows: [], audits: [], events: [] });

    // As the admin: the set goes through `commitChange`, and its audit row names the staff id.
    const admin = a.members.admin;
    const ah = await redeemedSupportHandoff(admin.userId, a.tenantId);
    const as = await createSupportSession(admin.userId, a.tenantId, ah.id, ah.staffId);
    const aCookie = { cookie: as.setCookie.split(';')[0] as string };
    await withPlatformDesignPack(null, async () => {
      const set = await answer<{ pack: string }>(
        testApp().as(aCookie, a.host).call('design.settingsSet', { pack: PACK }),
      );
      expect(set.status, JSON.stringify(set.data)).toBe(200);
      expect(set.data.pack).toBe(PACK);
    });
    expect(await written(a.tenantId)).toEqual({
      rows: [{ pack: PACK, updated_by: admin.userId }],
      audits: [
        {
          detail: { before: null, after: PACK, modeBefore: null, modeAfter: null },
          actor_user_id: admin.userId,
          actor_staff_id: ah.staffId,
        },
      ],
      events: [{ payload: { pack: PACK, mode: null } }],
    });
  });
});

describe('the shut stage', () => {
  it('refuses both procedures with TENANT_LOCKED and writes nothing', async () => {
    const DAY = 86_400_000;
    const setPastDue = (since: Date | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, $2, now())
           on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
          [locked.tenantId, since],
        ),
      );
    await setPastDue(new Date(Date.now() - 45 * DAY));
    try {
      const [stage] = await withConn('migrator', 'platform', (c) =>
        c.query<{ stage: string }>('select stage from platform_api.billing_stage($1::uuid)', [
          locked.tenantId,
        ]),
      );
      expect(stage?.stage).toBe('shut');
      const as = testApp().as(locked.members.admin.session, locked.host);
      for (const [path, input] of [
        ['design.settingsGet', undefined],
        ['design.settingsSet', { pack: PACK }],
      ] as const) {
        const r = await answer<{ code: string }>(as.call(path, input));
        expect(r.status, path).toBe(402);
        expect(r.data.code, path).toBe('TENANT_LOCKED');
      }
      expect(await written(locked.tenantId)).toEqual({ rows: [], audits: [], events: [] });
    } finally {
      await setPastDue(null);
    }
  });
});

describe('the input', () => {
  it('refuses a look-alike, oversized or malformed key before any write', async () => {
    const as = testApp().as(b.members.admin.session, b.host);
    const before = await written(b.tenantId);
    // Strings of at most 100 characters reach the registry check: anything it does not know.
    for (const pack of [
      'a'.repeat(41),
      '../default',
      'default/../compact-dark-topbar',
      'DEFAULT',
      'Compact-Dark-Topbar',
      ' default',
      'default\u0000',
      '__proto__',
      'constructor',
      'toString',
      '<style>body{}</style>',
    ]) {
      const r = await answer<{ code: string; data: unknown }>(
        as.call('design.settingsSet', { pack }),
      );
      expect(r.status, pack).toBe(422);
      expect(r.data, pack).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'pack', code: 'unknown_pack' }] },
      });
    }
    // Anything else is refused by the input schema: a pack body, a list, a number, a long text.
    for (const pack of [
      { key: 'default', tokens: { primary: 'red' } },
      ['default'],
      1,
      true,
      'a'.repeat(101),
    ]) {
      const r = await answer(as.call('design.settingsSet', { pack }));
      expect(r.status, JSON.stringify(pack)).toBe(400);
    }
    expect(await written(b.tenantId)).toEqual(before);
  });
});

describe("tenant A and tenant B's choices", () => {
  it("a session of A gets nothing on B's host, and A's writes never reach B's row", async () => {
    await withPlatformDesignPack(null, async () => {
      // B chooses its own pack.
      const bSet = await answer(
        testApp().as(b.members.admin.session, b.host).call('design.settingsSet', { pack: PACK }),
      );
      expect(bSet.status).toBe(200);
      const bBefore = await written(b.tenantId);

      // A's admin cookie on B's host: no answer, no write.
      const cross = testApp().as(a.members.admin.session, b.host);
      for (const [path, input] of [
        ['design.settingsGet', undefined],
        ['design.settingsSet', { pack: 'default' }],
        ['design.settingsSet', { pack: null }],
      ] as const) {
        const r = await answer<Record<string, unknown>>(cross.call(path, input));
        expect(r.status, path).toBe(401);
        expect(r.data, path).not.toHaveProperty('pack');
      }

      // A's own set and get on A's host: A's row only; B keeps its pack.
      const asA = testApp().as(a.members.admin.session, a.host);
      expect((await answer(asA.call('design.settingsSet', { pack: 'default' }))).status).toBe(200);
      const aGet = await answer<{ pack: string | null; effective: string }>(
        asA.call('design.settingsGet'),
      );
      expect(aGet.data).toMatchObject({ pack: 'default', effective: 'default' });
      expect(await written(b.tenantId)).toEqual(bBefore);
      const bGet = await answer<{ pack: string | null; effective: string }>(
        testApp().as(b.members.admin.session, b.host).call('design.settingsGet'),
      );
      expect(bGet.data).toMatchObject({ pack: PACK, effective: PACK });
    });
    // The audit rows of A name A's members only, never an id of B.
    const audits = (await written(a.tenantId)).audits as { actor_user_id: string }[];
    expect(audits.map((r) => r.actor_user_id)).not.toContain(b.members.admin.userId);
  });
});

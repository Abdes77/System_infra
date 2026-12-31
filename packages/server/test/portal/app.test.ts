// The portal API skeleton (T20AS04, docs/design/part-20.md 2.2, 2.8, 4.2): `createPortalApp`
// through `portalApp()`. The request id is always the portal's own; every answer carries
// `x-robots-tag` and `cache-control`; the shared refusals (origin, body size, old build, unfit
// `PORTAL_DOMAIN`); `/api/health` on any host; the state gate (unknown host, closed tenant, feature
// off, settings missing or off: 404 and no usage; `shut`: 402 but bootstrap); bootstrap and logo;
// the settings cache and its drop across apps; no member route on a portal host; and the bundle
// of `@erp/server/portal` holds nothing of the sign-in library or the member path.
// The feature `portal` is switched on by `platform.tenant_overrides.features`, settings rows are
// inserted directly. Tenants of this file only.
import { fileURLToPath } from 'node:url';
import { getTenantDb, type UsageItem } from '@erp/db';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { dropPortalSettings, portalSettingsReader } from '../../src/portal/state.ts';
import { portalApp, withPlatformDesignPack } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const DAY = 86_400_000;
const actor = { userId: null, staffId: null, requestId: 'portal-app-test' };
/** A PNG signature and a few bytes: what the logo route answers. */
const LOGO = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Switches the feature `portal` (or another one) on or off for a tenant by override. */
async function portalFeature(tenantId: string, on: boolean, key = 'portal'): Promise<void> {
  await platformSql('insert into platform.features (key) values ($1) on conflict do nothing', [
    key,
  ]);
  await platformSql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb`,
    [tenantId, JSON.stringify({ [key]: on })],
  );
}

interface SettingsInput {
  enabled: boolean;
  title?: Record<string, string> | null;
  rememberDays?: number | null;
}

/** Writes the tenant's `portal_settings` row directly, as the migrator. */
async function writeSettings(t: TestTenant, s: SettingsInput): Promise<void> {
  await withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into tenant.portal_settings (tenant_id, enabled, title, remember_days)
         values ($1::uuid, $2, $3::jsonb, $4)
         on conflict (tenant_id) do update
           set enabled = excluded.enabled, title = excluded.title,
               remember_days = excluded.remember_days, version = portal_settings.version + 1`,
        [
          t.tenantId,
          s.enabled,
          s.title == null ? null : JSON.stringify(s.title),
          s.rememberDays === undefined ? 30 : s.rememberDays,
        ],
      );
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** Stores the tenant's own design pack and fixed mode, as Settings, Design does. */
async function chooseDesign(t: TestTenant, pack: string, mode: 'light' | 'dark'): Promise<void> {
  await withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      'insert into tenant.design_settings (tenant_id, pack, mode) values ($1::uuid, $2, $3)',
      [t.tenantId, pack, mode],
    );
    await c.query('commit');
  });
}

const tenants: TestTenant[] = [];
async function tenant(opts: { status?: 'active' | 'closed' } = {}): Promise<TestTenant> {
  const t = await createTestTenant(opts);
  tenants.push(t);
  return t;
}

let on: TestTenant;
let plain: TestTenant;
let shut: TestTenant;
let noFeature: TestTenant;
let disabled: TestTenant;
let noRow: TestTenant;
let closed: TestTenant;
let cached: TestTenant;
let racing: TestTenant;

beforeAll(async () => {
  [on, plain, shut, noFeature, disabled, noRow, closed, cached, racing] = await Promise.all([
    tenant(),
    tenant(),
    tenant(),
    tenant(),
    tenant(),
    tenant(),
    tenant({ status: 'closed' }),
    tenant(),
    tenant(),
  ]);
  for (const t of [on, plain, shut, disabled, noRow, closed, cached]) {
    await portalFeature(t.tenantId, true);
  }
  await portalFeature(noFeature.tenantId, false);
  await writeSettings(on, { enabled: true, title: { en: 'Help centre' }, rememberDays: 30 });
  await writeSettings(plain, { enabled: true, title: null, rememberDays: null });
  await writeSettings(shut, { enabled: true });
  await writeSettings(noFeature, { enabled: true });
  await writeSettings(disabled, { enabled: false });
  await writeSettings(closed, { enabled: true });
  await writeSettings(cached, { enabled: true, title: { en: 'Old' } });
  await writeSettings(racing, { enabled: true, title: { en: 'Old' } });
  const logoFileId = await storeFile(getTenantDb(on.tenantId), actor, {
    kind: 'logo',
    contentType: 'image/png',
    bytes: LOGO,
  });
  await platformSql('update platform.tenants set branding = $2::jsonb where id = $1', [
    on.tenantId,
    JSON.stringify({ logoFileId, colors: { primary: '#123456' } }),
  ]);
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, $2, now())
     on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
    [shut.tenantId, new Date(Date.now() - 31 * DAY)],
  );
});

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

const hostOf = (t: TestTenant): string => `${t.subdomain}.${portalDomain()}`;

/** Every usage batch the app wrote. */
const recorded: UsageItem[] = [];
const app = portalApp({ usage: async (batch) => void recorded.push(...batch), now: () => 0 });
const usageOf = (t: TestTenant): UsageItem[] => recorded.filter((u) => u.tenantId === t.tenantId);

const get = (host: string, path: string, headers: Record<string, string> = {}) =>
  app.fetch(new Request(`https://${host}${path}`, { headers }));

const codeOf = async (res: Response): Promise<string | undefined> =>
  ((await res.json()) as { json?: { code?: string } }).json?.code;

const expectPortalHeaders = (res: Response, cacheControl = 'private, no-store'): void => {
  expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect(res.headers.get('cache-control')).toBe(cacheControl);
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-request-id')).toMatch(/^p-/);
};

describe('the shared stages', () => {
  it('ignores a sent x-request-id and gives its own p- id', async () => {
    const sent = 'client-chosen-id-123';
    const res = await get(hostOf(on), '/api/portal/bootstrap', { 'x-request-id': sent });
    expect(res.status).toBe(200);
    const id = res.headers.get('x-request-id');
    expect(id).toMatch(/^p-[0-9a-f-]{36}$/);
    expect(id).not.toBe(sent);
  });

  it('answers /api/health on any host, with both headers', async () => {
    for (const host of [hostOf(on), 'unknown.example', `nope.${portalDomain()}`]) {
      const res = await get(host, '/api/health');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, region: 'eu' });
      expectPortalHeaders(res);
    }
  });

  it('puts both headers on a 404 and a 402', async () => {
    const missing = await get('unknown.example', '/api/portal/bootstrap');
    expect(missing.status).toBe(404);
    expectPortalHeaders(missing);
    const locked = await get(hostOf(shut), '/api/portal/logo');
    expect(locked.status).toBe(402);
    expectPortalHeaders(locked);
  });

  it('refuses a POST from another origin with 403', async () => {
    const res = await app.fetch(
      new Request(`https://${hostOf(on)}/api/rpc/x`, {
        method: 'POST',
        headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('FORBIDDEN');
  });

  it('refuses a body over 2 MB with 413', async () => {
    const body = 'x'.repeat(2 * 1024 * 1024 + 1);
    const res = await app.fetch(
      new Request(`https://${hostOf(on)}/api/rpc/x`, {
        method: 'POST',
        headers: {
          origin: `https://${hostOf(on)}`,
          'content-type': 'application/json',
          'content-length': String(body.length),
        },
        body,
      }),
    );
    expect(res.status).toBe(413);
  });

  it('refuses an old x-build-id', async () => {
    vi.stubEnv('MIN_CLIENT_BUILD', '20261201T000000Z-aaaaaaa');
    const res = await get(hostOf(on), '/api/portal/bootstrap', {
      'x-build-id': '20250101T000000Z-bbbbbbb',
    });
    expect(res.status).toBe(409);
    expect(await codeOf(res)).toBe('REFRESH_REQUIRED');
  });

  it('answers 503 portal-domain-invalid on every route for an unfit production PORTAL_DOMAIN', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('DEPLOY_MODE', '');
    vi.stubEnv('HOSTING_API_TOKEN', '');
    vi.stubEnv('APP_DOMAIN', 'erp.example');
    vi.stubEnv('TENANT_DOMAIN', 'ws.example');
    vi.stubEnv('PORTAL_DOMAIN', 'erp.example');
    for (const path of ['/api/health', '/api/portal/bootstrap', '/api/rpc/x']) {
      const res = await get('acme.portal.ws.example', path);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: 'portal-domain-invalid' });
      expectPortalHeaders(res);
    }
  });
});

describe('the state gate', () => {
  it('answers 404 on bootstrap, logo and rpc for an unknown host, a closed tenant, the feature off, no settings or disabled settings, and records no usage', async () => {
    const cases: [string, TestTenant | null][] = [
      [`unknown-label.${portalDomain()}`, null],
      [hostOf(closed), closed],
      [hostOf(noFeature), noFeature],
      [hostOf(noRow), noRow],
      [hostOf(disabled), disabled],
    ];
    for (const [host, t] of cases) {
      for (const path of ['/api/portal/bootstrap', '/api/portal/logo']) {
        const res = await get(host, path);
        expect(res.status, `${host}${path}`).toBe(404);
        expect(await codeOf(res)).toBe('NOT_FOUND');
      }
      const rpc = await app.as(null, host).call('x');
      expect(rpc.status, `${host} rpc`).toBe(404);
      if (t) expect(usageOf(t)).toEqual([]);
    }
  });

  it('shut: 402 TENANT_LOCKED on logo and rpc, bootstrap says locked', async () => {
    const logo = await get(hostOf(shut), '/api/portal/logo');
    expect(logo.status).toBe(402);
    expect(await codeOf(logo)).toBe('TENANT_LOCKED');
    const rpc = await app.as(null, hostOf(shut)).call('portal.me');
    expect(rpc.status).toBe(402);
    expect((rpc.data as { code: string }).code).toBe('TENANT_LOCKED');
    const res = await get(hostOf(shut), '/api/portal/bootstrap');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { locked: boolean }).locked).toBe(true);
  });

  it('a member route is not found on a portal host', async () => {
    const client = app.as(null, hostOf(on));
    expect((await client.get('/api/auth/get-session')).status).toBe(404);
    expect((await client.post('/api/auth/sign-in/email-otp', {})).status).toBe(404);
    expect((await client.call('records.list', { typeId: 'x' })).status).toBe(404);
    expect((await client.call('me.get')).status).toBe(404);
    expect((await client.call('x')).status).toBe(404);
  });
});

describe('bootstrap and logo', () => {
  it('bootstrap gives the name, title, logo address, colours, design, remember and locked, no-cache', async () => {
    const before = usageOf(on).length;
    const [res, other] = await withPlatformDesignPack('vanyre', async () => [
      await get(hostOf(on), '/api/portal/bootstrap'),
      await get(hostOf(plain), '/api/portal/bootstrap'),
    ]);
    expect(res.status).toBe(200);
    expectPortalHeaders(res, 'no-cache');
    expect(await res.json()).toEqual({
      name: `Test ${on.subdomain}`,
      title: { en: 'Help centre' },
      logoUrl: '/api/portal/logo',
      colors: { primary: '#123456' },
      design: 'vanyre',
      mode: null,
      remember: true,
      locked: false,
    });
    // A request the gate let through is counted.
    expect(usageOf(on).length).toBeGreaterThan(before);

    expect(await other.json()).toEqual({
      name: `Test ${plain.subdomain}`,
      title: null,
      logoUrl: null,
      colors: {},
      design: 'vanyre',
      mode: null,
      remember: false,
      locked: false,
    });
  });

  it("bootstrap gives the company's own design and mode with `design.packs`, else the platform's", async () => {
    const [chosen, without, unchosen] = await Promise.all([tenant(), tenant(), tenant()]);
    for (const t of [chosen, without, unchosen]) {
      await portalFeature(t.tenantId, true);
      await writeSettings(t, { enabled: true });
    }
    await portalFeature(chosen.tenantId, true, 'design.packs');
    await portalFeature(unchosen.tenantId, true, 'design.packs');
    await chooseDesign(chosen, 'compact-dark-topbar', 'light');
    await chooseDesign(without, 'compact-dark-topbar', 'dark');
    const look = async (t: TestTenant) => {
      const res = await get(hostOf(t), '/api/portal/bootstrap');
      expect(res.status).toBe(200);
      const { design, mode } = (await res.json()) as { design: unknown; mode: unknown };
      return { design, mode };
    };
    await withPlatformDesignPack('vanyre', async () => {
      expect(await look(chosen)).toEqual({ design: 'compact-dark-topbar', mode: 'light' });
      expect(await look(without)).toEqual({ design: 'vanyre', mode: null });
      expect(await look(unchosen)).toEqual({ design: 'vanyre', mode: null });
    });
  });

  it('logo answers the stored bytes, and 404 without a logo', async () => {
    const res = await get(hostOf(on), '/api/portal/logo');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(LOGO);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const none = await get(hostOf(plain), '/api/portal/logo');
    expect(none.status).toBe(404);
  });
});

describe('the settings cache', () => {
  it('keeps the old row within 30 s and drops it at once in every app', async () => {
    let clock = 1_000;
    const now = () => clock;
    const apps = [
      portalApp({ now, usage: async () => {} }),
      portalApp({ now, usage: async () => {} }),
    ];
    const titleIn = async (a: (typeof apps)[number]): Promise<unknown> => {
      const res = await a.as(null, hostOf(cached)).get('/api/portal/bootstrap');
      return res.status === 200 ? ((await res.json()) as { title: unknown }).title : res.status;
    };
    for (const a of apps) expect(await titleIn(a)).toEqual({ en: 'Old' });
    await writeSettings(cached, { enabled: true, title: { en: 'New' } });
    clock += 29_000;
    for (const a of apps) expect(await titleIn(a)).toEqual({ en: 'Old' });
    dropPortalSettings(cached.tenantId);
    for (const a of apps) expect(await titleIn(a)).toEqual({ en: 'New' });
    await writeSettings(cached, { enabled: false, title: { en: 'New' } });
    clock += 31_000;
    for (const a of apps) expect(await titleIn(a)).toBe(404);
  });
});

describe('the settings cache and a drop during a read', () => {
  it('does not keep a row whose read a drop overtook', async () => {
    const reader = portalSettingsReader(() => 1_000);
    const pending = reader.get(racing.tenantId);
    dropPortalSettings(racing.tenantId);
    expect((await pending)?.title).toEqual({ en: 'Old' });
    await writeSettings(racing, { enabled: true, title: { en: 'New' } });
    expect((await reader.get(racing.tenantId))?.title).toEqual({ en: 'New' });
  });
});

describe('the bundle of @erp/server/portal', () => {
  it('holds no file of better-auth, auth/, billing/ or procedures/', async () => {
    const result = await build({
      entryPoints: [fileURLToPath(new URL('../../src/portal/index.ts', import.meta.url))],
      bundle: true,
      write: false,
      metafile: true,
      outdir: 'out',
      platform: 'node',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs).map((f) => f.replaceAll('\\', '/'));
    expect(inputs.some((f) => f.includes('/portal/app.ts'))).toBe(true);
    const offending = inputs.filter(
      (f) => /better-auth/.test(f) || /packages\/server\/src\/(auth|billing|procedures)\//.test(f),
    );
    expect(offending).toEqual([]);
  });
});

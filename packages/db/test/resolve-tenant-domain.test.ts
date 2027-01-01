// `resolveTenant` with two domains (item 1.11, docs/design/part-01.md sections 2.8 and 5, row
// 1.11; tenancy.md §4.2): a workspace is exactly one label directly under `TENANT_DOMAIN`, not a
// reserved name or a look-alike; when the two domains differ nothing at or under `APP_DOMAIN`
// resolves unless it is under `TENANT_DOMAIN`; a preview tenant becomes
// `<name>.<TENANT_DOMAIN>`; custom domains resolve as before. Host parsing: ports, case, a
// trailing dot, extra labels. `TENANT_DOMAIN` unset equals `APP_DOMAIN`, in every environment.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../src/contract.ts';
import { RESERVED_SUBDOMAINS, resolveTenant } from '../src/index.ts';
import { closeConnections, createTestTenant, withConn } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const suffix = Math.random().toString(36).slice(2, 8);
const APP = `erp-${suffix}.test`;
const WS = `ws-${suffix}.test`;
/** A tenant domain nested under the app domain, as the local stack has it (`ws.localhost`). */
const NESTED = `ws.${APP}`;

const ROWS = `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
  select h, $2::uuid, $3, 'active', now() from unnest($1::text[]) h on conflict (hostname) do nothing`;

const added: string[] = [];
/** One statement on one connection: a connection for each reserved name ran past the hook's 10 s. */
async function addRows(hostnames: string[], tenantId: string, kind = 'subdomain'): Promise<void> {
  added.push(...hostnames);
  await withConn('migrator', 'platform', (c) => c.query(ROWS, [hostnames, tenantId, kind]));
}
const addRow = (hostname: string, tenantId: string, kind?: string) =>
  addRows([hostname], tenantId, kind);

/** Look-alikes and names with a reserved hyphen part (the rule of T01AS06). */
const LOOK_ALIKES = ['adm1n', '4pp', 'supp0rt', 'w-w-w', 'my-admin', 'login-acme', 'st4ff'];

describe('resolveTenant with TENANT_DOMAIN', () => {
  let acme: TestTenant;
  let other: TestTenant;
  const sub = () => acme.subdomain;

  beforeAll(async () => {
    vi.stubEnv('APP_DOMAIN', APP);
    vi.stubEnv('TENANT_DOMAIN', WS);
    acme = await createTestTenant();
    other = await createTestTenant();
    vi.unstubAllEnvs();
    expect(acme.host).toBe(`${acme.subdomain}.${WS}`);
    // Rows that must not help when the domains differ: the address under APP_DOMAIN (as it was
    // before TENANT_DOMAIN was set), one under the nested domain, two labels, and a row for every
    // reserved name and look-alike under TENANT_DOMAIN.
    await addRow(`${sub()}.${APP}`, acme.tenantId);
    await addRow(`${sub()}.${NESTED}`, acme.tenantId);
    await addRow(`x.${sub()}.${WS}`, acme.tenantId);
    await addRow(`app.${WS}`, acme.tenantId);
    await addRow(`app.${APP}`, acme.tenantId);
    await addRow(APP, acme.tenantId, 'custom');
    await addRow(WS, acme.tenantId, 'custom');
    await addRow(`shop-${suffix}.example`, acme.tenantId, 'custom');
    await addRows(
      [...RESERVED_SUBDOMAINS, ...LOOK_ALIKES].map((name) => `${name}.${WS}`),
      acme.tenantId,
    );
  });
  afterAll(async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.tenant_domains where hostname = any($1::text[])', [added]),
    );
  });
  afterEach(() => vi.unstubAllEnvs());

  const env = (app: string | undefined, tenant: string | undefined, appEnv = 'test') => {
    vi.stubEnv('APP_DOMAIN', app);
    vi.stubEnv('TENANT_DOMAIN', tenant);
    vi.stubEnv('APP_ENV', appEnv);
  };
  const idOf = async (host: string, preview?: string) =>
    (await resolveTenant(host, preview ? { previewTenant: preview } : undefined))?.tenantId ?? null;

  it('a workspace resolves under TENANT_DOMAIN, with ports, case and a trailing dot', async () => {
    for (const appEnv of ['test', 'production']) {
      env(APP, WS, appEnv);
      for (const host of [
        `${sub()}.${WS}`,
        `${sub().toUpperCase()}.${WS.toUpperCase()}`,
        `${sub()}.${WS}:8443`,
        `${sub()}.${WS}.`,
        `${sub()}.${WS}.:443`,
        `  ${sub()}.${WS}  `,
      ]) {
        expect(await idOf(host), `${host} (${appEnv})`).toBe(acme.tenantId);
      }
    }
  });

  it('<name>.<APP_DOMAIN> does not resolve when the domains differ', async () => {
    for (const appEnv of ['test', 'production']) {
      env(`${APP}:3000`, `${WS}:3000`, appEnv);
      for (const host of [
        `${sub()}.${APP}`,
        `${sub()}.${APP}:3000`,
        `${sub().toUpperCase()}.${APP}.`,
      ]) {
        expect(await idOf(host), host).toBeNull();
      }
    }
    // Control: with TENANT_DOMAIN unset the same row resolves (the two domains are equal).
    env(APP, undefined, 'production');
    expect(await idOf(`${sub()}.${APP}`)).toBe(acme.tenantId);
    expect(await idOf(`${sub()}.${WS}`)).toBe(acme.tenantId); // a custom-looking name, its row
  });

  it('nothing at or under APP_DOMAIN resolves unless it is under TENANT_DOMAIN (nested domains)', async () => {
    env(APP, NESTED);
    expect(await idOf(`${sub()}.${NESTED}`)).toBe(acme.tenantId);
    for (const host of [`${sub()}.${APP}`, `app.${APP}`, APP, NESTED, `app.${NESTED}`]) {
      expect(await idOf(host), host).toBeNull();
    }
  });

  it('app.<TENANT_DOMAIN>, the domains themselves, reserved names and look-alikes never resolve', async () => {
    env(APP, WS);
    const hosts = [
      `app.${WS}`,
      `APP.${WS}:443`,
      `app.${APP}`,
      WS,
      APP,
      ...RESERVED_SUBDOMAINS.map((n) => `${n}.${WS}`),
      ...LOOK_ALIKES.map((n) => `${n}.${WS}`),
    ];
    for (const host of hosts) expect(await idOf(host), host).toBeNull();
  });

  it('a workspace host is exactly one label: extra labels do not resolve', async () => {
    env(APP, WS);
    for (const host of [`x.${sub()}.${WS}`, `${sub()}.${sub()}.${WS}`, `.${WS}`]) {
      expect(await idOf(host), host).toBeNull();
    }
  });

  it('a preview tenant becomes <name>.<TENANT_DOMAIN>', async () => {
    env(APP, WS, 'preview');
    expect(await idOf('branch-7.preview.example', acme.subdomain)).toBe(acme.tenantId);
    expect(await idOf(`${other.subdomain}.${WS}`, acme.subdomain.toUpperCase())).toBe(
      acme.tenantId,
    );
    expect(await idOf('branch-7.preview.example', 'app')).toBeNull();
    expect(await idOf('branch-7.preview.example', `x.${acme.subdomain}`)).toBeNull();
    // In production the parameter is ignored.
    env(APP, WS, 'production');
    expect(await idOf(`${other.subdomain}.${WS}`, acme.subdomain)).toBe(other.tenantId);
  });

  it('a custom domain resolves as before, whatever the two domains', async () => {
    for (const [app, tenant] of [
      [APP, WS],
      [APP, undefined],
      [APP, NESTED],
    ] as const) {
      env(app, tenant, 'production');
      expect(await idOf(`SHOP-${suffix}.example.`), `${app} ${tenant}`).toBe(acme.tenantId);
    }
  });
});

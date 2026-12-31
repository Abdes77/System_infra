// Production refusal of the client API (item 1.11, docs/design/part-01.md section 2.8): with
// `APP_ENV=production` (or `VERCEL_ENV=production`) and `TENANT_DOMAIN` missing, equal to
// `APP_DOMAIN`, or one under the other, or either of the two missing or not a hostname, the API
// serves nothing: every route answers 503 and `/api/health` gives the reason
// `tenant-domain-invalid`. Outside production the same settings pass, and a valid production
// setting serves. The settings are read per request, so one app is enough.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { domainSettingsProblem, tenantDomain } from '../../src/domain.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

const app = createApp();
const settings = (appDomain: string | undefined, tenant: string | undefined, appEnv: string) => {
  vi.stubEnv('APP_DOMAIN', appDomain);
  vi.stubEnv('TENANT_DOMAIN', tenant);
  vi.stubEnv('APP_ENV', appEnv);
};

/** [case, APP_DOMAIN, TENANT_DOMAIN]: each unfit for production. */
const BAD: [string, string, string | undefined][] = [
  ['missing', 'example.com', undefined],
  ['blank', 'example.com', '   '],
  ['equal', 'example.com', 'example.com'],
  ['equal up to case, port and a trailing dot', 'example.com:443', 'Example.COM.:8443'],
  ['nested under APP_DOMAIN', 'example.com', 'ws.example.com'],
  ['APP_DOMAIN nested under it', 'app.example-ws.com', 'example-ws.com'],
  ['the local stack setting', 'localhost:3000', 'ws.localhost:3000'],
];

const PATHS = [
  ['GET', '/api/health'],
  ['GET', '/api/build'],
  ['POST', '/api/rpc/branding/get'],
  ['POST', '/api/rpc/me/get'],
  ['GET', '/api/auth/get-session'],
  ['GET', '/api/handoff/redeem?token=x'],
  ['GET', '/api/nowhere'],
  ['GET', '/elsewhere'],
] as const;

const request = (host: string, method: string, path: string) =>
  new Request(`https://${host}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });

describe('the client API with unfit domain settings in production', () => {
  it.each(BAD)('%s: every route answers 503 with the reason', async (_case, appDomain, tenant) => {
    settings(appDomain, tenant, 'production');
    expect(domainSettingsProblem()).not.toBeNull();
    const host = `app.${appDomain.replace(/:\d+$/, '')}`;
    for (const [method, path] of PATHS) {
      for (const on of [host, `acme.${tenant?.trim() || appDomain}`.replace(/:\d+/, '')]) {
        const res = await app.fetch(request(on, method, path));
        expect(res.status, `${method} ${on}${path}`).toBe(503);
        expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
      }
    }
  });

  it.each(BAD)('%s: outside production the setting passes', async (_case, appDomain, tenant) => {
    for (const appEnv of ['development', 'test', 'preview', '']) {
      settings(appDomain, tenant, appEnv);
      expect(domainSettingsProblem(), appEnv).toBeNull();
      const res = await app.fetch(request(`app.${appDomain}`, 'GET', '/api/health'));
      expect(res.status, appEnv).not.toBe(503);
    }
  });

  // A value no request hostname can equal or lie under passes the three comparisons above, and
  // would switch off "nothing at or under APP_DOMAIN resolves" without a sign: refused as well.
  /** [case, APP_DOMAIN, TENANT_DOMAIN]: one of the two is missing or is not a hostname. */
  const MALFORMED: [string, string | undefined, string][] = [
    ['APP_DOMAIN missing', undefined, 'example-workspaces.com'],
    ['APP_DOMAIN blank', '  ', 'example-workspaces.com'],
    ['APP_DOMAIN with a scheme', 'https://example.com', 'example-workspaces.com'],
    ['APP_DOMAIN with a path', 'example.com/', 'example-workspaces.com'],
    ['APP_DOMAIN with a leading dot', '.example.com', 'example-workspaces.com'],
    ['APP_DOMAIN with two trailing dots', 'example.com..', 'example-workspaces.com'],
    ['APP_DOMAIN with two ports', 'example.com:3000:3000', 'example-workspaces.com'],
    ['APP_DOMAIN with a space inside', 'example .com', 'example-workspaces.com'],
    ['TENANT_DOMAIN with a scheme', 'example.com', 'https://example-workspaces.com'],
    ['TENANT_DOMAIN with a wildcard', 'example.com', '*.example-workspaces.com'],
    ['TENANT_DOMAIN with a leading dot', 'example.com', '.example-workspaces.com'],
    ['TENANT_DOMAIN with an underscore', 'example.com', 'example_workspaces.com'],
  ];

  it.each(MALFORMED)(
    '%s: every route answers 503 with the reason',
    async (_case, appDomain, tenant) => {
      settings(appDomain, tenant, 'production');
      expect(domainSettingsProblem()).toMatch(/is not set|is not a hostname/);
      for (const [method, path] of PATHS) {
        for (const on of ['app.example.com', 'acme.example-workspaces.com', 'acme.example.com']) {
          const res = await app.fetch(request(on, method, path));
          expect(res.status, `${method} ${on}${path}`).toBe(503);
          expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
        }
      }
      // Outside production the same setting passes.
      settings(appDomain, tenant, 'test');
      expect(domainSettingsProblem()).toBeNull();
    },
  );

  it('hostnames with ports, capitals, a trailing dot, hyphens and digits are fit', () => {
    for (const [appDomain, tenant] of [
      ['Example.COM.:443', 'example-workspaces.com:8443'],
      ['erp.example.co.uk', 'xn--bcher-kva.example'],
      ['a1.example', '1a-b.example.'],
    ]) {
      settings(appDomain, tenant, 'production');
      expect(domainSettingsProblem(), `${appDomain} ${tenant}`).toBeNull();
    }
  });

  // The host's own word for its production deployment counts like APP_ENV (as F-15 reads it for
  // the preview tenant): a missing or mistyped APP_ENV there does not switch the refusal off.
  it.each(BAD)(
    '%s: refused on a production deployment of the host whatever APP_ENV says',
    async (_case, appDomain, tenant) => {
      for (const appEnv of ['', 'prod', 'preview', 'development']) {
        settings(appDomain, tenant, appEnv);
        vi.stubEnv('VERCEL_ENV', ' Production ');
        expect(domainSettingsProblem(), appEnv).not.toBeNull();
        for (const [method, path] of PATHS) {
          const res = await app.fetch(
            request(`app.${appDomain.replace(/:\d+$/, '')}`, method, path),
          );
          expect(res.status, `${appEnv} ${method} ${path}`).toBe(503);
          expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
        }
        // A preview deployment of the host is not production.
        vi.stubEnv('VERCEL_ENV', 'preview');
        expect(domainSettingsProblem(), appEnv).toBeNull();
      }
    },
  );

  it('a valid setting serves on a production deployment of the host', async () => {
    settings('example.com', 'example-workspaces.com', '');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(domainSettingsProblem()).toBeNull();
    const health = await app.fetch(request('app.example.com', 'GET', '/api/health'));
    expect(health.status).toBe(200);
  });

  it('a valid production setting serves; production counts whatever its case and spaces', async () => {
    settings('example.com', 'example-workspaces.com', ' Production ');
    expect(domainSettingsProblem()).toBeNull();
    const health = await app.fetch(request('app.example.com', 'GET', '/api/health'));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, region: 'eu' });
    settings('example.com', 'example.com', ' Production ');
    expect(domainSettingsProblem()).toMatch(/equals/);
  });

  it('tenantDomain(): TENANT_DOMAIN trimmed, lower case, without port; else APP_DOMAIN in every environment', () => {
    settings(' Example.com:3000 ', ' WS.Example.NET:3000 ', 'production');
    expect(tenantDomain()).toBe('ws.example.net');
    for (const appEnv of ['production', 'test', '']) {
      settings('Example.com:3000', '  ', appEnv);
      expect(tenantDomain(), appEnv).toBe('example.com');
      settings('Example.com:3000', undefined, appEnv);
      expect(tenantDomain(), appEnv).toBe('example.com');
    }
    settings(undefined, undefined, 'test');
    expect(tenantDomain('fallback.test')).toBe('fallback.test');
  });
});

// Frozen contract test: docs/contracts/tenancy.md §4.2 (R31). One function turns a hostname into
// a tenant through platform.tenant_domains; reserved names never resolve; the preview parameter
// works outside production only.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../../src/contract.ts';
import { RESERVED_SUBDOMAINS, resolveTenant } from '../../src/index.ts';
import { createTestTenant, withConn } from '../../src/testing.ts';

const DOMAIN = `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
  values ($1, $2::uuid, 'custom', $3, now())
  on conflict (hostname) do update set tenant_id = excluded.tenant_id, status = excluded.status`;

// [case, hostname, preview parameter, APP_ENV, the tenant expected]. In a hostname and in the
// preview parameter `{one}` and `{two}` stand for the subdomains of the two tenants (`{ONE}`
// upper case), `{domain}` for APP_DOMAIN; `shop` is an active and `soon` a pending custom
// domain of tenant one.
const CASES: [string, string, string, string, 'one' | 'two' | null][] = [
  ['its subdomain host', '{one}.{domain}', '', 'test', 'one'],
  ['upper case and a port', '{ONE}.{domain}:8443', '', 'test', 'one'],
  ['an active custom domain', 'shop-{one}.example.test', '', 'production', 'one'],
  ['a pending custom domain', 'soon-{one}.example.test', '', 'test', null],
  ['an unknown host', 'nobody-{one}.{domain}', '', 'test', null],
  ...RESERVED_SUBDOMAINS.map((name): (typeof CASES)[number] => [
    `${name}: reserved`,
    `${name}.{domain}`,
    '',
    'test',
    null,
  ]),
  ['the preview parameter in preview', 'branch-7.preview.example', '{two}', 'preview', 'two'],
  ['the preview parameter over a tenant host', '{one}.{domain}', '{two}', 'development', 'two'],
  ['an unknown preview tenant', '{one}.{domain}', 'nobody-{two}', 'preview', null],
  ['a reserved preview tenant', '{one}.{domain}', 'www', 'preview', null],
  ['the preview parameter in production: ignored', '{one}.{domain}', '{two}', 'production', 'one'],
  ['the same on an unknown host', 'branch-7.preview.example', '{two}', 'production', null],
  ['the preview parameter with APP_ENV unset: ignored', '{one}.{domain}', '{two}', '', 'one'],
];

describe('resolveTenant', () => {
  const tenants: Record<string, TestTenant> = {};
  const added: string[] = [];
  // Placeholders only: a subdomain that happens to contain `one` or `two` stays intact.
  const fill = (text: string): string =>
    text
      .replaceAll('{one}', one().subdomain)
      .replaceAll('{ONE}', one().subdomain.toUpperCase())
      .replaceAll('{two}', tenants.two?.subdomain ?? '')
      .replaceAll('{domain}', one().host.slice(one().subdomain.length + 1));
  const one = () => tenants.one as TestTenant;
  beforeAll(async () => {
    tenants.one = await createTestTenant();
    tenants.two = await createTestTenant();
    // Rows that must not help: a pending domain, and a domain row for every reserved name.
    const rows = [
      ['shop-{one}.example.test', 'active'],
      ['soon-{one}.example.test', 'pending'],
    ];
    rows.push(...RESERVED_SUBDOMAINS.map((name) => [`${name}.{domain}`, 'active']));
    await withConn('migrator', 'platform', async (c) => {
      for (const [hostname = '', status] of rows) {
        added.push(fill(hostname));
        await c.query(DOMAIN, [fill(hostname), one().tenantId, status]);
      }
    });
  });
  afterAll(async () => {
    const remove = 'delete from platform.tenant_domains where hostname = any($1::text[])';
    await withConn('migrator', 'platform', (c) => c.query(remove, [added]));
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(CASES)('%s (§4.2, R31)', async (_case, host, preview, env, expected) => {
    vi.stubEnv('APP_ENV', env || undefined);
    const opts = preview ? { previewTenant: fill(preview) } : undefined;
    const ref = await resolveTenant(fill(host), opts);
    expect(ref?.tenantId ?? null).toBe(expected ? tenants[expected]?.tenantId : null);
  });

  it('answers with the tenant row behind the hostname (§4.2, R30)', async () => {
    const { tenantId, databaseId, host } = tenants.two as TestTenant;
    const text = expect.any(String);
    const row = { tenantId, status: 'active', databaseId, region: text, name: text };
    expect(await resolveTenant(host)).toMatchObject({ ...row, branding: expect.any(Object) });
  });
});

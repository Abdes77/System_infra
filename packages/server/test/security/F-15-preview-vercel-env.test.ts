// F-15 (docs/security/findings.json): a Vercel production deployment never honours the preview
// tenant parameter, whatever APP_ENV says; a preview deployment still does.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedTenant, testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

afterEach(() => vi.unstubAllEnvs());

const rpc = (host: string, query = '', headers: Record<string, string> = {}): Request =>
  new Request(`https://${host}/api/rpc/branding/get${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: '{}',
  });
const nameOf = async (res: Response): Promise<string> =>
  ((await res.json()) as { json: { name: string } }).json.name;

async function twoTenants() {
  const a = await seedTenant({
    subdomain: unique('fa'),
    plan: 'standard',
    users: [`${unique('a')}@example.test`],
  });
  const b = await seedTenant({
    subdomain: unique('fb'),
    plan: 'standard',
    users: [`${unique('b')}@example.test`],
  });
  return { a, b };
}

describe('F-15: the preview tenant and VERCEL_ENV', () => {
  it('F-15: with APP_ENV=preview and VERCEL_ENV=production, __tenant on A stays on A and x-tenant on app.<domain> does not reach B', async () => {
    // A production deployment of the host serves only with two fit domains (item 1.11,
    // `domainSettingsProblem`), so both workspaces are made under a tenant domain of this test:
    // an honoured preview name would be `<b>.<TENANT_DOMAIN>`, which is B's own address.
    vi.stubEnv('TENANT_DOMAIN', `${unique('f15')}.example`);
    const { a, b } = await twoTenants();
    expect(b.host).toBe(`${b.subdomain}.${process.env.TENANT_DOMAIN}`);
    vi.stubEnv('APP_ENV', 'preview');
    vi.stubEnv('VERCEL_ENV', 'production');
    const app = testApp();
    const query = await app.fetch(rpc(a.host, `?__tenant=${b.subdomain}`));
    expect(query.status).toBe(200);
    expect(await nameOf(query)).toBe(`Test ${a.subdomain}`);
    const header = await app.fetch(rpc(a.host, '', { 'x-tenant': b.subdomain }));
    expect(await nameOf(header)).toBe(`Test ${a.subdomain}`);
    const onApp = await app.fetch(rpc(APP_HOST, '', { 'x-tenant': b.subdomain }));
    expect(onApp.status).toBe(404);
    const onAppQuery = await app.fetch(rpc(APP_HOST, `?__tenant=${b.subdomain}`));
    expect(onAppQuery.status).toBe(404);
    // Whitespace and case do not get around it.
    vi.stubEnv('VERCEL_ENV', ' Production ');
    expect((await app.fetch(rpc(APP_HOST, `?__tenant=${b.subdomain}`))).status).toBe(404);
    // Control: on a preview deployment of the host the same request on A reaches B, so the
    // answers above are the refusal and not a name that leads nowhere.
    vi.stubEnv('VERCEL_ENV', 'preview');
    const honoured = await app.fetch(rpc(a.host, `?__tenant=${b.subdomain}`));
    expect(await nameOf(honoured)).toBe(`Test ${b.subdomain}`);
  });

  it('F-15: with VERCEL_ENV=preview the parameter is honoured as before', async () => {
    const { a, b } = await twoTenants();
    vi.stubEnv('APP_ENV', 'preview');
    vi.stubEnv('VERCEL_ENV', 'preview');
    const app = testApp();
    const onApp = await app.fetch(rpc(APP_HOST, `?__tenant=${b.subdomain}`));
    expect(onApp.status).toBe(200);
    expect(await nameOf(onApp)).toBe(`Test ${b.subdomain}`);
    const header = await app.fetch(rpc(a.host, '', { 'x-tenant': b.subdomain }));
    expect(await nameOf(header)).toBe(`Test ${b.subdomain}`);
  });
});

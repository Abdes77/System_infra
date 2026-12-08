// What the frozen platform-api contract test leaves open: the trigger on published template
// versions, the check constraint on tenants.subdomain, and createTestTenant.
import { describe, expect, it } from 'vitest';
import { createTestTenant, newTenantId, withConn } from '../../src/testing.ts';

const code = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: unknown }) => String(e.code),
  );
// The five names of the check constraint `tenants_subdomain_check` (0002), which keeps exactly
// these (docs/design/part-01.md 3.1). The long list and the look-alike rule are proven by
// packages/db/test/reserved-subdomains.test.ts.
const CHECKED_RESERVED = ['admin', 'app', 'api', 'www', 'staging'];
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

describe('platform tables', () => {
  it('a published template version cannot be changed or deleted; a draft can be published', async () => {
    const [template, key] = [newTenantId(), `tpl_${newTenantId().slice(0, 8)}`];
    await sql(`insert into platform.templates (id, key, name) values ($1::uuid, $2, 'T')`, [
      template,
      key,
    ]);
    const add = `insert into platform.template_versions (template_id, version, status, doc)
      values ($1::uuid, $2, $3, '{}')`;
    await sql(add, [template, 1, 'draft']);
    await sql(
      `update platform.template_versions set status = 'published', published_at = now()
        where template_id = $1::uuid and version = 1`,
      [template],
    );
    const change = `update platform.template_versions set doc = '{"a":1}'
      where template_id = $1::uuid and version = 1`;
    const remove = 'delete from platform.template_versions where template_id = $1::uuid';
    expect(await code(sql(change, [template]))).toBe('23001');
    expect(await code(sql(remove, [template]))).toBe('23001');
  });

  it.each([...CHECKED_RESERVED, 'Upper1', 'ab', '-lead1'])(
    'tenants.subdomain refuses %s',
    async (subdomain) => {
      expect(await code(createTestTenant({ subdomain }))).toBe('23514');
    },
  );

  it('createTestTenant registers an active domain and a closed tenant carries closed_at', async () => {
    const open = await createTestTenant();
    const closed = await createTestTenant({ status: 'closed' });
    expect(open.host).toBe(`${open.subdomain}.${process.env.APP_DOMAIN ?? 'erp.test'}`);
    expect([open.databaseId, open.target]).toEqual(['main', 'tenant']);
    const rows = await sql(
      `select t.status, t.closed_at is not null as closed, d.status as domain
         from platform.tenants t join platform.tenant_domains d on d.tenant_id = t.id
        where t.id = any($1::uuid[]) order by t.status`,
      [`{${open.tenantId},${closed.tenantId}}`],
    );
    expect(rows).toEqual([
      { status: 'active', closed: false, domain: 'active' },
      { status: 'closed', closed: true, domain: 'active' },
    ]);
  });
});

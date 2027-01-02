// The name of a deleted workspace (migration 6011; docs/THREAT_MODEL.md, row PD-10): the certificate
// of the deletion holds it, for a signup, for staff and for the making of the workspace, until staff
// give it free; a workspace deleted after that holds it again.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, SignupInput } from '../src/contract.ts';
import { PlatformApiError, platformApi } from '../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../src/testing.ts';

const DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
const made: string[] = [];
const sql = <T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
  role: DbRole = 'migrator',
) => withConn(role, 'platform', (c) => c.query<T>(text, params));
const unique = (): string => `held-${uuid().slice(-12)}`;
const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'done',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : String((e as Error).message)),
  );

/** What a finished deletion leaves of a workspace of that name. */
async function deleted(subdomain: string): Promise<void> {
  const id = uuid();
  made.push(id);
  await sql(
    `insert into platform.deletion_certificates
       (tenant_id, operation_id, name, subdomain, deleted_at, rows, files_removed, retained)
     values ($1::uuid, $2::uuid, 'Gone', $3, now(), '{}', 0, '[]')`,
    [id, uuid(), subdomain],
  );
}
/** As docs/RUNBOOK.md says it, "A deleted workspace's name". */
const free = (subdomain: string) =>
  sql(
    `update platform.deletion_certificates set name_freed_at = now()
      where subdomain = $1 and name_freed_at is null`,
    [subdomain],
  );
const signup = (subdomain: string, planKey = 'standard'): SignupInput => ({
  id: uuid(),
  email: `${subdomain}@example.test`,
  userId: uuid(),
  companyName: 'Next',
  subdomain,
  planKey,
  seats: 1,
});

// The plan of the signups: on a fresh database this file may be the first to need it.
beforeAll(async () => {
  await sql(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict (key) do nothing`,
  );
});

afterAll(async () => {
  await sql('delete from platform.deletion_certificates where tenant_id = any($1::uuid[])', [made]);
});

describe('the name of a deleted workspace', () => {
  it('a signup and staff get the answer a living workspace gives', async () => {
    const living = unique();
    await createTestTenant({ subdomain: living });
    const gone = unique();
    await deleted(gone);
    for (const name of [living, gone]) {
      // The plan is unknown as well: the name is looked at first, for both alike.
      const input = signup(name, 'no-such-plan');
      expect(await codeOf(platformApi().signup_create(input))).toBe('SUBDOMAIN_TAKEN');
      expect(await codeOf(platformApi('admin').signup_create_staff(input))).toBe('SUBDOMAIN_TAKEN');
    }
    expect(await sql('select 1 from platform.signups where subdomain = $1', [gone])).toEqual([]);
  });

  it('a signup begun before the deletion ended gets no workspace, and one made already stays', async () => {
    const name = unique();
    const first = signup(name);
    await platformApi('admin').signup_create_staff(first);
    await deleted(name);
    const make = (id: string, tenantId = uuid()) =>
      platformApi().provision_tenant(id, tenantId, uuid(), `${name}.${DOMAIN}`);
    expect(await codeOf(make(first.id))).toBe('SUBDOMAIN_TAKEN');
    expect(await sql('select 1 from platform.tenants where subdomain = $1', [name])).toEqual([]);

    await free(name);
    const tenantId = uuid();
    expect(await make(first.id, tenantId)).toBe(tenantId);
    // The same signup again, with a certificate of the name from elsewhere: its own workspace.
    await deleted(name);
    expect(await make(first.id)).toBe(tenantId);
  });

  it('a signup that waits for the name is found and removed as the runbook says', async () => {
    const name = unique();
    const waiting = signup(name);
    await platformApi('admin').signup_create_staff(waiting);
    await platformApi().funnel_track(waiting.id, null, 'signup_started');
    await deleted(name);
    const found = await sql<{ id: string }>(
      `select id, email, status, created_at from platform.signups
        where subdomain = $1 and tenant_id is null and status in ('paid', 'trial')`,
      [name],
    );
    expect(found.map((row) => row.id)).toEqual([waiting.id]);
    for (const text of [
      'delete from platform.funnel_events where signup_id = $1 and tenant_id is null',
      'delete from platform.signups where id = $1 and tenant_id is null',
    ]) {
      await sql(text, [waiting.id]);
    }
    await free(name);
    expect(
      await codeOf(platformApi().provision_tenant(waiting.id, uuid(), uuid(), `${name}.${DOMAIN}`)),
    ).toBe('SIGNUP_NOT_FOUND');
    expect(await codeOf(platformApi().signup_create(signup(name)))).toBe('done');
  });

  it('given free it is free for anybody, until a later workspace of that name is deleted', async () => {
    const name = unique();
    await deleted(name);
    await deleted(name);
    await free(name);
    expect(await codeOf(platformApi().signup_create(signup(name)))).toBe('done');
    await deleted(name);
    expect(await codeOf(platformApi().signup_create(signup(name)))).toBe('SUBDOMAIN_TAKEN');
    // Of another name nothing is said.
    expect(await codeOf(platformApi().signup_create(signup(`${name}-2`)))).toBe('done');
  });

  it('no role of a server may ask for the names, and the client reads no certificate', async () => {
    for (const role of ['client', 'admin'] as const) {
      await expect(sql(`select platform.subdomain_held('x')`, [], role)).rejects.toMatchObject({
        code: '42501',
      });
    }
    await expect(
      sql('select name_freed_at from platform.deletion_certificates', [], 'client'),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

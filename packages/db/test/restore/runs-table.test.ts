// The run table of a tenant restore (docs/design/part-38.md §3.1; platform migration 3800):
// what each app role holds on it (erp_admin exactly SELECT, INSERT, UPDATE and DELETE, the last
// through the default privileges, which `deleteTenant` needs; nothing for erp_client or
// erp_dispatch), its four checks and the one open run per tenant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { createTestTenant, withConn } from '../../src/testing.ts';

const PRIVILEGES = `
  select r::text as role, string_agg(v, ',' order by v) as held
    from unnest(array['erp_client', 'erp_admin', 'erp_dispatch', 'public']) r,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE',
                      'TRUNCATE', 'REFERENCES', 'TRIGGER']) v
   where has_table_privilege(r, 'platform.tenant_restore_runs', v)
   group by r order by r`;
const INSERT = `
  insert into platform.tenant_restore_runs
    (id, tenant_id, at, dry_run, preview_id, reason, requested_by, via, state)
  values ($1::uuid, $2::uuid, now() - interval '1 hour', $3::boolean, $4::uuid, $5, $6::uuid, $7,
          $8)`;

const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string }) => String(e.code),
  );

describe('platform.tenant_restore_runs', () => {
  let tenantId = '';
  const ids: string[] = [];
  const staff = newId();
  const run = (
    c: SqlRunner,
    patch: Partial<{
      dryRun: boolean;
      previewId: string | null;
      reason: string;
      via: string;
      state: string;
    }> = {},
  ): Promise<string> => {
    const id = newId();
    ids.push(id);
    return codeOf(
      c.query(INSERT, [
        id,
        tenantId,
        patch.dryRun ?? true,
        patch.previewId ?? null,
        patch.reason ?? 'a test run',
        staff,
        patch.via ?? 'api',
        patch.state ?? 'done',
      ]),
    );
  };

  beforeAll(async () => {
    tenantId = (await createTestTenant()).tenantId;
  });
  afterAll(async () => {
    await withConn('admin', 'platform', (c) =>
      c.query('delete from platform.tenant_restore_runs where id = any ($1::uuid[])', [ids]),
    );
  });

  it('grants erp_admin exactly SELECT, INSERT, UPDATE and DELETE, and no other role anything', async () => {
    const rows = await withConn('migrator', 'platform', (c) => c.query(PRIVILEGES));
    expect(rows).toEqual([{ role: 'erp_admin', held: 'DELETE,INSERT,SELECT,UPDATE' }]);
    const client = await withConn('client', 'platform', (c) =>
      codeOf(c.query('select count(*) from platform.tenant_restore_runs')),
    );
    expect(client).toBe('42501');
  });

  it('refuses a via, a state, a reason length and a real run without its dry run outside the checks', async () => {
    const codes = await withConn('admin', 'platform', async (c) => ({
      via: await run(c, { via: 'job' }),
      state: await run(c, { state: 'paused' }),
      short: await run(c, { reason: 'ab' }),
      long: await run(c, { reason: 'x'.repeat(501) }),
      real: await run(c, { dryRun: false, previewId: null }),
    }));
    expect(codes).toEqual({
      via: '23514',
      state: '23514',
      short: '23514',
      long: '23514',
      real: '23514',
    });
  });

  it('holds at most one open run per tenant; finished runs do not count', async () => {
    const codes = await withConn('admin', 'platform', async (c) => {
      const out: string[] = [];
      out.push(await run(c, { state: 'done', via: 'command' }));
      out.push(await run(c, { state: 'failed' }));
      out.push(await run(c, { state: 'cancelled', reason: 'x'.repeat(500) }));
      out.push(await run(c, { state: 'requested' }));
      out.push(await run(c, { state: 'staging' }));
      const dry = ids[0] as string;
      out.push(await run(c, { state: 'swapping', dryRun: false, previewId: dry }));
      return out;
    });
    expect(codes).toEqual(['accepted', 'accepted', 'accepted', 'accepted', '23505', '23505']);
  });
});

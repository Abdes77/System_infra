// Review of the design selection, staff side (TDSNS10, QDSN.7): the ways tried against
// `design.platformSet` that platform.test.ts does not already hold. A custom role that holds
// `design.manage` may change the default (the permission is what counts, not the role); a
// malformed, oversized or look-alike key is refused before any write; and the staff audit row of a
// change names as `previous` the pack that was stored when the change was applied, also when
// another write of the row was still open at that moment (the first write of the row included).
// Every case runs inside `withPlatformDesignPack`, which holds the shared row's lock and puts the
// row back.
import { designPackList } from '@erp/config/design';
import { withConn } from '@erp/db/testing';
import { withPlatformDesignPack } from '@erp/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearStaffRoleCache } from '../../src/staff-roles.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => withConn('migrator', 'platform', (c) => c.query<T>(text, params));

const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
/** A custom role that holds `design.manage`. */
const DESIGNER = `tdsns10-design-${suffix}`;
const OTHER = 'compact-dark-topbar';

const staff = staffApp();
let owner: StaffTestSession;
let designer: StaffTestSession;

const stored = async (): Promise<{ pack: string; updated_by: string | null } | null> => {
  const [row] = await sql<{ pack: string; updated_by: string | null }>(
    'select pack, updated_by from platform.design_settings where id',
  );
  return row ?? null;
};
const auditOf = (staffId: string) =>
  sql<{ action: string; detail: Record<string, unknown> }>(
    `select action, detail from platform.staff_audit
      where staff_id = $1 and action like 'design.%' order by at, id`,
    [staffId],
  );

beforeAll(async () => {
  await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
    DESIGNER,
    ['tenants.read', 'design.manage'],
  ]);
  owner = await signInStaff('owner');
  designer = await signInStaff(DESIGNER);
});
beforeEach(() => clearStaffRoleCache());
afterAll(async () => {
  const ids = [designer?.staffId].filter(Boolean);
  await sql(
    `delete from staff.two_factor
      where user_id = any($1::uuid[])
         or user_id in (select id from staff."user" where role_key = $2)`,
    [ids, DESIGNER],
  );
  await sql('delete from staff."user" where id = any($1::uuid[]) or role_key = $2', [
    ids,
    DESIGNER,
  ]);
  await sql('delete from staff.roles where key = $1', [DESIGNER]);
});

describe('design.platformSet, reviewed', () => {
  it('a custom role that holds design.manage changes the default, audited', async () => {
    await withPlatformDesignPack(null, async () => {
      const res = await staff.call('design.platformSet', { pack: OTHER }, designer.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({ pack: OTHER, packs: designPackList() });
      expect(await stored()).toEqual({ pack: OTHER, updated_by: designer.staffId });
      expect(await auditOf(designer.staffId)).toEqual([
        {
          action: 'design.platformSet',
          detail: expect.objectContaining({ previous: 'default' }),
        },
      ]);
    });
  });

  it('refuses a look-alike, oversized or malformed key before any write', async () => {
    await withPlatformDesignPack(OTHER, async () => {
      for (const pack of [
        'a'.repeat(41),
        '../compact-dark-topbar',
        'DEFAULT',
        '__proto__',
        'constructor',
        '<style>body{}</style>',
      ]) {
        const res = await staff.call('design.platformSet', { pack }, owner.cookie);
        expect(res.status, `${pack}: ${JSON.stringify(res.data)}`).toBe(422);
        expect(res.data).toMatchObject({
          code: 'VALIDATION',
          data: { issues: [{ path: 'pack', code: 'unknown_pack' }] },
        });
      }
      for (const pack of [
        { key: 'default', tokens: { primary: 'red' } },
        ['default'],
        null,
        7,
        'a'.repeat(101),
      ]) {
        const res = await staff.call('design.platformSet', { pack }, owner.cookie);
        expect(res.status, `${JSON.stringify(pack)}: ${JSON.stringify(res.data)}`).toBe(400);
      }
      expect(await stored()).toEqual({ pack: OTHER, updated_by: null });
      expect(await auditOf(owner.staffId)).toEqual([]);
    });
  });

  it('names as previous the pack another write stored while this one waited for it', async () => {
    await withPlatformDesignPack(null, async () => {
      // Another writer inserts the first row and keeps its transaction open; the staff change
      // starts meanwhile and must wait for it. Its audit row must name that writer's pack.
      await withConn('migrator', 'platform', async (other) => {
        await other.query('begin');
        let pending: ReturnType<typeof staff.call> | undefined;
        try {
          await other.query(
            `insert into platform.design_settings (id, pack, updated_by) values (true, $1, null)`,
            [OTHER],
          );
          const [{ xid } = { xid: '' }] = await other.query<{ xid: string }>(
            'select pg_current_xact_id()::text as xid',
          );
          pending = staff.call('design.platformSet', { pack: 'default' }, owner.cookie);
          // Wait until the staff change waits for this transaction.
          const deadline = Date.now() + 15_000;
          for (;;) {
            const [{ n } = { n: 0 }] = await other.query<{ n: number }>(
              `select count(*)::int as n from pg_catalog.pg_locks
                where locktype = 'transactionid' and transactionid::text = $1 and not granted`,
              [xid],
            );
            if (n > 0) break;
            if (Date.now() > deadline) throw new Error('the staff change never waited');
            await new Promise((r) => setTimeout(r, 25));
          }
          await other.query('commit');
        } catch (error) {
          await other.query('rollback');
          await pending?.catch(() => {});
          throw error;
        }
        const res = await pending;
        expect(res?.status, JSON.stringify(res?.data)).toBe(200);
      });
      expect(await stored()).toEqual({ pack: 'default', updated_by: owner.staffId });
      const rows = await auditOf(owner.staffId);
      expect(rows.map((r) => r.detail.previous)).toEqual([OTHER]);
    });
  }, 30_000);
});

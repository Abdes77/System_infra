// The staff side of the design selection (TDSNS09, QDSN.3, QDSN.6): `design.platformGet` answers
// every role that holds `tenants.read`; `design.platformSet` needs `design.manage` (only `owner` of
// the seeded roles), refuses a key the registry does not know and leaves one `platform.staff_audit`
// row; a tenant user's session gets no answer from the staff API; the admin host's
// `/api/design/default` answers the stored default without a session. Every case that sets or
// asserts the platform default runs inside `withPlatformDesignPack`, which holds the shared row's
// lock and puts the row back.
import { DEFAULT_DESIGN_PACK_KEY, designPackList } from '@erp/config/design';
import { withConn } from '@erp/db/testing';
import { seedTenant, signInAs, withPlatformDesignPack } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStaffRoleCache } from '../../src/staff-roles.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => withConn('migrator', 'platform', (c) => c.query<T>(text, params));

const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
/** A custom role that can open the admin app but not change the design. */
const READER = `tdsns09-read-${suffix}`;
const OTHER = 'compact-dark-topbar';

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;
let reader: StaffTestSession;
let client = { cookie: '', host: '' };

interface PlatformDesign {
  pack: string;
  packs: { key: string; nameKey: string }[];
}

const stored = async (): Promise<{ pack: string; updated_by: string | null } | null> => {
  const [row] = await sql<{ pack: string; updated_by: string | null }>(
    'select pack, updated_by from platform.design_settings where id',
  );
  return row ?? null;
};
const auditOf = (staffId: string) =>
  sql<{ action: string; target: string | null; detail: Record<string, unknown> }>(
    `select action, target, detail from platform.staff_audit
      where staff_id = $1 and action like 'design.%' order by at, id`,
    [staffId],
  );
const defaultRoute = (cookie = '') =>
  staff.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/design/default`, {
      headers: cookie ? { cookie } : {},
    }),
  );

beforeAll(async () => {
  await sql('insert into staff.roles (key, permissions) values ($1, $2::text[])', [
    READER,
    ['tenants.read'],
  ]);
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  reader = await signInStaff(READER);
  const email = `tdsns09.${suffix}@example.test`;
  const tenant = await seedTenant({
    subdomain: `dsn${suffix}`,
    plan: 'standard',
    users: [email],
  });
  const session = await signInAs(email, tenant.host);
  client = { cookie: session.cookie, host: tenant.host };
});
beforeEach(() => clearStaffRoleCache());
// The refusal case stubs the environment and silences the console; both are undone after each case.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  // The custom role's user goes first, also one a failed sign-in made but did not return.
  const ids = [reader?.staffId].filter(Boolean);
  await sql(
    `delete from staff.two_factor
      where user_id = any($1::uuid[])
         or user_id in (select id from staff."user" where role_key = $2)`,
    [ids, READER],
  );
  await sql('delete from staff."user" where id = any($1::uuid[]) or role_key = $2', [ids, READER]);
  await sql('delete from staff.roles where key = $1', [READER]);
});

describe('design.platformSet', () => {
  it('owner sets the default: the row names the staff id and one audit row names the procedure', async () => {
    await withPlatformDesignPack(null, async () => {
      const res = await staff.call('design.platformSet', { pack: OTHER }, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({ pack: OTHER, packs: designPackList() });
      expect(await stored()).toEqual({ pack: OTHER, updated_by: owner.staffId });
      const rows = await auditOf(owner.staffId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'design.platformSet',
        target: 'design:platform',
        detail: { input: { pack: OTHER }, previous: DEFAULT_DESIGN_PACK_KEY },
      });
      // The read side answers the new default and writes no audit row.
      const read = await staff.call('design.platformGet', undefined, owner.cookie);
      expect(read.status).toBe(200);
      expect((read.data as PlatformDesign).pack).toBe(OTHER);
      expect(await auditOf(owner.staffId)).toHaveLength(1);
    });
  });

  it('support and a custom role without design.manage get FORBIDDEN and change nothing', async () => {
    await withPlatformDesignPack(DEFAULT_DESIGN_PACK_KEY, async () => {
      for (const session of [support, reader]) {
        const res = await staff.call('design.platformSet', { pack: OTHER }, session.cookie);
        expect(res.status, `${session.roleKey}: ${JSON.stringify(res.data)}`).toBe(403);
        expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
        expect(await auditOf(session.staffId)).toEqual([]);
      }
      expect(await stored()).toEqual({ pack: DEFAULT_DESIGN_PACK_KEY, updated_by: null });
    });
  });

  it('a tenant user session gets no answer from the staff API', async () => {
    await withPlatformDesignPack(DEFAULT_DESIGN_PACK_KEY, async () => {
      const set = await staff.call('design.platformSet', { pack: OTHER }, client.cookie);
      expect(set.status, JSON.stringify(set.data)).toBe(401);
      expect(set.data).not.toHaveProperty('pack');
      const get = await staff.call('design.platformGet', undefined, client.cookie);
      expect(get.status, JSON.stringify(get.data)).toBe(401);
      expect(get.data).not.toHaveProperty('pack');
      expect(await stored()).toEqual({ pack: DEFAULT_DESIGN_PACK_KEY, updated_by: null });
    });
  });

  it('refuses a key the registry does not know and changes nothing', async () => {
    await withPlatformDesignPack(OTHER, async () => {
      for (const pack of ['no-such-pack', '', 'Default', '../default']) {
        const res = await staff.call('design.platformSet', { pack }, owner.cookie);
        expect(res.status, `${pack}: ${JSON.stringify(res.data)}`).toBe(422);
        expect(res.data).toMatchObject({
          code: 'VALIDATION',
          data: { issues: [{ path: 'pack', code: 'unknown_pack' }] },
        });
      }
      expect(await stored()).toEqual({ pack: OTHER, updated_by: null });
    });
  });
});

describe('design.platformGet', () => {
  it('answers every role that holds tenants.read with the default and the packs', async () => {
    await withPlatformDesignPack(OTHER, async () => {
      for (const session of [owner, support, reader]) {
        const res = await staff.call('design.platformGet', undefined, session.cookie);
        expect(res.status, `${session.roleKey}: ${JSON.stringify(res.data)}`).toBe(200);
        expect(res.data).toEqual({ pack: OTHER, packs: designPackList() });
      }
    });
  });

  it('answers default without a row and for a stored key the registry does not know', async () => {
    for (const pack of [null, 'zz-retired-pack']) {
      await withPlatformDesignPack(pack, async () => {
        const res = await staff.call('design.platformGet', undefined, support.cookie);
        expect(res.status).toBe(200);
        expect((res.data as PlatformDesign).pack).toBe(DEFAULT_DESIGN_PACK_KEY);
      });
    }
  });
});

describe('GET /api/design/default on the admin host', () => {
  it('answers the stored default without a session, never cached', async () => {
    await withPlatformDesignPack(OTHER, async () => {
      const res = await defaultRoute();
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(await res.json()).toEqual({ design: OTHER });
    });
  });

  it('answers default without a row and for a stored key the registry does not know', async () => {
    for (const pack of [null, 'zz-retired-pack']) {
      await withPlatformDesignPack(pack, async () => {
        const res = await defaultRoute();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ design: DEFAULT_DESIGN_PACK_KEY });
      });
    }
  });

  it('answers the same with a tenant user cookie: a pack key only', async () => {
    await withPlatformDesignPack(OTHER, async () => {
      const res = await defaultRoute(client.cookie);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ design: OTHER });
    });
  });

  it('passes the settings refusal of /api/health', async () => {
    vi.stubEnv('DEPLOY_MODE', 'preview');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const health = await staff.fetch(new Request(`https://${ADMIN_TEST_HOST}/api/health`));
    const res = await defaultRoute();
    expect(health.status).toBe(503);
    expect(res.status).toBe(503);
    expect(await res.json()).not.toHaveProperty('design');
  });
});

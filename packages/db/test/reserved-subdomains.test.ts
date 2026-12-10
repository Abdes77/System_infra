// Reserved subdomains (docs/contracts/tenancy.md §3, item 1.11, decision 015): the table of
// migration 0105 equals RESERVED_SUBDOMAINS; `platform.subdomain_reserved` and
// `isReservedSubdomain` agree on the same 1,000 names; signup and provisioning refuse reserved and
// look-alike names; the migration's guard refuses a tenant that holds a reserved name.
// Migration 0125 (the Fable review of T01AS06) made the look-alike rule complete: a listed name
// that holds a digit has look-alikes too (`office-365`, `4uth0`), and `1` stands for `i` as well
// as for `l` (`m1crosoft`, `10g1n`, `acme-adm1n`).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../src/contract.ts';
import {
  isReservedSubdomain,
  PlatformApiError,
  platformApi,
  RESERVED_SUBDOMAINS,
  resolveTenant,
} from '../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../src/testing.ts';

const MIGRATION = new URL('../migrations/platform/0105_launch_tenant_domain.sql', import.meta.url);
const MIGRATION_0125 = new URL(
  '../migrations/platform/0125_launch_subdomain_look_alikes.sql',
  import.meta.url,
);
const VALID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const PARTS = words(`admin login signin sso auth secure security support billing account staff
  internal status api app www mail`);
// The letter each folded digit stands for, the other way round: a look-alike of a name.
const LOOK: Record<string, string> = { o: '0', l: '1', e: '3', a: '4', s: '5', t: '7' };
const DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
const RUN = Math.random().toString(36).slice(2, 10);

function words(s: string): string[] {
  return s.trim().split(/\s+/);
}
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : String((e as Error).message)),
  );
const sqlState = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: unknown }) => String(e.code),
  );

/** A small seeded generator, so the 1,000 names are the same on every run. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    s ^= s >>> 12;
    return s / 2 ** 32;
  };
}
const next = random(20261208);
const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
const word = (min: number, max: number): string => {
  const length = min + Math.floor(next() * (max - min + 1));
  let out = 'q';
  while (out.length < length) out += pick([...'abcdefghijklmnopqrstuvwxyz0123456789']);
  return out;
};
/** Every foldable letter of a name written as its digit (`login` → `10gin`). */
const lookAlike = (name: string): string => name.replace(/[olesat]/g, (c) => LOOK[c] ?? c);
/** Every `i` of a name written as `1` (`admin` → `adm1n`). */
const oneForI = (name: string): string => name.replaceAll('i', '1');
/** A hyphen after each of the first two characters and before the last (`ns1` → `n-s-1`). */
const hyphenated = (name: string): string[] => {
  const bare = name.replaceAll('-', '');
  return [
    `${bare.slice(0, 1)}-${bare.slice(1)}`,
    `${bare.slice(0, 2)}-${bare.slice(2)}`,
    `${bare.slice(0, -1)}-${bare.slice(-1)}`,
  ];
};
/**
 * Look-alikes of the listed names and the reserved parts that the rule of 0105 let through:
 * a listed name that itself holds a digit (`office365`, `auth0`, `ns1`, `mx1`, `pop3`) written
 * with a hyphen or with further digits, and `1` written for `i`.
 */
const LOOK_ALIKES_0125 = words(`office-365 0ffice365 off1ce365 4uth0 ns-1 n51 mx-1 pop-3 p0p3
  dn51 dns-1 ma1l m411 b1lling b1ll1ng b1111ng secur1ty 1nternal m1crosoft str1pe g1thub
  l1nkedin 11nk3d1n adm1nistrator 10g1n acme-adm1n adm1n-portal acme-log1n acme-10g1n acme-ma1l
  acme-ap1 4p1-docs s1gn1n-acme`);
/**
 * Ordinary names that must stay free: a name without a digit or a hyphen is reserved only when
 * it is listed (`pope` is not `pop3`, `mall` is not `mail`), and only a name with the digit `1`
 * has its `l` read as `i` (`4pl` is not `api`, `ma-ll` is not `mail`).
 */
const NOT_LOOK_ALIKES = words(`pope nsa nse nsl mxl autho mall emall los apl acme-mall acme-4pl
  acme-apl ma-ll offlce365 adrnin studio1 team-1 acme2 q1-reports`);

/** [name, what the rule must answer, or null where the agreement alone is checked]. */
function names(): [string, boolean | null][] {
  const out = new Map<string, boolean | null>();
  const add = (name: string, expected: boolean | null) => {
    if (out.size < 1000 && !out.has(name)) out.set(name, expected);
  };
  // Hand-picked: the examples of decision 015, case, near misses and ordinary names.
  for (const name of words(`adm1n auth-login secure-login l0gin 5upport pay-pal s7a7us ADMIN
    Login WWW my-app acme-billing staff-portal x-sso-y acme-l0gin 4pi-docs`)) {
    add(name, true);
  }
  for (const name of words(`acme globex gallery northwind initech umbrella administrate loginx
    xadmin supportive apps-co applied mailbox statuses staffing billings myapi stagingx admin1
    support1`)) {
    add(name, false);
  }
  for (const name of ['', '-', 'a--b', 'adm_in', 'Ä-admin', 'İnternal', 'admin.', ' admin']) {
    add(name, null);
  }
  for (const name of LOOK_ALIKES_0125) add(name, true);
  for (const name of NOT_LOOK_ALIKES) add(name, false);
  for (const name of RESERVED_SUBDOMAINS) add(name, true);
  // A reserved part, as written and as a look-alike, at the start, the end and the middle.
  for (const part of PARTS) {
    add(`${part}-${word(4, 8)}`, true);
    add(`${word(4, 8)}-${part}`, true);
    add(`${word(3, 6)}-${part}-${word(3, 6)}`, true);
    add(`${lookAlike(part)}-${word(4, 8)}`, true);
  }
  // Every third listed name without the digits that fold, written with them (`10gin`), and
  // every fifth with a hyphen in it (`pa-ypal`).
  const plain = RESERVED_SUBDOMAINS.filter((name) => !/[013457]/.test(name));
  plain.forEach((name, i) => {
    if (i % 3 === 0 && lookAlike(name) !== name) add(lookAlike(name), true);
    if (i % 5 === 0 && name.length >= 4 && !name.includes('-')) {
      add(`${name.slice(0, 2)}-${name.slice(2)}`, true);
    }
  });
  // Ordinary names, with and without hyphens.
  while (out.size < 1000) {
    add(next() < 0.5 ? word(6, 14) : `${word(4, 8)}-${word(4, 8)}`, null);
  }
  return [...out];
}

describe('reserved subdomains (tenancy.md §3, item 1.11)', () => {
  const NAMES = names();

  it('the table equals RESERVED_SUBDOMAINS: at least 300 valid names, each with a reason', async () => {
    const list = [...RESERVED_SUBDOMAINS];
    expect(list.length).toBeGreaterThanOrEqual(300);
    expect(new Set(list).size).toBe(list.length);
    expect(list.filter((name) => !VALID.test(name))).toEqual([]);
    const rows = await sql(
      `select name, reason from platform.reserved_subdomains order by name collate "C"`,
    );
    expect(rows.map((r) => r.name)).toEqual([...list].sort());
    expect(rows.filter((r) => typeof r.reason !== 'string' || r.reason === '')).toEqual([]);
  });

  it('SQL and TypeScript agree on the same 1,000 names', async () => {
    expect(NAMES).toHaveLength(1000);
    const list = NAMES.map(([name]) => name);
    const rows = await sql(
      `select n.name, platform.subdomain_reserved(n.name) as reserved
         from jsonb_array_elements_text($1::jsonb) with ordinality n(name, i) order by n.i`,
      [JSON.stringify(list)],
    );
    const inSql = rows.map((r) => [r.name, r.reserved]);
    expect(inSql).toEqual(list.map((name) => [name, isReservedSubdomain(name)]));
    const expected = NAMES.filter(([, e]) => e !== null).map(([name, e]) => [name, e]);
    expect(expected.map(([name]) => [name, isReservedSubdomain(name as string)])).toEqual(expected);
    // Both answers occur, so the agreement is not a constant.
    const answers = inSql.map(([, reserved]) => reserved);
    expect(answers.filter(Boolean).length).toBeGreaterThan(600);
    expect(answers.filter((a) => !a).length).toBeGreaterThan(150);
  });

  it('every listed name and part is reserved as a look-alike too (0125)', async () => {
    // Each listed name with its letters as digits, with `1` for `i`, with both, and with a
    // hyphen in three places; each reserved part the same way, beside an ordinary part.
    const list = new Set<string>();
    const variants = (name: string): string[] => [
      lookAlike(name),
      oneForI(name),
      oneForI(lookAlike(name)),
      ...hyphenated(name),
      ...hyphenated(lookAlike(name)),
    ];
    for (const name of RESERVED_SUBDOMAINS) for (const v of variants(name)) list.add(v);
    for (const part of PARTS) {
      for (const v of [lookAlike(part), oneForI(part), oneForI(lookAlike(part))]) {
        list.add(`acme-${v}`);
        list.add(`${v}-acme`);
        list.add(`acme-${v}-x9`);
      }
    }
    const all = [...list];
    expect(all.length).toBeGreaterThan(2500);
    expect(all.filter((name) => !isReservedSubdomain(name))).toEqual([]);
    const rows = await sql(
      `select n.name from jsonb_array_elements_text($1::jsonb) n(name)
        where not platform.subdomain_reserved(n.name)`,
      [JSON.stringify(all)],
    );
    expect(rows.map((r) => r.name)).toEqual([]);
  });

  it('null is not reserved in SQL', async () => {
    const [row] = await sql('select platform.subdomain_reserved(null) as reserved');
    expect(row?.reserved).toBe(false);
  });

  it('the client role reaches neither the table nor the function', async () => {
    const table = sqlState(sql('select count(*) from platform.reserved_subdomains', [], 'client'));
    const fn = sqlState(sql(`select platform.subdomain_reserved('admin')`, [], 'client'));
    expect(await table).toBe('42501');
    expect(await fn).toBe('42501');
    const insert = `insert into platform.reserved_subdomains values ('x${RUN}', 'x')`;
    expect(await sqlState(sql(insert, [], 'admin'))).toBe('42501');
  });

  describe('signup and provisioning', () => {
    const REFUSED = words(`support adm1n l0gin secure-login auth-login acme-billing pay-pal
      5ecurity acme-l0gin vanyre-app office-365 4uth0 m1crosoft acme-adm1n`);
    const input = (subdomain: string) => ({
      id: uuid(),
      email: `owner-${RUN}@example.test`,
      userId: uuid(),
      companyName: `Reserved ${RUN}`,
      subdomain,
      planKey: 'testing',
      seats: 1,
    });
    beforeAll(async () => {
      // createTestTenant makes the plan `testing` when it is missing.
      await createTestTenant();
    });

    it.each(REFUSED)('signup_create and signup_create_staff refuse %s', async (subdomain) => {
      expect(await failure(platformApi('client').signup_create(input(subdomain)))).toBe(
        'RESERVED_SUBDOMAIN',
      );
      expect(await failure(platformApi('admin').signup_create_staff(input(subdomain)))).toBe(
        'RESERVED_SUBDOMAIN',
      );
    });

    it('an ordinary name is accepted', async () => {
      const made = await platformApi('client').signup_create(input(`ok${RUN}`));
      expect(made.subdomain).toBe(`ok${RUN}`);
    });

    it.each(REFUSED)('provision_tenant refuses a paid signup for %s', async (subdomain) => {
      const id = uuid();
      await sql(
        `insert into platform.signups
           (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
         values ($1::uuid, 'raw@example.test', $2::uuid, 'Raw Co', $3, 'testing', 1, 'paid', now())`,
        [id, uuid(), subdomain],
      );
      try {
        const call = platformApi('client').provision_tenant(
          id,
          uuid(),
          uuid(),
          `${subdomain}.${DOMAIN}`,
        );
        expect(await failure(call)).toBe('RESERVED_SUBDOMAIN');
      } finally {
        await sql('delete from platform.signups where id = $1::uuid', [id]);
      }
    });
  });

  it('resolveTenant answers no tenant for a reserved or look-alike label under the domain', async () => {
    const tenant = await createTestTenant();
    const hosts = [
      `secure-${RUN}.${DOMAIN}`,
      `l0gin.${DOMAIN}`,
      `x${RUN}.adm1n.${DOMAIN}`,
      `office-365.${DOMAIN}`,
      `${RUN}-adm1n.${DOMAIN}`,
    ];
    const add = `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
      values ($1, $2::uuid, 'custom', 'active', now()) on conflict (hostname) do nothing`;
    try {
      for (const host of hosts) await sql(add, [host, tenant.tenantId]);
      for (const host of hosts) expect(await resolveTenant(host)).toBeNull();
      expect((await resolveTenant(tenant.host))?.tenantId).toBe(tenant.tenantId);
    } finally {
      await sql('delete from platform.tenant_domains where hostname = any($1::text[])', [hosts]);
    }
  });

  it('the guard of 0105 raises on a tenant whose subdomain is reserved', async () => {
    const text = readFileSync(MIGRATION, 'utf8');
    const start = text.indexOf('do $guard$');
    const end = text.indexOf('$guard$;', start + 1);
    expect(start).toBeGreaterThan(0);
    const guard = text.slice(start, end + '$guard$;'.length);
    const tenant = await createTestTenant();
    const reserved = `l0gin-${RUN}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(guard);
        await c.query('update platform.tenants set subdomain = $1 where id = $2::uuid', [
          reserved,
          tenant.tenantId,
        ]);
        const refused = await c.query(guard).then(
          () => 'accepted',
          (e: Error) => e.message,
        );
        expect(refused).toContain('RESERVED_SUBDOMAIN_IN_USE');
        expect(refused).toContain(reserved);
      } finally {
        await c.query('rollback');
      }
    });
    const [row] = await sql('select subdomain from platform.tenants where id = $1::uuid', [
      tenant.tenantId,
    ]);
    expect(row?.subdomain).toBe(tenant.subdomain);
  });

  it('the guard of 0125 raises on a tenant whose subdomain the completed rule reserves', async () => {
    const text = readFileSync(MIGRATION_0125, 'utf8');
    const start = text.indexOf('do $guard$');
    const end = text.indexOf('$guard$;', start + 1);
    expect(start).toBeGreaterThan(0);
    const guard = text.slice(start, end + '$guard$;'.length);
    const tenant = await createTestTenant();
    const reserved = `${RUN}-adm1n`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query('update platform.tenants set subdomain = $1 where id = $2::uuid', [
          reserved,
          tenant.tenantId,
        ]);
        const refused = await c.query(guard).then(
          () => 'accepted',
          (e: Error) => e.message,
        );
        expect(refused).toContain('RESERVED_SUBDOMAIN_IN_USE');
        expect(refused).toContain(reserved);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('the rule is not SECURITY DEFINER, ends its search_path in pg_temp and no app role runs it', async () => {
    const [row] = await sql(
      `select p.prosecdef, p.provolatile, p.proconfig, r.rolname as owner,
              has_function_privilege('erp_client', p.oid, 'execute') as client,
              has_function_privilege('erp_admin', p.oid, 'execute') as admin,
              has_function_privilege('public', p.oid, 'execute') as public
         from pg_proc p join pg_roles r on r.oid = p.proowner
        where p.oid = 'platform.subdomain_reserved(text)'::regprocedure`,
    );
    expect(row).toEqual({
      prosecdef: false,
      provolatile: 's',
      proconfig: ['search_path=pg_catalog, platform, pg_temp'],
      owner: 'erp_migrator',
      client: false,
      admin: false,
      public: false,
    });
  });
});

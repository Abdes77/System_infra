// Sign-in by company (track T12E, docs/design/part-12.md 3.1 and 3.2, step T12ES03): the ten
// tables of tenant migration 1210 (isolation, checks, keys, the two new `signin_policy` columns)
// and the two functions of platform migration 1206 (`signin_sessions_end_method`,
// `signin_sessions_sso_required`) plus the `sso` second factor of `apply_policy` and `end_weak`.
// Fixtures are written as erp_migrator; every id comes from newId().
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/index.ts';
import { createTestTenant, purgeTenant, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

type Row = Record<string, unknown>;

const TABLES = [
  'sso_domains',
  'sso_connections',
  'sso_identities',
  'sso_link_codes',
  'sso_replay',
  'scim_tokens',
  'directory_users',
  'directory_groups',
  'directory_group_members',
  'directory_group_map',
] as const;

const RUN = newId().slice(-12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();
const array = (values: readonly string[]): string => `{${values.join(',')}}`;
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
const asClient = (text: string, params: unknown[] = []) => sql(text, params, 'client');
const migrationText = (path: string): string =>
  readFileSync(fileURLToPath(new URL(`../migrations/${path}`, import.meta.url)), 'utf8');

/** The `code` a statement of the client role is refused with, or 'accepted'. */
const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string; message?: string }) => String(e.code ?? e.message),
  );

describe('the ten tables of migration 1210', () => {
  let a: string;
  let b: string;
  beforeAll(async () => {
    a = (await createTestTenant()).tenantId;
    b = (await createTestTenant()).tenantId;
    for (const t of [a, b]) {
      for (const table of TABLES) {
        const { text, params } = insertSql(table, tenantRows[table]?.(t).row as JsonObject);
        await inTenant('client', 'tenant', t, (c) => c.query(text, params), true);
      }
    }
    return async () => {
      await purgeTenant(a);
      await purgeTenant(b);
    };
  });

  it.each(TABLES)('tenant.%s: with tenant A set, no row of B is read', async (table) => {
    const rows = await inTenant('client', 'tenant', a, (c) =>
      c.query(`select tenant_id::text as t from ${tbl(table)}`),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect([...new Set(rows.map((r) => r.t))]).toEqual([a]);
  });

  it.each(TABLES)('tenant.%s: a row of B cannot be written with A set', async (table) => {
    const row = tenantRows[table]?.(b).row as JsonObject;
    const { text, params } = insertSql(table, row);
    const code = await inTenant('client', 'tenant', a, (c) => codeOf(c.query(text, params)));
    expect(code).toBe(DENIED);
  });

  it.each(TABLES)('tenant.%s: the same primary key twice is refused', async (table) => {
    const row = tenantRows[table]?.(a).row as JsonObject;
    const { text, params } = insertSql(table, row);
    const second = await inTenant('client', 'tenant', a, async (c) => {
      await c.query(text, params);
      return codeOf(c.query(text, params));
    });
    expect(second).toBe('23505');
  });

  it('the catalog: every key starts with tenant_id, every table is protected (row-level security forced)', async () => {
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                (select a.attname::text from pg_index i
                   join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                  where i.indrelid = c.oid and i.indisprimary) as first_key
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relname = any ($1::text[]) order by 1`,
        [array(TABLES)],
      ),
    );
    expect(rows.map((r) => r.name)).toEqual([...TABLES].sort());
    for (const r of rows) {
      expect(r, String(r.name)).toEqual({
        name: r.name,
        rls: true,
        forced: true,
        first_key: 'tenant_id',
      });
    }
  });

  it('the three checks refuse bad values', async () => {
    const bad = async (table: string, patch: JsonObject): Promise<string> => {
      const row = { ...(tenantRows[table]?.(a).row as JsonObject), ...patch };
      const { text, params } = insertSql(table, row);
      return inTenant('client', 'tenant', a, (c) => codeOf(c.query(text, params)));
    };
    expect(await bad('sso_connections', { protocol: 'ldap' })).toBe('23514');
    expect(await bad('sso_connections', { status: 'deleted' })).toBe('23514');
    expect(await bad('directory_group_map', { target_kind: 'record' })).toBe('23514');
    for (const protocol of ['oidc', 'saml']) {
      expect(await bad('sso_connections', { protocol })).toBe('accepted');
    }
    for (const status of ['draft', 'active', 'disabled']) {
      expect(await bad('sso_connections', { status })).toBe('accepted');
    }
    for (const target_kind of ['role', 'org_unit', 'user_group']) {
      expect(await bad('directory_group_map', { target_kind })).toBe('accepted');
    }
  });

  it('the unique indexes: one scim token hash and one directory row per user, per tenant', async () => {
    const twice = (table: string, patch: JsonObject): Promise<string> =>
      inTenant('client', 'tenant', a, async (c) => {
        const one = insertSql(table, { ...(tenantRows[table]?.(a).row as JsonObject), ...patch });
        await c.query(one.text, one.params);
        const two = insertSql(table, { ...(tenantRows[table]?.(a).row as JsonObject), ...patch });
        return codeOf(c.query(two.text, two.params));
      });
    expect(await twice('scim_tokens', { token_hash: `h-${newId()}` })).toBe('23505');
    expect(await twice('directory_users', { user_id: newId() })).toBe('23505');
  });

  it('signin_policy gains sso_required (false) and break_glass_user_id (null); directory_users gains deleted_at', async () => {
    const cols = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select table_name::text as t, column_name::text as c, data_type::text as d,
                is_nullable::text as n, column_default::text as def
           from information_schema.columns
          where table_schema = 'tenant'
            and ((table_name = 'signin_policy' and column_name in ('sso_required', 'break_glass_user_id'))
              or (table_name = 'directory_users' and column_name = 'deleted_at')
              or (table_name = 'sso_connections' and column_name = 'oidc_client_secret'))
          order by 1, 2`,
      ),
    );
    expect(cols).toEqual([
      {
        t: 'directory_users',
        c: 'deleted_at',
        d: 'timestamp with time zone',
        n: 'YES',
        def: null,
      },
      {
        t: 'signin_policy',
        c: 'break_glass_user_id',
        d: 'uuid',
        n: 'YES',
        def: null,
      },
      {
        t: 'signin_policy',
        c: 'sso_required',
        d: 'boolean',
        n: 'NO',
        def: 'false',
      },
      {
        t: 'sso_connections',
        c: 'oidc_client_secret',
        d: 'jsonb',
        n: 'YES',
        def: null,
      },
    ]);
    const policy = tenantRows.signin_policy?.(a).row as JsonObject;
    const { text, params } = insertSql('signin_policy', policy);
    const row = await inTenant('client', 'tenant', a, async (c) => {
      await c.query(text, params);
      return c.query('select sso_required, break_glass_user_id from tenant.signin_policy');
    });
    expect(row).toEqual([{ sso_required: false, break_glass_user_id: null }]);
  });
});

describe('the sign-in functions of migration 1206, as erp_client', () => {
  let tenantA: string;
  let tenantB: string;

  async function insertUser(label: string, email?: string): Promise<string> {
    const id = newId();
    await sql(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
      id,
      `sc ${label}`,
      email ?? `sc.${label}.${RUN}@example.test`,
    ]);
    return id;
  }
  interface SessionOpts {
    tenantId: string;
    support?: boolean;
    methods?: string[] | null;
    expiresIn?: number;
  }
  async function insertSession(
    userId: string,
    o: SessionOpts,
  ): Promise<{ id: string; token: string }> {
    const id = newId();
    const token = `sc-${newId()}`;
    await sql(
      `insert into auth.session (id, expires_at, token, created_at, updated_at, user_id, tenant_id,
                                 support_staff_id, handoff_id, methods)
       values ($1::uuid, $2::timestamptz, $3, now(), now(), $4::uuid, $5::uuid, $6::uuid, $7::uuid,
               $8::text[])`,
      [
        id,
        at(o.expiresIn ?? HOUR),
        token,
        userId,
        o.tenantId,
        o.support ? newId() : null,
        o.support ? newId() : null,
        o.methods ? array(o.methods) : null,
      ],
    );
    return { id, token };
  }
  const exists = async (id: string): Promise<boolean> =>
    (await sql('select 1 as x from auth.session where id = $1::uuid', [id])).length === 1;
  const endMethod = async (tenant: string | null, method: string | null): Promise<number> =>
    Number(
      (
        await asClient('select platform_api.signin_sessions_end_method($1::uuid, $2::text) as n', [
          tenant,
          method,
        ])
      )[0]?.n,
    );

  interface Policy {
    methods?: string[];
    second?: boolean;
    keep?: string | null;
    exempt?: string | null;
    domains?: string[];
    dry?: boolean | null;
  }
  const applyPolicy = async (tenant: string, p: Policy): Promise<number> =>
    Number(
      (
        await asClient(
          `select platform_api.signin_sessions_apply_policy($1::uuid, $2::text[], $3::bool, 3600,
             null, 2592000, $4::text, $5::bool) as n`,
          [
            tenant,
            array(p.methods ?? ['email-code', 'sso']),
            p.second ?? false,
            p.keep ?? null,
            p.dry ?? true,
          ],
        )
      )[0]?.n,
    );
  const ssoRequired = async (tenant: string | null, p: Policy): Promise<number> =>
    Number(
      (
        await asClient(
          `select platform_api.signin_sessions_sso_required($1::uuid, $2::text[], $3::uuid,
             $4::text[], $5::bool, 3600, null, 2592000, $6::text, $7::bool) as n`,
          [
            tenant,
            p.domains === undefined ? array(['company.test']) : array(p.domains),
            p.exempt ?? null,
            array(p.methods ?? ['email-code', 'sso']),
            p.second ?? false,
            p.keep ?? null,
            p.dry === undefined ? true : p.dry,
          ],
        )
      )[0]?.n,
    );

  beforeAll(async () => {
    tenantA = (await createTestTenant()).tenantId;
    tenantB = (await createTestTenant()).tenantId;
  });

  it('the catalog: both functions definer, owned by erp_migrator, pg_temp last, executable by erp_client and erp_admin only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              (select string_agg(x.grantee::regrole::text, ',' order by x.grantee::regrole::text)
                 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                where x.privilege_type = 'EXECUTE' and x.grantee <> p.proowner) as grantees,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client_may
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and p.proname in ('signin_sessions_end_method', 'signin_sessions_sso_required')
        order by 1`,
    );
    expect(rows).toEqual(
      ['signin_sessions_end_method', 'signin_sessions_sso_required'].map((name) => ({
        name,
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog,auth,pg_temp',
        grantees: 'erp_admin,erp_client',
        client_may: true,
      })),
    );
  });

  describe('signin_sessions_end_method', () => {
    it('ends the tenant sessions that hold the method, keeps support sessions and other tenants', async () => {
      const u = await insertUser('em1');
      const sso = await insertSession(u, {
        tenantId: tenantA,
        methods: ['sso'],
      });
      const both = await insertSession(u, {
        tenantId: tenantA,
        methods: ['email-code', 'sso'],
      });
      const plain = await insertSession(u, {
        tenantId: tenantA,
        methods: ['email-code'],
      });
      const legacy = await insertSession(u, {
        tenantId: tenantA,
        methods: null,
      });
      const support = await insertSession(u, {
        tenantId: tenantA,
        methods: ['sso'],
        support: true,
      });
      const other = await insertSession(u, {
        tenantId: tenantB,
        methods: ['sso'],
      });
      expect(await endMethod(tenantA, 'sso')).toBe(2);
      expect(await exists(sso.id)).toBe(false);
      expect(await exists(both.id)).toBe(false);
      for (const kept of [plain, legacy, support, other]) expect(await exists(kept.id)).toBe(true);
    });

    it('reads a null methods as email-code', async () => {
      const u = await insertUser('em2');
      const legacy = await insertSession(u, {
        tenantId: tenantA,
        methods: null,
      });
      expect(await endMethod(tenantA, 'email-code')).toBeGreaterThanOrEqual(1);
      expect(await exists(legacy.id)).toBe(false);
    });

    it('a null tenant, or a null or empty method, ends nothing', async () => {
      const u = await insertUser('em3');
      const s = await insertSession(u, { tenantId: tenantA, methods: ['sso'] });
      expect(await endMethod(null, 'sso')).toBe(0);
      expect(await endMethod(tenantA, null)).toBe(0);
      expect(await endMethod(tenantA, '')).toBe(0);
      expect(await exists(s.id)).toBe(true);
    });
  });

  describe('signin_sessions_sso_required', () => {
    it('counts the sessions of verified-domain members without sso; changes nothing on a dry run (true or null)', async () => {
      const t = (await createTestTenant()).tenantId;
      const u = await insertUser('sr1', `Person.${RUN}@Company.TEST`);
      const outsider = await insertUser('sr1b', `p.${RUN}@elsewhere.test`);
      const s1 = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      const s2 = await insertSession(u, {
        tenantId: t,
        methods: ['email-code', 'passkey'],
      });
      const viaSso = await insertSession(u, { tenantId: t, methods: ['sso'] });
      const foreign = await insertSession(outsider, {
        tenantId: t,
        methods: ['email-code'],
      });
      expect(await ssoRequired(t, {})).toBe(2);
      expect(await ssoRequired(t, { dry: null })).toBe(2);
      for (const s of [s1, s2, viaSso, foreign]) expect(await exists(s.id)).toBe(true);
      expect(await ssoRequired(t, { dry: false })).toBe(2);
      expect(await exists(s1.id)).toBe(false);
      expect(await exists(s2.id)).toBe(false);
      for (const s of [viaSso, foreign]) expect(await exists(s.id)).toBe(true);
      await purgeTenant(t);
    });

    it('leaves the other tenant, support sessions, the keep token and the exempt user alone', async () => {
      const t = (await createTestTenant()).tenantId;
      const u = await insertUser('sr2', `a.${RUN}@company.test`);
      const exempt = await insertUser('sr2e', `e.${RUN}@company.test`);
      const target = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      const keep = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      const support = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
        support: true,
      });
      const exemptSession = await insertSession(exempt, {
        tenantId: t,
        methods: ['email-code'],
      });
      const otherTenant = await insertSession(u, {
        tenantId: tenantB,
        methods: ['email-code'],
      });
      expect(await ssoRequired(t, { keep: keep.token, exempt, dry: false })).toBe(1);
      expect(await exists(target.id)).toBe(false);
      for (const s of [keep, support, exemptSession, otherTenant]) {
        expect(await exists(s.id)).toBe(true);
      }
      await purgeTenant(t);
    });

    it('a null tenant or no domain counts nothing; an invalid policy is refused', async () => {
      expect(await ssoRequired(null, {})).toBe(0);
      expect(await ssoRequired(tenantA, { domains: [] })).toBe(0);
      const refusal = await asClient(
        `select platform_api.signin_sessions_sso_required($1::uuid, '{company.test}'::text[], null,
           null, false, 3600, null, 86400, null, true)`,
        [tenantA],
      ).then(
        () => 'resolved',
        (e: { message?: string }) => String(e.message),
      );
      expect(refusal).toBe('SIGNIN_POLICY_INVALID');
    });

    it('the domain is the part after the last @, lower case; no @ and an empty entry match nothing', async () => {
      const t = (await createTestTenant()).tenantId;
      const dom = `c${RUN}.test`;
      const two = await insertUser('sr3a', `first@second.${dom}@${dom}`);
      const trap = await insertUser('sr3b', `x@${dom}@evil${RUN}.test`);
      const noAt = await insertUser('sr3c', dom);
      const empty = await insertUser('sr3d', `someone${RUN}@`);
      for (const u of [two, trap, noAt, empty]) {
        await insertSession(u, { tenantId: t, methods: ['email-code'] });
      }
      expect(await ssoRequired(t, { domains: [dom] })).toBe(1);
      expect(await ssoRequired(t, { domains: [dom.toUpperCase()] })).toBe(1);
      expect(await ssoRequired(t, { domains: [`evil${RUN}.test`] })).toBe(1);
      expect(await ssoRequired(t, { domains: [''] })).toBe(0);
      expect(await ssoRequired(t, { domains: [`second.${dom}`] })).toBe(0);
      await purgeTenant(t);
    });

    it('is disjoint from apply_policy: a session apply_policy would end is not counted, and the sum is what the real runs end', async () => {
      const t = (await createTestTenant()).tenantId;
      const u = await insertUser('sr4', `d.${RUN}@company.test`);
      // Ended by apply_policy: past its limit; and a weak one once a second factor is required.
      const expired = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
        expiresIn: -HOUR,
      });
      const kept = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      const policy: Policy = { methods: ['email-code', 'sso'], second: false };
      expect(await applyPolicy(t, policy)).toBe(1);
      expect(await ssoRequired(t, policy)).toBe(1);
      // With a second factor required, a session without one is apply_policy's, not sso_required's.
      const second: Policy = { methods: ['email-code', 'sso'], second: true };
      expect(await applyPolicy(t, second)).toBe(2);
      expect(await ssoRequired(t, second)).toBe(0);
      // A session with a factor survives apply_policy and is sso_required's.
      const strong = await insertSession(u, {
        tenantId: t,
        methods: ['email-code', 'passkey'],
      });
      expect(await applyPolicy(t, second)).toBe(2);
      expect(await ssoRequired(t, second)).toBe(1);
      const dry = (await applyPolicy(t, second)) + (await ssoRequired(t, second));
      const real =
        (await applyPolicy(t, { ...second, dry: false })) +
        (await ssoRequired(t, { ...second, dry: false }));
      expect(real).toBe(dry);
      for (const s of [expired, kept, strong]) expect(await exists(s.id)).toBe(false);
      await purgeTenant(t);
    });
  });

  describe('through platformApi() as erp_client', () => {
    it('signin_sessions_end_method and signin_sessions_sso_required pass every argument in its place', async () => {
      const api = platformApi('client');
      const t = (await createTestTenant()).tenantId;
      const dom = `p${RUN}.test`;
      const u = await insertUser('pa1', `x.${RUN}@${dom.toUpperCase()}`);
      const exempt = await insertUser('pa1e', `e.${RUN}@${dom}`);
      const target = await insertSession(u, { tenantId: t, methods: ['email-code'] });
      const keep = await insertSession(u, { tenantId: t, methods: ['email-code'] });
      const exemptSession = await insertSession(exempt, { tenantId: t, methods: ['email-code'] });
      const viaSso = await insertSession(u, { tenantId: t, methods: ['sso'] });
      const strong = await insertSession(u, { tenantId: t, methods: ['email-code', 'passkey'] });
      const otherTenant = await insertSession(u, { tenantId: tenantB, methods: ['email-code'] });
      const input = {
        tenantId: t,
        domains: [dom],
        exemptUserId: exempt,
        methods: ['email-code', 'passkey', 'sso'],
        secondFactor: true,
        idleSeconds: 3600,
        rememberIdleSeconds: null,
        absoluteSeconds: 2592000,
        keepToken: keep.token,
        dryRun: true,
      };
      // A second factor required: `target` is apply_policy's, `strong` is sso_required's.
      expect(await api.signin_sessions_sso_required(input)).toBe(1);
      expect(await api.signin_sessions_sso_required({ ...input, secondFactor: false })).toBe(2);
      expect(await api.signin_sessions_sso_required({ ...input, domains: [] })).toBe(0);
      expect(await api.signin_sessions_sso_required({ ...input, domains: ['other.test'] })).toBe(0);
      expect(await exists(strong.id)).toBe(true);
      expect(await api.signin_sessions_sso_required({ ...input, dryRun: false })).toBe(1);
      expect(await exists(strong.id)).toBe(false);
      for (const s of [target, keep, exemptSession, viaSso, otherTenant]) {
        expect(await exists(s.id)).toBe(true);
      }
      expect(await api.signin_sessions_end_method(t, 'sso')).toBe(1);
      expect(await exists(viaSso.id)).toBe(false);
      expect(await exists(otherTenant.id)).toBe(true);
      expect(await api.signin_sessions_end_method(t, '')).toBe(0);
      await purgeTenant(t);
    });
  });

  describe('the sso second factor in apply_policy and end_weak', () => {
    it('apply_policy with a second factor required keeps a session {sso} and ends one without a factor', async () => {
      const t = (await createTestTenant()).tenantId;
      const u = await insertUser('sf1');
      const sso = await insertSession(u, { tenantId: t, methods: ['sso'] });
      const weak = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      expect(await applyPolicy(t, { methods: ['email-code', 'sso'], second: true })).toBe(1);
      expect(
        await applyPolicy(t, {
          methods: ['email-code', 'sso'],
          second: true,
          dry: false,
        }),
      ).toBe(1);
      expect(await exists(sso.id)).toBe(true);
      expect(await exists(weak.id)).toBe(false);
      await purgeTenant(t);
    });

    it('end_weak keeps a session {sso} and ends one without passkey, totp, backup-code or sso', async () => {
      const t = (await createTestTenant()).tenantId;
      const u = await insertUser('sf2');
      const sso = await insertSession(u, { tenantId: t, methods: ['sso'] });
      const weak = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      const keep = await insertSession(u, {
        tenantId: t,
        methods: ['email-code'],
      });
      const ended = (
        await asClient('select platform_api.signin_sessions_end_weak($1::uuid, $2::text) as n', [
          u,
          keep.token,
        ])
      )[0]?.n;
      expect(Number(ended)).toBe(1);
      expect(await exists(sso.id)).toBe(true);
      expect(await exists(weak.id)).toBe(false);
      expect(await exists(keep.id)).toBe(true);
      await purgeTenant(t);
    });
  });

  describe('the bodies of apply_policy and end_weak', () => {
    const body = (text: string, name: string): string => {
      const m = new RegExp(
        `function platform_api\\.${name}\\(.*?as \\$fn\\$(.*?)\\n\\$fn\\$;`,
        's',
      ).exec(text);
      if (!m?.[1]) throw new Error(`${name} not found`);
      return m[1].replace(/\s+/g, ' ').trim();
    };
    const old = migrationText('platform/0501_signin_functions.sql');
    const now = migrationText('platform/1206_signin_company.sql');

    it.each(['signin_sessions_apply_policy', 'signin_sessions_end_weak'])(
      '%s of 1206 is the body of 0501 with sso added to the factor list, and nothing else',
      (name) => {
        const before = body(old, name);
        const after = body(now, name);
        expect(before).toContain("'{passkey,totp,backup-code}'");
        expect(after).toBe(
          before.replaceAll("'{passkey,totp,backup-code}'", "'{passkey,totp,backup-code,sso}'"),
        );
      },
    );
  });
});

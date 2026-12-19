// F-01, part 1b (docs/design/part-01.md sections 2.1 and 3.1, migration 0107): the 22 keyed
// functions of the sign-in tables `organization`, `member`, `invitation` and `subscription`, each
// called as erp_client. A key returns its rows and nothing else; a null, empty, wildcard or
// empty-array key returns nothing; more than 200 keys are refused; a list pages in a stable
// order; each writable list is enforced; the members of organization A hold no row of B; the
// claim of an invitation changes one row once; `auth_subscription_save` writes what the upsert
// of packages/server/src/billing/store.ts writes. With 0100 the family holds 38 functions.
// Fixtures are written as erp_migrator; every id comes from newId().
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const FUNCTIONS = [
  'auth_customer_of_tenant(p_tenant_id uuid)',
  'auth_invitation_count_open(p_organization_id uuid)',
  'auth_invitation_count_recent(p_organization_id uuid)',
  'auth_invitation_get(p_id uuid)',
  'auth_invitation_insert(p_row jsonb)',
  'auth_invitation_list(p_organization_id uuid, p_limit integer, p_offset integer)',
  'auth_invitation_update(p_id uuid, p_patch jsonb, p_expect_status text)',
  'auth_member_by_user(p_user_id uuid, p_limit integer, p_offset integer)',
  'auth_member_count(p_organization_id uuid)',
  'auth_member_delete(p_id uuid)',
  'auth_member_get(p_id uuid)',
  'auth_member_insert(p_row jsonb)',
  'auth_member_list(p_organization_id uuid, p_user_id uuid, p_limit integer, p_offset integer)',
  'auth_member_update(p_id uuid, p_patch jsonb)',
  'auth_organization_by_customer(p_stripe_customer_id text)',
  'auth_organization_by_slug(p_slug text)',
  'auth_organization_get(p_ids uuid[])',
  'auth_organization_insert(p_row jsonb)',
  'auth_organization_update(p_id uuid, p_patch jsonb)',
  'auth_subscription_by_stripe_id(p_stripe_subscription_id text)',
  'auth_subscription_save(p_row jsonb)',
  'auth_subscription_seats(p_tenant_id uuid)',
];
const CATALOG = `
  select p.proname::text || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
         p.proname::text as name, p.prosecdef as definer, l.lanname::text as language,
         pg_get_userbyid(p.proowner)::text as owner,
         replace(array_to_string(p.proconfig, ';'), ' ', '') as config, p.prosrc as body,
         (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner) as grantees,
         has_function_privilege('erp_client', p.oid, 'EXECUTE') as client
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where n.nspname = 'platform_api'
     and p.proname ~ '^auth_(organization|member|invitation|subscription|customer)_'
   order by 1`;

const RUN = newId().slice(-12);
const HOUR = 3_600_000;
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();
const ids = (n: number): string[] => Array.from({ length: n }, () => newId());
const array = (values: readonly string[]): string => `{${values.join(',')}}`;
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));

/** `platform_api.<name>(...)` as erp_client: the rows, jsonb rows unwrapped. */
async function call(name: string, casts: string[], args: unknown[]): Promise<Row[]> {
  const params = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
  const rows = await sql(`select * from platform_api.${name}(${params})`, args, 'client');
  return rows.map((r) => {
    const value = r[name];
    return value !== null && typeof value === 'object' ? (value as Row) : r;
  });
}
/** The one value a scalar function answers as erp_client. */
const scalar = async (name: string, casts: string[], args: unknown[]): Promise<unknown> =>
  (await call(name, casts, args))[0]?.[name];
/** The error message (the code) a call as erp_client is refused with, or 'resolved'. */
const refusal = (name: string, casts: string[], args: unknown[]): Promise<string> =>
  call(name, casts, args).then(
    () => 'resolved',
    (e: { message?: string }) => String(e.message ?? e),
  );
const idsOf = (rows: Row[]): string[] => rows.map((r) => String(r.id));
const json = (v: unknown): string => JSON.stringify(v);

async function insertUsers(label: string, n: number): Promise<string[]> {
  const made = ids(n);
  await sql(
    `insert into auth."user" (id, name, email)
     select x, 'af ' || $2, 'af.' || $2 || '.' || x::text || '@example.test' from unnest($1::uuid[]) x`,
    [array(made), `${label}.${RUN}`],
  );
  return made;
}
async function insertOrg(label: string, customer: string | null = null): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.organization (id, name, slug, created_at, stripe_customer_id)
     values ($1::uuid, $2, $3, now(), $4)`,
    [id, `af ${label}`, `af-${label}-${RUN}`, customer],
  );
  return id;
}
async function insertMember(org: string, user: string, createdAt = 'now()'): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.member (id, organization_id, user_id, role, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'member', ${createdAt})`,
    [id, org, user],
  );
  return id;
}
async function insertInvitation(
  org: string,
  inviter: string,
  opts: { status?: string; expiresIn?: string; createdAgo?: string } = {},
): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, created_at, inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', $4, now() + $5::interval, now() - $6::interval, $7::uuid)`,
    [
      id,
      org,
      `af.inv.${id}@example.test`,
      opts.status ?? 'pending',
      opts.expiresIn ?? '2 days',
      opts.createdAgo ?? '0 seconds',
      inviter,
    ],
  );
  return id;
}
async function insertSubscription(
  org: string,
  fields: { status: string; seats: number | null; periodStart?: string; customer?: string },
): Promise<string> {
  const id = newId();
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats, period_start)
     values ($1::uuid, 'af', $2::uuid, $3, $4, $5, $6, now() - $7::interval)`,
    [
      id,
      org,
      `sub_af_${id}`,
      fields.customer ?? null,
      fields.status,
      fields.seats,
      fields.periodStart ?? '0 seconds',
    ],
  );
  return id;
}

describe('the keyed functions of the tenant sign-in tables (F-01, part 1b)', () => {
  let inviter: string;
  let orgA: string;
  let orgB: string;
  beforeAll(async () => {
    [inviter] = (await insertUsers('inviter', 1)) as [string];
    orgA = await insertOrg('a');
    orgB = await insertOrg('b');
  });

  describe('the catalog', () => {
    it('holds the 22 functions, each once, security definer, owned by erp_migrator, search_path pg_catalog, auth, pg_temp', async () => {
      const rows = await sql(CATALOG);
      expect(rows.map((r) => r.signature)).toEqual(FUNCTIONS);
      expect(new Set(rows.map((r) => r.name)).size, 'never overloaded').toBe(22);
      for (const r of rows) {
        expect(
          {
            definer: r.definer,
            owner: r.owner,
            config: r.config,
            grantees: r.grantees,
            client: r.client,
          },
          String(r.signature),
        ).toEqual({
          definer: true,
          owner: 'erp_migrator',
          config: 'search_path=pg_catalog,auth,pg_temp',
          grantees: 'erp_admin,erp_client',
          client: true,
        });
        expect(['sql', 'plpgsql'], String(r.signature)).toContain(r.language);
      }
    });

    it('builds no SQL from input: no execute, no format', async () => {
      const rows = await sql(CATALOG);
      const dynamic = rows
        .filter((r) =>
          /\bexecute\b|\bformat\s*\(|quote_(ident|literal|nullable)/i.test(String(r.body)),
        )
        .map((r) => r.signature);
      expect(dynamic).toEqual([]);
    });

    // And the 14 of migration 0501 (T05S02, the sign-in methods): 54. The title stays as the
    // test-count baseline names it.
    it('with part 1a and 0108 the family holds 40 distinct auth_* functions, each executable by erp_client', async () => {
      const rows = await sql(
        `select p.proname::text as name, p.prosecdef as definer,
                has_function_privilege('erp_client', p.oid, 'EXECUTE') as client
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname ~ '^auth_'`,
      );
      expect(rows).toHaveLength(54);
      expect(new Set(rows.map((r) => r.name)).size).toBe(54);
      expect(rows.filter((r) => r.definer !== true || r.client !== true)).toEqual([]);
    });
  });

  describe('organization', () => {
    it('auth_organization_get returns the rows of its ids and nothing else', async () => {
      const rows = await call('auth_organization_get', ['uuid[]'], [array([orgA])]);
      expect(idsOf(rows)).toEqual([orgA]);
      expect(rows[0]).toMatchObject({ name: 'af a', slug: `af-a-${RUN}` });
      const both = await call('auth_organization_get', ['uuid[]'], [array([orgB, orgA, newId()])]);
      expect(idsOf(both).sort()).toEqual([orgA, orgB].sort());
      expect(await call('auth_organization_get', ['uuid[]'], [null])).toEqual([]);
      expect(await call('auth_organization_get', ['uuid[]'], ['{}'])).toEqual([]);
    });

    it('auth_organization_get takes 200 ids and refuses 201 with AUTH_TOO_MANY_KEYS', async () => {
      expect(
        idsOf(await call('auth_organization_get', ['uuid[]'], [array([orgA, ...ids(199)])])),
      ).toEqual([orgA]);
      expect(await refusal('auth_organization_get', ['uuid[]'], [array([orgA, ...ids(200)])])).toBe(
        'AUTH_TOO_MANY_KEYS',
      );
    });

    it('auth_organization_by_slug returns the organization of that slug only; null, empty and % nothing', async () => {
      expect(idsOf(await call('auth_organization_by_slug', ['text'], [`af-a-${RUN}`]))).toEqual([
        orgA,
      ]);
      for (const key of [null, '', '%', 'af-%', `AF-A-${RUN}`]) {
        expect(await call('auth_organization_by_slug', ['text'], [key]), String(key)).toEqual([]);
      }
    });

    it('auth_organization_by_customer returns every organization of that customer id; null, empty and % nothing', async () => {
      const customer = `cus_af_${RUN}`;
      const first = await insertOrg('cus1', customer);
      const second = await insertOrg('cus2', customer);
      await insertOrg('cus3', `cus_af_other_${RUN}`);
      const rows = await call('auth_organization_by_customer', ['text'], [customer]);
      expect(idsOf(rows).sort()).toEqual([first, second].sort());
      for (const key of [null, '', '%', 'cus_af_%']) {
        expect(await call('auth_organization_by_customer', ['text'], [key]), String(key)).toEqual(
          [],
        );
      }
    });

    it('auth_organization_insert stores the row with the table defaults and accepts only its columns', async () => {
      const id = newId();
      const [row] = await call(
        'auth_organization_insert',
        ['jsonb'],
        [json({ id, name: 'Ins', slug: `af-ins-${RUN}` })],
      );
      expect(row).toMatchObject({ id, name: 'Ins', slug: `af-ins-${RUN}`, logo: null });
      expect(row?.created_at).toEqual(expect.any(String));
      const bad = { id: newId(), name: 'X', slug: `af-bad-${RUN}`, owner_id: inviter };
      expect(await refusal('auth_organization_insert', ['jsonb'], [json(bad)])).toBe(
        'AUTH_COLUMN_NOT_WRITABLE',
      );
      expect(await sql('select 1 from auth.organization where id = $1::uuid', [bad.id])).toEqual(
        [],
      );
    });

    it('auth_organization_update changes name, logo and metadata of its id only', async () => {
      const target = await insertOrg('upd', `cus_af_upd_${RUN}`);
      const patch = { name: 'Renamed', logo: 'logo.png', metadata: '{"x":1}' };
      const [row] = await call(
        'auth_organization_update',
        ['uuid', 'jsonb'],
        [target, json(patch)],
      );
      expect(row).toMatchObject({
        id: target,
        ...patch,
        slug: `af-upd-${RUN}`,
        stripe_customer_id: `cus_af_upd_${RUN}`,
      });
      const [kept] = await call(
        'auth_organization_update',
        ['uuid', 'jsonb'],
        [target, json({ logo: null })],
      );
      expect(kept).toMatchObject({ name: 'Renamed', logo: null, metadata: '{"x":1}' });
      const [other] = await call('auth_organization_get', ['uuid[]'], [array([orgA])]);
      expect(other).toMatchObject({ name: 'af a', logo: null });
      expect(
        await call('auth_organization_update', ['uuid', 'jsonb'], [null, json(patch)]),
      ).toEqual([]);
      expect(
        await call('auth_organization_update', ['uuid', 'jsonb'], [newId(), json(patch)]),
      ).toEqual([]);
    });

    it.each(['stripe_customer_id', 'slug', 'id', 'created_at', 'organization_id', 'user_id'])(
      'auth_organization_update refuses a patch naming %s with AUTH_COLUMN_NOT_WRITABLE',
      async (column) => {
        const patch = { name: 'Should not', [column]: column === 'created_at' ? at(0) : newId() };
        expect(
          await refusal('auth_organization_update', ['uuid', 'jsonb'], [orgA, json(patch)]),
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
        const [row] = await call('auth_organization_get', ['uuid[]'], [array([orgA])]);
        expect(row).toMatchObject({ name: 'af a', slug: `af-a-${RUN}`, stripe_customer_id: null });
      },
    );
  });

  describe('member', () => {
    let crowd: string;
    let members: string[];
    let userOfB: string;
    let memberOfB: string;
    beforeAll(async () => {
      // 201 members of one organization with one creation time: the order falls back on the id.
      crowd = await insertOrg('crowd');
      const users = await insertUsers('crowd', 201);
      members = ids(201);
      await sql(
        `insert into auth.member (id, organization_id, user_id, role, created_at)
         select m, $2::uuid, u, 'member', now()
           from unnest($1::uuid[], $3::uuid[]) as x(m, u)`,
        [array(members), crowd, array(users)],
      );
      [userOfB] = (await insertUsers('b-member', 1)) as [string];
      memberOfB = await insertMember(orgB, userOfB);
    });

    it('auth_member_list returns 201 members of one organization in two pages, in a stable order, none twice', async () => {
      const page = (offset: number) =>
        call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [crowd, null, 200, offset]);
      const first = await page(0);
      const second = await page(200);
      expect(first).toHaveLength(200);
      expect(second).toHaveLength(1);
      const all = [...idsOf(first), ...idsOf(second)];
      expect(new Set(all).size).toBe(201);
      expect(all).toEqual([...members].sort());
      expect([...first, ...second].every((r) => r.organization_id === crowd)).toBe(true);
      expect(idsOf(await page(0))).toEqual(idsOf(first));
      for (const limit of [500, null]) {
        expect(
          await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [crowd, null, limit, 0]),
        ).toHaveLength(200);
      }
    });

    it('auth_member_list orders by created_at first, then by id', async () => {
      const org = await insertOrg('order');
      const [u1, u2] = (await insertUsers('order', 2)) as [string, string];
      const newer = await insertMember(org, u1, 'now()');
      const older = await insertMember(org, u2, "now() - interval '1 hour'");
      expect(
        idsOf(await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [org, null, 200, 0])),
      ).toEqual([older, newer]);
      expect(
        idsOf(await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [org, null, 1, 1])),
      ).toEqual([newer]);
    });

    it('auth_member_list of organization A returns no row of B, not even for a user of B', async () => {
      const ofA = await call(
        'auth_member_list',
        ['uuid', 'uuid', 'int', 'int'],
        [orgA, null, 200, 0],
      );
      expect(ofA).toEqual([]);
      expect(
        await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [orgA, userOfB, 200, 0]),
      ).toEqual([]);
      expect(
        idsOf(
          await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [orgB, userOfB, 200, 0]),
        ),
      ).toEqual([memberOfB]);
      const crowdRows = await call(
        'auth_member_list',
        ['uuid', 'uuid', 'int', 'int'],
        [crowd, null, 200, 200],
      );
      expect(idsOf(crowdRows)).not.toContain(memberOfB);
      // A null organization lists nothing, whatever the user.
      expect(
        await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [null, userOfB, 200, 0]),
      ).toEqual([]);
      expect(
        await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [null, null, 200, 0]),
      ).toEqual([]);
    });

    it('auth_member_by_user returns the memberships of its user only, paged in a stable order', async () => {
      const [user] = (await insertUsers('multi', 1)) as [string];
      const other = await insertOrg('multi');
      const first = await insertMember(orgA, user, "now() - interval '1 hour'");
      const second = await insertMember(other, user);
      expect(
        idsOf(await call('auth_member_by_user', ['uuid', 'int', 'int'], [user, 200, 0])),
      ).toEqual([first, second]);
      expect(
        idsOf(await call('auth_member_by_user', ['uuid', 'int', 'int'], [user, 1, 1])),
      ).toEqual([second]);
      expect(await call('auth_member_by_user', ['uuid', 'int', 'int'], [user, 200, 2])).toEqual([]);
      expect(await call('auth_member_by_user', ['uuid', 'int', 'int'], [null, 200, 0])).toEqual([]);
      await sql('delete from auth.member where id = any($1::uuid[])', [array([first, second])]);
    });

    it('auth_member_get and auth_member_count answer for their key only', async () => {
      expect(idsOf(await call('auth_member_get', ['uuid'], [memberOfB]))).toEqual([memberOfB]);
      expect(await call('auth_member_get', ['uuid'], [null])).toEqual([]);
      expect(await call('auth_member_get', ['uuid'], [orgB])).toEqual([]);
      expect(await scalar('auth_member_count', ['uuid'], [crowd])).toBe(201);
      expect(await scalar('auth_member_count', ['uuid'], [orgB])).toBe(1);
      expect(await scalar('auth_member_count', ['uuid'], [null])).toBe(0);
      expect(await scalar('auth_member_count', ['uuid'], [newId()])).toBe(0);
    });

    it('auth_member_insert stores the row with the table defaults and accepts only its columns', async () => {
      const org = await insertOrg('ins-member');
      const id = newId();
      const [row] = await call(
        'auth_member_insert',
        ['jsonb'],
        [json({ id, organization_id: org, user_id: inviter })],
      );
      expect(row).toMatchObject({ id, organization_id: org, user_id: inviter, role: 'member' });
      expect(row?.created_at).toEqual(expect.any(String));
      const bad = { id: newId(), organization_id: org, user_id: userOfB, tenant_id: org };
      expect(await refusal('auth_member_insert', ['jsonb'], [json(bad)])).toBe(
        'AUTH_COLUMN_NOT_WRITABLE',
      );
      expect(await sql('select 1 from auth.member where id = $1::uuid', [bad.id])).toEqual([]);
    });

    it('auth_member_update changes the role of its id only', async () => {
      const org = await insertOrg('upd-member');
      const [u1, u2] = (await insertUsers('upd-member', 2)) as [string, string];
      const target = await insertMember(org, u1);
      const other = await insertMember(org, u2);
      const [row] = await call(
        'auth_member_update',
        ['uuid', 'jsonb'],
        [target, json({ role: 'owner' })],
      );
      expect(row).toMatchObject({ id: target, role: 'owner', organization_id: org, user_id: u1 });
      const [untouched] = await call('auth_member_get', ['uuid'], [other]);
      expect(untouched?.role).toBe('member');
      expect(
        await call('auth_member_update', ['uuid', 'jsonb'], [null, json({ role: 'owner' })]),
      ).toEqual([]);
    });

    it.each(['organization_id', 'user_id', 'id', 'created_at', 'email'])(
      'auth_member_update refuses a patch naming %s with AUTH_COLUMN_NOT_WRITABLE',
      async (column) => {
        const value =
          column === 'created_at' ? at(0) : column === 'email' ? `x${RUN}@example.test` : orgA;
        const patch = { role: 'owner', [column]: value };
        expect(
          await refusal('auth_member_update', ['uuid', 'jsonb'], [memberOfB, json(patch)]),
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
        const [row] = await call('auth_member_get', ['uuid'], [memberOfB]);
        expect(row).toMatchObject({ organization_id: orgB, user_id: userOfB, role: 'member' });
      },
    );

    it('auth_member_delete deletes its id only and returns the row', async () => {
      const org = await insertOrg('del-member');
      const [u1, u2] = (await insertUsers('del-member', 2)) as [string, string];
      const gone = await insertMember(org, u1);
      const kept = await insertMember(org, u2);
      expect(await call('auth_member_delete', ['uuid'], [null])).toEqual([]);
      expect(await call('auth_member_delete', ['uuid'], [org])).toEqual([]);
      const deleted = await call('auth_member_delete', ['uuid'], [gone]);
      expect(idsOf(deleted)).toEqual([gone]);
      expect(deleted[0]?.user_id).toBe(u1);
      expect(
        idsOf(await call('auth_member_list', ['uuid', 'uuid', 'int', 'int'], [org, null, 200, 0])),
      ).toEqual([kept]);
      expect(await call('auth_member_delete', ['uuid'], [gone])).toEqual([]);
    });
  });

  describe('invitation', () => {
    it('auth_invitation_list returns 201 invitations of one organization in two pages, in a stable order, none twice', async () => {
      const org = await insertOrg('inv-page');
      const rows = ids(201);
      await sql(
        `insert into auth.invitation (id, organization_id, email, status, expires_at, created_at, inviter_id)
         select x, $2::uuid, 'af.' || x::text || '@example.test', 'pending', now() + interval '1 day', now(), $3::uuid
           from unnest($1::uuid[]) x`,
        [array(rows), org, inviter],
      );
      const ofB = await insertInvitation(orgB, inviter);
      const page = (offset: number, limit: number | null = 200) =>
        call('auth_invitation_list', ['uuid', 'int', 'int'], [org, limit, offset]);
      const first = await page(0);
      const second = await page(200);
      expect(first).toHaveLength(200);
      expect(second).toHaveLength(1);
      const all = [...idsOf(first), ...idsOf(second)];
      expect(new Set(all).size).toBe(201);
      expect(all).toEqual([...rows].sort());
      expect(all).not.toContain(ofB);
      expect(await page(0, 1000)).toHaveLength(200);
      expect(await page(0, null)).toHaveLength(200);
      expect(await call('auth_invitation_list', ['uuid', 'int', 'int'], [null, 200, 0])).toEqual(
        [],
      );
      expect(
        idsOf(await call('auth_invitation_list', ['uuid', 'int', 'int'], [orgB, 200, 0])),
      ).toContain(ofB);
    });

    it('auth_invitation_list orders by created_at first, then by id', async () => {
      const org = await insertOrg('inv-order');
      const newer = await insertInvitation(org, inviter);
      const older = await insertInvitation(org, inviter, { createdAgo: '1 hour' });
      expect(
        idsOf(await call('auth_invitation_list', ['uuid', 'int', 'int'], [org, 200, 0])),
      ).toEqual([older, newer]);
    });

    it('auth_invitation_get returns the row of its id only', async () => {
      const id = await insertInvitation(orgA, inviter);
      await insertInvitation(orgA, inviter);
      expect(idsOf(await call('auth_invitation_get', ['uuid'], [id]))).toEqual([id]);
      expect(await call('auth_invitation_get', ['uuid'], [null])).toEqual([]);
      expect(await call('auth_invitation_get', ['uuid'], [orgA])).toEqual([]);
    });

    it('auth_invitation_count_open counts the pending, unexpired invitations of its organization', async () => {
      const org = await insertOrg('inv-open');
      await insertInvitation(org, inviter);
      await insertInvitation(org, inviter);
      await insertInvitation(org, inviter, { status: 'accepted' });
      await insertInvitation(org, inviter, { status: 'canceled' });
      await insertInvitation(org, inviter, { expiresIn: '-1 minute' });
      await insertInvitation(orgB, inviter);
      expect(await scalar('auth_invitation_count_open', ['uuid'], [org])).toBe(2);
      expect(await scalar('auth_invitation_count_open', ['uuid'], [null])).toBe(0);
    });

    it('auth_invitation_count_recent counts the invitations of the last 24 hours of its organization', async () => {
      const org = await insertOrg('inv-recent');
      await insertInvitation(org, inviter);
      await insertInvitation(org, inviter, { status: 'canceled', createdAgo: '23 hours' });
      await insertInvitation(org, inviter, { createdAgo: '25 hours' });
      await insertInvitation(orgB, inviter);
      expect(await scalar('auth_invitation_count_recent', ['uuid'], [org])).toBe(2);
      expect(await scalar('auth_invitation_count_recent', ['uuid'], [null])).toBe(0);
      // The statement of invitationsInLastDay (packages/server/src/auth/members.ts) agrees.
      const [old] = await sql(
        `select count(*)::int as n from auth.invitation
          where organization_id = $1::uuid and created_at > now() - interval '24 hours'`,
        [org],
      );
      expect(old?.n).toBe(2);
    });

    it('auth_invitation_insert stores the row with the table defaults and accepts only its columns', async () => {
      const id = newId();
      const row = {
        id,
        organization_id: orgA,
        email: `af.ins.${RUN}@example.test`,
        role: 'member',
        expires_at: at(48 * HOUR),
        inviter_id: inviter,
      };
      const [stored] = await call('auth_invitation_insert', ['jsonb'], [json(row)]);
      expect(stored).toMatchObject({ id, organization_id: orgA, status: 'pending' });
      expect(
        await refusal(
          'auth_invitation_insert',
          ['jsonb'],
          [json({ ...row, id: newId(), team_id: newId() })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
    });

    it('the claim of an invitation (p_expect_status) changes one row, once', async () => {
      const claimed = await insertInvitation(orgA, inviter);
      const other = await insertInvitation(orgA, inviter);
      const claim = () =>
        scalar(
          'auth_invitation_update',
          ['uuid', 'jsonb', 'text'],
          [claimed, json({ status: 'accepted' }), 'pending'],
        );
      expect(await claim()).toBe(1);
      expect(await claim()).toBe(0);
      const [row] = await call('auth_invitation_get', ['uuid'], [claimed]);
      expect(row?.status).toBe('accepted');
      const [untouched] = await call('auth_invitation_get', ['uuid'], [other]);
      expect(untouched?.status).toBe('pending');
      // Two claims at once: one wins.
      const race = await insertInvitation(orgA, inviter);
      const both = await Promise.all(
        ['accepted', 'rejected'].map((status) =>
          scalar(
            'auth_invitation_update',
            ['uuid', 'jsonb', 'text'],
            [race, json({ status }), 'pending'],
          ),
        ),
      );
      expect(both.sort()).toEqual([0, 1]);
    });

    it('auth_invitation_update without p_expect_status changes the status of its id only', async () => {
      const target = await insertInvitation(orgA, inviter, { status: 'accepted' });
      expect(
        await scalar(
          'auth_invitation_update',
          ['uuid', 'jsonb', 'text'],
          [target, json({ status: 'canceled' }), null],
        ),
      ).toBe(1);
      const [row] = await call('auth_invitation_get', ['uuid'], [target]);
      expect(row?.status).toBe('canceled');
      expect(
        await scalar(
          'auth_invitation_update',
          ['uuid', 'jsonb', 'text'],
          [null, json({ status: 'canceled' }), null],
        ),
      ).toBe(0);
    });

    it.each(['email', 'organization_id', 'role', 'inviter_id', 'expires_at', 'id'])(
      'auth_invitation_update refuses a patch naming %s with AUTH_COLUMN_NOT_WRITABLE',
      async (column) => {
        const target = await insertInvitation(orgA, inviter);
        const value =
          column === 'email'
            ? `x.${RUN}@example.test`
            : column === 'role'
              ? 'owner'
              : column === 'expires_at'
                ? at(HOUR)
                : orgB;
        const patch = { status: 'accepted', [column]: value };
        expect(
          await refusal(
            'auth_invitation_update',
            ['uuid', 'jsonb', 'text'],
            [target, json(patch), 'pending'],
          ),
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
        const [row] = await call('auth_invitation_get', ['uuid'], [target]);
        expect(row).toMatchObject({ status: 'pending', organization_id: orgA, role: 'member' });
      },
    );
  });

  describe('subscription', () => {
    /** The fields of `saveSubscription` (store.ts) as the row the function takes. */
    const saveRow = (
      org: string,
      stripeId: string,
      over: Partial<Record<string, unknown>> = {},
    ): Row => ({
      id: newId(),
      plan: 'af',
      reference_id: org,
      stripe_subscription_id: stripeId,
      stripe_customer_id: null,
      status: 'active',
      seats: 3,
      period_start: '2026-01-01T00:00:00.000Z',
      period_end: '2026-02-01T00:00:00.000Z',
      cancel_at_period_end: false,
      canceled_at: null,
      ended_at: null,
      billing_interval: 'month',
      ...over,
    });
    /** The upsert of `saveSubscription` (packages/server/src/billing/store.ts), as it is today. */
    async function saveToday(row: Row): Promise<boolean> {
      return withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        const rows = await c.query(
          `insert into auth.subscription
             (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats,
              period_start, period_end, cancel_at_period_end, canceled_at, ended_at, billing_interval)
           values ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           on conflict (stripe_subscription_id) do update set
             stripe_customer_id = coalesce(excluded.stripe_customer_id, auth.subscription.stripe_customer_id),
             status = excluded.status,
             seats = excluded.seats,
             period_start = excluded.period_start,
             period_end = excluded.period_end,
             cancel_at_period_end = excluded.cancel_at_period_end,
             canceled_at = excluded.canceled_at,
             ended_at = excluded.ended_at,
             billing_interval = excluded.billing_interval
           where auth.subscription.reference_id = excluded.reference_id
           returning id`,
          [
            row.id,
            row.plan,
            row.reference_id,
            row.stripe_subscription_id,
            row.stripe_customer_id,
            row.status,
            row.seats,
            row.period_start,
            row.period_end,
            row.cancel_at_period_end,
            row.canceled_at,
            row.ended_at,
            row.billing_interval,
          ],
        );
        if (rows.length > 0 && row.stripe_customer_id) {
          await c.query(
            `update auth.organization set stripe_customer_id = $2
              where id = $1::uuid and stripe_customer_id is null`,
            [row.reference_id, row.stripe_customer_id],
          );
        }
        await c.query('commit');
        return rows.length > 0;
      });
    }
    /** The subscription of a Stripe id and its organization's customer, without the ids. */
    async function state(stripeId: string, org: string): Promise<Row> {
      const [sub] = await sql(
        `select plan, stripe_customer_id, status, seats, period_start, period_end,
                cancel_at_period_end, canceled_at, ended_at, billing_interval,
                reference_id = $2::uuid as own
           from auth.subscription where stripe_subscription_id = $1`,
        [stripeId, org],
      );
      const [o] = await sql(
        'select stripe_customer_id from auth.organization where id = $1::uuid',
        [org],
      );
      return { sub, customer: o?.stripe_customer_id };
    }

    it('auth_subscription_save matches the upsert of store.ts, step by step', async () => {
      const today = { org: await insertOrg('save-today'), other: await insertOrg('save-today-x') };
      const fn = { org: await insertOrg('save-fn'), other: await insertOrg('save-fn-x') };
      // One customer id for both organizations: the column is not unique.
      const customer = `cus_af_save_${RUN}`;
      const steps: Row[] = [
        // First save: inserted, the organization gets the customer.
        { stripe_customer_id: customer, status: 'trialing', seats: 2 },
        // A later event without a customer id keeps the stored one.
        { status: 'active', seats: 5, cancel_at_period_end: true },
        // Ended: nulls overwrite, as in the upsert.
        {
          status: 'canceled',
          seats: 5,
          period_start: null,
          canceled_at: '2026-01-15T00:00:00.000Z',
          ended_at: '2026-01-20T00:00:00.000Z',
          billing_interval: null,
        },
      ];
      const stripeToday = `sub_af_today_${RUN}`;
      const stripeFn = `sub_af_fn_${RUN}`;
      for (const [index, step] of steps.entries()) {
        const wrote = await saveToday(saveRow(today.org, stripeToday, step));
        const saved = await call(
          'auth_subscription_save',
          ['jsonb'],
          [json(saveRow(fn.org, stripeFn, step))],
        );
        expect(saved.length === 1, `step ${index}`).toBe(wrote);
        expect(saved[0]?.stripe_subscription_id, `step ${index}`).toBe(stripeFn);
        expect(await state(stripeFn, fn.org), `step ${index}`).toEqual(
          await state(stripeToday, today.org),
        );
      }
      expect(await state(stripeFn, fn.org)).toMatchObject({
        sub: { stripe_customer_id: customer, status: 'canceled', own: true },
        customer,
      });
      // Another organization saving the same Stripe subscription writes nothing.
      const before = await state(stripeFn, fn.org);
      expect(await saveToday(saveRow(today.other, stripeToday, { status: 'active' }))).toBe(false);
      expect(
        await call(
          'auth_subscription_save',
          ['jsonb'],
          [json(saveRow(fn.other, stripeFn, { status: 'active', stripe_customer_id: 'cus_x' }))],
        ),
      ).toEqual([]);
      expect(await state(stripeFn, fn.org)).toEqual(before);
      const [otherOrg] = await call('auth_organization_get', ['uuid[]'], [array([fn.other])]);
      expect(otherOrg?.stripe_customer_id).toBeNull();
    });

    it("auth_subscription_save keeps an organization's customer id once it has one", async () => {
      const org = await insertOrg('save-keep', `cus_af_keep_${RUN}`);
      const [row] = await call(
        'auth_subscription_save',
        ['jsonb'],
        [json(saveRow(org, `sub_af_keep_${RUN}`, { stripe_customer_id: 'cus_af_new' }))],
      );
      expect(row).toMatchObject({ reference_id: org, stripe_customer_id: 'cus_af_new' });
      const [o] = await call('auth_organization_get', ['uuid[]'], [array([org])]);
      expect(o?.stripe_customer_id).toBe(`cus_af_keep_${RUN}`);
    });

    it('auth_subscription_save never changes the id, plan or reference_id of a stored subscription', async () => {
      const org = await insertOrg('save-fixed');
      const other = await insertOrg('save-fixed-x');
      const stripeId = `sub_af_fixed_${RUN}`;
      const first = saveRow(org, stripeId, { seats: 2 });
      const [stored] = await call('auth_subscription_save', ['jsonb'], [json(first)]);
      expect(stored).toMatchObject({ id: first.id, plan: 'af', reference_id: org, seats: 2 });
      // The same organization again, with another id and plan: the changing columns only.
      const [again] = await call(
        'auth_subscription_save',
        ['jsonb'],
        [json(saveRow(org, stripeId, { plan: 'af-other', seats: 9 }))],
      );
      expect(again).toMatchObject({ id: first.id, plan: 'af', reference_id: org, seats: 9 });
      // Another organization naming the stored row's own id: refused or ignored, never moved.
      const moved = saveRow(other, stripeId, { id: first.id, plan: 'af-other', seats: 50 });
      expect(await call('auth_subscription_save', ['jsonb'], [json(moved)])).toEqual([]);
      const rows = await sql(
        `select id::text as id, plan, reference_id::text as reference_id, seats
           from auth.subscription where stripe_subscription_id = $1`,
        [stripeId],
      );
      expect(rows).toEqual([{ id: first.id, plan: 'af', reference_id: org, seats: 9 }]);
      expect(
        await sql('select 1 from auth.subscription where reference_id = $1::uuid', [other]),
      ).toEqual([]);
      expect(await scalar('auth_subscription_seats', ['uuid'], [other])).toBeNull();
    });

    it('auth_subscription_save accepts only the columns of the upsert and needs a Stripe subscription id', async () => {
      const org = await insertOrg('save-cols');
      for (const column of ['trial_end', 'stripe_schedule_id', 'tenant_id', 'user_id']) {
        const row = saveRow(org, `sub_af_cols_${column}_${RUN}`, {
          [column]: column === 'trial_end' ? at(0) : newId(),
        });
        expect(await refusal('auth_subscription_save', ['jsonb'], [json(row)]), column).toBe(
          'AUTH_COLUMN_NOT_WRITABLE',
        );
      }
      for (const key of [null, '', '%']) {
        expect(
          await call('auth_subscription_save', ['jsonb'], [json(saveRow(org, key as string))]),
          String(key),
        ).toEqual([]);
      }
      expect(await call('auth_subscription_save', ['jsonb'], [null])).toEqual([]);
      expect(
        await sql('select 1 from auth.subscription where reference_id = $1::uuid', [org]),
      ).toEqual([]);
    });

    it('auth_subscription_by_stripe_id returns the subscription of that id only; null, empty and % nothing', async () => {
      const id = await insertSubscription(orgA, { status: 'active', seats: 1 });
      await insertSubscription(orgB, { status: 'active', seats: 1 });
      expect(
        idsOf(await call('auth_subscription_by_stripe_id', ['text'], [`sub_af_${id}`])),
      ).toEqual([id]);
      for (const key of [null, '', '%', 'sub_af_%']) {
        expect(await call('auth_subscription_by_stripe_id', ['text'], [key]), String(key)).toEqual(
          [],
        );
      }
    });

    it('auth_subscription_seats answers the quantity of the newest seated subscription of its tenant', async () => {
      const org = await insertOrg('seats');
      expect(await scalar('auth_subscription_seats', ['uuid'], [org])).toBeNull();
      await insertSubscription(org, { status: 'active', seats: 4, periodStart: '40 days' });
      await insertSubscription(org, { status: 'past_due', seats: 7, periodStart: '10 days' });
      await insertSubscription(org, { status: 'canceled', seats: 99, periodStart: '1 day' });
      await insertSubscription(org, { status: 'trialing', seats: null, periodStart: '0 days' });
      await insertSubscription(orgB, { status: 'active', seats: 50 });
      expect(await scalar('auth_subscription_seats', ['uuid'], [org])).toBe(7);
      expect(await scalar('auth_subscription_seats', ['uuid'], [null])).toBeNull();
    });

    it("auth_customer_of_tenant answers the organization's customer, else its newest subscription's", async () => {
      const org = await insertOrg('customer');
      expect(await scalar('auth_customer_of_tenant', ['uuid'], [org])).toBeNull();
      await insertSubscription(org, {
        status: 'canceled',
        seats: 1,
        periodStart: '40 days',
        customer: 'cus_af_old',
      });
      await insertSubscription(org, {
        status: 'active',
        seats: 1,
        periodStart: '1 day',
        customer: 'cus_af_new',
      });
      await insertSubscription(orgB, { status: 'active', seats: 1, customer: 'cus_af_b' });
      expect(await scalar('auth_customer_of_tenant', ['uuid'], [org])).toBe('cus_af_new');
      await sql(
        `update auth.organization set stripe_customer_id = 'cus_af_org' where id = $1::uuid`,
        [org],
      );
      expect(await scalar('auth_customer_of_tenant', ['uuid'], [org])).toBe('cus_af_org');
      expect(await scalar('auth_customer_of_tenant', ['uuid'], [null])).toBeNull();
      expect(await scalar('auth_customer_of_tenant', ['uuid'], [newId()])).toBeNull();
    });
  });
});

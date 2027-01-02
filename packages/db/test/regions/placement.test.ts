// Migration platform/3111 (docs/design/part-31.md 2.16, Q31.41): `provision_tenant` gives a tenant
// the region of the signup it provisions, and the trigger `platform.tenants_place` (3002) finds
// the database there or refuses with NO_DATABASE; and the region of a database is fixed. Migration
// platform/4502 joined it with the names of the websites (4500): both hold for one call.
//
// The file has a database of its own (`regionScratch`): it opens `na` and registers databases of
// it. Those are rows only, nothing connects to them. Before each case every one but `main` stops
// accepting, so a case sees the databases it adds and no other.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformApi } from '../../src/contract.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { closeConnections, pollUntil, newTenantId as uuid, withConn } from '../../src/testing.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const PLAN = 'placement_region';
let db: RegionScratch;
let api: PlatformApi;
let admin: PlatformApi;
let offerId = '';

beforeAll(async () => {
  db = await regionScratch();
  api = platformApi('client', db.env);
  admin = platformApi('admin', db.env);
  await db.sql(`insert into platform.plans (key, name) values ($1, 'Regions')`, [PLAN]);
  await db.sql(`update platform.regions set open = true where id = 'na'`);
  offerId = uuid();
  await db.sql(
    `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
     values ($1::uuid, 'plan', $2, 14, false, gen_random_uuid())`,
    [offerId, PLAN],
  );
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await db.sql(`update platform.databases set accepts_new = (id = 'main')`);
});

const short = (id: string): string => id.replaceAll('-', '').slice(-14);

/** Registers a shared database of `region`; its id sorts by `name` within a case. */
async function database(
  opts: { name?: string; region?: string; state?: string; acceptsNew?: boolean } = {},
): Promise<string> {
  const id = `${opts.name ?? 'd'}${short(uuid())}`;
  await db.sql(
    `insert into platform.databases (id, region, state, accepts_new) values ($1, $2, $3, $4)`,
    [id, opts.region ?? 'na', opts.state ?? 'active', opts.acceptsNew ?? true],
  );
  return id;
}

interface Made {
  id: string;
  subdomain: string;
}
type Way = 'started' | 'paid' | 'trial' | 'staff';

/** A signup for `region`, made as the application makes it and brought to `way`. */
async function signup(
  way: Way,
  region: string,
  who: { email?: string; subdomain?: string } = {},
): Promise<Made> {
  const id = uuid();
  const subdomain = who.subdomain ?? `s${short(id)}`;
  const input = {
    id,
    email: who.email ?? `${short(id)}@example.test`,
    userId: uuid(),
    companyName: 'Placement',
    subdomain,
    planKey: PLAN,
    seats: 1,
  };
  if (way === 'staff') await admin.signup_create_staff(input);
  else await api.signup_create(input);
  if (region !== 'eu') await api.signup_set_region(id, region);
  if (way === 'paid') await api.signup_mark_paid(id);
  if (way === 'trial') {
    await db.sql('update platform.signups set trial_offer_id = $2::uuid where id = $1::uuid', [
      id,
      offerId,
    ]);
    expect(await api.signup_mark_trial(id, `ip-${id}`)).toBe(true);
  }
  return { id, subdomain };
}

const provision = (s: Made, tenantId = uuid(), via = api): Promise<string> =>
  via.provision_tenant(s.id, tenantId, uuid(), `${s.subdomain}.erp.test`);

/** Where a tenant landed, and the region of that database. */
const placeOf = async (tenantId: string): Promise<unknown> =>
  (
    await db.sql(
      `select t.region, t.database_id as "on", d.region as "databaseRegion"
         from platform.tenants t join platform.databases d on d.id = t.database_id
        where t.id = $1::uuid`,
      [tenantId],
    )
  )[0];
const inNa = (on: string) => ({ region: 'na', on, databaseRegion: 'na' });
const IN_MAIN = { region: 'eu', on: 'main', databaseRegion: 'eu' };

/** The whole row of a signup. */
const rowOf = async (id: string): Promise<unknown> =>
  (await db.sql('select to_jsonb(s) as row from platform.signups s where id = $1::uuid', [id]))[0]
    ?.row;

/** Every tenant-side row of a subdomain; `provision_tenant` writes both or none. */
const tenantsNamed = async (subdomain: string): Promise<number> =>
  Number(
    (
      await db.sql<{ n: number }>(
        `select ((select count(*) from platform.tenants where subdomain = $1)
               + (select count(*) from platform.tenant_domains where hostname = $1 || '.erp.test')
              )::int as n`,
        [subdomain],
      )
    )[0]?.n,
  );

const codeOf = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'resolved',
    (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
  );

/** Waits until one other session of this database is blocked by the scratch connection. */
const untilOneWaits = () =>
  pollUntil(async () => {
    const [row] = await db.sql(
      `select count(*)::int as n from pg_stat_activity a
        where a.datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(a.pid))`,
    );
    return row?.n === 1;
  });

/** Runs `held` in an open transaction, starts `call` beside it, commits; what `call` answered. */
async function beside<T>(held: () => Promise<unknown>, call: () => Promise<T>): Promise<T> {
  await db.sql('begin');
  let ended = false;
  try {
    await held();
    const answer = call();
    // A rejection is read by the caller; until then it must not count as unhandled.
    answer.catch(() => {});
    await untilOneWaits();
    await db.sql('commit');
    ended = true;
    return await answer;
  } finally {
    if (!ended) await db.sql('rollback');
  }
}

describe('provision_tenant places a tenant in the region of its signup (3111)', () => {
  it.each<Way>(['paid', 'trial', 'staff'])(
    'a %s signup for na lands in the accepting database of na',
    async (way) => {
      const na = await database();
      const s = await signup(way, 'na');
      const tenantId = await provision(s, uuid(), way === 'staff' ? admin : api);
      expect(await placeOf(tenantId)).toEqual(inNa(na));
      expect(await rowOf(s.id)).toMatchObject({
        status: 'provisioned',
        region: 'na',
        tenant_id: tenantId,
      });
    },
  );

  it.each<Way>(['paid', 'trial', 'staff'])('a %s signup for eu stays on main', async (way) => {
    await database();
    const tenantId = await provision(await signup(way, 'eu'));
    expect(await placeOf(tenantId)).toEqual(IN_MAIN);
  });

  it('of two accepting databases of na the emptier one', async () => {
    const [a, b] = [await database({ name: 'a' }), await database({ name: 'b' })];
    const next = async () => placeOf(await provision(await signup('paid', 'na')));
    expect(await next(), 'both empty: the lower id').toEqual(inNa(a));
    expect(await next(), 'one tenant and none').toEqual(inNa(b));
    expect(await next(), 'one and one').toEqual(inNa(a));
    expect(await next(), 'two and one').toEqual(inNa(b));
  });

  it.each([
    ['none', null],
    ['a closed one', { acceptsNew: false }],
    ['a draining one', { state: 'draining' }],
  ] as const)(
    '%s: NO_DATABASE, the signup is unchanged and provisioned once a database opens',
    async (_name, only) => {
      if (only) await database(only);
      // An accepting database of another region is no way out.
      await database({ region: 'eu' });
      const s = await signup('paid', 'na');
      const before = await rowOf(s.id);
      expect(await codeOf(provision(s))).toBe('NO_DATABASE');
      expect(await rowOf(s.id)).toEqual(before);
      expect(await tenantsNamed(s.subdomain)).toBe(0);

      const opened = await database();
      const tenantId = await provision(s);
      expect(await placeOf(tenantId)).toEqual(inNa(opened));
      expect(await rowOf(s.id)).toMatchObject({ status: 'provisioned', tenant_id: tenantId });
    },
  );

  it('a tenant without a signup keeps the region of its database', async () => {
    const na = await database();
    const insert = async (on: string) => {
      const id = uuid();
      await db.sql(
        `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key)
         values ($1::uuid, 'No signup', $2, 'active', $3, $4)`,
        [id, `n${short(id)}`, on, PLAN],
      );
      return placeOf(id);
    };
    expect(await insert('main')).toEqual(IN_MAIN);
    expect(await insert(na)).toEqual(inNa(na));
  });

  it.each([
    ['na', 'eu'],
    ['eu', 'na'],
  ])(
    'two waiting signups of one address and name: the one for %s first gets its own region, the one for %s is SUBDOMAIN_TAKEN',
    async (first, second) => {
      const na = await database();
      const who = { email: `two-${first}@example.test`, subdomain: `two${short(uuid())}` };
      // Both exist before either is paid, as `signup_create` allows.
      const made = { [first]: await signup('started', first, who) };
      made[second] = await signup('started', second, who);
      const [one, two] = [made[first], made[second]] as [Made, Made];
      // Paid in the other order: neither the order of making nor of paying decides.
      await api.signup_mark_paid(two.id);
      await api.signup_mark_paid(one.id);
      const tenantId = await provision(one);
      expect(await placeOf(tenantId)).toEqual(first === 'na' ? inNa(na) : IN_MAIN);
      const before = await rowOf(two.id);
      expect(await codeOf(provision(two))).toBe('SUBDOMAIN_TAKEN');
      expect(await rowOf(two.id)).toEqual(before);
      expect(before).toMatchObject({ region: second, status: 'paid' });
    },
  );

  it('signup_set_region beside a running provision_tenant waits and is refused; the tenant stays in na', async () => {
    const na = await database();
    const s = await signup('paid', 'na');
    const tenantId = uuid();
    const answer = await beside(
      () =>
        db.sql('select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4)', [
          s.id,
          tenantId,
          uuid(),
          `${s.subdomain}.erp.test`,
        ]),
      () => codeOf(api.signup_set_region(s.id, 'eu')),
    );
    expect(answer).toBe('SIGNUP_PROVISIONED');
    expect(await rowOf(s.id)).toMatchObject({ region: 'na', status: 'provisioned' });
    expect(await placeOf(tenantId)).toEqual(inNa(na));
  });

  it('provision_tenant beside a running signup_set_region waits and uses the region it stored', async () => {
    const na = await database();
    const s = await signup('paid', 'eu');
    const tenantId = await beside(
      () => db.sql(`select platform_api.signup_set_region($1::uuid, 'na')`, [s.id]),
      () => provision(s),
    );
    expect(await placeOf(tenantId)).toEqual(inNa(na));
  });

  it('twice gives one tenant, also once its database is closed and another is open', async () => {
    const na = await database();
    const s = await signup('paid', 'na');
    const tenantId = await provision(s);
    await db.sql('update platform.databases set accepts_new = false where id = $1', [na]);
    await database();
    expect(await provision(s)).toBe(tenantId);
    expect(await placeOf(tenantId)).toEqual(inNa(na));
    // The tenant and its hostname, once each.
    expect(await tenantsNamed(s.subdomain)).toBe(2);
  });

  // 3111 (the region) and 4500 (the websites) each replaced the body of 2004, so one undid the
  // other until 4502 joined them: both halves are asked of one and the same signup here.
  it.each([
    ['pending', 'custom', null],
    ['active', 'custom', 'now'],
    ['active', 'subdomain', 'now'],
  ] as const)(
    "a signup for na whose name is a website's (%s, %s) is SUBDOMAIN_TAKEN and changes nothing; the name let go, the same call lands in na (4502)",
    async (status, kind, verified) => {
      const na = await database();
      const owner = await provision(await signup('paid', 'eu'));
      const s = await signup('paid', 'na');
      const hostname = `${s.subdomain}.erp.test`;
      await db.sql(
        `insert into platform.site_domains
           (hostname, tenant_id, site_id, kind, status, verified_at, requested_at)
         values ($1, $2::uuid, $3::uuid, $4, $5, $6::timestamptz, now())`,
        [hostname, owner, uuid(), kind, status, verified],
      );
      const before = await rowOf(s.id);
      const tenantId = uuid();
      expect(await codeOf(provision(s, tenantId))).toBe('SUBDOMAIN_TAKEN');
      expect(await rowOf(s.id)).toEqual(before);
      expect(before).toMatchObject({ region: 'na', status: 'paid', tenant_id: null });
      expect(await tenantsNamed(s.subdomain)).toBe(0);
      expect(await placeOf(tenantId)).toBeUndefined();

      await db.sql('delete from platform.site_domains where hostname = $1', [hostname]);
      expect(await provision(s, tenantId)).toBe(tenantId);
      expect(await placeOf(tenantId)).toEqual(inNa(na));
      expect(await rowOf(s.id)).toMatchObject({ status: 'provisioned', region: 'na' });
      expect(await tenantsNamed(s.subdomain)).toBe(2);
    },
  );

  it('the body in the catalog takes the region of the signup', async () => {
    const [row] = await db.sql<{ body: string }>(
      `select p.prosrc as body from pg_proc p
        where p.oid = 'platform_api.provision_tenant(uuid, uuid, uuid, text)'::regprocedure`,
    );
    const keep =
      'platform/3111_provision_tenant_region.sql: a newer provision_tenant must start from its ' +
      'body and keep the line "v_region := v_signup.region;", or a tenant lands outside the ' +
      'region its signup chose';
    // Without its comments, so that a line commented out does not count.
    const code = String(row?.body).replaceAll(/--[^\n]*/g, '');
    expect(code, keep).toMatch(/\bv_region\s*:=\s*v_signup\.region\s*;/);
    expect(code.match(/\bv_region\s*:=|\binto\s+v_region\b/g), keep).toHaveLength(1);
  });
});

describe('the region of a database is fixed (3111)', () => {
  // `withConn` reads the process environment.
  beforeAll(() => {
    for (const [name, value] of Object.entries(db.stub)) vi.stubEnv(name, value);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it.each(['migrator', 'admin'] as const)(
    '%s: a change of the region is refused, another column and the same region pass',
    async (role) => {
      const id = await database();
      const update = (set: string) =>
        withConn(role, 'platform', (c) =>
          c.query(`update platform.databases set ${set} where id = $1`, [id]),
        ).then(
          () => 'accepted',
          (e: unknown) => String((e as Error).message),
        );
      expect(await update(`region = 'eu'`)).toContain('DATABASE_REGION_FIXED');
      expect(await update(`region = 'eu', note = 'both'`)).toContain('DATABASE_REGION_FIXED');
      expect(await update(`note = 'moved'`)).toBe('accepted');
      expect(await update(`region = 'na', accepts_new = false`)).toBe('accepted');
      const rows = await db.sql(
        'select region, note, accepts_new from platform.databases where id = $1',
        [id],
      );
      expect(rows).toEqual([{ region: 'na', note: 'moved', accepts_new: false }]);
    },
  );

  it.each(['migrator', 'admin'] as const)(
    '%s: a row does not give its id away, so another region cannot take it (3114)',
    async (role) => {
      const id = await database();
      const rename = (to: string) =>
        withConn(role, 'platform', (c) =>
          c.query('update platform.databases set id = $2 where id = $1', [id, to]),
        );
      await expect(rename(`${id}x`)).rejects.toThrow('DATABASE_ID_FIXED');
      await expect(rename(id)).resolves.toBeDefined();
      expect(
        await db.sql('select id, region from platform.databases where id like $1', [`${id}%`]),
      ).toEqual([{ id, region: 'na' }]);
    },
  );

  it.each(['migrator', 'admin'] as const)(
    '%s: an id that differs only in case from another one is refused (3115)',
    async (role) => {
      const id = await database();
      const insert = (as: string) =>
        withConn(role, 'platform', (c) =>
          c.query(
            `insert into platform.databases (id, region, state, accepts_new)
             values ($1, 'eu', 'preparing', false)`,
            [as],
          ),
        );
      for (const other of [id.toUpperCase(), `D${id.slice(1)}`]) {
        await expect(insert(other)).rejects.toMatchObject({
          code: '23514',
          constraint_name: 'databases_id_check',
        });
      }
      // The verb is this role's: another id in the form of the commands is taken.
      await expect(insert(`${id}x`)).resolves.toBeDefined();
      expect(
        await db.sql(
          'select id, region from platform.databases where lower(id) like $1 order by id',
          [`${id}%`],
        ),
      ).toEqual([
        { id, region: 'na' },
        { id: `${id}x`, region: 'eu' },
      ]);
    },
  );

  it('admin: a row is not deleted, so an id cannot come back in another region (3113)', async () => {
    const id = await database();
    const remove = withConn('admin', 'platform', (c) =>
      c.query('delete from platform.databases where id = $1', [id]),
    );
    await expect(remove).rejects.toMatchObject({ code: '42501' });
    // Retiring it, what is done instead, stays the staff's.
    await withConn('admin', 'platform', (c) =>
      c.query(
        `update platform.databases set state = 'retired', accepts_new = false where id = $1`,
        [id],
      ),
    );
    expect(
      await db.sql('select region, state from platform.databases where id = $1', [id]),
    ).toEqual([{ region: 'na', state: 'retired' }]);
  });
});

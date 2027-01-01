// The marks of migration platform/3120 (track TS7E, step TS7ES01, Q31.60; docs/design/part-31.md
// 2.23): which change leaves which mark for a tenant of `na` and of `ca` (served by `na`), that the
// same change leaves none for a tenant of the EU, and that marking never makes anybody wait. Each
// change of a table runs in a transaction that is undone, as the migrator (the owner of every
// function of the platform) or as `erp_admin` (staff code writes some of these tables itself).
// Everything lies in databases of this file.
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteTenant } from '../../../server-admin/src/lifecycle/delete.ts';
import { newId } from '../../src/id.ts';
import { LOCAL_SUPERUSER, withConn } from '../../src/testing.ts';
import { markTriggers } from './mark-triggers.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';
import { twoRegions } from './two-regions.ts';

const NOBODY = '00000000-0000-0000-0000-000000000000';
const TABLES = [
  'region_marks',
  'region_pending',
  'region_revocations',
  'region_inbound',
  'region_setups',
  'region_usage_seen',
];
type Region = 'eu' | 'na' | 'ca';
type Role = 'erp_migrator' | 'erp_admin';

let db: RegionScratch;
/** The superuser's connection, which takes the role a change is made as. */
let root: postgres.Sql;

/** A tenant with one row in every table a mark comes from, and what its neighbour has. */
interface Fixture {
  region: Region;
  tenant: string;
  /** Another tenant of the region on the same plan, with an organization and nothing else. */
  other: string;
  user: string;
  otherUser: string;
  session: string;
  token: string;
  plan: string;
  otherPlan: string;
  policy: string;
  offer: string;
  database: string;
  /** Two databases of the region that hold nobody: one with a client credential, one without. */
  spare: string;
  empty: string;
}

const short = (id: string): string => id.replaceAll('-', '').slice(-12);

async function person(): Promise<string> {
  const id = newId();
  await db.sql(`insert into auth."user" (id, name, email) values ($1::uuid, 'Ann', $2)`, [
    id,
    `${short(id)}@example.test`,
  ]);
  return id;
}

async function tenantIn(region: Region, database: string, plan: string): Promise<string> {
  const id = newId();
  await db.sql(
    `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
     values ($1::uuid, 'Marks', $2, $3, $4, $5)`,
    [id, `m${short(id)}`, region, database, plan],
  );
  await db.sql(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'Marks', $2, now())`,
    [id, `m${short(id)}`],
  );
  return id;
}

async function fixture(region: Region): Promise<Fixture> {
  const key = `${region}${short(newId())}`;
  const f: Fixture = {
    region,
    tenant: '',
    other: '',
    user: await person(),
    otherUser: await person(),
    session: newId(),
    token: `token-${key}`,
    plan: `plan-${key}`,
    otherPlan: `other-${key}`,
    policy: `policy-${key}`,
    offer: newId(),
    database: region === 'eu' ? 'main' : `db-${key}`,
    spare: `spare-${key}`,
    empty: `empty-${key}`,
  };
  await db.sql(`insert into platform.billing_policy (key, name) values ($1, 'Marks')`, [f.policy]);
  await db.sql(`insert into platform.plans (key, name) values ($1, 'Marks'), ($2, 'Other')`, [
    f.plan,
    f.otherPlan,
  ]);
  await db.sql(
    `insert into platform.databases (id, region, accepts_new)
     select x, $2, x = $3 from unnest($1::text[]) x on conflict (id) do nothing`,
    [[f.database, f.spare, f.empty], region, f.database],
  );
  await db.sql(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, 'client', 's1', 'k1'), ($1, 'admin', 's1', 'k1')`,
    [f.spare],
  );
  await db.sql(
    `insert into platform.features (key) values ('marks.a'), ('marks.b') on conflict do nothing`,
  );
  await db.sql(
    `insert into platform.plan_features (plan_key, feature_key) values ($1, 'marks.a')`,
    [f.plan],
  );
  await db.sql(
    `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
     values ($1::uuid, 'plan', $2, 14, true, $3::uuid)`,
    [f.offer, f.plan, NOBODY],
  );
  f.tenant = await tenantIn(region, f.database, f.plan);
  f.other = await tenantIn(region, f.database, f.otherPlan);
  await db.sql(
    `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
     values ($1, $2::uuid, 'subdomain', 'active')`,
    [`${key}.erp.test`, f.tenant],
  );
  await db.sql('insert into platform.tenant_overrides (tenant_id) values ($1::uuid)', [f.tenant]);
  await db.sql(
    'insert into platform.tenant_billing (tenant_id, trial_offer_id) values ($1::uuid, $2::uuid)',
    [f.tenant, f.offer],
  );
  await db.sql(
    `insert into auth.subscription (id, plan, reference_id, status, seats)
     values ($1::uuid, $2, $3::uuid, 'active', 3)`,
    [newId(), f.plan, f.tenant],
  );
  await db.sql(
    `insert into auth.member (id, organization_id, user_id, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, now())`,
    [newId(), f.tenant, f.user],
  );
  await db.sql(
    `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
     values ($1::uuid, $2, $3::uuid, $4::uuid, now() + interval '1 day', now())`,
    [f.session, f.token, f.user, f.tenant],
  );
  return f;
}

const markRows = (f: Fixture) => `select case tenant_id when '${f.tenant}' then '' when '${f.other}'
    then 'other ' when '${NOBODY}' then 'region ' else 'stranger ' end || kind || ' ' || region as mark
  from platform.region_marks where id > $1 order by mark`;
const lastMark = async (): Promise<string> =>
  (await db.sql<{ id: string }>('select coalesce(max(id), 0) as id from platform.region_marks'))[0]
    ?.id as string;

/**
 * The marks the statements leave when `role` runs them in one transaction, which is then undone:
 * `<kind> <region>`, before it `other ` for the neighbour and `region ` for the nil uuid. `read`
 * asks something else instead, before the end.
 */
async function leaves(
  f: Fixture,
  statements: string | string[],
  role: Role = 'erp_migrator',
  read: (f: Fixture) => string = markRows,
): Promise<string[]> {
  const before = await lastMark();
  const undo = new Error('undo');
  let marks: string[] = [];
  await root
    .begin(async (tx) => {
      await tx.unsafe(`set local role ${role}`);
      for (const text of [statements].flat()) await tx.unsafe(text);
      await tx.unsafe('reset role');
      const text = read(f);
      const rows = await tx.unsafe(text, text.includes('$1') ? [before] : []);
      marks = rows.map((r) => String(r.mark));
      throw undo;
    })
    .catch((error) => {
      if (error !== undo) throw error;
    });
  return marks;
}

beforeAll(async () => {
  db = await regionScratch();
  const url = new URL(db.stub.MIGRATOR_PLATFORM_DATABASE_URL as string);
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  root = postgres(url.toString(), { max: 1, onnotice: () => {} });
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await root?.end({ timeout: 5 });
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);
afterEach(() => {
  vi.unstubAllEnvs();
});

/** Each column a `when` names: the row it is changed in, and the new value, alone. */
function columnChanges(f: Fixture): Record<string, { set: Record<string, string>; where: string }> {
  const uuid = (id: string) => `'${id}'::uuid`;
  return {
    'platform.tenants': {
      where: `id = '${f.tenant}'`,
      set: {
        name: `'New'`,
        status: `'closed'`,
        region: f.region === 'na' ? `'ca'` : f.region === 'ca' ? `'na'` : `'eu'`,
        database_id: `'${f.spare}'`,
        plan_key: `'${f.otherPlan}'`,
        branding: `'{"colors":{}}'`,
      },
    },
    'platform.tenant_domains': {
      where: `tenant_id = '${f.tenant}'`,
      set: {
        hostname: `'new-' || hostname`,
        tenant_id: uuid(f.other),
        status: `'pending'`,
      },
    },
    'platform.tenant_overrides': {
      where: `tenant_id = '${f.tenant}'`,
      set: {
        tenant_id: uuid(f.other),
        features: `'{"marks.b":true}'`,
        limits: `'{"records":1}'`,
        grace_days: '3',
        grace_until: 'now()',
        shut_days: '9',
        shut_until: 'now()',
        billing_policy: `'${f.policy}'`,
        setting_preset: `'gentle'`,
      },
    },
    'platform.tenant_billing': {
      where: `tenant_id = '${f.tenant}'`,
      set: {
        tenant_id: uuid(f.other),
        billing_user_id: uuid(f.user),
        past_due_since: 'now()',
        trial_ends_at: 'now()',
        trial_offer_id: 'null',
      },
    },
    'platform.plans': {
      where: `key = '${f.plan}'`,
      set: { limits: `'{"records":5}'`, billing_policy: `'${f.policy}'` },
    },
    'platform.plan_features': {
      where: `plan_key = '${f.plan}'`,
      set: { plan_key: `'${f.otherPlan}'`, feature_key: `'marks.b'` },
    },
    'platform.billing_policy': {
      where: `key = 'default'`,
      set: {
        key: `'was-default'`,
        grace_days: '13',
        shut_days: '29',
        trial_readonly_days: '29',
        reminder_days: `'{0}'`,
        readonly_features: `'{core}'`,
      },
    },
    'platform.trial_offers': {
      where: `id = '${f.offer}'`,
      set: { features_off: `'{}'`, limits: `'{}'` },
    },
    'auth.subscription': {
      where: `reference_id = '${f.tenant}'`,
      set: {
        id: uuid(newId()),
        reference_id: uuid(f.other),
        status: `'canceled'`,
        period_start: 'now()',
        trial_start: 'now()',
        trial_end: 'now()',
        seats: '4',
      },
    },
    'auth.member': {
      where: `organization_id = '${f.tenant}'`,
      set: { organization_id: uuid(f.other), user_id: uuid(f.otherUser) },
    },
    'auth.user': {
      where: `id = '${f.user}'`,
      set: { name: `'Bea'`, email: `'new-' || email`, two_factor_enabled: 'true' },
    },
    'auth.session': {
      where: `id = '${f.session}'`,
      set: {
        expires_at: `now() + interval '2 days'`,
        methods: `'{passkey}'`,
        pending: `'totp'`,
        idle_seconds: '900',
        absolute_expires_at: 'now()',
        authenticated_at: 'now()',
        remember: 'true',
        host: `'new.erp.test'`,
        token: `'new-' || token`,
        user_id: uuid(f.otherUser),
        support_staff_id: uuid(newId()),
        tenant_id: uuid(f.other),
      },
    },
    'platform.databases': {
      where: `id = '${f.spare}'`,
      set: { kind: `'dedicated'`, host: `'neon'`, state: `'disabled'` },
    },
    'platform.database_credentials': {
      where: `database_id = '${f.spare}' and role = 'client'`,
      set: { database_id: `'${f.empty}'`, role: `'other'`, sealed: `'s2'` },
    },
  };
}

/** The marks of a change of one column where they are not simply the kind of the table. */
function columnMarks(table: string, column: string): string[] {
  const kind =
    { 'auth.member': 'members', 'auth.session': 'sessions' }[table] ??
    (table.startsWith('platform.database') ? 'region databases' : 'tenant');
  if (table === 'auth.user') return ['members', 'sessions'];
  if (table === 'auth.session' && column === 'tenant_id') return ['other sessions', 'revocations'];
  if (table === 'platform.plan_features' && column === 'plan_key')
    return ['other tenant', 'tenant'];
  if (table === 'platform.billing_policy') return ['other tenant', 'tenant'];
  if (/^(?:tenant_id|organization_id|reference_id)$/.test(column)) return [`other ${kind}`, kind];
  return [kind];
}

/** Inserts and deletes, and the changes that are not of one column. `staff`: also as erp_admin. */
function rowChanges(f: Fixture): [name: string, staff: boolean, string | string[], string[]][] {
  const { tenant: t, other: o } = f;
  return [
    [
      'a tenant that is created',
      true,
      `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       values ('${newId()}', 'New', 'new-marks', '${f.region}', '${f.database}', '${f.plan}')`,
      ['stranger tenant'],
    ],
    [
      'a domain added',
      true,
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
       values ('added.example', '${t}', 'custom', 'pending')`,
      ['tenant'],
    ],
    [
      'a domain removed',
      true,
      `delete from platform.tenant_domains where tenant_id = '${t}'`,
      ['tenant'],
    ],
    [
      'overrides added',
      true,
      `insert into platform.tenant_overrides (tenant_id) values ('${o}')`,
      ['other tenant'],
    ],
    [
      'overrides removed',
      true,
      `delete from platform.tenant_overrides where tenant_id = '${t}'`,
      ['tenant'],
    ],
    [
      'billing added',
      true,
      `insert into platform.tenant_billing (tenant_id) values ('${o}')`,
      ['other tenant'],
    ],
    [
      'billing removed',
      true,
      `delete from platform.tenant_billing where tenant_id = '${t}'`,
      ['tenant'],
    ],
    [
      'a feature given to the plan',
      true,
      `insert into platform.plan_features (plan_key, feature_key) values ('${f.plan}', 'marks.b')`,
      ['tenant'],
    ],
    [
      'a feature taken from the plan',
      true,
      `delete from platform.plan_features where plan_key = '${f.plan}'`,
      ['tenant'],
    ],
    [
      'the default policy removed and put back',
      true,
      [
        `delete from platform.billing_policy where key = 'default'`,
        `insert into platform.billing_policy (key, name) values ('default', 'Default')`,
      ],
      ['other tenant', 'other tenant', 'tenant', 'tenant'],
    ],
    [
      'a subscription added',
      true,
      `insert into auth.subscription (id, plan, reference_id) values ('${newId()}', 'x', '${o}')`,
      ['other tenant'],
    ],
    [
      'a subscription removed',
      true,
      `delete from auth.subscription where reference_id = '${t}'`,
      ['tenant'],
    ],
    [
      'a member added',
      true,
      `insert into auth.member (id, organization_id, user_id, created_at)
       values ('${newId()}', '${o}', '${f.user}', now())`,
      ['other members'],
    ],
    [
      'a member removed',
      true,
      `delete from auth.member where organization_id = '${t}'`,
      ['members'],
    ],
    [
      'a session begun',
      true,
      `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
       values ('${newId()}', 'begun', '${f.user}', '${o}', now(), now())`,
      ['other sessions'],
    ],
    ['a session ended', true, `delete from auth.session where tenant_id = '${t}'`, ['revocations']],
    [
      'a database registered',
      false,
      `insert into platform.databases (id, region) values ('more-marks', '${f.region}')`,
      ['region databases'],
    ],
    [
      'a database removed',
      false,
      `delete from platform.databases where id = '${f.empty}'`,
      ['region databases'],
    ],
    [
      'the credential of the client added',
      false,
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ('${f.empty}', 'client', 's', 'k')`,
      ['region databases'],
    ],
    [
      'the credential of the client removed, not that of the admin',
      false,
      `delete from platform.database_credentials where database_id = '${f.spare}'`,
      ['region databases'],
    ],
    [
      'a setup asked for',
      false,
      `insert into platform.region_setups (tenant_id, region, setup) values ('${t}', 'na', '{}')`,
      ['tenant'],
    ],
    // What a region does not get.
    [
      'a tenant saved unchanged',
      true,
      `update platform.tenants set name = name where id = '${t}'`,
      [],
    ],
    [
      'the stored copy of the billing state',
      true,
      `update platform.tenant_billing set state = 'shut', state_since = now(), updated_at = now()
        where tenant_id = '${t}'`,
      [],
    ],
    [
      'who overrode and why',
      true,
      `update platform.tenant_overrides set override_reason = 'x', override_at = now(),
              override_by = '${NOBODY}' where tenant_id = '${t}'`,
      [],
    ],
    [
      'how a plan is sold',
      true,
      `update platform.plans set name = 'x', sort = 3, public = true where key = '${f.plan}'`,
      [],
    ],
    [
      'the credential of the admin',
      false,
      `update platform.database_credentials set sealed = 's2'
        where database_id = '${f.spare}' and role = 'admin'`,
      [],
    ],
    [
      'the measured size of a database',
      true,
      `update platform.databases set size_bytes = 1, size_measured_at = now(), updated_at = now()
        where id = '${f.spare}'`,
      [],
    ],
    [
      'the last use of a database',
      true,
      `update platform.databases set touched_at = now() where id = '${f.spare}'`,
      [],
    ],
    [
      'a role of a member',
      true,
      `update auth.member set role = 'owner' where organization_id = '${t}'`,
      [],
    ],
    [
      'everything at once in a transaction a region asked for',
      false,
      [
        `select set_config('erp.region_quiet', '1', true)`,
        `update auth.session set expires_at = now() where tenant_id = '${t}'`,
        `update auth."user" set name = 'Quiet' where id = '${f.user}'`,
        `update platform.plans set limits = '{"records":7}' where key = '${f.plan}'`,
        `update platform.billing_policy set grace_days = 12 where key = 'default'`,
        `update platform.trial_offers set limits = '{}' where id = '${f.offer}'`,
        `update platform.databases set host = 'neon' where id = '${f.spare}'`,
        `delete from auth.session where tenant_id = '${t}'`,
        `update platform.tenants set region = 'eu' where id = '${t}'`,
      ],
      [],
    ],
  ];
}

/** Every change of a tenant of `region` and the marks it leaves; `told`: none for the EU. */
function changesOf(region: Region): void {
  let f: Fixture;
  const told = (marks: string[]): string[] =>
    region === 'eu' ? [] : marks.map((m) => `${m} na`).sort();

  beforeAll(async () => {
    f = await fixture(region);
  }, SCRATCH_TIMEOUT_MS);

  it('each column a trigger compares, changed alone', async () => {
    const changes = columnChanges(f);
    const compared: Record<string, string[]> = {};
    for (const t of await markTriggers(db.sql)) {
      if (t.compares) compared[t.table] = [...t.compares].sort();
    }
    // The table of changes above names exactly the columns of the catalog.
    expect(
      Object.fromEntries(Object.entries(changes).map(([t, c]) => [t, Object.keys(c.set).sort()])),
    ).toEqual(compared);

    const got: Record<string, string[]> = {};
    const expected: Record<string, string[]> = {};
    for (const [table, { set, where }] of Object.entries(changes)) {
      for (const [column, value] of Object.entries(set)) {
        for (const role of ['erp_migrator', 'erp_admin'] as const) {
          // Staff code holds nothing on the credentials.
          if (table === 'platform.database_credentials' && role === 'erp_admin') continue;
          const name = `${role} ${table}.${column}`;
          const target = table === 'auth.user' ? 'auth."user"' : table;
          got[name] = await leaves(
            f,
            `update ${target} set ${column} = ${value} where ${where}`,
            role,
          );
          expected[name] = told(columnMarks(table, column));
        }
      }
    }
    expect(got).toEqual(expected);
  });

  it('rows that come and go, and changes a region does not get', async () => {
    const got: Record<string, string[]> = {};
    const expected: Record<string, string[]> = {};
    for (const [name, staff, statements, marks] of rowChanges(f)) {
      for (const role of staff
        ? (['erp_migrator', 'erp_admin'] as const)
        : ['erp_migrator' as const]) {
        got[`${role}: ${name}`] = await leaves(f, statements, role);
        expected[`${role}: ${name}`] = told(marks);
      }
    }
    expect(got).toEqual(expected);
  });

  it('the deletion of the tenant’s rows, in either order, and what is kept of it', async () => {
    const { tenant: t } = f;
    const left = () => `select 'setup' as mark from platform.region_setups where tenant_id = '${t}'
      union all select 'seen' from platform.region_usage_seen where tenant_id = '${t}'
      union all select 'revocation' from platform.region_revocations where tenant_id = '${t}'`;
    const platform = [
      `delete from platform.tenant_domains where tenant_id = '${t}'`,
      `delete from platform.tenant_overrides where tenant_id = '${t}'`,
      `delete from platform.tenant_billing where tenant_id = '${t}'`,
      `delete from platform.tenants where id = '${t}'`,
    ];
    const auth = [
      `delete from auth.subscription where reference_id = '${t}'`,
      `delete from auth.member where organization_id = '${t}'`,
      `delete from auth.session where tenant_id = '${t}'`,
    ];
    const noted = [
      `insert into platform.region_setups (tenant_id, region, setup) values ('${t}', 'na', '{}')`,
      `insert into platform.region_usage_seen values ('${t}', '2026-12-25', 'api_calls', 4)`,
    ];
    // The tenant's own row last, as `deleteTenant` does it: the marks before it stay marks.
    expect(await leaves(f, [...auth, ...platform], 'erp_admin')).toEqual(
      told(['members', 'removed', 'revocations', 'tenant', 'tenant', 'tenant', 'tenant']),
    );
    expect(await leaves(f, [...noted, ...auth], 'erp_migrator', left)).toEqual(
      region === 'eu' ? ['setup', 'seen'] : ['setup', 'seen', 'revocation'],
    );
    expect(await leaves(f, [...noted, ...auth, ...platform], 'erp_migrator', left)).toEqual([]);
    // First: the rows that go afterwards name a tenant that is gone, and nothing is raised.
    expect(await leaves(f, [...platform, ...auth], 'erp_admin')).toEqual(
      told(['removed', 'tenant', 'tenant', 'tenant']),
    );
    expect(await leaves(f, [...noted, ...platform, ...auth], 'erp_migrator', left)).toEqual([]);
  });
}

describe('a tenant of the EU leaves no mark', () => {
  changesOf('eu');

  it('and none was ever written while every tenant was in the EU', async () => {
    expect(await db.sql('select * from platform.region_marks')).toEqual([]);
    expect(await db.sql('select * from platform.region_revocations')).toEqual([]);
  });
});

describe.each(['na', 'ca'] as const)('a tenant of %s, served by na, leaves', (region) => {
  // The default policy concerns every tenant: the tenants of the region before it are gone.
  beforeAll(async () => {
    await db.sql(`delete from auth.session`);
    await db.sql(`delete from auth.member`);
    await db.sql(`delete from auth.subscription`);
    for (const table of ['tenant_domains', 'tenant_overrides', 'tenant_billing']) {
      await db.sql(`delete from platform.${table}`);
    }
    await db.sql(`delete from platform.tenants where region <> 'eu'`);
  });
  changesOf(region);
});

describe('a regional tenant', () => {
  let f: Fixture;
  const count = async (): Promise<number> =>
    Number((await db.sql<{ n: string }>('select count(*) as n from platform.region_marks'))[0]?.n);

  beforeAll(async () => {
    await db.sql(
      `insert into platform.regions (id, serving_region) values ('ap', 'ap') on conflict do nothing`,
    );
    f = await fixture('na');
  }, SCRATCH_TIMEOUT_MS);

  it('that moves: removed for the old serving region, everything for the new', async () => {
    const to = (region: string) =>
      leaves(f, `update platform.tenants set region = '${region}' where id = '${f.tenant}'`);
    expect(await to('ap')).toEqual(['members ap', 'removed na', 'sessions ap', 'tenant ap']);
    expect(await to('ca')).toEqual(['tenant na']);
    expect(await to('eu')).toEqual(['removed na']);
    expect(
      await leaves(f, [
        `update platform.tenants set region = 'eu' where id = '${f.tenant}'`,
        `update platform.tenants set region = 'ca' where id = '${f.tenant}'`,
      ]),
    ).toEqual(['members na', 'removed na', 'sessions na', 'tenant na']);
  });

  it('that moves takes its setup along, and has none any more in the EU', async () => {
    const t = f.tenant;
    const setups = () => `select s.region || ' ' || (s.setup ->> 'n') as mark
      from platform.region_setups s where s.tenant_id = '${t}'`;
    const after = (...regions: string[]) =>
      leaves(
        f,
        [
          `insert into platform.region_setups (tenant_id, region, setup) values ('${t}', 'na', '{"n":1}')`,
          ...regions.map((r) => `update platform.tenants set region = '${r}' where id = '${t}'`),
        ],
        'erp_migrator',
        setups,
      );
    expect(await after('ap')).toEqual(['ap 1']);
    // Served by `na` as before: the same setup.
    expect(await after('ca')).toEqual(['na 1']);
    expect(await after('ap', 'na')).toEqual(['na 1']);
    expect(await after('eu')).toEqual([]);
  });

  it('that moves: a session ended before stays noted for the old region until it is settled there', async () => {
    const t = f.tenant;
    const ended = newId();
    const begin = (id: string) => `insert into auth.session
         (id, token, user_id, tenant_id, expires_at, updated_at)
       values ('${id}', '${id}', '${f.user}', '${t}', now(), now())`;
    const noted = () => `select (r.session_id = '${ended}')::text || ' ' || r.region as mark
      from platform.region_revocations r where r.tenant_id = '${t}' order by 1`;
    const done = (region: string, ids: string) =>
      `select platform_api.region_pending_done('${t}', 'revocations', '${region}', now(), ${ids})`;
    const move = (region: string) =>
      `update platform.tenants set region = '${region}' where id = '${t}'`;
    const before = [begin(ended), `delete from auth.session where id = '${ended}'`];
    const left = (...then: string[]) => leaves(f, [...before, ...then], 'erp_migrator', noted);

    expect(await left(move('ap'))).toEqual(['true na']);
    expect(await left(move('ap'), done('na', 'null'))).toEqual([]);
    expect(await left(move('eu'), done('na', 'null'))).toEqual([]);
    // Served there still, or again: the body was not `removed`, and nothing is settled by mistake.
    expect(await left(done('na', 'null'))).toEqual(['true na']);
    expect(await left(move('ap'), move('na'), done('na', 'null'))).toEqual(['true na']);
    // The new region settles its own alone, also when it is given the old one's id.
    const other = newId();
    expect(
      await left(
        move('ap'),
        begin(other),
        `delete from auth.session where id = '${other}'`,
        done('ap', `array['${ended}', '${other}']::uuid[]`),
      ),
    ).toEqual(['true na']);
  });

  it('keeps the region that serves it: `serving_region` is fixed while anything lies in a region', async () => {
    const inUse = (statements: string[]) =>
      leaves(f, statements).then(
        () => 'changed',
        (error: Error) => error.message,
      );
    const serve = (region: string, by: string) =>
      `update platform.regions set serving_region = '${by}' where id = '${region}'`;
    const add = `insert into platform.regions (id, serving_region) values ('mx', 'na')`;
    const database = `insert into platform.databases (id, region) values ('mx1', 'mx')`;
    const tenant = `update platform.tenants set region = 'mx' where id = '${f.tenant}'`;
    expect(await inUse([serve('na', 'eu')])).toBe('REGION_IN_USE');
    expect(await inUse([add, serve('mx', 'mx')])).toBe('changed');
    expect(await inUse([add, database, serve('mx', 'mx')])).toBe('REGION_IN_USE');
    expect(await inUse([add, tenant, serve('mx', 'mx')])).toBe('REGION_IN_USE');
    // The same value, and another column, pass.
    expect(
      await inUse([
        add,
        database,
        serve('mx', 'na'),
        `update platform.regions set open = true where id = 'mx'`,
      ]),
    ).toBe('changed');
  });

  it('on a policy by its plan or its own overrides is marked when that policy changes', async () => {
    const change = `update platform.billing_policy set grace_days = 5 where key = '${f.policy}'`;
    expect(await leaves(f, change)).toEqual([]);
    expect(
      await leaves(f, [
        `update platform.plans set billing_policy = '${f.policy}' where key = '${f.plan}'`,
        change,
      ]),
    ).toEqual(['tenant na', 'tenant na']);
    expect(
      await leaves(f, [
        `insert into platform.tenant_overrides (tenant_id, billing_policy) values ('${f.other}', '${f.policy}')`,
        change,
      ]),
    ).toEqual(['other tenant na', 'other tenant na']);
  });

  it('notes a session that ended, by its id, and nothing in a quiet transaction', async () => {
    const noted = () => `select session_id || ' ' || region as mark from platform.region_revocations
      where tenant_id = '${f.tenant}'`;
    const end = `delete from auth.session where id = '${f.session}'`;
    expect(await leaves(f, end, 'erp_admin', noted)).toEqual([`${f.session} na`]);
    const quiet = `select set_config('erp.region_quiet', '1', true)`;
    expect(await leaves(f, [quiet, end], 'erp_admin', noted)).toEqual([]);
    expect(await leaves(f, [quiet, end], 'erp_admin')).toEqual([]);
  });

  it('leaves no mark for a change that is rolled back, and one for a change that is not', async () => {
    const before = await count();
    const rename = (name: string) =>
      db.sql('update platform.tenants set name = $2 where id = $1::uuid', [f.tenant, name]);
    await db.sql('begin');
    await rename('Rolled back');
    expect(await count()).toBe(before + 1);
    await db.sql('rollback');
    expect(await count()).toBe(before);
    await rename('Kept');
    expect(await count()).toBe(before + 1);
  });

  it('is marked by two transactions in opposite orders, and neither waits', async () => {
    const before = await count();
    await withConn(
      'migrator',
      'platform',
      (one) =>
        withConn(
          'migrator',
          'platform',
          async (two) => {
            for (const c of [one, two]) {
              await c.query('begin');
              // A wait of any length would end in an error here.
              await c.query(`set local lock_timeout = '1ms'`);
            }
            const mark = (c: typeof one, tenant: string) =>
              c.query(
                `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
                 values ($1::uuid, $1, $2::uuid, $3::uuid, now(), now())`,
                [newId(), c === one ? f.user : f.otherUser, tenant],
              );
            await mark(one, f.tenant);
            await mark(two, f.other);
            await mark(one, f.other);
            await mark(two, f.tenant);
            await two.query('commit');
            await one.query('commit');
          },
          db.env,
        ),
      db.env,
    );
    expect(await count()).toBe(before + 4);
  });
});

describe('the functions of the sign-in and the signup', () => {
  let eu: Fixture;
  let na: Fixture;
  const client = <T extends object>(text: string, params: unknown[]): Promise<T[]> =>
    withConn('client', 'platform', (c) => c.query(text, params) as Promise<T[]>, db.env);
  /** The marks a committed call leaves. */
  const during = async (call: () => Promise<unknown>): Promise<string[]> => {
    const before = await lastMark();
    await call();
    return (await db.sql<{ mark: string }>(markRows(na), [before])).map((r) => r.mark);
  };
  const signIn = (user: string, tenant: string | null) => {
    const id = newId();
    return client<{ r: { id: string } }>(
      'select platform_api.auth_session_insert($1::text::jsonb) as r',
      [
        JSON.stringify({
          id,
          token: `signed-in-${id}`,
          user_id: user,
          tenant_id: tenant,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          updated_at: new Date().toISOString(),
        }),
      ],
    );
  };

  beforeAll(async () => {
    eu = await fixture('eu');
    na = await fixture('na');
  }, SCRATCH_TIMEOUT_MS);

  it('a sign-in at the platform address and one of an EU tenant succeed and mark nothing', async () => {
    expect(
      await during(async () => {
        expect(await signIn(eu.user, null)).toHaveLength(1);
        expect(await signIn(eu.user, eu.tenant)).toHaveLength(1);
        // A tenant that is gone, as after a deletion.
        expect(await signIn(eu.user, newId())).toHaveLength(1);
      }),
    ).toEqual([]);
    expect(await during(() => signIn(na.user, na.tenant))).toEqual(['sessions na']);
  });

  it('a session that is touched is marked; another active organization is not', async () => {
    const update = (patch: object) => () =>
      client('select platform_api.auth_session_update($1, $2::text::jsonb)', [
        na.token,
        JSON.stringify(patch),
      ]);
    const updated_at = new Date().toISOString();
    expect(await during(update({ active_organization_id: na.other, updated_at }))).toEqual([]);
    await db.sql(
      `update auth.session set expires_at = now() + interval '1 hour', idle_seconds = 864000,
              absolute_expires_at = now() + interval '90 days' where id = $1::uuid`,
      [na.session],
    );
    expect(
      await during(async () => {
        const [row] = await client<{ at: unknown }>(
          'select platform_api.signin_session_touch($1) as at',
          [na.token],
        );
        expect(row?.at).toBeTruthy();
      }),
    ).toEqual(['sessions na']);
  });

  it('a new name of a person is marked, a new picture is not', async () => {
    const update = (patch: object) => () =>
      client('select platform_api.auth_user_update($1::uuid, $2::text::jsonb)', [
        na.user,
        JSON.stringify(patch),
      ]);
    const image = 'https://example.test/me.png';
    const updated_at = new Date().toISOString();
    expect(await during(update({ name: 'Ann', image, updated_at }))).toEqual([]);
    expect(await during(update({ name: 'Cleo', updated_at }))).toEqual([
      'members na',
      'sessions na',
    ]);
  });

  it('a signup with an offer other regional tenants came with leaves nothing', async () => {
    const signup = newId();
    const tenant = newId();
    await db.sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id)
       values ($1::uuid, $2, $3::uuid, 'Offer', $4, $5, 1, 'paid', $6::uuid)`,
      [signup, 'offer@example.test', eu.user, `o${short(signup)}`, na.plan, na.offer],
    );
    const uses = async () =>
      (
        await db.sql<{ uses: number }>(
          'select uses from platform.trial_offers where id = $1::uuid',
          [na.offer],
        )
      )[0]?.uses;
    expect(await uses()).toBe(0);
    expect(
      await during(() =>
        client('select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4)', [
          signup,
          tenant,
          eu.user,
          `o${short(signup)}.erp.test`,
        ]),
      ),
    ).toEqual([]);
    expect(await uses()).toBe(1);
  });
});

describe('the cost and the rights', () => {
  it('region_mark finds the tenant by its primary key and reads nothing else for the EU', async () => {
    // Enough tenants that the planner has a choice.
    await db.sql(
      `insert into platform.plans (key, name) values ('many', 'Many') on conflict do nothing`,
    );
    await db.sql(
      `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select gen_random_uuid(), 'Many', 'many' || n, 'eu', 'main', 'many' from generate_series(1, 3000) n`,
    );
    await db.sql('analyze platform.tenants');
    const [mark] = await db.sql<{ src: string }>(
      `select prosrc as src from pg_proc where oid = 'platform.region_mark(uuid,text,text)'::regprocedure`,
    );
    expect(mark?.src).toContain('platform.region_of_tenant(p_tenant_id)');
    const [found] = await db.sql<{ src: string }>(
      `select prosrc as src from pg_proc where oid = 'platform.region_of_tenant(uuid)'::regprocedure`,
    );
    const read = /select t\.region into v_region (from [^;]+);/.exec(found?.src ?? '')?.[1];
    if (!read) throw new Error('region_of_tenant no longer reads the region this way');
    const plan = await db.sql(
      `explain (costs off) select t.region ${read.replace('p_tenant_id', `'${newId()}'::uuid`)}`,
    );
    const text = plan.map((r) => Object.values(r)[0]).join('\n');
    expect(text).toContain('Index Scan using tenants_pkey on tenants t');
    expect(text).not.toContain('Seq Scan');

    // The same by the counters of the transaction, for a whole call on a connection of its own.
    const [eu] = await db.sql<{ id: string }>(
      `select id from platform.tenants where region = 'eu' limit 1`,
    );
    const reads = await withConn(
      'migrator',
      'platform',
      async (c) => {
        await c.query('begin');
        await c.query(`select platform.region_mark($1::uuid, 'sessions')`, [eu?.id]);
        const rows = await c.query(
          `select relname as name, coalesce(seq_scan, 0)::int as seq, idx_scan::int as index
             from pg_stat_xact_user_tables
            where coalesce(seq_scan, 0) + coalesce(idx_scan, 0) > 0`,
        );
        await c.query('rollback');
        return rows;
      },
      db.env,
    );
    expect(reads).toEqual([{ name: 'tenants', seq: 0, index: 1 }]);
  });

  it('no other role may execute a function of the marks', async () => {
    const rows = await db.sql<{ name: string; roles: string[] }>(
      `select p.proname as name,
              array(select r.rolname::text from pg_roles r
                     where not r.rolsuper and r.oid <> p.proowner
                       and has_function_privilege(r.oid, p.oid, 'execute')) as roles
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('platform', 'platform_api')
          and (p.proname like 'region\\_mark%' or p.proname = 'region_of_tenant')`,
    );
    expect(rows).toHaveLength(10);
    expect(rows.filter((r) => r.roles.length > 0)).toEqual([]);
  });

  it.each(['client', 'admin'] as const)(
    'the %s holds nothing on the six tables and may not mark',
    async (role) => {
      const code = (text: string) =>
        withConn(role, 'platform', (c) => c.query(text), db.env).then(
          () => 'allowed',
          (error: { code?: string }) => error.code,
        );
      const got: Record<string, unknown> = {};
      for (const table of TABLES) {
        for (const text of [
          `select 1 from platform.${table}`,
          `insert into platform.${table} default values`,
          `update platform.${table} set ${table === 'region_usage_seen' ? 'value = 1' : `region = 'na'`}`,
          `delete from platform.${table}`,
          `truncate platform.${table}`,
        ]) {
          got[text] = await code(text);
        }
      }
      for (const call of [
        `select platform.region_mark('${NOBODY}', 'tenant', 'na')`,
        `select platform.region_of_tenant('${NOBODY}')`,
      ]) {
        got[call] = await code(call);
      }
      expect(Object.keys(got)).toHaveLength(32);
      expect(Object.entries(got).filter(([, c]) => c !== '42501')).toEqual([]);
    },
  );
});

describe('deleteTenant', () => {
  it(
    'leaves `removed` for the region of a regional tenant, and nothing else that waits',
    async () => {
      const regions = await twoRegions();
      try {
        const { tenantId } = await regions.createTenant('na');
        const sql = (text: string, params: unknown[] = [tenantId]) =>
          regions.sql('platform', text, params);
        const user = newId();
        await sql(`insert into auth."user" (id, name, email) values ($1::uuid, 'Ann', $2)`, [
          user,
          `${short(user)}@example.test`,
        ]);
        await sql(
          `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'Gone', 'gone', now())`,
        );
        await sql(
          `insert into auth.member (id, organization_id, user_id, created_at) values ($2::uuid, $1::uuid, $3::uuid, now())`,
          [tenantId, newId(), user],
        );
        await sql(
          `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
         select gen_random_uuid(), 'gone' || n, $2::uuid, $1::uuid, now(), now() from generate_series(1, 2) n`,
          [tenantId, user],
        );
        await sql(`delete from auth.session where token = 'gone1' and tenant_id = $1::uuid`);
        await sql(
          `insert into platform.region_setups (tenant_id, region, setup) values ($1::uuid, 'na', '{}')`,
        );
        await sql(
          `insert into platform.region_usage_seen values ($1::uuid, current_date, 'api_calls', 4)`,
        );
        const left = async () =>
          (
            await sql(
              `select (select count(*) from platform.region_setups where tenant_id = $1::uuid)::int as setups,
                    (select count(*) from platform.region_usage_seen where tenant_id = $1::uuid)::int as seen,
                    (select count(*) from platform.region_revocations where tenant_id = $1::uuid)::int as revocations`,
            )
          )[0];
        expect(await left()).toEqual({ setups: 1, seen: 1, revocations: 1 });

        for (const [name, value] of Object.entries(regions.stubWithHelpers('na'))) {
          vi.stubEnv(name, value);
        }
        await deleteTenant(tenantId, undefined, { cancelSubscriptions: false });

        expect(await sql('select 1 from platform.tenants where id = $1::uuid')).toEqual([]);
        expect(await left()).toEqual({ setups: 0, seen: 0, revocations: 0 });
        const marks = await sql(
          `select kind, region from platform.region_marks where tenant_id = $1::uuid order by id desc limit 1`,
        );
        expect(marks).toEqual([{ kind: 'removed', region: 'na' }]);
      } finally {
        vi.unstubAllEnvs();
        await regions.drop();
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

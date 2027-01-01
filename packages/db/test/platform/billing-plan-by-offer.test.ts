// Migration platform/5986: the plan an offer opens at signup (`plan_by_offer`) and the plan of a signup
// that stored such an offer (`signup_plan_by_offer`). Called as `erp_client` in a transaction that is
// rolled back; the rows are this file's own.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { platformApi } from '../../src/platform-api.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const RUN = uuid().replaceAll('-', '').slice(-10);
const PLAN = `bpo_${RUN}`;
const OTHER = `bpo_${RUN}_o`;
const RETIRED = `bpo_${RUN}_r`;
const CODE = `bpo-${RUN}`;
const ME = `me-${RUN}@example.test`;

interface Offer {
  scope?: 'campaign' | 'plan' | 'prospect';
  plan?: string;
  code?: string;
  email?: string;
  status?: 'active' | 'ended';
  /** Seconds from now; negative is past. */
  validFor?: number;
  maxUses?: number;
  uses?: number;
}

/** Runs `fn` as the migrator with this file's plans, always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(
        `insert into platform.plans (key, name, public, status, seat_min, seat_max)
         values ($1, 'BPO', false, 'active', 2, 5), ($2, 'BPO other', false, 'active', 1, null),
                ($3, 'BPO retired', false, 'retired', 1, null)`,
        [PLAN, OTHER, RETIRED],
      );
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

async function offer(c: SqlRunner, o: Offer = {}): Promise<string> {
  const id = uuid();
  const scope = o.scope ?? 'campaign';
  await c.query(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, email, days, card_required, max_uses, uses, valid_until, status,
        created_by)
     values ($1::uuid, $2, $3, $4, $5, 14, true, $6, $7,
             case when $8::int is null then null else now() + $8::int * interval '1 second' end,
             $9, $10::uuid)`,
    [
      id,
      scope,
      scope === 'campaign' ? (o.code ?? CODE) : null,
      o.plan ?? PLAN,
      scope === 'prospect' ? (o.email ?? ME) : null,
      o.maxUses ?? null,
      o.uses ?? 0,
      o.validFor ?? null,
      o.status ?? 'active',
      uuid(),
    ],
  );
  return id;
}

const opened = (c: SqlRunner, code: string | null, email = 'x@example.test', plan = PLAN) =>
  c.query('select * from platform_api.plan_by_offer($1::text, $2::text, $3::text)', [
    plan,
    code,
    email,
  ]);
/** Exactly what is answered: these three columns and nothing else. */
const OPEN = [{ key: PLAN, seat_min: 2, seat_max: 5 }];

describe('plan_by_offer (5986)', () => {
  it('answers key, seat_min and seat_max for a code in any case, and nothing else', async () => {
    await rolledBack(async (c) => {
      await offer(c, { validFor: 3600, maxUses: 3, uses: 2 });
      expect(await opened(c, CODE)).toEqual(OPEN);
      expect(await opened(c, CODE.toUpperCase())).toEqual(OPEN);
    });
  });

  it.each<[string, Offer | null, string?]>([
    ['no offer at all', null],
    ['a wrong code beside a good one of the same plan', { code: `${CODE}-x` }],
    ["another plan's code", { plan: OTHER }],
    ['an expired code', { validFor: -60 }],
    ['a used-up code', { maxUses: 2, uses: 2 }],
    ['an ended code', { status: 'ended' }],
    ['a code of a retired plan', { plan: RETIRED }, RETIRED],
    ['a code of a plan that does not exist', {}, `${PLAN}_none`],
    ['an offer for the whole plan', { scope: 'plan' }],
  ])('%s: no row', async (_, o, plan = PLAN) => {
    await rolledBack(async (c) => {
      if (o) await offer(c, o);
      expect(await opened(c, CODE, ME, plan)).toEqual([]);
      expect(await opened(c, null, ME, plan)).toEqual([]);
    });
  });

  it('a prospect offer: only the address as it is stored, in any case', async () => {
    await rolledBack(async (c) => {
      await offer(c, { scope: 'prospect' });
      expect(await opened(c, null, ME)).toEqual(OPEN);
      expect(await opened(c, 'wrong', ME.toUpperCase())).toEqual(OPEN);
      for (const other of ['', ` ${ME}`, `x${ME}`, ME.replace('@', '+a@'), '%']) {
        expect(await opened(c, null, other), other).toEqual([]);
      }
      expect(await opened(c, null, ME, OTHER)).toEqual([]);
    });
  });
});

describe('signup_plan_by_offer (5986)', () => {
  it('the plan of a signup with such an offer while the offer is valid; else the same nothing', async () => {
    await rolledBack(async (c) => {
      const signup = async (offerId: string | null) => {
        const id = uuid();
        await c.query(
          `insert into platform.signups
             (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at,
              trial_offer_id)
           values ($1::uuid, $2, $3::uuid, 'BPO', $4, $5, 2, 'started', now(), $6::uuid)`,
          [id, ME, uuid(), `b${id.replaceAll('-', '').slice(-14)}`, PLAN, offerId],
        );
        return id;
      };
      const of = (id: string) =>
        c.query('select * from platform_api.signup_plan_by_offer($1::uuid)', [id]);
      const campaign = await offer(c);
      const mine = await signup(campaign);
      expect(await of(mine)).toEqual(OPEN);
      expect(await of(await signup(await offer(c, { scope: 'prospect' })))).toEqual(OPEN);
      expect(await of(await signup(await offer(c, { scope: 'plan' })))).toEqual([]);
      expect(await of(await signup(null))).toEqual([]);
      expect(await of(uuid())).toEqual([]);
      const set = (what: string) =>
        c.query(`update platform.trial_offers set ${what} where id = $1::uuid`, [campaign]);
      // One change at a time, each undone before the next.
      for (const [gone, back] of [
        [`status = 'ended'`, `status = 'active'`],
        [`valid_until = now() - interval '1 second'`, 'valid_until = null'],
        ['uses = 1, max_uses = 1', 'uses = 0, max_uses = null'],
      ] as const) {
        await set(gone);
        expect(await of(mine), gone).toEqual([]);
        await set(back);
        expect(await of(mine), back).toEqual(OPEN);
      }
      // The plan and the address of an offer never change (4202): an offer of another plan, whose code
      // opens that one, and one for somebody else, on a signup of this plan and address.
      const elsewhere = await offer(c, { plan: OTHER, code: `${CODE}-o` });
      expect(await opened(c, `${CODE}-o`, ME, OTHER)).toHaveLength(1);
      expect(await of(await signup(elsewhere))).toEqual([]);
      const somebody = await offer(c, { scope: 'prospect', email: `x${ME}` });
      expect(await opened(c, null, `x${ME}`)).toEqual(OPEN);
      expect(await of(await signup(somebody))).toEqual([]);
      expect(await of(mine)).toEqual(OPEN);
      await c.query(`update platform.plans set status = 'retired' where key = $1`, [PLAN]);
      expect(await of(mine)).toEqual([]);
    });
  });
});

describe('both functions', () => {
  it('are security definer with a fixed search_path, no dynamic SQL, for the two API roles by name', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prosecdef as definer, l.lanname::text as language,
                pg_get_userbyid(p.proowner)::text as owner, array_to_string(p.proconfig, ';') as config,
                (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
                   from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           join pg_language l on l.oid = p.prolang
          where n.nspname = 'platform_api'
            and p.proname in ('plan_by_offer', 'signup_plan_by_offer', 'plans_public',
              'tenant_own_plan') order by 1`,
      ),
    );
    // As `plans_public`, which was there before.
    const want = {
      definer: true,
      language: 'sql',
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog, platform, pg_temp',
      grantees: 'erp_admin,erp_client',
    };
    expect(rows).toEqual(
      ['plan_by_offer', 'plans_public', 'signup_plan_by_offer', 'tenant_own_plan'].map((name) => ({
        name,
        ...want,
      })),
    );
  });

  it('tenant_own_plan (5988): the plan the tenant is on, public or not, retired too, and no other', async () => {
    await rolledBack(async (c) => {
      const own = (id: string) =>
        c.query('select * from platform_api.tenant_own_plan($1::uuid)', [id]);
      const tenant = async (plan: string) => {
        const id = uuid();
        await c.query(
          `insert into platform.tenants (id, subdomain, name, region, database_id, plan_key)
           select $1::uuid, $2, 'BPO', 'eu', (select id from platform.databases limit 1), $3`,
          [id, `b${id.replaceAll('-', '').slice(-14)}`, plan],
        );
        return id;
      };
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [PLAN],
      );
      // Exactly these columns: no name, no description, no limits.
      expect(await own(await tenant(PLAN))).toEqual([
        { key: PLAN, active: true, seat_min: 2, seat_max: 5, features: ['core'] },
      ]);
      expect(await own(await tenant(RETIRED))).toMatchObject([
        { key: RETIRED, active: false, features: [] },
      ]);
      expect(await own(uuid())).toEqual([]);
    });
  });

  it('through platformApi as erp_client: null for what is not there', async () => {
    const api = platformApi('client');
    expect(await api.plan_by_offer(PLAN, CODE, ME)).toBeNull();
    expect(await api.signup_plan_by_offer(uuid())).toBeNull();
    expect(await api.tenant_own_plan(uuid())).toBeNull();
  });
});

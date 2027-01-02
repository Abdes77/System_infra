// Migration platform/4200: what a visitor may see of an offer (`offer_get`), called as `erp_client`.
// The rows are this file's own and are removed at the end.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { platformApi } from '../../src/platform-api.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const RUN = uuid().replaceAll('-', '').slice(-10);
const PLAN = `ofg_${RUN}`;
const BARE = `ofg_${RUN}_b`;
const FEATURES = [`ofg_${RUN}.a`, `ofg_${RUN}.b`, `ofg_${RUN}.c`] as const;
const [A, B, C] = FEATURES;
const ELSEWHERE = `ofg_${RUN}.elsewhere`;
const EMAIL = `ofg-${RUN}@example.test`;
const CREATOR = uuid();

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
/** The function itself, as the role the client app has. */
const raw = async (id: string) =>
  (
    await withConn('client', 'platform', (c) =>
      c.query('select platform_api.offer_get($1::uuid) as offer', [id]),
    )
  )[0]?.offer;

interface Offer {
  plan?: string;
  scope?: 'campaign' | 'plan' | 'prospect';
  featuresOff?: string[];
  /** The JSON text of the column. */
  limits?: string;
  status?: 'active' | 'ended';
}
async function offer(o: Offer = {}): Promise<string> {
  const id = uuid();
  const scope = o.scope ?? 'campaign';
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, email, days, card_required, features_off, limits, max_uses, uses,
        valid_until, status, created_by)
     values ($1::uuid, $2, $3, $4, $5, 21, true,
             array(select jsonb_array_elements_text($6::text::jsonb)), $7::text::jsonb, 77, 3,
             '2099-05-06T00:00:00Z', $8, $9::uuid)`,
    [
      id,
      scope,
      scope === 'campaign' ? `ofg-${id.slice(-12)}` : null,
      o.plan ?? PLAN,
      scope === 'prospect' ? EMAIL : null,
      JSON.stringify(o.featuresOff ?? []),
      o.limits ?? '{}',
      o.status ?? 'active',
      CREATOR,
    ],
  );
  return id;
}

beforeAll(async () => {
  await sql(
    `insert into platform.plans (key, name, public, description, limits)
     values ($1, 'Offer plan', false, $3::text::jsonb, $4::text::jsonb), ($2, 'Bare', false, '{}', '{}')`,
    [
      PLAN,
      BARE,
      JSON.stringify({ en: 'For a few', de: 'Für wenige' }),
      JSON.stringify({ seats: 40, 'records.count': 90_000, 'storage.bytes': 5, 'rate.key': 6 }),
    ],
  );
  for (const key of [...FEATURES, ELSEWHERE]) {
    await sql('insert into platform.features (key) values ($1)', [key]);
  }
  for (const key of FEATURES) {
    await sql('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
      PLAN,
      key,
    ]);
  }
});
afterAll(async () => {
  const plans = [PLAN, BARE];
  await sql('delete from platform.trial_offers where plan_key = any($1::text[])', [plans]);
  await sql('delete from platform.plan_features where plan_key = any($1::text[])', [plans]);
  await sql('delete from platform.plans where key = any($1::text[])', [plans]);
  await sql('delete from platform.features where key = any($1::text[])', [
    [...FEATURES, ELSEWHERE],
  ]);
});

/** What 4201 adds, of an offer without any of it; its cases are in offer-versions.test.ts. */
const BLANK = { title: null, description: null, recordTypes: null, next: null };

describe('offer_get (4200)', () => {
  it("every key: the plan's text and two limits, what the plan has and the offer leaves out, the offer's own two limits", async () => {
    const id = await offer({
      featuresOff: [C, ELSEWHERE, A],
      limits: '{"seats":10,"records.count":10000,"email.external":0,"ai.tokens_month":5}',
    });
    const want = {
      plan: {
        name: 'Offer plan',
        description: { en: 'For a few', de: 'Für wenige' },
        limits: { seats: 40, 'records.count': 90_000 },
      },
      featuresOff: [A, C],
      limits: { seats: 10, 'records.count': 10_000 },
      ...BLANK,
    };
    expect(await raw(id)).toEqual(want);
    expect(await platformApi('client').offer_get(id)).toEqual(want);
  });

  it('a limit that is not stored is not in the answer, on either side', async () => {
    const id = await offer({ plan: BARE, featuresOff: [B], limits: '{"seats":3}' });
    expect(await raw(id)).toEqual({
      plan: { name: 'Bare', description: {}, limits: {} },
      featuresOff: [],
      limits: { seats: 3 },
      ...BLANK,
    });
    expect(await raw(await offer({ limits: '{"rate.key":60}' }))).toMatchObject({ limits: {} });
  });

  it.each([
    ['a string that is the text of a map', JSON.stringify('{"seats":10}')],
    ['a string that is a key', '"seats"'],
    ['a list of the keys', '["seats","records.count"]'],
    ['null', 'null'],
    ['a number', '7'],
  ])('limits that are no map, %s: no limits and no error', async (_, limits) => {
    expect(await raw(await offer({ limits }))).toMatchObject({
      plan: { limits: { seats: 40, 'records.count': 90_000 } },
      limits: {},
    });
  });

  it('a description stored as the text of a map is read as the map', async () => {
    const id = await offer({ plan: BARE });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await sql('update platform.plans set description = $2::text::jsonb where key = $1', [
        BARE,
        JSON.stringify(JSON.stringify({ en: 'As text' })),
      ]);
      const found = await platformApi('client').offer_get(id);
      expect(found?.plan.description).toEqual({ en: 'As text' });
      expect(log).toHaveBeenCalledWith(expect.stringContaining('platform.not_a_map'));
    } finally {
      log.mockRestore();
      await sql(`update platform.plans set description = '{}' where key = $1`, [BARE]);
    }
  });

  it('null for an unknown id and for an ended offer', async () => {
    expect(await raw(uuid())).toBeNull();
    const id = await offer();
    expect(await raw(id)).not.toBeNull();
    await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [id]);
    expect(await raw(id)).toBeNull();
    expect(await platformApi('client').offer_get(id)).toBeNull();
    expect(await platformApi('client').offer_get(uuid())).toBeNull();
  });

  it.each(['campaign', 'prospect', 'plan'] as const)(
    'a %s offer: no other column is in the answer',
    async (scope) => {
      const id = await offer({ scope });
      const found = await raw(id);
      expect(Object.keys(found as object).sort()).toEqual(
        ['featuresOff', 'limits', 'plan', ...Object.keys(BLANK)].sort(),
      );
      expect(Object.keys((found as { plan: object }).plan).sort()).toEqual([
        'description',
        'limits',
        'name',
      ]);
      const text = JSON.stringify(found);
      for (const hidden of [id, id.slice(-12), PLAN, EMAIL, CREATOR, '2099', '77', '21', scope]) {
        if (hidden === 'plan') continue;
        expect(text, hidden).not.toContain(hidden);
      }
    },
  );

  it('is security definer with a fixed search_path, for the two API roles by name; the tables stay closed', async () => {
    const [row] = await sql(
      `select p.prosecdef as definer, l.lanname::text as language, p.provolatile::text as volatile,
              array_to_string(p.proconfig, ';') as config,
              (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
                 from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
         from pg_proc p join pg_language l on l.oid = p.prolang
        where p.oid = 'platform_api.offer_get(uuid)'::regprocedure`,
    );
    expect(row).toEqual({
      definer: true,
      language: 'sql',
      volatile: 's',
      config: 'search_path=pg_catalog, platform, pg_temp',
      grantees: 'erp_admin,erp_client',
    });
    for (const table of ['trial_offers', 'plans', 'plan_features']) {
      await expect(
        withConn('client', 'platform', (c) => c.query(`select 1 from platform.${table} limit 1`)),
      ).rejects.toMatchObject({ code: '42501' });
    }
  });
});

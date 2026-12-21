// Migration platform/0643, the concurrent cases: two calls of `signup_mark_trial` for one signup
// mark it once (the signup row is locked first); two signups of one address through two offers,
// called together, get one trial; five signups from one network address, called together, get
// three. The calls run as `erp_client` on connections of their own, so the fixtures are committed
// (as the migrator) and removed afterwards. Left out of `pnpm verify` (`*.slow.test.ts`);
// `ERP_SLOW_TESTS=1` collects it.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { platformApi } from '../../src/index.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `bts_${RUN}`;
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const offers: string[] = [];

/** A committed card-less offer of the plan. */
async function offer(scope: 'campaign' | 'plan' = 'campaign'): Promise<string> {
  const id = uuid();
  await sql(
    `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
     values ($1::uuid, $2, $3, $4, 14, false, $5::uuid)`,
    [id, scope, scope === 'campaign' ? `bts-${id.slice(-12)}` : null, PLAN, uuid()],
  );
  offers.push(id);
  return id;
}

/** A committed started signup with the offer; returns its id. */
async function signup(offerId: string, email = `slow.${uuid().slice(-12)}@example.test`) {
  const id = uuid();
  await sql(
    `insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key, seats,
       status, trial_offer_id, created_at)
     values ($1::uuid, $2, $3::uuid, 'BTS', $4, $5, 1, 'started', $6::uuid, now())`,
    [id, email, uuid(), `bts${id.replaceAll('-', '').slice(-14)}`, PLAN, offerId],
  );
  return id;
}

const mark = (signupId: string, ip: string) =>
  platformApi('client').signup_mark_trial(signupId, ip);
const count = (values: boolean[]) => values.filter(Boolean).length;

describe('signup_mark_trial under concurrent calls (0643)', () => {
  beforeAll(async () => {
    await sql(`insert into platform.plans (key, name) values ($1, 'BTS')`, [PLAN]);
  });
  afterAll(async () => {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.trial_uses where offer_id = any($1::uuid[])', [offers]);
      await c.query('delete from platform.signups where plan_key = $1', [PLAN]);
      await c.query('delete from platform.trial_offers where plan_key = $1', [PLAN]);
      await c.query('delete from platform.plans where key = $1', [PLAN]);
    });
  });

  it('two calls for one signup mark it once: one trial_uses row, uses + 1', async () => {
    const o = await offer();
    const id = await signup(o);
    const ip = sha256(`one-${RUN}`);
    const answers = await Promise.all([mark(id, ip), mark(id, ip), mark(id, sha256(`two-${RUN}`))]);
    expect(count(answers)).toBe(1);
    const [row] = await sql(
      `select (select status from platform.signups where id = $1::uuid) as status,
              (select uses from platform.trial_offers where id = $2::uuid) as uses,
              (select count(*)::int from platform.trial_uses where offer_id = $2::uuid) as used`,
      [id, o],
    );
    expect(row).toEqual({ status: 'trial', uses: 1, used: 1 });
  });

  it('two signups of one address through two offers, called together: one trial', async () => {
    const email = `same.${uuid().slice(-12)}@example.test`;
    const ids = [await signup(await offer(), email), await signup(await offer('plan'), email)];
    const answers = await Promise.all(ids.map((id, n) => mark(id, sha256(`addr-${RUN}-${n}`))));
    expect(count(answers)).toBe(1);
    const [row] = await sql(
      `select count(*)::int as used from platform.trial_uses where email_hash = $1`,
      [sha256(email)],
    );
    expect(row).toEqual({ used: 1 });
  });

  it('five signups from one network address, called together: three trials', async () => {
    const o = await offer();
    const ids = await Promise.all([1, 2, 3, 4, 5].map(() => signup(o)));
    const ip = sha256(`net-${RUN}`);
    const answers = await Promise.all(ids.map((id) => mark(id, ip)));
    expect(count(answers)).toBe(3);
    const [row] = await sql(
      `select count(*)::int as used,
              (select uses from platform.trial_offers where id = $2::uuid) as uses
         from platform.trial_uses where ip_hash = $1`,
      [ip, o],
    );
    expect(row).toEqual({ used: 3, uses: 3 });
  });
});

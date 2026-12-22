// Migration platform/0643: the trial without card at signup (`signup_mark_trial` under the abuse
// rules, `provision_tenant` for a `trial` signup), docs/design/part-06.md 2.15 and 3.3. Every case
// runs as the migrator in a transaction that is rolled back, so the shared test database keeps no
// row; addresses and network-address hashes are new per case, because both rules count over every
// `trial_uses` row of the database. The concurrent calls are in billing-trial-signup.slow.test.ts.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `bt_${RUN}`;
const DAY_MS = 86_400_000;
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
/** A new address, in mixed case (the hash is of the lower-cased address). */
const address = (): string => `Trial.${uuid().slice(-12)}@Example.test`;
/** A new network-address hash. */
const network = (): string => sha256(`ip-${uuid()}`);

/** Runs `fn` on one migrator connection in a transaction that is always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local timezone = 'UTC'`);
      await c.query(`set local lock_timeout = '5s'`);
      await c.query(`insert into platform.plans (key, name) values ($1, 'BT')`, [PLAN]);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

interface Offer {
  scope?: 'campaign' | 'plan' | 'prospect';
  email?: string;
  days?: number;
  card?: boolean;
  status?: 'active' | 'ended';
  /** Seconds from now; negative is past. */
  validFor?: number;
  maxUses?: number;
  uses?: number;
}

/** Inserts one offer (a card-less campaign unless said otherwise); returns its id. */
async function offer(c: SqlRunner, o: Offer = {}): Promise<string> {
  const id = uuid();
  const scope = o.scope ?? 'campaign';
  await c.query(
    `insert into platform.trial_offers (id, scope, code, plan_key, email, days, card_required,
       max_uses, uses, valid_until, status, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9,
             case when $10::int is null then null else now() + $10::int * interval '1 second' end,
             $11, $12::uuid)`,
    [
      id,
      scope,
      scope === 'campaign' ? `bt-${id.slice(-12)}` : null,
      PLAN,
      scope === 'prospect' ? (o.email ?? address()).toLowerCase() : null,
      o.days ?? 14,
      o.card ?? false,
      o.maxUses ?? null,
      o.uses ?? 0,
      o.validFor ?? null,
      o.status ?? 'active',
      uuid(),
    ],
  );
  return id;
}

interface Signup {
  id: string;
  subdomain: string;
  email: string;
}

/** A signup with the offer and status given; returns its id, subdomain and address. */
async function signup(
  c: SqlRunner,
  offerId: string | null,
  email = address(),
  status: 'started' | 'paid' | 'trial' | 'provisioned' = 'started',
): Promise<Signup> {
  const id = uuid();
  const subdomain = `bt${id.replaceAll('-', '').slice(-14)}`;
  await c.query(
    `insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key, seats,
       status, trial_offer_id, created_at)
     values ($1::uuid, $2, $3::uuid, 'BT Ltd', $4, $5, 1, $6, $7::uuid, now())`,
    [id, email, uuid(), subdomain, PLAN, status, offerId],
  );
  return { id, subdomain, email };
}

/** A `trial_uses` row of an earlier trial: card-less unless said, `hoursAgo` old. */
async function used(
  c: SqlRunner,
  offerId: string,
  u: { email?: string; ip?: string | null; card?: boolean; hoursAgo?: number },
): Promise<void> {
  await c.query(
    `insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, created_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, now() - $6::int * interval '1 hour')`,
    [
      uuid(),
      offerId,
      sha256((u.email ?? address()).toLowerCase()),
      u.ip ?? null,
      u.card ?? false,
      u.hoursAgo ?? 0,
    ],
  );
}

const mark = async (c: SqlRunner, signupId: string, ip: string | null): Promise<boolean> =>
  (
    await c.query('select platform_api.signup_mark_trial($1::uuid, $2::text) as marked', [
      signupId,
      ip,
    ])
  )[0]?.marked as boolean;

/** What a call may change: the signup row, the offer's uses and the `trial_uses` rows. */
async function state(c: SqlRunner, s: Signup, offerId: string | null): Promise<unknown> {
  const rows = await c.query(
    `select (select to_jsonb(x) from platform.signups x where x.id = $1::uuid) as signup,
            (select uses from platform.trial_offers where id = $2::uuid) as uses,
            (select json_agg(json_build_array(offer_id, ip_hash, card_required, tenant_id) order by id)
               from platform.trial_uses where email_hash = $3) as used`,
    [s.id, offerId, sha256(s.email.toLowerCase())],
  );
  return rows[0];
}

/** Calls `signup_mark_trial` and expects `false` and nothing changed. */
async function refused(c: SqlRunner, s: Signup, offerId: string | null, ip: string | null) {
  const before = await state(c, s, offerId);
  expect(await mark(c, s.id, ip)).toBe(false);
  expect(await state(c, s, offerId)).toEqual(before);
}

describe('signup_mark_trial (0643)', () => {
  it('marks a started signup with a card-less offer: trial, one trial_uses row, uses + 1, once', async () => {
    await rolledBack(async (c) => {
      const o = await offer(c, { maxUses: 5, uses: 2, validFor: 3600 });
      const s = await signup(c, o);
      const ip = network();
      expect(await mark(c, s.id, ip)).toBe(true);
      const [row] = await c.query(
        `select s.status, (select uses from platform.trial_offers where id = $2::uuid) as uses,
                (select json_agg(json_build_array(offer_id, email_hash, ip_hash, card_required, tenant_id))
                   from platform.trial_uses where ip_hash = $3)::text as used
           from platform.signups s where s.id = $1::uuid`,
        [s.id, o, ip],
      );
      expect({ ...row, used: JSON.parse(String(row?.used)) }).toEqual({
        status: 'trial',
        uses: 3,
        used: [[o, sha256(s.email.toLowerCase()), ip, false, null]],
      });
      // Again: no longer started, nothing more.
      await refused(c, s, o, ip);
    });
  });

  it('refuses a signup whose offer needs a card, or has no offer', async () => {
    await rolledBack(async (c) => {
      const card = await offer(c, { card: true });
      await refused(c, await signup(c, card), card, network());
      await refused(c, await signup(c, null), null, network());
    });
  });

  it.each([['paid'], ['trial'], ['provisioned']] as const)(
    'refuses a signup that is %s, not started',
    async (status) => {
      await rolledBack(async (c) => {
        const o = await offer(c);
        await refused(c, await signup(c, o, address(), status), o, network());
      });
    },
  );

  it('refuses an unknown signup, and a missing or empty network-address hash', async () => {
    await rolledBack(async (c) => {
      expect(await mark(c, uuid(), network())).toBe(false);
      const o = await offer(c);
      const s = await signup(c, o);
      await refused(c, s, o, null);
      await refused(c, s, o, '');
      expect(await mark(c, s.id, network())).toBe(true);
    });
  });

  it.each([
    ['ended', { status: 'ended' }],
    ['past valid_until', { validFor: -60 }],
    ['used up', { maxUses: 2, uses: 2 }],
  ] as [string, Offer][])('refuses when the offer is %s by now', async (_case, o) => {
    await rolledBack(async (c) => {
      const id = await offer(c, o);
      await refused(c, await signup(c, id), id, network());
    });
  });

  it('refuses a second card-less trial for the address, through any offer; a card trial does not count', async () => {
    await rolledBack(async (c) => {
      const [first, other] = [await offer(c), await offer(c, { scope: 'plan' })];
      const email = address();
      // A trial with card before: the address may still have a trial without card.
      await used(c, first, { email, card: true, ip: network() });
      const s = await signup(c, first, email);
      expect(await mark(c, s.id, network())).toBe(true);
      // The same address in another case, through another offer, from another network.
      const again = await signup(c, other, email.toUpperCase());
      await refused(c, again, other, network());
      // An earlier card-less trial of the address, a year ago, counts too.
      const old = address();
      await used(c, other, { email: old, hoursAgo: 24 * 365 });
      await refused(c, await signup(c, first, old), first, network());
    });
  });

  it('a prospect offer is excepted from the address rule', async () => {
    await rolledBack(async (c) => {
      const email = address();
      await used(c, await offer(c), { email, ip: network() });
      const prospect = await offer(c, { scope: 'prospect', email });
      const s = await signup(c, prospect, email);
      expect(await mark(c, s.id, network())).toBe(true);
      expect(
        (await c.query('select status from platform.signups where id = $1::uuid', [s.id]))[0],
      ).toEqual({ status: 'trial' });
    });
  });

  it('refuses a fourth card-less trial from one network address in 24 hours', async () => {
    await rolledBack(async (c) => {
      const o = await offer(c);
      const ip = network();
      // Not counted: a card trial and a card-less one older than 24 hours from that network.
      await used(c, o, { ip, card: true });
      await used(c, o, { ip, hoursAgo: 25 });
      for (let n = 0; n < 3; n++) expect(await mark(c, (await signup(c, o)).id, ip)).toBe(true);
      await refused(c, await signup(c, o), o, ip);
      // Another network is not held back.
      expect(await mark(c, (await signup(c, o)).id, network())).toBe(true);
    });
  });
});

describe('provision_tenant for a trial signup (0643)', () => {
  const provision = (c: SqlRunner, s: Signup, tenantId: string, owner: string) =>
    c.query('select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4::text) as id', [
      s.id,
      tenantId,
      owner,
      `${s.subdomain}.erp.test`,
    ]);

  it('provisions without payment: trial end and offer on the billing row, the use gets the tenant, once', async () => {
    await rolledBack(async (c) => {
      const o = await offer(c, { days: 30 });
      const s = await signup(c, o);
      const ip = network();
      // A started signup is still refused.
      await c.query('savepoint started');
      await expect(provision(c, s, uuid(), uuid())).rejects.toThrow('SIGNUP_NOT_PAID');
      await c.query('rollback to savepoint started');
      expect(await mark(c, s.id, ip)).toBe(true);
      const [tenantId, owner] = [uuid(), uuid()];
      const before = Date.now();
      expect((await provision(c, s, tenantId, owner))[0]?.id).toBe(tenantId);
      const read = () =>
        c.query(
          `select b.billing_user_id::text as owner, b.trial_offer_id::text as offer,
                  extract(epoch from b.trial_ends_at - b.updated_at)::int as seconds,
                  (select status from platform.signups where id = $2::uuid) as status,
                  (select uses from platform.trial_offers where id = $3::uuid) as uses,
                  (select json_agg(json_build_array(ip_hash, card_required))
                     from platform.trial_uses where tenant_id = $1::uuid) as used,
                  (select state from platform_api.billing_state($1::uuid)) as state
             from platform.tenant_billing b where b.tenant_id = $1::uuid`,
          [tenantId, s.id, o],
        );
      const [row] = await read();
      expect(row).toEqual({
        owner,
        offer: o,
        seconds: 30 * 86_400,
        status: 'provisioned',
        uses: 1,
        used: [[ip, false]],
        state: 'trialing',
      });
      const [{ ends } = {}] = await c.query(
        `select extract(epoch from trial_ends_at) * 1000 as ends from platform.tenant_billing
          where tenant_id = $1::uuid`,
        [tenantId],
      );
      expect(Number(ends)).toBeGreaterThan(before + 30 * DAY_MS - 60_000);
      // Again: the same tenant, nothing changed.
      expect((await provision(c, s, uuid(), uuid()))[0]?.id).toBe(tenantId);
      expect(await read()).toEqual([row]);
    });
  });

  it('a trial signup fills only its own use: the newest of its offer and address without a tenant', async () => {
    await rolledBack(async (c) => {
      const prospectEmail = address();
      const o = await offer(c, { scope: 'prospect', email: prospectEmail });
      // Two prospect trials of one address (the prospect exception): each provisioned in turn.
      const one = await signup(c, o, prospectEmail);
      expect(await mark(c, one.id, network())).toBe(true);
      const t1 = uuid();
      await provision(c, one, t1, uuid());
      const two = await signup(c, o, prospectEmail);
      expect(await mark(c, two.id, network())).toBe(true);
      const t2 = uuid();
      await provision(c, two, t2, uuid());
      const rows = await c.query(
        `select tenant_id::text as t, count(*)::int as n from platform.trial_uses
          where offer_id = $1::uuid group by tenant_id order by 1`,
        [o],
      );
      expect(rows).toEqual([t1, t2].sort().map((t) => ({ t, n: 1 })));
    });
  });

  it('a paid signup with a card-less offer still uses up nothing and gets no trial', async () => {
    await rolledBack(async (c) => {
      const o = await offer(c);
      const s = await signup(c, o, address(), 'paid');
      const tenantId = uuid();
      await provision(c, s, tenantId, uuid());
      const [row] = await c.query(
        `select trial_offer_id, trial_ends_at,
                (select uses from platform.trial_offers where id = $2::uuid) as uses
           from platform.tenant_billing where tenant_id = $1::uuid`,
        [tenantId, o],
      );
      expect(row).toEqual({ trial_offer_id: null, trial_ends_at: null, uses: 0 });
    });
  });
});

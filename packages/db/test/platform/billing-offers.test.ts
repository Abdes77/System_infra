// Migration platform/0642: the trial offer of a signup (`trial_offer_resolve`, `signup_set_offer`),
// provisioning with a card offer (`provision_tenant`) and Stripe's trial dates on a subscription
// (`auth_subscription_save`), docs/design/part-06.md 2.15 and 3.3. Every case runs as the
// migrator in a transaction that is rolled back, so the shared test database keeps no row and no
// offer of these plans reaches a signup of another file.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `bo_${RUN}`;
const OTHER = `bo_${RUN}_o`;
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

/** Runs `fn` on one migrator connection in a transaction that is always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '5s'`);
      await c.query(`insert into platform.plans (key, name) values ($1, 'BO'), ($2, 'BO other')`, [
        PLAN,
        OTHER,
      ]);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/** The error code of a statement, run in a savepoint; 'ok' when it succeeds. */
async function refusal(c: SqlRunner, text: string, params: unknown[]): Promise<string> {
  await c.query('savepoint step');
  try {
    await c.query(text, params);
    await c.query('release savepoint step');
    return 'ok';
  } catch (error) {
    await c.query('rollback to savepoint step');
    return String((error as { message?: unknown }).message);
  }
}

interface Offer {
  scope: 'campaign' | 'plan' | 'prospect';
  plan?: string;
  code?: string;
  email?: string;
  days?: number;
  card?: boolean;
  status?: 'active' | 'ended';
  /** Seconds from now; negative is past. */
  validFor?: number;
  maxUses?: number;
  uses?: number;
}

/** Inserts one offer; returns its id. */
async function offer(c: SqlRunner, o: Offer): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.trial_offers (id, scope, code, plan_key, email, days, card_required,
       max_uses, uses, valid_until, status, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9,
             case when $10::int is null then null else now() + $10::int * interval '1 second' end,
             $11, $12::uuid)`,
    [
      id,
      o.scope,
      o.scope === 'campaign' ? (o.code ?? `bo-${id.slice(-12)}`) : null,
      o.plan ?? PLAN,
      o.scope === 'prospect' ? (o.email ?? 'someone@example.test') : null,
      o.days ?? 14,
      o.card ?? true,
      o.maxUses ?? null,
      o.uses ?? 0,
      o.validFor ?? null,
      o.status ?? 'active',
      uuid(),
    ],
  );
  return id;
}

/** The offer `trial_offer_resolve` answers, or null. */
async function resolve(
  c: SqlRunner,
  code: string | null,
  email: string,
  plan = PLAN,
): Promise<{ id: string; days: number; card_required: boolean } | null> {
  const rows = await c.query(
    'select * from platform_api.trial_offer_resolve($1::text, $2::text, $3::text)',
    [plan, code, email],
  );
  expect(rows.length).toBeLessThanOrEqual(1);
  return (rows[0] as { id: string; days: number; card_required: boolean } | undefined) ?? null;
}

/** A signup with the given status; returns its id and subdomain. */
async function signup(
  c: SqlRunner,
  status: 'started' | 'paid' = 'started',
  email = `Owner.${RUN}@Example.test`,
  plan = PLAN,
): Promise<{ id: string; subdomain: string; email: string }> {
  const id = uuid();
  const subdomain = `bo${id.replaceAll('-', '').slice(-14)}`;
  await c.query(
    `insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
     values ($1::uuid, $2, $3::uuid, 'BO Ltd', $4, $5, 1, $6, now())`,
    [id, email, uuid(), subdomain, plan, status],
  );
  return { id, subdomain, email };
}

const setOffer = (c: SqlRunner, signupId: string, offerId: string) =>
  refusal(c, 'select * from platform_api.signup_set_offer($1::uuid, $2::uuid)', [
    signupId,
    offerId,
  ]);

const offerOf = async (c: SqlRunner, signupId: string): Promise<string | null> =>
  ((
    await c.query('select trial_offer_id::text as o from platform.signups where id = $1::uuid', [
      signupId,
    ])
  )[0]?.o as string | null) ?? null;

describe('trial_offer_resolve (0642)', () => {
  it('takes the campaign of the code, then the prospect offer of the address, then the plan offer', async () => {
    await rolledBack(async (c) => {
      const plan = await offer(c, { scope: 'plan', days: 30 });
      const prospect = await offer(c, { scope: 'prospect', email: 'pro@example.test', days: 21 });
      const campaign = await offer(c, { scope: 'campaign', code: `bo-${RUN}-a`, days: 7 });
      // A campaign code of the other plan, and one more prospect offer for another address.
      await offer(c, { scope: 'campaign', plan: OTHER, code: `bo-${RUN}-o`, days: 3 });
      await offer(c, { scope: 'prospect', email: 'else@example.test', days: 5 });

      expect(await resolve(c, `BO-${RUN}-A`, 'PRO@example.test')).toEqual({
        id: campaign,
        days: 7,
        card_required: true,
      });
      expect((await resolve(c, null, 'Pro@Example.test'))?.id).toBe(prospect);
      expect((await resolve(c, null, 'nobody@example.test'))?.id).toBe(plan);
      // An unknown code, or the code of another plan, skips the campaign.
      expect((await resolve(c, 'bo-none', 'nobody@example.test'))?.id).toBe(plan);
      expect((await resolve(c, `bo-${RUN}-o`, 'nobody@example.test'))?.id).toBe(plan);
      // The other plan: only its own campaign, by its code.
      expect((await resolve(c, `bo-${RUN}-o`, 'pro@example.test', OTHER))?.days).toBe(3);
      expect(await resolve(c, `bo-${RUN}-a`, 'pro@example.test', OTHER)).toBeNull();
      expect(await resolve(c, null, 'pro@example.test', OTHER)).toBeNull();
    });
  });

  const SKIPPED: [string, Offer][] = [
    ['ended', { scope: 'campaign', status: 'ended' }],
    ['past valid_until', { scope: 'campaign', validFor: -60 }],
    ['used up', { scope: 'campaign', maxUses: 2, uses: 2 }],
    ['of another plan', { scope: 'campaign', plan: OTHER }],
    ['of another address', { scope: 'prospect', email: 'else@example.test' }],
  ];
  it.each(SKIPPED)('skips an offer that is %s', async (_case, o) => {
    await rolledBack(async (c) => {
      const code = `bo-${RUN}-skip`;
      const skipped = await offer(c, { ...o, code });
      expect(await resolve(c, code, 'pro@example.test')).toBeNull();
      // The same kind of offer, in time and with uses left, is found.
      const found = await offer(c, {
        scope: o.scope,
        code: `bo-${RUN}-ok`,
        email: 'pro@example.test',
        maxUses: 3,
        uses: 2,
        validFor: 3600,
      });
      expect((await resolve(c, `bo-${RUN}-ok`, 'pro@example.test'))?.id).toBe(found);
      expect(found).not.toBe(skipped);
    });
  });

  it('a null code skips every campaign; no offer at all: no row', async () => {
    await rolledBack(async (c) => {
      await offer(c, { scope: 'campaign', code: `bo-${RUN}-n` });
      expect(await resolve(c, null, 'pro@example.test')).toBeNull();
      expect(await resolve(c, null, 'pro@example.test', OTHER)).toBeNull();
    });
  });
});

describe('signup_set_offer (0642)', () => {
  it('stores the offer on a started signup; a prospect offer for its address in any case', async () => {
    await rolledBack(async (c) => {
      const s = await signup(c);
      const campaign = await offer(c, { scope: 'campaign' });
      const rows = await c.query(
        'select id::text, status, trial_offer_id::text from platform_api.signup_set_offer($1::uuid, $2::uuid)',
        [s.id, campaign],
      );
      expect(rows).toEqual([{ id: s.id, status: 'started', trial_offer_id: campaign }]);
      const prospect = await offer(c, { scope: 'prospect', email: s.email.toLowerCase() });
      expect(await setOffer(c, s.id, prospect)).toBe('ok');
      expect(await offerOf(c, s.id)).toBe(prospect);
    });
  });

  it('refuses an unknown signup, a signup that is not started and an offer that is not valid for it', async () => {
    await rolledBack(async (c) => {
      const s = await signup(c);
      const good = await offer(c, { scope: 'campaign', maxUses: 3, uses: 2, validFor: 3600 });
      expect(await setOffer(c, uuid(), good)).toBe('SIGNUP_NOT_FOUND');
      const paid = await signup(c, 'paid');
      expect(await setOffer(c, paid.id, good)).toBe('SIGNUP_NOT_STARTED');
      const invalid: [string, string][] = [
        ['no such offer', uuid()],
        ['ended', await offer(c, { scope: 'campaign', status: 'ended' })],
        ['expired', await offer(c, { scope: 'campaign', validFor: -1 })],
        ['used up', await offer(c, { scope: 'campaign', maxUses: 1, uses: 1 })],
        ['other plan', await offer(c, { scope: 'plan', plan: OTHER })],
        ['other address', await offer(c, { scope: 'prospect', email: 'else@example.test' })],
      ];
      for (const [label, id] of invalid) {
        expect(await setOffer(c, s.id, id), label).toBe('OFFER_NOT_VALID');
      }
      expect(await offerOf(c, s.id)).toBeNull();
      expect(await offerOf(c, paid.id)).toBeNull();
      expect(await setOffer(c, s.id, good)).toBe('ok');
    });
  });
});

describe('provision_tenant with an offer (0642)', () => {
  /** Provisions a paid signup with the offer; answers what it left of the offer and tenant. */
  async function provisionWith(c: SqlRunner, card: boolean) {
    const s = await signup(c);
    const id = await offer(c, { scope: 'campaign', card, uses: 4 });
    expect(await setOffer(c, s.id, id)).toBe('ok');
    await c.query(`update platform.signups set status = 'paid' where id = $1::uuid`, [s.id]);
    const tenantId = uuid();
    const call = `select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4) as t`;
    const host = `${s.subdomain}.erp.test`;
    const [row] = await c.query(call, [s.id, tenantId, uuid(), host]);
    expect(row?.t).toBe(tenantId);
    const read = async () => ({
      billing: (
        await c.query(
          'select trial_offer_id::text as o from platform.tenant_billing where tenant_id = $1::uuid',
          [tenantId],
        )
      )[0]?.o,
      uses: (await c.query('select uses from platform.trial_offers where id = $1::uuid', [id]))[0]
        ?.uses,
      used: await c.query(
        `select offer_id::text, email_hash, ip_hash, card_required, tenant_id::text
           from platform.trial_uses where offer_id = $1::uuid`,
        [id],
      ),
    });
    const first = await read();
    // Idempotent: provisioned again, nothing more is used up.
    const [again] = await c.query(call, [s.id, uuid(), uuid(), host]);
    expect(again?.t).toBe(tenantId);
    expect(await read()).toEqual(first);
    return { ...first, offer: id, tenantId, email: s.email };
  }

  it('a card offer: the tenant has the offer, one trial_uses row, uses + 1', async () => {
    await rolledBack(async (c) => {
      const r = await provisionWith(c, true);
      expect(r.billing).toBe(r.offer);
      expect(r.uses).toBe(5);
      expect(r.used).toEqual([
        {
          offer_id: r.offer,
          email_hash: sha256(r.email.toLowerCase()),
          ip_hash: null,
          card_required: true,
          tenant_id: r.tenantId,
        },
      ]);
    });
  });

  it('a card-less offer on a paid signup: nothing used up, no offer on the tenant', async () => {
    await rolledBack(async (c) => {
      const r = await provisionWith(c, false);
      expect(r).toMatchObject({ billing: null, uses: 4, used: [] });
    });
  });
});

describe('auth_subscription_save with trial dates (0642)', () => {
  it('stores trial_start and trial_end, keeps them when not named, never changes the plan', async () => {
    await rolledBack(async (c) => {
      const org = uuid();
      await c.query(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'BO', $2, now())`,
        [org, `bo-${RUN}`],
      );
      const stripeId = `sub_bo_${RUN}`;
      const save = async (row: Record<string, unknown>) =>
        c.query('select platform_api.auth_subscription_save($1::jsonb) as r', [
          JSON.stringify({
            id: uuid(),
            reference_id: org,
            stripe_subscription_id: stripeId,
            status: 'trialing',
            seats: 1,
            ...row,
          }),
        ]);
      const start = '2026-12-01T00:00:00+00:00';
      const end = '2026-12-15T00:00:00+00:00';
      await save({ plan: 'first', trial_start: start, trial_end: end });
      const read = async () =>
        (
          await c.query(
            `select plan, status, trial_start, trial_end from auth.subscription
              where stripe_subscription_id = $1`,
            [stripeId],
          )
        ).map((r) => ({
          ...r,
          trial_start: (r.trial_start as Date | null)?.toISOString() ?? null,
          trial_end: (r.trial_end as Date | null)?.toISOString() ?? null,
        }));
      const iso = (s: string) => new Date(s).toISOString();
      expect(await read()).toEqual([
        { plan: 'first', status: 'trialing', trial_start: iso(start), trial_end: iso(end) },
      ]);
      // The trial ended early (Stripe moves trial_end to now): the new end is kept, the plan stays.
      const ended = '2026-12-05T00:00:00+00:00';
      await save({ plan: 'second', status: 'active', trial_start: start, trial_end: ended });
      expect(await read()).toEqual([
        { plan: 'first', status: 'active', trial_start: iso(start), trial_end: iso(ended) },
      ]);
      // A call that names no trial column keeps the stored dates.
      await save({ plan: 'third', status: 'past_due' });
      expect(await read()).toEqual([
        { plan: 'first', status: 'past_due', trial_start: iso(start), trial_end: iso(ended) },
      ]);
      // Another column of the table is still refused (`cancel_at` is written since migration 5990).
      expect(
        await refusal(c, 'select platform_api.auth_subscription_save($1::jsonb)', [
          JSON.stringify({
            reference_id: org,
            stripe_subscription_id: stripeId,
            stripe_schedule_id: 's',
          }),
        ]),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
    });
  });
});

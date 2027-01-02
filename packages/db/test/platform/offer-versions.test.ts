// Migration platform/4201 (TOF1S06a): the versions of an offer. What a visitor and a signup get of them,
// the numbers a family shares while signups run at once, an offer without an end, and the two functions of
// a company: the record types of its offer (`tenant_offer_kinds`) and going on with the next one
// (`tenant_take_offer`). The calls run as `erp_client` through `platformApi()` on connections of their
// own, so the rows are committed. The database is this file's own: it holds offers without an end, which a
// server of before TOF1S06b cannot answer in staff's list (`trials.offers.list`).
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { platformUrlOf } from '../../src/env.ts';
import { hostChanges, platformApi } from '../../src/index.ts';
import { dbUrlEnv, pollUntil, newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_offers_');
let db: ScratchDb;
const connected = <T>(role: 'client' | 'migrator', fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', fn, db.env);

const RUN = uuid().replaceAll('-', '').slice(-10);
const PLAN = `ofv_${RUN}`;
const NEXT_PLAN = `ofv_${RUN}_n`;
const PLANS = [PLAN, NEXT_PLAN];
const DAY = 86_400;
const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const address = (): string => `ofv.${uuid().slice(-12)}@example.test`;
const network = (): string => sha256(`ofv-${uuid()}`);
const code = (): string => `ofv-${uuid().slice(-12)}`;

const api = () => platformApi('client', db.env);
const sql = (text: string, params: unknown[] = []) =>
  connected('migrator', (c) => c.query(text, params));
/** The same API over five pools of four connections, so that twenty calls are under way at once. */
const apiOf = (n: number) => {
  const url = new URL(platformUrlOf('client', db.env));
  url.searchParams.set('application_name', `ofv${n % 5}`);
  return platformApi('client', {
    ...db.env,
    ...dbUrlEnv('platform', { url: url.toString() }, 'client'),
  });
};

/** What a call came to: its answer, or the message of its error. */
const outcome = <T>(call: Promise<T>): Promise<T | string> =>
  call.catch((error: unknown) => String((error as { message?: unknown }).message));
const sqlState = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'ok',
    (error: unknown) => String((error as { code?: unknown }).code),
  );

interface Version {
  id?: string;
  scope?: 'campaign' | 'plan' | 'prospect';
  plan?: string;
  code?: string;
  email?: string;
  days?: number | null;
  card?: boolean;
  status?: 'draft' | 'active' | 'ended';
  family?: string;
  offered?: boolean;
  nextFamily?: string;
  perPerson?: number;
  kinds?: string[] | null;
  title?: Record<string, string> | null;
  description?: Record<string, string> | null;
  limits?: Record<string, number>;
  maxUses?: number | null;
  uses?: number;
  /** Seconds from now; negative is past. */
  validFor?: number;
}

/** Stores one version, a card-less campaign of 14 days unless said otherwise; answers its id. */
async function version(v: Version = {}): Promise<string> {
  const id = v.id ?? uuid();
  const scope = v.scope ?? 'campaign';
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, email, days, card_required, status, family, offered, next_family,
        per_person, record_types, title, description, limits, max_uses, uses, valid_until, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6::int, $7, $8, $9::uuid, $10, $11::uuid, $12::int,
             case when $13::text is null then null
                  else array(select jsonb_array_elements_text($13::text::jsonb)) end,
             $14::text::jsonb, $15::text::jsonb, $16::text::jsonb, $17::int, $18::int,
             now() + $19::int * interval '1 second', $20::uuid)`,
    [
      id,
      scope,
      scope === 'campaign' ? (v.code ?? code()) : null,
      v.plan ?? PLAN,
      scope === 'prospect' ? (v.email ?? address()) : null,
      v.days === undefined ? 14 : v.days,
      v.card ?? false,
      v.status ?? 'active',
      v.family ?? '00000000-0000-0000-0000-000000000000',
      v.offered ?? true,
      v.nextFamily ?? null,
      v.perPerson ?? 1,
      v.kinds ? JSON.stringify(v.kinds) : null,
      v.title ? JSON.stringify(v.title) : null,
      v.description ? JSON.stringify(v.description) : null,
      JSON.stringify(v.limits ?? { seats: 3 }),
      v.maxUses ?? null,
      v.uses ?? 0,
      v.validFor ?? null,
      uuid(),
    ],
  );
  return id;
}
/** Two versions of one offer: the older one, no longer offered, and the one a new visitor gets. */
async function twoVersions(v: Version = {}, older: Version = {}, newer: Version = {}) {
  const same = { ...v, code: v.code ?? code() };
  const old = await version({ ...same, ...older, offered: false });
  const now = await version({ ...same, ...newer, family: old });
  return { old, now, code: same.code };
}
const usesOf = async (...ids: string[]): Promise<unknown[]> =>
  (
    await sql(
      `select o.uses from unnest($1::uuid[]) with ordinality i (id, n)
         join platform.trial_offers o on o.id = i.id order by i.n`,
      [ids],
    )
  ).map((r) => r.uses);

interface Signup {
  id: string;
  subdomain: string;
  email: string;
}
async function signup(
  offerId: string | null,
  s: { email?: string; status?: 'started' | 'paid'; plan?: string } = {},
): Promise<Signup> {
  const id = uuid();
  const made = {
    id,
    subdomain: `ofv${id.replaceAll('-', '').slice(-14)}`,
    email: s.email ?? address(),
  };
  await sql(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id, created_at)
     values ($1::uuid, $2, $3::uuid, 'OFV', $4, $5, 1, $6, $7::uuid, now())`,
    [id, made.email, uuid(), made.subdomain, s.plan ?? PLAN, s.status ?? 'started', offerId],
  );
  return made;
}
const mark = (s: Signup, ip = network()) => api().signup_mark_trial(s.id, ip);
const provision = async (s: Signup, by = api()): Promise<string> =>
  by.provision_tenant(s.id, uuid(), uuid(), `${s.subdomain}.ofv.test`);

/** A company that signed up on the version without a card. */
async function company(offerId: string, email = address()): Promise<string> {
  const s = await signup(offerId, { email });
  expect(await mark(s), 'the signup gets the offer').toBe(true);
  return provision(s);
}
const subscribe = async (tenantId: string, status: string): Promise<void> => {
  await organization(tenantId);
  await sql(
    `insert into auth.subscription (id, plan, reference_id, status, stripe_subscription_id)
     values ($1::uuid, $2, $3::uuid, $4, $5)`,
    [uuid(), PLAN, tenantId, status, `sub_ofv_${uuid()}`],
  );
};
const organization = (tenantId: string) =>
  sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'OFV', $2, now()) on conflict (id) do nothing`,
    [tenantId, `ofv-${tenantId}`],
  );
const close = (tenantId: string) =>
  sql(`update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`, [
    tenantId,
  ]);
/** Ends the company's trial `days` days ago. */
const endTrial = (tenantId: string, days = 1) =>
  sql(
    `update platform.tenant_billing set trial_ends_at = now() - $2::int * interval '1 day'
      where tenant_id = $1::uuid`,
    [tenantId, days],
  );

/** Everything `tenant_take_offer` may write, as JSON text. */
const rowsOf = async (tenantId: string): Promise<unknown> =>
  (
    await sql(
      `select (select to_jsonb(t) from platform.tenants t where t.id = $1::uuid)::text as tenant,
              (select to_jsonb(b) from platform.tenant_billing b where b.tenant_id = $1::uuid)::text as billing,
              (select to_jsonb(o) from platform.tenant_overrides o where o.tenant_id = $1::uuid)::text as dates,
              (select jsonb_agg(u order by u.id) from platform.trial_uses u where u.tenant_id = $1::uuid)::text as used,
              (select jsonb_agg(jsonb_build_array(o.id, o.uses) order by o.id)
                 from platform.trial_offers o where o.plan_key = any($2::text[]))::text as uses`,
      [tenantId, PLANS],
    )
  )[0];
/** The refusal of `tenant_take_offer`, which must leave every row as it was. */
async function refused(tenantId: string, versionId: string): Promise<unknown> {
  const before = await rowsOf(tenantId);
  const answer = await outcome(api().tenant_take_offer(tenantId, versionId));
  expect(await rowsOf(tenantId)).toEqual(before);
  return answer;
}
const billingOf = async (tenantId: string) =>
  (
    await sql(
      `select t.plan_key as plan, b.trial_offer_id::text as offer, b.offer_taken_at is not null as taken,
              extract(epoch from b.trial_ends_at - now())::int as ends,
              (select s.state from platform_api.billing_state(t.id) s) as state
         from platform.tenants t join platform.tenant_billing b on b.tenant_id = t.id
        where t.id = $1::uuid`,
      [tenantId],
    )
  )[0];

/** Waits until a connection of this database waits for a lock that `pid` holds. */
const blockedBy = (c: SqlRunner) =>
  pollUntil(
    async () =>
      (
        await sql(
          `select count(*)::int as n from pg_stat_activity a
            where (select $1::int) = any (pg_blocking_pids(a.pid))`,
          [(await c.query('select pg_backend_pid() as pid'))[0]?.pid],
        )
      )[0]?.n,
    (n) => Number(n) > 0,
  );
/** `first` in a transaction of its own that is still open when `second` waits for it; both answers. */
async function whileOpen<T>(
  first: (c: SqlRunner) => Promise<unknown>,
  second: () => Promise<T>,
): Promise<T | string> {
  return connected('migrator', async (c) => {
    await c.query('begin');
    await first(c);
    const answer = outcome(second());
    await blockedBy(c);
    await c.query('commit');
    return answer;
  });
}

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql(
    `insert into platform.plans (key, name, public) values ($1, 'OFV', false), ($2, 'OFV next', false)`,
    PLANS,
  );
  // Going on with a next offer is a feature of the plan.
  await sql(`insert into platform.features (key) values ('billing.offers') on conflict do nothing`);
  await sql(
    `insert into platform.plan_features (plan_key, feature_key) values ($1, 'billing.offers')`,
    [PLAN],
  );
}, SCRATCH_TIMEOUT_MS);

describe('the versions of an offer (4201)', () => {
  it('a row that names no family is the one version of its own, offered, as every offer of before', async () => {
    const id = uuid();
    await sql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
       values ($1::uuid, 'campaign', $2, $3, 14, true, $1::uuid)`,
      [id, code(), PLAN],
    );
    const [row] = await sql(
      `select family::text, offered, next_family, per_person, record_types, title, description, status
         from platform.trial_offers where id = $1::uuid`,
      [id],
    );
    expect(row).toEqual({
      family: id,
      offered: true,
      next_family: null,
      per_person: 1,
      record_types: null,
      title: null,
      description: null,
      status: 'active',
    });
  });

  it.each(['campaign', 'prospect', 'plan'] as const)(
    'a %s offer: a new visitor gets the offered version; a signup on the older one is set, marked and provisioned on it',
    async (scope) => {
      const email = address();
      const offer = await twoVersions({ scope, email }, { days: 30 }, { days: 7 });
      const asked = scope === 'campaign' ? offer.code : null;
      expect(await api().trial_offer_resolve(PLAN, asked, email)).toEqual({
        id: offer.now,
        days: 7,
        cardRequired: false,
      });
      const s = await signup(null, { email });
      await api().signup_set_offer(s.id, offer.old);
      expect(await mark(s)).toBe(true);
      const tenantId = await provision(s);
      const billing = await billingOf(tenantId);
      expect(billing).toMatchObject({ offer: offer.old, state: 'trialing' });
      expect(Number(billing?.ends)).toBeGreaterThan(29 * DAY);
      expect(await usesOf(offer.old, offer.now)).toEqual([1, 1]);
      await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [
        offer.now,
      ]);
    },
  );

  it('a draft is given to nobody: not by its code, its address, its plan or its id', async () => {
    const email = address();
    const drafts = {
      campaign: await version({ status: 'draft', code: `ofv-draft-${RUN}` }),
      prospect: await version({ status: 'draft', scope: 'prospect', email }),
      plan: await version({ status: 'draft', scope: 'plan' }),
    };
    expect(await api().trial_offer_resolve(PLAN, `ofv-draft-${RUN}`, email)).toBeNull();
    expect(await api().plan_by_offer(PLAN, `ofv-draft-${RUN}`, email)).toBeNull();
    for (const [scope, id] of Object.entries(drafts)) {
      const s = await signup(null, { email });
      expect(await outcome(api().signup_set_offer(s.id, id)), scope).toBe('OFFER_NOT_VALID');
      expect(await api().offer_get(id), scope).toBeNull();
      const named = await signup(id, { email });
      expect(await mark(named), scope).toBe(false);
      expect(await api().signup_plan_by_offer(named.id), scope).toBeNull();
    }
    expect(await usesOf(...Object.values(drafts))).toEqual([0, 0, 0]);
  });

  it('a code and a plan belong to one offer among the offered, active versions, and a family offers one', async () => {
    const own = code();
    const first = await version({ code: own });
    expect(await sqlState(version({ code: own }))).toBe('23505');
    expect(await sqlState(version({ code: own, family: first }))).toBe('23505');
    expect(await sqlState(version({ family: first }))).toBe('23505');
    expect(await sqlState(version({ family: first, status: 'draft' }))).toBe('23505');
    // An older version, a draft and an ended offer keep the code.
    expect(await sqlState(version({ code: own, family: first, offered: false }))).toBe('ok');
    expect(await sqlState(version({ code: own, status: 'draft' }))).toBe('ok');
    expect(await sqlState(version({ code: own, status: 'ended' }))).toBe('ok');
    const plan = await version({ scope: 'plan', plan: NEXT_PLAN });
    expect(await sqlState(version({ scope: 'plan', plan: NEXT_PLAN }))).toBe('23505');
    expect(
      await sqlState(version({ scope: 'plan', plan: NEXT_PLAN, family: plan, offered: false })),
    ).toBe('ok');
    await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [plan]);
    expect(await sqlState(version({ scope: 'plan', plan: NEXT_PLAN, status: 'ended' }))).toBe('ok');
  });

  it('refuses what an offer cannot be', async () => {
    expect(await sqlState(version({ days: null }))).toBe('ok');
    expect(await sqlState(version({ days: null, card: true }))).toBe('23514');
    expect(await sqlState(version({ kinds: [] }))).toBe('23514');
    expect(await sqlState(version({ perPerson: 0 }))).toBe('23514');
    // A draft, because what a published version gives is refused by another rule (4202).
    const id = await version({ status: 'draft' });
    for (const set of [
      `title = '"text"'`,
      `description = '[]'`,
      'record_types = array[null]::text[]',
      `family = '00000000-0000-0000-0000-000000000000'`,
    ]) {
      const call = sql(`update platform.trial_offers set ${set} where id = $1::uuid`, [id]);
      expect(await sqlState(call), set).toBe('23514');
    }
  });

  it('uses, the most uses, the time and the end are the same on every version, whichever is written', async () => {
    const offer = await twoVersions();
    const third = await version({ code: offer.code, family: offer.old, offered: false });
    const ids = [offer.old, offer.now, third];
    const set = (id: string, what: string) =>
      sql(`update platform.trial_offers set ${what} where id = $1::uuid`, [id]);
    const read = async () =>
      (
        await sql(
          `select distinct uses, max_uses, valid_until::date::text as valid, status
             from platform.trial_offers where id = any($1::uuid[])`,
          [ids],
        )
      ).map((r) => Object.values(r));
    await set(offer.old, 'uses = uses + 2');
    await set(third, 'uses = uses + 1, max_uses = 9');
    await set(offer.now, `valid_until = '2099-05-06T00:00:00Z'`);
    expect(await read()).toEqual([[3, 9, '2099-05-06', 'active']]);
    // A new version starts with them, whatever it says itself.
    const own = { uses: 50, maxUses: 1 };
    ids.push(await version({ code: offer.code, family: offer.old, offered: false, ...own }));
    expect(await read()).toEqual([[3, 9, '2099-05-06', 'active']]);
    await set(offer.old, `status = 'ended'`);
    expect(await read()).toEqual([[3, 9, '2099-05-06', 'ended']]);
    ids.push(await version({ code: offer.code, family: offer.old, offered: false }));
    expect(await read()).toEqual([[3, 9, '2099-05-06', 'ended']]);
    await set(offer.now, `status = 'active'`);
    expect(await read()).toEqual([[3, 9, '2099-05-06', 'active']]);
  });

  it('the plan an offer opens (5986) is open through no version once the offer is used up', async () => {
    const offer = await twoVersions({ maxUses: 1 });
    const s = await signup(offer.old);
    expect(await api().signup_plan_by_offer(s.id)).toMatchObject({ key: PLAN });
    expect(await api().plan_by_offer(PLAN, offer.code, 'x@example.test')).toMatchObject({
      key: PLAN,
    });
    expect(await mark(await signup(offer.now))).toBe(true);
    expect(await api().signup_plan_by_offer(s.id)).toBeNull();
    expect(await api().plan_by_offer(PLAN, offer.code, 'x@example.test')).toBeNull();
    expect(await api().trial_offer_resolve(PLAN, offer.code, 'x@example.test')).toBeNull();
  });

  it('offer_get: title, text and kinds of the version asked for, offered or not, and the title of what follows', async () => {
    const next = await twoVersions(
      { days: null },
      { title: { en: 'Before' } },
      { title: { en: 'After' } },
    );
    const offer = await twoVersions(
      { nextFamily: next.old },
      { title: { en: 'First', de: 'Erste' }, description: { en: 'Text' }, kinds: ['a', 'b'] },
    );
    expect(await api().offer_get(offer.old)).toMatchObject({
      title: { en: 'First', de: 'Erste' },
      description: { en: 'Text' },
      recordTypes: ['a', 'b'],
      next: { en: 'After' },
    });
    expect(await api().offer_get(offer.now)).toMatchObject({
      title: null,
      description: null,
      recordTypes: null,
      next: { en: 'After' },
    });
    // Not where nobody could go on: the plan of the offer lacks the feature.
    const without = await version({ nextFamily: next.old, plan: NEXT_PLAN });
    expect(await api().offer_get(without)).toMatchObject({ next: null });
    await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [next.old]);
    expect((await api().offer_get(offer.now))?.next).toBeNull();
    expect(await api().offer_get(next.now)).toBeNull();
  });
});

describe('the numbers of an offer while signups run at once', () => {
  const TWENTY = Array.from({ length: 20 }, (_, n) => n);

  it('20 without a card over two versions with room for 10: exactly 10 get it, both rows say 10', async () => {
    const offer = await twoVersions({ maxUses: 10 });
    const signups = await Promise.all(TWENTY.map((n) => signup(n % 2 ? offer.old : offer.now)));
    const marked = await Promise.all(
      signups.map((s, n) => outcome(apiOf(n).signup_mark_trial(s.id, network()))),
    );
    expect(marked.filter((m) => m === true)).toHaveLength(10);
    expect(marked.filter((m) => m === false)).toHaveLength(10);
    expect(await usesOf(offer.old, offer.now)).toEqual([10, 10]);
    const made = await Promise.all(
      signups.filter((_, n) => marked[n]).map((s, n) => outcome(provision(s, apiOf(n)))),
    );
    expect(made.filter((id) => !/^[0-9a-f-]{36}$/.test(id))).toEqual([]);
    expect(await usesOf(offer.old, offer.now)).toEqual([10, 10]);
  });

  it('20 with a card, who have paid: all get their workspace, both rows say 20, and the next signup does not get the offer', async () => {
    const offer = await twoVersions({ card: true, maxUses: 10 });
    const signups = await Promise.all(
      TWENTY.map((n) => signup(n % 2 ? offer.old : offer.now, { status: 'paid' })),
    );
    const made = await Promise.all(signups.map((s, n) => outcome(provision(s, apiOf(n)))));
    expect(made.filter((id) => !/^[0-9a-f-]{36}$/.test(id))).toEqual([]);
    expect(new Set(made).size).toBe(20);
    expect(await usesOf(offer.old, offer.now)).toEqual([20, 20]);
    for (const id of [offer.old, offer.now]) {
      const s = await signup(null);
      expect(await outcome(api().signup_set_offer(s.id, id))).toBe('OFFER_NOT_VALID');
    }
  });

  it('paid and card-less together: whoever paid is served, whoever did not only while there is room', async () => {
    const offer = await twoVersions({ maxUses: 12 }, { card: true }, { card: false });
    const signups = await Promise.all(
      TWENTY.map((n) => (n % 2 ? signup(offer.old, { status: 'paid' }) : signup(offer.now))),
    );
    const answers = await Promise.all(
      signups.map((s, n) =>
        outcome<unknown>(
          n % 2 ? provision(s, apiOf(n)) : apiOf(n).signup_mark_trial(s.id, network()),
        ),
      ),
    );
    const paid = answers.filter((_, n) => n % 2);
    const free = answers.filter((_, n) => n % 2 === 0);
    expect(paid.filter((id) => !/^[0-9a-f-]{36}$/.test(String(id)))).toEqual([]);
    expect(free.filter((m) => typeof m !== 'boolean')).toEqual([]);
    const marked = free.filter((m) => m === true).length;
    // 10 paid and 10 free with room for 12: two free ones fit in whatever the order was.
    expect(marked).toBeGreaterThanOrEqual(2);
    expect(await usesOf(offer.old, offer.now)).toEqual([10 + marked, 10 + marked]);
    // Full now: one more free signup is refused, one more who paid is served.
    expect(await mark(await signup(offer.now))).toBe(false);
    await provision(await signup(offer.old, { status: 'paid' }));
    expect(await usesOf(offer.old, offer.now)).toEqual([11 + marked, 11 + marked]);
  });

  it('provisioning waits for the family before it locks a version, and counts what was committed', async () => {
    const offer = await twoVersions({ card: true });
    const s = await signup(offer.old, { status: 'paid' });
    const made = await whileOpen(
      async (c) => {
        await c.query('select platform.trial_offer_family_lock($1::uuid)', [offer.old]);
        await c.query('update platform.trial_offers set uses = uses + 4 where id = $1::uuid', [
          offer.now,
        ]);
      },
      () => provision(s),
    );
    expect(made).toMatch(/^[0-9a-f-]{36}$/);
    expect(await usesOf(offer.old, offer.now)).toEqual([5, 5]);
  });

  it('an offer with one version is ended by whoever locks its row first, while a signup waits for it', async () => {
    const id = await version();
    const s = await signup(id);
    const marked = await connected('migrator', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform.trial_offers where id = $1::uuid for update', [id]);
      const answer = outcome(mark(s));
      await blockedBy(c);
      // The signup holds the family by now and waits for the row: this must not wait for the signup.
      await c.query(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [id]);
      await c.query('commit');
      return answer;
    });
    expect(marked).toBe(false);
    expect(await usesOf(id)).toEqual([0]);
  });

  it('a use that is not committed yet keeps no foreign key waiting: a payment that names the offer goes on', async () => {
    // `billing_clock_save` (5981) looks at the company's offer while it holds the lock of the token meter,
    // for which `tenant_take_offer` waits: the header of 4201, "Out of this order".
    const next = await twoVersions({ plan: NEXT_PLAN, days: null });
    const now = await version({ nextFamily: next.old });
    const tenantId = await company(now);
    const s = await signup(now);
    const named = (ids: string[]) =>
      sqlState(
        sql('select 1 from platform.trial_offers where id = any($1::uuid[]) for key share nowait', [
          ids,
        ]),
      );
    await connected('migrator', async (c) => {
      await c.query('begin');
      await c.query('select platform_api.signup_mark_trial($1::uuid, $2)', [s.id, network()]);
      expect(await named([now])).toBe('ok');
      await c.query('commit');
      await c.query('begin');
      await c.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid)', [
        tenantId,
        next.now,
      ]);
      expect(await named([next.old, next.now])).toBe('ok');
      await c.query('commit');
    });
    expect(await usesOf(now, next.old, next.now)).toEqual([2, 1, 1]);
  });

  it('a new version waits for a use that is not committed yet and starts with it', async () => {
    const own = code();
    const id = await version({ code: own });
    const added = await whileOpen(
      (c) => c.query('update platform.trial_offers set uses = 7 where id = $1::uuid', [id]),
      () => version({ code: own, family: id, offered: false }),
    );
    expect(await usesOf(id, added)).toEqual([7, 7]);
  });
});

describe('provision_tenant beside the lock of the family', () => {
  it('on an offer without an end: the workspace has the offer and no end, and its use is its own', async () => {
    const id = await version({ days: null });
    const tenantId = await company(id);
    expect(await billingOf(tenantId)).toEqual({
      plan: PLAN,
      offer: id,
      taken: false,
      ends: null,
      state: 'active',
    });
    expect(
      await sql(
        'select no_end, card_required from platform.trial_uses where tenant_id = $1::uuid',
        [tenantId],
      ),
    ).toEqual([{ no_end: true, card_required: false }]);
  });

  it('tells its errors as before and leaves nothing behind; a signup that has its workspace keeps it', async () => {
    const id = await version({ card: true });
    const call = (signupId: string, host: string) =>
      outcome(api().provision_tenant(signupId, uuid(), uuid(), host));
    expect(await call(uuid(), 'nobody.ofv.test')).toBe('SIGNUP_NOT_FOUND');
    const started = await signup(id);
    expect(await call(started.id, `${started.subdomain}.ofv.test`)).toBe('SIGNUP_NOT_PAID');
    const paid = await signup(id, { status: 'paid' });
    expect(await call(paid.id, 'other.ofv.test')).toBe('INVALID_HOSTNAME');
    expect(await usesOf(id)).toEqual([0]);
    const tenantId = await provision(paid);
    expect(await provision(paid)).toBe(tenantId);
    expect(await usesOf(id)).toEqual([1]);
  });

  it('keeps the lock of the family while it waits for a version: the lock and the workspace are one transaction', async () => {
    const offer = await twoVersions({ card: true });
    const s = await signup(offer.old, { status: 'paid' });
    const [made, held] = await connected('migrator', async (c) => {
      await c.query('begin');
      // The row `provision_tenant` locks: it waits here, after the family was locked.
      await c.query('select 1 from platform.trial_offers where id = $1::uuid for update', [
        offer.old,
      ]);
      const answer = outcome(provision(s));
      await blockedBy(c);
      const locks = await sql(
        `select count(*)::int as n from pg_locks l
          where l.locktype = 'advisory' and l.granted
            and ((l.classid::bigint << 32) | l.objid::bigint)
                = hashtextextended('platform.trial_offers:family:' || $1::uuid, 0)
            and (select $2::int) = any (pg_blocking_pids(l.pid))`,
        [offer.old, (await c.query('select pg_backend_pid() as pid'))[0]?.pid],
      );
      await c.query('commit');
      return [await answer, locks[0]?.n];
    });
    expect(held, 'whoever waits for the row holds the lock of the family').toBe(1);
    expect(made).toMatch(/^[0-9a-f-]{36}$/);
    expect(await usesOf(offer.old, offer.now)).toEqual([1, 1]);
  });

  it('counts one change of hostnames for each call, made or refused, as before', async () => {
    const s = await signup(await version({ card: true }), { status: 'paid' });
    const before = hostChanges();
    await provision(s);
    expect(hostChanges()).toBe(before + 1);
    expect(await outcome(api().provision_tenant(uuid(), uuid(), uuid(), 'nobody.ofv.test'))).toBe(
      'SIGNUP_NOT_FOUND',
    );
    expect(hostChanges()).toBe(before + 2);
  });
});

describe('how often one address may have an offer', () => {
  it.each([
    [1, [true, false]],
    [2, [true, true, false]],
  ] as const)(
    'without an end and %i for a person: open workspaces over all versions, one that is not made yet too',
    async (perPerson, answers) => {
      const offer = await twoVersions({ days: null, perPerson });
      const email = address();
      for (const [n, answer] of answers.entries()) {
        const s = await signup(n % 2 ? offer.old : offer.now, {
          email: n ? email.toUpperCase() : email,
        });
        expect(await mark(s), `signup ${n + 1}`).toBe(answer);
      }
      expect(await mark(await signup(offer.now))).toBe(true);
    },
  );

  it('without an end: once the first workspace is closed the address may have one again', async () => {
    const id = await version({ days: null });
    const email = address();
    const first = await company(id, email);
    const again = await signup(id, { email });
    expect(await mark(again)).toBe(false);
    await close(first);
    expect(await mark(again)).toBe(true);
  });

  it('a trial with an end and an offer without one do not count for each other, either way round', async () => {
    const [ends, goesOn] = [await version(), await version({ days: null })];
    for (const order of [
      [ends, goesOn],
      [goesOn, ends],
    ]) {
      const email = address();
      for (const id of order) expect(await mark(await signup(id, { email }))).toBe(true);
      // Each rule still holds for its own kind.
      for (const id of order) expect(await mark(await signup(id, { email }))).toBe(false);
    }
  });

  it('a prospect offer with an end is free of the rule for an address; its number for a person holds without one', async () => {
    const email = address();
    expect(await mark(await signup(await version(), { email }))).toBe(true);
    const ends = await version({ scope: 'prospect', email });
    expect(await mark(await signup(ends, { email }))).toBe(true);
    expect(await mark(await signup(ends, { email }))).toBe(true);
    const goesOn = await version({ scope: 'prospect', email, days: null });
    expect(await mark(await signup(goesOn, { email }))).toBe(true);
    expect(await mark(await signup(goesOn, { email }))).toBe(false);
  });

  it('at most 3 from one network address in 24 hours, with and without an end together', async () => {
    const ids = [await version(), await version({ days: null })];
    const ip = network();
    for (let n = 0; n < 3; n++) expect(await mark(await signup(ids[n % 2] ?? ''), ip)).toBe(true);
    for (const id of ids) expect(await mark(await signup(id), ip)).toBe(false);
  });
});

describe('tenant_offer_kinds', () => {
  it('the kinds of the offer during a trial, null after it, with a paid plan and without an offer', async () => {
    const id = await version({ kinds: ['task', 'note'] });
    const tenantId = await company(id);
    expect(await api().tenant_offer_kinds(tenantId)).toEqual(['task', 'note']);
    await endTrial(tenantId);
    expect(await api().tenant_offer_kinds(tenantId)).toBeNull();
    const paying = await company(id);
    await subscribe(paying, 'active');
    expect(await api().tenant_offer_kinds(paying)).toBeNull();
    const none = await provision(await signup(null, { status: 'paid' }));
    expect(await api().tenant_offer_kinds(none)).toBeNull();
    expect(await outcome(api().tenant_offer_kinds(uuid()))).toBe('TENANT_NOT_FOUND');
  });

  it('null for an offer with all kinds; an offer without a single limit holds too', async () => {
    expect(await api().tenant_offer_kinds(await company(await version()))).toBeNull();
    const bare = await company(await version({ kinds: ['task'], limits: {} }));
    expect(await api().tenant_offer_kinds(bare)).toEqual(['task']);
  });

  it('is the offer whose limits `billing_state` answers, whatever that function says of it', async () => {
    const tenantId = await company(await version({ days: null, kinds: ['task'] }));
    const state = await api().billing_state(tenantId);
    expect(await api().tenant_offer_kinds(tenantId)).toEqual(state.trialLimits ? ['task'] : null);
  });
});

describe('tenant_take_offer', () => {
  /** A trial of 14 days that names an offer as the next one. */
  async function pair(next: Version = {}, present: Version = {}) {
    const after = await version({ plan: NEXT_PLAN, days: null, ...next });
    const now = await version({ nextFamily: after, ...present });
    return { now, after };
  }

  it('from a running trial and after its end: the offer, its plan, no end, one use; a date to shut goes', async () => {
    for (const ended of [false, true]) {
      const { now, after } = await pair();
      const tenantId = await company(now);
      if (ended) await endTrial(tenantId);
      await sql(
        `insert into platform.tenant_overrides (tenant_id, shut_until)
         values ($1::uuid, now() + interval '90 days')`,
        [tenantId],
      );
      expect((await billingOf(tenantId))?.state).toBe(ended ? 'restricted' : 'trialing');
      expect(await api().tenant_take_offer(tenantId, after)).toEqual({
        taken: true,
        planKey: NEXT_PLAN,
        offerId: after,
      });
      expect(await billingOf(tenantId)).toEqual({
        plan: NEXT_PLAN,
        offer: after,
        taken: true,
        ends: null,
        state: 'active',
      });
      expect(await usesOf(now, after)).toEqual([1, 1]);
      const [row] = await sql(
        `select (select shut_until from platform.tenant_overrides where tenant_id = $1::uuid) as shut,
                (select jsonb_agg(jsonb_build_array(u.no_end, u.card_required, u.ip_hash) order by u.created_at)
                   from platform.trial_uses u where u.tenant_id = $1::uuid) as used,
                (select count(distinct u.email_hash)::int
                   from platform.trial_uses u where u.tenant_id = $1::uuid) as addresses`,
        [tenantId],
      );
      const signedUp = [false, false, expect.any(String)];
      expect(row).toEqual({ shut: null, addresses: 1, used: [signedUp, [true, false, null]] });
    }
  });

  it('a next offer with days: its end is counted from now, and a date to shut after it stays', async () => {
    const { now, after } = await pair({ days: 30 });
    const tenantId = await company(now);
    await endTrial(tenantId);
    await sql(
      `insert into platform.tenant_overrides (tenant_id, shut_until)
       values ($1::uuid, now() + interval '90 days')`,
      [tenantId],
    );
    expect(await api().tenant_take_offer(tenantId, after)).toMatchObject({ taken: true });
    const billing = await billingOf(tenantId);
    expect(billing).toMatchObject({ offer: after, state: 'trialing' });
    expect(Math.round(Number(billing?.ends) / DAY)).toBe(30);
    const [dates] = await sql(
      'select shut_until is not null as stays from platform.tenant_overrides where tenant_id = $1::uuid',
      [tenantId],
    );
    expect(dates).toEqual({ stays: true });
  });

  it('of what staff gave a company only a date to shut before the new end goes, all else stays', async () => {
    const { now, after } = await pair({ days: 30 });
    const tenantId = await company(now);
    await sql(
      `insert into platform.tenant_overrides
         (tenant_id, features, limits, grace_days, grace_until, shut_days, shut_until, override_reason,
          override_at, setting_preset)
       values ($1::uuid, '{"a.b":true}', '{"seats":7}', 3, now() + interval '5 days', 9,
               now() + interval '20 days', 'a reason', now(), 'named')`,
      [tenantId],
    );
    const given = async () =>
      (
        await sql(
          `select (to_jsonb(o) - 'shut_until')::text as rest, o.shut_until
             from platform.tenant_overrides o where o.tenant_id = $1::uuid`,
          [tenantId],
        )
      )[0];
    const before = await given();
    expect(before?.shut_until).not.toBeNull();
    expect(await api().tenant_take_offer(tenantId, after)).toMatchObject({ taken: true });
    expect(await given()).toEqual({ rest: before?.rest, shut_until: null });
  });

  it('from an offer without an end to the next one', async () => {
    const { now, after } = await pair({}, { days: null });
    const tenantId = await company(now);
    expect(await api().tenant_take_offer(tenantId, after)).toMatchObject({ taken: true });
    expect(await billingOf(tenantId)).toMatchObject({ plan: NEXT_PLAN, offer: after, ends: null });
  });

  it('asked again, and ten times at once: done once, one use, every answer names the same offer', async () => {
    const { now, after } = await pair();
    const tenantId = await company(now);
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, n) => outcome(apiOf(n).tenant_take_offer(tenantId, after))),
    );
    const done = (taken: boolean) => ({ taken, planKey: NEXT_PLAN, offerId: after });
    expect(answers.filter((a) => typeof a !== 'object')).toEqual([]);
    expect(answers.filter((a) => (a as { taken: boolean }).taken)).toEqual([done(true)]);
    const before = await rowsOf(tenantId);
    expect(await api().tenant_take_offer(tenantId, after)).toEqual(done(false));
    expect(await rowsOf(tenantId)).toEqual(before);
    expect(await usesOf(after)).toEqual([1]);
  });

  it.each([
    ['active', 'HAS_SUBSCRIPTION'],
    ['trialing', 'HAS_SUBSCRIPTION'],
    ['past_due', 'HAS_SUBSCRIPTION'],
    // Over, and no day is known: refused by another name since migration 6190 (offer-after-plan.test.ts).
    ['canceled', 'NOT_ENDED'],
    ['unpaid', 'NOT_ENDED'],
    ['incomplete', null],
    ['incomplete_expired', null],
    ['paused', null],
  ])('a subscription that is %s: refused %s', async (status, code) => {
    const { now, after } = await pair();
    const tenantId = await company(now);
    await subscribe(tenantId, status);
    if (code) expect(await refused(tenantId, after)).toBe(code);
    else expect(await api().tenant_take_offer(tenantId, after)).toMatchObject({ taken: true });
  });

  it('NOT_OPEN: closed, past the time after the end, with a debt, or paid with no subscription here yet', async () => {
    const { now, after } = await pair();
    const closed = await company(now);
    await close(closed);
    expect(await refused(closed, after)).toBe('NOT_OPEN');
    const over = await company(now);
    await endTrial(over, 400);
    expect(await refused(over, after)).toBe('NOT_OPEN');
    for (const days of [1, 20]) {
      const owes = await company(now);
      await sql(
        `update platform.tenant_billing set past_due_since = now() - $2::int * interval '1 day'
          where tenant_id = $1::uuid`,
        [owes, days],
      );
      expect(await refused(owes, after), `${days} days`).toBe('NOT_OPEN');
    }
    const card = await version({ card: true, nextFamily: after });
    for (const id of [card, now, null]) {
      const paid = await provision(await signup(id, { status: 'paid' }));
      expect(await refused(paid, after)).toBe('NOT_OPEN');
    }
    expect(await outcome(api().tenant_take_offer(uuid(), after))).toBe('TENANT_NOT_FOUND');
  });

  it('NO_OFFER: the present offer names none, or no use names the company', async () => {
    const { now, after } = await pair();
    const without = await company(await version());
    expect(await refused(without, after)).toBe('NO_OFFER');
    const unnamed = await company(now);
    await sql('update platform.trial_uses set tenant_id = null where tenant_id = $1::uuid', [
      unnamed,
    ]);
    expect(await refused(unnamed, after)).toBe('NO_OFFER');
  });

  it('OFFER_CHANGED: another offer, an older version, a draft, ended, late or used up', async () => {
    const next = await twoVersions({ plan: NEXT_PLAN, days: null });
    const now = await version({ nextFamily: next.old });
    const tenantId = await company(now);
    expect(await refused(tenantId, uuid())).toBe('OFFER_CHANGED');
    expect(await refused(tenantId, await version({ days: null }))).toBe('OFFER_CHANGED');
    expect(await refused(tenantId, next.old)).toBe('OFFER_CHANGED');
    // What was published is no draft again (4202), so the draft is the one version another offer has.
    const draft = await version({ plan: NEXT_PLAN, days: null, status: 'draft' });
    const before = await company(await version({ nextFamily: draft }));
    expect(await refused(before, draft)).toBe('OFFER_CHANGED');
    for (const [gone, back] of [
      [`status = 'ended'`, `status = 'active'`],
      [`valid_until = now() - interval '1 second'`, 'valid_until = null'],
      ['uses = 2, max_uses = 2', 'uses = 0, max_uses = null'],
    ]) {
      await sql(`update platform.trial_offers set ${gone} where id = $1::uuid`, [next.now]);
      expect(await refused(tenantId, next.now), gone).toBe('OFFER_CHANGED');
      await sql(`update platform.trial_offers set ${back} where id = $1::uuid`, [next.now]);
    }
    expect(await api().tenant_take_offer(tenantId, next.now)).toMatchObject({ taken: true });
    expect(await usesOf(next.old, next.now)).toEqual([1, 1]);
  });

  it('OFFER_CHANGED: the plan of the next offer was retired, also while the call waits for it', async () => {
    const { now, after } = await pair();
    const tenantId = await company(now);
    const retire = `update platform.plans set status = 'retired' where key = $1`;
    try {
      const answer = await whileOpen(
        async (c) => {
          // As `plans.save`, which counts the companies on the plan under this lock.
          await c.query('select 1 from platform.plans where key = $1 for update', [NEXT_PLAN]);
          await c.query(retire, [NEXT_PLAN]);
        },
        () => api().tenant_take_offer(tenantId, after),
      );
      expect(answer).toBe('OFFER_CHANGED');
      expect(await refused(tenantId, after)).toBe('OFFER_CHANGED');
    } finally {
      await sql(`update platform.plans set status = 'active' where key = $1`, [NEXT_PLAN]);
    }
    expect(await api().tenant_take_offer(tenantId, after)).toMatchObject({ taken: true });
  });

  it('OFFER_NEEDS_CARD', async () => {
    const { now, after } = await pair({ days: 14, card: true });
    expect(await refused(await company(now), after)).toBe('OFFER_NEEDS_CARD');
  });

  it('ALREADY_USED without an end: as many other open companies of the address as one person may have', async () => {
    const { now, after } = await pair();
    const email = address();
    const other = await company(after, email);
    const tenantId = await company(now, email);
    expect(await refused(tenantId, after)).toBe('ALREADY_USED');
    // A version that lets one person have two; the other company is on the one before it.
    await sql('update platform.trial_offers set offered = false where id = $1::uuid', [after]);
    const two = await version({ plan: NEXT_PLAN, days: null, family: after, perPerson: 2 });
    expect(await outcome(api().tenant_take_offer(tenantId, two))).toMatchObject({ taken: true });
    await close(other);
    await close(tenantId);
  });

  it('two companies of one address, both at once: one of them gets the offer', async () => {
    const { now, after } = await pair();
    const email = address();
    const prospect = await version({ scope: 'prospect', email, nextFamily: after });
    const both = [await company(now, email), await company(prospect, email)];
    const answers = await Promise.all(
      both.map((id, n) => outcome(apiOf(n).tenant_take_offer(id, after))),
    );
    expect(answers.filter((a) => a === 'ALREADY_USED')).toHaveLength(1);
    expect(answers.filter((a) => typeof a === 'object')).toHaveLength(1);
    expect(await usesOf(after)).toEqual([1]);
    // Once that company is closed the other may take it.
    const first = typeof answers[0] === 'object' ? 0 : 1;
    await close(both[first] ?? '');
    expect(await api().tenant_take_offer(both[1 - first] ?? '', after)).toMatchObject({
      taken: true,
    });
  });

  it('ALREADY_USED with an end: another company of the address had one, or this one had this offer', async () => {
    const { now, after } = await pair({ days: 30 });
    const email = address();
    const tenantId = await company(now, email);
    const prospect = await version({ scope: 'prospect', email });
    const other = await company(prospect, email);
    expect(await refused(tenantId, after)).toBe('ALREADY_USED');
    // Once ever: closing the other changes nothing.
    await close(other);
    expect(await refused(tenantId, after)).toBe('ALREADY_USED');

    // Two offers that name each other: each is taken once.
    const ring = uuid();
    const back = await version({ nextFamily: ring });
    await version({ id: ring, days: 7, nextFamily: back });
    const around = await company(back);
    expect(await api().tenant_take_offer(around, ring)).toMatchObject({ taken: true });
    expect(await refused(around, back)).toBe('ALREADY_USED');
  });

  it.each(['the payment', 'the offer'])(
    'beside billing_subscription_save, %s first: the paid plan stands',
    async (first) => {
      const { now, after } = await pair();
      const tenantId = await company(now);
      await organization(tenantId);
      const sub = `sub_ofv_${uuid()}`;
      const { token } = await api().billing_event_state('', sub, new Date());
      const row = {
        id: uuid(),
        plan: PLAN,
        reference_id: tenantId,
        stripe_subscription_id: sub,
        status: 'active',
        seats: 1,
      };
      const take = () => api().tenant_take_offer(tenantId, after);
      const pay = () =>
        api().billing_subscription_save(row, { planKey: PLAN, token, asOf: null, beside: false });
      if (first === 'the payment') {
        const answer = await whileOpen(
          (c) =>
            c.query(
              `select platform_api.billing_subscription_save($1::text::jsonb, $2, $3, null, false)`,
              [JSON.stringify(row), PLAN, token],
            ),
          take,
        );
        expect(answer).toBe('HAS_SUBSCRIPTION');
        expect(await usesOf(after)).toEqual([0]);
      } else {
        const answer = await whileOpen(
          (c) =>
            c.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid)', [tenantId, after]),
          pay,
        );
        expect(answer).toBe('saved');
      }
      expect(await billingOf(tenantId)).toMatchObject({ plan: PLAN, state: 'active' });
      expect(await refused(tenantId, after)).toBe('HAS_SUBSCRIPTION');
    },
  );
});

describe('the functions of 4201', () => {
  it('are security definer with a fixed search_path, for the two API roles by name; the tables stay closed', async () => {
    const rows = await sql(
      `select p.oid::regprocedure::text as name, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config,
              (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
                 from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('platform_api', 'platform')
          and p.proname in ('offer_family_lock', 'tenant_offer_kinds', 'tenant_take_offer',
            'signup_mark_trial', 'trial_offer_resolve', 'offer_get', 'trial_offer_family_lock',
            'trial_open_workspaces', 'trial_offer_version_new', 'trial_offer_family_equal',
            'tenant_offer_taken')
        order by 1`,
    );
    const config = 'search_path=pg_catalog, platform, pg_temp';
    const ofApi = { definer: true, config, grantees: 'erp_admin,erp_client' };
    const own = { definer: false, config, grantees: null };
    expect(Object.fromEntries(rows.map(({ name, ...rest }) => [name, rest]))).toEqual({
      'platform.tenant_offer_taken()': own,
      'platform.trial_offer_family_equal()': own,
      'platform.trial_offer_family_lock(uuid)': { ...own, grantees: 'erp_admin' },
      'platform.trial_offer_version_new()': own,
      'platform.trial_open_workspaces(text,uuid,uuid)': own,
      'platform_api.offer_family_lock(uuid,text)': ofApi,
      'platform_api.offer_get(uuid)': ofApi,
      'platform_api.signup_mark_trial(uuid,text)': ofApi,
      'platform_api.tenant_offer_kinds(uuid)': ofApi,
      'platform_api.tenant_take_offer(uuid,uuid)': ofApi,
      'platform_api.trial_offer_resolve(text,text,text)': ofApi,
    });
    for (const table of ['trial_offers', 'trial_uses', 'tenant_billing']) {
      const call = connected('client', (c) => c.query(`select 1 from platform.${table} limit 1`));
      expect(await sqlState(call), table).toBe('42501');
    }
  });
});

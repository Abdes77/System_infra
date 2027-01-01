// Migration platform/4242 (TOF3S03): the places of an offer that may be used so often only. A signup with a
// card holds one while its payment page can be paid, so the last place goes to one person. The calls run as
// `erp_client` through `platformApi()` on connections of their own; the database is this file's own.
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { platformUrlOf } from '../../src/env.ts';
import { platformApi } from '../../src/index.ts';
import { dbUrlEnv, newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_places_');
let db: ScratchDb;
const PLAN = 'ofp_plan';
const NEXT = 'ofp_next';
const TWENTY = Array.from({ length: 20 }, (_, n) => n);
const HOLD_SECONDS = 100 * 60;

const connected = <T>(role: 'client' | 'migrator', fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', fn, db.env);
const sql = (text: string, params: unknown[] = []) =>
  connected('migrator', (c) => c.query(text, params));
const api = () => platformApi('client', db.env);
/** The same API over five pools, so that twenty calls are under way at once. */
const apiOf = (n: number) => {
  const url = new URL(platformUrlOf('client', db.env));
  url.searchParams.set('application_name', `ofp${n % 5}`);
  return platformApi('client', {
    ...db.env,
    ...dbUrlEnv('platform', { url: url.toString() }, 'client'),
  });
};
const outcome = <T>(call: Promise<T>): Promise<T | string> =>
  call.catch((error: unknown) => String((error as { message?: unknown }).message));
const network = (): string => createHash('sha256').update(uuid()).digest('hex');
const address = (): string => `ofp.${uuid().slice(-12)}@example.test`;

interface Version {
  card?: boolean;
  days?: number | null;
  maxUses?: number | null;
  uses?: number;
  family?: string;
  offered?: boolean;
  nextFamily?: string;
  plan?: string;
  code?: string;
}
async function version(v: Version = {}): Promise<string> {
  const id = uuid();
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, max_uses, uses, family, offered, next_family, created_by)
     values ($1::uuid, 'campaign', $2, $3, $4::int, $5, $6::int, $7::int, $8::uuid, $9, $10::uuid, $1::uuid)`,
    [
      id,
      v.code ?? `ofp-${id.slice(-12)}`,
      v.plan ?? PLAN,
      v.days === undefined ? 14 : v.days,
      v.card ?? true,
      v.maxUses === undefined ? 1 : v.maxUses,
      v.uses ?? 0,
      v.family ?? '00000000-0000-0000-0000-000000000000',
      v.offered ?? true,
      v.nextFamily ?? null,
    ],
  );
  return id;
}
async function twoVersions(v: Version = {}) {
  const code = `ofp-${uuid().slice(-12)}`;
  const old = await version({ ...v, code, offered: false });
  return { old, now: await version({ ...v, code, family: old }), code };
}
interface Signup {
  id: string;
  email: string;
  userId: string;
  subdomain: string;
}
async function signup(
  s: { email?: string; userId?: string; offer?: string } = {},
): Promise<Signup> {
  const id = uuid();
  const made = {
    id,
    email: s.email ?? address(),
    userId: s.userId ?? uuid(),
    subdomain: `ofp${id.replaceAll('-', '').slice(-14)}`,
  };
  await sql(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id)
     values ($1::uuid, $2, $3::uuid, 'OFP', $4, $5, 1, 'started', $6::uuid)`,
    [id, made.email, made.userId, made.subdomain, PLAN, s.offer ?? null],
  );
  return made;
}
const set = (s: Signup, offer: string, by = api()) =>
  outcome(by.signup_set_offer(s.id, offer).then(() => 'held'));
const mark = (s: Signup) => api().signup_mark_trial(s.id, network());
const provision = (s: Signup, by = api()) =>
  by.provision_tenant(s.id, uuid(), uuid(), `${s.subdomain}.ofp.test`);
const pay = (s: Signup) => api().signup_mark_paid(s.id);
/** Moves the end of a hold `seconds` from now. */
const holdEnds = (s: Signup, seconds: number) =>
  sql(
    `update platform.signups set offer_held_until = now() + $2::int * interval '1 second' where id = $1::uuid`,
    [s.id, seconds],
  );
const left = async (family: string): Promise<number | null> => {
  const [row] = await sql('select platform.offer_places_left($1::uuid, null, null)::int as n', [
    family,
  ]);
  return row?.n as number | null;
};
const heldFor = async (s: Signup): Promise<number | null> => {
  const [row] = await sql(
    `select extract(epoch from offer_held_until - now())::int as n from platform.signups where id = $1::uuid`,
    [s.id],
  );
  return row?.n as number | null;
};
/**
 * Starts the calls while the rows of their signups are locked, and lets them go in the same moment once
 * every one of them waits: at once for real, also over connections that were opened only just now.
 */
async function together<T>(signups: Signup[], calls: () => Promise<T>[]): Promise<T[]> {
  return connected('migrator', async (c) => {
    await c.query('begin');
    await c.query('select 1 from platform.signups where id = any($1::uuid[]) for update', [
      signups.map((s) => s.id),
    ]);
    const running = calls();
    let waiting = 0;
    for (let tries = 0; tries < 400 && waiting < running.length; tries++) {
      await new Promise((done) => setTimeout(done, 25));
      const [row] = await c.query(
        `select count(*)::int as n from pg_locks
          where locktype = 'transactionid' and not granted
            and transactionid::text = pg_current_xact_id()::xid::text`,
      );
      waiting = row?.n as number;
    }
    await c.query('commit');
    expect(waiting).toBe(running.length);
    return Promise.all(running);
  });
}
const usesOf = async (family: string) =>
  (
    await sql('select uses from platform.trial_offers where family = $1::uuid order by id', [
      family,
    ])
  ).map((r) => r.uses);

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql(
    `insert into platform.plans (key, name, public) values ($1, 'OFP', false), ($2, 'OFP next', false)`,
    [PLAN, NEXT],
  );
}, SCRATCH_TIMEOUT_MS);

describe('the last place (4242)', () => {
  it('20 at once, with a card: exactly one holds it', async () => {
    const offer = await version();
    const signups = await Promise.all(TWENTY.map(() => signup()));
    const answers = await together(signups, () => signups.map((s, n) => set(s, offer, apiOf(n))));
    expect(answers.filter((a) => a === 'held')).toHaveLength(1);
    expect(answers.filter((a) => a === 'OFFER_NOT_VALID')).toHaveLength(19);
    expect(await left(offer)).toBe(0);
    const winner = signups[answers.indexOf('held')] as Signup;
    expect(await heldFor(winner)).toBeGreaterThan(HOLD_SECONDS - 60);
    expect(await heldFor(winner)).toBeLessThanOrEqual(HOLD_SECONDS);
  });

  it('two versions share their places: 20 at once over both with room for 5', async () => {
    const offer = await twoVersions({ maxUses: 5 });
    const signups = await Promise.all(TWENTY.map(() => signup()));
    const answers = await together(signups, () =>
      signups.map((s, n) => set(s, n % 2 ? offer.old : offer.now, apiOf(n))),
    );
    expect(answers.filter((a) => a === 'held')).toHaveLength(5);
    expect(await left(offer.old)).toBe(0);
  });

  it('with and without a card together: takers and holders are never more than the places', async () => {
    const old = await version({ maxUses: 5, offered: false });
    const now = await version({ family: old, card: false, maxUses: 5 });
    const signups = await Promise.all(
      TWENTY.map((n) => (n % 2 ? signup() : signup({ offer: now }))),
    );
    const answers = await together(signups, () =>
      signups.map((s, n) =>
        n % 2 ? set(s, old, apiOf(n)) : outcome(apiOf(n).signup_mark_trial(s.id, network())),
      ),
    );
    expect(answers.filter((a) => a === 'held' || a === true)).toHaveLength(5);
    expect(answers.filter((a) => a === 'OFFER_NOT_VALID' || a === false)).toHaveLength(15);
    expect(await left(old)).toBe(0);
  });

  it('a transaction that is undone gives its place back to whoever waits', async () => {
    const offer = await version();
    const [first, second] = [await signup(), await signup()];
    const answer = await connected('client', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform_api.signup_set_offer($1::uuid, $2::uuid)', [
        first.id,
        offer,
      ]);
      const waiting = set(second, offer);
      await c.query('select pg_sleep(0.2)');
      await c.query('rollback');
      return waiting;
    });
    expect(answer).toBe('held');
    expect(await heldFor(first)).toBeNull();
  });
});

describe('how long a place is held', () => {
  it('while started until its time; while paid until the company is made, whatever the time says', async () => {
    const offer = await twoVersions();
    const first = await signup();
    expect(await set(first, offer.now)).toBe('held');
    await holdEnds(first, 1);
    expect(await set(await signup(), offer.now)).toBe('OFFER_NOT_VALID');
    await holdEnds(first, -1);
    expect(await left(offer.old)).toBe(1);

    // Paid: the time is over and the place is still theirs.
    await pay(first);
    expect(await left(offer.old)).toBe(0);
    expect(await set(await signup(), offer.now)).toBe('OFFER_NOT_VALID');
    // Made: counted in the uses of every version, and not once more as held.
    await provision(first);
    expect(await usesOf(offer.old)).toEqual([1, 1]);
    expect(await left(offer.old)).toBe(0);
  });

  it('a place that ran out goes to the next person, and the first one may take it again only when it is free', async () => {
    const offer = await version();
    const [first, second] = [await signup(), await signup()];
    expect(await set(first, offer)).toBe('held');
    await holdEnds(first, 0);
    expect(await set(second, offer)).toBe('held');
    expect(await set(first, offer)).toBe('OFFER_NOT_VALID');
    expect(await api().signup_offer_release(second.id)).toBe(true);
    expect(await set(first, offer)).toBe('held');
  });

  it('the same signup again keeps its one place, and another offer gives it back', async () => {
    const offer = await version();
    const other = await version({ maxUses: null });
    const s = await signup();
    expect(await set(s, offer)).toBe('held');
    await holdEnds(s, 60);
    expect(await set(s, offer)).toBe('held');
    expect(await heldFor(s)).toBeGreaterThan(HOLD_SECONDS - 60);
    expect(await left(offer)).toBe(0);
    expect(await set(s, other)).toBe('held');
    expect(await left(offer)).toBe(1);
    expect(await heldFor(s)).toBeLessThanOrEqual(0);
  });

  it('without a limit, or without a card, nothing is held', async () => {
    for (const offer of [
      await version({ maxUses: null }),
      await version({ card: false, maxUses: 3 }),
    ]) {
      const s = await signup();
      expect(await set(s, offer)).toBe('held');
      expect(await heldFor(s)).toBeNull();
    }
  });

  it('who has paid has a place when the version needs a card, also one that held none; without a card none', async () => {
    // The limit came after the signup got the offer: it held nothing, and its company will be counted.
    const late = await version({ maxUses: null });
    const payer = await signup();
    expect(await set(payer, late)).toBe('held');
    expect(await heldFor(payer)).toBeNull();
    await sql('update platform.trial_offers set max_uses = 1 where id = $1::uuid', [late]);
    expect(await left(late)).toBe(1);
    await pay(payer);
    expect(await left(late)).toBe(0);
    expect(await set(await signup(), late)).toBe('OFFER_NOT_VALID');
    await provision(payer);
    expect(await usesOf(late)).toEqual([1]);
    expect(await left(late)).toBe(0);

    // From the version with a card to the one without, then paid: its company uses up nothing.
    const old = await version({ maxUses: 2, offered: false });
    const free = await version({ family: old, card: false, maxUses: 2 });
    const s = await signup();
    expect(await set(s, old)).toBe('held');
    expect(await set(s, free)).toBe('held');
    await pay(s);
    expect(await left(old)).toBe(2);
    await provision(s);
    expect(await usesOf(old)).toEqual([0, 0]);
    expect(await left(old)).toBe(2);
  });

  it('the offer ended while a signup waited for its turn: it is read again and refused', async () => {
    const offer = await version({ maxUses: 5 });
    const s = await signup();
    const answer = await connected('migrator', async (c) => {
      await c.query('begin');
      await c.query('select platform.trial_offer_family_lock($1::uuid)', [offer]);
      const waiting = set(s, offer);
      await c.query('select pg_sleep(0.2)');
      await c.query(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [
        offer,
      ]);
      await c.query('commit');
      return waiting;
    });
    expect(answer).toBe('OFFER_NOT_VALID');
    expect(await heldFor(s)).toBeNull();
  });

  it.each(['repeatable read', 'serializable'])(
    'a %s transaction, which would count what was true before it waited, finds no free place',
    async (level) => {
      const old = await version({ maxUses: 2, offered: false });
      const free = await version({
        family: old,
        card: false,
        maxUses: 2,
        code: `ofp-i${uuid().slice(-10)}`,
      });
      const [row] = await sql('select code from platform.trial_offers where id = $1::uuid', [free]);
      const [first, second, cardless] = [
        await signup(),
        await signup(),
        await signup({ offer: free }),
      ];
      const answers = await connected('client', async (c) => {
        await c.query(`begin isolation level ${level}`);
        // Its one moment: from here on it does not see what others commit.
        await c.query('select 1');
        expect(await set(first, old)).toBe('held');
        const found = await c.query(
          'select id from platform_api.trial_offer_resolve($1::text, $2::text, $3::text)',
          [PLAN, row?.code, address()],
        );
        const marked = await c.query(
          'select platform_api.signup_mark_trial($1::uuid, $2::text) as marked',
          [cardless.id, network()],
        );
        const late = await outcome(
          c
            .query('select 1 from platform_api.signup_set_offer($1::uuid, $2::uuid)', [
              second.id,
              old,
            ])
            .then(() => 'held'),
        );
        await c.query('rollback');
        return { found, marked, late };
      });
      expect(answers).toEqual({ found: [], marked: [{ marked: false }], late: 'OFFER_NOT_VALID' });
      // One place is held, and the other one is there for a transaction that reads what is committed.
      expect(await left(old)).toBe(1);
      expect(await set(second, old)).toBe('held');
      expect(await left(old)).toBe(0);
    },
  );

  it('without a limit no lock of the offer is taken, with one it is', async () => {
    const locks = (offer: string, s: Signup) =>
      connected('client', async (c) => {
        await c.query('begin');
        await c.query('select 1 from platform_api.signup_set_offer($1::uuid, $2::uuid)', [
          s.id,
          offer,
        ]);
        const [row] = await c.query(
          `select count(*)::int as n from pg_locks
            where pid = pg_backend_pid() and locktype = 'advisory'`,
        );
        await c.query('rollback');
        return row?.n;
      });
    expect(await locks(await version({ maxUses: null }), await signup())).toBe(0);
    expect(await locks(await version({ card: false, maxUses: 3 }), await signup())).toBe(0);
    expect(await locks(await version({ maxUses: 3 }), await signup())).toBe(1);
  });
});

describe('who is counted', () => {
  it('a place held counts for a trial without a card, for a company that goes on, and for who asks', async () => {
    const old = await version({ maxUses: 1, offered: false });
    const now = await version({
      family: old,
      card: false,
      maxUses: 1,
      code: `ofp-c${uuid().slice(-10)}`,
    });
    const holder = await signup();
    expect(await set(holder, old)).toBe('held');
    expect(await mark(await signup({ offer: now }))).toBe(false);

    const [row] = await sql('select code from platform.trial_offers where id = $1::uuid', [now]);
    const code = row?.code as string;
    expect(await api().trial_offer_resolve(PLAN, code, address())).toBeNull();
    // Whoever holds it finds the offer, in whatever case the address is written.
    expect(await api().trial_offer_resolve(PLAN, code, holder.email.toUpperCase())).toMatchObject({
      id: now,
    });
    await api().signup_offer_release(holder.id);
    expect(await api().trial_offer_resolve(PLAN, code, address())).toMatchObject({ id: now });
    expect(await mark(await signup({ offer: now }))).toBe(true);
  });

  it("who has paid the last place does not find the offer a second time: a paid place is nobody's to take over", async () => {
    const offer = await version({ code: `ofp-p${uuid().slice(-10)}` });
    const [row] = await sql('select code from platform.trial_offers where id = $1::uuid', [offer]);
    const code = row?.code as string;
    const holder = await signup();
    expect(await set(holder, offer)).toBe('held');
    expect(await api().trial_offer_resolve(PLAN, code, holder.email)).toMatchObject({ id: offer });
    await pay(holder);
    expect(await api().trial_offer_resolve(PLAN, code, holder.email)).toBeNull();
    expect(await api().trial_offer_resolve(PLAN, code, address())).toBeNull();
  });

  it('a company that goes on with the next offer: refused while its last place is held, taken afterwards', async () => {
    const withCard = await version({ plan: PLAN, maxUses: 1, offered: false });
    const next = await version({ family: withCard, card: false, days: null, maxUses: 1 });
    const present = await version({ card: false, maxUses: null, nextFamily: withCard });
    const s = await signup({ offer: present });
    expect(await mark(s)).toBe(true);
    const tenantId = await provision(s);
    const holder = await signup();
    expect(await set(holder, withCard)).toBe('held');
    // What the company is shown (4203, 4248) is what it would be given.
    expect(await api().tenant_next_offer(tenantId)).toBeNull();
    expect(await outcome(api().tenant_take_offer(tenantId, next))).toBe('OFFER_CHANGED');
    await api().signup_offer_release(holder.id);
    expect(await api().tenant_next_offer(tenantId)).toMatchObject({ id: next });
    expect(await api().tenant_take_offer(tenantId, next)).toMatchObject({ taken: true });
    expect(await left(withCard)).toBe(0);
  });

  it('staff lower the limit under what is held: nobody new, and who holds a place is served', async () => {
    const offer = await version({ maxUses: 2 });
    const [a, b] = [await signup(), await signup()];
    expect([await set(a, offer), await set(b, offer)]).toEqual(['held', 'held']);
    await sql('update platform.trial_offers set max_uses = 1 where id = $1::uuid', [offer]);
    expect(await left(offer)).toBe(-1);
    for (const s of [a, b]) {
      await pay(s);
      await provision(s);
    }
    expect(await usesOf(offer)).toEqual([2]);
    expect(await set(await signup(), offer)).toBe('OFFER_NOT_VALID');
  });
});

describe('one person, one place', () => {
  it('another signup of the same person is refused while the first holds a place, and named', async () => {
    const offer = await twoVersions({ maxUses: 5 });
    const person = { email: address(), userId: uuid() };
    const [first, second] = [await signup(person), await signup(person)];
    const stranger = await signup();
    expect(await set(first, offer.old)).toBe('held');
    expect(await set(stranger, offer.now)).toBe('held');
    expect(await set(second, offer.now)).toBe('OFFER_NOT_VALID');
    expect(await api().signup_offer_mine(second.id, offer.now)).toEqual([first.id]);
    expect(await api().signup_offer_mine(first.id, offer.now)).toEqual([]);
    expect(await api().signup_offer_mine(second.id, await version())).toEqual([]);
    expect(await api().signup_offer_release(first.id)).toBe(true);
    expect(await api().signup_offer_mine(second.id, offer.now)).toEqual([]);
    expect(await set(second, offer.now)).toBe('held');
    expect(await left(offer.old)).toBe(3);
  });

  it("signups without a user are nobody's: none is named, and none is named to them", async () => {
    const offer = await version({ maxUses: 5 });
    const email = address();
    const [first, second] = [await signup({ email }), await signup({ email })];
    const known = await signup({ email });
    await sql('update platform.signups set user_id = null where id = any($1::uuid[])', [
      [first.id, second.id],
    ]);
    expect(await set(first, offer)).toBe('held');
    expect(await api().signup_offer_mine(second.id, offer)).toEqual([]);
    expect(await api().signup_offer_mine(known.id, offer)).toEqual([]);
    expect(await set(known, offer)).toBe('held');
    expect(await api().signup_offer_mine(first.id, offer)).toEqual([]);
    expect(await api().signup_offer_mine(second.id, offer)).toEqual([]);
  });

  it('20 signups of one person at once: one place', async () => {
    const offer = await version({ maxUses: 5 });
    const person = { email: address(), userId: uuid() };
    const signups = await Promise.all(TWENTY.map(() => signup(person)));
    const answers = await together(signups, () => signups.map((s, n) => set(s, offer, apiOf(n))));
    expect(answers.filter((a) => a === 'held')).toHaveLength(1);
    expect(await left(offer)).toBe(4);
  });

  it('who has paid keeps their place: it is not named and not given back', async () => {
    const offer = await version({ maxUses: 5 });
    const person = { email: address(), userId: uuid() };
    const [first, second] = [await signup(person), await signup(person)];
    expect(await set(first, offer)).toBe('held');
    await pay(first);
    expect(await api().signup_offer_release(first.id)).toBe(false);
    expect(await api().signup_offer_mine(second.id, offer)).toEqual([]);
    expect(await left(offer)).toBe(4);
    expect(await api().signup_offer_release(uuid())).toBe(false);
  });

  it('a release and a payment at the same moment: the place is given back or kept, and counted once', async () => {
    const offer = await version({ maxUses: 20 });
    const signups = await Promise.all(TWENTY.map(() => signup()));
    for (const s of signups) expect(await set(s, offer)).toBe('held');
    const released = await Promise.all(
      signups.flatMap((s, n) => [
        apiOf(n).signup_offer_release(s.id),
        apiOf(n + 1).signup_mark_paid(s.id),
      ]),
    );
    expect(released).toHaveLength(40);
    // Whoever has paid has a place, also when the release came a moment before.
    expect(await left(offer)).toBe(0);
    await Promise.all(signups.map((s, n) => provision(s, apiOf(n))));
    expect(await usesOf(offer)).toEqual([20]);
    expect(await left(offer)).toBe(0);
  });
});

describe('how many places one person and one address may hold unpaid (4243)', () => {
  const take = (s: Signup, offer: string, ip: string | null, by = api()) =>
    outcome(by.signup_take_place(s.id, offer, ip).then(() => 'held'));
  const LIMIT = 'OFFER_HOLDS_LIMIT';
  const rowOf = async (s: Signup) =>
    (
      await sql(
        `select trial_offer_id::text as offer, offer_held_until as until, offer_held_ip as ip
           from platform.signups where id = $1::uuid`,
        [s.id],
      )
    )[0];

  it('a person: three offers at once; the fourth takes nothing; one given back, paid or run out makes room', async () => {
    const person = { email: address(), userId: uuid() };
    const offers = await Promise.all([1, 2, 3, 4, 5, 6].map(() => version({ maxUses: 5 })));
    const signups = await Promise.all(offers.map(() => signup(person)));
    const [a, b, c, d, e, f] = signups as [Signup, Signup, Signup, Signup, Signup, Signup];
    const [o1, o2, o3, o4, o5, o6] = offers as [string, string, string, string, string, string];
    const ip = network();
    for (const [s, o] of [
      [a, o1],
      [b, o2],
      [c, o3],
    ] as const) {
      expect(await take(s, o, ip)).toBe('held');
    }
    expect((await rowOf(a))?.ip).toBe(ip);
    expect(await take(d, o4, network())).toBe(LIMIT);
    expect(await rowOf(d)).toEqual({ offer: null, until: null, ip: null });
    expect(await left(o4)).toBe(5);
    await api().signup_offer_release(a.id);
    expect(await take(d, o4, ip)).toBe('held');
    await pay(b);
    expect(await take(e, o5, ip)).toBe('held');
    expect(await take(f, o6, ip)).toBe(LIMIT);
    await holdEnds(c, -1);
    expect(await take(f, o6, ip)).toBe('held');
    // Taking one's own place again is no second one.
    expect(await take(f, o6, ip)).toBe('held');
  });

  it('an address, 20 people at once: ten; the others take nothing, and another address is free', async () => {
    const offer = await version({ maxUses: 50 });
    const signups = await Promise.all(TWENTY.map(() => signup()));
    const ip = network();
    const answers = await together(signups, () =>
      signups.map((s, n) => take(s, offer, ip, apiOf(n))),
    );
    expect(answers.filter((a) => a === 'held')).toHaveLength(10);
    expect(answers.filter((a) => a === LIMIT)).toHaveLength(10);
    expect(await left(offer)).toBe(40);
    const late = signups[answers.indexOf(LIMIT)] as Signup;
    const first = signups[answers.indexOf('held')] as Signup;
    expect(await take(first, offer, ip)).toBe('held');
    expect(await take(late, offer, network())).toBe('held');
    expect(await take(await signup(), offer, null)).toBe('held');
    await api().signup_offer_release(first.id);
    expect(await take(await signup(), offer, ip)).toBe('held');
  });

  it('one person, four offers at once: three', async () => {
    const person = { email: address(), userId: uuid() };
    const offers = await Promise.all([1, 2, 3, 4].map(() => version({ maxUses: 5 })));
    const signups = await Promise.all(offers.map(() => signup(person)));
    const answers = await together(signups, () =>
      signups.map((s, n) => take(s, offers[n] as string, null, apiOf(n))),
    );
    expect(answers.sort()).toEqual([LIMIT, 'held', 'held', 'held']);
  });

  it('two takings on two offers at one moment wait for each other, by the person and by the address', async () => {
    const ip = network();
    const person = { email: address(), userId: uuid() };
    for (const _ of [1, 2]) {
      expect(await take(await signup(person), await version({ maxUses: 5 }), null)).toBe('held');
    }
    const many = await version({ maxUses: 50 });
    for (let n = 0; n < 9; n += 1) expect(await take(await signup(), many, ip)).toBe('held');
    for (const [who, hash] of [
      [person, null],
      [{}, ip],
    ] as const) {
      const [one, other] = [await signup(who), await signup(who)];
      const [o1, o2] = [await version({ maxUses: 5 }), await version({ maxUses: 5 })];
      await connected('client', async (c) => {
        await c.query('begin');
        await c.query(
          'select 1 from platform_api.signup_take_place($1::uuid, $2::uuid, $3::text)',
          [one.id, o1, hash],
        );
        let answered = false;
        const second = take(other, o2, hash).finally(() => {
          answered = true;
        });
        await new Promise((done) => setTimeout(done, 300));
        expect(answered).toBe(false);
        await c.query('commit');
        expect(await second).toBe(LIMIT);
      });
    }
  });

  it('a place is lost when it was given back, and when less of it is left than a page can be paid', async () => {
    const lost = (s: Signup) => api().signup_place_lost(s.id);
    const offer = await version({ maxUses: 5 });
    const s = await signup();
    expect(await lost(s)).toBe(false);
    expect(await take(s, offer, null)).toBe('held');
    expect(await lost(s)).toBe(false);
    await holdEnds(s, 71 * 60);
    expect(await lost(s)).toBe(false);
    await holdEnds(s, 69 * 60);
    expect(await lost(s)).toBe(true);
    await api().signup_offer_release(s.id);
    expect(await lost(s)).toBe(true);
    // Who has paid needs no page.
    await pay(s);
    expect(await lost(s)).toBe(false);
    expect(await lost({ ...s, id: uuid() })).toBe(false);
  });

  it('a closed signup gets no page and its place stays held until it is given back, runs out or is taken again', async () => {
    const lost = (s: Signup) => api().signup_place_lost(s.id);
    const close = (s: Signup) => api().signup_offer_close(s.id);
    const offer = await version({ maxUses: 1 });
    const person = { email: address(), userId: uuid() };
    const [s, next] = [await signup(person), await signup(person)];
    // One that holds nothing is not closed, and a page without an offer is made for it.
    expect(await close(s)).toBe(false);
    expect(await lost(s)).toBe(false);
    expect(await take(s, offer, null)).toBe('held');
    expect(await close(s)).toBe(true);
    expect(await lost(s)).toBe(true);
    expect(await left(offer)).toBe(0);
    expect(await heldFor(s)).toBeGreaterThan(HOLD_SECONDS - 60);
    expect(await take(await signup(), offer, null)).toBe('OFFER_NOT_VALID');
    // The next start of the same person finds it, also when the one that closed it went no further.
    expect(await api().signup_offer_mine(next.id, offer)).toEqual([s.id]);
    expect(await take(s, offer, null)).toBe('held');
    expect(await lost(s)).toBe(false);
    expect(await close(s)).toBe(true);
    expect(await api().signup_offer_release(s.id)).toBe(true);
    expect(await close(s)).toBe(false);
    expect(await left(offer)).toBe(1);
    // Who has paid is not closed and keeps the place, as it stands.
    expect(await take(next, offer, null)).toBe('held');
    await pay(next);
    expect(await close(next)).toBe(false);
    expect(await api().signup_offer_undo(next.id)).toBe(false);
    expect(await heldFor(next)).toBeGreaterThan(HOLD_SECONDS - 60);
    expect(await left(offer)).toBe(0);
    expect(await close({ ...s, id: uuid() })).toBe(false);
  });

  it('an offer without a card or without a limit holds nothing and is never refused for it', async () => {
    const person = { email: address(), userId: uuid() };
    const ip = network();
    for (const v of [{ card: false }, { maxUses: null }, { maxUses: null }, { card: false }]) {
      const s = await signup(person);
      const offer = await version({ maxUses: 5, ...v });
      expect(await take(s, offer, ip)).toBe('held');
      expect(await rowOf(s)).toEqual({ offer, until: null, ip: null });
    }
  });

  it('a person takes a place of one offer six times in 24 hours; paid ones and those without a page do not count', async () => {
    const offer = await twoVersions({ maxUses: 50 });
    const person = { email: address(), userId: uuid() };
    const again = async () => {
      const s = await signup(person);
      return [s, await take(s, offer.now, network())] as const;
    };
    const starts: Signup[] = [];
    for (let n = 0; n < 6; n += 1) {
      // Of any version: the offer is the same.
      const s = await signup(person);
      expect(await take(s, n % 2 ? offer.old : offer.now, network())).toBe('held');
      await api().signup_offer_release(s.id);
      starts.push(s);
    }
    const [refused, answer] = await again();
    expect(answer).toBe(LIMIT);
    expect(await rowOf(refused)).toEqual({ offer: null, until: null, ip: null });
    // Another offer, and another person.
    expect(await take(await signup(person), await version({ maxUses: 5 }), null)).toBe('held');
    expect(await take(await signup(), offer.now, null)).toBe('held');
    // One that was paid makes room, and so does one a day old.
    await pay(starts[0] as Signup);
    const [seventh, held] = await again();
    expect(held).toBe('held');
    expect((await again())[1]).toBe(LIMIT);
    expect(await api().signup_offer_undo(seventh.id)).toBe(true);
    expect(await api().signup_place_lost(seventh.id)).toBe(true);
    expect(await api().signup_offer_undo(seventh.id)).toBe(false);
    const [eighth, room] = await again();
    expect(room).toBe('held');
    await api().signup_offer_release(eighth.id);
    expect((await again())[1]).toBe(LIMIT);
    await sql(
      `update platform.signups set created_at = created_at - interval '24 hours' where id = $1::uuid`,
      [starts[1]?.id],
    );
    expect((await again())[1]).toBe('held');
  });

  it('over a limit, who holds a place of the offer already is told so first, and keeps that place', async () => {
    const offer = await twoVersions({ maxUses: 50 });
    const person = { email: address(), userId: uuid() };
    const starts: Signup[] = [];
    for (let n = 0; n < 6; n += 1) {
      const s = await signup(person);
      expect(await take(s, n % 2 ? offer.old : offer.now, network())).toBe('held');
      if (n < 5) await api().signup_offer_release(s.id);
      starts.push(s);
    }
    const sixth = starts[5] as Signup;
    const next = await signup(person);
    for (const version_ of [offer.old, offer.now]) {
      expect(await take(next, version_, network())).toBe(LIMIT);
    }
    expect(await heldFor(sixth)).toBeGreaterThan(HOLD_SECONDS - 60);
    expect(await left(offer.old)).toBe(49);
    // With as many places as one may hold, one of them is still taken over: it is no place more.
    const other = { email: address(), userId: uuid() };
    const offers = await Promise.all([1, 2, 3].map(() => version({ maxUses: 5 })));
    for (const o of offers) expect(await take(await signup(other), o, null)).toBe('held');
    const again = await signup(other);
    expect(await take(again, offers[0] as string, null)).toBe('OFFER_NOT_VALID');
    const [before] = await api().signup_offer_mine(again.id, offers[0] as string);
    await api().signup_offer_release(before as string);
    expect(await take(again, offers[0] as string, null)).toBe('held');
    // One that was paid is not started again, whatever the limits say.
    await pay(next);
    expect(await take(next, offer.now, network())).toBe('SIGNUP_NOT_STARTED');
  });

  it('an address that is full: who holds one of its places takes over their own, who comes from elsewhere keeps theirs', async () => {
    const offer = await version({ maxUses: 50 });
    const ip = network();
    const [inside, outside] = [
      { email: address(), userId: uuid() },
      { email: address(), userId: uuid() },
    ];
    for (let n = 0; n < 8; n += 1) expect(await take(await signup(), offer, ip)).toBe('held');
    // A signup whose person is gone counts like any other.
    const nobodys = await signup();
    expect(await take(nobodys, offer, ip)).toBe('held');
    await sql('update platform.signups set user_id = null where id = $1::uuid', [nobodys.id]);
    const mine = await signup(inside);
    expect(await take(mine, offer, ip)).toBe('held');
    const elsewhere = await signup(outside);
    expect(await take(elsewhere, offer, network())).toBe('held');
    expect(await take(await signup(outside), offer, ip)).toBe(LIMIT);
    expect(await heldFor(elsewhere)).toBeGreaterThan(HOLD_SECONDS - 60);

    const again = await signup(inside);
    expect(await take(again, offer, ip)).toBe('OFFER_NOT_VALID');
    expect(await api().signup_offer_mine(again.id, offer)).toEqual([mine.id]);
    await api().signup_offer_release(mine.id);
    expect(await take(again, offer, ip)).toBe('held');
    // Their place of another offer is not taken over, so it counts.
    expect(await take(await signup(inside), await version({ maxUses: 5 }), ip)).toBe(LIMIT);
  });

  it('from one address sixty places in 24 hours over all offers; paid ones do not count', async () => {
    const [one, other] = [await version({ maxUses: 500 }), await version({ maxUses: 500 })];
    const ip = network();
    await sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id,
          created_at, offer_held_until, offer_held_ip)
       select gen_random_uuid(), 'ofp.' || n || '.' || $1 || '@example.test', gen_random_uuid(), 'OFP',
              'ofpa' || n || left($1, 12), $2, 1, case when n between 60 and 100 then 'paid' else 'started' end,
              $3::uuid, now() - case when n > 100 then interval '24 hours' else interval '3 hours' end,
              now() - interval '1 hour', $1
         from generate_series(1, 120) n`,
      [ip, PLAN, one],
    );
    const last = await signup();
    expect(await take(last, other, ip)).toBe('held');
    // Taking one's own place again, here of the other offer, is no place more.
    expect(await take(last, one, ip)).toBe('held');
    expect(await take(last, other, ip)).toBe('held');
    expect(await take(await signup(), other, ip)).toBe(LIMIT);
    expect(await take(await signup(), other, network())).toBe('held');
    expect(await api().signup_offer_undo(last.id)).toBe(true);
    // Four people on two offers at one moment: the one place that is left goes to one of them.
    const four = await Promise.all([1, 2, 3, 4].map(() => signup()));
    const answers = await together(four, () =>
      four.map((s, n) => take(s, n % 2 ? one : other, ip, apiOf(n))),
    );
    expect(answers.sort()).toEqual([LIMIT, LIMIT, LIMIT, 'held']);
  });

  it('a place that is gone is said before the limit; an unknown signup and a paid one as before', async () => {
    const person = { email: address(), userId: uuid() };
    for (const _ of [1, 2, 3]) {
      expect(await take(await signup(person), await version({ maxUses: 5 }), null)).toBe('held');
    }
    const full = await version({ maxUses: 1, uses: 1 });
    const s = await signup(person);
    expect(await take(s, full, null)).toBe('OFFER_NOT_VALID');
    expect(await take({ ...s, id: uuid() }, full, null)).toBe('SIGNUP_NOT_FOUND');
    await pay(s);
    expect(await take(s, full, null)).toBe('SIGNUP_NOT_STARTED');
  });
});

it('two versions of one family: provisioning while others take places, 20 rounds without a deadlock', async () => {
  for (let round = 0; round < 20; round++) {
    const offer = await twoVersions({ maxUses: 3 });
    const payer = await signup();
    expect(await set(payer, offer.old)).toBe('held');
    await pay(payer);
    const others = await Promise.all([signup(), signup(), signup()]);
    const answers = await Promise.all([
      outcome(provision(payer, apiOf(0))),
      ...others.map((s, n) => set(s, n % 2 ? offer.old : offer.now, apiOf(n + 1))),
    ]);
    expect(answers[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(answers.slice(1).sort()).toEqual(['OFFER_NOT_VALID', 'held', 'held']);
    expect(await usesOf(offer.old)).toEqual([1, 1]);
    expect(await left(offer.old)).toBe(0);
  }
});

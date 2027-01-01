// The number of users in force (`seatsInForce`, ../../src/billing/index.ts) is one number for inviting
// and for joining: whoever a company could invite can also join. The number is the running trial's
// where its offer names one, else what the plan, the overrides and the bought seats say.
//   1. each way a company gets its number, asked of `members.invite` and of the acceptance alike;
//   2. the end of a trial: the plan's number holds at once, and nobody is removed;
//   3. people who join at one moment stay within the number;
//   4. joining is whole: nobody is a member without a free place, and whoever joins has the roles of
//      the invitation.
// Every plan and offer here is this file's own, with numbers of its own.
import { join } from 'node:path';
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { getUserRoleIds, type SetUserRolesOptions, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { inviteMember, removeMember } from '../../src/auth/index.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { crmVersion, ROLE_IDS } from '../procedures/support.ts';
import { sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

/** Where the tenant's side of the next joining answers with an error, once. */
type Fault =
  | 'the record of the acceptance'
  | 'the record of the member'
  | 'the roles'
  | 'the map'
  | 'the record of the end';
const gate = vi.hoisted(() => ({
  fault: null as string | null,
  /** Runs right before the error. */
  before: null as (() => Promise<void>) | null,
}));

/** Takes the armed fault when it is `here`, and answers whether it was. */
async function strikes(here: Fault): Promise<boolean> {
  if (gate.fault !== here) return false;
  gate.fault = null;
  const next = gate.before;
  gate.before = null;
  await next?.();
  return true;
}
const noAnswer = () => new Error('the tenant did not answer');

vi.mock('@erp/permissions/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/permissions/server')>();
  return {
    ...real,
    setUserRoles: async (...args: Parameters<typeof real.setUserRoles>) => {
      const [db, actor, userId, roleIds, options] = args;
      if (roleIds.length === 0 || !(await strikes('the roles'))) return real.setUserRoles(...args);
      // The write is made and its transaction undone, as a lost connection does it.
      const failing: SetUserRolesOptions = {
        ...options,
        alongside: async () => {
          throw noAnswer();
        },
      };
      return real.setUserRoles(db, actor, userId, roleIds, failing);
    },
  };
});
vi.mock('../../src/auth/changes.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/changes.ts')>();
  return {
    ...real,
    recordChange: async (...args: Parameters<typeof real.recordChange>) => {
      if (args[2] === 'invitation.accept' && (await strikes('the record of the acceptance'))) {
        throw noAnswer();
      }
      if (args[2] === 'member.add' && (await strikes('the record of the member'))) throw noAnswer();
      if (args[2] === 'member.remove' && (await strikes('the record of the end'))) throw noAnswer();
      return real.recordChange(...args);
    },
  };
});
vi.mock('../../src/scim/mapping.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/scim/mapping.ts')>();
  return {
    ...real,
    recomputeMembers: async (...args: Parameters<typeof real.recomputeMembers>) => {
      if (await strikes('the map')) throw noAnswer();
      return real.recomputeMembers(...args);
    },
  };
});

afterEach(() => {
  gate.fault = null;
  gate.before = null;
});
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const TIMEOUT = 60_000;
const actor = { userId: null, staffId: null, requestId: 'seats-in-force' };
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };

/** The number of a trial's offer; `none`: the offer says no number. */
type OfferSeats = number | 'none';
/** What gives a company its number of users. */
interface Terms {
  /** The number of the plan; without it the plan says none. */
  plan?: number;
  /** The number staff gave this company. */
  override?: number;
  /** The seats bought, on a subscription that is paid or in its trial (`card`). */
  bought?: number;
  /** An offer: a running trial without a card or with one (`card`, with `bought`), or without an end. */
  trial?: { seats: OfferSeats; card?: boolean; noEnd?: boolean };
}

interface Company {
  tenantId: string;
  host: string;
  db: TenantDb;
  owner: TestSession;
  /** One app for all calls of a test, so the request path keeps its copy of the company's state. */
  app: ReturnType<typeof testApp>;
}

const limitsOf = (seats: OfferSeats | undefined) =>
  JSON.stringify(typeof seats === 'number' ? { seats } : {});

async function subscription(tenantId: string, seats: number, status: 'active' | 'trialing') {
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
       stripe_subscription_id, status, seats, period_start, trial_start, trial_end)
     values ($1::uuid, 'standard', $2::uuid, $3, $4, $5::text, $6::int, now() - interval '1 day',
       case when $5::text = 'trialing' then now() - interval '1 day' end,
       case when $5::text = 'trialing' then now() + interval '10 days' end)`,
    [newId(), tenantId, `cus_${newId()}`, `sub_${newId()}`, status, seats],
  );
}

/** A company on a plan of its own, with its owner as the only member. */
async function company(terms: Terms): Promise<Company> {
  const plan = unique('seatplan');
  const email = `${unique('seatowner')}@example.test`;
  const { tenantId, host, users } = await seedTenant({
    subdomain: unique('seats'),
    plan,
    users: [email],
  });
  await sql('update platform.plans set limits = $2::text::jsonb where key = $1', [
    plan,
    limitsOf(terms.plan),
  ]);
  if (terms.override !== undefined) {
    await sql(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [tenantId, limitsOf(terms.override)],
    );
  }
  const { trial } = terms;
  if (terms.bought !== undefined) {
    await subscription(tenantId, terms.bought, trial?.card ? 'trialing' : 'active');
  }
  if (trial) {
    const offer = newId();
    await sql(
      `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by,
         features_off, limits)
       values ($1::uuid, 'plan', $2, $5::int, $3, $1::uuid, '{}', $4::text::jsonb)`,
      [offer, plan, trial.card === true, limitsOf(trial.seats), trial.noEnd ? null : 14],
    );
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
       values ($1::uuid, case when $3 then null else now() + interval '10 days' end, $2::uuid, now())
       on conflict (tenant_id) do update
         set trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id`,
      [tenantId, offer, trial.card === true || trial.noEnd === true],
    );
  }
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: await crmVersion() }],
    doc: { schemaVersion: 1, objects: [] },
  });
  await setUserRoles(db, actor, users[email] as string, [ROLE_IDS.admin]);
  return { tenantId, host, db, owner: await signInAs(email, host), app: testApp() };
}

interface Invited {
  id: string;
  email: string;
}
const callAs = (c: Company, session: TestSession, name: string, input?: unknown) =>
  c.app.as(session, c.host).call(name, input);
const seatsShown = async (c: Company) =>
  ((await callAs(c, c.owner, 'members.list')).data as { seats: unknown }).seats;

async function invite(c: Company, roleIds: string[] = [], by = c.owner) {
  const email = `${unique('seat')}@example.test`;
  const { status, data } = await callAs(c, by, 'members.invite', { email, roleIds });
  return { status, data, made: { email, id: (data as { id: string }).id } as Invited };
}
/** An invitation that is asked, and must be made. */
async function invited(c: Company, roleIds: string[] = [], by = c.owner): Promise<Invited> {
  const { status, data, made } = await invite(c, roleIds, by);
  expect(status, JSON.stringify(data)).toBe(200);
  return made;
}
/** An open invitation from a time with more room: written without asking for a free place. */
async function earlier(c: Company, roleIds: string[] = []): Promise<Invited> {
  const email = `${unique('seat')}@example.test`;
  const headers = new Headers({ cookie: c.owner.cookie, host: c.host });
  return { email, id: (await inviteMember(headers, c.tenantId, email, roleIds)).id };
}

const signIn = (c: Company, person: Invited) => signInAs(person.email, c.host);
async function accept(c: Company, person: Invited, session: TestSession) {
  const res = await c.app.fetch(
    new Request(`https://${c.host}/api/auth/organization/accept-invitation`, {
      method: 'POST',
      headers: {
        origin: `https://${c.host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ invitationId: person.id }),
    }),
  );
  const text = await res.text();
  let code: string | undefined;
  try {
    code = (JSON.parse(text) as { code?: string }).code;
  } catch {
    // An answer without a body has no code.
  }
  return { status: res.status, code };
}
const joins = async (c: Company, person: Invited) => accept(c, person, await signIn(c, person));

const JOINED = { status: 200, code: undefined };
const NO_PLACE = { status: 403, code: 'ORGANIZATION_MEMBERSHIP_LIMIT_REACHED' };

const memberIds = async (c: Company) =>
  (
    await sql(
      'select user_id::text as id from auth.member where organization_id = $1::uuid order by 1',
      [c.tenantId],
    )
  ).map((r) => r.id as string);
const statusOf = async (person: Invited) =>
  (await sql('select status from auth.invitation where id = $1::uuid', [person.id]))[0]?.status;

/** The audit entries about the person's joining, oldest first. */
const joiningEntries = (c: Company, person: Invited, userId: string) =>
  withConn('admin', 'tenant', async (conn) => {
    await conn.query('begin');
    await conn.query(`select set_config('app.tenant_id', $1, true)`, [c.tenantId]);
    const rows = await conn.query<{ action: string }>(
      `select action from tenant.audit_log
        where tenant_id = $1::uuid and (
          (action = 'invitation.accept' and object_id = $2)
          or (action in ('member.add', 'member.remove') and detail->>'userId' = $3))
        order by id`,
      [c.tenantId, person.id, userId],
    );
    await conn.query('rollback');
    return rows.map((r) => r.action);
  });

/** Inviting and joining both hold `limit`, asked of a company whose owner is its only member. */
async function bothHold(c: Company, limit: number): Promise<void> {
  const people: Invited[] = [];
  for (let i = 1; i < limit; i += 1) people.push(await invited(c));
  const refused = await invite(c);
  expect(refused.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: limit, limit } });
  const oneMore = await earlier(c);
  for (const person of people) expect(await joins(c, person)).toEqual(JOINED);
  expect(await joins(c, oneMore)).toEqual(NO_PLACE);
  expect(await memberIds(c)).toHaveLength(limit);
  expect(await statusOf(oneMore)).toBe('pending');
}

describe('the number of users in a running trial', () => {
  it(
    'a trial with more users than its plan: the invited person joins',
    async () => {
      const c = await company({ plan: 1, trial: { seats: 2 } });
      const person = await invited(c);
      expect(await joins(c, person)).toEqual(JOINED);
      expect(await memberIds(c)).toHaveLength(2);
    },
    TIMEOUT,
  );

  it.each<[string, Terms, number]>([
    ['more users than the plan', { plan: 2, trial: { seats: 3 } }, 3],
    // With a card an offer never allows more users than the seats bought (TOF1S09a).
    ['a card and fewer seats bought', { bought: 2, trial: { seats: 3, card: true } }, 2],
    ['a card and the seats of the offer', { bought: 3, trial: { seats: 3, card: true } }, 3],
    ['a card and more seats bought', { bought: 4, trial: { seats: 3, card: true } }, 3],
    ['fewer users than the plan', { plan: 3, trial: { seats: 2 } }, 2],
    ['an offer without an end', { plan: 5, trial: { seats: 3, noEnd: true } }, 3],
    ['an offer that says no number', { plan: 2, trial: { seats: 'none' } }, 2],
  ])(
    '%s: inviting and joining hold one number',
    async (_name, terms, limit) => {
      await bothHold(await company(terms), limit);
    },
    TIMEOUT,
  );
});

describe('seats that change while a trial with a card runs', () => {
  it(
    'fewer: the next person is refused and nobody is put out; more again: the person comes',
    async () => {
      const c = await company({ bought: 3, trial: { seats: 3, card: true } });
      const seats = (n: number) =>
        sql('update auth.subscription set seats = $2::int where reference_id = $1::uuid', [
          c.tenantId,
          n,
        ]);
      expect(await joins(c, await invited(c))).toEqual(JOINED);
      const waits = await invited(c);
      await seats(2);
      expect(await joins(c, waits)).toEqual(NO_PLACE);
      expect((await invite(c)).data).toMatchObject({ code: 'SEAT_LIMIT', data: { limit: 2 } });
      expect(await memberIds(c)).toHaveLength(2);
      // The request path, as it reads the company anew, says the same number.
      c.app = testApp();
      expect(await seatsShown(c)).toMatchObject({ limit: 2 });
      await seats(3);
      expect(await joins(c, waits)).toEqual(JOINED);
      expect(await memberIds(c)).toHaveLength(3);
    },
    TIMEOUT,
  );
});

describe('the number of users without a running trial', () => {
  it.each<[string, Terms, number]>([
    ['bought seats below the number of the plan', { plan: 3, bought: 2 }, 2],
    ['bought seats at the number of the plan', { plan: 2, bought: 2 }, 2],
    ['bought seats above the number of the plan', { plan: 2, bought: 3 }, 2],
    ['bought seats on a plan without a number', { bought: 2 }, 2],
    ['a higher number given by staff', { plan: 1, override: 2 }, 2],
    ['a lower number given by staff', { plan: 3, override: 2 }, 2],
    ['a company without a trial', { plan: 2 }, 2],
  ])(
    '%s',
    async (_name, terms, limit) => {
      await bothHold(await company(terms), limit);
    },
    TIMEOUT,
  );

  it(
    'a plan without a number: nobody is refused',
    async () => {
      const c = await company({});
      for (let i = 0; i < 3; i += 1) expect(await joins(c, await invited(c))).toEqual(JOINED);
      expect(await seatsShown(c)).toEqual({ used: 4, limit: null });
    },
    TIMEOUT,
  );
});

describe('the end of a trial', () => {
  const ends: [string, Terms, (c: Company) => Promise<unknown>][] = [
    [
      'without a card, once the company has paid',
      { plan: 2, trial: { seats: 4 } },
      (c) => subscription(c.tenantId, 5, 'active'),
    ],
    [
      'with a card, at its first payment',
      { plan: 2, bought: 5, trial: { seats: 4, card: true } },
      (c) =>
        sql(`update auth.subscription set status = 'active' where reference_id = $1::uuid`, [
          c.tenantId,
        ]),
    ],
  ];
  it.each(ends)(
    '%s: the number of the plan holds at once, and every member stays',
    async (_name, terms, end) => {
      const c = await company(terms);
      for (let i = 0; i < 2; i += 1) expect(await joins(c, await invited(c))).toEqual(JOINED);
      const open = await invited(c);
      const session = await signIn(c, open);
      const members = await memberIds(c);
      expect(members).toHaveLength(3);

      await end(c);
      const refused = await invite(c);
      expect(refused.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: 4, limit: 2 } });
      expect(await accept(c, open, session)).toEqual(NO_PLACE);
      expect(await statusOf(open)).toBe('pending');
      expect(await memberIds(c)).toEqual(members);
    },
    TIMEOUT,
  );
});

describe('people who join at one moment', () => {
  it.each<[string, Terms]>([
    ['in a trial with more users than its plan', { plan: 2, trial: { seats: 3 } }],
    ['in a trial with fewer users than its plan', { plan: 5, trial: { seats: 3 } }],
    ['without a trial', { plan: 3 }],
  ])(
    '%s: as many as the number in force allows',
    async (_name, terms) => {
      const c = await company(terms);
      const people: { person: Invited; session: TestSession }[] = [];
      for (let i = 0; i < 6; i += 1) {
        const person = await earlier(c);
        people.push({ person, session: await signIn(c, person) });
      }
      const answers = await Promise.all(people.map((p) => accept(c, p.person, p.session)));
      expect(await memberIds(c)).toHaveLength(3);
      expect(answers.filter((a) => a.status === 200)).toHaveLength(2);
      for (const [i, answered] of answers.entries()) {
        if (answered.status === 200) continue;
        expect(answered).toEqual(NO_PLACE);
        expect(await statusOf(people[i]?.person as Invited)).toBe('pending');
      }
    },
    TIMEOUT,
  );
});

describe('joining is whole', () => {
  it.each<[string, Terms]>([
    ['in a trial', { plan: 3, trial: { seats: 2 } }],
    ['without a trial', { plan: 2 }],
  ])(
    'no free place, %s: refused, and the same invitation works once a place is free',
    async (_name, terms) => {
      const c = await company(terms);
      const first = await invited(c);
      const firstSession = await signIn(c, first);
      expect(await accept(c, first, firstSession)).toEqual(JOINED);
      const person = await earlier(c, [ROLE_IDS.sales]);
      const session = await signIn(c, person);

      expect(await accept(c, person, session)).toEqual(NO_PLACE);
      expect(await memberIds(c)).not.toContain(session.userId);
      expect(await statusOf(person)).toBe('pending');
      expect(await joiningEntries(c, person, session.userId)).toEqual([]);
      expect(await getUserRoleIds(c.db, session.userId)).toEqual([]);

      const removed = await callAs(c, c.owner, 'members.remove', { userId: firstSession.userId });
      expect(removed.status, JSON.stringify(removed.data)).toBe(200);
      expect(await accept(c, person, session)).toEqual(JOINED);
      expect(await memberIds(c)).toContain(session.userId);
      expect(await getUserRoleIds(c.db, session.userId)).toEqual([ROLE_IDS.sales]);
      expect(await joiningEntries(c, person, session.userId)).toEqual([
        'invitation.accept',
        'member.add',
      ]);
    },
    TIMEOUT,
  );

  /** The person is no member and holds nothing; their invitation is open. */
  async function undone(c: Company, person: Invited, session: TestSession): Promise<void> {
    expect(await memberIds(c)).not.toContain(session.userId);
    expect(await getUserRoleIds(c.db, session.userId)).toEqual([]);
    expect(await statusOf(person)).toBe('pending');
  }

  it.each<[Fault, string[]]>([
    ['the record of the acceptance', []],
    ['the record of the member', ['invitation.accept']],
    ['the roles', ['invitation.accept', 'member.add', 'member.remove']],
    ['the map', ['invitation.accept', 'member.add', 'member.remove']],
  ])(
    'the tenant does not answer once at %s: nobody joined, and a second try gives exactly the roles of the invitation',
    async (fault, entries) => {
      const c = await company({ plan: 2 });
      const person = await invited(c, [ROLE_IDS.sales]);
      const session = await signIn(c, person);
      gate.fault = fault;
      expect((await accept(c, person, session)).status).toBe(500);
      expect(gate.fault).toBeNull();
      await undone(c, person, session);
      expect(await joiningEntries(c, person, session.userId)).toEqual(entries);
      expect(await seatsShown(c)).toEqual({ used: 2, limit: 2 });

      expect(await accept(c, person, session)).toEqual(JOINED);
      expect(await memberIds(c)).toContain(session.userId);
      expect(await getUserRoleIds(c.db, session.userId)).toEqual([ROLE_IDS.sales]);
      expect(await joiningEntries(c, person, session.userId)).toEqual([
        ...entries,
        'invitation.accept',
        'member.add',
      ]);
    },
    TIMEOUT,
  );

  it(
    'an invitation without roles is undone the same way',
    async () => {
      const c = await company({ plan: 2 });
      const person = await invited(c);
      const session = await signIn(c, person);
      gate.fault = 'the record of the member';
      expect((await accept(c, person, session)).status).toBe(500);
      await undone(c, person, session);
      expect(await accept(c, person, session)).toEqual(JOINED);
      expect(await getUserRoleIds(c.db, session.userId)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'the tenant does not answer at the record of the end either: nobody joined, and the invitation is open',
    async () => {
      const c = await company({ plan: 2 });
      const person = await invited(c, [ROLE_IDS.sales]);
      const session = await signIn(c, person);
      gate.before = async () => {
        gate.fault = 'the record of the end' satisfies Fault;
      };
      gate.fault = 'the map';
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect((await accept(c, person, session)).status).toBe(500);
        const lines = logged.mock.calls.map((call) => String(call[0]));
        expect(lines.filter((line) => line.startsWith('[auth] joining undone'))).toHaveLength(1);
      } finally {
        logged.mockRestore();
      }
      expect(gate.fault).toBeNull();
      await undone(c, person, session);
      expect(await accept(c, person, session)).toEqual(JOINED);
      expect(await getUserRoleIds(c.db, session.userId)).toEqual([ROLE_IDS.sales]);
    },
    TIMEOUT,
  );

  it(
    'the second try asks again whether the inviter covers the roles',
    async () => {
      const c = await company({ plan: 3 });
      const inviter = await invited(c, [ROLE_IDS.admin]);
      const inviterSession = await signIn(c, inviter);
      expect(await accept(c, inviter, inviterSession)).toEqual(JOINED);
      const person = await invited(c, [ROLE_IDS.sales], inviterSession);
      const session = await signIn(c, person);
      gate.fault = 'the roles';
      expect((await accept(c, person, session)).status).toBe(500);
      await undone(c, person, session);

      await setUserRoles(c.db, actor, inviterSession.userId, []);
      expect(await accept(c, person, session)).toEqual({
        status: 400,
        code: 'INVITATION_NOT_FOUND',
      });
      expect(await memberIds(c)).not.toContain(session.userId);
      expect(await getUserRoleIds(c.db, session.userId)).toEqual([]);
      expect(await statusOf(person)).toBe('canceled');
    },
    TIMEOUT,
  );

  it(
    'someone removed meanwhile stays removed: their invitation is not opened again',
    async () => {
      const c = await company({ plan: 2 });
      const person = await invited(c, [ROLE_IDS.sales]);
      const session = await signIn(c, person);
      const headers = new Headers({ cookie: c.owner.cookie, host: c.host });
      gate.before = async () => {
        expect(await removeMember(headers, c.tenantId, session.userId)).toBe(true);
      };
      gate.fault = 'the map';
      expect((await accept(c, person, session)).status).toBe(500);
      expect(await memberIds(c)).not.toContain(session.userId);
      expect(await statusOf(person)).toBe('accepted');
      expect(await joiningEntries(c, person, session.userId)).toEqual([
        'invitation.accept',
        'member.add',
        'member.remove',
      ]);
    },
    TIMEOUT,
  );
});

// Migration platform/6191 (TOF3S11, requirement Q42.306): what a company could go on with if it cancelled now.
//   1. `tenant_next_offer` answers what it answered: beside the body of 6190, over every combination of what it reads.
//   2. `tenant_offer_after_end` answers what `tenant_next_offer` answers once the subscription is cancelled, and
//      nothing for who has none that runs on, who owes, and where the offer runs out before the day access would end.
// Times are seconds from the `now()` of a transaction that is rolled back (ended-support.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import {
  asClient,
  DAY,
  onDatabase,
  ownDatabase,
  rolledBack,
  type Sub,
  save,
  seed,
  sub,
  type World,
  world,
} from './ended-support.ts';
import { ground, offer } from './offer-state-support.ts';

ownDatabase();

/** The plan of the companies of ended-support.ts. */
const PLAN_OF_ALL = 'ended_plan';
const days = (n: number) => n * DAY;
const ended = (more: Partial<Sub> = {}) =>
  sub('canceled', { ended: days(-20), periodEnd: days(-20), asked: true, ...more });
const runs = (more: Partial<Sub> = {}) => sub('active', { periodEnd: days(9), ...more });

async function named(c: SqlRunner, o: Parameters<typeof offer>[1] = {}): Promise<string> {
  const id = await offer(c, { kinds: ['contact'], ...o });
  await c.query('update platform.plans set next_family = $2::uuid where key = $1', [
    PLAN_OF_ALL,
    id,
  ]);
  return id;
}
async function companies(c: SqlRunner, worlds: World[]): Promise<void> {
  await seed(c, worlds);
  await c.query(
    `insert into auth."user" (id, name, email)
     select gen_random_uuid(), 'E', 'afterend.' || replace(x::text, '-', '') || '@example.test'
       from unnest($1::uuid[]) x`,
    [worlds.map((w) => w.id)],
  );
  await c.query(
    `update platform.tenant_billing b set billing_user_id = u.id from auth."user" u
      where b.tenant_id = any($1::uuid[])
        and u.email = 'afterend.' || replace(b.tenant_id::text, '-', '') || '@example.test'`,
    [worlds.map((w) => w.id)],
  );
}
async function company(c: SqlRunner, subs: Sub[], more: Partial<World> = {}): Promise<World> {
  const w = world(subs, more);
  await companies(c, [w]);
  return w;
}
const asks = (fn: string) => async (c: SqlRunner, w: World) => {
  const [row] = await c.query(`select ${fn}($1::uuid) as o`, [w.id]);
  return (row?.o ?? null) as Record<string, unknown> | null;
};
const afterEnd = asks('platform_api.tenant_offer_after_end');
const next = asks('platform_api.tenant_next_offer');
const before = asks('of_6190.tenant_next_offer');

/** `tenant_next_offer` as 6190 made it, in a schema of its own. */
async function bodyOf6190(c: SqlRunner): Promise<void> {
  const file = '../../migrations/platform/6190_offer_after_plan.sql';
  const text = readFileSync(new URL(file, import.meta.url), 'utf8');
  const [, body, ...more] = text.split(
    'create or replace function platform_api.tenant_next_offer(',
  );
  const end = '\n$fn$;';
  if (!body?.includes(end) || more.length > 0) throw new Error('6190 has no such body');
  await c.query('create schema of_6190');
  await c.query(
    `create function of_6190.tenant_next_offer(${body.slice(0, body.indexOf(end) + end.length)}`,
  );
}

const SUBS: (() => Sub[])[] = [
  () => [],
  () => [sub('incomplete')],
  () => [sub('paused')],
  () => [runs()],
  () => [sub('trialing', { periodEnd: days(5) })],
  () => [runs({ atPeriodEnd: true })],
  () => [sub('past_due', { periodEnd: days(5), atPeriodEnd: true })],
  () => [sub('unpaid', { periodEnd: days(-3) })],
  () => [ended()],
  () => [ended({ periodEnd: days(9) })],
  () => [ended({ ended: null, periodEnd: null })],
  () => [ended(), sub('unpaid', { periodEnd: days(-2) })],
  () => [ended(), sub('paused')],
  () => [ended(), runs()],
];
/** Each in a transaction of its own, so that none is long on a slow machine. */
const MORE: [string, Partial<World>][] = [
  ['nothing else', {}],
  ['a debt of 3 days', { since: days(-3) }],
  ['a debt of 40 days', { since: days(-40) }],
  ['closed', { closedAt: days(-1) }],
  ['a trial that runs', { trialEnds: days(5) }],
  ['a trial that is over', { trialEnds: days(-3) }],
  ['held open', { hold: { for: days(-20), at: days(-20), until: Infinity } }],
  ['a date to shut', { shut: days(60) }],
  ['a deletion that has begun', { deletion: { started: days(-1), finished: null } }],
];

describe('tenant_next_offer answers every company what the body of 6190 answers', () => {
  const seen = { compared: 0, nothing: 0, now: 0, later: 0 };
  it.each(MORE)('%s', async (_, more) => {
    await rolledBack(async (c) => {
      await bodyOf6190(c);
      await ground(c);
      const version = await named(c);
      const present = await offer(c, { days: 14, nextFamily: version });
      for (const valid of [null, days(7)]) {
        const worlds = SUBS.map((subs) => world(subs(), more));
        await companies(c, worlds);
        await c.query(
          `update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = any($1::uuid[])`,
          [worlds.map((w) => w.id), present],
        );
        await c.query(
          `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id, no_end)
           select gen_random_uuid(), $2::uuid, x::text, false, x, false from unnest($1::uuid[]) x`,
          [worlds.map((w) => w.id), present],
        );
        await c.query(
          `update platform.trial_offers set valid_until = now() + $2::int * interval '1 second' where id = $1::uuid`,
          [version, valid],
        );
        for (const w of worlds) {
          const told = await next(c, w);
          expect(told, JSON.stringify(w)).toEqual(await before(c, w));
          seen.compared += 1;
          if (!told) seen.nothing += 1;
          else if ('from' in told) seen.later += 1;
          else seen.now += 1;
        }
      }
    });
  });
  it('and each answer was among them', () => {
    expect(seen.compared).toBe(2 * SUBS.length * MORE.length);
    expect(seen.nothing).toBeGreaterThan(100);
    expect(seen.now).toBeGreaterThan(30);
    expect(seen.later).toBeGreaterThan(8);
  });
});

describe('tenant_offer_after_end is what is told once the subscription is cancelled, else nothing', () => {
  let told = 0;
  it.each(MORE)('%s', async (_, more) => {
    await rolledBack(async (c) => {
      await ground(c);
      await named(c);
      const worlds = SUBS.map((subs) => world(subs(), more));
      await companies(c, worlds);
      for (const w of worlds) {
        const said = await afterEnd(c, w);
        const on = w.subs.find((s) => ['active', 'trialing'].includes(s.status) && !s.atPeriodEnd);
        if (!on) {
          expect(said, JSON.stringify(w)).toBeNull();
          continue;
        }
        // One it is told at once is none of these.
        expect(await next(c, w)).toBeNull();
        await save(c, [[w, { ...on, atPeriodEnd: true }]]);
        expect(said, JSON.stringify(w)).toEqual(await next(c, w));
        if (said) told += 1;
      }
    });
  });
  it('and an offer was among them', () => {
    expect(told).toBeGreaterThan(8);
  });
});

describe('tenant_offer_after_end', () => {
  it('names the last paid day, and no offer that runs out before it', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      const w = await company(c, [runs()]);
      const from = async () => {
        const said = await afterEnd(c, w);
        if (!said) return null;
        const [row] = await c.query(
          'select round(extract(epoch from ($1::timestamptz - now())))::int as at',
          [said.from],
        );
        return [said.id, row?.at];
      };
      for (const [valid, answer] of [
        [null, [version, days(9)]],
        [days(3), null],
        [days(9), null],
        [days(10), [version, days(9)]],
      ] as const) {
        await c.query(
          `update platform.trial_offers set valid_until = now() + $2::int * interval '1 second' where id = $1::uuid`,
          [version, valid],
        );
        expect(await from(), String(valid)).toEqual(answer);
      }
    });
  });

  it('a later day that staff gave is the day access would end: that one is named, and no offer that runs out before it', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const version = await named(c);
      const w = await company(c, [runs()], { shut: days(60) });
      const valid = (at: number | null) =>
        c.query(
          `update platform.trial_offers set valid_until = now() + $2::int * interval '1 second' where id = $1::uuid`,
          [version, at],
        );
      const said = await afterEnd(c, w);
      const [row] = await c.query(
        'select round(extract(epoch from ($1::timestamptz - now())))::int as at',
        [said?.from],
      );
      expect([said?.id, row?.at]).toEqual([version, days(60)]);
      await valid(days(20));
      expect(await afterEnd(c, w)).toBeNull();
      await valid(days(61));
      expect(await afterEnd(c, w)).toMatchObject({ id: version });
    });
  });

  it('nothing while it owes, for a plan that names none, and with one that is ended or has an end', async () => {
    await rolledBack(async (c) => {
      await ground(c);
      const w = await company(c, [runs()]);
      expect(await afterEnd(c, w)).toBeNull();
      const version = await named(c);
      expect(await afterEnd(c, w)).toMatchObject({ id: version });
      await c.query(
        'update platform.tenant_billing set past_due_since = now() where tenant_id = $1::uuid',
        [w.id],
      );
      expect(await afterEnd(c, w)).toBeNull();
      await c.query(
        'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
        [w.id],
      );
      await c.query(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [
        version,
      ]);
      expect(await afterEnd(c, w)).toBeNull();
      await named(c, { days: 14 });
      expect(await afterEnd(c, w)).toBeNull();
    });
  });
});

it('the meter is never compiled first, which took seconds while the rows of a company were locked', async () => {
  const [row] = await onDatabase((c) =>
    c.query(
      `select proconfig as set from pg_proc where oid = 'platform.meter_note(uuid[])'::regprocedure`,
    ),
  );
  expect(row?.set).toContain('jit=off');
});

it('the two are asked by the servers, what they share by nobody', async () => {
  await onDatabase(async (c) => {
    const rows = await c.query(
      `select p.proname as name, r.rolname as role
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         cross join (select rolname, oid from pg_roles where rolname in ('erp_client', 'erp_admin')) r
        where n.nspname in ('platform', 'platform_api')
          and p.proname in ('tenant_offer_told', 'tenant_offer_after_end', 'tenant_next_offer')
          and has_function_privilege(r.oid, p.oid, 'execute')
        order by 1, 2`,
    );
    expect(rows).toEqual([
      { name: 'tenant_next_offer', role: 'erp_admin' },
      { name: 'tenant_next_offer', role: 'erp_client' },
      { name: 'tenant_offer_after_end', role: 'erp_admin' },
      { name: 'tenant_offer_after_end', role: 'erp_client' },
    ]);
  });
  await asClient(async (c) => {
    await expect(
      c.query('select platform_api.tenant_offer_after_end($1::uuid)', [uuid()]),
    ).rejects.toThrow('TENANT_NOT_FOUND');
  });
});

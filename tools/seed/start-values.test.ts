// `pnpm seed:platform --start-values` on a database of this file's own, so no other test ever finds
// an offer on the plan `standard`: the command as a process, the stored rows, twice and two at once,
// what staff made, changed, published or ended, and who counts as the staff owner. The first tests are
// about the trial of the plan (`offers`), the last ones about the plan without a price and the draft.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { connect, defaultMigrationsDir, migrate } from '../../packages/db/src/migrate.ts';
import { createFromScratchTemplate } from '../../packages/db/src/testing.ts';
import { psql, root } from '../db/lib.mjs';
import { LOCAL_ADMIN_AUTH_SECRET } from '../dev/lib.mjs';
import { START_OFFERS, START_PLANS, seedStartOffers, seedStartPlans } from './start-values.mjs';

const TIMEOUT = 180_000;
const name = `erp_seed_${randomBytes(6).toString('hex')}`;

/** The environment of the commands: every database URL names this file's database and no other. */
const env: Record<string, string> = {};
let sql: ReturnType<typeof connect>;

const drop = () => psql(`drop database if exists "${name}" with (force)`);

beforeAll(async () => {
  try {
    const copied = createFromScratchTemplate(name, (s) => psql(s));
    if (!copied) psql(`create database "${name}" owner erp_migrator`);
    for (const [key, value] of Object.entries(localDbEnv('test'))) {
      if (!key.endsWith('URL') || typeof value !== 'string') continue;
      const url = new URL(value);
      url.pathname = `/${name}`;
      env[key] = url.toString();
    }
    if (!copied)
      await migrate({ env, migrationsDir: defaultMigrationsDir, log: () => {}, retryPauseMs: 50 });
    sql = connect(env.ADMIN_PLATFORM_DATABASE_URL as string);
  } catch (error) {
    drop();
    throw error;
  }
}, TIMEOUT);

afterAll(async () => {
  try {
    await sql?.end({ timeout: 5 });
  } finally {
    drop();
  }
}, TIMEOUT);

interface Run {
  code: number | null;
  out: string;
  err: string;
}

/** A command of the repository as a process of its own, on this file's database. */
function run(script: string, args: string[]): Promise<Run> {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.includes('DATABASE_URL')),
  );
  const child = spawn(join(root, 'node_modules/.bin/tsx'), [script, ...args], {
    cwd: root,
    env: {
      ...inherited,
      ...env,
      ADMIN_AUTH_SECRET: LOCAL_ADMIN_AUTH_SECRET,
      APP_DOMAIN: 'localhost:3000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8').on('data', (text) => {
    out += text;
  });
  child.stderr.setEncoding('utf8').on('data', (text) => {
    err += text;
  });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

const seed = (...args: string[]) => run('tools/seed/platform.mjs', args);

async function makeOwner(another = false): Promise<string> {
  const made = await run('tools/staff/owner.mjs', [
    '--email',
    `owner-${randomBytes(5).toString('hex')}@seed.test`,
    '--name',
    'Owner',
    ...(another ? ['--another'] : []),
  ]);
  expect(made.code, made.err).toBe(0);
  return made.out.match(/staff id: (\S+)/)?.[1] as string;
}

const allOffers = async () =>
  (
    await sql.unsafe(
      'select to_jsonb(o) as row from platform.trial_offers o order by created_at, id',
    )
  ).map((r) => r.row as Record<string, unknown>);
/** The trials of a plan; the offers with a code. */
const offers = async () => (await allOffers()).filter((o) => o.scope === 'plan');
const coded = async () => (await allOffers()).filter((o) => o.code !== null);

/** The plan of the draft, with its features; undefined when there is none. */
async function draftPlan() {
  const [row] = await sql.unsafe(
    `select to_jsonb(p) as plan, (select array_agg(f.feature_key order by f.feature_key)
              from platform.plan_features f where f.plan_key = p.key) as features
       from platform.plans p where p.key = $1`,
    [START_PLANS[0]?.key as string],
  );
  return row as { plan: Record<string, unknown>; features: string[] } | undefined;
}

/** What the command may write. */
async function written() {
  const [row] = await sql.unsafe(
    `select (select count(*) from platform.features)::int as features,
            (select count(*) from platform.plans)::int as plans,
            (select count(*) from platform.plan_features)::int as plan_features,
            (select count(*) from platform.trial_offers)::int as offers,
            (select coalesce(jsonb_agg(to_jsonb(r) order by r.key), '[]') from staff.roles r) as roles`,
  );
  return { ...row };
}

const clearOffers = () => sql.unsafe('delete from platform.trial_offers');

/** The function as the command runs it, on a connection of its own. */
async function seedOnce(client: ReturnType<typeof connect>) {
  return client.begin((tx) => seedStartOffers(tx, START_OFFERS, newId));
}

/** Until somebody of this database waits for an advisory lock. */
async function someoneWaits() {
  for (let i = 0; i < 1000; i++) {
    const [row] = await sql.unsafe(
      `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
        where l.locktype = 'advisory' and not l.granted and d.datname = current_database()`,
    );
    if (Number(row?.n) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('nobody waits for the lock');
}

const noOwnerRefusal = async () => {
  const before = await written();
  const refused = await seed('--start-values');
  expect(refused.code).toBe(1);
  expect(refused.out).toBe('');
  expect(refused.err).toContain('a staff owner is needed first');
  expect(refused.err).toContain('pnpm staff:owner');
  expect(refused.err.split('\n')).toHaveLength(1);
  expect(await written()).toEqual(before);
};

describe('seed:platform --start-values', () => {
  let owner: string;

  it(
    'writes nothing at all without a staff owner, not the ordinary seed either',
    async () => {
      await noOwnerRefusal();
      expect((await written()).offers).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'refuses an option it does not know and names the known ones',
    async () => {
      const before = await written();
      const refused = await seed('--start-value');
      expect(refused.code).toBe(1);
      expect(refused.err).toContain('unknown option --start-value');
      expect(refused.err).toContain('--start-values');
      expect(await written()).toEqual(before);
    },
    TIMEOUT,
  );

  it(
    'writes no offer without the option, and none for a banned owner',
    async () => {
      const plain = await seed();
      expect(plain.code, plain.err).toBe(0);
      expect(plain.out).not.toContain('start values');
      expect(await allOffers()).toEqual([]);

      owner = await makeOwner();
      expect((await seed()).code).toBe(0);
      expect(await allOffers()).toEqual([]);
      expect(await draftPlan()).toBeUndefined();

      await sql.unsafe('update staff."user" set banned = true where id = $1', [owner]);
      await noOwnerRefusal();
      await sql.unsafe('update staff."user" set banned = false where id = $1', [owner]);
    },
    TIMEOUT,
  );

  it(
    'adds the trial once, value by value, in the name of the first of two owners',
    async () => {
      const second = await makeOwner(true);
      // The first is the one made first by date, whatever the ids say.
      await sql.unsafe(
        `update staff."user" set created_at = created_at - interval '1 day' where id = $1`,
        [second],
      );

      const first = await seed('--start-values');
      expect(first.code, first.err).toBe(0);
      console.log(`first run:\n${first.out}`);
      expect(first.out).toContain('seed:platform start values: trial of plan standard added');
      const [row, ...more] = await offers();
      expect(more).toEqual([]);
      const { id, created_at: createdAt, ...values } = row as Record<string, unknown>;
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
      expect(createdAt).toBeDefined();
      expect(values).toEqual({
        scope: 'plan',
        code: null,
        plan_key: 'standard',
        email: null,
        days: 14,
        card_required: false,
        features_off: ['domains.custom'],
        limits: {
          seats: 10,
          'records.count': 10000,
          'email.external': 0,
          'ai.tokens_month': 200_000,
          'storage.bytes': 1_073_741_824,
          'rate.key': 60,
        },
        max_uses: null,
        uses: 0,
        valid_until: null,
        status: 'active',
        created_by: second,
        // The one version of an offer of its own, which gives all kinds and names nothing after it.
        family: id,
        offered: true,
        record_types: null,
        next_family: null,
        per_person: 1,
        title: null,
        description: null,
        price_id: null,
      });

      const again = await seed('--start-values');
      expect(again.code, again.err).toBe(0);
      console.log(`second run:\n${again.out}`);
      expect(again.out).toContain('seed:platform start values: trial of plan standard kept');
      expect(await offers()).toEqual([row]);
    },
    TIMEOUT,
  );

  it(
    'leaves an offer that staff changed, and one they ended',
    async () => {
      // As `trials.offers.save` changes an offer: a version, which is offered in place of the one before.
      const [seeded] = await offers();
      await sql.unsafe('update platform.trial_offers set offered = false');
      await sql.unsafe(
        `insert into platform.trial_offers
           (id, scope, plan_key, days, card_required, limits, family, created_by)
         values ($1, 'plan', 'standard', 30, true, '{"seats":3}', $2, $3)`,
        [newId(), seeded?.id as string, owner],
      );
      const changed = await offers();
      expect(changed).toMatchObject([
        { ...seeded, offered: false },
        { days: 30, card_required: true, limits: { seats: 3 }, offered: true, family: seeded?.id },
      ]);
      expect(await seedOnce(sql)).toEqual(['kept', 'kept']);
      expect(await offers()).toEqual(changed);

      await sql.unsafe(`update platform.trial_offers set status = 'ended'`);
      const ended = await offers();
      const again = await seed('--start-values');
      expect(again.out).toContain('trial of plan standard kept');
      expect(await offers()).toEqual(ended);
    },
    TIMEOUT,
  );

  it(
    'gives one offer when two runs come at one moment',
    async () => {
      await clearOffers();
      const runs = await Promise.all([seed('--start-values'), seed('--start-values')]);
      for (const r of runs) expect(r.code, r.err).toBe(0);
      for (const what of [/trial of plan \S+ (\w+)/, /offer \S+ of plan \S+ (\w+)/]) {
        expect(runs.map((r) => what.exec(r.out)?.[1]).sort()).toEqual(['added', 'kept']);
      }
      expect(await offers()).toHaveLength(1);
      expect(await coded()).toHaveLength(1);

      // Made certain: the second starts while the first has written and not committed.
      await clearOffers();
      const one = connect(env.ADMIN_PLATFORM_DATABASE_URL as string);
      const two = connect(env.ADMIN_PLATFORM_DATABASE_URL as string);
      try {
        let other: Promise<unknown> | undefined;
        const mine = await one.begin(async (tx) => {
          const result = await seedStartOffers(tx, START_OFFERS, newId);
          other = seedOnce(two);
          await someoneWaits();
          return result;
        });
        expect(mine).toEqual(['added', 'added']);
        expect(await other).toEqual(['kept', 'kept']);
        expect(await offers()).toHaveLength(1);
        expect(await coded()).toHaveLength(1);
      } finally {
        await one.end({ timeout: 5 });
        await two.end({ timeout: 5 });
      }
    },
    TIMEOUT,
  );

  it(
    'waits for a save of staff that holds the lock of the plan, then keeps what it saved',
    async () => {
      await clearOffers();
      const staff = connect(env.ADMIN_PLATFORM_DATABASE_URL as string);
      try {
        let command: Promise<Run> | undefined;
        await staff.begin(async (tx) => {
          // As `trials.offers.save` does for a new offer of a plan.
          await tx.unsafe('select pg_advisory_xact_lock(hashtext($1))', [
            'trial_offer_plan:standard',
          ]);
          command = seed('--start-values');
          await someoneWaits();
          await tx.unsafe(
            `insert into platform.trial_offers
               (id, scope, plan_key, days, card_required, created_by)
             values ($1, 'plan', 'standard', 7, true, $2)`,
            [newId(), owner],
          );
        });
        const done = (await command) as Run;
        expect(done.code, done.err).toBe(0);
        expect(done.out).toContain('trial of plan standard kept');
        expect(await offers()).toMatchObject([{ days: 7, card_required: true, created_by: owner }]);
      } finally {
        await staff.end({ timeout: 5 });
      }
    },
    TIMEOUT,
  );

  it(
    'adds the plan without a price and the offer without an end, as a draft, value by value and once',
    async () => {
      await clearOffers();
      await sql.unsafe('delete from platform.plan_features where plan_key = $1', [
        START_PLANS[0]?.key as string,
      ]);
      await sql.unsafe('delete from platform.plans where key = $1', [
        START_PLANS[0]?.key as string,
      ]);
      const first = await seed('--start-values');
      expect(first.code, first.err).toBe(0);
      expect(first.out).toContain('seed:platform start values: plan limited added');
      expect(first.out).toContain(
        'seed:platform start values: offer start-free of plan limited added as a draft',
      );

      const made = await draftPlan();
      expect(made?.plan).toMatchObject({ name: 'Limited', public: false, limits: {}, sort: 0 });
      expect(made?.plan.status).toBe('active');
      expect(made?.features).toEqual([
        ...['billing.self_service', 'core', 'records.csv', 'records.search'],
      ]);

      const [draft, ...more] = await coded();
      expect(more).toEqual([]);
      const { id, created_at: _at, created_by: _by, ...values } = draft as Record<string, unknown>;
      expect(values).toEqual({
        scope: 'campaign',
        code: 'start-free',
        plan_key: 'limited',
        email: null,
        days: null,
        card_required: false,
        features_off: [],
        limits: {
          'limits.enforce_quotas': 1,
          seats: 2,
          'records.count': 500,
          'storage.bytes': 1_073_741_824,
          'email.external': 0,
          'ai.tokens_month': 0,
          'rate.key': 60,
        },
        max_uses: null,
        price_id: null,
        uses: 0,
        valid_until: null,
        status: 'draft',
        family: id,
        offered: true,
        record_types: ['contact', 'task'],
        next_family: null,
        per_person: 1,
        title: { en: 'Free' },
        description: {
          en: 'For two people, with up to 500 records. It has no end and needs no card.',
        },
      });

      const again = await seed('--start-values');
      expect(again.code, again.err).toBe(0);
      expect(again.out).toContain('plan limited kept');
      expect(again.out).toContain('offer start-free of plan limited kept');
      expect(await coded()).toEqual([draft]);
      expect(await draftPlan()).toEqual(made);
    },
    TIMEOUT,
  );

  it(
    'leaves that plan and that offer as staff changed them, in every status',
    async () => {
      const key = START_PLANS[0]?.key as string;
      await sql.unsafe(`update platform.plans set name = 'Small', public = true where key = $1`, [
        key,
      ]);
      await sql.unsafe(
        `delete from platform.plan_features where plan_key = $1 and feature_key = 'records.search'`,
        [key],
      );
      const plan = await draftPlan();
      for (const status of ['active', 'ended']) {
        await sql.unsafe(`update platform.trial_offers set status = $1 where code is not null`, [
          status,
        ]);
        const before = await coded();
        expect(before).toMatchObject([{ status }]);
        expect(await sql.begin((tx) => seedStartPlans(tx, START_PLANS))).toEqual(['kept']);
        expect(await seedOnce(sql)).toEqual(['kept', 'kept']);
        expect(await coded()).toEqual(before);
      }
      expect(await draftPlan()).toEqual(plan);
    },
    TIMEOUT,
  );

  it(
    'keeps an offer of staff that has the code, and waits for a save that is giving it',
    async () => {
      await clearOffers();
      const [trial, free] = START_OFFERS;
      const staff = connect(env.ADMIN_PLATFORM_DATABASE_URL as string);
      try {
        let command: Promise<Run> | undefined;
        await staff.begin(async (tx) => {
          await tx.unsafe('select pg_advisory_xact_lock(hashtext($1))', [
            `trial_offer_code:${free?.code}`,
          ]);
          command = seed('--start-values');
          await someoneWaits();
          await tx.unsafe(
            `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
             values ($1, 'campaign', $2, $3, 7, false, $4)`,
            [newId(), free?.code as string, trial?.planKey as string, owner],
          );
        });
        const done = (await command) as Run;
        expect(done.code, done.err).toBe(0);
        expect(done.out).toContain('offer start-free of plan limited kept');
        expect(await coded()).toMatchObject([{ days: 7, status: 'active', created_by: owner }]);
        expect(await offers()).toHaveLength(1);
      } finally {
        await staff.end({ timeout: 5 });
      }
    },
    TIMEOUT,
  );
});

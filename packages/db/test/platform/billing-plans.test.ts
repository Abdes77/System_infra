// Migration platform/0640: the tables and columns of plans, stage rules and trial offers
// (docs/design/part-06.md 3.3). Every case that writes runs in a transaction that is rolled back,
// so the shared test database keeps its rows.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type SqlRunner, withConn } from '../../src/testing.ts';

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/0640_billing_plans.sql', import.meta.url),
  'utf8',
);

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Runs `fn` in a transaction that is always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/** True when the statement is refused by a check, unique or not-null rule (its own savepoint). */
async function refused(c: SqlRunner, text: string, params: unknown[] = []): Promise<boolean> {
  await c.query('savepoint s');
  try {
    await c.query(text, params);
    await c.query('release savepoint s');
    return false;
  } catch (e) {
    await c.query('rollback to savepoint s');
    expect(String((e as { code?: string }).code)).toMatch(/^23/);
    return true;
  }
}

type Col = [string, string, 'YES' | 'NO', string | null];

async function columns(table: string, names: string[]): Promise<Col[]> {
  const rows = await sql(
    `select column_name, data_type, is_nullable, column_default
       from information_schema.columns
      where table_schema = 'platform' and table_name = $1 and column_name = any($2::text[])
      order by column_name`,
    [table, names],
  );
  return rows.map((r) => [
    r.column_name as string,
    r.data_type as string,
    r.is_nullable as 'YES' | 'NO',
    (r.column_default as string | null) ?? null,
  ]);
}

const shape = (cols: Col[]) => cols.map(([n, t, nl]) => [n, t, nl]);
const defaults = (cols: Col[]) => Object.fromEntries(cols.map(([n, , , d]) => [n, d]));

const offer = (c: SqlRunner, over: Record<string, unknown> = {}) => {
  const o = {
    id: randomUUID(),
    scope: 'plan',
    code: null,
    plan_key: 'p640',
    email: null,
    days: 14,
    card_required: false,
    status: 'active',
    ...over,
  };
  return c.query(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, email, days, card_required, status, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9::uuid)`,
    [o.id, o.scope, o.code, o.plan_key, o.email, o.days, o.card_required, o.status, randomUUID()],
  );
};

describe('platform.billing_policy (migration 0640)', () => {
  it('has the columns of design 3.3 with their defaults', async () => {
    const cols = await columns('billing_policy', [
      'key',
      'name',
      'grace_days',
      'shut_days',
      'trial_readonly_days',
      'reminder_days',
      'trial_reminder_days',
      'readonly_features',
      'updated_at',
      'updated_by',
    ]);
    expect(shape(cols)).toEqual([
      ['grace_days', 'integer', 'NO'],
      ['key', 'text', 'NO'],
      ['name', 'text', 'NO'],
      ['readonly_features', 'ARRAY', 'YES'],
      ['reminder_days', 'ARRAY', 'NO'],
      ['shut_days', 'integer', 'NO'],
      ['trial_readonly_days', 'integer', 'NO'],
      ['trial_reminder_days', 'ARRAY', 'NO'],
      ['updated_at', 'timestamp with time zone', 'NO'],
      ['updated_by', 'uuid', 'YES'],
    ]);
    const d = defaults(cols);
    expect(d.grace_days).toBe('14');
    expect(d.shut_days).toBe('30');
    expect(d.trial_readonly_days).toBe('30');
    expect(d.reminder_days).toContain('{0,3,7,12}');
    expect(d.trial_reminder_days).toContain('{7,1}');
    expect(d.readonly_features).toBeNull();
    expect(d.updated_at).toContain('now()');
  });

  it("holds the row 'default' with every other column at its default", async () => {
    const rows = await sql(`select * from platform.billing_policy where key = 'default'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 'default',
      name: 'Default',
      grace_days: 14,
      shut_days: 30,
      trial_readonly_days: 30,
      reminder_days: [0, 3, 7, 12],
      trial_reminder_days: [7, 1],
      readonly_features: null,
      updated_by: null,
    });
  });

  it('refuses a bad key, day counts out of range and shut_days below grace_days', async () => {
    await rolledBack(async (c) => {
      const ins = 'insert into platform.billing_policy (key, name, grace_days, shut_days) values';
      expect(await refused(c, `${ins} ('Bad', 'x', 14, 30)`)).toBe(true);
      expect(await refused(c, `${ins} ('1abc', 'x', 14, 30)`)).toBe(true);
      expect(await refused(c, `${ins} ('a b', 'x', 14, 30)`)).toBe(true);
      expect(await refused(c, `${ins} ('${'a'.repeat(41)}', 'x', 14, 30)`)).toBe(true);
      expect(await refused(c, `${ins} ('p-1', 'x', -1, 30)`)).toBe(true);
      expect(await refused(c, `${ins} ('p-2', 'x', 366, 400)`)).toBe(true);
      expect(await refused(c, `${ins} ('p-3', 'x', 14, 731)`)).toBe(true);
      expect(await refused(c, `${ins} ('p-4', 'x', 20, 19)`)).toBe(true);
      expect(
        await refused(
          c,
          `insert into platform.billing_policy (key, name, trial_readonly_days)
                          values ('p-5', 'x', 366)`,
        ),
      ).toBe(true);
      expect(
        await refused(
          c,
          `insert into platform.billing_policy (key, name, trial_readonly_days)
                          values ('p-6', 'x', -1)`,
        ),
      ).toBe(true);
      // Edges that are allowed.
      expect(await refused(c, `${ins} ('a', 'x', 0, 0)`)).toBe(false);
      expect(await refused(c, `${ins} ('${'a'.repeat(40)}', 'x', 365, 730)`)).toBe(false);
      expect(await refused(c, `${ins} ('p_7-x', 'x', 14, 14)`)).toBe(false);
      expect(await refused(c, `${ins} ('default', 'again', 14, 30)`)).toBe(true);
    });
  });
});

describe('platform.plans (migration 0640)', () => {
  it('gains the seven columns with their defaults', async () => {
    const cols = await columns('plans', [
      'status',
      'public',
      'sort',
      'description',
      'seat_min',
      'seat_max',
      'billing_policy',
    ]);
    expect(shape(cols)).toEqual([
      ['billing_policy', 'text', 'YES'],
      ['description', 'jsonb', 'NO'],
      ['public', 'boolean', 'NO'],
      ['seat_max', 'integer', 'YES'],
      ['seat_min', 'integer', 'NO'],
      ['sort', 'integer', 'NO'],
      ['status', 'text', 'NO'],
    ]);
    const d = defaults(cols);
    expect(d.status).toContain("'active'");
    expect(d.public).toBe('false');
    expect(d.sort).toBe('0');
    expect(d.description).toContain("'{}'");
    expect(d.seat_min).toBe('1');
    expect(d.seat_max).toBeNull();
    expect(d.billing_policy).toBeNull();
  });

  it('refuses a status other than active or retired and a policy that does not exist', async () => {
    await rolledBack(async (c) => {
      expect(await refused(c, `insert into platform.plans (key, name) values ('p640', 'P')`)).toBe(
        false,
      );
      expect(
        await refused(c, `update platform.plans set status = 'retired' where key = 'p640'`),
      ).toBe(false);
      expect(await refused(c, `update platform.plans set status = 'foo' where key = 'p640'`)).toBe(
        true,
      );
      expect(
        await refused(c, `update platform.plans set billing_policy = 'nope' where key = 'p640'`),
      ).toBe(true);
      expect(
        await refused(c, `update platform.plans set billing_policy = 'default' where key = 'p640'`),
      ).toBe(false);
      const [row] = await c.query(
        `select public, sort, seat_min, seat_max from platform.plans where key = 'p640'`,
      );
      expect(row).toEqual({ public: false, sort: 0, seat_min: 1, seat_max: null });
    });
  });

  it('makes the plan standard public (the migration, then the seed on a fresh database)', async () => {
    // The migration sets it where the plan exists; a database seeded afterwards gets it from
    // `seedPlatform` (tools/seed/platform.test.ts). The live row is not read here: on a fresh test
    // database other test files create a bare `standard` (`ensurePlan` of packages/server) after
    // the migrations ran, so its flag depends on the file order. The file's own statement runs
    // again instead, on a `standard` that is not public, in a rolled-back transaction.
    const update = MIGRATION.match(
      /^update platform\.plans set public = true where key = 'standard';/m,
    );
    expect(update).not.toBeNull();
    const after = await rolledBack(async (c) => {
      await c.query(`set local lock_timeout = '5s'`);
      await c.query(
        `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict (key) do nothing`,
      );
      await c.query(`update platform.plans set public = false where key = 'standard'`);
      await c.query((update as RegExpMatchArray)[0]);
      return c.query(`select public from platform.plans where key = 'standard'`);
    });
    expect(after).toEqual([{ public: true }]);
  });
});

describe('platform.trial_offers (migration 0640)', () => {
  it('has the columns with their defaults', async () => {
    const cols = await columns('trial_offers', [
      'id',
      'scope',
      'code',
      'plan_key',
      'email',
      'days',
      'card_required',
      'features_off',
      'limits',
      'max_uses',
      'uses',
      'valid_until',
      'status',
      'created_by',
      'created_at',
    ]);
    expect(shape(cols)).toEqual([
      ['card_required', 'boolean', 'NO'],
      ['code', 'text', 'YES'],
      ['created_at', 'timestamp with time zone', 'NO'],
      ['created_by', 'uuid', 'NO'],
      // Null since 4201: an offer without an end.
      ['days', 'integer', 'YES'],
      ['email', 'text', 'YES'],
      ['features_off', 'ARRAY', 'NO'],
      ['id', 'uuid', 'NO'],
      ['limits', 'jsonb', 'NO'],
      ['max_uses', 'integer', 'YES'],
      ['plan_key', 'text', 'NO'],
      ['scope', 'text', 'NO'],
      ['status', 'text', 'NO'],
      ['uses', 'integer', 'NO'],
      ['valid_until', 'timestamp with time zone', 'YES'],
    ]);
    const d = defaults(cols);
    expect(d.features_off).toContain('{domains.custom}');
    expect(d.uses).toBe('0');
    expect(d.status).toContain("'active'");
    expect(d.created_at).toContain('now()');
  });

  it('fills the default limits and features_off', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      await offer(c);
      const [row] = await c.query(
        `select features_off, limits, uses, status, max_uses, valid_until, email, code
           from platform.trial_offers where plan_key = 'p640'`,
      );
      expect(row).toEqual({
        features_off: ['domains.custom'],
        limits: {
          'email.external': 0,
          'ai.tokens_month': 200000,
          'storage.bytes': 1073741824,
          'rate.key': 60,
        },
        uses: 0,
        status: 'active',
        max_uses: null,
        valid_until: null,
        email: null,
        code: null,
      });
    });
  });

  it('refuses a bad scope, days, code, status and a scope without its code or email', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      await c.query(`insert into platform.plans (key, name) values ('q640', 'Q')`);
      const attempt = async (over: Record<string, unknown>): Promise<boolean> => {
        await c.query('savepoint o');
        try {
          await offer(c, over);
          await c.query('release savepoint o');
          return false;
        } catch (e) {
          await c.query('rollback to savepoint o');
          expect(String((e as { code?: string }).code)).toMatch(/^23/);
          return true;
        }
      };
      // scope
      expect(await attempt({ scope: 'foo' })).toBe(true);
      // days 1 to 90
      expect(await attempt({ days: 0, plan_key: 'q640' })).toBe(true);
      expect(await attempt({ days: 91, plan_key: 'q640' })).toBe(true);
      expect(await attempt({ days: 1, plan_key: 'q640' })).toBe(false);
      expect(await attempt({ days: 90, scope: 'campaign', code: 'edge-90' })).toBe(false);
      // code pattern: 4 to 40 of a-z 0-9 -
      for (const code of ['abc', 'ABCD', 'ab_cd', 'ab cd', 'a'.repeat(41)]) {
        expect(await attempt({ scope: 'campaign', code })).toBe(true);
      }
      expect(await attempt({ scope: 'campaign', code: 'abcd' })).toBe(false);
      expect(await attempt({ scope: 'campaign', code: 'a'.repeat(40) })).toBe(false);
      // the code is unique
      expect(await attempt({ scope: 'campaign', code: 'abcd' })).toBe(true);
      // status
      expect(await attempt({ status: 'foo' })).toBe(true);
      // campaign needs a code, other scopes take none
      expect(await attempt({ scope: 'campaign', code: null })).toBe(true);
      expect(await attempt({ scope: 'plan', code: 'with-code', plan_key: 'q640' })).toBe(true);
      expect(await attempt({ scope: 'prospect', email: 'a@b.c', code: 'with-code' })).toBe(true);
      // prospect needs an email, other scopes take none
      expect(await attempt({ scope: 'prospect', email: null })).toBe(true);
      expect(await attempt({ scope: 'plan', email: 'a@b.c', plan_key: 'q640' })).toBe(true);
      expect(await attempt({ scope: 'campaign', code: 'camp-1', email: 'a@b.c' })).toBe(true);
      expect(await attempt({ scope: 'prospect', email: 'a@b.c' })).toBe(false);
      // a plan that does not exist
      expect(await attempt({ scope: 'prospect', email: 'x@b.c', plan_key: 'nope' })).toBe(true);
    });
  });

  it('allows one active plan offer per plan; an ended one and other scopes do not count', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      await offer(c, { scope: 'plan' });
      const second = async (over: Record<string, unknown>) => {
        await c.query('savepoint o');
        try {
          await offer(c, over);
          await c.query('release savepoint o');
          return false;
        } catch (e) {
          await c.query('rollback to savepoint o');
          expect((e as { code?: string }).code).toBe('23505');
          return true;
        }
      };
      expect(await second({ scope: 'plan' })).toBe(true);
      expect(await second({ scope: 'plan', status: 'ended' })).toBe(false);
      expect(await second({ scope: 'plan', status: 'ended' })).toBe(false);
      expect(await second({ scope: 'campaign', code: 'camp-1' })).toBe(false);
      expect(await second({ scope: 'prospect', email: 'a@b.c' })).toBe(false);
      await c.query(`update platform.trial_offers set status = 'ended' where scope = 'plan'
                      and status = 'active'`);
      expect(await second({ scope: 'plan' })).toBe(false);
    });
  });
});

describe('platform.trial_uses (migration 0640)', () => {
  it('has the columns, keeps no foreign key on tenant_id and has its indexes', async () => {
    const cols = await columns('trial_uses', [
      'id',
      'offer_id',
      'email_hash',
      'ip_hash',
      'card_required',
      'tenant_id',
      'created_at',
    ]);
    expect(shape(cols)).toEqual([
      ['card_required', 'boolean', 'NO'],
      ['created_at', 'timestamp with time zone', 'NO'],
      ['email_hash', 'text', 'NO'],
      ['id', 'uuid', 'NO'],
      ['ip_hash', 'text', 'YES'],
      ['offer_id', 'uuid', 'NO'],
      ['tenant_id', 'uuid', 'YES'],
    ]);
    expect(defaults(cols).created_at).toContain('now()');
    const fks = await sql(
      `select a.attname as col
         from pg_constraint k
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
        where k.contype = 'f' and k.conrelid = 'platform.trial_uses'::regclass
        order by a.attname`,
    );
    expect(fks.map((r) => r.col)).toEqual(['offer_id']);
    const idx = await sql(
      `select indexdef from pg_indexes
        where schemaname = 'platform' and tablename = 'trial_uses' and indexname <> 'trial_uses_pkey'
        order by indexdef`,
    );
    expect(idx.map((r) => String(r.indexdef).replace(/^.*USING btree /, ''))).toEqual([
      '(email_hash)',
      '(ip_hash, created_at)',
      // 4241: the figures of one offer count the companies that used it.
      '(offer_id, tenant_id)',
      // 4201: the use of a company is found by the company.
      '(tenant_id)',
    ]);
  });

  it('outlives its tenant: a row with a tenant id that has no tenant is accepted', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      await offer(c, { id: '00000000-0000-4000-8000-000000000640' });
      expect(
        await refused(
          c,
          `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id)
           values ($1::uuid, '00000000-0000-4000-8000-000000000640', 'h', false, $2::uuid)`,
          [randomUUID(), randomUUID()],
        ),
      ).toBe(false);
      expect(
        await refused(
          c,
          `insert into platform.trial_uses (id, offer_id, email_hash, card_required)
           values ($1::uuid, $2::uuid, 'h', false)`,
          [randomUUID(), randomUUID()],
        ),
      ).toBe(true);
    });
  });
});

describe('platform.signups and platform.tenant_overrides (migration 0640)', () => {
  it('accepts the signup status trial and refuses foo', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      const ins = (status: string) =>
        refused(
          c,
          `insert into platform.signups (id, email, company_name, subdomain, plan_key, seats, status)
           values ($1::uuid, 'a@b.c', 'Co', 'p640-sub', 'p640', 1, $2)`,
          [randomUUID(), status],
        );
      expect(await ins('foo')).toBe(true);
      for (const status of ['started', 'paid', 'provisioned', 'trial']) {
        expect(await ins(status)).toBe(false);
      }
    });
  });

  it('gains trial_offer_id, a reference to trial_offers', async () => {
    expect(shape(await columns('signups', ['trial_offer_id']))).toEqual([
      ['trial_offer_id', 'uuid', 'YES'],
    ]);
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      expect(
        await refused(
          c,
          `insert into platform.signups
             (id, email, company_name, subdomain, plan_key, seats, trial_offer_id)
           values ($1::uuid, 'a@b.c', 'Co', 'p640-sub', 'p640', 1, $2::uuid)`,
          [randomUUID(), randomUUID()],
        ),
      ).toBe(true);
    });
  });

  it('gains the four override columns and loses not null and the default of the two day columns', async () => {
    const cols = await columns('tenant_overrides', [
      'billing_policy',
      'override_reason',
      'override_by',
      'override_at',
      'grace_days',
      'shut_days',
    ]);
    expect(shape(cols)).toEqual([
      ['billing_policy', 'text', 'YES'],
      ['grace_days', 'integer', 'YES'],
      ['override_at', 'timestamp with time zone', 'YES'],
      ['override_by', 'uuid', 'YES'],
      ['override_reason', 'text', 'YES'],
      ['shut_days', 'integer', 'YES'],
    ]);
    expect(defaults(cols).grace_days).toBeNull();
    expect(defaults(cols).shut_days).toBeNull();
  });

  it('refuses an override naming a policy that does not exist', async () => {
    await rolledBack(async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
      const id = randomUUID();
      await c.query(
        `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
         values ($1::uuid, 'T', $2, 'eu', 'main', 'p640')`,
        [id, `o${id.slice(0, 12)}`],
      );
      const ins = (policy: string | null) =>
        refused(
          c,
          `insert into platform.tenant_overrides (tenant_id, billing_policy) values ($1::uuid, $2)
           on conflict (tenant_id) do update set billing_policy = excluded.billing_policy`,
          [id, policy],
        );
      expect(await ins('nope')).toBe(true);
      expect(await ins('default')).toBe(false);
      // A new row takes no day counts: null means "use the policy".
      const [row] = await c.query(
        `select grace_days, shut_days from platform.tenant_overrides where tenant_id = $1::uuid`,
        [id],
      );
      expect(row).toEqual({ grace_days: null, shut_days: null });
    });
  });
});

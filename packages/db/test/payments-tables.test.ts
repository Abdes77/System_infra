// The payment tables of a tenant (TWS9S02b, autobuild/SPEC.md Q45.903, Q45.904 and Q45.907):
// `tenant.payments` and `tenant.payment_tokens` (4531), `tenant.payment_events` (4532) and
// `tenant.payment_refunds` (4533), written by plain SQL as erp_client inside a tenant context.
// The database itself holds the rules: the state follows from the facts, what was agreed never
// changes, a fact is set once, and the own refunds of a payment never exceed what was paid, also
// with two at once. A refusal of a guard or a missing right is 42501, one of a check 23514.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, JsonValue, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const FOREIGN = '23503';
const LOCK_TIMEOUT = '55P03';
const TABLES = ['payments', 'payment_tokens', 'payment_events', 'payment_refunds'];
const AT = '2030-01-07T09:00:00Z';
const LATER = '2030-01-08T09:00:00Z';
const AMOUNT = 1000;

const hash = (): string => createHash('sha256').update(newId()).digest('hex');
const codeOf = (e: unknown): string => String((e as { code?: unknown }).code ?? e);

/** Runs one statement in a savepoint: 'ok', or the SQLSTATE it failed with. */
async function attempt(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'ok';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return codeOf(e);
  }
}
/** The factory's row of `table`, without its parents, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const insert = (c: SqlRunner, table: string, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  return attempt(c, text, params);
};
/** Sets `set` on the row `id` of `table`, each value cast by its column's type. */
const update = async (
  c: SqlRunner,
  table: string,
  id: string,
  set: JsonObject,
): Promise<string> => {
  const columns = Object.keys(set);
  return attempt(
    c,
    `update tenant.${table} t set ${columns.map((k) => `${k} = r.${k}`).join(', ')}
       from jsonb_populate_record(null::tenant.${table}, $1::jsonb) r where t.id = $2::uuid`,
    [JSON.stringify(set), id],
  );
};
/** A new payment, `started`, or with `facts` set on it afterwards; its id. */
async function payment(
  c: SqlRunner,
  tenant: string,
  facts: JsonObject = {},
  over: JsonObject = {},
): Promise<string> {
  const row = rowOf('payments', tenant, over);
  const id = String(row.id);
  expect(await insert(c, 'payments', row)).toBe('ok');
  if (Object.keys(facts).length > 0) expect(await update(c, 'payments', id, facts)).toBe('ok');
  return id;
}
const PAID = { paid_at: AT, state: 'paid' };
const refundRow = (tenant: string, paymentId: string, over: JsonObject = {}): JsonObject => ({
  tenant_id: tenant,
  id: newId(),
  payment_id: paymentId,
  source: 'own',
  command_id: newId(),
  amount_minor: 100,
  state: 'requested',
  ...over,
});
const handRow = (tenant: string, paymentId: string, over: JsonObject = {}): JsonObject =>
  refundRow(tenant, paymentId, {
    source: 'provider',
    command_id: null,
    state: 'succeeded',
    provider_refund_id: `re_${newId()}`,
    ...over,
  });

/** Runs `fn` as erp_client with a new tenant set, in every tenant database; rolled back. */
async function everywhere(
  fn: (c: SqlRunner, tenant: string, target: DbTarget) => Promise<void>,
  role: 'client' | 'admin' | 'migrator' = 'client',
): Promise<void> {
  for (const { target } of tenantDatabases()) {
    const tenant = newTenantId();
    await inTenant(role, target, tenant, (c) => fn(c, tenant, target));
  }
}
/** As `everywhere`, for cases that need several connections: rows are committed, then purged. */
async function committed(fn: (tenant: string, target: DbTarget) => Promise<void>): Promise<void> {
  for (const { target } of tenantDatabases()) {
    const tenant = newTenantId();
    try {
      await fn(tenant, target);
    } finally {
      await purgeTenant(tenant);
    }
  }
}
const pidOf = async (c: SqlRunner): Promise<number> =>
  Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);
/** Waits until a session waits for a lock that the session `pid` holds. */
async function blockedBy(target: DbTarget, pid: number): Promise<void> {
  await withConn('migrator', target, async (c) => {
    for (let i = 0; i < 400; i += 1) {
      const [row] = await c.query(
        `select count(*)::int as n from pg_stat_activity a
          where $1::int = any(pg_blocking_pids(a.pid))`,
        [pid],
      );
      if (Number(row?.n) > 0) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error(`no session waited for ${pid}`);
  });
}

describe('tenant.payments: a new row', () => {
  const url = (length: number) => `https://a.test/${'u'.repeat(length - 15)}`;
  it.each<[string, JsonObject]>([
    ['the shortest values', { purpose: 'a', reference_id: 'r', amount_minor: 1, account_id: 'a' }],
    [
      'the longest values',
      {
        purpose: `a${'9_.z'.repeat(9)}abc`,
        reference_id: 'r'.repeat(200),
        amount_minor: 99999999,
        success_url: url(2000),
        cancel_url: url(2000),
        account_id: 'a'.repeat(100),
        email: 'e'.repeat(320),
        look_at: AT,
      },
    ],
    ['an end just after the opening', { opens_until: AT, expires_at: '2030-01-07T09:00:00.001Z' }],
  ])('takes %s', async (_what, over) => {
    await everywhere(async (c, tenant) => {
      expect(await insert(c, 'payments', rowOf('payments', tenant, over))).toBe('ok');
    });
  });

  it.each<[string, JsonObject]>([
    ['an empty purpose', { purpose: '' }],
    ['a purpose that starts with a digit', { purpose: '1order' }],
    ['a purpose in capitals', { purpose: 'Order' }],
    ['a purpose of 41 characters', { purpose: 'a'.repeat(41) }],
    ['a purpose ending in a newline', { purpose: 'order\n' }],
    ['an empty reference', { reference_id: '' }],
    ['a reference of 201 characters', { reference_id: 'r'.repeat(201) }],
    ['no amount', { amount_minor: 0 }],
    ['a negative amount', { amount_minor: -1 }],
    ['an amount of 100000000', { amount_minor: 100000000 }],
    ['a currency in small letters', { currency: 'eur' }],
    ['a currency of four letters', { currency: 'EURO' }],
    ['lines that are not a list', { lines: { name: 'x' } }],
    ['an e-mail address of 321 characters', { email: 'e'.repeat(321) }],
    ['a success_url of 2001 characters', { success_url: url(2001) }],
    ['a cancel_url of 2001 characters', { cancel_url: url(2001) }],
    ['an account id with a dash', { account_id: 'acct-1' }],
    ['an empty account id', { account_id: '' }],
    ['an end equal to the opening', { opens_until: AT, expires_at: AT }],
    ['an alarm code of 65 characters', { alarm_code: 'a'.repeat(65) }],
  ])('refuses %s (23514)', async (_what, over) => {
    await everywhere(async (c, tenant) => {
      expect(await insert(c, 'payments', rowOf('payments', tenant, over))).toBe(CHECK);
    });
  });

  it.each<[string, JsonObject]>([
    ['a session', { session_id: 'cs_1' }],
    ['the address of a page', { session_url: 'https://pay.example.test/1' }],
    ['an intent', { intent_id: 'pi_1' }],
    ['a payment date', PAID],
    ['an end', { expired_at: AT, state: 'expired' }],
    ['a look at the provider', { looked_at: AT }],
    ['a refund', { refunded_minor: 1 }],
    ['a dispute', { dispute_count: 1, dispute_state: 'open', state: 'disputed' }],
    ['a count of disputes', { dispute_count: 1 }],
    ['a dispute that was won', { dispute_state: 'won' }],
    ['another state', { state: 'paid' }],
    ['no state', { state: null }],
  ])('refuses %s: a new payment is started (42501)', async (_what, over) => {
    for (const role of ['client', 'admin'] as const) {
      await everywhere(async (c, tenant) => {
        expect(await insert(c, 'payments', rowOf('payments', tenant, over)), role).toBe(DENIED);
        expect(await insert(c, 'payments', rowOf('payments', tenant)), role).toBe('ok');
      }, role);
    }
  });

  it('needs every value that was agreed, and gives the defaults', async () => {
    const required = [
      ...['purpose', 'reference_id', 'command_id', 'amount_minor', 'currency', 'lines'],
      ...['automatic_tax', 'success_url', 'cancel_url', 'account_id', 'opens_until', 'expires_at'],
    ];
    await everywhere(async (c, tenant) => {
      for (const column of required) {
        const row = rowOf('payments', tenant, { [column]: null });
        expect(await insert(c, 'payments', row), column).toBe(NOT_NULL);
      }
      const id = await payment(c, tenant);
      const rows = await c.query(
        `select refunded_minor::int as refunded_minor, dispute_count, email, alarm_code, look_at,
                created_at = now() and updated_at = now() as at
           from tenant.payments where id = $1::uuid`,
        [id],
      );
      expect(rows).toEqual([
        {
          refunded_minor: 0,
          dispute_count: 0,
          email: null,
          alarm_code: null,
          look_at: null,
          at: true,
        },
      ]);
    });
  });

  it('is one per command, session and intent of a tenant; another tenant may have the same', async () => {
    const [command, session, intent] = [newId(), `cs_${newId()}`, `pi_${newId()}`];
    const facts = { session_id: session, intent_id: intent };
    const same = { command_id: command };
    await committed(async (a, target) => {
      const b = newTenantId();
      await inTenant('client', target, a, (c) => payment(c, a, facts, same), true);
      try {
        await inTenant('client', target, b, (c) => payment(c, b, facts, same), true);
      } finally {
        await purgeTenant(b);
      }
      await inTenant('client', target, a, async (c) => {
        expect(await insert(c, 'payments', rowOf('payments', a, same))).toBe(UNIQUE);
        const id = await payment(c, a);
        expect(await update(c, 'payments', id, { session_id: session })).toBe(UNIQUE);
        expect(await update(c, 'payments', id, { intent_id: intent })).toBe(UNIQUE);
      });
    });
  });
});

describe('tenant.payments: the state follows from the facts', () => {
  const STATES = ['started', 'paid', 'expired', 'refunded', 'partly_refunded', 'disputed'];
  // Every combination of the facts with the one state it allows; none for a refund without money.
  const combinations: { facts: JsonObject; state: string | null }[] = [];
  for (const dispute of [null, 'open', 'won', 'lost']) {
    for (const paid of [false, true]) {
      for (const expired of [false, true]) {
        for (const refunded of [0, 1, AMOUNT - 1, AMOUNT]) {
          let state: string | null = expired ? 'expired' : 'started';
          if (paid) state = 'paid';
          if (paid && refunded > 0) state = 'partly_refunded';
          if (paid && refunded === AMOUNT) state = 'refunded';
          if (dispute === 'open' || dispute === 'lost') state = 'disputed';
          if (!paid && refunded > 0) state = null;
          combinations.push({
            facts: {
              dispute_state: dispute,
              dispute_count: dispute === null ? 0 : 1,
              paid_at: paid ? AT : null,
              expired_at: expired ? AT : null,
              refunded_minor: refunded,
            },
            state,
          });
        }
      }
    }
  }

  it('takes exactly the one state that belongs to the facts, all 6 against all 64', async () => {
    expect(combinations).toHaveLength(64);
    expect(new Set(combinations.map((x) => x.state))).toEqual(new Set([...STATES, null]));
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant);
      for (const { facts, state } of combinations) {
        const taken: string[] = [];
        for (const candidate of STATES) {
          // Rolled back each time, so every combination starts from the same new payment.
          await c.query('savepoint fresh');
          const got = await update(c, 'payments', id, { ...facts, state: candidate });
          await c.query('rollback to savepoint fresh');
          if (got === 'ok') taken.push(candidate);
          else expect(got, `${JSON.stringify(facts)} ${candidate}`).toBe(CHECK);
        }
        expect(taken, JSON.stringify(facts)).toEqual(state === null ? [] : [state]);
      }
    });
  });

  it('refuses a fact without its state, a state without its fact and an unknown value', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const bad: JsonObject[] = [
        { refunded_minor: 1 },
        { state: 'refunded' },
        { refunded_minor: AMOUNT + 1, state: 'refunded' },
        { refunded_minor: -1 },
        { dispute_count: 1, dispute_state: 'closed' },
        { state: 'done' },
        { session_id: '' },
        { session_id: 's'.repeat(256) },
        { intent_id: '' },
        { intent_id: 'i'.repeat(256) },
        { alarm_code: 'a'.repeat(65) },
      ];
      for (const set of bad) {
        expect(await update(c, 'payments', id, set), JSON.stringify(set)).toBe(CHECK);
      }
    });
  });
});

describe('tenant.payments: a change', () => {
  // Every column of the table is in exactly one of the three lists.
  const FIXED: Record<string, JsonValue> = {
    tenant_id: newTenantId(),
    id: newId(),
    purpose: 'other',
    reference_id: 'other',
    command_id: newId(),
    amount_minor: AMOUNT + 1,
    currency: 'USD',
    lines: [],
    automatic_tax: true,
    success_url: 'https://other.example.test/',
    cancel_url: 'https://other.example.test/',
    account_id: 'acct_other',
    opens_until: '2030-01-07T21:00:00Z',
    expires_at: '2030-01-08T23:00:00Z',
    created_at: AT,
  };
  const ONCE: [string, JsonValue, JsonValue, string][] = [
    ['session_id', 'cs_1', 'cs_2', 'started'],
    ['intent_id', 'pi_1', 'pi_2', 'started'],
    ['paid_at', AT, LATER, 'paid'],
    ['expired_at', AT, LATER, 'expired'],
  ];
  const FREE = ['session_url', 'refunded_minor', 'dispute_state', 'state', 'alarm_code'].concat(
    ['looked_at', 'look_at', 'updated_at'],
    ['email', 'dispute_count'],
  );

  it('covers every column of the table', async () => {
    await everywhere(async (_c, _tenant, target) => {
      const rows = await withConn('migrator', target, (m) =>
        m.query(`select attname::text as name from pg_attribute
                  where attrelid = 'tenant.payments'::regclass and attnum > 0 and not attisdropped`),
      );
      expect(rows.map((r) => String(r.name)).sort()).toEqual(
        [...Object.keys(FIXED), ...ONCE.map(([k]) => k), ...FREE].sort(),
      );
    });
  });

  it.each(Object.entries(FIXED))(
    'of %s is refused, its own value passes',
    async (column, value) => {
      for (const role of ['client', 'admin'] as const) {
        await everywhere(async (c, tenant) => {
          const row = rowOf('payments', tenant, { created_at: '2030-01-07T00:00:00Z' });
          const id = String(row.id);
          expect(await insert(c, 'payments', row)).toBe('ok');
          expect(await update(c, 'payments', id, { [column]: value }), role).toBe(DENIED);
          expect(await update(c, 'payments', id, { [column]: row[column] ?? null }), role).toBe(
            'ok',
          );
        }, role);
      }
    },
  );

  it.each(ONCE)('sets %s once, never to another value or back to null', async (k, one, two, st) => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, { [k]: one, state: st });
      expect(await update(c, 'payments', id, { [k]: one })).toBe('ok');
      expect(await update(c, 'payments', id, { [k]: two })).toBe(DENIED);
      expect(await update(c, 'payments', id, { [k]: null })).toBe(DENIED);
      expect(await update(c, 'payments', id, { [k]: null, state: 'started' })).toBe(DENIED);
    });
  });

  it('takes money after the page had expired', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, { expired_at: AT, state: 'expired' });
      expect(await update(c, 'payments', id, { paid_at: LATER, state: 'paid' })).toBe('ok');
    });
  });

  it('removes the e-mail address and never writes one', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, {}, { email: 'person@example.test' });
      expect(await update(c, 'payments', id, { email: 'other@example.test' })).toBe(DENIED);
      expect(await update(c, 'payments', id, { email: 'person@example.test' })).toBe('ok');
      expect(await update(c, 'payments', id, { email: null })).toBe('ok');
      expect(await update(c, 'payments', id, { email: 'person@example.test' })).toBe(DENIED);
    });
  });

  it('never makes the disputes fewer', async () => {
    await everywhere(async (c, tenant) => {
      const facts = { ...PAID, dispute_count: 1, dispute_state: 'open', state: 'disputed' };
      const id = await payment(c, tenant, facts);
      const more = { dispute_count: 2, dispute_state: 'won', state: 'paid' };
      expect(await update(c, 'payments', id, more)).toBe('ok');
      expect(await update(c, 'payments', id, { dispute_count: 1 })).toBe(DENIED);
      expect(await update(c, 'payments', id, { dispute_count: 2 })).toBe('ok');
    });
  });

  it('of everything else passes, and the refunded sum may fall again', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const steps: JsonObject[] = [
        { session_url: 'https://pay.example.test/1', look_at: AT },
        { looked_at: AT, look_at: null, alarm_code: 'a'.repeat(64), updated_at: AT },
        { refunded_minor: AMOUNT, state: 'refunded' },
        { refunded_minor: 0, state: 'paid', alarm_code: null },
      ];
      for (const set of steps) {
        expect(await update(c, 'payments', id, set), JSON.stringify(set)).toBe('ok');
      }
    });
  });

  it('is guarded in insert ... on conflict do update and in merge too', async () => {
    await everywhere(async (c, tenant) => {
      const row = rowOf('payments', tenant);
      expect(await insert(c, 'payments', row)).toBe('ok');
      expect(await update(c, 'payments', String(row.id), PAID)).toBe('ok');
      const { text, params } = insertSql('payments', row);
      const upsert = (set: string) =>
        attempt(c, `${text} on conflict (tenant_id, id) do update set ${set}`, params);
      expect(await upsert('amount_minor = 5')).toBe(DENIED);
      expect(await upsert(`paid_at = null, state = 'started'`)).toBe(DENIED);
      expect(await upsert('updated_at = now()')).toBe('ok');
      const merge = (set: string) =>
        attempt(
          c,
          `merge into tenant.payments p using (select $1::uuid as id) x on p.id = x.id
             when matched then update set ${set}`,
          [String(row.id)],
        );
      expect(await merge('amount_minor = 5')).toBe(DENIED);
      expect(await merge('updated_at = now()')).toBe('ok');
    });
  });
});

describe('tenant.payment_tokens and tenant.payment_events', () => {
  it('store the hash of a token, not a token; one row per hash, several per payment', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant);
      const token = (token_hash: string, over: JsonObject = {}) =>
        insert(c, 'payment_tokens', { tenant_id: tenant, token_hash, payment_id: id, ...over });
      const one = hash();
      expect(await token(one)).toBe('ok');
      expect(await token(hash())).toBe('ok');
      expect(await token(one)).toBe(UNIQUE);
      const bad = [one.toUpperCase(), one.slice(1), `${one}0`, `${one.slice(1)}g`, `${one}\n`];
      for (const value of [...bad, 'aZ09_-'.repeat(8).slice(0, 43)]) {
        expect(await token(value), value).toBe(CHECK);
      }
      expect(await token(hash(), { payment_id: null })).toBe(NOT_NULL);
      expect(await token(hash(), { payment_id: newId() })).toBe(FOREIGN);
    });
  });

  it('store an event once, with one of the three outcomes', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant);
      const event = (over: JsonObject) =>
        insert(c, 'payment_events', rowOf('payment_events', tenant, { payment_id: id, ...over }));
      for (const outcome of ['changed', 'no_change', 'mismatch']) {
        expect(await event({ outcome }), outcome).toBe('ok');
      }
      const long = { event_id: 'e'.repeat(255), type: 't'.repeat(255) };
      expect(await event(long)).toBe('ok');
      expect(await event(long)).toBe(UNIQUE);
      const bad: JsonObject[] = [
        ...[{ outcome: 'ignored' }, { event_id: '' }, { event_id: 'e'.repeat(256) }],
        ...[{ type: '' }, { type: 't'.repeat(256) }],
      ];
      for (const over of bad) expect(await event(over), JSON.stringify(over)).toBe(CHECK);
      expect(await event({ payment_id: newId() })).toBe(FOREIGN);
    });
  });
});

describe('tenant.payment_refunds: a new row', () => {
  it('of our own needs a paid payment', async () => {
    await everywhere(async (c, tenant) => {
      const refund = (id: string) => insert(c, 'payment_refunds', refundRow(tenant, id));
      expect(await refund(await payment(c, tenant))).toBe(DENIED);
      const expired = await payment(c, tenant, { expired_at: AT, state: 'expired' });
      expect(await refund(expired)).toBe(DENIED);
      expect(await refund(newId())).toBe(DENIED);
      expect(await refund(await payment(c, tenant, PAID))).toBe('ok');
    });
  });

  it('of our own never takes the refunds that are not failed above what was paid', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const own = (amount_minor: number, over: JsonObject = {}) =>
        insert(c, 'payment_refunds', refundRow(tenant, id, { amount_minor, ...over }));
      expect(await own(AMOUNT + 1)).toBe(DENIED);
      expect(await own(Number.MAX_SAFE_INTEGER)).toBe(DENIED);
      const first = newId();
      expect(await own(400, { id: first })).toBe('ok');
      expect(await own(300, { state: 'pending' })).toBe('ok');
      expect(await own(200, { state: 'succeeded' })).toBe('ok');
      expect(await own(101)).toBe(DENIED);
      expect(await own(100)).toBe('ok');
      expect(await own(1)).toBe(DENIED);
      // A failed refund frees its amount, once, and never comes back to life.
      expect(await update(c, 'payment_refunds', first, { state: 'failed' })).toBe('ok');
      expect(await own(401)).toBe(DENIED);
      expect(await own(400)).toBe('ok');
      for (const state of ['requested', 'pending', 'succeeded']) {
        expect(await update(c, 'payment_refunds', first, { state }), state).toBe(DENIED);
      }
      expect(await own(1)).toBe(DENIED);
    });
  });

  it('counts the rows of the same statement, and those of the provider', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const many = (amount: number, n: number) =>
        attempt(
          c,
          `insert into tenant.payment_refunds
             (tenant_id, id, payment_id, source, command_id, amount_minor, state)
           select $1::uuid, gen_random_uuid(), $2::uuid, 'own', gen_random_uuid(), $3::int, 'requested'
             from generate_series(1, $4::int)`,
          [tenant, id, amount, n],
        );
      expect(await many(400, 3)).toBe(DENIED);
      expect(await many(300, 2)).toBe('ok');
      expect(await insert(c, 'payment_refunds', handRow(tenant, id, { amount_minor: 300 }))).toBe(
        'ok',
      );
      expect(await many(101, 1)).toBe(DENIED);
      expect(await many(100, 1)).toBe('ok');
    });
  });

  it('of the provider is a fact and is never refused', async () => {
    await everywhere(async (c, tenant) => {
      const hand = (id: string, amount_minor: number) =>
        insert(c, 'payment_refunds', handRow(tenant, id, { amount_minor }));
      expect(await hand(await payment(c, tenant), 100)).toBe('ok');
      const id = await payment(c, tenant, PAID);
      expect(await hand(id, AMOUNT)).toBe('ok');
      expect(await hand(id, AMOUNT + 1)).toBe('ok');
    });
  });

  it.each<[string, JsonObject]>([
    ['an unknown source', { source: 'person', command_id: null }],
    ['an own refund without a command', { command_id: null }],
    ['a refund of the provider with a command', { source: 'provider' }],
    ['no amount', { amount_minor: 0 }],
    ['a negative amount', { amount_minor: -1 }],
    ['an unknown state', { state: 'done' }],
    ['an empty id of the provider', { provider_refund_id: '' }],
    ['an id of the provider of 256 characters', { provider_refund_id: 'r'.repeat(256) }],
    ['an error code of 201 characters', { error_code: 'e'.repeat(201) }],
  ])('with %s is refused (23514)', async (_what, over) => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      expect(await insert(c, 'payment_refunds', refundRow(tenant, id, over))).toBe(CHECK);
    });
  });

  it('is one per command and per refund at the provider', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const same = { command_id: newId(), provider_refund_id: 're_1' };
      const add = (row: JsonObject) => insert(c, 'payment_refunds', row);
      expect(await add(refundRow(tenant, id, same))).toBe('ok');
      expect(await add(refundRow(tenant, id, { command_id: same.command_id }))).toBe(UNIQUE);
      expect(await add(handRow(tenant, id, { provider_refund_id: 're_1' }))).toBe(UNIQUE);
      expect(await add(refundRow(tenant, id))).toBe('ok');
      expect(await add(refundRow(tenant, id))).toBe('ok');
    });
  });

  it('of our own needs a read committed transaction, where the sum sees what it waited for', async () => {
    await committed(async (tenant, target) => {
      const id = await inTenant('client', target, tenant, (c) => payment(c, tenant, PAID), true);
      for (const [level, own] of [
        ['read committed', 'ok'],
        ['repeatable read', DENIED],
        ['serializable', DENIED],
      ] as const) {
        await withConn('client', target, async (c) => {
          await c.query(`begin isolation level ${level}`);
          await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
          expect(await insert(c, 'payment_refunds', refundRow(tenant, id)), level).toBe(own);
          expect(await insert(c, 'payment_refunds', handRow(tenant, id)), level).toBe('ok');
          await c.query('rollback');
        });
      }
    });
  });
});

describe('tenant.payment_refunds: a change', () => {
  it('never touches what was asked for', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const other = await payment(c, tenant, PAID);
      const row = refundRow(tenant, id, { created_by: newId(), created_at: AT });
      const refund = String(row.id);
      expect(await insert(c, 'payment_refunds', row)).toBe('ok');
      const changes: JsonObject = {
        tenant_id: newTenantId(),
        id: newId(),
        payment_id: other,
        source: 'provider',
        command_id: newId(),
        amount_minor: 99,
        created_by: null,
        created_at: LATER,
      };
      for (const [k, value] of Object.entries(changes)) {
        expect(await update(c, 'payment_refunds', refund, { [k]: value ?? null }), k).toBe(DENIED);
        expect(await update(c, 'payment_refunds', refund, { [k]: row[k] ?? null }), k).toBe('ok');
      }
      const { text, params } = insertSql('payment_refunds', row);
      const upsert = `${text} on conflict (tenant_id, id) do update set amount_minor = 1000`;
      expect(await attempt(c, upsert, params)).toBe(DENIED);
      const free = { error_code: 'e'.repeat(200), updated_at: AT };
      expect(await update(c, 'payment_refunds', refund, free)).toBe('ok');
    });
  });

  it.each([
    ['provider_refund_id', 're_1', 're_2'],
    ['told_at', AT, LATER],
  ])('sets %s once', async (column, one, two) => {
    await everywhere(async (c, tenant) => {
      const row = refundRow(tenant, await payment(c, tenant, PAID));
      expect(await insert(c, 'payment_refunds', row)).toBe('ok');
      const set = (value: string | null) =>
        update(c, 'payment_refunds', String(row.id), { [column]: value });
      expect(await set(one)).toBe('ok');
      expect(await set(one)).toBe('ok');
      expect(await set(two)).toBe(DENIED);
      expect(await set(null)).toBe(DENIED);
    });
  });

  it('takes the state forwards only, steps may be left out', async () => {
    const order = ['requested', 'pending', 'succeeded', 'failed'];
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID, { amount_minor: 99999999 });
      for (const [i, from] of order.entries()) {
        for (const [j, to] of order.entries()) {
          const row = refundRow(tenant, id, { state: from });
          expect(await insert(c, 'payment_refunds', row)).toBe('ok');
          const got = await update(c, 'payment_refunds', String(row.id), { state: to });
          expect(got, `${from} to ${to}`).toBe(j >= i ? 'ok' : DENIED);
        }
      }
      const row = refundRow(tenant, id);
      expect(await insert(c, 'payment_refunds', row)).toBe('ok');
      expect(await update(c, 'payment_refunds', String(row.id), { state: 'done' })).toBe(CHECK);
    });
  });
});

describe('several connections', () => {
  const refundsOf = (target: DbTarget, tenant: string, id: string) =>
    inTenant('client', target, tenant, async (c) => {
      const [row] = await c.query(
        `select count(*)::int as n, coalesce(sum(amount_minor), 0)::int as sum
           from tenant.payment_refunds where payment_id = $1::uuid`,
        [id],
      );
      return row;
    });
  const refundNow = (target: DbTarget, tenant: string, id: string, amount_minor: number) =>
    inTenant(
      'client',
      target,
      tenant,
      (c) => insert(c, 'payment_refunds', refundRow(tenant, id, { amount_minor })),
      true,
    );

  it('of two refunds at once that together exceed the amount exactly one is stored', async () => {
    await committed(async (tenant, target) => {
      const id = await inTenant('client', target, tenant, (c) => payment(c, tenant, PAID), true);
      let second: Promise<string> | undefined;
      const first = await inTenant(
        'client',
        target,
        tenant,
        async (c) => {
          const row = refundRow(tenant, id, { amount_minor: 600 });
          const got = await insert(c, 'payment_refunds', row);
          second = refundNow(target, tenant, id, 600);
          await blockedBy(target, await pidOf(c));
          return got;
        },
        true,
      );
      expect([first, await second]).toEqual(['ok', DENIED]);
      expect(await refundsOf(target, tenant, id)).toEqual({ n: 1, sum: 600 });
    });
  });

  it('of six at once, without a fixed order, no more are stored than fit', async () => {
    await committed(async (tenant, target) => {
      for (let round = 0; round < 10; round += 1) {
        const id = await inTenant('client', target, tenant, (c) => payment(c, tenant, PAID), true);
        const got = await Promise.all(
          Array.from({ length: 6 }, () => refundNow(target, tenant, id, 400)),
        );
        expect(got.sort()).toEqual([...Array(4).fill(DENIED), 'ok', 'ok']);
        expect(await refundsOf(target, tenant, id)).toEqual({ n: 2, sum: 800 });
      }
    });
  });

  it('a token does not wait for a payment that is locked `for no key update` and changed', async () => {
    await committed(async (tenant, target) => {
      const id = await inTenant('client', target, tenant, (c) => payment(c, tenant), true);
      const token = () =>
        inTenant(
          'client',
          target,
          tenant,
          async (c) => {
            await c.query(`set local lock_timeout = '2s'`);
            const row = { tenant_id: tenant, token_hash: hash(), payment_id: id };
            return insert(c, 'payment_tokens', row);
          },
          true,
        );
      const lock = (c: SqlRunner, strength: string) =>
        c.query(`select 1 from tenant.payments where id = $1::uuid for ${strength}`, [id]);
      // The other lock would hold the token up: this is what the rule of the track avoids.
      await inTenant('client', target, tenant, async (c) => {
        await lock(c, 'update');
        expect(await token()).toBe(LOCK_TIMEOUT);
      });
      await inTenant(
        'client',
        target,
        tenant,
        async (c) => {
          await lock(c, 'no key update');
          expect(await token()).toBe('ok');
          const facts = { session_id: 'cs_1', intent_id: 'pi_1', ...PAID };
          expect(await update(c, 'payments', id, facts)).toBe('ok');
          expect(await token()).toBe('ok');
        },
        true,
      );
      const rows = await inTenant('client', target, tenant, (c) =>
        c.query(
          `select p.state, count(*)::int as tokens
             from tenant.payments p join tenant.payment_tokens t on t.payment_id = p.id
            group by p.state`,
        ),
      );
      expect(rows).toEqual([{ state: 'paid', tokens: 2 }]);
    });
  });
});

describe('the rights and the tenant', () => {
  /** One row in each table, as erp_client; the id of the payment. */
  const seed = async (c: SqlRunner, tenant: string): Promise<string> => {
    const id = await payment(c, tenant, PAID);
    for (const table of ['payment_tokens', 'payment_events']) {
      expect(await insert(c, table, rowOf(table, tenant, { payment_id: id }))).toBe('ok');
    }
    expect(await insert(c, 'payment_refunds', refundRow(tenant, id))).toBe('ok');
    return id;
  };
  const counts = async (c: SqlRunner): Promise<number[]> => {
    const out: number[] = [];
    for (const t of TABLES) {
      out.push(Number((await c.query(`select count(*)::int as n from tenant.${t}`))[0]?.n));
    }
    return out;
  };

  it('no app role deletes a payment, an event or a refund, or changes an event or a token', async () => {
    for (const role of ['client', 'admin'] as const) {
      await everywhere(async (c, tenant) => {
        await seed(c, tenant);
        const got: Record<string, string[]> = {};
        for (const t of TABLES) {
          got[t] = [
            await attempt(c, `select 1 from tenant.${t}`),
            await attempt(c, `update tenant.${t} set created_at = created_at`),
            await attempt(c, `truncate tenant.${t} cascade`),
            await attempt(c, `delete from tenant.${t}`),
          ];
        }
        expect(got, role).toEqual({
          payments: ['ok', 'ok', DENIED, DENIED],
          payment_tokens: ['ok', DENIED, DENIED, 'ok'],
          payment_events: ['ok', DENIED, DENIED, DENIED],
          payment_refunds: ['ok', 'ok', DENIED, DENIED],
        });
        // Nor through an insert that turns into an update.
        for (const t of ['payment_tokens', 'payment_events']) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          const key = t === 'payment_tokens' ? 'token_hash' : 'event_id';
          const change = `${text} on conflict (tenant_id, ${key}) do update set created_at = now()`;
          expect(await attempt(c, change, params), t).toBe(DENIED);
        }
      }, role);
    }
  });

  it('rows of another tenant are not seen, not written and not referenced', async () => {
    await committed(async (a, target) => {
      const id = await inTenant('client', target, a, (c) => seed(c, a), true);
      const b = newTenantId();
      await inTenant('client', target, b, async (c) => {
        expect(await counts(c)).toEqual([0, 0, 0, 0]);
        for (const t of TABLES) {
          const over = t === 'payments' ? {} : { payment_id: id };
          expect(await insert(c, t, rowOf(t, a, over)), t).toBe(DENIED);
          if (t !== 'payments') {
            expect(await insert(c, t, rowOf(t, b, over)), t).toBe(FOREIGN);
          }
        }
        expect(await insert(c, 'payment_refunds', refundRow(b, id))).toBe(DENIED);
        expect(await insert(c, 'payment_refunds', refundRow(a, id))).toBe(DENIED);
      });
      expect(await inTenant('client', target, a, counts)).toEqual([1, 1, 1, 1]);
    });
  });

  it('purgeTenant removes a tenant with rows in all four tables', async () => {
    const tenant = newTenantId();
    for (const { target } of tenantDatabases()) {
      await inTenant('client', target, tenant, (c) => seed(c, tenant), true);
      expect(await inTenant('migrator', target, tenant, counts)).toEqual([1, 1, 1, 1]);
    }
    await purgeTenant(tenant);
    for (const { target } of tenantDatabases()) {
      expect(await inTenant('migrator', target, tenant, counts)).toEqual([0, 0, 0, 0]);
    }
  });

  it('the owner passes the guards, so a restore works; the checks bind it too', async () => {
    await everywhere(async (c, tenant) => {
      const row = rowOf('payments', tenant, { ...PAID, session_id: 'cs_1' });
      expect(await insert(c, 'payments', row)).toBe('ok');
      const moved = { expires_at: '2031-01-01T00:00:00Z', created_at: AT };
      expect(await update(c, 'payments', String(row.id), moved)).toBe('ok');
      expect(await update(c, 'payments', String(row.id), { state: 'expired' })).toBe(CHECK);
      const refund = refundRow(tenant, String(row.id), { state: 'failed', amount_minor: AMOUNT });
      expect(await insert(c, 'payment_refunds', refund)).toBe('ok');
    }, 'migrator');
  });
});

describe('the catalog', () => {
  it('has the indexes: the ones of a session, an intent and a refund are partial', async () => {
    await everywhere(async (_c, _tenant, target) => {
      const rows = await withConn('migrator', target, (m) =>
        m.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = any($1::text[])`,
          [`{${TABLES.join(',')}}`],
        ),
      );
      const short = (def: string) =>
        (def.startsWith('CREATE UNIQUE') ? 'unique ' : '') + def.replace(/^.* USING btree /, '');
      expect(Object.fromEntries(rows.map((r) => [r.name, short(r.def)]))).toEqual({
        payments_pkey: 'unique (tenant_id, id)',
        payments_command_idx: 'unique (tenant_id, command_id)',
        payments_session_idx: 'unique (tenant_id, session_id) WHERE (session_id IS NOT NULL)',
        payments_intent_idx: 'unique (tenant_id, intent_id) WHERE (intent_id IS NOT NULL)',
        payments_look_idx: "(tenant_id, look_at) WHERE (state = 'started'::text)",
        payments_reference_idx: '(tenant_id, purpose, reference_id)',
        payments_opened_idx: '(tenant_id, created_at) WHERE (session_id IS NOT NULL)',
        payment_tokens_pkey: 'unique (tenant_id, token_hash)',
        payment_tokens_payment_idx: '(tenant_id, payment_id, created_at)',
        payment_events_pkey: 'unique (tenant_id, event_id)',
        payment_events_payment_idx: '(tenant_id, payment_id, at)',
        payment_refunds_pkey: 'unique (tenant_id, id)',
        payment_refunds_command_idx:
          'unique (tenant_id, command_id) WHERE (command_id IS NOT NULL)',
        payment_refunds_provider_idx:
          'unique (tenant_id, provider_refund_id) WHERE (provider_refund_id IS NOT NULL)',
        payment_refunds_payment_idx: '(tenant_id, payment_id)',
        payment_refunds_open_idx:
          "(tenant_id, updated_at) WHERE (state = ANY (ARRAY['requested'::text, 'pending'::text]))",
      });
    });
  });

  it('has two guards that run as the caller, with a closed search path, and no app role may call', async () => {
    await everywhere(async (_c, _tenant, target) => {
      const rows = await withConn('migrator', target, (m) =>
        m.query(
          `select p.proname::text as name, p.prosecdef as definer,
                  array_to_string(p.proconfig, ';') as config,
                  has_function_privilege('erp_client', p.oid, 'execute')
                    or has_function_privilege('erp_admin', p.oid, 'execute') as callable,
                  (select string_agg(t.tgrelid::regclass::text || ' ' || t.tgenabled::text, ',')
                     from pg_trigger t where t.tgfoid = p.oid) as on
             from pg_proc p
            where p.pronamespace = 'tenant_fn'::regnamespace and p.proname like 'payment%'
            order by 1`,
        ),
      );
      const guard = { definer: false, config: 'search_path=pg_catalog, pg_temp', callable: false };
      expect(rows).toEqual([
        { name: 'payment_refunds_guard', ...guard, on: 'tenant.payment_refunds O' },
        { name: 'payments_guard', ...guard, on: 'tenant.payments O' },
      ]);
    });
  });
});

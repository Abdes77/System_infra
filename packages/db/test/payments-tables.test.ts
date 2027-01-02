// The payment tables of a tenant (TWS9S02b, TWS9S12, autobuild/SPEC.md Q45.903, Q45.904 and
// Q45.907): `tenant.payments` (4531), `tenant.payment_events` (4532) and
// `tenant.payment_refunds` (4533), written by plain SQL as erp_client inside a tenant context.
// The database itself holds the rules: the state follows from the facts, what was agreed never
// changes, a fact is set once, and the refunds of a payment never exceed what came in, also
// with two at once. A refusal of a guard or a missing right is 42501, one of a check 23514.
// The guards bind every role but the owner of the table (4534, T12HS03b).
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, JsonValue, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  LOCAL_SUPERUSER,
  newTenantId,
  purgeTenant,
  type ScratchInState,
  scratchInState,
  tenantDatabases,
  unsafeDbEnv,
  withConn,
} from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import { SCRATCH_TIMEOUT_MS } from './dated/scratch.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const FOREIGN = '23503';
const LOCK_TIMEOUT = '55P03';
const TABLES = ['payments', 'payment_events', 'payment_refunds'];
const AT = '2030-01-07T09:00:00Z';
const LATER = '2030-01-08T09:00:00Z';
const AMOUNT = 1000;
/** The roles the guards bind and that hold rights on these tables (T12HS03b). */
const APP_ROLES = ['client', 'admin', 'ops'] as const;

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
/** What came in, in a currency of its own or in that of the factory's row. */
const received = (received_minor: number, received_currency = 'EUR'): JsonObject => ({
  received_minor,
  received_currency,
});
const PAID = { ...received(AMOUNT), paid_at: AT, state: 'paid' };
const DIFFERS = { ...received(700), state: 'differs' };
const refundRow = (tenant: string, paymentId: string, over: JsonObject = {}): JsonObject => ({
  tenant_id: tenant,
  id: newId(),
  payment_id: paymentId,
  command_id: newId(),
  amount_minor: 100,
  state: 'asked',
  ...over,
});

// erp_admin holds rights on tenant rows in state A alone (T12H, ops-reach.ts), and the shared
// databases are in the state of the run: its cases have a database of their own.
let stateA: ScratchInState | undefined;
beforeAll(async () => {
  stateA = await scratchInState('A');
}, SCRATCH_TIMEOUT_MS);
afterAll(() => stateA?.drop());

/** `fn` in one transaction with `tenant` set, over the addresses of `env`; rolled back. */
const inEnv = (
  role: 'client' | 'admin',
  target: DbTarget,
  tenant: string,
  env: Record<string, string | undefined>,
  fn: (c: SqlRunner) => Promise<void>,
): Promise<void> =>
  withConn(
    role,
    target,
    async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
      await fn(c);
      await c.query('rollback');
    },
    env,
  );
/**
 * Runs `fn` as erp_client with a new tenant set, in every tenant database; rolled back. As
 * erp_admin in `stateA`, which `target` does not name: such a case works on `c` alone.
 */
async function everywhere(
  fn: (c: SqlRunner, tenant: string, target: DbTarget) => Promise<void>,
  role: 'client' | 'admin' | 'ops' | 'migrator' = 'client',
): Promise<void> {
  if (role === 'admin') {
    if (stateA === undefined) throw new Error('no database in state A');
    const tenant = newTenantId();
    return inEnv(role, 'tenant', tenant, stateA.env, (c) => fn(c, tenant, 'tenant'));
  }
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
        reference_id: `R${'9._:-'.repeat(19)}abcd`,
        amount_minor: 99999999,
        success_url: url(2000),
        cancel_url: url(2000),
        account_id: 'a'.repeat(100),
        email: 'e'.repeat(320),
        look_at: AT,
      },
    ],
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
    ['a reference of 101 characters', { reference_id: 'r'.repeat(101) }],
    ['a reference with a space', { reference_id: 'order 7' }],
    ['a reference that is an e-mail address', { reference_id: 'person@example.test' }],
    ['a reference that starts with a sign', { reference_id: '-7' }],
    ['a reference ending in a newline', { reference_id: 'order\n' }],
    ['a token hash in capitals', { pay_token_hash: 'A'.repeat(64) }],
    ['a token hash of 63 characters', { pay_token_hash: 'a'.repeat(63) }],
    ['a token hash of 65 characters', { pay_token_hash: 'a'.repeat(65) }],
    ['a token hash ending in a newline', { pay_token_hash: `${'a'.repeat(64)}\n` }],
    ['a token in clear', { pay_token_hash: 'aZ09_-'.repeat(8).slice(0, 43) }],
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
    ['a wait', { waiting_at: AT, state: 'waiting' }],
    ['money', { received_minor: 1 }],
    ['money that differs', DIFFERS],
    ['a currency that came in', { received_currency: 'EUR' }],
    ['a look at the provider', { looked_at: AT }],
    ['a merged look at the provider', { merged_look_at: AT }],
    ['a refund', { refunded_minor: 1 }],
    ['a refund under way', { refund_pending: true }],
    ['a list with a refund', { refunds_listed: 1 }],
    ['a list with one that failed', { refunds_listed: 1, refunds_failed: 1 }],
    ['the time of a refund', { refunded_at: AT }],
    ['a dispute', { dispute: 'open' }],
    ['a dispute that was won', { dispute: 'won' }],
    ['another state', { state: 'paid' }],
    ['no state', { state: null }],
  ])('refuses %s: a new payment is started (42501)', async (_what, over) => {
    for (const role of APP_ROLES) {
      await everywhere(async (c, tenant) => {
        expect(await insert(c, 'payments', rowOf('payments', tenant, over)), role).toBe(DENIED);
        expect(await insert(c, 'payments', rowOf('payments', tenant)), role).toBe('ok');
      }, role);
    }
  });

  it('needs every value that was agreed, and gives the defaults', async () => {
    const required = [
      ...['purpose', 'reference_id', 'command_id', 'amount_minor', 'currency', 'lines'],
      ...[
        'automatic_tax',
        'success_url',
        'cancel_url',
        'account_id',
        'pay_token_hash',
        'pay_until',
      ],
    ];
    await everywhere(async (c, tenant) => {
      for (const column of required) {
        const row = rowOf('payments', tenant, { [column]: null });
        expect(await insert(c, 'payments', row), column).toBe(NOT_NULL);
      }
      const id = await payment(c, tenant);
      const rows = await c.query(
        `select refunded_minor::int as refunded_minor, received_minor::int as received_minor,
                received_currency, dispute, email, alarm_code, look_at, refund_pending, refunded_at,
                refunds_listed, refunds_failed, created_at = now() and updated_at = now() as at
           from tenant.payments where id = $1::uuid`,
        [id],
      );
      expect(rows).toEqual([
        {
          refunded_minor: 0,
          received_minor: 0,
          received_currency: null,
          dispute: null,
          email: null,
          alarm_code: null,
          look_at: null,
          refund_pending: false,
          refunded_at: null,
          refunds_listed: 0,
          refunds_failed: 0,
          at: true,
        },
      ]);
    });
  });

  it('is one per command, token, session and intent of a tenant; another tenant may have the same', async () => {
    const [command, session, intent] = [newId(), `cs_${newId()}`, `pi_${newId()}`];
    const facts = { session_id: session, intent_id: intent };
    const same = { command_id: command, pay_token_hash: hash() };
    await committed(async (a, target) => {
      const b = newTenantId();
      await inTenant('client', target, a, (c) => payment(c, a, facts, same), true);
      try {
        await inTenant('client', target, b, (c) => payment(c, b, facts, same), true);
      } finally {
        await purgeTenant(b);
      }
      await inTenant('client', target, a, async (c) => {
        for (const one of [{ command_id: command }, { pay_token_hash: same.pay_token_hash }]) {
          expect(await insert(c, 'payments', rowOf('payments', a, one))).toBe(UNIQUE);
        }
        const id = await payment(c, a);
        expect(await update(c, 'payments', id, { session_id: session })).toBe(UNIQUE);
        expect(await update(c, 'payments', id, { intent_id: intent })).toBe(UNIQUE);
      });
    });
  });
});

describe('tenant.payments: the state follows from the facts', () => {
  const STATES = [
    ...['started', 'waiting', 'expired', 'paid', 'differs', 'partly_refunded', 'refunded'],
  ];
  // Every combination of the facts with the one state it allows; none for a payment that counts as
  // paid, or was given back, beyond the money that came in.
  const combinations: { facts: JsonObject; state: string | null }[] = [];
  for (const came of [0, AMOUNT, 700]) {
    for (const paid of [false, true]) {
      for (const waiting of [false, true]) {
        for (const expired of [false, true]) {
          for (const refunded of [0, 1, 699, 700, AMOUNT]) {
            let state: string | null = 'started';
            if (waiting) state = 'waiting';
            if (expired) state = 'expired';
            if (came > 0) state = paid ? 'paid' : 'differs';
            if (paid && refunded > 0) state = 'partly_refunded';
            if (came > 0 && refunded === came) state = 'refunded';
            if (refunded > came || (paid && came === 0)) state = null;
            combinations.push({
              facts: {
                received_minor: came,
                received_currency: came > 0 ? 'EUR' : null,
                paid_at: paid ? AT : null,
                waiting_at: waiting ? AT : null,
                expired_at: expired ? AT : null,
                refunded_minor: refunded,
              },
              state,
            });
          }
        }
      }
    }
  }

  it('takes exactly the one state that belongs to the facts, all 7 against all 120', async () => {
    expect(combinations).toHaveLength(120);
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

  it('a dispute stands beside every state and changes none', async () => {
    await everywhere(async (c, tenant) => {
      for (const facts of [{}, PAID, DIFFERS, { ...PAID, refunded_minor: 1 }]) {
        const id = await payment(c, tenant, {
          ...facts,
          ...('refunded_minor' in facts ? { state: 'partly_refunded' } : {}),
        });
        for (const dispute of ['open', 'lost', 'open', 'won', 'open']) {
          expect(await update(c, 'payments', id, { dispute }), dispute).toBe('ok');
        }
        expect(await update(c, 'payments', id, { state: 'disputed' })).toBe(CHECK);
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
        { dispute: 'closed' },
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
    pay_token_hash: hash(),
    pay_until: '2030-01-07T23:00:00Z',
    created_at: AT,
  };
  const ONCE: [string, JsonValue, JsonValue, JsonObject][] = [
    ['session_id', 'cs_1', 'cs_2', {}],
    ['session_url', 'https://pay.example.test/1', 'https://pay.example.test/2', {}],
    ['intent_id', 'pi_1', 'pi_2', {}],
    ['paid_at', AT, LATER, PAID],
    ['expired_at', AT, LATER, { state: 'expired' }],
    ['waiting_at', AT, LATER, { state: 'waiting' }],
    ['received_minor', 700, 800, DIFFERS],
    ['received_currency', 'EUR', 'USD', DIFFERS],
  ];
  const FREE = ['refunded_minor', 'state', 'alarm_code'].concat(
    ['looked_at', 'merged_look_at', 'look_at', 'updated_at'],
    ['email', 'dispute', 'refund_pending', 'refunded_at', 'refunds_listed', 'refunds_failed'],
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
      for (const role of APP_ROLES) {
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

  it.each(ONCE)('sets %s once, never to another value or back to none', async (k, one, two, o) => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, { ...o, [k]: one });
      expect(await update(c, 'payments', id, { [k]: one })).toBe('ok');
      expect(await update(c, 'payments', id, { [k]: two })).toBe(DENIED);
      const none = k === 'received_minor' ? 0 : null;
      expect(await update(c, 'payments', id, { [k]: none })).toBe(DENIED);
      expect(await update(c, 'payments', id, { [k]: none, state: 'started' })).toBe(DENIED);
    });
  });

  it('accepts a differing sum: it counts as paid, and the sum stays', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, DIFFERS);
      const accepted = { paid_at: AT, state: 'paid' };
      expect(await update(c, 'payments', id, { ...accepted, received_minor: AMOUNT })).toBe(DENIED);
      expect(await update(c, 'payments', id, accepted)).toBe('ok');
    });
  });

  it('takes the address of the page after its session, and then no other', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, { session_id: 'cs_1' });
      const page = { session_id: 'cs_1', session_url: 'https://pay.example.test/1' };
      expect(await update(c, 'payments', id, page)).toBe('ok');
      expect(await update(c, 'payments', id, { session_url: 'https://evil.test/' })).toBe(DENIED);
    });
  });

  it('takes money after the page had expired, or while it waits', async () => {
    await everywhere(async (c, tenant) => {
      for (const before of [
        { expired_at: AT, state: 'expired' },
        { waiting_at: AT, state: 'waiting' },
      ]) {
        const id = await payment(c, tenant, before);
        expect(await update(c, 'payments', id, PAID)).toBe('ok');
      }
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

  it('never forgets a dispute', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, { ...PAID, dispute: 'open' });
      expect(await update(c, 'payments', id, { dispute: null })).toBe(DENIED);
      expect(await update(c, 'payments', id, { dispute: 'won' })).toBe('ok');
      expect(await update(c, 'payments', id, { dispute: null })).toBe(DENIED);
    });
  });

  it('of everything else passes, and the refunded sum may fall again', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const steps: JsonObject[] = [
        { session_url: 'https://pay.example.test/1', look_at: AT },
        { looked_at: AT, look_at: null, alarm_code: 'a'.repeat(64), updated_at: AT },
        // A clock that was set back.
        { merged_look_at: LATER },
        { merged_look_at: AT },
        { refunded_minor: AMOUNT, state: 'refunded', refunded_at: AT, refund_pending: true },
        { refunded_minor: 0, state: 'paid', alarm_code: null, refund_pending: false },
        { refunded_at: LATER },
        { refunds_listed: 2, refunds_failed: 2 },
        { refunds_listed: 2, refunds_failed: 0 },
      ];
      for (const set of steps) {
        expect(await update(c, 'payments', id, set), JSON.stringify(set)).toBe('ok');
      }
    });
  });

  it('counts the refunds of a list: none below 0, none missing, no more failed than there are', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, { ...PAID, refunds_listed: 2, refunds_failed: 1 });
      for (const wrong of [
        { refunds_failed: 3 },
        { refunds_failed: -1 },
        { refunds_listed: 0 },
        { refunds_listed: -1, refunds_failed: -1 },
      ]) {
        expect(await update(c, 'payments', id, wrong), JSON.stringify(wrong)).toBe(CHECK);
      }
      for (const wrong of [{ refunds_listed: null }, { refunds_failed: null }]) {
        expect(await update(c, 'payments', id, wrong), JSON.stringify(wrong)).toBe(NOT_NULL);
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
      expect(await upsert(`paid_at = null, state = 'differs'`)).toBe(DENIED);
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

describe('tenant.payment_events', () => {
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

/** A refund of the payment that got as far as `state`; its id. Of one that is `failed`: no id there. */
async function refund(
  c: SqlRunner,
  tenant: string,
  paymentId: string,
  state: 'asked' | 'done' | 'failed' = 'asked',
  over: JsonObject = {},
): Promise<string> {
  const row = refundRow(tenant, paymentId, over);
  const id = String(row.id);
  expect(await insert(c, 'payment_refunds', row)).toBe('ok');
  const made = { state: 'done', provider_refund_id: `re_${newId()}` };
  if (state === 'done') expect(await update(c, 'payment_refunds', id, made)).toBe('ok');
  if (state === 'failed') expect(await update(c, 'payment_refunds', id, { state })).toBe('ok');
  return id;
}

describe('tenant.payment_refunds: a new row', () => {
  it('needs money that came in', async () => {
    await everywhere(async (c, tenant) => {
      const add = (id: string) => insert(c, 'payment_refunds', refundRow(tenant, id));
      for (const facts of [
        {},
        { expired_at: AT, state: 'expired' },
        { waiting_at: AT, state: 'waiting' },
      ]) {
        expect(await add(await payment(c, tenant, facts)), JSON.stringify(facts)).toBe(DENIED);
      }
      expect(await add(newId())).toBe(DENIED);
      expect(await add(await payment(c, tenant, PAID))).toBe('ok');
      expect(await add(await payment(c, tenant, DIFFERS))).toBe('ok');
    });
  });

  it('is measured by what came in, less or more than was asked for', async () => {
    await everywhere(async (c, tenant) => {
      for (const came of [700, 1300]) {
        const id = await payment(c, tenant, { ...received(came, 'USD'), state: 'differs' });
        const own = (amount_minor: number) =>
          insert(c, 'payment_refunds', refundRow(tenant, id, { amount_minor }));
        expect(await own(came + 1), String(came)).toBe(DENIED);
        expect(await own(came), String(came)).toBe('ok');
        expect(await own(1), String(came)).toBe(DENIED);
      }
    });
  });

  it("takes no more than is left beside the provider's total and what is still asked for", async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const own = (amount_minor: number) =>
        insert(c, 'payment_refunds', refundRow(tenant, id, { amount_minor }));
      const total = (refunded_minor: number) =>
        update(c, 'payments', id, {
          refunded_minor,
          state: refunded_minor > 0 ? 'partly_refunded' : 'paid',
        });
      expect(await own(AMOUNT + 1)).toBe(DENIED);
      expect(await own(Number.MAX_SAFE_INTEGER)).toBe(DENIED);
      const first = await refund(c, tenant, id, 'asked', { amount_minor: 400 });
      expect(await own(601)).toBe(DENIED);
      // By hand at the provider: it has no row, and it counts.
      expect(await total(300)).toBe('ok');
      expect(await own(301)).toBe(DENIED);
      // Ours is done and in the total: it is not counted twice.
      const made = { state: 'done', provider_refund_id: 're_1' };
      expect(await update(c, 'payment_refunds', first, made)).toBe('ok');
      expect(await total(700)).toBe('ok');
      expect(await own(301)).toBe(DENIED);
      const second = await refund(c, tenant, id, 'asked', { amount_minor: 300 });
      expect(await own(1)).toBe(DENIED);
      // A failed one frees its amount, and so does a total that fell.
      expect(await update(c, 'payment_refunds', second, { state: 'failed' })).toBe('ok');
      expect(await own(301)).toBe(DENIED);
      expect(await total(300)).toBe('ok');
      expect(await own(701)).toBe(DENIED);
      expect(await own(700)).toBe('ok');
      expect(await own(1)).toBe(DENIED);
    });
  });

  it('counts the rows of the same statement', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const many = (amount: number, n: number) =>
        attempt(
          c,
          `insert into tenant.payment_refunds
             (tenant_id, id, payment_id, command_id, amount_minor, state)
           select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), $3::int, 'asked'
             from generate_series(1, $4::int)`,
          [tenant, id, amount, n],
        );
      expect(await many(400, 3)).toBe(DENIED);
      expect(await many(450, 2)).toBe('ok');
      expect(await many(101, 1)).toBe(DENIED);
      expect(await many(100, 1)).toBe('ok');
    });
  });

  it.each<[string, JsonObject]>([
    ['one that is done', { state: 'done', provider_refund_id: 're_1' }],
    ['one that failed', { state: 'failed' }],
    ['an id of the provider', { provider_refund_id: 're_1' }],
    ['a reason', { error_code: 'account_closed' }],
  ])('is asked for, without a fact of the provider: not %s (42501)', async (_what, over) => {
    for (const role of APP_ROLES) {
      await everywhere(async (c, tenant) => {
        const id = await payment(c, tenant, PAID);
        expect(await insert(c, 'payment_refunds', refundRow(tenant, id, over)), role).toBe(DENIED);
      }, role);
    }
  });

  it.each<[string, JsonObject, string]>([
    ['no command', { command_id: null }, NOT_NULL],
    ['no amount', { amount_minor: 0 }, CHECK],
    ['a negative amount', { amount_minor: -1 }, CHECK],
    ['an unknown state', { state: 'requested' }, CHECK],
  ])('with %s is refused', async (_what, over, code) => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      expect(await insert(c, 'payment_refunds', refundRow(tenant, id, over))).toBe(code);
    });
  });

  it('is one per command and per refund at the provider', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const command_id = newId();
      const first = await refund(c, tenant, id, 'asked', { command_id });
      expect(await insert(c, 'payment_refunds', refundRow(tenant, id, { command_id }))).toBe(
        UNIQUE,
      );
      const second = await refund(c, tenant, id);
      const made = { state: 'done', provider_refund_id: 're_1' };
      expect(await update(c, 'payment_refunds', first, made)).toBe('ok');
      expect(await update(c, 'payment_refunds', second, made)).toBe(UNIQUE);
    });
  });

  it('needs a read committed transaction, where the sum sees what it waited for', async () => {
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
      const own = String(row.id);
      expect(await insert(c, 'payment_refunds', row)).toBe('ok');
      const changes: JsonObject = {
        tenant_id: newTenantId(),
        id: newId(),
        payment_id: other,
        command_id: newId(),
        amount_minor: 99,
        created_by: null,
        created_at: LATER,
      };
      for (const [k, value] of Object.entries(changes)) {
        expect(await update(c, 'payment_refunds', own, { [k]: value ?? null }), k).toBe(DENIED);
        expect(await update(c, 'payment_refunds', own, { [k]: row[k] ?? null }), k).toBe('ok');
      }
      const { text, params } = insertSql('payment_refunds', row);
      const upsert = `${text} on conflict (tenant_id, id) do update set amount_minor = 1000`;
      expect(await attempt(c, upsert, params)).toBe(DENIED);
      const free = { error_code: 'e'.repeat(200), updated_at: AT };
      expect(await update(c, 'payment_refunds', own, free)).toBe('ok');
    });
  });

  it('sets the id at the provider once, and only to one', async () => {
    await everywhere(async (c, tenant) => {
      const own = await refund(c, tenant, await payment(c, tenant, PAID));
      const set = (provider_refund_id: string | null) =>
        update(c, 'payment_refunds', own, { provider_refund_id });
      expect(await set('')).toBe(CHECK);
      expect(await set('r'.repeat(256))).toBe(CHECK);
      expect(await set('re_1')).toBe('ok');
      expect(await set('re_1')).toBe('ok');
      expect(await set('re_2')).toBe(DENIED);
      expect(await set(null)).toBe(DENIED);
      const long = { error_code: 'e'.repeat(201) };
      expect(await update(c, 'payment_refunds', own, long)).toBe(CHECK);
    });
  });

  it.each<['asked' | 'done' | 'failed', JsonObject, string]>([
    ['asked', { state: 'asked' }, 'ok'],
    ['asked', { state: 'done', provider_refund_id: 're_1' }, 'ok'],
    ['asked', { state: 'done' }, CHECK],
    ['asked', { state: 'failed' }, 'ok'],
    ['asked', { state: 'failed', provider_refund_id: 're_1' }, 'ok'],
    ['asked', { state: 'over' }, CHECK],
    ['done', { state: 'done' }, 'ok'],
    ['done', { state: 'asked' }, DENIED],
    ['done', { state: 'failed' }, 'ok'],
    ['failed', { state: 'failed' }, 'ok'],
    ['failed', { state: 'asked' }, DENIED],
    ['failed', { state: 'asked', provider_refund_id: 're_1' }, DENIED],
    ['failed', { state: 'done' }, DENIED],
    // The provider had it all the same.
    ['failed', { state: 'done', provider_refund_id: 're_1' }, 'ok'],
  ])('from %s to %j: %s', async (from, to, answer) => {
    for (const role of APP_ROLES) {
      await everywhere(async (c, tenant) => {
        const own = await refund(c, tenant, await payment(c, tenant, PAID), from);
        expect(await update(c, 'payment_refunds', own, to), role).toBe(answer);
      }, role);
    }
  });

  it('one that had an id at the provider and failed stays failed', async () => {
    await everywhere(async (c, tenant) => {
      const id = await payment(c, tenant, PAID);
      const returned = await refund(c, tenant, id, 'done');
      const refused = await refund(c, tenant, id, 'failed');
      expect(await update(c, 'payment_refunds', returned, { state: 'failed' })).toBe('ok');
      const seen = { provider_refund_id: 're_9' };
      expect(await update(c, 'payment_refunds', refused, seen)).toBe('ok');
      for (const own of [returned, refused]) {
        expect(await update(c, 'payment_refunds', own, { state: 'done' })).toBe(DENIED);
        expect(await update(c, 'payment_refunds', own, { state: 'asked' })).toBe(DENIED);
      }
    });
  });
});

describe('the guards bind every role but the owner of the table', () => {
  /** Four writes that break a rule of a guard and no check of a table: what each answered. */
  const forbidden = async (c: SqlRunner, tenant: string): Promise<Record<string, string>> => {
    const id = await payment(c, tenant, { ...PAID, session_id: 'cs_1' });
    const above = refundRow(tenant, id, { amount_minor: AMOUNT + 1 });
    return {
      'a new payment with a fact': await insert(c, 'payments', rowOf('payments', tenant, PAID)),
      'a second setting of a fact': await update(c, 'payments', id, { session_id: 'cs_2' }),
      'a new amount': await update(c, 'payments', id, { amount_minor: AMOUNT + 1 }),
      'a refund above what came in': await insert(c, 'payment_refunds', above),
    };
  };
  const all = (answer: string): Record<string, string> => ({
    'a new payment with a fact': answer,
    'a second setting of a fact': answer,
    'a new amount': answer,
    'a refund above what came in': answer,
  });

  it.each(APP_ROLES)('refuses erp_%s each of the four (42501)', async (role) => {
    await everywhere(async (c, tenant) => {
      expect(await forbidden(c, tenant)).toEqual(all(DENIED));
    }, role);
  });

  it('refuses a role that no guard ever named: a superuser', async () => {
    const env = { ...process.env, ...unsafeDbEnv('superuser') };
    for (const { target } of tenantDatabases()) {
      const tenant = newTenantId();
      await inEnv('client', target, tenant, env, async (c) => {
        expect(await c.query('select current_user::text as name')).toEqual([
          { name: LOCAL_SUPERUSER.name },
        ]);
        expect(await forbidden(c, tenant)).toEqual(all(DENIED));
      });
    }
  });

  it('lets the owner make the same four', async () => {
    await everywhere(async (c, tenant) => {
      expect(await forbidden(c, tenant)).toEqual(all('ok'));
    }, 'migrator');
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

  it("a refund waits for the provider's total that another connection writes, and counts it", async () => {
    await committed(async (tenant, target) => {
      const id = await inTenant('client', target, tenant, (c) => payment(c, tenant, PAID), true);
      let ours: Promise<string> | undefined;
      await inTenant(
        'client',
        target,
        tenant,
        async (c) => {
          const total = { refunded_minor: 600, state: 'partly_refunded' };
          expect(await update(c, 'payments', id, total)).toBe('ok');
          ours = refundNow(target, tenant, id, 600);
          await blockedBy(target, await pidOf(c));
        },
        true,
      );
      expect(await ours).toBe(DENIED);
      expect(await refundNow(target, tenant, id, 400)).toBe('ok');
    });
  });

  it('an event does not wait for a payment that is locked `for no key update` and changed', async () => {
    await committed(async (tenant, target) => {
      const id = await inTenant('client', target, tenant, (c) => payment(c, tenant), true);
      const event = () =>
        inTenant(
          'client',
          target,
          tenant,
          async (c) => {
            await c.query(`set local lock_timeout = '2s'`);
            return insert(c, 'payment_events', rowOf('payment_events', tenant, { payment_id: id }));
          },
          true,
        );
      const lock = (c: SqlRunner, strength: string) =>
        c.query(`select 1 from tenant.payments where id = $1::uuid for ${strength}`, [id]);
      // The other lock would hold the event up: this is what the rule of the track avoids.
      await inTenant('client', target, tenant, async (c) => {
        await lock(c, 'update');
        expect(await event()).toBe(LOCK_TIMEOUT);
      });
      await inTenant(
        'client',
        target,
        tenant,
        async (c) => {
          await lock(c, 'no key update');
          expect(await event()).toBe('ok');
          const facts = { session_id: 'cs_1', intent_id: 'pi_1', ...PAID };
          expect(await update(c, 'payments', id, facts)).toBe('ok');
          expect(await event()).toBe('ok');
        },
        true,
      );
      const rows = await inTenant('client', target, tenant, (c) =>
        c.query(
          `select p.state, count(*)::int as events
             from tenant.payments p join tenant.payment_events t on t.payment_id = p.id
            group by p.state`,
        ),
      );
      expect(rows).toEqual([{ state: 'paid', events: 2 }]);
    });
  });
});

describe('the rights and the tenant', () => {
  /** One row in each table, as erp_client; the id of the payment. */
  const seed = async (c: SqlRunner, tenant: string): Promise<string> => {
    const id = await payment(c, tenant, PAID);
    const event = rowOf('payment_events', tenant, { payment_id: id });
    expect(await insert(c, 'payment_events', event)).toBe('ok');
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

  it('no app role deletes a payment, an event or a refund, or changes an event', async () => {
    for (const role of APP_ROLES) {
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
          payment_events: ['ok', DENIED, DENIED, DENIED],
          payment_refunds: ['ok', 'ok', DENIED, DENIED],
        });
        // Nor through an insert that turns into an update.
        const { text, params } = insertSql('payment_events', rowOf('payment_events', tenant));
        const change = `${text} on conflict (tenant_id, event_id) do update set created_at = now()`;
        expect(await attempt(c, change, params)).toBe(DENIED);
      }, role);
    }
  });

  it('rows of another tenant are not seen, not written and not referenced', async () => {
    await committed(async (a, target) => {
      const id = await inTenant('client', target, a, (c) => seed(c, a), true);
      const b = newTenantId();
      await inTenant('client', target, b, async (c) => {
        expect(await counts(c)).toEqual([0, 0, 0]);
        for (const t of TABLES) {
          const over = t === 'payments' ? {} : { payment_id: id };
          expect(await insert(c, t, rowOf(t, a, over)), t).toBe(DENIED);
        }
        const event = rowOf('payment_events', b, { payment_id: id });
        expect(await insert(c, 'payment_events', event)).toBe(FOREIGN);
        // The guard finds no such payment before the reference is checked.
        expect(await insert(c, 'payment_refunds', refundRow(b, id))).toBe(DENIED);
      });
      expect(await inTenant('client', target, a, counts)).toEqual([1, 1, 1]);
    });
  });

  it('purgeTenant removes a tenant with rows in all four tables', async () => {
    const tenant = newTenantId();
    for (const { target } of tenantDatabases()) {
      await inTenant('client', target, tenant, (c) => seed(c, tenant), true);
      expect(await inTenant('migrator', target, tenant, counts)).toEqual([1, 1, 1]);
    }
    await purgeTenant(tenant);
    for (const { target } of tenantDatabases()) {
      expect(await inTenant('migrator', target, tenant, counts)).toEqual([0, 0, 0]);
    }
  });

  it('the owner passes the guards, so a restore works; the checks bind it too', async () => {
    await everywhere(async (c, tenant) => {
      const row = rowOf('payments', tenant, { ...PAID, session_id: 'cs_1' });
      expect(await insert(c, 'payments', row)).toBe('ok');
      const moved = { pay_until: '2031-01-01T00:00:00Z', created_at: AT };
      expect(await update(c, 'payments', String(row.id), moved)).toBe('ok');
      expect(await update(c, 'payments', String(row.id), { state: 'expired' })).toBe(CHECK);
      const old = { amount_minor: AMOUNT, state: 'done', provider_refund_id: 're_1' };
      const add = (over: JsonObject) =>
        insert(c, 'payment_refunds', refundRow(tenant, String(row.id), over));
      expect(await add(old)).toBe('ok');
      expect(await add({ ...old, provider_refund_id: null })).toBe(CHECK);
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
        payments_pay_token_idx: 'unique (tenant_id, pay_token_hash)',
        payments_session_idx: 'unique (tenant_id, session_id) WHERE (session_id IS NOT NULL)',
        payments_intent_idx: 'unique (tenant_id, intent_id) WHERE (intent_id IS NOT NULL)',
        payments_look_idx:
          "(tenant_id, look_at) WHERE (state = ANY (ARRAY['started'::text, 'waiting'::text]))",
        payments_reference_idx: '(tenant_id, purpose, reference_id)',
        payments_opened_idx: '(tenant_id, created_at) WHERE (session_id IS NOT NULL)',
        payments_refund_pending_idx: '(tenant_id, id) WHERE refund_pending',
        payments_refunded_idx: '(tenant_id, refunded_at) WHERE (refunded_at IS NOT NULL)',
        payment_events_pkey: 'unique (tenant_id, event_id)',
        payment_events_payment_idx: '(tenant_id, payment_id, at)',
        payment_refunds_pkey: 'unique (tenant_id, id)',
        payment_refunds_command_idx: 'unique (tenant_id, command_id)',
        payment_refunds_provider_idx:
          'unique (tenant_id, provider_refund_id) WHERE (provider_refund_id IS NOT NULL)',
        payment_refunds_payment_idx: '(tenant_id, payment_id)',
        payment_refunds_changed_idx: '(tenant_id, updated_at)',
        payment_refunds_asked_idx: "(tenant_id, updated_at) WHERE (state = 'asked'::text)",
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
                    or has_function_privilege('erp_admin', p.oid, 'execute')
                    or has_function_privilege('erp_ops', p.oid, 'execute') as callable,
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

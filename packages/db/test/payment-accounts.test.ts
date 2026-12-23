// The payment account of a tenant (TWS9S02, autobuild/SPEC.md Q45.901 and Q45.902):
// `platform.payment_accounts` and `platform.payment_account_owners` with the four functions of
// platform migration 4530, called as erp_client. An account once bound to a tenant never belongs to
// another one, also after a disconnect, a replacement or the closing of the tenant, and is still
// found; of two calls at once one wins; an old look never overwrites a newer one. Built on
// `schedule-routes.test.ts`.
import { describe, expect, it } from 'vitest';
import { type DbRole, PlatformApiError, type SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';

const CHECK = '23514';
const NOT_NULL = '23502';
const HOUR = 3_600_000;
const NAMES = [
  'payment_account_find',
  'payment_account_get',
  'payment_account_put',
  'payment_account_set',
];
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
/** A new account id, as the provider would make one. */
const acct = (): string => `acct_${newId().replaceAll('-', '')}`;
const tenant = async (): Promise<string> => (await createTestTenant()).tenantId;
/** Every row of a tenant in both tables, as text, to prove nothing changed. */
const rowsOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      `select 'account ' || x::text as r from platform.payment_accounts x
        where x.tenant_id = $1::uuid
       union all
       select 'owner ' || x::text from platform.payment_account_owners x
        where x.tenant_id = $1::uuid order by 1`,
      [tenantId],
    )
  ).map((r) => String(r.r));
const ownedBy = async (tenantId: string): Promise<string[]> =>
  (
    await sql(`select account_id from platform.payment_account_owners where tenant_id = $1::uuid`, [
      tenantId,
    ])
  ).map((r) => String(r.account_id));
/** The row of the tenant, which must be there. */
const get = async (tenantId: string) => {
  const row = await pa().payment_account_get(tenantId);
  if (!row) throw new Error(`no payment account of ${tenantId}`);
  return row;
};
/** Stores a state with the time of a look made now. */
const look = async (
  tenantId: string,
  accountId: string,
  state: 'open' | 'ready' | 'limited' | 'closed',
) => pa().payment_account_set(tenantId, accountId, state, (await get(tenantId)).askedAt);
/** Until a later look has a later millisecond. */
const tick = () => new Promise((done) => setTimeout(done, 5));

const PUT = 'select * from platform_api.payment_account_put($1::uuid, $2::text, $3::text)';
/** Waits until a session waits for a lock that the session `pid` holds. */
async function blockedBy(pid: number): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    const [row] = await sql(
      `select count(*)::int as n from pg_stat_activity a where $1::int = any(pg_blocking_pids(a.pid))`,
      [pid],
    );
    if (Number(row?.n) > 0) return;
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error(`no session waited for ${pid}`);
}
/**
 * Runs `first` in an open transaction of erp_client, starts `second`, waits until it is held up by
 * the first, then commits the first. Answers what both gave.
 */
async function meet<A, B>(
  first: (c: SqlRunner) => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  let pending: Promise<B> | undefined;
  const a = await withConn('client', 'platform', async (c) => {
    await c.query('begin');
    const [me] = await c.query('select pg_backend_pid() as pid');
    const out = await first(c);
    pending = second();
    await blockedBy(Number(me?.pid));
    await c.query('commit');
    return out;
  });
  return [a, await (pending as Promise<B>)];
}

describe('the payment account functions, as erp_client', () => {
  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              array(select pg_get_userbyid(a.grantee)::text from aclexplode(p.proacl) a
                     where a.grantee <> p.proowner order by 1) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'payment\\_account%' order by 1`,
    );
    expect(rows).toEqual(
      NAMES.map((name) => ({
        name,
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        grantees: ['erp_admin', 'erp_client'],
      })),
    );
  });

  it('erp_client gets 42501 on both tables for every verb', async () => {
    const t = await tenant();
    for (const text of [
      'select 1 from platform.payment_accounts',
      `insert into platform.payment_accounts (tenant_id, provider, account_id, state, checked_at)
       values ('${t}', 'stripe', 'x', 'open', now())`,
      'update platform.payment_accounts set state = state',
      'delete from platform.payment_accounts',
      'truncate platform.payment_accounts',
      'select 1 from platform.payment_account_owners',
      `insert into platform.payment_account_owners (account_id, tenant_id) values ('x', '${t}')`,
      'update platform.payment_account_owners set tenant_id = tenant_id',
      'delete from platform.payment_account_owners',
      'truncate platform.payment_account_owners',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe('42501');
    }
  });

  it('put binds an account in state open; get and find answer it and no more than they must', async () => {
    const [t, other] = [await tenant(), await tenant()];
    const id = acct();
    expect(await pa().payment_account_get(t)).toBeNull();
    expect(await pa().payment_account_find(id)).toBeNull();
    const put = await pa().payment_account_put(t, 'stripe', id);
    expect(put).toEqual({
      provider: 'stripe',
      accountId: id,
      state: 'open',
      checkedAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    const row = await get(t);
    expect(row).toEqual({ ...put, accounts: 1, askedAt: expect.any(Date) });
    expect(row.askedAt.getTime()).toBeGreaterThanOrEqual(put.checkedAt.getTime());
    expect(await pa().payment_account_find(id)).toBe(t);
    expect(await pa().payment_account_get(other)).toBeNull();
    expect(await pa().payment_account_get(newTenantId())).toBeNull();

    // The columns of the raw answers.
    const [found] = await sql('select * from platform_api.payment_account_find($1)', [id]);
    expect(found).toEqual({ tenant_id: t });
    const [got] = await sql('select * from platform_api.payment_account_get($1)', [t]);
    expect(Object.keys(got ?? {}).sort()).toEqual([
      'account_id',
      'accounts',
      'asked_at',
      'checked_at',
      'provider',
      'state',
      'updated_at',
    ]);
  });

  it('put leaves an account that is not closed as it is, in each state', async () => {
    const t = await tenant();
    const [id, second] = [acct(), acct()];
    const first = await pa().payment_account_put(t, 'stripe', id);
    expect(await pa().payment_account_put(t, 'stripe', id)).toEqual(first);
    for (const state of ['open', 'ready', 'limited'] as const) {
      expect(await look(t, id, state)).toBe(true);
      const { accounts: _n, askedAt: _at, ...before } = await get(t);
      expect(await pa().payment_account_put(t, 'stripe', second), state).toEqual(before);
      expect(before).toMatchObject({ accountId: id, state });
    }
    // The account that did not win stays this tenant's: it was made for it.
    expect((await get(t)).accounts).toBe(2);
    expect(await pa().payment_account_find(second)).toBe(t);
  });

  it('a closed account can be bound again or replaced by the same tenant, and stays its own', async () => {
    const t = await tenant();
    const [one, two] = [acct(), acct()];
    await pa().payment_account_put(t, 'stripe', one);
    await look(t, one, 'closed');
    expect(await pa().payment_account_find(one)).toBe(t);
    expect(await pa().payment_account_put(t, 'stripe', one)).toMatchObject({
      accountId: one,
      state: 'open',
    });
    expect((await get(t)).accounts).toBe(1);

    await look(t, one, 'closed');
    expect(await pa().payment_account_put(t, 'stripe', two)).toMatchObject({
      accountId: two,
      state: 'open',
    });
    expect((await get(t)).accounts).toBe(2);
    expect(await pa().payment_account_find(one)).toBe(t);
    expect(await pa().payment_account_find(two)).toBe(t);
  });

  it('ACCOUNT_TAKEN for another tenant: a live account, a closed one, a replaced one, one of a closed tenant', async () => {
    const [a, b, c] = [await tenant(), await tenant(), await tenant()];
    const [one, two, ofC, ofB] = [acct(), acct(), acct(), acct()];
    const taken = async (id: string, why: string) => {
      const before = [await rowsOf(a), await rowsOf(b), await rowsOf(c)];
      expect(await failure(pa().payment_account_put(b, 'stripe', id)), why).toBe('ACCOUNT_TAKEN');
      expect([await rowsOf(a), await rowsOf(b), await rowsOf(c)], why).toEqual(before);
    };
    await pa().payment_account_put(a, 'stripe', one);
    await taken(one, 'live');
    await look(a, one, 'closed');
    await taken(one, 'closed');
    await pa().payment_account_put(a, 'stripe', two);
    await taken(one, 'replaced');
    expect(await pa().payment_account_find(one)).toBe(a);

    await pa().payment_account_put(c, 'stripe', ofC);
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [c],
    );
    await taken(ofC, 'of a closed tenant');
    expect(await pa().payment_account_find(ofC)).toBe(c);

    // B's own account closed: still none of A's.
    await pa().payment_account_put(b, 'stripe', ofB);
    await look(b, ofB, 'closed');
    await taken(one, 'B closed its own');
    await taken(two, 'B closed its own');
  });

  it('TENANT_NOT_FOUND for an unknown or closed tenant, whose account keeps its state', async () => {
    const id = acct();
    expect(await failure(pa().payment_account_put(newTenantId(), 'stripe', id))).toBe(
      'TENANT_NOT_FOUND',
    );
    const closed = await createTestTenant({ status: 'closed' });
    expect(await failure(pa().payment_account_put(closed.tenantId, 'stripe', id))).toBe(
      'TENANT_NOT_FOUND',
    );
    expect(await rowsOf(closed.tenantId)).toEqual([]);
    expect(await pa().payment_account_find(id)).toBeNull();

    // A tenant closed after it had an account: `put` changes nothing, not even on a `closed`
    // account of its own, while a late look or disconnect is still stored.
    const t = await tenant();
    await pa().payment_account_put(t, 'stripe', id);
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [t],
    );
    for (const state of ['ready', 'closed'] as const) {
      expect(await look(t, id, state)).toBe(true);
      const before = await rowsOf(t);
      for (const account of [id, acct()]) {
        expect(await failure(pa().payment_account_put(t, 'stripe', account)), state).toBe(
          'TENANT_NOT_FOUND',
        );
      }
      expect(await rowsOf(t)).toEqual(before);
    }
    expect(await pa().payment_account_find(id)).toBe(t);
  });

  it('the tables refuse a bad provider, account id or state, and nothing is claimed', async () => {
    const t = await tenant();
    for (const id of ['', 'a'.repeat(101), 'acct-1', 'acct 1', 'acct_1\n', 'acct_é', '%']) {
      expect(await failure(pa().payment_account_put(t, 'stripe', id)), JSON.stringify(id)).toBe(
        CHECK,
      );
    }
    expect(await failure(pa().payment_account_put(t, 'stripe', null as never))).toBe(NOT_NULL);
    expect(await failure(pa().payment_account_put(t, 'other' as never, acct()))).toBe(CHECK);
    expect(await failure(pa().payment_account_put(t, null as never, acct()))).toBe(NOT_NULL);
    expect(await rowsOf(t)).toEqual([]);

    const longest = `a${newId().replaceAll('-', '')}`.padEnd(100, 'Z');
    await pa().payment_account_put(t, 'stripe', longest);
    const before = await rowsOf(t);
    expect(await failure(look(t, longest, 'paid' as never))).toBe(CHECK);
    expect(await rowsOf(t)).toEqual(before);
  });

  it("set stores a state for the tenant's current account only", async () => {
    const [a, b] = [await tenant(), await tenant()];
    const [old, ofA, ofB] = [acct(), acct(), acct()];
    await pa().payment_account_put(a, 'stripe', old);
    await look(a, old, 'closed');
    await pa().payment_account_put(a, 'stripe', ofA);
    await pa().payment_account_put(b, 'stripe', ofB);
    const before = [await rowsOf(a), await rowsOf(b)];
    const { askedAt } = await get(a);
    for (const state of ['ready', 'closed'] as const) {
      // Another tenant's account, another tenant's id, a replaced account, unknown ids.
      for (const [t, id] of [
        [a, ofB],
        [b, ofA],
        [a, old],
        [a, acct()],
        [newTenantId(), ofA],
        [a, null as never],
      ] as const) {
        expect(await pa().payment_account_set(t, id, state, askedAt)).toBe(false);
      }
    }
    expect([await rowsOf(a), await rowsOf(b)]).toEqual(before);

    expect(await pa().payment_account_set(a, ofA, 'ready', askedAt)).toBe(true);
    const now = await get(a);
    expect(now).toMatchObject({ accountId: ofA, state: 'ready', checkedAt: askedAt });
    expect(await rowsOf(b)).toEqual(before[1]);
  });

  it('an older look that arrives later changes nothing; one of the same time is stored', async () => {
    const t = await tenant();
    const id = acct();
    await pa().payment_account_put(t, 'stripe', id);
    const older = (await get(t)).askedAt;
    await tick();
    const newer = (await get(t)).askedAt;
    expect(newer.getTime()).toBeGreaterThan(older.getTime());
    expect(await pa().payment_account_set(t, id, 'ready', newer)).toBe(true);
    expect(await pa().payment_account_set(t, id, 'limited', older)).toBe(false);
    expect(await get(t)).toMatchObject({ state: 'ready', checkedAt: newer });
    expect(await pa().payment_account_set(t, id, 'limited', newer)).toBe(true);
    expect(await get(t)).toMatchObject({ state: 'limited', checkedAt: newer });
  });

  it('a look right after put is never older than it, although a Date holds no microseconds', async () => {
    // Only the rows made here: another test may plant a row with any time.
    const made: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      const t = await tenant();
      const id = acct();
      made.push(id);
      await pa().payment_account_put(t, 'stripe', id);
      expect(await look(t, id, 'ready')).toBe(true);
    }
    const [raw] = await sql(
      `select count(*)::int as n from platform.payment_accounts
        where checked_at = date_trunc('milliseconds', checked_at) and account_id = any($1::text[])`,
      [made],
    );
    expect(raw?.n).toBe(made.length);
  });

  it('closed wins whatever the time, and only put opens again', async () => {
    const t = await tenant();
    const id = acct();
    await pa().payment_account_put(t, 'stripe', id);
    await tick();
    const { askedAt } = await get(t);
    expect(await pa().payment_account_set(t, id, 'ready', askedAt)).toBe(true);

    // An old time, a time to come and no time at all.
    for (const at of [
      new Date(askedAt.getTime() - HOUR),
      new Date(Date.now() + HOUR),
      null as never,
    ]) {
      expect(await pa().payment_account_set(t, id, 'closed', at)).toBe(true);
      const row = await get(t);
      expect(row.state).toBe('closed');
      expect(row.checkedAt.getTime()).toBeGreaterThanOrEqual(askedAt.getTime());
      expect(row.checkedAt.getTime()).toBeLessThanOrEqual(row.askedAt.getTime());
      await tick();
      for (const state of ['open', 'ready', 'limited'] as const) {
        expect(await look(t, id, state), state).toBe(false);
      }
      expect((await get(t)).state).toBe('closed');
      await pa().payment_account_put(t, 'stripe', id);
      expect((await get(t)).state).toBe('open');
    }

    // A look begun before the disconnect does not reach the account that was opened again.
    expect(await pa().payment_account_set(t, id, 'ready', askedAt)).toBe(false);
    expect(await look(t, id, 'ready')).toBe(true);
  });

  it('a time still to come, or none, is not stored with another state', async () => {
    const t = await tenant();
    const id = acct();
    await pa().payment_account_put(t, 'stripe', id);
    const before = await rowsOf(t);
    expect(await pa().payment_account_set(t, id, 'ready', new Date(Date.now() + HOUR))).toBe(false);
    expect(await pa().payment_account_set(t, id, 'ready', null as never)).toBe(false);
    expect(await rowsOf(t)).toEqual(before);
    expect(await look(t, id, 'ready')).toBe(true);
  });

  it('two tenants putting one account at once: one wins, the other gets ACCOUNT_TAKEN', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const id = acct();
    const [, second] = await meet(
      (c) => c.query(PUT, [a, 'stripe', id]),
      () => failure(pa().payment_account_put(b, 'stripe', id)),
    );
    expect(second).toBe('ACCOUNT_TAKEN');
    expect(await pa().payment_account_find(id)).toBe(a);
    expect((await get(a)).accountId).toBe(id);
    expect(await rowsOf(b)).toEqual([]);

    // Without a hand on the order: exactly one of the two wins, each time.
    for (let i = 0; i < 10; i += 1) {
      const [c, d, one] = [await tenant(), await tenant(), acct()];
      const outcomes = await Promise.all(
        [c, d].map((t) => failure(pa().payment_account_put(t, 'stripe', one))),
      );
      expect(outcomes.slice().sort()).toEqual(['ACCOUNT_TAKEN', 'resolved']);
      const [winner, loser] = outcomes[0] === 'resolved' ? [c, d] : [d, c];
      expect(await pa().payment_account_find(one)).toBe(winner);
      expect(await rowsOf(loser)).toEqual([]);
    }
  });

  it('one tenant putting two accounts at once: one account in the row, both answers equal', async () => {
    const t = await tenant();
    const [one, two] = [acct(), acct()];
    const [first, second] = await meet(
      (c) => c.query(PUT, [t, 'stripe', one]),
      () => pa().payment_account_put(t, 'stripe', two),
    );
    expect(second).toEqual({
      provider: 'stripe',
      accountId: one,
      state: 'open',
      checkedAt: first[0]?.checked_at,
      updatedAt: first[0]?.updated_at,
    });
    expect((await ownedBy(t)).sort()).toEqual([one, two].sort());

    // From a closed row, and without a hand on the order.
    for (let i = 0; i < 10; i += 1) {
      const current = await get(t);
      await pa().payment_account_set(t, current.accountId, 'closed', current.askedAt);
      const ids = [acct(), acct()];
      const [x, y] = await Promise.all(ids.map((id) => pa().payment_account_put(t, 'stripe', id)));
      expect(x).toEqual(y);
      expect(ids).toContain(x?.accountId);
      expect((await get(t)).accountId).toBe(x?.accountId);
    }
  });

  it('a disconnect that meets a put: the put waits, then binds the new account', async () => {
    const t = await tenant();
    const [one, two] = [acct(), acct()];
    await pa().payment_account_put(t, 'stripe', one);
    const { askedAt } = await get(t);
    const [, put] = await meet(
      (c) =>
        c.query('select platform_api.payment_account_set($1::uuid, $2, $3, $4::timestamptz)', [
          t,
          one,
          'closed',
          askedAt,
        ]),
      () => pa().payment_account_put(t, 'stripe', two),
    );
    expect(put).toMatchObject({ accountId: two, state: 'open' });
    // The disconnect of the account that was replaced does not close the new one.
    expect(await pa().payment_account_set(t, one, 'closed', askedAt)).toBe(false);
    expect(await get(t)).toMatchObject({ accountId: two, state: 'open' });
  });

  it('a look that meets a disconnect: closed stays, whichever of the two comes first', async () => {
    const SET = 'select platform_api.payment_account_set($1::uuid, $2, $3, $4::timestamptz)';
    for (const [first, second, stored] of [
      ['closed', 'ready', false],
      ['ready', 'closed', true],
    ] as const) {
      const t = await tenant();
      const id = acct();
      await pa().payment_account_put(t, 'stripe', id);
      const { askedAt } = await get(t);
      const [, answer] = await meet(
        (c) => c.query(SET, [t, id, first, askedAt]),
        () => pa().payment_account_set(t, id, second, askedAt),
      );
      expect(answer, `${first}, then ${second}`).toBe(stored);
      expect((await get(t)).state).toBe('closed');
    }
  });
});

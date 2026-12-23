// Migration platform/4312 (step TAB2S02a): `platform.revenue_entries`, what each company paid, and
// its three functions. `revenue_put` refuses a call with one malformed row as a whole, writes each
// row once, and finds the company and the person of a row itself (rules M14 of TAB2): from the
// subscription and the oldest signup, or for a refund or dispute from a stored row of its invoice.
// A company deleted while a call waits for its row leaves no id behind; the same race against the
// real `deleteTenant` is in packages/server-admin/test/export-delete/export-delete.test.ts.
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, Row, SqlRunner } from '../src/contract.ts';
import type { RevenueRowInput } from '../src/index.ts';
import { platformApi } from '../src/index.ts';
import { revenueEntries } from '../src/schema/platform.ts';
import { createTestTenant, pollUntil, newTenantId as uuid, withConn } from '../src/testing.ts';

const DENIED = '42501';
const RUN = uuid().replaceAll('-', '').slice(-12);
let count = 0;
/** An id of the Stripe kind, of this run alone. */
const sid = (kind: string): string => `${kind}_${RUN}_${++count}`;

const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator'): Promise<Row[]> =>
  withConn(role, 'platform', (c) => c.query(text, params));
const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string }) => String(e.code),
  );
const client = () => platformApi('client');
const admin = () => platformApi('admin');

const PAID = '2026-01-10T08:30:00.000Z';
const FROM = '2026-01-10T08:30:00.000Z';
const TO = '2026-02-10T08:30:00.000Z';

interface Company {
  tenantId: string;
  subscription: string;
}

/** A tenant with its organization and a Stripe subscription; no signup. */
async function company(): Promise<Company> {
  const { tenantId, subdomain } = await createTestTenant();
  const subscription = sid('sub');
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      'insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $2, now())',
      [tenantId, subdomain],
    );
    await c.query(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1::uuid, 'testing', $2::uuid, $3, 'active')`,
      [uuid(), tenantId, subscription],
    );
  });
  return { tenantId, subscription };
}

async function signup(tenantId: string | null, userId: string | null, at: string): Promise<void> {
  await sql(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, created_at)
     values ($1::uuid, 'r@example.test', $2::uuid, 'Revenue', $3, 'testing', 1, 'provisioned',
             $4::uuid, $5::timestamptz)`,
    [uuid(), userId, `rev-${uuid()}`, tenantId, at],
  );
}

/** Removes a tenant's rows in the order of `deleteTenant`; the caller ends the transaction. */
async function removeTenant(c: SqlRunner, tenantId: string): Promise<void> {
  await c.query('delete from platform.signups where tenant_id = $1::uuid', [tenantId]);
  await c.query('delete from auth.subscription where reference_id = $1::uuid', [tenantId]);
  await c.query('delete from auth.organization where id = $1::uuid', [tenantId]);
  await c.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [tenantId]);
  await c.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
  await c.query('update platform.revenue_entries set tenant_id = null where tenant_id = $1::uuid', [
    tenantId,
  ]);
}

const paid = (
  subscription: string,
  invoice: string,
  more: Partial<RevenueRowInput> = {},
): RevenueRowInput => ({
  source: 'invoice',
  sourceId: invoice,
  line: 'il_1',
  invoice,
  subscription,
  amountMinor: 4900,
  currency: 'EUR',
  paidAt: PAID,
  periodFrom: FROM,
  periodTo: TO,
  ...more,
});
const refund = (
  subscription: string,
  invoice: string,
  more: Partial<RevenueRowInput> = {},
): RevenueRowInput =>
  paid(subscription, invoice, {
    source: 'refund',
    sourceId: sid('re'),
    amountMinor: -4900,
    ...more,
  });

/** The stored rows of the given source ids, by key. */
const stored = (...sourceIds: string[]): Promise<Row[]> =>
  sql(
    `select source, source_id, line, tenant_id::text, user_id::text, signed_up_at, amount_minor::int,
            currency, paid_at
       from platform.revenue_entries where source_id = any($1::text[])
      order by source, source_id, line`,
    [sourceIds],
  );

/** A row as the function takes it, in snake case; `patch` breaks it (undefined: key left out). */
const raw = (r: RevenueRowInput, patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: r.source,
  source_id: r.sourceId,
  line: r.line,
  invoice: r.invoice,
  subscription: r.subscription,
  amount_minor: r.amountMinor,
  currency: r.currency,
  paid_at: r.paidAt,
  period_from: r.periodFrom,
  period_to: r.periodTo,
  ...patch,
});
const PUT = 'select * from platform_api.revenue_put($1::text::jsonb)';
/** `P0001 INVALID_BATCH`, or `accepted`: `json` sent as it is, as erp_client. */
const putRaw = (json: string): Promise<string> =>
  sql(PUT, [json], 'client').then(
    () => 'accepted',
    (e: { code?: string; message?: string }) => `${e.code} ${e.message}`,
  );

/** Waits until some backend waits for a lock the backend `pid` holds. */
const blocks = (c: SqlRunner, pid: unknown): Promise<unknown> =>
  pollUntil(async () => {
    const [row] = await c.query(
      `select exists (select 1 from pg_stat_activity a
                       where $1::int = any(pg_blocking_pids(a.pid))) as waits`,
      [pid],
    );
    return row?.waits === true;
  });

let a: Company;
const userA = uuid();
const SIGNED_UP = '2026-01-02T03:04:05.000Z';
beforeAll(async () => {
  a = await company();
  await signup(a.tenantId, userA, SIGNED_UP);
});

describe('revenue_put: a malformed row refuses the whole call', () => {
  const ahead = (hours: number): string => new Date(Date.now() + hours * 3_600_000).toISOString();
  const KEYS = Object.keys(raw(paid('sub', 'in')));
  const broken: [string, Record<string, unknown>][] = [
    ...KEYS.map((k): [string, Record<string, unknown>] => [`${k} missing`, { [k]: undefined }]),
    ...KEYS.map((k): [string, Record<string, unknown>] => [`${k} null`, { [k]: null }]),
    ['an extra key', { tenant_id: uuid() }],
    ['an extra key in place of one of the ten', { line: undefined, tenant_id: uuid() }],
    ['an unknown source', { source: 'credit' }],
    ['a source in capitals', { source: 'INVOICE' }],
    ['an empty source id', { source_id: '', invoice: '' }],
    ['an empty line', { line: '' }],
    ['a line of 256 characters', { line: 'x'.repeat(256) }],
    ['an empty subscription', { subscription: '' }],
    ['a subscription of 256 characters', { subscription: 'x'.repeat(256) }],
    ['a line that is a number', { line: 1 }],
    ['an invoice row of another invoice', { invoice: 'in_other' }],
    ['an amount of 0', { amount_minor: 0 }],
    ['an amount with a fraction', { amount_minor: 1.5 }],
    ['an amount as text', { amount_minor: '4900' }],
    ['an amount beyond what a number holds', { amount_minor: 2 ** 53 }],
    ['an amount far below that', { amount_minor: -1e30 }],
    ['a currency in small letters', { currency: 'eur' }],
    ['a currency of four letters', { currency: 'EURO' }],
    ['a time without a zone', { paid_at: '2026-01-10T08:30:00' }],
    ['a time in words', { paid_at: 'now' }],
    ['a time without end', { period_to: 'infinity' }],
    [
      'the 30th of February',
      { period_from: '2026-01-10T08:30:00Z', period_to: '2026-02-30T00:00:00Z' },
    ],
    ['an hour 25', { paid_at: '2026-01-10T25:00:00Z' }],
    ['a zone that does not exist', { paid_at: '2026-01-10T08:30:00+99:00' }],
    ['a period that ends before it begins', { period_to: '2026-01-10T08:29:59.999Z' }],
    ['a payment more than a day ahead', { paid_at: ahead(25) }],
  ];

  it('each malformed row alone among good ones writes nothing', async () => {
    const invoice = sid('in');
    for (const [what, patch] of broken) {
      const batch = [
        raw(paid(a.subscription, invoice)),
        raw(paid(a.subscription, invoice, { line: 'il_2' }), patch),
        raw(paid(a.subscription, invoice, { line: 'il_3' })),
      ];
      expect(await putRaw(JSON.stringify(batch)), what).toBe('P0001 INVALID_BATCH');
    }
    expect(await stored(invoice)).toEqual([]);
    // The same three rows unbroken are taken, so nothing but the patch was at fault.
    const good = ['il_1', 'il_2', 'il_3'].map((line) =>
      raw(paid(a.subscription, invoice, { line })),
    );
    expect(await putRaw(JSON.stringify(good))).toBe('accepted');
    expect(await stored(invoice)).toHaveLength(3);
  });

  it('an item that is no object, and a batch that is no array', async () => {
    const invoice = sid('in');
    const good = JSON.stringify(raw(paid(a.subscription, invoice)));
    for (const item of ['null', '1', '"x"', '[]', '{}']) {
      expect(await putRaw(`[${good},${item}]`), item).toBe('P0001 INVALID_BATCH');
    }
    for (const batch of ['null', '{}', '"x"', '1', good]) {
      expect(await putRaw(batch), batch).toBe('P0001 INVALID_BATCH');
    }
    expect(
      await sql(`select 1 from platform_api.revenue_put(null)`, [], 'client').catch(
        (e: { message?: string }) => e.message,
      ),
    ).toBe('INVALID_BATCH');
    expect(await stored(invoice)).toEqual([]);
    expect(await client().revenue_put([])).toEqual({ added: 0, unknown: 0 });
  });

  it('takes 500 rows and refuses 501 with nothing written', async () => {
    const invoice = sid('in');
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => paid(a.subscription, invoice, { line: `il_${i}` }));
    await expect(client().revenue_put(many(501))).rejects.toMatchObject({ code: 'INVALID_BATCH' });
    expect(await stored(invoice)).toEqual([]);
    expect(await client().revenue_put(many(500))).toEqual({ added: 500, unknown: 0 });
    expect(await stored(invoice)).toHaveLength(500);
  });

  it('takes the edges: a payment less than a day ahead, a period of no length, a zone, 255 characters', async () => {
    const invoice = sid('in');
    const rows = [
      paid(a.subscription, invoice, { paidAt: ahead(23) }),
      paid(a.subscription, invoice, { line: 'x'.repeat(255), periodTo: FROM }),
      paid(a.subscription, invoice, {
        line: 'zone',
        paidAt: '2026-01-10T10:30:00+02:00',
        amountMinor: -Number.MAX_SAFE_INTEGER,
      }),
    ];
    expect(await client().revenue_put(rows)).toEqual({ added: 3, unknown: 0 });
    const entries = await admin().revenue_of([], [a.tenantId]);
    const low = entries.find((e) => e.amountMinor === -Number.MAX_SAFE_INTEGER);
    expect(low?.paidAt).toBe(PAID);
  });
});

describe('revenue_put: a row is written once', () => {
  it('a repeated row adds nothing, a changed one changes nothing', async () => {
    const row = paid(a.subscription, sid('in'));
    expect(await client().revenue_put([row, { ...row, amountMinor: 1 }])).toEqual({
      added: 1,
      unknown: 0,
    });
    const before = await stored(row.sourceId);
    expect(before).toMatchObject([{ amount_minor: 4900, currency: 'EUR' }]);
    expect(await client().revenue_put([row])).toEqual({ added: 0, unknown: 0 });
    // Another company's subscription moves the stored row nowhere either.
    const other = await company();
    const changed = {
      ...row,
      subscription: other.subscription,
      amountMinor: 1,
      currency: 'USD',
      paidAt: TO,
    };
    expect(await client().revenue_put([changed])).toEqual({ added: 0, unknown: 0 });
    expect(await stored(row.sourceId)).toEqual(before);
  });

  it('calls at the same moment with the same rows in other orders add each row once', async () => {
    const invoice = sid('in');
    const rows = Array.from({ length: 60 }, (_, i) =>
      paid(a.subscription, invoice, { line: `il_${i}` }),
    );
    const orders = [rows, [...rows].reverse(), rows.slice(30).concat(rows.slice(0, 30))];
    const answers = await Promise.all(orders.map((r) => client().revenue_put(r)));
    expect(answers.reduce((n, x) => n + x.added, 0)).toBe(60);
    expect(await stored(invoice)).toHaveLength(60);
  });
});

describe('revenue_put: who a row belongs to', () => {
  const ofA = () => ({ tenant_id: a.tenantId, user_id: userA, signed_up_at: new Date(SIGNED_UP) });
  const NOBODY = { tenant_id: null, user_id: null, signed_up_at: null };

  it('a refund before and after its invoice’s row, and on a line that has no row', async () => {
    const invoice = sid('in');
    const first = refund(a.subscription, invoice);
    expect(await client().revenue_put([first])).toEqual({ added: 1, unknown: 0 });
    expect(await stored(first.sourceId)).toMatchObject([ofA()]);
    expect(await client().revenue_put([paid(a.subscription, invoice)])).toMatchObject({ added: 1 });
    // After it, the stored row of the invoice decides, whatever subscription is sent.
    const later = (['refund', 'refund_failed', 'dispute', 'dispute_won'] as const).map((source) =>
      refund(sid('sub'), invoice, { source, line: 'il_without_a_row' }),
    );
    expect(await client().revenue_put(later)).toEqual({ added: 4, unknown: 0 });
    const rows = await stored(...later.map((r) => r.sourceId));
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row).toMatchObject({ ...ofA(), line: 'il_without_a_row' });
  });

  it('in one call the refund finds the invoice’s row, whatever their order', async () => {
    const invoice = sid('in');
    const back = refund(sid('sub'), invoice);
    expect(await client().revenue_put([back, paid(a.subscription, invoice)])).toEqual({
      added: 2,
      unknown: 0,
    });
    expect(await stored(back.sourceId)).toMatchObject([ofA()]);
  });

  it('a refund never takes the person of another refund, only of an invoice row', async () => {
    const invoice = sid('in');
    // A refund whose own id is the invoice id that the next one names.
    await client().revenue_put([refund(a.subscription, sid('in'), { sourceId: invoice })]);
    const back = refund(sid('sub'), invoice);
    expect(await client().revenue_put([back])).toEqual({ added: 0, unknown: 1 });
    expect(await stored(back.sourceId)).toEqual([]);
  });

  it('an unknown subscription is counted and not written, its neighbours are', async () => {
    const [mine, theirs] = [paid(a.subscription, sid('in')), paid(sid('sub'), sid('in'))];
    const back = refund(theirs.subscription, theirs.invoice);
    expect(await client().revenue_put([theirs, mine, back])).toEqual({ added: 1, unknown: 2 });
    expect(await stored(mine.sourceId, theirs.sourceId, back.sourceId)).toMatchObject([
      { source_id: mine.sourceId },
    ]);
  });

  it('of two signups of one tenant the oldest counts, also when it has no user', async () => {
    const two = await company();
    const [younger, older] = [uuid(), uuid()];
    await signup(two.tenantId, younger, '2026-01-05T00:00:00Z');
    await signup(two.tenantId, older, '2026-01-04T00:00:00Z');
    const row = paid(two.subscription, sid('in'));
    await client().revenue_put([row]);
    expect(await stored(row.sourceId)).toMatchObject([
      { user_id: older, signed_up_at: new Date('2026-01-04T00:00:00Z') },
    ]);
    await signup(two.tenantId, null, '2026-01-03T00:00:00Z');
    const next = paid(two.subscription, sid('in'));
    await client().revenue_put([next]);
    expect(await stored(next.sourceId)).toMatchObject([
      { tenant_id: two.tenantId, user_id: null, signed_up_at: new Date('2026-01-03T00:00:00Z') },
    ]);
  });

  it('a tenant without a signup (made by staff) has a row without a person', async () => {
    const bare = await company();
    const row = paid(bare.subscription, sid('in'));
    expect(await client().revenue_put([row])).toEqual({ added: 1, unknown: 0 });
    expect(await stored(row.sourceId)).toMatchObject([{ ...NOBODY, tenant_id: bare.tenantId }]);
  });

  it('a tenant that goes away while the call waits for its lock: the refund keeps the person, the invoice is unknown', async () => {
    const gone = await company();
    const user = uuid();
    await signup(gone.tenantId, user, SIGNED_UP);
    const old = paid(gone.subscription, sid('in'));
    await client().revenue_put([old]);
    const back = refund(gone.subscription, old.invoice);
    const next = paid(gone.subscription, sid('in'));
    const lost = refund(gone.subscription, sid('in'));

    const answers = await withConn('migrator', 'platform', async (deleter) => {
      const [me] = await deleter.query('select pg_backend_pid() as pid');
      await deleter.query('begin');
      let running: Promise<{ added: number; unknown: number }[]>;
      try {
        await removeTenant(deleter, gone.tenantId);
        running = Promise.all([[back], [next], [lost]].map((r) => client().revenue_put(r)));
        // Reported by the `await` below; without this a refusal before it would be unhandled.
        running.catch(() => {});
        await blocks(deleter, me?.pid);
      } finally {
        await deleter.query('commit');
      }
      return running;
    });
    expect(answers).toEqual([
      { added: 1, unknown: 0 },
      { added: 0, unknown: 1 },
      { added: 0, unknown: 1 },
    ]);
    const kept = { tenant_id: null, user_id: user, signed_up_at: new Date(SIGNED_UP) };
    const rows = await stored(old.sourceId, back.sourceId, next.sourceId, lost.sourceId);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject(kept);
  });
});

describe('revenue_of and revenue_workspaces_of', () => {
  it('answer the entries of the persons and of the companies, each once, and nothing of others', async () => {
    const [one, two, three] = [await company(), await company(), await company()];
    const [u1, u3] = [uuid(), uuid()];
    await signup(one.tenantId, u1, '2026-01-01T00:00:00Z');
    await signup(three.tenantId, u3, '2026-01-01T00:00:00Z');
    const r1 = paid(one.subscription, sid('in'), {
      amountMinor: 1,
      paidAt: '2026-01-12T00:00:00Z',
    });
    const r2 = paid(two.subscription, sid('in'), {
      amountMinor: 2,
      paidAt: '2026-01-11T00:00:00Z',
    });
    const r3 = paid(three.subscription, sid('in'), { amountMinor: 3 });
    await client().revenue_put([r1, r2, r3]);
    const amounts = async (users: string[], tenants: string[]) =>
      (await admin().revenue_of(users, tenants)).map((e) => e.amountMinor);
    expect(await amounts([u1], [])).toEqual([1]);
    expect(await amounts([], [two.tenantId])).toEqual([2]);
    // `one` is asked for by its person and by its company: once. The older payment comes first.
    expect(await amounts([u1, uuid()], [one.tenantId, two.tenantId])).toEqual([2, 1]);
    expect(await amounts([], [])).toEqual([]);
    // Ids of the other kind find nothing.
    expect(await amounts([one.tenantId], [u1])).toEqual([]);
    expect(await admin().revenue_of([u1], [])).toEqual([
      {
        source: 'invoice',
        tenantId: one.tenantId,
        userId: u1,
        signedUpAt: '2026-01-01T00:00:00.000Z',
        amountMinor: 1,
        currency: 'EUR',
        paidAt: '2026-01-12T00:00:00.000Z',
        periodFrom: FROM,
        periodTo: TO,
      },
    ]);
  });

  it('names a workspace of a live company, of a deleted one that paid, and no signup without a tenant', async () => {
    const [live, gone] = [await company(), await company()];
    const user = uuid();
    await signup(live.tenantId, user, '2026-01-02T00:00:00Z');
    await signup(gone.tenantId, user, '2026-01-01T00:00:00Z');
    await signup(null, user, '2026-01-03T00:00:00Z');
    await signup(live.tenantId, null, '2026-01-04T00:00:00Z');
    // Two entries of each: every workspace is still named once.
    await client().revenue_put(
      [live, gone].flatMap(({ subscription }) => {
        const invoice = sid('in');
        return [paid(subscription, invoice), paid(subscription, invoice, { line: 'il_2' })];
      }),
    );
    const want = [
      { userId: user, signedUpAt: '2026-01-01T00:00:00.000Z' },
      { userId: user, signedUpAt: '2026-01-02T00:00:00.000Z' },
    ];
    expect(await admin().revenue_workspaces_of([user])).toEqual(want);
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await removeTenant(c, gone.tenantId);
      await c.query('commit');
    });
    expect(await admin().revenue_workspaces_of([user])).toEqual(want);
    expect(await admin().revenue_workspaces_of([uuid()])).toEqual([]);
  });

  it('take 500 ids of each and refuse 501', async () => {
    const ids = Array.from({ length: 501 }, () => uuid());
    const some = ids.slice(1);
    expect(await admin().revenue_of(some, some)).toEqual([]);
    expect(await admin().revenue_workspaces_of(some)).toEqual([]);
    // One after the other: a call that is refused while another is awaited is an unhandled rejection.
    for (const call of [
      () => admin().revenue_of(ids, []),
      () => admin().revenue_of([], ids),
      () => admin().revenue_workspaces_of(ids),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: 'INVALID_BATCH' });
    }
  });
});

describe('the rights of 4312', () => {
  it('erp_client is refused on the table and on the two readers', async () => {
    for (const text of [
      'select 1 from platform.revenue_entries',
      `insert into platform.revenue_entries (source) values ('invoice')`,
      'update platform.revenue_entries set tenant_id = null',
      'delete from platform.revenue_entries',
      `select * from platform_api.revenue_of('{}'::uuid[], '{}'::uuid[])`,
      `select * from platform_api.revenue_workspaces_of('{}'::uuid[])`,
    ]) {
      expect(await codeOf(sql(text, [], 'client')), text).toBe(DENIED);
    }
  });

  it('erp_admin reads the table and empties the two ids, and changes, adds and removes nothing else', async () => {
    const row = paid(a.subscription, sid('in'));
    // The admin role may store rows too (the job that reads Stripe again).
    expect(await admin().revenue_put([row])).toEqual({ added: 1, unknown: 0 });
    const where = `where source_id = '${row.sourceId}'`;
    for (const column of getTableConfig(revenueEntries).columns.map((c) => c.name)) {
      const text = `update platform.revenue_entries set ${column} = ${column} ${where}`;
      const allowed = column === 'tenant_id' || column === 'user_id';
      expect(await codeOf(sql(text, [], 'admin')), text).toBe(allowed ? 'accepted' : DENIED);
    }
    for (const text of [
      `update platform.revenue_entries set amount_minor = 1 ${where}`,
      `delete from platform.revenue_entries ${where}`,
      'truncate platform.revenue_entries',
      `insert into platform.revenue_entries select * from platform.revenue_entries ${where}`,
    ]) {
      expect(await codeOf(sql(text, [], 'admin')), text).toBe(DENIED);
    }
    await sql(
      `update platform.revenue_entries set tenant_id = null, user_id = null ${where}`,
      [],
      'admin',
    );
    expect(
      await sql(
        `select amount_minor::int, user_id from platform.revenue_entries ${where}`,
        [],
        'admin',
      ),
    ).toEqual([{ amount_minor: 4900, user_id: null }]);
  });

  it('the functions are security definer with pg_temp last, and PUBLIC may run none', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              has_function_privilege('public', p.oid, 'EXECUTE') as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'revenue%' order by 1`,
    );
    const want = (name: string, client: boolean, volatile: string) => ({
      name,
      definer: true,
      volatile,
      config: 'search_path=pg_catalog,platform,pg_temp',
      client,
      admin: true,
      public: false,
    });
    expect(rows).toEqual([
      want('revenue_of', false, 's'),
      want('revenue_put', true, 'v'),
      want('revenue_workspaces_of', false, 's'),
    ]);
  });
});

describe('the Drizzle definition', () => {
  it('equals the catalog: columns, key, checks, indexes, and no foreign key', async () => {
    // The definition is made into a temporary table, so PostgreSQL prints both the same way.
    const t = getTableConfig(revenueEntries);
    const dialect = new PgDialect();
    const text = (part: Parameters<PgDialect['sqlToQuery']>[0]): string =>
      dialect.sqlToQuery(part).sql.replaceAll('"platform"."revenue_entries".', '');
    const parts = [
      ...t.columns.map((c) => `"${c.name}" ${c.getSQLType()}${c.notNull ? ' not null' : ''}`),
      ...t.primaryKeys.map((k) => `primary key (${k.columns.map((c) => c.name).join(', ')})`),
      ...t.checks.map((c) => `constraint "${c.name}" check (${text(c.value)})`),
    ];
    const describeTable = async (c: SqlRunner, table: string) => ({
      columns: await c.query(
        `select attname::text as name, format_type(atttypid, atttypmod) as type, attnotnull, atthasdef
           from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped
          order by attnum`,
        [table],
      ),
      constraints: await c.query(
        `select contype::text as type, conname::text as name, pg_get_constraintdef(oid) as def
           from pg_constraint where conrelid = $1::regclass order by 1, 2`,
        [table],
      ),
      indexes: await c.query(
        `select x.relname::text as name, i.indisunique as unique, pg_get_expr(i.indpred, i.indrelid) as pred,
                (select string_agg(a.attname::text, ',' order by k.pos)
                   from unnest(i.indkey::int2[]) with ordinality k(num, pos)
                   join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.num) as columns
           from pg_index i join pg_class x on x.oid = i.indexrelid
          where i.indrelid = $1::regclass order by 1`,
        [table],
      ),
    });
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `create temporary table revenue_entries (${parts.join(', ')}) on commit drop`,
        );
        for (const { config } of t.indexes) {
          const columns = config.columns.map((x) => (x as { name: string }).name).join(', ');
          const where = config.where ? ` where ${text(config.where)}` : '';
          await c.query(
            `create ${config.unique ? 'unique ' : ''}index "${config.name}" on pg_temp.revenue_entries (${columns})${where}`,
          );
        }
        const real = await describeTable(c, 'platform.revenue_entries');
        expect(await describeTable(c, 'pg_temp.revenue_entries')).toEqual(real);
        expect(real.columns).toHaveLength(11);
        expect(real.constraints.map((x) => x.type)).toEqual(['c', 'c', 'c', 'c', 'c', 'c', 'p']);
        expect(real.indexes).toHaveLength(4);
      } finally {
        await c.query('rollback');
      }
    });
  });
});

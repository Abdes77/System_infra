// The five tables of notifications (part 7, migrations 0700 to 0702) as the client role sees
// them: a row each accepts, each check refuses, the dedupe and endpoint keys, the index names.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const NAMES = [
  'notifications',
  'notification_prefs',
  'notification_defaults',
  'notification_users',
  'push_subscriptions',
];
const tenant = newTenantId();
afterAll(() => purgeTenant(tenant));

/** Runs `fn` as the client role with the tenant set, in a transaction that is rolled back. */
async function asClient<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (const { target } of tenantDatabases()) {
    out.push(
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const r = await fn(c);
        await c.query('rollback');
        return r;
      }),
    );
  }
  return out;
}

/** The SQLSTATE an insert fails with, or 'accepted'; the transaction stays usable. */
async function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  await c.query('savepoint attempt');
  try {
    const { text, params } = insertSql(table, row);
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

const base = (table: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row ?? {}),
  ...over,
});

describe('the tables of notifications', () => {
  it.each(NAMES)('%s takes the row of its factory', async (name) => {
    for (const code of await asClient((c) => tryInsert(c, name, base(name)))) {
      expect(code).toBe('accepted');
    }
    for (const n of await asClient(async (c) => {
      await tryInsert(c, name, base(name));
      return (await c.query(`select count(*)::int as n from ${tbl(name)}`))[0]?.n;
    })) {
      expect(n).toBe(1);
    }
  });

  it('refuses a row of another tenant', async () => {
    const code = await asClient((c) =>
      tryInsert(c, 'notifications', base('notifications', { tenant_id: newTenantId() })),
    );
    expect(code).toEqual(code.map(() => DENIED));
  });

  const refused: [string, string, JsonObject][] = [
    ['a 61-character kind', 'notifications', { kind: 'k'.repeat(61) }],
    ['a 201-character dedupe key', 'notifications', { dedupe_key: 'd'.repeat(201) }],
    ['a subject over 2,000 bytes', 'notifications', { subject: { a: 'x'.repeat(2000) } }],
    ['an unknown email_state', 'notifications', { email_state: 'later' }],
    ['an unknown push_state', 'notifications', { push_state: 'sending' }],
    ['email weekly in prefs', 'notification_prefs', { email: 'weekly' }],
    ['email weekly in defaults', 'notification_defaults', { email: 'weekly' }],
    ['digest_hour 24', 'notification_users', { digest_hour: 24 }],
    ['digest_hour -1', 'notification_users', { digest_hour: -1 }],
    [
      'an endpoint over 2,000 characters',
      'push_subscriptions',
      { endpoint: `https://fcm.googleapis.com/${'e'.repeat(2000)}` },
    ],
    ['a user agent over 300 characters', 'push_subscriptions', { user_agent: 'u'.repeat(301) }],
  ];
  it.each(refused)('refuses %s', async (_label, table, over) => {
    const codes = await asClient((c) => tryInsert(c, table, base(table, over)));
    expect(codes).toEqual(codes.map(() => CHECK_VIOLATION));
  });

  it('accepts the limits themselves', async () => {
    const rows: [string, JsonObject][] = [
      ['notifications', { kind: 'k'.repeat(60), dedupe_key: 'd'.repeat(200) }],
      ['notification_prefs', { email: 'digest' }],
      ['notification_users', { digest_hour: 23 }],
      ['notification_users', { digest_hour: 0 }],
    ];
    for (const [table, over] of rows) {
      const codes = await asClient((c) => tryInsert(c, table, base(table, over)));
      expect(codes).toEqual(codes.map(() => 'accepted'));
    }
  });

  it('keeps one dedupe key per user, any number of null keys', async () => {
    const user = newId();
    const out = await asClient(async (c) => {
      const row = (over: JsonObject) => base('notifications', { user_id: user, ...over });
      return [
        await tryInsert(c, 'notifications', row({ dedupe_key: 'same' })),
        await tryInsert(c, 'notifications', row({ dedupe_key: 'same' })),
        await tryInsert(c, 'notifications', row({ dedupe_key: 'same', user_id: newId() })),
        await tryInsert(c, 'notifications', row({ dedupe_key: null })),
        await tryInsert(c, 'notifications', row({ dedupe_key: null })),
        await tryInsert(c, 'notifications', row({})),
      ];
    });
    for (const codes of out) {
      expect(codes).toEqual([
        'accepted',
        UNIQUE_VIOLATION,
        'accepted',
        'accepted',
        'accepted',
        'accepted',
      ]);
    }
  });

  it('keeps one subscription per endpoint hash', async () => {
    const first = base('push_subscriptions');
    const out = await asClient(async (c) => [
      await tryInsert(c, 'push_subscriptions', first),
      await tryInsert(c, 'push_subscriptions', {
        ...base('push_subscriptions'),
        endpoint_hash: first.endpoint_hash as string,
      }),
      await tryInsert(c, 'push_subscriptions', base('push_subscriptions')),
    ]);
    for (const codes of out) expect(codes).toEqual(['accepted', UNIQUE_VIOLATION, 'accepted']);
  });

  it('has the five indexes of notifications', async () => {
    for (const { target } of tenantDatabases()) {
      const rows = await withConn('client', target, (c) =>
        c.query<{ indexname: string }>(
          `select indexname::text as indexname from pg_indexes
            where schemaname = 'tenant' and tablename = 'notifications'`,
        ),
      );
      expect(rows.map((r) => r.indexname)).toEqual(
        expect.arrayContaining([
          'notifications_inbox_idx',
          'notifications_unread_idx',
          'notifications_dedupe_idx',
          'notifications_digest_idx',
          'notifications_age_idx',
        ]),
      );
    }
  });
});

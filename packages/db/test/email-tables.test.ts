// The tenant part of tenant mail (T09CS02, design part 9, 3.3): `tenant.email_settings`,
// `email_senders`, `email_messages` and `email_suppressions`, written as erp_client inside a
// tenant context. Each check refuses a bad value; the unique indexes hold per tenant; a row of
// one tenant is invisible in another's context.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};

describe('the checks of the tenant email tables', () => {
  const bad: [string, string, JsonObject][] = [
    ['email_settings', 'a reply_to over 254 characters', { reply_to: 'a'.repeat(255) }],
    ['email_settings', 'an alert_email over 254 characters', { alert_email: 'a'.repeat(255) }],
    ['email_senders', 'a local_part with an upper-case letter', { local_part: 'Info' }],
    ['email_senders', 'a local_part that starts with a dot', { local_part: '.info' }],
    ['email_senders', 'an empty local_part', { local_part: '' }],
    ['email_senders', 'a display_name of 81 characters', { display_name: 'x'.repeat(81) }],
    ['email_senders', 'an empty display_name', { display_name: '' }],
    [
      'email_messages',
      'an idempotency_key over 200 characters',
      { idempotency_key: 'k'.repeat(201) },
    ],
    ['email_messages', 'a kind with an upper-case letter', { kind: 'Invoice' }],
    ['email_messages', 'a kind that starts with a digit', { kind: '1invoice' }],
    ['email_messages', 'a kind over 40 characters', { kind: 'k'.repeat(41) }],
    ['email_messages', 'an unknown audience', { audience: 'staff' }],
    ['email_messages', 'an unknown via', { via: 'smtp' }],
    ['email_messages', 'an unknown status', { status: 'queued' }],
    ['email_messages', 'a ref_kind over 40 characters', { ref_kind: 'r'.repeat(41) }],
    ['email_messages', 'a ref_id over 100 characters', { ref_id: 'r'.repeat(101) }],
    ['email_suppressions', 'an unknown reason', { reason: 'unsubscribe' }],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const code23 = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(code23, id).toBe(CHECK);
    }
  });

  it('accept the longest valid values', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => [
        await code(
          c,
          'email_settings',
          rowOf('email_settings', tenant, { reply_to: 'a'.repeat(254) }),
        ),
        await code(
          c,
          'email_senders',
          rowOf('email_senders', tenant, { display_name: 'x'.repeat(80) }),
        ),
        await code(
          c,
          'email_messages',
          rowOf('email_messages', tenant, {
            idempotency_key: 'k'.repeat(200),
            kind: 'notification.digest',
            audience: 'external',
            via: 'own',
            ref_kind: 'r'.repeat(40),
            ref_id: 'r'.repeat(100),
            status: 'invalid',
          }),
        ),
        await code(
          c,
          'email_suppressions',
          rowOf('email_suppressions', tenant, { reason: 'bounce' }),
        ),
      ]);
      expect(done, id).toEqual([1, 1, 1, 1]);
    }
  });
});

describe('the unique indexes of the tenant email tables', () => {
  it('refuse a second default sender of one tenant, not of another; a non-default repeats', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const first = (t: string) => rowOf('email_senders', t, { is_default: true });
      const codes = await inTenant('client', target, null, async (c) => {
        const set = async (t: string) =>
          c.query(`select set_config('app.tenant_id', $1, true)`, [t]);
        await set(a);
        const one = await code(c, 'email_senders', first(a));
        const two = await code(c, 'email_senders', {
          ...first(a),
          local_part: 'sales',
        });
        const plain = await code(c, 'email_senders', {
          ...rowOf('email_senders', a),
          local_part: 'plain',
        });
        await set(b);
        const other = await code(c, 'email_senders', first(b));
        return [one, two, plain, other];
      });
      expect(codes, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });

  it('refuse a second sender with the same address of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const codes = await inTenant('client', target, a, async (c) => [
        await code(c, 'email_senders', rowOf('email_senders', a)),
        await code(c, 'email_senders', rowOf('email_senders', a)),
        await code(c, 'email_senders', rowOf('email_senders', a, { domain: 'other.example.test' })),
      ]);
      expect(codes, id).toEqual([1, UNIQUE, 1]);
      const other = await inTenant('client', target, b, (c) =>
        code(c, 'email_senders', rowOf('email_senders', b)),
      );
      expect(other, id).toBe(1);
    }
  });

  it('refuse a second message with the same idempotency key of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const key = { idempotency_key: 'same-key' };
      const codes = await inTenant('client', target, a, async (c) => [
        await code(c, 'email_messages', rowOf('email_messages', a, key)),
        await code(c, 'email_messages', rowOf('email_messages', a, key)),
        await code(c, 'email_messages', rowOf('email_messages', a, { idempotency_key: 'other' })),
      ]);
      expect(codes, id).toEqual([1, UNIQUE, 1]);
      const other = await inTenant('client', target, b, (c) =>
        code(c, 'email_messages', rowOf('email_messages', b, key)),
      );
      expect(other, id).toBe(1);
    }
  });

  it('refuse a second suppression of one address of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const hash = { address_hash: 'f'.repeat(64) };
      const codes = await inTenant('client', target, a, async (c) => [
        await code(c, 'email_suppressions', rowOf('email_suppressions', a, hash)),
        await code(c, 'email_suppressions', rowOf('email_suppressions', a, hash)),
      ]);
      expect(codes, id).toEqual([1, UNIQUE]);
      const other = await inTenant('client', target, b, (c) =>
        code(c, 'email_suppressions', rowOf('email_suppressions', b, hash)),
      );
      expect(other, id).toBe(1);
    }
  });
});

describe('isolation of the tenant email tables', () => {
  const TABLES = ['email_settings', 'email_senders', 'email_messages', 'email_suppressions'];
  it('a row written in tenant A is invisible in the context of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const seen = async (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const out: Record<string, number> = {};
          for (const t of TABLES) {
            const rows = await c.query(`select count(*)::int as n from tenant.${t}`);
            out[t] = Number(rows[0]?.n);
          }
          return out;
        });
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          for (const t of TABLES) {
            const { text, params } = insertSql(t, rowOf(t, a));
            await c.query(text, params);
          }
        },
        true,
      );
      const one = Object.fromEntries(TABLES.map((t) => [t, 1]));
      const none = Object.fromEntries(TABLES.map((t) => [t, 0]));
      expect(await seen(a), id).toEqual(one);
      expect(await seen(b), id).toEqual(none);
      // Another tenant's id in the row is refused outright, not stored.
      const refused = await inTenant('client', target, b, (c) =>
        code(c, 'email_messages', rowOf('email_messages', a)),
      );
      expect(refused, id).toBe('42501');
      await inTenant(
        'migrator',
        target,
        a,
        async (c) => {
          await c.query('select tenant_fn.purge_tenant($1::uuid)', [a]);
        },
        true,
      );
    }
  });
});

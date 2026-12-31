// The tables of the Meta and widget channels (TINB2S01, docs/design/part-36.md 4.3): the two
// tenant tables of migrations 3610 and 3611, written as erp_client inside a tenant context, and the
// source `inbox` of `tenant.connector_calls` (migration 3612). Each check refuses a bad value;
// each unique holds per tenant; an old connector call of each source stays valid; the rows of one
// tenant are invisible to another, also through `getTenantDb`.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { getTenantDb } from '../src/index.ts';
import { createTestTenant, newTenantId, purgeTenant, tenantDatabases } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const TABLES = ['inbox_widget_sessions', 'inbox_wa_templates'];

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
/** A JSON object of `bytes` bytes as text: `{"text": "..."}` is 12 bytes besides the text. */
const sized = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
/** A JSON array of `bytes` bytes as text: `[{"text": "..."}]` is 14 bytes besides the text. */
const sizedArray = (bytes: number): JsonObject[] => [{ text: 'x'.repeat(bytes - 14) }];

describe('the checks of the TINB2 tables', () => {
  const bad: [string, string, JsonObject][] = [
    ['inbox_widget_sessions', 'an empty visitor_id', { visitor_id: '' }],
    ['inbox_widget_sessions', 'a visitor_id of 101 characters', { visitor_id: 'v'.repeat(101) }],
    ['inbox_widget_sessions', 'an empty origin', { origin: '' }],
    ['inbox_widget_sessions', 'an origin of 301 characters', { origin: 'o'.repeat(301) }],
    ['inbox_widget_sessions', 'a profile that is not an object', { profile: ['Ada'] }],
    ['inbox_widget_sessions', 'a profile over 1,024 bytes', { profile: sized(1025) }],
    [
      'inbox_widget_sessions',
      'four pending files',
      { pending_files: [newId(), newId(), newId(), newId()] },
    ],
    ['inbox_wa_templates', 'an empty name', { name: '' }],
    ['inbox_wa_templates', 'a name of 513 characters', { name: 'n'.repeat(513) }],
    ['inbox_wa_templates', 'a language of 1 character', { language: 'e' }],
    ['inbox_wa_templates', 'a language of 16 characters', { language: 'l'.repeat(16) }],
    ['inbox_wa_templates', 'an unknown status', { status: 'APPROVED' }],
    ['inbox_wa_templates', 'components that are not an array', { components: { body: 'x' } }],
    ['inbox_wa_templates', 'components over 65,536 bytes', { components: sizedArray(65537) }],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(CHECK);
    }
  });

  it('refuse a missing required value', async () => {
    const tenant = newTenantId();
    const missing: [string, JsonObject][] = [
      ['inbox_widget_sessions', { channel_id: null }],
      ['inbox_widget_sessions', { visitor_id: null }],
      ['inbox_widget_sessions', { origin: null }],
      ['inbox_widget_sessions', { expires_at: null }],
      ['inbox_wa_templates', { status: null }],
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const [table, over] of missing)
          out.push(await code(c, table, rowOf(table, tenant, over)));
        return out;
      });
      expect(got, id).toEqual(missing.map(() => '23502'));
    }
  });

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    const statuses = ['draft', 'pending', 'approved', 'rejected', 'paused', 'disabled'];
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (table: string, over: JsonObject) =>
          out.push(await code(c, table, rowOf(table, tenant, over)));
        await ok('inbox_widget_sessions', {
          visitor_id: 'v'.repeat(100),
          origin: 'o'.repeat(300),
          profile: sized(1024),
          pending_files: [newId(), newId(), newId()],
          identity_id: newId(),
          conversation_id: newId(),
          ip_hash: 'a'.repeat(64),
          revoked_at: '2029-01-01T00:00:00Z',
          last_seen_at: '2029-01-01T00:00:00Z',
          last_message_at: '2029-01-01T00:00:00Z',
        });
        await ok('inbox_widget_sessions', { visitor_id: 'v', origin: 'o' });
        for (const status of statuses) await ok('inbox_wa_templates', { status });
        await ok('inbox_wa_templates', {
          name: 'n'.repeat(512),
          language: 'l'.repeat(15),
          category: 'UTILITY',
          components: sizedArray(65536),
          external_id: '1234567890',
          rejection_reason: 'INVALID_FORMAT',
        });
        await ok('inbox_wa_templates', { name: 'n', language: 'en' });
        return out;
      });
      expect(done, id).toEqual(done.map(() => 1));
      expect(done.length, id).toBe(10);
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of TABLES) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          await c.query(text, params);
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          session: await one(
            `select profile, pending_files, identity_id, conversation_id, ip_hash, revoked_at,
                    last_seen_at, last_message_at, created_at is not null as created
               from tenant.inbox_widget_sessions`,
          ),
          template: await one(
            `select category, components, external_id, rejection_reason,
                    synced_at is not null as synced
               from tenant.inbox_wa_templates`,
          ),
        };
      });
      expect(rows, id).toEqual({
        session: {
          profile: {},
          pending_files: [],
          identity_id: null,
          conversation_id: null,
          ip_hash: null,
          revoked_at: null,
          last_seen_at: null,
          last_message_at: null,
          created: true,
        },
        template: {
          category: null,
          components: [],
          external_id: null,
          rejection_reason: null,
          synced: true,
        },
      });
    }
  });
});

describe('the uniques of the TINB2 tables', () => {
  /** Inserts each row in tenant `a`'s context, then `other` in tenant `b`'s; the codes. */
  const codesOf = async (
    target: Parameters<typeof inTenant>[1],
    a: string,
    table: string,
    rows: JsonObject[],
    b: string,
    other: JsonObject,
  ): Promise<(number | string)[]> => {
    const own = await inTenant('client', target, a, async (c) => {
      const out: (number | string)[] = [];
      for (const row of rows) out.push(await code(c, table, row));
      return out;
    });
    const theirs = await inTenant('client', target, b, (c) => code(c, table, other));
    return [...own, theirs];
  };

  it('refuse a second session of one visitor on one channel, not on another or of another tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { channel_id: newId(), visitor_id: 'visitor-1' };
      const codes = await codesOf(
        target,
        a,
        'inbox_widget_sessions',
        [
          rowOf('inbox_widget_sessions', a, same),
          rowOf('inbox_widget_sessions', a, { ...same, revoked_at: '2029-01-01T00:00:00Z' }),
          rowOf('inbox_widget_sessions', a, { ...same, channel_id: newId() }),
          rowOf('inbox_widget_sessions', a, { ...same, visitor_id: 'visitor-2' }),
        ],
        b,
        rowOf('inbox_widget_sessions', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1]);
    }
  });

  it('refuse a second session id of one tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const sessionId = newId();
      const codes = await codesOf(
        target,
        a,
        'inbox_widget_sessions',
        [
          rowOf('inbox_widget_sessions', a, { id: sessionId }),
          rowOf('inbox_widget_sessions', a, { id: sessionId }),
        ],
        b,
        rowOf('inbox_widget_sessions', b, { id: sessionId }),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1]);
    }
  });

  it('refuse a second template of one name and language on one channel', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { channel_id: newId(), name: 'order_update', language: 'en_US' };
      const codes = await codesOf(
        target,
        a,
        'inbox_wa_templates',
        [
          rowOf('inbox_wa_templates', a, same),
          rowOf('inbox_wa_templates', a, { ...same, status: 'paused' }),
          rowOf('inbox_wa_templates', a, { ...same, language: 'de' }),
          rowOf('inbox_wa_templates', a, { ...same, name: 'order_shipped' }),
          rowOf('inbox_wa_templates', a, { ...same, channel_id: newId() }),
        ],
        b,
        rowOf('inbox_wa_templates', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1, 1]);
    }
  });
});

describe('the source of a connector call', () => {
  it('keeps an old row of each source, accepts inbox and refuses anything else', async () => {
    const tenant = newTenantId();
    const row = (source: string | null): JsonObject => ({
      ...rowOf('connector_calls', tenant),
      source,
    });
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const source of ['test', 'workflow', 'inbox', 'email', 'Inbox', '', null]) {
          out.push(await code(c, 'connector_calls', row(source)));
        }
        // Every row written stays valid under the check now in force.
        const kept = await c.query(
          `select source from tenant.connector_calls
            where source in ('test', 'workflow', 'inbox') order by source`,
        );
        const def = await c.query(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conname = 'connector_calls_source_check' and convalidated`,
        );
        return { out, kept: kept.map((r) => r.source), def: def.length };
      });
      expect(got, id).toEqual({
        out: [1, 1, 1, CHECK, CHECK, CHECK, '23502'],
        kept: ['inbox', 'test', 'workflow'],
        def: 1,
      });
    }
  });
});

describe('isolation of the TINB2 tables', () => {
  it('a row written in tenant A is invisible in the context of tenant B', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const all = [...TABLES, 'connector_calls'];
    const inboxCall = (t: string) =>
      rowOf(t, a, t === 'connector_calls' ? { source: 'inbox' } : {});
    for (const { id, target } of tenantDatabases()) {
      const seen = async (tenant: string) =>
        inTenant('client', target, tenant, async (c) => {
          const out: Record<string, number> = {};
          for (const t of all) {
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
          for (const t of all) {
            const { text, params } = insertSql(t, inboxCall(t));
            await c.query(text, params);
          }
        },
        true,
      );
      try {
        expect(await seen(a), id).toEqual(Object.fromEntries(all.map((t) => [t, 1])));
        expect(await seen(b), id).toEqual(Object.fromEntries(all.map((t) => [t, 0])));
        // Another tenant's id in the row is refused outright, not stored.
        for (const t of all) {
          const refused = await inTenant('client', target, b, (c) => code(c, t, inboxCall(t)));
          expect(refused, `${id}: ${t}`).toBe('42501');
        }
      } finally {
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
    }
  });

  it('getTenantDb of tenant B reads none of the rows of tenant A', async () => {
    for (const { id: database, target } of tenantDatabases()) {
      const [a, b] = [await createTestTenant({ database }), await createTestTenant({ database })];
      try {
        await inTenant(
          'client',
          target,
          a.tenantId,
          async (c) => {
            for (const t of TABLES) {
              const { text, params } = insertSql(t, rowOf(t, a.tenantId));
              await c.query(text, params);
            }
          },
          true,
        );
        const counts = (tenantId: string) =>
          getTenantDb(tenantId).read(async (tx) => {
            const out: Record<string, number> = {};
            for (const t of TABLES) {
              const rows = await tx.query(`select count(*)::int as n from tenant.${t}`);
              out[t] = Number(rows[0]?.n);
            }
            return out;
          });
        expect(await counts(a.tenantId), database).toEqual({
          inbox_widget_sessions: 1,
          inbox_wa_templates: 1,
        });
        expect(await counts(b.tenantId), database).toEqual({
          inbox_widget_sessions: 0,
          inbox_wa_templates: 0,
        });
      } finally {
        await purgeTenant(a.tenantId);
        await purgeTenant(b.tenantId);
      }
    }
  });
});

// The tables of the unified inbox (TINBS01, docs/design/part-36.md 4.1, 13 L2 and L3): the eight
// tenant tables of migrations 3600 to 3606, written as erp_client inside a tenant context, and
// `platform.inbox_routes` with its four functions of platform migration 3600, called as
// erp_client. Each check refuses a bad value; each unique index holds per tenant; a route is held
// by one tenant, and only that tenant releases it.
import { describe, expect, it } from 'vitest';
import { type DbRole, type JsonObject, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const TABLES = [
  'inbox_settings',
  'inbox_channels',
  'inbox_identities',
  'inbox_threads',
  'inbox_messages',
  'inbox_message_parts',
  'inbox_identity_keys',
  'inbox_lead_state',
  // TINB3's table of AI turns (migration 3621): also keyed by tenant, without a foreign key.
  'inbox_ai_turns',
  // TINB4's assessments and merge suggestions (migration 3630): the same.
  'inbox_lead_assessments',
  'inbox_merge_suggestions',
  // TINB4's record of whom a member confirmed as one person (migration 3632): the same.
  'inbox_identity_confirmations',
];
/** The inbox tables of later tracks (TINB2S01, migrations 3610 and 3611), held to the same keys. */
const LATER_TABLES = ['inbox_widget_sessions', 'inbox_wa_templates'];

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

describe('the checks of the inbox tables', () => {
  const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes) });
  const bad: [string, string, JsonObject][] = [
    ['inbox_settings', 'bindings that are not an object', { bindings: [] }],
    ['inbox_settings', 'bindings over 8,192 bytes', { bindings: big(8192) }],
    ['inbox_channels', 'an unknown kind', { kind: 'sms' }],
    ['inbox_channels', 'an unknown status', { status: 'deleted' }],
    ['inbox_channels', 'an empty name', { name: '' }],
    ['inbox_channels', 'a name of 101 characters', { name: 'n'.repeat(101) }],
    ['inbox_channels', 'an empty external_id', { external_id: '' }],
    ['inbox_channels', 'an external_id of 321 characters', { external_id: 'e'.repeat(321) }],
    ['inbox_channels', 'settings that are not an object', { settings: 'on' }],
    ['inbox_channels', 'settings over 8,192 bytes', { settings: big(8192) }],
    ['inbox_threads', 'an unknown state', { state: 'archived' }],
    ['inbox_messages', 'an unknown direction', { direction: 'both' }],
    ['inbox_messages', 'an unknown state', { state: 'pending' }],
    ['inbox_messages', 'a payload in state stored', { state: 'stored', payload: { n: 1 } }],
    ['inbox_messages', 'a payload in state sent', { state: 'sent', payload: { n: 1 } }],
    ['inbox_messages', 'a payload in state failed', { state: 'failed', payload: { n: 1 } }],
    ['inbox_messages', 'a payload over 262,144 bytes', { state: 'staged', payload: big(262144) }],
    ['inbox_message_parts', 'an unknown state', { state: 'queued' }],
    ['inbox_identity_keys', 'an unknown key kind', { kind: 'name' }],
    ['inbox_lead_state', 'an unread_count below 0', { unread_count: -1 }],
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

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (table: string, over: JsonObject) =>
          out.push(await code(c, table, rowOf(table, tenant, over)));
        // `{"text": "..."}` is 12 bytes besides the text.
        await ok('inbox_settings', { bindings: big(8192 - 12) });
        for (const kind of ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test']) {
          await ok('inbox_channels', { kind });
        }
        for (const status of ['active', 'paused', 'error', 'disabled']) {
          await ok('inbox_channels', { status });
        }
        await ok('inbox_channels', {
          name: 'n'.repeat(100),
          external_id: `${newId()}${'e'.repeat(284)}`,
          settings: big(8192 - 12),
        });
        await ok('inbox_threads', { state: 'closed' });
        await ok('inbox_messages', { direction: 'out', state: 'staged', payload: { n: 1 } });
        await ok('inbox_messages', { state: 'draft', payload: big(262144 - 12) });
        for (const state of [
          'staged',
          'stored',
          'draft',
          'queued',
          'sending',
          'sent',
          'delivered',
          'read',
          'failed',
          'skipped',
        ]) {
          await ok('inbox_messages', { state, payload: null });
        }
        await ok('inbox_message_parts', { state: 'failed' });
        await ok('inbox_identity_keys', { kind: 'phone', value: '+4930123456' });
        await ok('inbox_lead_state', { unread_count: 0 });
        return out;
      });
      expect(done, id).toEqual(done.map(() => 1));
      expect(done.length, id).toBe(28);
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of [
          'inbox_settings',
          'inbox_channels',
          'inbox_identities',
          'inbox_threads',
          'inbox_messages',
          'inbox_lead_state',
        ]) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          await c.query(text, params);
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          settings: await one('select bindings, version from tenant.inbox_settings'),
          channel: await one(
            `select status, settings, secret_names, cursor, version, secret_box
               from tenant.inbox_channels`,
          ),
          identity: await one(
            'select blocked, lead_id, lead_type_id, lead_command_id from tenant.inbox_identities',
          ),
          thread: await one('select state, message_seq from tenant.inbox_threads'),
          message: await one(
            'select attempts, payload, conversation_command_id from tenant.inbox_messages',
          ),
          lead: await one('select unread_count from tenant.inbox_lead_state'),
        };
      });
      expect(rows, id).toEqual({
        settings: { bindings: {}, version: 1 },
        channel: {
          status: 'active',
          settings: {},
          secret_names: [],
          cursor: {},
          version: 1,
          secret_box: null,
        },
        identity: { blocked: false, lead_id: null, lead_type_id: null, lead_command_id: null },
        thread: { state: 'open', message_seq: 0 },
        message: { attempts: 0, payload: null, conversation_command_id: null },
        lead: { unread_count: 0 },
      });
    }
  });
});

describe('the unique indexes of the inbox tables', () => {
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

  it('refuse a second channel with one kind and external id of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { kind: 'whatsapp', external_id: 'phone-number-1' };
      const codes = await codesOf(
        target,
        a,
        'inbox_channels',
        [
          rowOf('inbox_channels', a, same),
          rowOf('inbox_channels', a, same),
          rowOf('inbox_channels', a, { ...same, kind: 'messenger' }),
        ],
        b,
        rowOf('inbox_channels', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });

  it('refuse a second identity with one external id on one channel, not on another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { channel_id: newId(), external_id: 'visitor-1' };
      const codes = await codesOf(
        target,
        a,
        'inbox_identities',
        [
          rowOf('inbox_identities', a, same),
          rowOf('inbox_identities', a, same),
          rowOf('inbox_identities', a, { ...same, channel_id: newId() }),
        ],
        b,
        rowOf('inbox_identities', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });

  it('refuse a second thread with one external thread id on one channel; null repeats', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const channel = newId();
      const same = { channel_id: channel, external_thread_id: '<thread-1@example.test>' };
      const codes = await codesOf(
        target,
        a,
        'inbox_threads',
        [
          rowOf('inbox_threads', a, same),
          rowOf('inbox_threads', a, { ...same, state: 'closed' }),
          rowOf('inbox_threads', a, { ...same, channel_id: newId() }),
          rowOf('inbox_threads', a, { channel_id: channel }),
          rowOf('inbox_threads', a, { channel_id: channel }),
        ],
        b,
        rowOf('inbox_threads', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1, 1]);
    }
  });

  it('refuse a second open thread of one identity on one channel without thread ids', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { channel_id: newId(), identity_id: newId() };
      const codes = await codesOf(
        target,
        a,
        'inbox_threads',
        [
          rowOf('inbox_threads', a, same),
          rowOf('inbox_threads', a, same),
          // Closed conversations of the identity stay; a new one opens beside them.
          rowOf('inbox_threads', a, { ...same, state: 'closed' }),
          rowOf('inbox_threads', a, { ...same, state: 'closed' }),
          // An email thread carries its own id: several open ones of one identity.
          rowOf('inbox_threads', a, { ...same, external_thread_id: '<t-2@example.test>' }),
          rowOf('inbox_threads', a, { ...same, external_thread_id: '<t-3@example.test>' }),
          // The same identity id on another channel.
          rowOf('inbox_threads', a, { ...same, channel_id: newId() }),
        ],
        b,
        rowOf('inbox_threads', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1, 1, 1, 1]);
    }
  });

  it('a closed thread lets the identity open a new one, once', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const same = { channel_id: newId(), identity_id: newId() };
      const codes = await inTenant('client', target, tenant, async (c) => {
        const first = rowOf('inbox_threads', tenant, same);
        const out = [await code(c, 'inbox_threads', first)];
        await c.query(
          `update tenant.inbox_threads set state = 'closed' where conversation_id = $1::uuid`,
          [first.conversation_id],
        );
        out.push(await code(c, 'inbox_threads', rowOf('inbox_threads', tenant, same)));
        out.push(await code(c, 'inbox_threads', rowOf('inbox_threads', tenant, same)));
        return out;
      });
      expect(codes, id).toEqual([1, 1, UNIQUE]);
    }
  });

  it('refuse a second message with one provider id per channel and direction (the dedupe)', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const channel = newId();
      const same = { channel_id: channel, direction: 'in', external_id: 'wamid.1' };
      const codes = await codesOf(
        target,
        a,
        'inbox_messages',
        [
          rowOf('inbox_messages', a, same),
          rowOf('inbox_messages', a, same),
          rowOf('inbox_messages', a, { ...same, direction: 'out' }),
          rowOf('inbox_messages', a, { ...same, channel_id: newId() }),
          rowOf('inbox_messages', a, { channel_id: channel, external_id: null }),
          rowOf('inbox_messages', a, { channel_id: channel, external_id: null }),
        ],
        b,
        rowOf('inbox_messages', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1, 1, 1]);
    }
  });

  it('refuse a second key of one kind and value for one identity; other identities share it', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { kind: 'email', value: 'person@example.test', identity_id: newId() };
      const codes = await codesOf(
        target,
        a,
        'inbox_identity_keys',
        [
          rowOf('inbox_identity_keys', a, same),
          rowOf('inbox_identity_keys', a, { ...same, lead_id: newId() }),
          rowOf('inbox_identity_keys', a, { ...same, identity_id: newId() }),
          rowOf('inbox_identity_keys', a, { ...same, kind: 'phone' }),
        ],
        b,
        rowOf('inbox_identity_keys', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1]);
    }
  });

  it('have the indexes of the design', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename like 'inbox\\_%' order by 1`,
        ),
      );
      const defs = Object.fromEntries(rows.map((r) => [r.name, r.def.replace(/^.* USING /, '')]));
      expect(defs, id).toMatchObject({
        inbox_channels_external_idx: 'btree (tenant_id, kind, external_id)',
        inbox_identities_external_idx: 'btree (tenant_id, channel_id, external_id)',
        inbox_threads_external_idx:
          'btree (tenant_id, channel_id, external_thread_id) WHERE (external_thread_id IS NOT NULL)',
        inbox_threads_open_idx:
          "btree (tenant_id, channel_id, identity_id) WHERE ((state = 'open'::text) AND (external_thread_id IS NULL))",
        inbox_threads_identity_idx: 'btree (tenant_id, identity_id, state, last_message_at DESC)',
        inbox_messages_external_idx:
          'btree (tenant_id, channel_id, direction, external_id) WHERE (external_id IS NOT NULL)',
        inbox_messages_state_idx: 'btree (tenant_id, state, updated_at)',
        inbox_messages_conversation_idx: 'btree (tenant_id, conversation_id, created_at)',
        inbox_identity_keys_value_idx: 'btree (tenant_id, kind, value)',
        inbox_identity_keys_lead_idx: 'btree (tenant_id, lead_id) WHERE (lead_id IS NOT NULL)',
        inbox_lead_state_recent_idx: 'btree (tenant_id, last_message_at DESC)',
      });
      // Every primary key starts with tenant_id; no table has a foreign key.
      const keys = await withConn('migrator', target, (c) =>
        c.query<{ table: string; key: string; fks: number }>(
          `select c.relname::text as table,
                  (select a.attname::text from pg_index i
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind = 'r' and c.relname like 'inbox\\_%'
            order by 1`,
        ),
      );
      expect(
        keys.map((k) => k.table),
        id,
      ).toEqual([...TABLES, ...LATER_TABLES].sort());
      for (const k of keys) {
        expect({ key: k.key, fks: k.fks }, `${id}: ${k.table}`).toEqual({
          key: 'tenant_id',
          fks: 0,
        });
      }
    }
  });
});

describe('isolation of the inbox tables', () => {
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
      try {
        expect(await seen(a), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 1])));
        expect(await seen(b), id).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
        // Another tenant's id in the row is refused outright, not stored.
        for (const t of TABLES) {
          const refused = await inTenant('client', target, b, (c) => code(c, t, rowOf(t, a)));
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
});

// ---------- platform.inbox_routes and platform_api.inbox_route_* ----------

const RUN = newId().replaceAll('-', '').slice(-10);
/** The four of 3600 and `inbox_route_release_channel` of 3610 (TINB2S15a), held to the same rules. */
const NAMES = [
  'inbox_route_claim',
  'inbox_route_find',
  'inbox_route_release',
  'inbox_route_release_channel',
  'inbox_routes_of',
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
let seq = 0;
const account = (label: string): string => `${label}-${RUN}-${++seq}`;
/** Every route row of one tenant, as text, to prove nothing changed. */
const routesOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      'select x::text as r from platform.inbox_routes x where x.tenant_id = $1::uuid order by 1',
      [tenantId],
    )
  ).map((r) => String(r.r));

describe('the inbox route functions, as erp_client', () => {
  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'inbox\\_route%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(NAMES);
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
  });

  it('erp_client gets 42501 on platform.inbox_routes for every verb', async () => {
    const t = await createTestTenant();
    for (const text of [
      'select 1 from platform.inbox_routes',
      `insert into platform.inbox_routes (kind, external_id, tenant_id, channel_id)
       values ('test', 'x', '${t.tenantId}', '${newId()}')`,
      'update platform.inbox_routes set channel_id = channel_id',
      'delete from platform.inbox_routes',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe('42501');
    }
  });

  it('claim, a repeated claim, ROUTE_TAKEN for another tenant or channel, find and list', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [chanA, chanB] = [newId(), newId()];
    const id = account('page');
    await pa().inbox_route_claim(a.tenantId, 'messenger', id, chanA);
    // The same tenant and channel again: nothing changes.
    const held = await routesOf(a.tenantId);
    await pa().inbox_route_claim(a.tenantId, 'messenger', id, chanA);
    expect(await routesOf(a.tenantId)).toEqual(held);
    expect(held).toHaveLength(1);

    // Another tenant cannot take it, nor another channel of the same tenant.
    expect(await failure(pa().inbox_route_claim(b.tenantId, 'messenger', id, chanB))).toBe(
      'ROUTE_TAKEN',
    );
    expect(await failure(pa().inbox_route_claim(b.tenantId, 'messenger', id, chanA))).toBe(
      'ROUTE_TAKEN',
    );
    expect(await failure(pa().inbox_route_claim(a.tenantId, 'messenger', id, newId()))).toBe(
      'ROUTE_TAKEN',
    );
    expect(await routesOf(a.tenantId)).toEqual(held);
    expect(await routesOf(b.tenantId)).toEqual([]);

    // The same account id under another kind is another route.
    await pa().inbox_route_claim(b.tenantId, 'instagram', id, chanB);
    expect(await pa().inbox_route_find('messenger', id)).toEqual({
      tenantId: a.tenantId,
      channelId: chanA,
    });
    expect(await pa().inbox_route_find('instagram', id)).toEqual({
      tenantId: b.tenantId,
      channelId: chanB,
    });
    expect(await pa().inbox_route_find('whatsapp', id)).toBeNull();
    expect(await pa().inbox_route_find('messenger', account('unknown'))).toBeNull();

    // The list: the tenant's own routes by kind and account id.
    const second = account('mailbox');
    await pa().inbox_route_claim(a.tenantId, 'email', second, chanB);
    const listed = await pa().inbox_routes_of(a.tenantId);
    expect(listed.map(({ createdAt: _, ...r }) => r)).toEqual([
      { kind: 'email', externalId: second, channelId: chanB },
      { kind: 'messenger', externalId: id, channelId: chanA },
    ]);
    for (const r of listed) expect(r.createdAt).toBeInstanceOf(Date);
    expect((await pa().inbox_routes_of(b.tenantId)).map((r) => r.kind)).toEqual(['instagram']);
    expect(await pa().inbox_routes_of(newTenantId())).toEqual([]);
  });

  it('release deletes only the tenant’s own route', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [mine, theirs] = [account('mine'), account('theirs')];
    const chan = newId();
    await pa().inbox_route_claim(a.tenantId, 'whatsapp', mine, chan);
    await pa().inbox_route_claim(b.tenantId, 'whatsapp', theirs, newId());
    const [beforeA, beforeB] = [await routesOf(a.tenantId), await routesOf(b.tenantId)];

    // B's id with A's account, A's id with B's account, a wrong kind, an unknown account.
    expect(await pa().inbox_route_release(b.tenantId, 'whatsapp', mine)).toBe(false);
    expect(await pa().inbox_route_release(a.tenantId, 'whatsapp', theirs)).toBe(false);
    expect(await pa().inbox_route_release(a.tenantId, 'messenger', mine)).toBe(false);
    expect(await pa().inbox_route_release(a.tenantId, 'whatsapp', account('none'))).toBe(false);
    expect(await routesOf(a.tenantId)).toEqual(beforeA);
    expect(await routesOf(b.tenantId)).toEqual(beforeB);

    expect(await pa().inbox_route_release(a.tenantId, 'whatsapp', mine)).toBe(true);
    expect(await pa().inbox_route_release(a.tenantId, 'whatsapp', mine)).toBe(false);
    expect(await pa().inbox_route_find('whatsapp', mine)).toBeNull();
    expect(await routesOf(b.tenantId)).toEqual(beforeB);
    // Released, the account is free for another tenant.
    await pa().inbox_route_claim(b.tenantId, 'whatsapp', mine, chan);
    expect(await pa().inbox_route_find('whatsapp', mine)).toEqual({
      tenantId: b.tenantId,
      channelId: chan,
    });
  });

  it('TENANT_NOT_FOUND for an unknown or closed tenant; the table refuses a bad kind or account', async () => {
    const a = await createTestTenant();
    expect(
      await failure(pa().inbox_route_claim(newTenantId(), 'test', account('x'), newId())),
    ).toBe('TENANT_NOT_FOUND');
    const closed = await createTestTenant({ status: 'closed' });
    expect(
      await failure(pa().inbox_route_claim(closed.tenantId, 'test', account('c'), newId())),
    ).toBe('TENANT_NOT_FOUND');
    expect(await routesOf(closed.tenantId)).toEqual([]);
    for (const [kind, external] of [
      ['Test', account('k')],
      ['', account('k')],
      ['test', ''],
      ['test', 'e'.repeat(321)],
    ] as const) {
      expect(
        await failure(pa().inbox_route_claim(a.tenantId, kind, external, newId())),
        `${kind}/${external.length}`,
      ).toBe(CHECK);
    }
    expect(await failure(pa().inbox_route_claim(a.tenantId, 'test', null as never, newId()))).toBe(
      '23502',
    );
    expect(await routesOf(a.tenantId)).toEqual([]);
  });

  it('a claim that meets an open claim of another tenant waits for it, then is ROUTE_TAKEN', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const id = account('contest');
    let second: Promise<string> | undefined;
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select platform_api.inbox_route_claim($1::uuid, $2, $3, $4::uuid)', [
        a.tenantId,
        'test',
        id,
        newId(),
      ]);
      second = failure(pa().inbox_route_claim(b.tenantId, 'test', id, newId()));
      // Long enough for the second call to reach the database before the first commits.
      await new Promise((done) => setTimeout(done, 300));
      await c.query('commit');
    });
    expect(await second).toBe('ROUTE_TAKEN');
    expect((await pa().inbox_route_find('test', id))?.tenantId).toBe(a.tenantId);
    expect(await routesOf(b.tenantId)).toEqual([]);
  });
});

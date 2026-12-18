// The AI tables of the unified inbox (TINB3S01, docs/design/part-36.md 4.3, QINB.40): the columns
// migration 3620 adds to `inbox_settings`, `inbox_channels` and `inbox_threads`, and the table
// `inbox_ai_turns` of 3621, written as erp_client inside a tenant context. Each check refuses a
// bad value; rows that existed before 3620 keep their values and get the defaults; `'infinity'`
// round-trips as the "paused until released" value; `inbox_ai_turns` is isolated per tenant.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const MIGRATIONS = join(import.meta.dirname, '..', 'migrations', 'tenant');

const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** `{"text": "..."}` as jsonb text is `{"text": "<x>"}`: 12 bytes besides the text. */
const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });

describe('the checks of the AI columns and of inbox_ai_turns', () => {
  const bad: [string, string, JsonObject][] = [
    ['inbox_settings', 'ai that is not an object (an array)', { ai: [] }],
    ['inbox_settings', 'ai that is not an object (a string)', { ai: 'on' }],
    ['inbox_settings', 'ai of 16,385 bytes', { ai: big(16385) }],
    ['inbox_channels', 'an unknown ai_mode', { ai_mode: 'on' }],
    ['inbox_channels', 'an empty ai_mode', { ai_mode: '' }],
    ['inbox_threads', 'an unknown ai_paused_reason', { ai_paused_reason: 'customer' }],
    ['inbox_threads', 'a negative handled_through_seq', { handled_through_seq: -1 }],
    ['inbox_ai_turns', 'a negative seq', { seq: -1 }],
    ['inbox_ai_turns', 'an unknown task', { task: 'inbox.chat' }],
    ['inbox_ai_turns', 'an unknown outcome', { outcome: 'sent' }],
    ['inbox_ai_turns', 'negative tokens', { tokens: -1 }],
    ['inbox_ai_turns', 'a guard code holding @', { guard_codes: ['a@b'] }],
    ['inbox_ai_turns', 'a guard code holding an address', { guard_codes: ['x', 'ann@example'] }],
    ['inbox_ai_turns', 'a guard code holding a digit', { guard_codes: ['price_9'] }],
    ['inbox_ai_turns', 'a guard code that is a number', { guard_codes: ['4930123456'] }],
    ['inbox_ai_turns', 'a guard code holding a space', { guard_codes: ['bad link'] }],
    ['inbox_ai_turns', 'a guard code in capitals', { guard_codes: ['Link'] }],
    ['inbox_ai_turns', 'a guard code starting with _', { guard_codes: ['_link'] }],
    ['inbox_ai_turns', 'a guard code of 41 characters', { guard_codes: ['a'.repeat(41)] }],
    ['inbox_ai_turns', 'an empty guard code', { guard_codes: [''] }],
    ['inbox_ai_turns', 'an empty guard code after one', { guard_codes: ['link', ''] }],
    ['inbox_ai_turns', 'a null guard code', { guard_codes: ['link', null] }],
    // Review of TINB3S01: a comma inside one element passed the joined pattern.
    ['inbox_ai_turns', 'a guard code holding a comma', { guard_codes: ['link,price'] }],
    [
      'inbox_ai_turns',
      'a guard code of 81 characters joined by a comma',
      { guard_codes: [`${'a'.repeat(40)},${'b'.repeat(40)}`] },
    ],
    ['inbox_ai_turns', '65 guard codes', { guard_codes: Array.from({ length: 65 }, () => 'link') }],
    ['inbox_ai_turns', 'a model with a space', { model: 'call me at' }],
    ['inbox_ai_turns', 'a model of 101 characters', { model: 'm'.repeat(101) }],
    ['inbox_ai_turns', 'a prompt_version with a space', { prompt_version: 'v 1' }],
    ['inbox_ai_turns', 'a prompt_version of 65 characters', { prompt_version: 'v'.repeat(65) }],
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
        await ok('inbox_settings', { ai: big(16384) });
        for (const ai_mode of ['off', 'draft', 'auto']) await ok('inbox_channels', { ai_mode });
        for (const reason of ['member', 'provider', 'ai']) {
          await ok('inbox_threads', {
            ai_paused_reason: reason,
            ai_paused_until: '2030-01-01T00:00:00Z',
            ai_paused_by: reason === 'member' ? newId() : null,
          });
        }
        await ok('inbox_threads', {
          ai_paused_until: 'infinity',
          reply_lease_until: '2030-01-01T00:00:00Z',
          handled_through_seq: 0,
        });
        for (const task of ['inbox.reply', 'inbox.leads']) await ok('inbox_ai_turns', { task });
        for (const outcome of [
          'replied',
          'drafted',
          'after_hours',
          'handoff',
          'ended',
          'not_a_fit',
          'silent',
          'limit',
          'opted_out',
          'failed',
        ]) {
          await ok('inbox_ai_turns', { outcome });
        }
        await ok('inbox_ai_turns', {
          seq: 0,
          tokens: 0,
          guard_codes: Array.from({ length: 64 }, () => 'a'.repeat(40)),
          model: `claude-opus-5-5${'x'.repeat(85)}`,
          prompt_version: `inbox.reply:${'f'.repeat(52)}`,
          message_id: newId(),
        });
        await ok('inbox_ai_turns', {
          seq: 2_147_483_647,
          tokens: 2_147_483_647,
          guard_codes: ['link_removed', 'price_unknown', 'z'],
          model: 'anthropic/claude-opus-5-5',
          prompt_version: 'v1.2',
        });
        return out;
      });
      expect(done, id).toEqual(done.map(() => 1));
      expect(done.length, id).toBe(22);
    }
  });

  it("give the defaults of the design, and 'infinity' round-trips", async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of ['inbox_settings', 'inbox_channels', 'inbox_threads', 'inbox_ai_turns']) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          await c.query(text, params);
        }
        const paused = rowOf('inbox_threads', tenant, {
          ai_paused_until: 'infinity',
          ai_paused_reason: 'member',
          ai_paused_by: newId(),
        });
        const { text, params } = insertSql('inbox_threads', paused);
        await c.query(text, params);
        const one = async (q: string, p: unknown[] = []) => (await c.query(q, p))[0];
        return {
          settings: await one('select ai from tenant.inbox_settings'),
          channel: await one('select ai_mode from tenant.inbox_channels'),
          thread: await one(
            `select ai_paused_until, ai_paused_by, ai_paused_reason, reply_lease_until,
                    handled_through_seq
               from tenant.inbox_threads where conversation_id <> $1::uuid`,
            [paused.conversation_id],
          ),
          turn: await one(
            'select tokens, model, prompt_version, guard_codes, message_id from tenant.inbox_ai_turns',
          ),
          infinity: await one(
            `select ai_paused_until::text as text, isfinite(ai_paused_until) as finite,
                    ai_paused_until > now() + interval '1000 years' as paused,
                    ai_paused_until = 'infinity'::timestamptz as same
               from tenant.inbox_threads where conversation_id = $1::uuid`,
            [paused.conversation_id],
          ),
        };
      });
      expect(rows, id).toEqual({
        settings: { ai: {} },
        channel: { ai_mode: 'off' },
        thread: {
          ai_paused_until: null,
          ai_paused_by: null,
          ai_paused_reason: null,
          reply_lease_until: null,
          handled_through_seq: 0,
        },
        turn: { tokens: 0, model: null, prompt_version: null, guard_codes: [], message_id: null },
        infinity: { text: 'infinity', finite: false, paused: true, same: true },
      });
    }
  });
});

describe('migration 3620 on rows that existed before it', () => {
  /** The SQL of a tenant migration, aimed at schema `probe` instead of `tenant`. */
  const probeSql = (file: string): string =>
    readFileSync(join(MIGRATIONS, file), 'utf8')
      .replace(/^select tenant_fn\.protect\(.*\);$/gm, '')
      .replaceAll('tenant.', 'probe.');

  it('keeps every existing value and gives the new columns their defaults', async () => {
    for (const { id, target } of tenantDatabases()) {
      const got = await withConn('migrator', target, async (c) => {
        await c.query('begin');
        try {
          await c.query('create schema probe');
          for (const f of ['3600_inbox_settings.sql', '3601_inbox_channels.sql']) {
            await c.query(probeSql(f));
          }
          await c.query(probeSql('3603_inbox_threads.sql'));
          const [t, ch, conv] = [newId(), newId(), newId()];
          await c.query(
            `insert into probe.inbox_settings (tenant_id, bindings, version)
             values ($1::uuid, '{"lead": {"typeId": "x"}}', 3)`,
            [t],
          );
          await c.query(
            `insert into probe.inbox_channels (tenant_id, id, kind, name, external_id, settings)
             values ($1::uuid, $2::uuid, 'email', 'Sales', 'sales@example.test', '{"a": 1}')`,
            [t, ch],
          );
          await c.query(
            `insert into probe.inbox_threads
               (tenant_id, conversation_id, type_id, channel_id, identity_id, state, message_seq)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'closed', 7)`,
            [t, conv, newId(), ch, newId()],
          );
          await c.query(probeSql('3620_inbox_ai.sql'));
          const one = async (q: string) => (await c.query(q))[0];
          return {
            settings: await one('select bindings, version, ai from probe.inbox_settings'),
            channel: await one(
              'select kind, name, external_id, settings, ai_mode from probe.inbox_channels',
            ),
            thread: await one(
              `select state, message_seq, ai_paused_until, ai_paused_by, ai_paused_reason,
                      reply_lease_until, handled_through_seq
                 from probe.inbox_threads`,
            ),
          };
        } finally {
          await c.query('rollback');
        }
      });
      expect(got, id).toEqual({
        settings: { bindings: { lead: { typeId: 'x' } }, version: 3, ai: {} },
        channel: {
          kind: 'email',
          name: 'Sales',
          external_id: 'sales@example.test',
          settings: { a: 1 },
          ai_mode: 'off',
        },
        thread: {
          state: 'closed',
          message_seq: 7,
          ai_paused_until: null,
          ai_paused_by: null,
          ai_paused_reason: null,
          reply_lease_until: null,
          handled_through_seq: 0,
        },
      });
    }
  });
});

describe('the shape of inbox_ai_turns', () => {
  it('has its index, a primary key starting with tenant_id, no foreign key, and is protected', async () => {
    for (const { id, target } of tenantDatabases()) {
      const got = await withConn('migrator', target, async (c) => {
        const [index] = await c.query<{ def: string }>(
          `select indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and indexname = 'inbox_ai_turns_conversation_idx'`,
        );
        const [shape] = await c.query(
          `select (select array_agg(a.attname::text order by k.n)
                     from pg_index i, unnest(i.indkey) with ordinality k(attnum, n)
                     join pg_attribute a on a.attrelid = 'tenant.inbox_ai_turns'::regclass
                                        and a.attnum = k.attnum
                    where i.indrelid = 'tenant.inbox_ai_turns'::regclass and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint
                    where conrelid = 'tenant.inbox_ai_turns'::regclass and contype = 'f') as fks,
                  (select relrowsecurity and relforcerowsecurity from pg_class
                    where oid = 'tenant.inbox_ai_turns'::regclass) as rls,
                  (select array_agg(attname::text order by attnum) from pg_attribute
                    where attrelid = 'tenant.inbox_ai_turns'::regclass and attnum > 0
                      and not attisdropped) as columns`,
        );
        return { index: index?.def.replace(/^.* USING /, ''), ...shape };
      });
      expect(got, id).toEqual({
        index: 'btree (tenant_id, conversation_id, created_at DESC)',
        key: ['tenant_id', 'id'],
        fks: 0,
        rls: true,
        // No column for text of the conversation.
        columns: [
          'tenant_id',
          'id',
          'conversation_id',
          'seq',
          'task',
          'outcome',
          'tokens',
          'model',
          'prompt_version',
          'guard_codes',
          'message_id',
          'created_at',
        ],
      });
    }
  });

  it('a turn written in tenant A is invisible in tenant B, and B cannot write it', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const count = (tenant: string) =>
        inTenant('client', target, tenant, async (c) =>
          Number((await c.query('select count(*)::int as n from tenant.inbox_ai_turns'))[0]?.n),
        );
      await inTenant(
        'client',
        target,
        a,
        async (c) => {
          const { text, params } = insertSql('inbox_ai_turns', rowOf('inbox_ai_turns', a));
          await c.query(text, params);
        },
        true,
      );
      try {
        expect(await count(a), id).toBe(1);
        expect(await count(b), id).toBe(0);
        const refused = await inTenant('client', target, b, (c) =>
          code(c, 'inbox_ai_turns', rowOf('inbox_ai_turns', a)),
        );
        expect(refused, id).toBe('42501');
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

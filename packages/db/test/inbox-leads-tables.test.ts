// The tables of lead qualification and merging (TINB4S01, docs/design/part-36.md 13 L5 and L7,
// QINB.63): what migration 3630 adds to `inbox_settings` and to the outcomes of `inbox_ai_turns`,
// its tables `inbox_lead_assessments` and `inbox_merge_suggestions`, and the column `source` of
// `inbox_identity_keys` of 3631, written as erp_client inside a tenant context. Each check refuses
// a bad value and accepts the value at its limit; rows from before keep their values and get the
// defaults; both tables are isolated per tenant.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const MIGRATIONS = join(import.meta.dirname, '..', 'migrations', 'tenant');
const TABLES = ['inbox_lead_assessments', 'inbox_merge_suggestions'];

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

/** An open record write: the three columns that are set together. */
const writing = (over: JsonObject = {}): JsonObject => ({
  assessed_seq: 1,
  writing_seq: 2,
  command_id: newId(),
  pending_base_version: 4,
  pending_values: { field: 'value' },
  ...over,
});
// An ordered pair with room for an id below, between and above.
const [LOW, LEFT, RIGHT] = [
  '0190f300-0000-7000-8000-000000000001',
  '0190f300-0000-7000-8000-000000000002',
  '0190f300-0000-7000-8000-000000000003',
];
const pair = (over: JsonObject = {}): JsonObject => ({
  lead_id: LEFT,
  other_lead_id: RIGHT,
  ...over,
});

describe('the checks of 3630 and 3631', () => {
  const A = 'inbox_lead_assessments';
  const M = 'inbox_merge_suggestions';
  const bad: [string, string, JsonObject][] = [
    ['inbox_settings', 'a lead_binding that is an array', { lead_binding: [] }],
    ['inbox_settings', 'a lead_binding of 8,193 bytes', { lead_binding: big(8193) }],
    ['inbox_settings', 'leads that are a string', { leads: 'on' }],
    ['inbox_settings', 'leads of 16,385 bytes', { leads: big(16385) }],
    ['inbox_ai_turns', 'an unknown outcome', { outcome: 'scored' }],
    ['inbox_identity_keys', 'an unknown source', { source: 'member' }],
    ['inbox_identity_keys', 'an empty source', { source: '' }],
    [A, 'a negative assessed_seq', { assessed_seq: -1 }],
    [A, 'a writing_seq equal to assessed_seq', writing({ writing_seq: 1 })],
    [A, 'a writing_seq below assessed_seq', writing({ assessed_seq: 3 })],
    [A, 'a writing_seq without a command id', writing({ command_id: null })],
    [A, 'a writing_seq without a base version', writing({ pending_base_version: null })],
    [A, 'a command id without a writing_seq', { command_id: newId() }],
    [A, 'a base version without a writing_seq', { pending_base_version: 1 }],
    [A, 'pending_values that are an array', writing({ pending_values: [] })],
    [A, 'pending_values of 65,537 bytes', writing({ pending_values: big(65537) })],
    [A, 'written_values that are an array', { written_values: [] }],
    [A, 'written_values of 65,537 bytes', { written_values: big(65537) }],
    [A, 'a hash of 63 characters', { assessment_hash: 'a'.repeat(63) }],
    [A, 'a hash of 65 characters', { assessment_hash: 'a'.repeat(65) }],
    [A, 'a hash in capitals', { assessment_hash: 'A'.repeat(64) }],
    [A, 'an error_code with a space', { error_code: 'model failed' }],
    [A, 'an error_code of 41 characters', { error_code: 'e'.repeat(41) }],
    [A, 'an empty error_code', { error_code: '' }],
    [A, 'a not_a_fit_code holding an address', { not_a_fit_code: 'ann@example.test' }],
    [A, 'a not_a_fit_code of 41 characters', { not_a_fit_code: 'n'.repeat(41) }],
    [M, 'an unordered pair', { lead_id: RIGHT, other_lead_id: LEFT }],
    [M, 'a lead paired with itself', { lead_id: LEFT, other_lead_id: LEFT }],
    [M, 'an unknown reason', { reason: 'same_name' }],
    [M, 'an unknown key_kind', { key_kind: 'name' }],
    [M, 'a shared channel key without its kind', { key_kind: null }],
    [M, 'an unverified key without its kind', { reason: 'unverified_channel_key', key_kind: null }],
    [M, 'a conversation key without its kind', { reason: 'conversation_key', key_kind: null }],
    [M, 'an unknown state', { state: 'accepted' }],
    [M, 'a keep_lead_id outside the pair', pair({ keep_lead_id: LOW })],
    [M, 'merging without a keep_lead_id', { state: 'merging' }],
    [M, 'merged without a keep_lead_id', { state: 'merged' }],
    [M, 'merging into a lead outside the pair', pair({ state: 'merging', keep_lead_id: LOW })],
    [M, 'a merge_cursor that is an array', { merge_cursor: [] }],
    [M, 'a merge_cursor of 16,385 bytes', { merge_cursor: big(16385) }],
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
    const good: [string, JsonObject][] = [
      ['inbox_settings', { lead_binding: big(8192), leads: big(16384) }],
      ['inbox_ai_turns', { task: 'inbox.leads', outcome: 'assessed' }],
      ['inbox_identity_keys', { source: 'channel' }],
      ['inbox_identity_keys', { source: 'conversation' }],
      [A, writing()],
      [A, writing({ assessed_seq: 0, writing_seq: 1, pending_values: null })],
      [A, writing({ pending_values: big(65536), written_values: big(65536), written_version: 4 })],
      [A, { assessment_hash: '0123456789abcdef'.repeat(4), assessed_seq: 2_147_483_647 }],
      [A, { error_code: 'e'.repeat(40), not_a_fit_code: 'out_of_area' }],
      [M, { reason: 'unverified_channel_key', key_kind: 'phone' }],
      [M, { reason: 'conversation_key' }],
      [M, { reason: 'member', key_kind: null }],
      [M, { reason: 'member', key_kind: 'email' }],
      [M, { state: 'dismissed', decided_by: newId(), decided_at: '2030-01-01T00:00:00Z' }],
      [M, pair({ state: 'merging', keep_lead_id: LEFT, merge_cursor: big(16384) })],
      [M, pair({ state: 'merged', keep_lead_id: RIGHT, reason: 'member' })],
      [M, pair({ keep_lead_id: RIGHT, reason: 'conversation_key' })],
    ];
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const [table, over] of good)
          out.push(await code(c, table, rowOf(table, tenant, over)));
        return out;
      });
      expect(done, id).toEqual(good.map(() => 1));
    }
  });

  it('a pair is suggested once per reason, in each tenant on its own', async () => {
    const [tenant, other] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => [
        await code(c, M, rowOf(M, tenant, pair())),
        // Another key kind or state of the same pair and reason is no second suggestion.
        await code(c, M, rowOf(M, tenant, pair({ key_kind: 'phone', state: 'dismissed' }))),
        await code(c, M, rowOf(M, tenant, pair({ reason: 'conversation_key' }))),
        await code(c, M, rowOf(M, tenant, pair({ lead_id: LOW }))),
      ]);
      expect(got, id).toEqual([1, UNIQUE, 1, 1]);
      const elsewhere = await inTenant('client', target, other, (c) =>
        code(c, M, rowOf(M, other, pair())),
      );
      expect(elsewhere, id).toBe(1);
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of ['inbox_settings', 'inbox_identity_keys', ...TABLES]) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          await c.query(text, params);
        }
        const one = async (q: string) => (await c.query(q))[0];
        return {
          settings: await one('select lead_binding, leads from tenant.inbox_settings'),
          key: await one('select source from tenant.inbox_identity_keys'),
          assessment: await one(
            `select assessed_seq, writing_seq, command_id, pending_values, pending_base_version,
                    written_values, written_version, assessment_hash, not_a_fit_code, requested_at,
                    last_run_at, error_code, updated_at = now() as updated
               from tenant.inbox_lead_assessments`,
          ),
          suggestion: await one(
            `select state, keep_lead_id, merge_cursor, decided_by, decided_at,
                    created_at = now() and updated_at = now() as dated
               from tenant.inbox_merge_suggestions`,
          ),
        };
      });
      expect(rows, id).toEqual({
        settings: { lead_binding: {}, leads: {} },
        key: { source: 'channel' },
        assessment: {
          assessed_seq: 0,
          writing_seq: null,
          command_id: null,
          pending_values: null,
          pending_base_version: null,
          written_values: {},
          written_version: null,
          assessment_hash: null,
          not_a_fit_code: null,
          requested_at: null,
          last_run_at: null,
          error_code: null,
          updated: true,
        },
        suggestion: {
          state: 'open',
          keep_lead_id: null,
          merge_cursor: {},
          decided_by: null,
          decided_at: null,
          dated: true,
        },
      });
    }
  });
});

describe('migrations 3630 and 3631 on rows that existed before them', () => {
  /** The SQL of a tenant migration, aimed at schema `probe` instead of `tenant`. */
  const probeSql = (file: string): string =>
    readFileSync(join(MIGRATIONS, file), 'utf8')
      .replace(/^select tenant_fn\.protect\(.*\);$/gm, '')
      .replaceAll('tenant.', 'probe.');

  it('keep every existing value and give the new columns their defaults', async () => {
    for (const { id, target } of tenantDatabases()) {
      const got = await withConn('migrator', target, async (c) => {
        await c.query('begin');
        try {
          await c.query('create schema probe');
          for (const f of [
            '3600_inbox_settings.sql',
            '3601_inbox_channels.sql',
            '3602_inbox_identities.sql',
            '3603_inbox_threads.sql',
            '3606_inbox_leads.sql',
            '3620_inbox_ai.sql',
            '3621_inbox_ai_turns.sql',
          ]) {
            await c.query(probeSql(f));
          }
          const [t, lead] = [newId(), newId()];
          await c.query(
            `insert into probe.inbox_settings (tenant_id, bindings, ai, version)
             values ($1::uuid, '{"lead": {"typeId": "x"}}', '{"on": true}', 3)`,
            [t],
          );
          await c.query(
            `insert into probe.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id)
             values ($1::uuid, 'email', 'ann@example.test', $2::uuid, $3::uuid)`,
            [t, newId(), lead],
          );
          // One row per outcome 3621 allows: `validate` would refuse the migration if one got lost.
          await c.query(
            `insert into probe.inbox_ai_turns (tenant_id, id, conversation_id, seq, task, outcome)
             select $1::uuid, gen_random_uuid(), $2::uuid, 1, 'inbox.reply', o
               from unnest(array['replied', 'drafted', 'after_hours', 'handoff', 'ended',
                 'not_a_fit', 'silent', 'limit', 'opted_out', 'failed']) o`,
            [t, newId()],
          );
          await c.query(probeSql('3630_inbox_leads_ai.sql'));
          await c.query(probeSql('3631_inbox_identity_keys_source.sql'));
          const one = async (q: string) => (await c.query(q))[0];
          return {
            lead,
            settings: await one(
              'select bindings, ai, version, lead_binding, leads from probe.inbox_settings',
            ),
            key: await one('select kind, value, lead_id, source from probe.inbox_identity_keys'),
            turns: await one('select count(*)::int as n from probe.inbox_ai_turns'),
            validated: await one(
              `select convalidated from pg_constraint
                where conrelid = 'probe.inbox_ai_turns'::regclass
                  and conname = 'inbox_ai_turns_outcome_check'`,
            ),
          };
        } finally {
          await c.query('rollback');
        }
      });
      expect(got, id).toEqual({
        lead: got.lead,
        settings: {
          bindings: { lead: { typeId: 'x' } },
          ai: { on: true },
          version: 3,
          lead_binding: {},
          leads: {},
        },
        key: { kind: 'email', value: 'ann@example.test', lead_id: got.lead, source: 'channel' },
        turns: { n: 10 },
        validated: { convalidated: true },
      });
    }
  });
});

describe('the shape and isolation of the two tables', () => {
  it('have their keys and indexes, no foreign key, and are protected', async () => {
    for (const { id, target } of tenantDatabases()) {
      const got = await withConn('migrator', target, async (c) => {
        const shape: Record<string, unknown> = {};
        for (const table of TABLES) {
          const indexes = await c.query<{ name: string; def: string }>(
            `select indexname::text as name, indexdef::text as def from pg_indexes
              where schemaname = 'tenant' and tablename = $1 order by indexname`,
            [table],
          );
          const [facts] = await c.query(
            `select (select count(*)::int from pg_constraint
                      where conrelid = to_regclass($1) and contype = 'f') as fks,
                    (select relrowsecurity and relforcerowsecurity from pg_class
                      where oid = to_regclass($1)) as rls`,
            [`tenant.${table}`],
          );
          shape[table] = {
            ...facts,
            indexes: indexes.map((i) =>
              i.def.replace(/^CREATE (UNIQUE )?INDEX (\S+) ON \S+ USING btree /, '$2 $1'),
            ),
          };
        }
        return shape;
      });
      expect(got, id).toEqual({
        inbox_lead_assessments: {
          fks: 0,
          rls: true,
          indexes: [
            'inbox_lead_assessments_pkey UNIQUE (tenant_id, lead_id)',
            'inbox_lead_assessments_writing_idx (tenant_id, updated_at) WHERE (writing_seq IS NOT NULL)',
          ],
        },
        inbox_merge_suggestions: {
          fks: 0,
          rls: true,
          indexes: [
            'inbox_merge_suggestions_other_idx (tenant_id, other_lead_id)',
            'inbox_merge_suggestions_pair_idx UNIQUE (tenant_id, lead_id, other_lead_id, reason)',
            'inbox_merge_suggestions_pkey UNIQUE (tenant_id, id)',
            'inbox_merge_suggestions_state_idx (tenant_id, state, updated_at)',
          ],
        },
      });
    }
  });

  it('a suggestion has no column for the shared key itself', async () => {
    for (const { id, target } of tenantDatabases()) {
      const columns = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select attname::text as name from pg_attribute
            where attrelid = 'tenant.inbox_merge_suggestions'::regclass and attnum > 0
              and not attisdropped order by attnum`,
        ),
      );
      expect(
        columns.map((x) => x.name),
        id,
      ).toEqual([
        'tenant_id',
        'id',
        'type_id',
        'lead_id',
        'other_lead_id',
        'reason',
        'key_kind',
        'state',
        'keep_lead_id',
        'merge_cursor',
        'decided_by',
        'decided_at',
        'created_at',
        'updated_at',
      ]);
    }
  });

  it.each(TABLES)(
    '%s: a row of tenant A is invisible to B, and B cannot write it',
    async (table) => {
      const [a, b] = [newTenantId(), newTenantId()];
      for (const { id, target } of tenantDatabases()) {
        const count = (tenant: string) =>
          inTenant('client', target, tenant, (c) =>
            countOrCode(c, `select count(*)::int as n from tenant.${table}`),
          );
        await inTenant(
          'client',
          target,
          a,
          async (c) => {
            const { text, params } = insertSql(table, rowOf(table, a));
            await c.query(text, params);
          },
          true,
        );
        try {
          expect(await count(a), id).toBe(1);
          expect(await count(b), id).toBe(0);
          const got = await inTenant('client', target, b, async (c) => ({
            insert: await code(c, table, rowOf(table, a)),
            update: await countOrCode(
              c,
              `with u as (update tenant.${table} set updated_at = now() returning 1)
             select count(*)::int as n from u`,
            ),
            remove: await countOrCode(
              c,
              `with d as (delete from tenant.${table} returning 1) select count(*)::int as n from d`,
            ),
          }));
          expect(got, id).toEqual({ insert: DENIED, update: 0, remove: 0 });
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
    },
  );
});

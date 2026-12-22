// T11DS01: the tables of design part 11, 3.4 (`1110_fleet_health.sql`), read from the catalog:
// every column with its type, nullability and default, the checks, the indexes (the partial
// unique `alerts_open_key_idx` among them), the `on delete cascade` of `tenant_health`, and the
// verbs erp_admin has. Nothing is written.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

type Column = [name: string, type: string, nullable: boolean, defaultValue: string | null];

const TABLES: Record<string, Column[]> = {
  tenant_health: [
    ['tenant_id', 'uuid', false, null],
    ['refreshed_at', 'timestamp with time zone', false, null],
    ['state', 'text', false, null],
    ['reasons', 'jsonb', false, "'[]'::jsonb"],
    ['last_active_day', 'date', true, null],
    ['api_calls_7d', 'bigint', false, '0'],
    ['api_errors_7d', 'bigint', false, '0'],
    ['emails_30d', 'bigint', false, '0'],
    ['ai_tokens_30d', 'bigint', false, '0'],
    ['records', 'bigint', true, null],
    ['seats', 'integer', true, null],
    ['storage_bytes', 'bigint', true, null],
    ['open_job_failures', 'integer', false, '0'],
    ['config_version', 'integer', true, null],
    ['pins', 'jsonb', false, "'[]'::jsonb"],
  ],
  alerts: [
    ['id', 'uuid', false, null],
    ['key', 'text', false, null],
    ['rule', 'text', false, null],
    ['severity', 'text', false, null],
    ['code', 'text', false, null],
    ['subject_kind', 'text', false, null],
    ['subject_id', 'text', true, null],
    ['params', 'jsonb', false, "'{}'::jsonb"],
    ['first_seen_at', 'timestamp with time zone', false, 'now()'],
    ['last_seen_at', 'timestamp with time zone', false, 'now()'],
    ['resolved_at', 'timestamp with time zone', true, null],
    ['acknowledged_at', 'timestamp with time zone', true, null],
    ['acknowledged_by', 'uuid', true, null],
    ['notified_at', 'timestamp with time zone', true, null],
  ],
  isolation_checks: [
    ['id', 'uuid', false, null],
    ['checked_at', 'timestamp with time zone', false, 'now()'],
    ['ok', 'boolean', false, null],
    ['duration_ms', 'integer', false, null],
    ['databases', 'jsonb', false, null],
  ],
};

const catalog = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('admin', 'platform', (c) => c.query<R>(text, params));

describe('the fleet tables of 1110_fleet_health.sql', () => {
  it('have exactly the columns of design 3.4, in order', async () => {
    const rows = await catalog<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `select table_name::text, column_name::text, data_type::text, is_nullable::text,
              column_default::text
         from information_schema.columns
        where table_schema = 'platform' and table_name = any($1::text[])
        order by table_name, ordinal_position`,
      [Object.keys(TABLES)],
    );
    for (const [table, columns] of Object.entries(TABLES)) {
      const actual = rows
        .filter((r) => r.table_name === table)
        .map((r) => [r.column_name, r.data_type, r.is_nullable === 'YES', r.column_default]);
      expect(actual, table).toEqual(columns);
    }
  });

  it('have their primary keys and checks', async () => {
    const rows = await catalog<{ table: string; type: string; def: string }>(
      `select c.conrelid::regclass::text as table, c.contype::text as type,
              pg_get_constraintdef(c.oid) as def
         from pg_constraint c
        where c.conrelid = any(array['platform.tenant_health', 'platform.alerts',
                                     'platform.isolation_checks']::regclass[])
        order by 1, 2, 3`,
    );
    const of = (table: string, type: string) =>
      rows.filter((r) => r.table === `platform.${table}` && r.type === type).map((r) => r.def);
    expect(of('tenant_health', 'p')).toEqual(['PRIMARY KEY (tenant_id)']);
    expect(of('alerts', 'p')).toEqual(['PRIMARY KEY (id)']);
    expect(of('isolation_checks', 'p')).toEqual(['PRIMARY KEY (id)']);
    const healthChecks = of('tenant_health', 'c').join('\n');
    expect(healthChecks).toContain("'ok'::text, 'watch'::text, 'bad'::text");
    expect(healthChecks).toContain("jsonb_typeof(reasons) = 'array'::text");
    const alertChecks = of('alerts', 'c').join('\n');
    expect(alertChecks).toContain("'info'::text, 'warning'::text, 'critical'::text");
    expect(alertChecks).toContain(
      "'platform'::text, 'database'::text, 'tenant'::text, 'rollout'::text, 'operation'::text",
    );
    expect(of('isolation_checks', 'c')).toEqual([]);
  });

  it('tenant_health goes with its tenant: a foreign key with on delete cascade', async () => {
    const rows = await catalog<{ target: string; columns: string; on_delete: string }>(
      `select c.confrelid::regclass::text as target, pg_get_constraintdef(c.oid) as columns,
              c.confdeltype::text as on_delete
         from pg_constraint c
        where c.conrelid = 'platform.tenant_health'::regclass and c.contype = 'f'`,
    );
    expect(rows).toEqual([
      {
        target: 'platform.tenants',
        columns: 'FOREIGN KEY (tenant_id) REFERENCES platform.tenants(id) ON DELETE CASCADE',
        on_delete: 'c',
      },
    ]);
    // alerts and isolation_checks name no tenant: no foreign key.
    const others = await catalog<{ n: number }>(
      `select count(*)::int as n from pg_constraint
        where contype = 'f'
          and conrelid = any(array['platform.alerts', 'platform.isolation_checks']::regclass[])`,
    );
    expect(others).toEqual([{ n: 0 }]);
  });

  it('have their indexes: alerts_open_key_idx is unique on key where resolved_at is null', async () => {
    const rows = await catalog<{ table: string; def: string }>(
      `select tablename::text as table, regexp_replace(indexdef, '^.* USING ', '') as def
         from pg_indexes
        where schemaname = 'platform'
          and tablename = any(array['tenant_health', 'alerts', 'isolation_checks'])
        order by 1, 2`,
    );
    expect(rows).toEqual([
      { table: 'alerts', def: 'btree (id)' },
      { table: 'alerts', def: 'btree (key) WHERE (resolved_at IS NULL)' },
      { table: 'alerts', def: 'btree (resolved_at, last_seen_at DESC)' },
      { table: 'isolation_checks', def: 'btree (id)' },
      { table: 'tenant_health', def: 'btree (state, tenant_id)' },
      { table: 'tenant_health', def: 'btree (tenant_id)' },
    ]);
    const [open] = await catalog<{ def: string }>(
      `select indexdef as def from pg_indexes
        where schemaname = 'platform' and indexname = 'alerts_open_key_idx'`,
    );
    expect(open?.def).toBe(
      'CREATE UNIQUE INDEX alerts_open_key_idx ON platform.alerts USING btree (key) WHERE (resolved_at IS NULL)',
    );
  });

  it('erp_admin has the verbs of the default privileges; erp_client has none', async () => {
    const rows = await catalog<{ table: string; role: string; verbs: string }>(
      `select t as table, r as role,
              concat_ws(',',
                case when has_table_privilege(r, 'platform.' || t, 'select') then 'select' end,
                case when has_table_privilege(r, 'platform.' || t, 'insert') then 'insert' end,
                case when has_table_privilege(r, 'platform.' || t, 'update') then 'update' end,
                case when has_table_privilege(r, 'platform.' || t, 'delete') then 'delete' end
              ) as verbs
         from unnest(array['tenant_health', 'alerts', 'isolation_checks']) t,
              unnest(array['erp_admin', 'erp_client']) r
        order by 1, 2`,
    );
    for (const table of Object.keys(TABLES)) {
      expect(rows.find((r) => r.table === table && r.role === 'erp_admin')?.verbs).toBe(
        'select,insert,update,delete',
      );
      expect(rows.find((r) => r.table === table && r.role === 'erp_client')?.verbs).toBe('');
    }
  });
});

// T11ES01: the tables of design part 11, 3.5 (`1115_rollouts.sql`), read from the catalog: every
// column with its type, nullability and default, the checks, the keys, the indexes, the verbs
// erp_admin has; then the open-rollout index (one open rollout per template, another after
// `cancelled`) and the foreign key `(template_id, target_version)`, on a template of this file's
// own, deleted afterwards.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Column = [name: string, type: string, nullable: boolean, defaultValue: string | null];

const TZ = 'timestamp with time zone';
const TABLES: Record<string, Column[]> = {
  rollouts: [
    ['id', 'uuid', false, null],
    ['template_id', 'uuid', false, null],
    ['target_version', 'integer', false, null],
    ['state', 'text', false, null],
    ['selector', 'jsonb', false, "'{}'::jsonb"],
    ['wave_sizes', 'ARRAY', false, "'{10,50,250}'::integer[]"],
    ['observe_minutes', 'integer', false, '30'],
    ['max_failures', 'integer', false, '0'],
    ['error_threshold', 'integer', false, '5'],
    ['current_wave', 'integer', true, null],
    ['wave_done_at', TZ, true, null],
    ['pause_reason', 'text', true, null],
    ['note', 'text', true, null],
    ['cursor', 'jsonb', false, "'{}'::jsonb"],
    ['created_by', 'uuid', false, null],
    ['created_at', TZ, false, 'now()'],
    ['planned_at', TZ, true, null],
    ['started_at', TZ, true, null],
    ['finished_at', TZ, true, null],
    ['lease_until', TZ, true, null],
    // 1208 (T12HS10): one-off upgrades.
    ['one_off', 'boolean', false, 'false'],
    ['choices', 'jsonb', true, null],
  ],
  rollout_targets: [
    ['rollout_id', 'uuid', false, null],
    ['tenant_id', 'uuid', false, null],
    ['wave', 'integer', true, null],
    ['state', 'text', false, null],
    ['from_version', 'integer', true, null],
    ['summary', 'jsonb', true, null],
    ['issues', 'jsonb', true, null],
    ['error_code', 'text', true, null],
    ['error_message', 'text', true, null],
    ['config_version', 'integer', true, null],
    ['errors_at_apply', 'bigint', true, null],
    ['planned_at', TZ, true, null],
    ['applied_at', TZ, true, null],
    ['outcome', 'jsonb', true, null],
  ],
  change_sets: [
    ['id', 'uuid', false, null],
    ['name', 'text', false, null],
    ['ops', 'jsonb', false, null],
    ['created_by', 'uuid', false, null],
    ['created_at', TZ, false, 'now()'],
  ],
  change_set_runs: [
    ['change_set_id', 'uuid', false, null],
    ['template_id', 'uuid', false, null],
    ['state', 'text', false, null],
    ['version', 'integer', true, null],
    ['code', 'text', true, null],
    ['issues', 'jsonb', true, null],
    ['applied_by', 'uuid', false, null],
    ['applied_at', TZ, false, 'now()'],
  ],
};
const NAMES = Object.keys(TABLES);
const REGCLASSES = NAMES.map((t) => `platform.${t}`);

const catalog = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('admin', 'platform', (c) => c.query<R>(text, params));
const asMigrator = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const SUFFIX = newId().replaceAll('-', '').slice(-10);
let templateId = '';
const rollouts: string[] = [];

/** Inserts a rollout of version 1 of this file's template in `state`; resolves its id. */
async function insertRollout(state: string, version = 1): Promise<string> {
  const id = newId();
  rollouts.push(id);
  await asMigrator(
    `insert into platform.rollouts (id, template_id, target_version, state, created_by)
     values ($1::uuid, $2::uuid, $3::int, $4, $5::uuid)`,
    [id, templateId, version, state, newId()],
  );
  return id;
}
const failsWith = async (run: Promise<unknown>): Promise<string> => {
  try {
    await run;
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
  return 'ok';
};

beforeAll(async () => {
  templateId = newId();
  await asMigrator('insert into platform.templates (id, key, name) values ($1::uuid, $2, $2)', [
    templateId,
    `t11e_schema_${SUFFIX}`,
  ]);
  await asMigrator(
    `insert into platform.template_versions (template_id, version, status, doc, published_at)
     values ($1::uuid, 1, 'published', $2::jsonb, now())`,
    [templateId, JSON.stringify({ schemaVersion: 2, objects: [] })],
  );
});

afterAll(async () => {
  await asMigrator('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [
    rollouts,
  ]);
  await asMigrator('delete from platform.rollouts where id = any($1::uuid[])', [rollouts]);
});

describe('the rollout tables of 1115_rollouts.sql', () => {
  it('have exactly the columns of design 3.5, in order', async () => {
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
      [NAMES],
    );
    for (const [table, columns] of Object.entries(TABLES)) {
      const actual = rows
        .filter((r) => r.table_name === table)
        .map((r) => [r.column_name, r.data_type, r.is_nullable === 'YES', r.column_default]);
      expect(actual, table).toEqual(columns);
    }
  });

  it('have their keys, checks and foreign keys', async () => {
    const rows = await catalog<{ table: string; type: string; def: string }>(
      `select c.conrelid::regclass::text as table, c.contype::text as type,
              pg_get_constraintdef(c.oid) as def
         from pg_constraint c
        where c.conrelid = any($1::regclass[])
        order by 1, 2, 3`,
      [REGCLASSES],
    );
    const of = (table: string, type: string) =>
      rows.filter((r) => r.table === `platform.${table}` && r.type === type).map((r) => r.def);
    expect(of('rollouts', 'p')).toEqual(['PRIMARY KEY (id)']);
    expect(of('rollout_targets', 'p')).toEqual(['PRIMARY KEY (rollout_id, tenant_id)']);
    expect(of('change_sets', 'p')).toEqual(['PRIMARY KEY (id)']);
    expect(of('change_set_runs', 'p')).toEqual(['PRIMARY KEY (change_set_id, template_id)']);

    const rolloutChecks = of('rollouts', 'c').join('\n');
    expect(rolloutChecks).toContain(
      "'planning'::text, 'ready'::text, 'empty'::text, 'running'::text, 'paused'::text, 'done'::text, 'cancelled'::text",
    );
    expect(rolloutChecks).toContain('observe_minutes >= 0');
    expect(rolloutChecks).toContain('observe_minutes <= 1440');
    expect(rolloutChecks).toContain('max_failures >= 0');
    expect(rolloutChecks).toContain('error_threshold >= 1');
    expect(of('rollout_targets', 'c').join('\n')).toContain(
      "'pending'::text, 'planned'::text, 'blocked'::text, 'skipped'::text, 'applying'::text, 'applied'::text, 'failed'::text, 'rolled_back'::text",
    );
    expect(of('change_sets', 'c').join('\n')).toContain("jsonb_typeof(ops) = 'array'::text");
    expect(of('change_set_runs', 'c').join('\n')).toContain(
      "'applied'::text, 'failed'::text, 'skipped'::text",
    );

    expect(of('rollouts', 'f')).toEqual([
      'FOREIGN KEY (template_id) REFERENCES platform.templates(id)',
      'FOREIGN KEY (template_id, target_version) REFERENCES platform.template_versions(template_id, version)',
    ]);
    // A target names a tenant without a foreign key: its row outlives the tenant.
    expect(of('rollout_targets', 'f')).toEqual([
      'FOREIGN KEY (rollout_id) REFERENCES platform.rollouts(id)',
    ]);
    expect(of('change_sets', 'f')).toEqual([]);
    expect(of('change_set_runs', 'f')).toEqual([
      'FOREIGN KEY (change_set_id) REFERENCES platform.change_sets(id)',
      'FOREIGN KEY (template_id) REFERENCES platform.templates(id)',
    ]);
  });

  it('have their indexes: one open rollout in waves per template, the list order, targets by wave', async () => {
    const rows = await catalog<{ name: string; def: string }>(
      `select indexname::text as name, regexp_replace(indexdef, '^.* USING ', '') as def
         from pg_indexes
        where schemaname = 'platform' and tablename = any($1::text[])
        order by 1`,
      [NAMES],
    );
    expect(rows).toEqual([
      { name: 'change_set_runs_pkey', def: 'btree (change_set_id, template_id)' },
      { name: 'change_sets_pkey', def: 'btree (id)' },
      { name: 'rollout_targets_pkey', def: 'btree (rollout_id, tenant_id)' },
      { name: 'rollout_targets_wave_idx', def: 'btree (rollout_id, wave, state)' },
      { name: 'rollouts_created_idx', def: 'btree (created_at DESC, id DESC)' },
      {
        name: 'rollouts_open_waves_idx',
        def: "btree (template_id) WHERE ((state = ANY (ARRAY['planning'::text, 'ready'::text, 'running'::text, 'paused'::text])) AND (NOT one_off))",
      },
      { name: 'rollouts_pkey', def: 'btree (id)' },
    ]);
    const [open] = await catalog<{ unique: boolean }>(
      `select indisunique as unique from pg_index
        where indexrelid = 'platform.rollouts_open_waves_idx'::regclass`,
    );
    expect(open?.unique).toBe(true);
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
         from unnest($1::text[]) t, unnest(array['erp_admin', 'erp_client']) r
        order by 1, 2`,
      [NAMES],
    );
    for (const table of NAMES) {
      expect(rows.find((r) => r.table === table && r.role === 'erp_admin')?.verbs, table).toBe(
        'select,insert,update,delete',
      );
      expect(rows.find((r) => r.table === table && r.role === 'erp_client')?.verbs, table).toBe('');
    }
  });

  it('a new rollout takes the defaults of 3.5', async () => {
    const id = await insertRollout('planning');
    const [row] = await asMigrator<Record<string, unknown>>(
      `select selector, wave_sizes, observe_minutes, max_failures, error_threshold, cursor,
              created_at is not null as created, current_wave, lease_until
         from platform.rollouts where id = $1::uuid`,
      [id],
    );
    expect(row).toEqual({
      selector: {},
      wave_sizes: [10, 50, 250],
      observe_minutes: 30,
      max_failures: 0,
      error_threshold: 5,
      cursor: {},
      created: true,
      current_wave: null,
      lease_until: null,
    });
    await asMigrator(`update platform.rollouts set state = 'cancelled' where id = $1::uuid`, [id]);
  });

  it('the open-rollout index refuses a second open rollout of a template and allows one after cancelled', async () => {
    const first = await insertRollout('planning');
    for (const state of ['planning', 'ready', 'running', 'paused']) {
      expect(await failsWith(insertRollout(state)), state).toBe('23505');
    }
    // Closed rollouts of the template do not count.
    for (const state of ['empty', 'done', 'cancelled']) {
      expect(await failsWith(insertRollout(state)), state).toBe('ok');
    }
    await asMigrator(`update platform.rollouts set state = 'cancelled' where id = $1::uuid`, [
      first,
    ]);
    const next = await insertRollout('ready');
    expect(await failsWith(insertRollout('planning'))).toBe('23505');
    await asMigrator(`update platform.rollouts set state = 'cancelled' where id = $1::uuid`, [
      next,
    ]);
  });

  it('refuses a version the template does not have, and values outside the checks', async () => {
    // The foreign key (template_id, target_version): version 2 does not exist.
    expect(await failsWith(insertRollout('cancelled', 2))).toBe('23503');
    const bad = async (column: string, value: unknown) => {
      const id = newId();
      rollouts.push(id);
      return failsWith(
        asMigrator(
          `insert into platform.rollouts (id, template_id, target_version, state, created_by, ${column})
           values ($1::uuid, $2::uuid, 1, 'cancelled', $3::uuid, $4)`,
          [id, templateId, newId(), value],
        ),
      );
    };
    expect(await bad('observe_minutes', 1441)).toBe('23514');
    expect(await bad('observe_minutes', -1)).toBe('23514');
    expect(await bad('max_failures', -1)).toBe('23514');
    expect(await bad('error_threshold', 0)).toBe('23514');
    expect(await failsWith(insertRollout('started'))).toBe('23514');
    const target = await failsWith(
      asMigrator(
        `insert into platform.rollout_targets (rollout_id, tenant_id, state)
         values ($1::uuid, $2::uuid, 'done')`,
        [rollouts[0], newId()],
      ),
    );
    expect(target).toBe('23514');
  });
});

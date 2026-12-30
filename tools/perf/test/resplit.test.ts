// `pnpm perf:seed --resplit` and the start of a fresh seed (T02BS18): `resetSplit` puts a seeded
// data set back before the split, so the next `pnpm db:online --target perf` moves every tenant
// again. It sets the records default to `legacy`, empties the split tables and the state, dirty
// and counts tables, and removes the progress of the online step `0250_records_split` (its row of
// `meta.online_steps` and its tenant cursor); the old tables keep their rows and entries, and
// every other step and cursor stays. The database case runs on a scratch database that this file
// creates (one database for platform and tenant tables, as `erp_perf` is) and drops.
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import { connect, defaultMigrationsDir, migrate } from '../../../packages/db/src/migrate.ts';
import {
  closeConnections,
  createFromScratchTemplate,
  restoreProcessEnv,
} from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import {
  RESPLIT_TABLES,
  resetSplit,
  resetSplitStatements,
  SPLIT_CURSOR,
  SPLIT_STEP_ID,
} from '../seed.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const SCRATCH_TIMEOUT_MS = 180_000;
const created: string[] = [];

afterAll(() => {
  for (const name of created) psql(`drop database if exists "${name}" with (force)`);
});

/**
 * A migrated scratch database owned by erp_migrator, and the migrator's URL of it: a copy of the
 * run's scratch template, else a new database migrated here.
 */
async function scratch(): Promise<{ name: string; url: string }> {
  const name = `erp_t02b_resplit_${randomBytes(4).toString('hex')}`;
  const copied = createFromScratchTemplate(name, (sql) => psql(sql));
  if (!copied) psql(`create database "${name}" owner erp_migrator`);
  created.push(name);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(localDbEnv('test'))) {
    if (!key.endsWith('URL') || typeof value !== 'string') continue;
    const url = new URL(value);
    url.pathname = `/${name}`;
    env[key] = url.toString();
  }
  if (!copied) {
    await migrate({ env, migrationsDir: defaultMigrationsDir, log: () => {}, retryPauseMs: 50 });
  }
  return { name, url: env.MIGRATOR_PLATFORM_DATABASE_URL as string };
}

const count = (db: string, table: string): number =>
  Number(psql(`select count(*) from ${table}`, { db }));

describe('the reset of a split data set', () => {
  it('names exactly the tables of the split, the state, the noted ids and the counts', () => {
    expect([...RESPLIT_TABLES].sort()).toEqual(
      [
        'tenant.record_counts',
        'tenant.record_index_v2',
        'tenant.records_copy_dirty',
        'tenant.records_v2',
        'tenant.storage_state',
      ].sort(),
    );
    const texts = resetSplitStatements().map((s) => s.text);
    // The old tables and the ready state rows of the index are never named.
    for (const kept of ['tenant.records ', 'tenant.record_index ', 'tenant.record_index_fields']) {
      expect(texts.some((t) => `${t} `.includes(kept))).toBe(false);
    }
    expect(SPLIT_STEP_ID).toBe('0250_records_split');
    expect(SPLIT_CURSOR).toBe('online:meta:0250_records_split');
  });

  it(
    'sets legacy, empties the split and its bookkeeping, clears the step, keeps the old tables',
    async () => {
      const { name, url } = await scratch();
      const t = '0190f0a0-0000-7000-8000-000000000001';
      const type = '0190f0a0-0000-7000-8000-000000000002';
      const field = '0190f0a0-0000-7000-8000-000000000003';
      const rec = '0190f0a0-0000-7000-8000-000000000004';
      // A data set as the seed and one split leave it (the superuser sees past the row security).
      // The old rows go in while the default is `legacy`, as the seed writes them.
      psql(`update storage.defaults set value = 'legacy' where key = 'records'`, { db: name });
      psql(
        `insert into tenant.records (tenant_id, id, type_id) values ('${t}', '${rec}', '${type}');
         insert into tenant.record_index (tenant_id, type_id, record_id, field_id, v_num)
           values ('${t}', '${type}', '${rec}', '${field}', 1);
         insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
           values ('${t}', '${type}', '${field}', true, now());
         insert into tenant.records_v2 (tenant_id, id, type_id) values ('${t}', '${rec}', '${type}');
         insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, v_num)
           values ('${t}', '${type}', '${rec}', '${field}', 1);
         insert into tenant.storage_state (tenant_id, key, value) values ('${t}', 'records', 'split');
         insert into tenant.records_copy_dirty (tenant_id, id) values ('${t}', '${rec}');
         insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
           values ('${t}', '${type}', 1, now());
         update storage.defaults set value = 'split' where key = 'records';
         insert into meta.online_steps (id, status, state)
           values ('${SPLIT_STEP_ID}', 'done', '{"v":1}'), ('0001_other_step', 'done', null)
           on conflict (id) do update set status = excluded.status, state = excluded.state;
         insert into platform.job_cursors (name, cursor)
           values ('${SPLIT_CURSOR}', '${t}'), ('online:meta:0001_other_step', 'kept');`,
        { db: name },
      );
      for (const table of RESPLIT_TABLES) expect(count(name, table)).toBe(1);

      const sql = connect(url);
      try {
        await resetSplit(sql);
        const [who] = await sql.unsafe('select current_user as u');
        expect(who?.u).toBe('erp_migrator');
      } finally {
        await sql.end({ timeout: 5 });
      }

      expect(psql(`select value from storage.defaults where key = 'records'`, { db: name })).toBe(
        'legacy',
      );
      for (const table of RESPLIT_TABLES) expect(count(name, table)).toBe(0);
      for (const kept of ['tenant.records', 'tenant.record_index', 'tenant.record_index_fields']) {
        expect(count(name, kept)).toBe(1);
      }
      expect(psql('select id from meta.online_steps order by id', { db: name })).toBe(
        '0001_other_step',
      );
      expect(
        psql("select name || '=' || cursor from platform.job_cursors order by name", { db: name }),
      ).toBe('online:meta:0001_other_step=kept');
    },
    SCRATCH_TIMEOUT_MS,
  );
});

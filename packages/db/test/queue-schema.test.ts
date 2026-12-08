// T02AS01: the queue's schema comes from the migration file only, and the file is exactly what
// the pinned pg-boss package produces (minus its own BEGIN and COMMIT).
import { readFileSync } from 'node:fs';
import { getConstructionPlans } from 'pg-boss';
import { describe, expect, it } from 'vitest';
import { queueSchemaSql } from '../src/queue-schema.ts';
import { tenantDatabases, withConn } from '../src/testing.ts';

const plan = getConstructionPlans('pgboss', { createSchema: true });
const installedVersion = /INSERT INTO pgboss\.version\(version\) VALUES \('(\d+)'\)/.exec(
  plan,
)?.[1];

describe('queue schema (pg-boss)', () => {
  it('migration 0200 equals queueSchemaSql() byte for byte', () => {
    const file = readFileSync(
      new URL('../migrations/tenant/0200_jobs_queue.sql', import.meta.url),
      'utf8',
    );
    expect(file).toBe(queueSchemaSql());
    expect(file).not.toMatch(/erp:no-transaction/);
    expect(file).not.toMatch(/^\s*(BEGIN|COMMIT);/m);
  });

  it('the plan of the installed package starts with BEGIN; and ends with COMMIT;', () => {
    expect(plan.trim().startsWith('BEGIN;')).toBe(true);
    expect(plan.trim().endsWith('COMMIT;')).toBe(true);
    expect(installedVersion).toMatch(/^\d+$/);
  });

  it('the text is the same on every call', () => {
    expect(queueSchemaSql()).toBe(queueSchemaSql());
  });

  for (const db of tenantDatabases()) {
    it(`database ${db.id}: schema pgboss is owned by erp_migrator, at the package's version`, async () => {
      await withConn('migrator', db.target, async (conn) => {
        const owner = await conn.query<{ owner: string }>(
          `select pg_get_userbyid(nspowner)::text as owner from pg_namespace where nspname = 'pgboss'`,
        );
        expect(owner).toEqual([{ owner: 'erp_migrator' }]);
        const version = await conn.query<{ version: number | string }>(
          'select version from pgboss.version',
        );
        expect(version.map((r) => String(r.version))).toEqual([installedVersion]);
      });
    });

    it(`database ${db.id}: no function of pgboss is executable by PUBLIC`, async () => {
      await withConn('migrator', db.target, async (conn) => {
        const rows = await conn.query<{ name: string; open: boolean }>(
          `select p.oid::regprocedure::text as name,
                  has_function_privilege('public', p.oid, 'EXECUTE') as open
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'pgboss'`,
        );
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.filter((r) => r.open)).toEqual([]);
      });
    });
  }
});

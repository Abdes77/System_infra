// T11AS01: the flag `logs` of `lifecycle.settings` (docs/design/part-11.md 2.3, section 3.1,
// `1120_lifecycle_schema.sql`). A database migrated from empty starts on the dated tables (`v2`);
// one whose `tenant.audit_log` held a row before `1120` stays `legacy`, even when the row was
// deleted again (the table keeps its pages), and waits for the switch (T11AS07). Every case runs
// on scratch databases of `./scratch.ts`; the shared test database is never touched.
import { describe, expect, it } from 'vitest';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from './scratch.ts';

const NEXT = '1120_lifecycle_schema.sql';
const dbs = scratchDatabases('erp_t11a_flag_');
const AUDIT_ROW = `insert into tenant.audit_log (tenant_id, id, action, object_kind, object_id)
  values (gen_random_uuid(), gen_random_uuid(), 'test.create', 'test', 'x')`;
const FLAG = `select value from lifecycle.settings where key = 'logs'`;

describe('1120: the flag logs of a tenant database', () => {
  it(
    'is v2 on a database migrated from empty, and another run changes nothing',
    async () => {
      const db = dbs.create();
      const first = await db.migrate();
      expect(first.applied.map((a) => a.name)).toContain(NEXT);
      expect(db.psql(FLAG)).toBe('v2');
      expect(db.psql(`select count(*) from lifecycle.settings`)).toBe('1');
      const again = await db.migrate();
      expect(again.applied).toEqual([]);
      expect(db.psql(FLAG)).toBe('v2');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'is legacy when tenant.audit_log held a row before 1120',
    async () => {
      const db = dbs.create();
      await db.migrate({ before: NEXT });
      expect(db.psql(`select to_regclass('lifecycle.settings') is null`)).toBe('t');
      db.psql(AUDIT_ROW);
      const rest = await db.migrate();
      expect(rest.applied.map((a) => a.name)).toEqual(
        expect.arrayContaining([NEXT, '1121_audit_log_v2.sql', '1122_outbox_v2.sql']),
      );
      expect(db.psql(FLAG)).toBe('legacy');
      // The old row stays where it was; the new tables start empty.
      expect(db.psql(`select count(*) from tenant.audit_log`)).toBe('1');
      expect(db.psql(`select count(*) from tenant.audit_log_v2`)).toBe('0');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'is legacy when the only row of tenant.audit_log was deleted before 1120',
    async () => {
      const db = dbs.create();
      await db.migrate({ before: NEXT });
      db.psql(AUDIT_ROW);
      db.psql('delete from tenant.audit_log');
      expect(Number(db.psql(`select pg_relation_size('tenant.audit_log')`))).toBeGreaterThan(0);
      await db.migrate();
      expect(db.psql(FLAG)).toBe('legacy');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'is v2 when only other tables held rows before 1120',
    async () => {
      const db = dbs.create();
      await db.migrate({ before: NEXT });
      db.psql(`insert into tenant.outbox (tenant_id, id, topic, payload)
               values (gen_random_uuid(), gen_random_uuid(), 'test.created', '{}')`);
      await db.migrate();
      expect(db.psql(FLAG)).toBe('v2');
    },
    SCRATCH_TIMEOUT_MS,
  );
});

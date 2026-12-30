// `pnpm test:moved` (docs/contracts/tenancy.md §9). The ordinary run has no tenant whose sample type
// moved, so this file starts a short moved run of itself: there it holds the cases that need one,
// here it reads what became of them, and looks for the table after that run.
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { getTenantDb, type TestTenant } from '../../packages/db/src/index.ts';
import {
  createTestTenant,
  movedSampleTable,
  purgeTenant,
  testRecordPlacement,
  withConn,
} from '../../packages/db/src/testing.ts';
import {
  insertRawRecord,
  recordTablesOf,
  sampleSchema,
  testFieldText,
  testRecordTable,
} from '../../packages/records/src/testing.ts';
import { movedRunEnv, runsOf } from '../test/moved.mjs';
import { movedPlacementRun } from './global-setup.mjs';
import { root, TEST_LOCKS } from './lib.mjs';
import { movedSamplePlan } from './moved-sample.ts';

const READS = 'a test tenant of the moved run reads its sample records from the generated table';
const SHARED = 'a tenant made with the option shared does not';
const type = sampleSchema().types.find((t) => t.storage === 'json');
if (!type) throw new Error('no sample json type');
const text = type.fields[0]?.id as string;
const table = movedSampleTable(type.id);

if (testRecordPlacement() === 'moved') {
  describe('in the moved run', () => {
    const tenants: TestTenant[] = [];
    const tenantOf = async (...opts: Parameters<typeof createTestTenant>) => {
      const tenant = await createTestTenant(...opts);
      tenants.push(tenant);
      return getTenantDb(tenant.tenantId);
    };
    afterAll(async () => {
      for (const t of tenants) await purgeTenant(t.tenantId);
    });
    const count = (db: ReturnType<typeof getTenantDb>, from: string) =>
      db.read(async (tx) => {
        const [row] = await tx.query<{ n: number }>(`select count(*)::int as n from ${from}`);
        return row?.n;
      });

    it(READS, async () => {
      const [db, other] = [await tenantOf(), await tenantOf()];
      expect((await recordTablesOf(db)).records).toBe(`tenant.${table}`);
      expect(testRecordTable()).toBe(`tenant.${table}`);
      const row = await insertRawRecord(db, type.id, { [text]: 'Own table' });
      const found = await db.read((tx) =>
        tx.query(`select id::text, ${testFieldText(text)} as value from ${testRecordTable()}`),
      );
      expect(found).toEqual([{ id: row.id, value: 'Own table' }]);
      expect(await count(db, 'tenant.records_v2')).toBe(0);
      // The table is one for all test tenants; row security keeps them apart.
      expect(await count(other, testRecordTable())).toBe(0);
    });

    it(SHARED, async () => {
      const db = await tenantOf({ placement: 'shared' });
      expect((await recordTablesOf(db)).records).toBe('tenant.records_v2');
      await insertRawRecord(db, type.id, { [text]: 'Shared table' });
      expect(await count(db, 'tenant.records_v2')).toBe(1);
      expect(await count(db, testRecordTable())).toBe(0);
    });
  });
} else {
  describe('a short moved run', () => {
    const proof = `.tmp/test-moved-child-${process.pid}`;
    let output = '';
    let exitCode: number | null = null;
    /** The state of each case of the run, by title. */
    let cases = new Map<string, string>();

    beforeAll(async () => {
      // Without the marks of this worker, which the new Vitest would take for its own.
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')),
      );
      const args = [
        'tools/test/moved.mjs',
        'tools/db/moved-sample.test.ts',
        `--proof=${proof}.json`,
      ];
      const child = spawn(process.execPath, args, { cwd: root, env });
      for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding('utf8').on('data', (part) => {
          output += part;
        });
      }
      exitCode = await new Promise((done) => child.on('close', done));
      const report = JSON.parse(readFileSync(join(root, proof, '1.json'), 'utf8'));
      cases = new Map(
        report.testResults.flatMap((f: { assertionResults: { title: string; status: string }[] }) =>
          f.assertionResults.map((t) => [t.title, t.status]),
        ),
      );
    }, 240_000);

    afterAll(() => {
      rmSync(join(root, proof), { recursive: true, force: true });
      rmSync(join(root, `${proof}.json`), { force: true });
    });

    it(READS, () => {
      expect(cases.get(READS), output).toBe('passed');
      expect(exitCode, output).toBe(0);
    });

    it(SHARED, () => {
      expect(cases.get(SHARED), output).toBe('passed');
    });

    it('the table is gone after the run', async () => {
      expect(output).toContain('global setup: ok');
      // The table of a run beside this one stays until that run ends.
      const [row] = await withConn(
        'migrator',
        'tenant',
        (conn) =>
          conn.query<{ found: boolean; used: boolean }>(
            `select to_regclass($1) is not null as found,
                    exists (select from pg_locks l join pg_database d on d.oid = l.database
                             where d.datname = current_database() and l.locktype = 'advisory'
                               and l.classid = $2 and l.objid = $3 and l.objsubid = 2) as used`,
            [`tenant.${table}`, TEST_LOCKS.namespace, TEST_LOCKS.movedSample],
          ),
        localDbEnv('moved'),
      );
      expect(row?.found).toBe(row?.used);
    });
  });
}

describe('what a moved run is', () => {
  it('plans a column for each of the fourteen fields and an index for the kinds that have one', () => {
    const { columns } = movedSamplePlan();
    expect(columns.map((c) => c.fieldId)).toEqual(type.fields.map((f) => f.id));
    const bare = type.fields.filter((f) => !columns.find((c) => c.fieldId === f.id)?.indexed);
    expect(bare.map((f) => f.key)).toEqual(['long_text', 'boolean', 'multi_choice']);
  });

  it('is refused on another target than moved, and so is an unknown placement', () => {
    expect(movedPlacementRun({})).toBe(false);
    expect(movedPlacementRun({ RECORDS_TEST_PLACEMENT: 'moved', ERP_TEST_ENV: 'moved' })).toBe(
      true,
    );
    expect(() => movedPlacementRun({ RECORDS_TEST_PLACEMENT: 'moved' })).toThrow('test:moved');
    expect(() => movedPlacementRun({ RECORDS_TEST_PLACEMENT: 'move' })).toThrow('"move"');
  });

  it('takes no database URL and no other layout from the shell', () => {
    const shell = {
      PATH: '/bin',
      CLIENT_TENANT_DATABASE_URL_B: 'postgres://elsewhere',
      RECORDS_TEST_LAYOUT: 'legacy',
      SAMPLE_FORCE_INDEXED: '1',
    };
    const moved = {
      PATH: '/bin',
      ERP_TEST_ENV: 'moved',
      RECORDS_TEST_PLACEMENT: 'moved',
      ERP_CONTRACT: '1',
    };
    expect(movedRunEnv(shell, false)).toEqual(moved);
    expect(movedRunEnv(shell, true)).toEqual({ ...moved, SAMPLE_FORCE_INDEXED: '1' });
  });

  it('runs the whole suite and the contracts again indexed, or only the paths given', () => {
    expect(runsOf([], {}).map((r) => r.indexed)).toEqual([false, true]);
    expect(runsOf(['a'], {})).toEqual([{ paths: ['a'], indexed: false }]);
  });
});

// The repair command of the default legal entity (tools/money/default-entities.ts): one tenant
// by hand as the migrator, created then "already there", a non-default MAIN made default, and the
// usage with exit code 2 on an unknown argument. Each is tried on every tenant database of the run
// (`main` alone, or `main` and `b` under split): the command finds the one that holds the tenant.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import {
  createTestTenant,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { listEntities } from '../../../packages/records/src/entities.ts';
import { parseArgs, runRepair, UsageError } from '../default-entities.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
/** The target whose databases hold the tenants of this run. */
const TARGET = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
const made: string[] = [];
afterAll(async () => {
  for (const id of made.splice(0)) await purgeTenant(id);
});

async function fresh(database: string): Promise<string> {
  const { tenantId } = await createTestTenant({ database });
  made.push(tenantId);
  return tenantId;
}

const repair = async (tenantId: string) => {
  const lines: string[] = [];
  const code = await runRepair({ tenantId, target: undefined }, (l) => lines.push(l), process.env);
  return { code, lines };
};

describe('tsx tools/money/default-entities.ts --tenant <id>', () => {
  it('creates the default entity once, then says it is already there', async () => {
    for (const database of tenantDatabases()) {
      const tenantId = await fresh(database.id);
      const neighbour = await fresh(database.id);
      const first = await repair(tenantId);
      expect(first.code).toBe(0);
      const entities = await listEntities(getTenantDb(tenantId));
      expect(entities).toEqual([
        expect.objectContaining({ code: 'MAIN', name: '', baseCurrency: 'USD', isDefault: true }),
      ]);
      // One tenant only: another tenant of the same database is left without an entity.
      expect(await listEntities(getTenantDb(neighbour))).toEqual([]);
      expect(first.lines).toEqual([
        `${tenantId}: default entity created (MAIN, USD, id ${entities[0]?.id})`,
      ]);

      const second = await repair(tenantId);
      expect(second.code).toBe(0);
      expect(second.lines).toEqual([
        `${tenantId}: default entity already there (MAIN, USD, id ${entities[0]?.id})`,
      ]);
      expect(await listEntities(getTenantDb(tenantId))).toEqual(entities);
    }
  });

  it('makes an existing non-default MAIN the default', async () => {
    for (const database of tenantDatabases()) {
      const tenantId = await fresh(database.id);
      const id = newId();
      await withConn('migrator', database.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await c.query(
          `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, is_default)
           values ($1::uuid, $2::uuid, 'MAIN', 'Main', 'EUR', false)`,
          [tenantId, id],
        );
        await c.query('commit');
      });
      const { code, lines } = await repair(tenantId);
      expect(code).toBe(0);
      expect(lines).toEqual([`${tenantId}: default entity made default (MAIN, EUR, id ${id})`]);
      expect(await listEntities(getTenantDb(tenantId))).toEqual([
        expect.objectContaining({ id, isDefault: true, baseCurrency: 'EUR' }),
      ]);
    }
  });

  it('reads its arguments and refuses anything else', () => {
    const tenantId = newId();
    expect(parseArgs(['--tenant', tenantId])).toEqual({ tenantId, target: undefined });
    expect(parseArgs(['--tenant', tenantId, '--target', 'test'])).toEqual({
      tenantId,
      target: 'test',
    });
    expect(parseArgs([`--tenant=${tenantId}`, '--target=dev'])).toEqual({
      tenantId,
      target: 'dev',
    });
    for (const argv of [[], ['--tenant'], ['--tenant', 'acme'], ['--tenant', tenantId, '--all']]) {
      expect(() => parseArgs(argv), argv.join(' ')).toThrow(UsageError);
    }
  });

  it('runs as a command: prints what it did, and exits 2 with the usage on an unknown argument', () => {
    const tsx = (args: string[]) =>
      spawnSync(process.execPath, ['--import', 'tsx', 'tools/money/default-entities.ts', ...args], {
        cwd: root,
        encoding: 'utf8',
        env: process.env,
      });
    const unknown = tsx(['--no-such-flag']);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain('usage: tsx tools/money/default-entities.ts --tenant <id>');
  }, 60_000);

  it('runs as a command against the test target for one tenant', async () => {
    for (const database of tenantDatabases()) {
      const tenantId = await fresh(database.id);
      const r = spawnSync(
        process.execPath,
        [
          '--import',
          'tsx',
          'tools/money/default-entities.ts',
          '--tenant',
          tenantId,
          '--target',
          TARGET,
        ],
        { cwd: root, encoding: 'utf8', env: process.env },
      );
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain(`${tenantId}: default entity created (MAIN, USD`);
      expect(await listEntities(getTenantDb(tenantId))).toHaveLength(1);
    }
  }, 60_000);
});

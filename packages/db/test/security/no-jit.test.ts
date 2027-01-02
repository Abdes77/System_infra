// Migration 6192 (platform and tenant): the servers' sessions compile no statement (`jit`), on every
// database they use, a new one included; the migrator keeps what it had.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DbTarget } from '../../src/contract.ts';
import { defaultMigrationsDir } from '../../src/migrate.ts';
import { scratchInState, tenantDatabases, withConn } from '../../src/testing.ts';
import { scratchDatabases } from '../dated/scratch.ts';
import { on, tenantUrl } from '../ops-role/support.ts';

const FILE = '6192_no_jit.sql';
const textOf = (kind: 'platform' | 'tenant') =>
  readFileSync(join(defaultMigrationsDir, kind, FILE), 'utf8');
const databases = scratchDatabases('erp_nojit_');

const ASK = `select current_setting('jit') as jit`;
const targets: DbTarget[] = ['platform', ...tenantDatabases().map((db) => db.target)];

describe('the setting `jit` of the databases (6192)', () => {
  it('both kinds of database run the same file', () => {
    expect(textOf('tenant')).toBe(textOf('platform'));
  });

  for (const target of targets) {
    it(`${target}: off for the servers, as before for the migrator`, async () => {
      const roles = [
        'client',
        'admin',
        'ops',
        ...(target === 'platform' ? [] : ['dispatch' as const]),
      ] as const;
      for (const role of roles) {
        const [row] = await withConn(role, target, (c) => c.query<{ jit: string }>(ASK));
        expect(row?.jit, role).toBe('off');
      }
      const [row] = await withConn('migrator', target, (c) => c.query<{ jit: string }>(ASK));
      expect(row?.jit, 'migrator').toBe('on');
    });
  }

  it('the background role of the staff side has it in state B too', async () => {
    const db = await scratchInState('B');
    try {
      await on(tenantUrl(db.env, 'OPS'), async (sql) => {
        expect((await sql.unsafe(ASK))[0]?.jit).toBe('off');
      });
    } finally {
      await db.drop();
    }
  });

  it('a new database has it, and a transaction can still choose otherwise', async () => {
    const db = await databases.createMigrated();
    const client = db.connect('client');
    const [row] = await client.unsafe(ASK);
    expect(row?.jit).toBe('off');
    await client.begin(async (tx) => {
      const [own] = await tx.unsafe(`select set_config('jit', 'on', true) as jit`);
      expect(own?.jit).toBe('on');
    });
    const [migrator] = await db.connect('migrator').unsafe(ASK);
    expect(migrator?.jit).toBe('on');
  });

  it('a database the migrator does not own: the file warns and ends well, its owner says it once', async () => {
    const db = databases.create();
    db.psql(`alter database "${db.name}" owner to postgres`);
    const warnings: string[] = [];
    const run = async () => {
      const sql = db.connect('migrator', (notice) => warnings.push(String(notice.message)));
      await sql.unsafe(textOf('tenant')).simple();
    };
    await run();
    expect(warnings).toEqual([
      `jit stays as it is: erp_migrator does not own the database ${db.name}`,
    ]);
    expect((await db.connect('client').unsafe(ASK))[0]?.jit).toBe('on');

    db.psql(`alter database "${db.name}" set jit = off`);
    expect((await db.connect('client').unsafe(ASK))[0]?.jit).toBe('off');
    // The second run, on a connection made after the first, leaves the migrator its own.
    await run();
    expect((await db.connect('migrator').unsafe(ASK))[0]?.jit).toBe('on');
  });
});

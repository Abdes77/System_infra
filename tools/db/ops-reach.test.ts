// T12HS02a: the command line of `pnpm db:ops-reach`, its lines and exit codes, on a scratch database.
import { describe, expect, it } from 'vitest';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../packages/db/test/dated/scratch.ts';
import { main, parseOpsReachArgs } from './ops-reach.mjs';

const scratch = scratchDatabases('erp_t12h_cli_');

async function run(argv: string[], env?: NodeJS.ProcessEnv) {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
  return { code: await main(argv, io, env), out, err };
}

describe('db:ops-reach', () => {
  it('reads one command and its target, and refuses anything else', async () => {
    expect(parseOpsReachArgs(['--state'])).toEqual({ command: 'state', target: undefined });
    expect(parseOpsReachArgs(['--check', '--target', 'split'])).toEqual({
      command: 'check',
      target: 'split',
    });
    for (const argv of [[], ['--state', '--check'], ['--state', 'x'], ['--other']]) {
      const { code, out, err } = await run(argv);
      expect([code, out, err.length], argv.join(' ')).toEqual([1, [], 1]);
    }
    expect((await run(['--state', '--target', 'nowhere'])).err[0]).toMatch(
      /^db:ops-reach: unknown target "nowhere"/,
    );
  });

  it(
    '--state names target, database and state and exits 0; --check names what is wrong and exits 1 in state A',
    async () => {
      const db = await scratch.createMigrated();
      const line = 'env main: A';
      expect(await run(['--state'], db.env)).toEqual({ code: 0, out: [line], err: [] });
      expect(await run(['--check'], db.env)).toEqual({ code: 1, out: [line], err: [] });

      const sql = db.connect();
      await sql
        .unsafe(
          `grant delete on tenant.audit_log to erp_ops;
           create table tenant.blind (a int);
           alter table tenant.blind enable row level security;
           alter default privileges for role erp_migrator in schema tenant
             revoke insert on tables from erp_ops;`,
        )
        .simple();
      expect(await run(['--check'], db.env)).toEqual({
        code: 1,
        out: [
          line,
          'env main: erp_ops lacks default INSERT on tables in schema tenant',
          'env main: erp_ops holds beyond erp_admin: DELETE on table tenant.audit_log',
          'env main: erp_ops holds a right on table tenant.blind, and no policy names it or PUBLIC',
        ],
        err: [],
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'says so of a database that has no record, and reads a platform database of its own',
    async () => {
      const [platform, tenant] = [await scratch.createMigrated(), await scratch.createMigrated()];
      await tenant.connect().unsafe('drop schema staff_reach cascade');
      const env = Object.fromEntries(
        Object.entries(platform.env).map(([key, value]) => [
          key,
          key.includes('TENANT') ? tenant.env[key] : value,
        ]),
      );
      await platform
        .connect()
        .unsafe('grant execute on function platform_api.resolve_host(text) to erp_ops');
      expect(await run(['--check'], env)).toEqual({
        code: 1,
        out: [
          'env main: no record',
          'env platform: erp_ops holds beyond erp_admin: EXECUTE on function platform_api.resolve_host(text)',
        ],
        err: [],
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});

// TS10AS07: the command line of `pnpm db:typemoves`, the lines of `status`, and its exit codes
// (the live runs read the test database of `.env.test`, which the command reads without `--target`).
import { describe, expect, it } from 'vitest';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { formatTypemovesStatus, main, parseTypemovesArgs } from './typemoves.mjs';

async function run(
  argv: string[],
  env?: Record<string, string | undefined>,
): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
  const code = await main(argv, io, env);
  return { code, out, err };
}

const t1 = '0190f3a2-7c1e-7000-8000-000000000001';
const t2 = '0190f3a2-7c1e-7000-8000-000000000002';

describe('db:typemoves command line', () => {
  it('reads status and its target', () => {
    expect(parseTypemovesArgs(['status'])).toEqual({
      command: 'status',
      target: undefined,
    });
    expect(parseTypemovesArgs(['status', '--target', 'moved'])).toEqual({
      command: 'status',
      target: 'moved',
    });
    expect(parseTypemovesArgs(['status', '--target=test'])).toMatchObject({
      target: 'test',
    });
  });

  it('refuses a missing or unknown command, an unknown option and an extra argument', () => {
    expect(() => parseTypemovesArgs([])).toThrow(/usage: pnpm db:typemoves status/);
    expect(() => parseTypemovesArgs(['bogus'])).toThrow(/unknown command "bogus".*usage/);
    expect(() => parseTypemovesArgs(['toString'])).toThrow(/unknown command "toString"/);
    expect(() => parseTypemovesArgs(['status', '--what'])).toThrow();
    expect(() => parseTypemovesArgs(['status', 'extra'])).toThrow(/unexpected argument "extra"/);
  });

  it('never repeats a command, an argument or an option that can be a URL', async () => {
    for (const typed of ['user:hidden@host/db', 'postgres://user:hidden@host/db', 'hidden@host']) {
      for (const argv of [
        [typed],
        ['status', typed],
        ['status', '--target', typed],
        ['status', `--${typed}`],
      ]) {
        expect(await run(argv, {}), argv.join(' ')).toEqual({
          code: 1,
          out: [],
          err: [
            'db:typemoves: an argument holds ":" or "@", as a database URL does; usage: pnpm db:typemoves status [--target <t>]',
          ],
        });
      }
    }
  });
});

describe('db:typemoves status lines', () => {
  it('prints a line per database, its tables, and the pending requests', () => {
    const lines = formatTypemovesStatus(
      [
        {
          ids: ['main'],
          tables: [
            { name: 'rt_m_aa', columns: 12, size: 8192 },
            { name: 'rt_m_bb', columns: 40, size: 3 * 1024 * 1024 },
          ],
          ledger: {
            count: 3,
            lastName: 'g_rt_m_bb_columns_1',
            lastAt: '2026-12-18T10:00:00Z',
            kinds: { create: 2, columns: 1 },
          },
        },
        { ids: ['b'], tables: [], ledger: null },
        {
          ids: ['c'],
          tables: [],
          ledger: { count: 0, lastName: null, lastAt: null, kinds: {} },
        },
        { ids: ['d', 'e'], error: 'connection refused' },
      ],
      [{ tenantId: t1, typeId: t2, state: 'planned' }],
    );
    expect(lines).toEqual([
      'database main: 2 generated table(s), ledger 3 entries (last g_rt_m_bb_columns_1 at 2026-12-18T10:00:00Z; columns 1, create 2)',
      '  table rt_m_aa: 12 columns, 8.0 KiB',
      '  table rt_m_bb: 40 columns, 3.0 MiB',
      'database b: 0 generated table(s), ledger not created',
      'database c: 0 generated table(s), ledger 0 entries',
      'database d, e: not read: connection refused',
      'pending 1',
      `  pending ${t1} ${t2} planned`,
    ]);
  });

  it('prints pending 0 when nothing waits', () => {
    expect(formatTypemovesStatus([], [])).toEqual(['pending 0']);
  });
});

describe('db:typemoves exit codes', () => {
  it('exits 1 with the usage for an unknown command', async () => {
    const r = await run(['bogus']);
    expect(r.code).toBe(1);
    expect(r.err[0]).toMatch(
      /^db:typemoves: unknown command "bogus"; usage: pnpm db:typemoves status/,
    );
    expect(r.out).toEqual([]);
  });

  it('exits 1 for an unknown target', async () => {
    const r = await run(['status', '--target', 'nowhere']);
    expect(r.code).toBe(1);
    expect(r.err[0]).toMatch(/unknown target "nowhere"/);
  });

  it('reads the test database and prints a line per database, read only', async () => {
    const r = await run(['status', '--target', 'test']);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out.some((l) => /^database .+: \d+ generated table\(s\), ledger /.test(l))).toBe(true);
    expect(r.out.some((l) => /^pending \d+$/.test(l))).toBe(true);
    expect(r.out.join('\n')).not.toMatch(/postgres(ql)?:\/\//);
  });

  // The databases only the registry knows: packages/db/test/generated/registry.slow.test.ts.
  const closed = 'postgres://erp_migrator:hidden@127.0.0.1:1/erp_nowhere';
  const quiet = (r: { out: string[]; err: string[] }) =>
    expect([...r.out, ...r.err].join('\n')).not.toMatch(
      /postgres(ql)?:|127\.0\.0\.1|hidden|erp_nowhere/,
    );

  it('says of a database that does not answer an error code at most, and exits 0', async () => {
    const r = await run(['status'], {
      ...localDbEnv('test'),
      MIGRATOR_TENANT_DATABASE_URL_GONE: closed,
    });
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      'database gone: not read: it could not be read as the migrator (ECONNREFUSED)',
    );
    quiet(r);
  });

  it('exits 1 with a fixed sentence when the platform database does not answer', async () => {
    const r = await run(['status'], {
      ...localDbEnv('test'),
      MIGRATOR_PLATFORM_DATABASE_URL: closed,
    });
    expect(r.code).toBe(1);
    expect(r.out).toEqual([]);
    expect(r.err).toEqual([
      'db:typemoves: the registry of the platform database cannot be read as the migrator (ECONNREFUSED)',
    ]);
    quiet(r);
  });
});

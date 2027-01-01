// TS10AS07: the command line of `pnpm db:typemoves`, the lines of `status`, and its exit codes
// (the live runs read the test database of `.env.test`, which the command reads without `--target`).
// TS10BS25: the command line of `revert`, and the placements in `status`. What `revert` does is tested in
// packages/records/test/move/revert.test.ts, the live command with it.
import { describe, expect, it } from 'vitest';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  asMovedTenant,
  ensureMoved,
  movedTenant,
  scratchTenantDatabase,
} from '../../packages/db/test/generated/support.ts';
import { formatTypemovesStatus, main, parseTypemovesArgs, withoutHost } from './typemoves.mjs';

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
        ['revert', '--tenant', typed, '--type', t2],
      ]) {
        expect(await run(argv, {}), argv.join(' ')).toEqual({
          code: 1,
          out: [],
          err: [
            'db:typemoves: an argument holds ":" or "@", as a database URL does; usage: pnpm db:typemoves status [--target <t>] | pnpm db:typemoves revert --tenant <uuid> --type <uuid> [--target <t>]',
          ],
        });
      }
    }
  });
});

describe('db:typemoves revert command line', () => {
  it('reads the tenant, the type and the target', () => {
    expect(parseTypemovesArgs(['revert', '--tenant', t1, '--type', t2])).toEqual({
      command: 'revert',
      target: undefined,
      tenantId: t1,
      typeId: t2,
    });
    const upper = ['revert', `--type=${t2.toUpperCase()}`, `--tenant=${t1}`, '--target', 'moved'];
    expect(parseTypemovesArgs(upper)).toEqual({
      command: 'revert',
      target: 'moved',
      tenantId: t1,
      typeId: t2,
    });
  });

  it('refuses a missing or malformed id, an extra argument, and ids for status', () => {
    const refused: [string[], RegExp][] = [
      [['revert'], /revert needs --tenant <uuid>; usage: .*db:typemoves revert --tenant/],
      [['revert', '--tenant', t1], /revert needs --type <uuid>/],
      [['revert', '--type', t2], /revert needs --tenant <uuid>/],
      [['revert', '--tenant', '', '--type', t2], /revert needs --tenant <uuid>/],
      [['revert', '--tenant', 'x', '--type', t2], /"x" is not a tenant id/],
      [['revert', '--tenant', t1, '--type', `${t2}0`], /is not a type id/],
      [['revert', t1, '--tenant', t1, '--type', t2], /unexpected argument/],
      [['status', '--tenant', t1], /status takes no --tenant/],
      [['status', '--type', t2], /status takes no --type/],
    ];
    for (const [argv, reason] of refused) expect(() => parseTypemovesArgs(argv)).toThrow(reason);
  });

  it('exits 1 with the reason, and for a pooled URL before it connects', async () => {
    const bad = await run(['revert', '--tenant', t1]);
    expect(bad).toMatchObject({ code: 1, out: [] });
    expect(bad.err[0]).toMatch(/^db:typemoves: revert needs --type/);
    const url = 'postgres://erp_migrator:secret@db-pooler.example.invalid/erp';
    const pooled = await run(['revert', '--tenant', t1, '--type', t2], {
      MIGRATOR_PLATFORM_DATABASE_URL: url,
      MIGRATOR_TENANT_DATABASE_URL: url,
    });
    expect(pooled).toMatchObject({ code: 1, out: [] });
    expect(pooled.err[0]).toContain('-pooler');
    expect(pooled.err.join()).not.toMatch(/postgres:|secret/);
    expect(process.env.MIGRATOR_PLATFORM_DATABASE_URL).not.toBe(url);
  });
});

describe('db:typemoves revert, an error of a connection', () => {
  it('is a fixed sentence with its code: what the driver says names the host', () => {
    const host = 'db.hidden.example';
    for (const code of [
      'ENOTFOUND',
      'EAI_AGAIN',
      'ECONNREFUSED',
      'CONNECT_TIMEOUT',
      'CONNECTION_CLOSED',
      'ERR_TLS_CERT_ALTNAME_INVALID',
    ]) {
      const said = withoutHost(Object.assign(new Error(`${code} ${host}`), { code }));
      expect((said as Error).message, code).toBe(
        `a database does not answer (${code}); run the command again`,
      );
    }
    const own = Object.assign(new Error('it never moved'), { code: 'MOVE_NOT_REVERTIBLE' });
    expect(withoutHost(own)).toBe(own);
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

describe('db:typemoves status placements', () => {
  it('a platform database without its tables is reported, as before the placements', async () => {
    await ensureMoved();
    // A tenant database has nothing of schema `platform`.
    const db = await scratchTenantDatabase('erp_t10a_bare_');
    try {
      const url = db.env[`MIGRATOR_TENANT_DATABASE_URL_${db.id.toUpperCase()}`];
      const r = await run(['status'], {
        MIGRATOR_PLATFORM_DATABASE_URL: url,
        MIGRATOR_TENANT_DATABASE_URL: url,
      });
      expect(r).toMatchObject({ code: 0, err: [] });
      expect(r.out[0]).toMatch(/^database main: 0 generated table\(s\), ledger /);
      expect(r.out.slice(1)).toEqual(['  placements: none', 'pending 0']);
    } finally {
      await db.drop();
    }
  }, 120_000);

  it('status counts placements per state and names the ones in trouble', async () => {
    await ensureMoved();
    // A tenant database of its own: other test files make placements in the shared one meanwhile.
    const db = await scratchTenantDatabase('erp_t10a_status_');
    try {
      const status = async () => {
        const r = await run(['status'], db.env);
        expect(r).toMatchObject({ code: 0, err: [] });
        const at = r.out.findIndex((l) => l.startsWith(`database ${db.id}: `));
        const rest = r.out.slice(at + 1);
        return rest.slice(
          0,
          rest.findIndex((l) => !l.startsWith('  ')),
        );
      };
      expect(await status()).toEqual(['  placements: none']);

      const tenants = [await movedTenant(db.id), await movedTenant(db.id)].sort();
      const place = async (tenantId: string, state: string, error: object | null = null) => {
        const typeId = newId();
        await asMovedTenant(
          tenantId,
          (c) =>
            c.query(
              `insert into tenant.record_type_placements (tenant_id, type_id, state, last_error)
               values ($1::uuid, $2::uuid, $3, $4::jsonb)`,
              [tenantId, typeId, state, error && JSON.stringify(error)],
            ),
          db.target,
          db.env,
        );
        return typeId;
      };
      const [a, b] = tenants as [string, string];
      await place(a, 'moved', { code: 'index_failed' });
      await place(b, 'moved');
      await place(b, 'flagged');
      await place(b, 'reverted');
      const failed = await place(a, 'failed', { code: 'value_not_castable', recordId: t1 });
      const switching = await place(a, 'switching');
      const reverting = await place(b, 'reverting', { code: 'check_failed', recordId: t2 });
      // Any json can stand there; what is no code is not printed.
      const strange = await place(b, 'failed', { code: 'a value of a record' });
      expect(await status()).toEqual([
        '  placements: flagged 1, switching 1, moved 2, failed 2, reverting 1, reverted 1',
        `  failed ${a} ${failed} value_not_castable`,
        `  switching ${a} ${switching} no error code`,
        `  reverting ${b} ${reverting} check_failed`,
        `  failed ${b} ${strange} no error code`,
      ]);
    } finally {
      await db.drop();
    }
  }, 120_000);
});

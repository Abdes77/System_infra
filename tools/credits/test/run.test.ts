// `pnpm credits:run`: arguments, paging until `done`, summary line and exit codes, with fake
// functions (the real ones are T11CS03's).
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
// @ts-expect-error a .mjs tool without types
import { checkHostedEnv, lastMonth, main } from '../run.mjs';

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

const STAFF = '0190f300-0000-7000-8000-00000000a001';
const NOW = new Date('2026-12-08T10:00:00Z');

type Call = { fn: string; args: unknown[] };

function fakes(over: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const lines: string[] = [];
  const pages = (fn: string, answers: Record<string, unknown>[]) => {
    let i = 0;
    return async (...args: unknown[]) => {
      calls.push({ fn, args });
      return answers[Math.min(i++, answers.length - 1)];
    };
  };
  const deps = {
    compute: pages('compute', [
      { failed: [], done: false, next: 'a' },
      { failed: [], done: false, next: 'b' },
      { failed: [], done: true, next: null },
    ]),
    apply: pages('apply', [
      { applied: 2, failed: [], done: false, next: 'x' },
      { applied: 1, failed: [], done: true, next: null },
    ]),
    run: pages('run', [
      { month: '2026-11', phase: 'compute', done: false, resume: 'r1' },
      { month: '2026-11', phase: 'apply', done: false, resume: 'r2' },
      { month: '2026-11', phase: 'apply', computed: 3, applied: 3, done: true, resume: null },
    ]),
    now: () => NOW,
    log: (line: string) => lines.push(line),
    ...over,
  };
  return { deps, calls, lines };
}

const summary = (lines: string[]) => JSON.parse(lines.at(-1) as string);

describe('credits:run', () => {
  it('runs the monthly run until done and passes resume back', async () => {
    const { deps, calls, lines } = fakes();
    expect(await main([], deps)).toBe(0);
    expect(calls.map((c) => c.fn)).toEqual(['run', 'run', 'run']);
    expect(calls.map((c) => (c.args[1] as { resume?: string }).resume)).toEqual([
      undefined,
      'r1',
      'r2',
    ]);
    expect(calls[0]?.args[0]).toBe(NOW);
    expect(calls[0]?.args[1]).toMatchObject({ budgetMs: 20000, source: 'cli' });
    expect(summary(lines)).toMatchObject({
      ok: true,
      mode: 'run',
      pages: 3,
      applied: 3,
      failed: [],
    });
    expect(lines).toHaveLength(1);
  });

  it('--month computes page by page until done, with the cursor of the page before', async () => {
    const { deps, calls, lines } = fakes();
    expect(await main(['--month', '2026-10'], deps)).toBe(0);
    expect(calls.map((c) => c.fn)).toEqual(['compute', 'compute', 'compute']);
    expect(calls.map((c) => c.args[0])).toEqual(['2026-10', '2026-10', '2026-10']);
    expect(calls.map((c) => (c.args[1] as { after?: string }).after)).toEqual([
      undefined,
      'a',
      'b',
    ]);
    expect(calls[0]?.args[1]).toMatchObject({ budgetMs: 20000, source: 'cli' });
    expect(summary(lines)).toMatchObject({ mode: 'compute', month: '2026-10', pages: 3 });
  });

  it('--month --apply computes and then applies, passing the staff id on', async () => {
    const { deps, calls, lines } = fakes();
    expect(await main(['--month=2026-10', '--apply', '--staff', STAFF], deps)).toBe(0);
    expect(calls.map((c) => c.fn)).toEqual(['compute', 'compute', 'compute', 'apply', 'apply']);
    for (const c of calls) expect(c.args[1]).toMatchObject({ staffId: STAFF, source: 'cli' });
    expect((calls[4]?.args[1] as { after?: string } | undefined)?.after).toBe('x');
    expect(summary(lines)).toMatchObject({ mode: 'apply', month: '2026-10', applied: 3 });
  });

  it('--apply without --month takes last month in UTC', async () => {
    const { deps, calls } = fakes();
    expect(await main(['--apply', '--staff', STAFF], deps)).toBe(0);
    expect(calls[0]?.args[0]).toBe('2026-11');
    expect(lastMonth(new Date('2027-01-01T00:00:00Z'))).toBe('2026-12');
    expect(lastMonth(new Date('2026-03-31T23:59:59Z'))).toBe('2026-02');
  });

  it('refuses --apply without --staff, a staff id that is no UUID, a bad month, other arguments', async () => {
    for (const argv of [
      ['--month', '2026-10', '--apply'],
      ['--apply', '--staff', 'staff-1'],
      ['--month', '2026-13'],
      ['--month', '2026-1'],
      ['--month'],
      ['--bogus'],
      ['--target', 'nowhere'],
    ]) {
      const { deps, calls, lines } = fakes();
      expect(await main(argv, deps), argv.join(' ')).toBe(1);
      expect(calls).toEqual([]);
      expect(summary(lines)).toMatchObject({ ok: false, error: 'bad_arguments' });
    }
  });

  it('prints only the code of a thrown error, never a message or a key', async () => {
    const { deps, lines } = fakes({
      compute: async () => {
        throw Object.assign(new Error('boom sk_test_secret123'), { code: 'month_not_over' });
      },
    });
    expect(await main(['--month', '2026-12'], deps)).toBe(1);
    expect(summary(lines)).toEqual({ ok: false, error: 'month_not_over' });
    expect(lines.join('\n')).not.toMatch(/sk_test|boom/);

    const plain = fakes({
      run: async () => {
        throw new Error('postgres://u:pw@host/db');
      },
    });
    expect(await main([], plain.deps)).toBe(1);
    expect(summary(plain.lines)).toEqual({ ok: false, error: 'unexpected_error' });
  });

  it('exits 1 when a page has failed entries and lists them by tenant and code', async () => {
    const { deps, lines } = fakes({
      compute: async () => ({
        failed: [{ tenantId: 't1', code: 'fee_unknown', stack: 'secret', detail: 'sk_live_x' }],
        done: true,
        next: null,
      }),
    });
    expect(await main(['--month', '2026-10'], deps)).toBe(1);
    expect(summary(lines)).toMatchObject({
      ok: false,
      failed: [{ tenantId: 't1', code: 'fee_unknown' }],
    });
    expect(lines.join('')).not.toMatch(/secret|sk_live/);
  });

  it('stops a function that never reaches done', async () => {
    const { deps, lines } = fakes({
      compute: async () => ({ failed: [], done: false, next: 'same' }),
    });
    expect(await main(['--month', '2026-10'], deps)).toBe(1);
    expect(summary(lines)).toEqual({ ok: false, error: 'credits_no_progress' });
  });

  it('without --target refuses an environment that would fall back to the local dev database', async () => {
    const local = 'postgres://erp_admin:erp_admin_local@localhost:5432/erp_dev';
    for (const env of [
      {},
      // Only the admin URLs: the database package would still take the `dev` target.
      { ADMIN_PLATFORM_DATABASE_URL: local, ADMIN_TENANT_DATABASE_URL: local },
      // A platform URL but no tenant URL.
      { PLATFORM_DATABASE_URL: local },
    ]) {
      expect(() => checkHostedEnv(env), JSON.stringify(Object.keys(env))).toThrow(/DATABASE_URL/);
    }
    expect(() =>
      checkHostedEnv({ PLATFORM_DATABASE_URL: local, TENANT_DATABASE_URL: local }),
    ).not.toThrow();
  });

  it('without --target and without database URLs exits 1 before loading anything', async () => {
    const saved = { ...process.env };
    for (const k of Object.keys(process.env)) if (k.includes('DATABASE_URL')) delete process.env[k];
    try {
      const lines: string[] = [];
      expect(
        await main(['--month', '2026-10'], { now: () => NOW, log: (l: string) => lines.push(l) }),
      ).toBe(1);
      expect(summary(lines)).toMatchObject({ ok: false, error: 'db_env_missing' });
      expect(lines.join('')).not.toMatch(/postgres:/);
    } finally {
      Object.assign(process.env, saved);
    }
  });
});

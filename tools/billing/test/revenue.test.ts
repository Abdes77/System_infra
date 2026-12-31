// `pnpm billing:revenue`: its arguments, its one line and its exit code; and the command itself, as
// a process, against the Stripe stand-in and the test database (what it stores is tested in
// packages/server-admin/test/revenue/backfill.test.ts).
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { revenueRig, seconds } from '../../../packages/server-admin/test/revenue/rig.ts';
// @ts-expect-error a .mjs tool without types
import { main } from '../revenue.mjs';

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

const NOW = new Date('2026-12-08T10:00:00Z');
const NOTHING = { read: 0, added: 0, skipped: 0, failed: [] };

/** The command in this process, with a function that answers `answers` one after the other. */
async function command(argv: string[], ...answers: unknown[]) {
  const lines: string[] = [];
  const backfill = vi.fn(async (_input: unknown) => {
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const code = await main(argv, { backfill, now: NOW, log: (line: string) => lines.push(line) });
  expect(lines).toHaveLength(1);
  return {
    code,
    line: JSON.parse(lines[0] as string),
    inputs: backfill.mock.calls.map(([i]) => i),
  };
}

/** The command as a process. */
const spawned = (argv: string[], env: Record<string, string | undefined>) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    const args = ['--import', 'tsx', resolve('tools/billing/revenue.mjs'), ...argv];
    execFile(process.execPath, args, { env }, (error, stdout, stderr) =>
      done({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr }),
    );
  });

describe('billing:revenue', () => {
  it('goes on until everything is read, and prints one line of sums', async () => {
    const { code, line, inputs } = await command(
      ['--from', '2026-03-01'],
      { ...NOTHING, read: 3, added: 2, skipped: 1, done: false, resume: 'refunds' },
      { ...NOTHING, read: 1, added: 1, done: true, resume: null },
    );
    expect(code).toBe(0);
    expect(line).toEqual({
      ok: true,
      from: '2026-03-01',
      read: 4,
      added: 3,
      skipped: 1,
      failed: [],
    });
    const input = { from: new Date('2026-03-01T00:00:00Z'), now: NOW, budgetMs: 20_000 };
    expect(inputs).toEqual([
      { ...input, resume: null },
      { ...input, resume: 'refunds' },
    ]);
  });

  it('exits 1 when something failed, with its id at Stripe and its code only', async () => {
    const failed = [{ id: 'in_1', code: 'rate_limit', customer: 'cus_1', amount: 3000 }];
    const { code, line } = await command(['--from=2026-03-01'], { ...NOTHING, failed, done: true });
    expect(code).toBe(1);
    expect(line).toMatchObject({ ok: false, failed: [{ id: 'in_1', code: 'rate_limit' }] });
    expect(JSON.stringify(line)).not.toMatch(/cus_1|3000/);
  });

  it('refuses a bad date and other arguments, and repeats nothing that was typed', async () => {
    for (const argv of [
      [],
      ['--from'],
      ['--from', '2026-02-30'],
      ['--from', '2026-3-1'],
      ['--from', 'yesterday'],
      ['--from', '2026-12-09'],
      ['--from', '2026-03-01', '--target', 'postgres://u:secret@host/db'],
      ['--from', '2026-03-01', 'sk_live_secret'],
      ['--from', '2026-03-01', '--key=secret'],
    ]) {
      const { code, line, inputs } = await command(argv);
      expect([code, line.ok, line.error], argv.join(' ')).toEqual([1, false, 'bad_arguments']);
      expect(line.message).not.toContain('secret');
      expect(inputs).toEqual([]);
    }
  });

  it('prints only the code of an error', async () => {
    const errors: [Error, string][] = [
      [
        Object.assign(new Error('postgres://u:pw@host/db'), { code: 'ECONNREFUSED' }),
        'ECONNREFUSED',
      ],
      [
        Object.assign(new Error('sk_live_x'), { type: 'StripeAuthenticationError' }),
        'StripeAuthenticationError',
      ],
      [Object.assign(new Error('sk_live_x'), { code: 'postgres://u:pw@host' }), 'unexpected_error'],
    ];
    for (const [thrown, error] of errors) {
      const { code, line } = await command(['--from', '2026-03-01'], thrown);
      expect(code).toBe(1);
      expect(line).toEqual({ ok: false, error });
    }
  });

  it('stops when the reading does not move', async () => {
    const still = { ...NOTHING, done: false, resume: 'refunds' };
    const { code, line } = await command(['--from', '2026-03-01'], still, still);
    expect([code, line]).toEqual([1, { ok: false, error: 'no_progress' }]);
  });
});

describe('the command as a process', () => {
  const rig = revenueRig();
  let mockUrl: string;
  beforeEach(async () => {
    mockUrl = (await rig.start()).mock.url;
  });
  afterEach(() => rig.stop());
  afterAll(() => rig.cleanUp());

  it('the command may run twice', async () => {
    const { subscription, tenantId, userId } = await rig.company();
    const invoice = await rig.paid(subscription, new Date('2026-04-01T00:00:00Z'));
    const back = rig.sid('re');
    const created = seconds(new Date('2026-04-02T00:00:00Z'));
    const refund = { id: back, charge: invoice.charge.id, amount: 1000, status: 'succeeded' };
    await rig.plant({ refunds: [{ ...refund, created }] });

    const target = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
    const env = { ...process.env, STRIPE_SECRET_KEY: '', STRIPE_MOCK_URL: mockUrl };
    for (const added of [2, 0]) {
      const run = await spawned(['--from', '2026-03-01', '--target', target], env);
      expect(JSON.parse(run.stdout), run.stderr).toEqual({
        ok: true,
        from: '2026-03-01',
        read: 2,
        added,
        skipped: 0,
        failed: [],
      });
      expect(run.code).toBe(0);
      const owner = { tenant: tenantId, person: userId };
      expect(await rig.rowsOf(invoice.id, back)).toEqual([
        { source: 'invoice', amount: 3000, ...owner },
        { source: 'refund', amount: -1000, ...owner },
      ]);
    }
  }, 60_000);

  it('without a database or a key it stops, and no secret is in its output', async () => {
    const plain = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.includes('DATABASE_URL')),
    );
    const url = 'postgres://erp:hidden@127.0.0.1:1/erp';
    const urls = { PLATFORM_DATABASE_URL: url, TENANT_DATABASE_URL: url };
    for (const [env, error] of [
      [{ ...plain, STRIPE_SECRET_KEY: 'sk_live_hidden' }, 'db_env_missing'],
      [{ ...plain, ...urls, STRIPE_SECRET_KEY: '' }, 'stripe_key_missing'],
    ] as const) {
      const { code, stdout, stderr } = await spawned(['--from', '2026-03-01'], env);
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error });
      expect(code).toBe(1);
      expect(stdout + stderr).not.toContain('hidden');
    }
  }, 60_000);
});

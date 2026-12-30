// `node tools/ledger/verify-balances.mjs` (step T18LS18): its command line, and on the test database
// (the environment of `.env.test`, which the command takes when no `--target` is given) tenants of
// this file only, each named with `--tenant`. The walk over every tenant is never run here: the test
// database is shared.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../packages/db/src/contract.ts';
import { newId } from '../../packages/db/src/id.ts';
import { createTestTenant, purgeTenant } from '../../packages/db/src/testing.ts';
import { inTenant } from '../../packages/db/test/contract/support.ts';
import { mustPost, openBooks, sale } from '../../packages/db/test/ledger/support.ts';
import { parseVerifyArgs, USAGE } from './verify-balances.mjs';

const tool = fileURLToPath(new URL('./verify-balances.mjs', import.meta.url));

/** The command as an operator runs it, with plain `node`. */
function run(...argv: string[]): { code: number | null; out: string[]; err: string[] } {
  const r = spawnSync(process.execPath, [tool, ...argv], { encoding: 'utf8', timeout: 90_000 });
  const lines = (text: string) => text.split('\n').filter((line) => line !== '');
  return { code: r.status, out: lines(r.stdout), err: lines(r.stderr) };
}

const tenants: TestTenant[] = [];
let books: TestTenant;
let empty: TestTenant;
let entity = '';
let bank = '';

beforeAll(async () => {
  books = await createTestTenant();
  empty = await createTestTenant();
  tenants.push(books, empty);
  // Two entries written and posted by plain SQL.
  await inTenant(
    'admin',
    books.target,
    books.tenantId,
    async (c) => {
      const made = await openBooks(c, books.tenantId);
      entity = made.entity;
      bank = made.bank;
      await mustPost(c, await sale(c, made, 12_500));
      await mustPost(c, await sale(c, made, 700));
    },
    true,
  );
}, 120_000);

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('verify-balances command line', () => {
  it('reads --tenant and --target, and ignores a lone --', () => {
    const id = newId();
    expect(parseVerifyArgs([])).toEqual({ tenantId: undefined, target: undefined });
    expect(parseVerifyArgs(['--', '--tenant', id.toUpperCase(), '--target=split'])).toEqual({
      tenantId: id,
      target: 'split',
    });
  });

  it('refuses anything else with the reason', () => {
    expect(() => parseVerifyArgs(['--tenant', 'acme'])).toThrow(/tenant id/);
    expect(() => parseVerifyArgs(['--tenant'])).toThrow();
    expect(() => parseVerifyArgs(['--target', 'prod'])).toThrow(/--target takes/);
    expect(() => parseVerifyArgs(['--all'])).toThrow(/--all/);
    expect(() => parseVerifyArgs(['now'])).toThrow();
  });

  it('exits 2 for a wrong command line and prints the usage', () => {
    const r = run('--tenant', 'acme');
    expect(r.code).toBe(2);
    expect(r.out).toEqual([]);
    expect(r.err.at(-1)).toBe(USAGE);
  });
});

describe('verify-balances on the test database', () => {
  // One case for each tenant: every run starts the tool anew.
  it.each([
    ['a tenant with two posted entries', () => books],
    ['a tenant that keeps no books', () => empty],
  ])('finds nothing in %s', (_, tenant) => {
    expect(run('--tenant', tenant().tenantId)).toEqual({
      code: 0,
      out: ['verify-balances: 1 tenants, 0 differences'],
      err: [],
    });
  });

  it('names a tenant it could not check and does not count it as clean', () => {
    const unknown = newId();
    const r = run('--tenant', unknown);
    expect(r.code).toBe(1);
    expect(r.out).toEqual(['verify-balances: 0 tenants, 0 differences']);
    expect(r.err[0]).toMatch(new RegExp(`^tenant ${unknown}: not checked: [\\w .-]+$`));
    expect(r.err.join('\n')).not.toMatch(/postgres(ql)?:\/\//);
  });

  it('prints one line for one balance that was changed, ids and amounts only, and exits 1', async () => {
    const changed = await inTenant(
      'migrator',
      books.target,
      books.tenantId,
      (c) =>
        c.query<{ month: string }>(
          `update tenant.ledger_balances set debit = debit + 1
            where account_id = $1::uuid returning to_char(month, 'YYYY-MM') as month`,
          [bank],
        ),
      true,
    );
    expect(changed).toHaveLength(1);
    const r = run('--tenant', books.tenantId);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([]);
    expect(r.out).toEqual([
      `tenant ${books.tenantId} entity ${entity} account ${bank} month ${changed[0]?.month}` +
        ' stored 13201/0 lines 13200/0',
      'verify-balances: 1 tenants, 1 differences',
    ]);
  });
});

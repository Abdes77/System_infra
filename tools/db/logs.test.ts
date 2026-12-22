// T11AS07: the command line of `pnpm db:logs`, the lines of `status` and `switch`, and `status` of
// one tenant against the test database of `.env.test` (read only: the shared test database's flag
// is never changed; the switch itself is proven on a scratch database by
// packages/db/test/logs-switch.slow.test.ts). Also in `pnpm test:logs-v2`, where the flag is `v2`.
import { afterAll, describe, expect, it } from 'vitest';
import { newId } from '../../packages/db/src/id.ts';
import { createTestTenant, purgeTenant } from '../../packages/db/src/testing.ts';
import { formatLogsStatus, formatSwitch, main, parseLogsArgs } from './logs.mjs';

async function run(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    out: (l: string) => out.push(l),
    err: (l: string) => err.push(l),
  });
  return { code, out, err };
}

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
});

describe('db:logs command line', () => {
  it('reads status, status of one tenant and switch, with a target', () => {
    expect(parseLogsArgs(['status'])).toEqual({
      command: 'status',
      tenantId: undefined,
      target: undefined,
    });
    const id = newId();
    expect(parseLogsArgs(['status', '--tenant', id.toUpperCase(), '--target', 'test'])).toEqual({
      command: 'status',
      tenantId: id,
      target: 'test',
    });
    expect(parseLogsArgs(['switch', '--target=dev'])).toEqual({
      command: 'switch',
      tenantId: undefined,
      target: 'dev',
    });
  });

  it('refuses an unknown command, a stray argument, a bad tenant id and --tenant on switch', () => {
    expect(() => parseLogsArgs([])).toThrow(/usage: pnpm db:logs/);
    expect(() => parseLogsArgs(['flip'])).toThrow('unknown command "flip"');
    expect(() => parseLogsArgs(['status', 'x'])).toThrow('unexpected argument "x"');
    expect(() => parseLogsArgs(['status', '--tenant', 'abc'])).toThrow('"abc" is not a tenant id');
    expect(() => parseLogsArgs(['switch', '--tenant', newId()])).toThrow(
      'switch takes no --tenant',
    );
    expect(() => parseLogsArgs(['status', '--table', 'x'])).toThrow();
  });
});

describe('db:logs lines', () => {
  it('prints the flag per database, the tenants with something to show and a summary', () => {
    const since = new Date('2026-12-18T10:00:00Z');
    expect(
      formatLogsStatus([
        {
          databaseId: 'main',
          flag: 'v2',
          since,
          reached: true,
          tenants: [
            {
              tenantId: 't1',
              status: 'active',
              copied: 2500,
              deleted: 2499,
              mismatched: 1,
              old: 1,
              batches: 7,
            },
            {
              tenantId: 't2',
              status: 'closed',
              copied: 0,
              deleted: 0,
              mismatched: 0,
              old: 12,
              batches: 0,
            },
          ],
          quiet: 3,
        },
        { databaseId: 'b', flag: null, since: null, reached: false, tenants: [], quiet: 2 },
      ]),
    ).toEqual([
      'database main: logs v2 since 2026-12-18T10:00:00.000Z',
      'tenant t1 (active): copied 2500, deleted 2499, mismatched 1, old rows 1',
      'tenant t2 (closed): copied 0, deleted 0, mismatched 0, old rows 12',
      'database main: 2 tenant(s) shown, 3 with nothing to switch',
      'database b: not reached by this target, 2 tenant(s) not read',
    ]);
  });

  it('sums up a switch', () => {
    expect(
      formatSwitch({
        flipped: ['main'],
        waitedMs: 75_000,
        tenants: [{}, {}],
        copied: 10,
        deleted: 9,
        mismatched: 1,
      }),
    ).toEqual([
      'logs switch: flag set to v2 on main; waited 75 s; 2 tenant(s): copied 10, deleted 9, mismatched 1',
    ]);
    expect(
      formatSwitch({ flipped: [], waitedMs: 0, tenants: [], copied: 0, deleted: 0, mismatched: 0 }),
    ).toEqual([
      'logs switch: no flag changed; waited 0 s; 0 tenant(s): copied 0, deleted 0, mismatched 0',
    ]);
  });
});

describe('db:logs status on the test database', () => {
  it('shows the flag of the run and a fresh tenant with nothing to switch, and writes nothing', async () => {
    const t = await createTestTenant();
    created.push(t.tenantId);
    const r = await run(['status', '--tenant', t.tenantId]);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const flag = process.env.LOGS_TEST_FLAG || 'legacy';
    expect(r.out[0]).toMatch(new RegExp(`^database main: logs ${flag}( since .+)?$`));
    expect(r.out).toContain('database main: 0 tenant(s) shown, 1 with nothing to switch');
  });

  it('exits 1 with the reason for an unknown tenant and a bad command line', async () => {
    const unknown = newId();
    const r = await run(['status', '--tenant', unknown]);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([`db:logs: tenant ${unknown} does not exist`]);
    const bad = await run(['nothing']);
    expect(bad.code).toBe(1);
    expect(bad.err[0]).toMatch(/^db:logs: unknown command "nothing"/);
  });
});

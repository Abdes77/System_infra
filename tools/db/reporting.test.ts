// TS9AS02: the command line of `pnpm db:reporting`, the line of one database id, and a run of
// `status` with no reporting variable, with the stand-in (the test database itself under its own
// `application_name`) and with a copy on a closed port. No URL is printed.
import { createServer } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { endReportingPools, reportingStandInEnv } from '../../packages/db/src/testing.ts';
import {
  configuredIds,
  formatState,
  main,
  NONE_CONFIGURED,
  parseReportingArgs,
  reportingVariables,
} from './reporting.mjs';

async function run(
  argv: string[],
  env: Record<string, string | undefined>,
): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    argv,
    { out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
    env,
  );
  return { code, out, err };
}

/** The variables of the test run without any `REPORTING_*`. */
const withoutReporting = (): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(process.env).filter(([n]) => !n.startsWith('REPORTING_')));

afterAll(async () => {
  await endReportingPools();
});

describe('db:reporting command line', () => {
  it('takes status with or without --target', () => {
    expect(parseReportingArgs(['status'])).toEqual({ command: 'status', target: undefined });
    expect(parseReportingArgs(['status', '--target', 'test'])).toEqual({
      command: 'status',
      target: 'test',
    });
    expect(parseReportingArgs(['status', '--target=split'])).toEqual({
      command: 'status',
      target: 'split',
    });
  });

  it('refuses anything else with the reason', () => {
    expect(() => parseReportingArgs([])).toThrow(/usage: pnpm db:reporting status/);
    expect(() => parseReportingArgs(['start'])).toThrow(/unknown command "start"/);
    expect(() => parseReportingArgs(['status', 'extra'])).toThrow(/unexpected argument "extra"/);
    expect(() => parseReportingArgs(['status', '--tenant', 'x'])).toThrow();
    expect(() => parseReportingArgs(['status', '--target'])).toThrow();
  });

  it('exits 1 with the reason on a bad command line or an unknown target', async () => {
    for (const argv of [[], ['stop'], ['status', '--target', 'nowhere']]) {
      const { code, out, err } = await run(argv, {});
      expect(code).toBe(1);
      expect(out).toEqual([]);
      expect(err).toHaveLength(1);
      expect(err[0]).toMatch(/^db:reporting: /);
    }
  });
});

describe('db:reporting status lines', () => {
  const asOf = new Date('2026-12-18T10:00:00.000Z');

  it('formats a usable, a lagging and an unreachable copy', () => {
    expect(formatState('main', { usable: true, lagSeconds: 0, asOf })).toBe(
      'main configured=yes usable=yes lag=0s asOf=2026-12-18T10:00:00.000Z reason=-',
    );
    expect(formatState('b', { usable: false, lagSeconds: 412.6, asOf, reason: 'lag' })).toBe(
      'b configured=yes usable=no lag=413s asOf=2026-12-18T10:00:00.000Z reason=lag',
    );
    expect(formatState('c', { usable: false, lagSeconds: null, asOf, reason: 'error' })).toBe(
      'c configured=yes usable=no lag=unknown asOf=2026-12-18T10:00:00.000Z reason=error',
    );
  });

  it('lists the configured ids, main first, and takes only the REPORTING_ variables', () => {
    const env = {
      REPORTING_TENANT_DATABASE_URL_ZZ: 'postgres://x@h/z',
      REPORTING_TENANT_DATABASE_URL_B: 'postgres://x@h/b',
      REPORTING_TENANT_DATABASE_URL: 'postgres://x@h/m',
      REPORTING_TENANT_DATABASE_URL_C: '',
      CLIENT_TENANT_DATABASE_URL: 'postgres://x@h/t',
    };
    expect(configuredIds(env)).toEqual(['main', 'b', 'zz']);
    expect(Object.keys(reportingVariables(env)).sort()).toEqual([
      'REPORTING_TENANT_DATABASE_URL',
      'REPORTING_TENANT_DATABASE_URL_B',
      'REPORTING_TENANT_DATABASE_URL_C',
      'REPORTING_TENANT_DATABASE_URL_ZZ',
    ]);
  });
});

describe('db:reporting status', () => {
  it('says so when no reporting copy is configured, and exits 0', async () => {
    for (const env of [{}, withoutReporting(), { REPORTING_TENANT_DATABASE_URL: '' }]) {
      const { code, out, err } = await run(['status'], env);
      expect(code).toBe(0);
      expect(out).toEqual([NONE_CONFIGURED]);
      expect(err).toEqual([]);
    }
    const { code, out } = await run(['status', '--target', 'test'], {});
    expect(code).toBe(0);
    expect(out).toEqual(['no reporting copy is configured']);
  });

  it('prints the stand-in as usable with lag 0 and no URL', async () => {
    const env = {
      ...withoutReporting(),
      ...reportingStandInEnv('main', 'erp_reporting_ts9as02_tool'),
    };
    const { code, out, err } = await run(['status'], env);
    expect(err).toEqual([]);
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(
      /^main configured=yes usable=yes lag=0s asOf=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z reason=-$/,
    );
    expect(out.join('\n')).not.toContain('postgres://');
  });

  it('prints a copy on a closed port as not usable with reason error, and exits 0', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (!address || typeof address === 'string') throw new Error('no port');
    const [standIn] = Object.values(reportingStandInEnv('main', 'erp_reporting_ts9as02_tool'));
    const url = new URL(standIn as string);
    url.hostname = '127.0.0.1';
    url.port = String(address.port);
    const env = { ...withoutReporting(), REPORTING_TENANT_DATABASE_URL: url.toString() };
    const { code, out } = await run(['status'], env);
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^main configured=yes usable=no lag=unknown asOf=\S+ reason=error$/);
    expect(out.join('\n')).not.toContain('postgres://');
  });
});

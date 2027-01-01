// `pnpm dev:stack --regions` (tools/dev/regions-stack.mjs) without starting it: the options of the
// command line, the environment of each process, a port in use; and the group of processes both
// stacks run in (tools/dev/processes.mjs), with processes of this file.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { commandEnv, loadDbEnv } from '../../../packages/db/src/env.ts';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { listeners, PORTS, parseStackArgs } from '../lib.mjs';
import { processGroup } from '../processes.mjs';
import { LOCAL_REGIONS_SECRETS, regionsStackEnv, startRegionsStack } from '../regions-stack.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type Vars = Record<string, string>;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the options of tools/dev/stack.mjs', () => {
  it('knows --regions, alone or with --no-seed', () => {
    expect(parseStackArgs(['--regions'])).toEqual({ regions: true, seed: true });
    expect(parseStackArgs(['--no-seed', '--regions'])).toEqual({ regions: true, seed: false });
  });

  it.each([['--target', 'e2e'], ['--client', 'preview'], ['--region']])(
    'refuses --regions with %s',
    (...other) => {
      expect(() => parseStackArgs(['--regions', ...other])).toThrow(/usage: .*--regions/);
    },
  );

  it('parses every other command line as before', () => {
    const normal = { regions: false, seed: true, target: 'dev', preview: false, portal: true };
    expect(parseStackArgs([])).toEqual(normal);
    expect(parseStackArgs(['--no-seed'])).toEqual({ ...normal, seed: false });
    expect(parseStackArgs(['--client', 'preview'])).toEqual({ ...normal, preview: true });
    // The command of the browser suites.
    expect(parseStackArgs(['--target', 'e2e', '--no-seed', '--client', 'preview'])).toEqual({
      regions: false,
      seed: false,
      target: 'e2e',
      preview: true,
      portal: false,
    });
  });
});

describe('the environment of each process', () => {
  const envs = (ports?: typeof PORTS) => regionsStackEnv(ports) as Record<string, Vars>;
  const namesOf = (vars: Vars | undefined) => Object.keys(vars ?? {});

  it('gives the North American process no tenant database URL but its dispatcher’s own', () => {
    const { eu, na } = envs();
    expect(na?.APP_REGION).toBe('na');
    expect(namesOf(na).filter((name) => name.includes('TENANT_DATABASE_URL'))).toEqual([
      'DISPATCH_TENANT_DATABASE_URL_NA1',
    ]);
    expect(na?.DATABASE_SECRET_KEYS).toBeTruthy();
    expect(eu).not.toHaveProperty('APP_REGION');
    expect(eu?.CLIENT_TENANT_DATABASE_URL).toMatch(/\/erp_reg_eu$/);
    expect(Object.values(eu ?? {}).join(' ')).not.toContain('erp_reg_na');
  });

  it('gives no process an address of erp_ops: the stack has no staff process', () => {
    for (const [name, vars] of Object.entries(envs()))
      expect(
        namesOf(vars).filter((n) => n.startsWith('OPS_')),
        name,
      ).toEqual([]);
  });

  it('gives both the same secrets, domains and folders, and a port each', () => {
    const { eu, na } = envs();
    for (const name of ['AUTH_SECRET', 'TENANT_SECRETS_KEYS', 'CRON_SECRET'] as const) {
      expect(eu?.[name]).toBe(LOCAL_REGIONS_SECRETS[name]);
      expect(na?.[name]).toBe(LOCAL_REGIONS_SECRETS[name]);
    }
    for (const vars of [eu, na]) {
      expect(vars).toMatchObject({
        APP_ENV: 'development',
        APP_DOMAIN: 'localhost:3200',
        TENANT_DOMAIN: 'ws.localhost:3200',
        FAKE_INBOX_DIR: '.tmp/inbox-regions',
        FAKE_EGRESS_DIR: '.tmp/egress-regions',
        STRIPE_MOCK_URL: 'http://127.0.0.1:12111',
      });
    }
    expect([eu?.PORT, na?.PORT]).toEqual(['3100', '3110']);
  });

  it('follows the ports it is given', () => {
    const { eu, na } = envs({
      ...PORTS,
      regionRouter: 41,
      stripeMock: 42,
      clientApi: 43,
      clientApiNa: 44,
    });
    expect(eu).toMatchObject({ PORT: '43', STRIPE_MOCK_URL: 'http://127.0.0.1:42' });
    expect(na).toMatchObject({ PORT: '44', TENANT_DOMAIN: 'ws.localhost:41' });
  });

  it('gives the router and the Stripe stand-in no secret', () => {
    const { router, stripe } = envs();
    const secrets = [...namesOf(LOCAL_REGIONS_SECRETS), 'DATABASE_SECRET_KEYS'];
    for (const vars of [router, stripe])
      expect(namesOf(vars).filter((name) => secrets.includes(name))).toEqual([]);
    expect(namesOf(stripe).filter((name) => name.includes('DATABASE'))).toEqual([]);
  });

  it('hands on nothing else of the calling shell', () => {
    const shell = [
      'RESEND_API_KEY',
      'STRIPE_SECRET_KEY',
      'ANTHROPIC_API_KEY',
      'HOSTING_API_TOKEN',
      'DEPLOY_MODE',
      'AUTH_SECRET',
      'TENANT_SECRETS_KEYS',
      'CRON_SECRET',
      'APP_REGION',
      'PLATFORM_DATABASE_URL',
      'TENANT_DATABASE_URL',
      'TENANT_DATABASE_URL_NA1',
      'CLIENT_TENANT_DATABASE_URL_X',
    ];
    for (const name of shell) vi.stubEnv(name, 'from-the-shell');
    for (const vars of Object.values(envs()))
      expect(Object.values(vars)).not.toContain('from-the-shell');
  });

  it('is what packages/db takes: no process falls back to another target', () => {
    const { eu, na, router, seed } = envs();
    for (const vars of [eu, na, router])
      expect(loadDbEnv('client', commandEnv(undefined, vars)).platformUrl).toMatch(
        /\/erp_reg_platform$/,
      );
    expect(loadDbEnv('admin', commandEnv(undefined, seed)).platformUrl).toMatch(
      /\/erp_reg_platform$/,
    );
  });
});

describe('a port in use', () => {
  const servers: Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
  });

  it('stops the start with the numbers and leaves the listener alone', async () => {
    const ports: number[] = [];
    for (let i = 0; i < 4; i++) {
      const server = createServer();
      servers.push(server);
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      ports.push((server.address() as AddressInfo).port);
    }
    const [regionRouter, stripeMock, clientApi, clientApiNa] = ports;
    const lines: string[] = [];
    await expect(
      startRegionsStack({
        ports: { regionRouter, stripeMock, clientApi, clientApiNa },
        log: (line: string) => lines.push(line),
      }),
    ).rejects.toThrow(`port ${ports.join(', ')} is in use`);
    expect(lines).toEqual([]);
    for (const port of ports) expect(listeners(port)).toEqual([process.pid]);
  });
});

describe('the processes of a stack', () => {
  const STAYS = ['-e', 'console.log("up"); setInterval(() => {}, 1000)'];
  /** A group with its lines and how often it said that a process ended by itself. */
  function rig() {
    const lines: string[] = [];
    const seen = { ended: 0 };
    const group = processGroup({
      ended: () => {
        seen.ended++;
      },
      line: (name: string, text: string) => lines.push(`${name}: ${text}`),
      log: (text: string) => lines.push(text),
    });
    return { group, lines, seen };
  }
  const env = { PATH: process.env.PATH ?? '' };

  it('ends the others when one ends by itself, and says which', async () => {
    const { group, lines, seen } = rig();
    const other = group.start('other', process.execPath, STAYS, env);
    group.start('one', process.execPath, ['-e', 'process.exit(3)'], env);
    await vi.waitFor(() => expect(seen.ended).toBe(1), 10_000);
    await group.stop();
    expect(other.signalCode).toBe('SIGTERM');
    expect(lines).toContain('dev:stack: one stopped (3)');
    expect(() => group.start('late', process.execPath, STAYS, env)).toThrow('stopping');
  });

  it('stops every process, without calling that an end by itself', async () => {
    const { group, lines, seen } = rig();
    const children = ['a', 'b'].map((name) => group.start(name, process.execPath, STAYS, env));
    await vi.waitFor(() => expect(lines.sort()).toEqual(['a: up', 'b: up']), 10_000);
    await group.stop();
    expect(children.map((c) => c.signalCode)).toEqual(['SIGTERM', 'SIGTERM']);
    expect(seen.ended).toBe(0);
  });

  it('rejects a run that fails or cannot start, and stops at once with nothing left', async () => {
    const { group } = rig();
    await group.run('fine', process.execPath, ['-e', ''], env);
    await expect(
      group.run('bad', process.execPath, ['-e', 'process.exit(2)'], env),
    ).rejects.toThrow('bad failed (2)');
    await expect(group.run('none', '/no/such/program', [], env)).rejects.toThrow(
      'none failed (ENOENT)',
    );
    await group.stop();
  });
});

// Which processes of the local stack get the key of the tenants' secrets (`secretsEnv`): without it
// the worker cannot open the secret of acme's test channel, and every answer there fails. The stack
// of two regions (regions-stack.mjs) follows the same rule; both start their processes through
// processes.mjs.
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../packages/db/src/testing.ts';
import { LOCAL_TENANT_SECRETS_KEYS, secretsEnv } from './lib.mjs';
import { regionsStackEnv } from './regions-stack.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const text = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const spawns = (source: string) => source.match(/\bspawn(Sync)?\(/g) ?? [];

describe('the key of the tenants’ secrets in the local stack', () => {
  const stack = text('./stack.mjs');
  const started = [...stack.matchAll(/\b(?:start|worker)\(\s*'([^']+)'/g)].map(
    (m) => m[1] as string,
  );

  it('goes to the client API and the client worker, and to no other process', () => {
    expect(started).toEqual(expect.arrayContaining(['admin API', 'staff worker', 'portal API']));
    const withKey = started.filter((name) => secretsEnv(name, {}).TENANT_SECRETS_KEYS !== '');
    expect(withKey.sort()).toEqual(['client API', 'worker']);
  });

  it('goes to the seed, which seals what the worker opens, and to no other step', () => {
    const steps = [...stack.matchAll(/\bstep\(\['([^']+)'/g)].map((m) => m[1] as string);
    expect(steps).toEqual(expect.arrayContaining(['db:migrate', 'seed']));
    expect(steps.filter((s) => secretsEnv(s, {}).TENANT_SECRETS_KEYS !== '')).toEqual(['seed']);
  });

  it('is what every start and step of the stack goes by, whatever else it is given', () => {
    expect(stack).toContain(
      'group.start(name, command, args, { ...env, ...extra, ...secretsEnv(name) })',
    );
    expect(stack).toContain('env: { ...env, ...secretsEnv(args[0]) }');
    // Its one other way to start something is the group, called once, in the line above.
    expect(stack.match(/\bgroup\s*\.\s*(start|run)\(/g)).toEqual(['group.start(']);
    expect(spawns(stack)).toEqual(['spawnSync(']);
  });

  it('is handed on by the process group as it was given, with nothing of the calling shell', () => {
    const group = text('./processes.mjs');
    expect(spawns(group)).toEqual(['spawn(']);
    expect(group).toMatch(/spawn\(command, args, \{\s+cwd: root,\s+env,\s/);
    expect(group.match(/launch\(name, command, args, env\)/g)).toHaveLength(3);
    expect(group).not.toContain('process.env');
  });

  it('goes in the stack of two regions to the two client APIs, and to no other process or step', () => {
    const regions = text('./regions-stack.mjs');
    const envs: Record<string, Record<string, string | undefined>> = regionsStackEnv();
    const withKey = Object.keys(envs).filter((name) => 'TENANT_SECRETS_KEYS' in (envs[name] ?? {}));
    expect(withKey.sort()).toEqual(['eu', 'na']);
    for (const name of withKey) {
      expect(envs[name]?.TENANT_SECRETS_KEYS).toBe(LOCAL_TENANT_SECRETS_KEYS);
    }
    // Every start and step takes one of those environments as it is; nothing is spawned beside.
    const starts = [...regions.matchAll(/\bgroup\.(?:start|run)\((.+)\);/g)].map((m) => m[1]);
    expect(starts).toHaveLength(regions.match(/\bgroup\.(start|run)\(/g)?.length ?? 0);
    expect(starts.map((args) => /, env\.(\w+)$/.exec(String(args))?.[1])).toEqual([
      'seed',
      'stripe',
      'eu',
      'na',
      'router',
    ]);
    expect(spawns(regions)).toEqual([]);
  });

  it('nor does a staff process get the key of the ads manager', () => {
    for (const name of ['admin API', 'staff worker']) {
      const from = stack.search(new RegExp(`\\b(?:start|worker)\\('${name}'`));
      expect(stack.slice(from, stack.indexOf(');', from)), name).toContain('NO_CLIENT_KEYS');
    }
  });

  it('is the one of the environment when that has one, and the local one otherwise', () => {
    const env = { TENANT_SECRETS_KEYS: 'k2:other' };
    expect(secretsEnv('worker', env)).toEqual(env);
    expect(secretsEnv('worker', {})).toEqual({ TENANT_SECRETS_KEYS: LOCAL_TENANT_SECRETS_KEYS });
    expect(secretsEnv('staff worker', env)).toEqual({ TENANT_SECRETS_KEYS: '' });
  });
});

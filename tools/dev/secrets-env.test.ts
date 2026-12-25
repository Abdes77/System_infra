// Which processes of the local stack get the key of the tenants' secrets (`secretsEnv`): without it
// the worker cannot open the secret of acme's test channel, and every answer there fails.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCAL_TENANT_SECRETS_KEYS, secretsEnv } from './lib.mjs';

describe('the key of the tenants’ secrets in the local stack', () => {
  const stack = readFileSync(new URL('./stack.mjs', import.meta.url), 'utf8');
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
    // One way to run a step and one to start a process, and nothing starts one beside them.
    expect(stack.match(/\bspawn(Sync)?\(/g)).toEqual(['spawnSync(']);
    expect(stack.match(/\bgroup\.(start|run)\b/g)).toEqual(['group.start']);
    // The group (tools/dev/processes.mjs) hands a process the environment it was given, as it is.
    const group = readFileSync(new URL('./processes.mjs', import.meta.url), 'utf8');
    expect(group.match(/\bspawn(Sync)?\(/g)).toEqual(['spawn(']);
    expect(group).toMatch(/spawn\(command, args, \{\s+cwd: root,\s+env,\s/);
    expect(group).not.toMatch(/process\.env/);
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

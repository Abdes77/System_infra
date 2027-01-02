// What the site app of the local stack gets (`siteEnv`, track TWS1). Its health answer is a 503 for
// each secret and each database address that does not belong there, and the stack waits for a good
// one: a name that gets through is a stack that never starts.
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { foreignDbUrls } from '../../packages/db/src/env.ts';
import { closeConnections } from '../../packages/db/src/testing.ts';
import { countryOf } from '../../packages/server/src/sites/consent/country.ts';
import { FOREIGN_SECRETS, foreignSecrets } from '../../packages/server/src/sites/health.ts';
import { dbEnv, LOCAL_COUNTRY_HEADER, siteEnv } from './lib.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const url = (name: string) => `postgres://nobody:made-up@localhost:5432/${name}`;

/** A shell that holds everything: each secret that is refused, and addresses of every role. */
const shell: Record<string, string> = {
  ...Object.fromEntries(FOREIGN_SECRETS.map((name) => [name, 'made-up'])),
  ...dbEnv('e2e'),
  ADMIN_TENANT_DATABASE_URL_B: url('admin_b'),
  FINDER_DATABASE_URL: url('finder'),
  SWITCH_MAIN_TENANT_DATABASE_URL: url('switch'),
  REPORTING_TENANT_DATABASE_URL: url('reporting'),
  SITES_DOMAIN: 'sites.localhost:3103',
};

/** The environment as `stack.mjs` puts it together, and what was told. */
function given(env: Record<string, string>): { env: Record<string, string>; told: string[] } {
  const told: string[] = [];
  const own = siteEnv(env, (line: string) => told.push(line)) as Record<string, string>;
  return { env: { ...env, ...own }, told };
}

describe('the environment of the site app in the local stack', () => {
  it('holds nothing its health answer refuses, whatever the shell holds', () => {
    expect(foreignSecrets(shell)).toEqual([...FOREIGN_SECRETS, ...foreignDbUrls(shell)].sort());
    expect(foreignDbUrls(shell).length).toBeGreaterThan(5);
    const { env, told } = given(shell);
    expect(foreignSecrets(env)).toEqual([]);
    expect(told).toEqual([]);
    expect(env.SITES_DOMAIN).toBe(shell.SITES_DOMAIN);
  });

  it('has the addresses of the client under their plain names, and no other address', () => {
    const { env } = given(shell);
    const set = Object.entries(env).filter(([name, value]) => /DATABASE_URL/.test(name) && value);
    expect(Object.fromEntries(set)).toEqual({
      PLATFORM_DATABASE_URL: shell.CLIENT_PLATFORM_DATABASE_URL,
      TENANT_DATABASE_URL: shell.CLIENT_TENANT_DATABASE_URL,
    });
  });

  it('reads the country of a visitor from the header of the tests, whatever the shell names', () => {
    for (const named of [undefined, '', 'x-vercel-ip-country']) {
      const { env } = given({
        ...shell,
        ...(named === undefined ? {} : { CLIENT_COUNTRY_HEADER: named }),
      });
      const request = new Request('http://a.sites.localhost/', {
        headers: { [LOCAL_COUNTRY_HEADER]: 'US', 'x-vercel-ip-country': 'SE' },
      });
      expect(countryOf(request, { ownDomain: false, direct: false }, env)).toBe('US');
    }
  });

  it('says which second tenant database it takes out, by name and never by value', () => {
    const names = ['CLIENT_TENANT_DATABASE_URL_B', 'TENANT_DATABASE_URL_C'];
    const { env, told } = given({
      ...shell,
      ...Object.fromEntries(names.map((name) => [name, url('second')])),
      CLIENT_TENANT_DATABASE_URL_D: ' ',
    });
    for (const name of names) expect(env[name]).toBe('');
    expect(told).toHaveLength(names.length);
    names.forEach((name, i) => {
      expect(told[i]).toContain(`${name}: the tenants of that database have no website`);
    });
    expect(told.join()).not.toContain('made-up');
  });

  it('is what the stack starts it with', () => {
    const stack = readFileSync(new URL('./stack.mjs', import.meta.url), 'utf8');
    const from = stack.indexOf("start('site app'");
    expect(from).toBeGreaterThan(0);
    expect(stack.slice(from, stack.indexOf('});', from))).toContain('...siteEnv(env),');
  });
});

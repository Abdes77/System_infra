// The API of `pnpm dev:workspace` gets the environment the stack gives its client API, so that no
// local run of the staff workspace reaches a real service. The stack starts everything when it is
// loaded, so what it sets is read from its text.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCAL_TENANT_SECRETS_KEYS } from './lib.mjs';
import { workspaceEnv } from './workspace.mjs';

/** The members of the stack's `const env = { … };`, one text per name. */
function membersOf(file: string, open: string, close: string): Map<string, string> {
  const text = readFileSync(new URL(file, import.meta.url), 'utf8');
  const from = text.indexOf(open);
  expect(from, `${file} has ${open}`).toBeGreaterThanOrEqual(0);
  const block = text.slice(from, text.indexOf(close, from)).replace(/\s\/\/.*$/gm, '');
  return new Map(
    [...block.matchAll(/^\s+([A-Z][A-Z0-9_]+):\s*([^\n]*?),?$/gm)].map((m) => [
      m[1] as string,
      (m[2] as string).replaceAll('process.env.', 'base.'),
    ]),
  );
}

describe('the environment of the staff workspace’s local API', () => {
  const stack = membersOf('./stack.mjs', 'const env = {', '\n};');
  const own = membersOf('./workspace.mjs', 'const env = {', '\n  };');

  it('sets what the stack sets for its client API, to the same values', () => {
    expect(stack.size).toBeGreaterThan(15);
    // The staff API's own secret has no use here; the client API's key is checked below.
    for (const name of ['ADMIN_AUTH_SECRET', 'TENANT_SECRETS_KEYS']) stack.delete(name);
    for (const [name, value] of stack) expect(own.get(name), name).toBe(value);
    expect([...own.keys()].filter((name) => !stack.has(name))).toEqual([
      'WORKSPACE_HOST',
      'WORKSPACE_TENANT_HOST',
    ]);
  });

  it.each(['dev', 'e2e'])('target %s: a real key of the calling shell never gets in', (target) => {
    const real = {
      RESEND_API_KEY: 'real',
      STRIPE_SECRET_KEY: 'real',
      STRIPE_CONNECT_SECRET_KEY: 'real',
      STRIPE_CONNECT_WEBHOOK_SECRET: 'real',
      AZURE_SPEECH_KEY: 'real',
      CLIENT_TENANT_DATABASE_URL: 'postgres://real',
      REPORTING_TENANT_DATABASE_URL: 'postgres://real',
    };
    const env: Record<string, string | undefined> = workspaceEnv(target, real);
    expect(Object.entries(env).filter(([, value]) => value?.includes('real'))).toEqual([]);
    expect(env.TENANT_SECRETS_KEYS).toBe(LOCAL_TENANT_SECRETS_KEYS);
    expect(env.FAKE_EGRESS_DIR).toBe(`.tmp/egress-${target}`);
    expect(
      new URL(env.REPORTING_TENANT_DATABASE_URL ?? '').searchParams.get('application_name'),
    ).toBe('erp_reporting');
  });

  it('has the local address and acme’s workspace, or the two names of the shell', () => {
    expect(workspaceEnv('e2e', {})).toMatchObject({
      WORKSPACE_HOST: 'work.localhost:5175',
      WORKSPACE_TENANT_HOST: 'acme.ws.localhost:3000',
    });
    const names = { WORKSPACE_HOST: 'w.localhost:5175', WORKSPACE_TENANT_HOST: 'x.ws.localhost' };
    expect(workspaceEnv('e2e', names)).toMatchObject(names);
  });
});

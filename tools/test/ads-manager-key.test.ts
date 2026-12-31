// tools/ads/manager-key.mjs (Q41.410): the two lines of the environment, a new P-256 pair at every
// run, and nothing left on the disk. That the staff API encrypts for this pair and only its private
// key opens the result is proven in packages/server-admin/test/advertising/managers.test.ts.
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminKeysProblem } from '../../packages/server-admin/src/auth/secret.ts';
import { NO_CLIENT_KEYS } from '../dev/lib.mjs';

const root = resolve(__dirname, '../..');
const tool = resolve(root, 'tools/ads/manager-key.mjs');

let dir: string;
let work: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ads-manager-key-'));
  work = join(dir, 'work');
  mkdirSync(work);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the tool with its working, home and temporary folder inside `dir`. */
const run = (...args: string[]) =>
  spawnSync(process.execPath, [tool, ...args], {
    cwd: work,
    env: { ...process.env, HOME: dir, TMPDIR: dir },
    encoding: 'utf8',
  });
const LINES = /^ADS_MANAGER_PUBLIC_KEY=([\w-]+)\nADS_MANAGER_PRIVATE_KEY=([\w-]+)\n$/;
const pairOf = (stdout: string) => {
  const [, pub = '', priv = ''] = LINES.exec(stdout) ?? [];
  const jwk = (text: string) =>
    JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Record<string, string>;
  return { pub: jwk(pub), priv: jwk(priv) };
};

describe('node tools/ads/manager-key.mjs', () => {
  it('prints the two lines, a P-256 pair whose public half holds no private part', () => {
    const { status, stdout, stderr } = run();
    expect(status, stderr).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toMatch(LINES);
    const { pub, priv } = pairOf(stdout);
    expect(Object.keys(pub).sort()).toEqual(['crv', 'kty', 'x', 'y']);
    expect(pub).toMatchObject({ kty: 'EC', crv: 'P-256' });
    expect(Object.keys(priv).sort()).toEqual(['crv', 'd', 'kty', 'x', 'y']);
    const data = Buffer.from('one pair');
    const signature = sign('sha256', data, createPrivateKey({ key: priv, format: 'jwk' }));
    const publicKey = createPublicKey({ key: pub, format: 'jwk' });
    expect(verify('sha256', data, publicKey, signature)).toBe(true);
  });

  it('prints another pair the next time and leaves no file', () => {
    const [first, second] = [pairOf(run().stdout), pairOf(run().stdout)];
    expect(first.priv.d).toBeTruthy();
    expect(second.priv.d).toBeTruthy();
    expect(second.priv.d).not.toBe(first.priv.d);
    expect(second.pub.x).not.toBe(first.pub.x);
    expect(readdirSync(dir, { recursive: true })).toEqual(['work']);
  });

  it('takes no argument, prints no key then and does not repeat the argument', () => {
    const { status, stdout, stderr } = run('--marked-argument');
    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).not.toContain('marked-argument');
  });
});

describe('the local stack (tools/dev/stack.mjs)', () => {
  it('gives the admin API none of the keys it refuses to start with, whatever the shell holds', () => {
    const shell = { TENANT_SECRETS_KEYS: 'k1:abc', ADS_MANAGER_PRIVATE_KEY: 'marked-private-key' };
    expect(adminKeysProblem(shell)).not.toBeNull();
    expect(adminKeysProblem({ ...shell, ...NO_CLIENT_KEYS })).toBeNull();
    for (const name of Object.keys(NO_CLIENT_KEYS)) {
      expect(adminKeysProblem({ [name]: 'x' }), name).toContain(name);
    }
  });
});

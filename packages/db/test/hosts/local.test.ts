// The host `local` (TS6BS02, docs/design/part-30.md 2.10 stage 2): what is refused before a
// connection is opened. What it does on the server is in `local.slow.test.ts`.
import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/env.ts';
import { DATABASE_ID, HostError, hostFor } from '../../src/hosts/index.ts';

const ID = 'ts6b0';
const PASSWORD = 'never-print-this';
const migratorAt = (url: string): Env => ({
  MIGRATOR_PLATFORM_DATABASE_URL: url,
  MIGRATOR_TENANT_DATABASE_URL: url,
});
const LOCAL = migratorAt(`postgres://erp_migrator:${PASSWORD}@localhost:5432/erp_test`);

const connect = vi.spyOn(net.Socket.prototype, 'connect');
beforeEach(() => {
  connect.mockReset();
  connect.mockImplementation(() => {
    throw new Error('a connection was tried');
  });
});
afterEach(() => expect(connect).not.toHaveBeenCalled());

/** The error of `create` and `remove`, which must be the same one; `saveRef` is never called. */
async function refusal(env: Env, id = ID, providerRef = {}): Promise<HostError> {
  const saveRef = vi.fn(async () => {});
  const host = hostFor('local', { env });
  const errors = await Promise.all(
    [
      host.create({ id, kind: 'dedicated', region: 'eu', providerRef, saveRef }),
      host.remove({ id, providerRef }),
    ].map((run) =>
      run.then(
        () => null,
        (e: unknown) => e,
      ),
    ),
  );
  const [first, second] = errors;
  if (!(first instanceof HostError) || !(second instanceof HostError)) {
    throw new Error('not refused with a HostError');
  }
  expect(second.message).toBe(first.message);
  expect(saveRef).not.toHaveBeenCalled();
  for (const text of [String(first.stack), JSON.stringify(first)]) {
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain('postgres://');
  }
  expect(first.cause).toBeUndefined();
  return first;
}

describe('the host "local" without a server', () => {
  it('takes ids of the rule of pnpm db:databases only, and does not repeat a bad one', async () => {
    for (const id of ['a', 'acme', 'a_1', `a${'b'.repeat(30)}`]) expect(id).toMatch(DATABASE_ID);
    const bad = ['', '1a', '_a', 'Acme', 'a-b', 'a b', 'a"b', "a'b", 'a;b', 'é', 'acme\n'];
    for (const id of [...bad, `a${'b'.repeat(31)}`]) {
      const error = await refusal(LOCAL, id);
      expect(error.code, JSON.stringify(id)).toBe('name');
      if (id.length > 3) expect(error.message).not.toContain(id);
    }
  });

  it('is refused in production, also when the server is local', async () => {
    expect((await refusal({ ...LOCAL, APP_ENV: 'production' })).code).toBe('config');
    expect((await refusal({ ...LOCAL, VERCEL_ENV: 'production' })).code).toBe('config');
  });

  it('is refused when the migrator URL names a server that is not this machine', async () => {
    for (const host of [
      'db.example.com',
      '10.0.0.4',
      'localhost.example.com',
      'localhost,db.example.com',
      '[2001:db8::1]',
    ]) {
      const error = await refusal(migratorAt(`postgres://erp_migrator:${PASSWORD}@${host}/x`));
      expect(error.code, host).toBe('config');
    }
  });

  it('is refused when the migrator URLs are incomplete or no URL', async () => {
    const half = { MIGRATOR_PLATFORM_DATABASE_URL: LOCAL.MIGRATOR_PLATFORM_DATABASE_URL };
    expect((await refusal(half)).code).toBe('config');
    expect((await refusal(migratorAt(`postgres://u:${PASSWORD}@local host/x`))).code).toBe(
      'config',
    );
  });

  it('never touches another database than erp_db_<id>, whatever the stored reference says', async () => {
    expect((await refusal(LOCAL, ID, { database: 'erp_dev' })).code).toBe('mismatch');
  });

  it('serves any region', () => {
    const host = hostFor('local', { env: LOCAL });
    expect(host.host).toBe('local');
    for (const region of ['eu', 'ca', 'elsewhere']) {
      expect(host.checkRegion(region)).toBeUndefined();
    }
  });
});

// `tools/e2e/rollout-tick.ts` works on the browser tests' database only, and on one upgrade only.
import { describe, expect, it, vi } from 'vitest';
import { newId } from '../../packages/db/src/id.ts';
import { envFile } from '../dev/lib.mjs';
import { DATABASE, main, refusal } from '../e2e/rollout-tick.ts';

const e2e: Record<string, string | undefined> = envFile('e2e');
const id = newId();
const other = (name: string, database: string) => ({
  ...e2e,
  [name]: String(e2e[name]).replace(/\/[^/?]+(?=$|\?)/, `/${database}`),
});

describe('the upgrade tick of the browser tests', () => {
  it('takes the environment of the browser tests', () => {
    expect(refusal(id, e2e)).toBeNull();
  });

  it('refuses every other database at each of its connections, and never says a URL', () => {
    for (const name of [
      'ADMIN_PLATFORM_DATABASE_URL',
      'ADMIN_TENANT_DATABASE_URL',
      'CLIENT_PLATFORM_DATABASE_URL',
      'CLIENT_TENANT_DATABASE_URL',
      'OPS_PLATFORM_DATABASE_URL',
      'OPS_TENANT_DATABASE_URL',
      'DISPATCH_TENANT_DATABASE_URL',
    ]) {
      for (const database of ['erp_dev', 'erp_test', 'erp_e2e_2', 'neondb']) {
        expect(refusal(id, other(name, database)), `${name} at ${database}`).toBe(
          `this works on the database ${DATABASE} only`,
        );
      }
    }
    const further = { ...e2e, ADMIN_TENANT_DATABASE_URL_B: 'postgres://u:secret@host/erp_test' };
    expect(refusal(id, further)).toBe(`this works on the database ${DATABASE} only`);
    const ops = { ...e2e, OPS_TENANT_DATABASE_URL_B: 'postgres://u:secret@host/erp_test' };
    expect(refusal(id, ops)).toBe(`this works on the database ${DATABASE} only`);
  });

  it('refuses where the product would work on another database than the one that is named', () => {
    // With the two roles' addresses alone the product takes those of the `dev` target (`commandEnv`).
    const some = Object.fromEntries(
      Object.entries(e2e).filter(([name]) => /^(ADMIN|CLIENT)_.*_DATABASE_URL$/.test(name)),
    );
    expect(Object.keys(some)).toHaveLength(4);
    expect(refusal(id, some)).toBe(`this works on the database ${DATABASE} only`);
    // One address more by which the product knows that it is told where to work.
    const told = { ...some, MIGRATOR_PLATFORM_DATABASE_URL: e2e.MIGRATOR_PLATFORM_DATABASE_URL };
    expect(refusal(id, told)).toBeNull();
  });

  it('refuses plain names, a queue, a region, a host and a parameter that lead elsewhere', () => {
    const only = `this works on the database ${DATABASE} only`;
    const { CLIENT_PLATFORM_DATABASE_URL: _p, CLIENT_TENANT_DATABASE_URL: _t, ...unnamed } = e2e;
    const dev = 'postgres://u:p@localhost:5432/erp_dev';
    const plain = { ...unnamed, PLATFORM_DATABASE_URL: dev, TENANT_DATABASE_URL: dev };
    expect(refusal(id, plain)).toBe(only);
    const { DISPATCH_TENANT_DATABASE_URL: _d, ...noQueue } = e2e;
    expect(refusal(id, noQueue)).toBeNull();
    const regional = { APP_REGION: 'na', DISPATCH_TENANT_DATABASE_URL_MAIN: dev };
    expect(refusal(id, { ...noQueue, ...regional })).toBe(only);
    expect(refusal(id, { ...e2e, APP_REGION: 'na' })).toBe(only);
    for (const url of [
      `postgres://u:p@prod.example.com/${DATABASE}`,
      `postgres://u:p@localhost:5432/${DATABASE}?database=erp_test`,
    ]) {
      expect(refusal(id, { ...e2e, CLIENT_TENANT_DATABASE_URL: url }), url).toBe(only);
    }
  });

  it('refuses without connections, and without the id of one upgrade', () => {
    const none = `the connections to the database ${DATABASE} are not set`;
    expect(refusal(id, {})).toBe(none);
    expect(refusal(id, { ...e2e, ADMIN_TENANT_DATABASE_URL: 'no address' })).toBe(none);
    for (const wrong of [undefined, '', 'all', `${id},${newId()}`]) {
      expect(refusal(wrong, e2e)).toBe('give the id of one upgrade in waves');
    }
  });

  it('that waits for its id refuses another database before it asks for the id', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const readId = vi.fn(async () => id);
    try {
      const env = other('ADMIN_PLATFORM_DATABASE_URL', 'erp_test');
      expect(await main('-', env, readId)).toBe(1);
      expect(said.mock.calls).toEqual([
        [`rollout-tick: this works on the database ${DATABASE} only`],
      ]);
      expect(readId).not.toHaveBeenCalled();
    } finally {
      said.mockRestore();
    }
  });
});

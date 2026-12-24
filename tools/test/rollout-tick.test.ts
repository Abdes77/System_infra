// `tools/e2e/rollout-tick.ts` works on the browser tests' database only, and on one upgrade only.
import { describe, expect, it } from 'vitest';
import { newId } from '../../packages/db/src/id.ts';
import { envFile } from '../dev/lib.mjs';
import { DATABASE, refusal } from '../e2e/rollout-tick.ts';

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
  });

  it('refuses without connections, and without the id of one upgrade', () => {
    const none = `the connections to the database ${DATABASE} are not set`;
    expect(refusal(id, {})).toBe(none);
    expect(refusal(id, { ...e2e, ADMIN_TENANT_DATABASE_URL: 'no address' })).toBe(none);
    for (const wrong of [undefined, '', 'all', `${id},${newId()}`]) {
      expect(refusal(wrong, e2e)).toBe('give the id of one upgrade in waves');
    }
  });
});

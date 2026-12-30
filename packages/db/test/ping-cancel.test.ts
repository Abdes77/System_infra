// pingDb when cancelling the late query settles it at once (a query still queued in the pool):
// the caller still gets the limit error, not the cancel error. pingDb sends its query on a
// connection it reserves, so the fake pool also models the reservation: either it is granted at
// once and the query waits, or it is never granted and withdrawing it rejects it at once, as
// postgres.js does (`pool.withdraw`).

import { afterAll, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const pool = vi.hoisted(() => ({ grant: true }));

vi.mock('postgres', () => {
  /** A query that waits until it is cancelled; the cancel rejects it at once. */
  const pending = () => {
    let rejectQuery: (e: Error) => void = () => {};
    const query = new Promise((_, reject) => {
      rejectQuery = reject;
    }) as Promise<unknown> & { cancel(): Promise<void> };
    query.cancel = () => {
      rejectQuery(new Error('canceling statement due to user request'));
      return Promise.resolve();
    };
    return query;
  };
  return {
    default: () => ({
      unsafe: pending,
      reserve() {
        if (pool.grant) {
          const lease = Promise.resolve({ unsafe: pending, release() {} }) as Promise<unknown> & {
            cancel(): Promise<void>;
          };
          lease.cancel = () => Promise.resolve();
          return lease;
        }
        let rejectLease: (e: Error) => void = () => {};
        const lease = new Promise((_, reject) => {
          rejectLease = reject;
        }) as Promise<unknown> & { cancel(): Promise<void> };
        lease.cancel = () => {
          rejectLease(new Error('reserve withdrawn'));
          return Promise.resolve();
        };
        return lease;
      },
    }),
  };
});

const { pingDb } = await import('../src/platform-api.ts');

describe('pingDb with a query cancelled while queued', () => {
  it('rejects with the limit error', async () => {
    pool.grant = true;
    const env = {
      PLATFORM_DATABASE_URL: 'postgres://erp_client:x@127.0.0.1:5432/queued',
      TENANT_DATABASE_URL: 'postgres://erp_client:x@127.0.0.1:5432/queued',
    };
    await expect(pingDb('client', env, 50)).rejects.toThrow(/did not answer within 50 ms/);
  });

  it('rejects with the limit error when the connection was never granted', async () => {
    pool.grant = false;
    const env = {
      PLATFORM_DATABASE_URL: 'postgres://erp_client:x@127.0.0.1:5432/waiting',
      TENANT_DATABASE_URL: 'postgres://erp_client:x@127.0.0.1:5432/waiting',
    };
    await expect(pingDb('client', env, 50)).rejects.toThrow(/did not answer within 50 ms/);
  });
});

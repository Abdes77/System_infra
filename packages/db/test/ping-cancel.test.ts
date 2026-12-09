// pingDb when cancelling the late query settles it at once (a query still queued in the pool):
// the caller still gets the limit error, not the cancel error.

import { describe, expect, it, vi } from 'vitest';

vi.mock('postgres', () => ({
  default: () => ({
    unsafe() {
      let rejectQuery: (e: Error) => void = () => {};
      const query = new Promise((_, reject) => {
        rejectQuery = reject;
      }) as Promise<unknown> & { cancel(): Promise<void> };
      query.cancel = () => {
        rejectQuery(new Error('canceling statement due to user request'));
        return Promise.resolve();
      };
      return query;
    },
  }),
}));

const { pingDb } = await import('../src/platform-api.ts');

describe('pingDb with a query cancelled while queued', () => {
  it('rejects with the limit error', async () => {
    const env = {
      PLATFORM_DATABASE_URL: 'postgres://erp_client:x@127.0.0.1:5432/queued',
      TENANT_DATABASE_URL: 'postgres://erp_client:x@127.0.0.1:5432/queued',
    };
    await expect(pingDb('client', env, 50)).rejects.toThrow(/did not answer within 50 ms/);
  });
});

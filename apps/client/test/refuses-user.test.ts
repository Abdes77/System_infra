// Which answers of `device.open` refuse the user (`refusesUser`; T21CREPAIR1 review, F1), decoded by
// the real API client from what is on the wire: our server's own refusals (the shape of
// `errorResponse`, packages/server/src/middleware/errors.ts), and what something between the browser
// and the server answers in its place, which the client names by its status alone.
import type { TenantContract } from '@erp/api-contract';
import { ERRORS } from '@erp/api-contract';
import { keepsProfile, refusesUser } from '@erp/runtime';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { describe, expect, it } from 'vitest';

/** The error the API client throws for `response`. */
async function errorOf(response: Response): Promise<unknown> {
  const link = new RPCLink({ url: 'http://acme.test/api/rpc', fetch: async () => response });
  const api: ContractRouterClient<TenantContract> = createORPCClient(link);
  return api.device.open({ storeId: null, index: null }).then(
    () => null,
    (error: unknown) => error,
  );
}

function ours(code: keyof typeof ERRORS): Response {
  const { status, message } = ERRORS[code];
  return Response.json({ json: { defined: true, code, status, message }, meta: [] }, { status });
}

describe('refusesUser', () => {
  it.each(['FORBIDDEN', 'NOT_FOUND', 'SIGNIN_REQUIRED', 'NETWORK_NOT_ALLOWED'] as const)(
    'our server’s %s refuses the user',
    async (code) => {
      const error = await errorOf(ours(code));
      expect(error).toMatchObject({ code, defined: true });
      expect(refusesUser(error)).toBe(true);
      expect(keepsProfile(error)).toBe(false);
    },
  );

  it.each([
    'REFRESH_REQUIRED',
    'VALIDATION',
    'UNAUTHENTICATED',
    'TENANT_LOCKED',
    'RATE_LIMITED',
    'TENANT_BUSY',
  ] as const)('our server’s %s does not', async (code) => {
    const error = await errorOf(ours(code));
    expect(error).toMatchObject({ code, defined: true });
    expect(refusesUser(error)).toBe(false);
  });

  // The workspace's database is moved or out of reach: the server comes back, nothing is wiped.
  it.each(['TENANT_MOVING', 'SERVICE_UNAVAILABLE'] as const)(
    'our server’s %s neither refuses the user nor wipes the copy',
    async (code) => {
      const error = await errorOf(ours(code));
      expect(error).toMatchObject({ code, defined: true });
      expect(refusesUser(error)).toBe(false);
      expect(keepsProfile(error)).toBe(true);
    },
  );

  it.each([403, 404, 408, 429, 502])(
    'a %i page of something in between does not',
    async (status) => {
      const page = '<html><body>Blocked by the filter</body></html>';
      const headers = { 'content-type': 'text/html' };
      expect(refusesUser(await errorOf(new Response(page, { status, headers })))).toBe(false);
      expect(refusesUser(await errorOf(Response.json({ error: 'blocked' }, { status })))).toBe(
        false,
      );
    },
  );

  it('nor does what is no answer', () => {
    for (const error of [new TypeError('Failed to fetch'), Symbol('timed out'), null, undefined]) {
      expect(refusesUser(error)).toBe(false);
    }
  });
});

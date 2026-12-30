// The id of a request reaches the server as `x-request-id` (review of the TADY merge, finding 7):
// a correction of advertising money is booked once for each id, so a press after a lost answer
// must carry the id of the press before it.
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('sends the id a call was given, and none when it was given none', async () => {
  const ids: (string | null)[] = [];
  vi.stubGlobal('fetch', async (input: Request | string | URL, init?: RequestInit) => {
    ids.push(new Request(input, init).headers.get('x-request-id'));
    return new Response(JSON.stringify({ json: { leftMinor: 1 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  // The client keeps the `fetch` it finds when it is made: made anew here, since a file before this
  // one in the same worker may have loaded it already.
  vi.resetModules();
  const { api } = await import('../src/api');
  const input = { tenantId: 't', mediaMinor: 1, reason: 'goodwill' };
  const requestId = '0190a000-0000-7000-8000-000000000009';
  await api.advertisingFunds.funds.adjust(input, { context: { requestId } });
  await api.advertisingFunds.funds.adjust(input);
  expect(ids).toEqual([requestId, null]);
});

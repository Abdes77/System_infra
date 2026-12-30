// The id of a request reaches the server as `x-request-id` (review of the TADY merge, finding 7):
// a correction of advertising money is booked once for each id, so a press after a lost answer
// must carry the id of the press before it.
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  // No later file gets the client that holds this file's `fetch`.
  vi.resetModules();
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
  // The client keeps the `fetch` it finds when it is made.
  // Another file of this worker may have made it already, so it is made anew here.
  vi.resetModules();
  const { api } = await import('../src/api');
  const input = { tenantId: 't', mediaMinor: 1, reason: 'goodwill' };
  const requestId = '0190a000-0000-7000-8000-000000000009';
  await api.advertisingFunds.funds.adjust(input, { context: { requestId } });
  await api.advertisingFunds.funds.adjust(input);
  expect(ids).toEqual([requestId, null]);
});

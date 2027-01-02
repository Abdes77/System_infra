// What `/money` takes for "changed nothing" when the staff task of a correction goes on and the repeated
// call is refused (T12HS08c): the app's real client and oRPC's real link; only `fetch` is a fake.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const TASK = '0190b0a0-0000-7000-8000-000000000001';
const TENANT = '0190a000-0000-7000-8000-000000000001';
const refused = (status: number, code: string, data?: object) =>
  new Response(
    JSON.stringify({ json: { defined: true, code, status, message: code, ...(data && { data }) } }),
    { status, headers: { 'content-type': 'application/json' } },
  );
const pending = () => refused(409, 'CONFLICT', { reason: 'task_pending', fields: [TASK] });

let answers: Response[] = [];
let client: typeof import('../../api');
let queries: typeof import('./queries');
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => answers.shift());
  // The link takes `fetch` as it is when the module loads.
  vi.resetModules();
  client = await import('../../api');
  queries = await import('./queries');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Whether the page calls it a refusal when the API gives these answers, one after the other. */
async function isRefused(...given: Response[]): Promise<boolean> {
  answers = given;
  const error = client.api.advertisingFunds.funds
    .adjust({ tenantId: TENANT, mediaMinor: 500, reason: 'Goodwill' })
    .then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
  await vi.advanceTimersByTimeAsync(5_000);
  expect(answers).toEqual([]);
  expect(await error).toBeInstanceOf(Error);
  return queries.isRefusal(await error);
}

it.each([
  [401, 'UNAUTHENTICATED'],
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
])('a %i %s is a refusal of the first call, and none of the repeat', async (status, code) => {
  expect(await isRefused(refused(status, code))).toBe(true);
  expect(await isRefused(pending(), refused(status, code))).toBe(false);
  expect(await isRefused(pending(), pending(), refused(status, code))).toBe(false);
});

it('what the task itself answers to the repeat counts as it does at once', async () => {
  const belowZero = () => refused(409, 'CONFLICT', { reason: 'below_zero' });
  const invalid = () => refused(422, 'VALIDATION', { issues: [] });
  const broken = () => refused(409, 'CONFLICT', { reason: 'task_interrupted' });
  expect(await isRefused(pending(), belowZero())).toBe(true);
  expect(await isRefused(pending(), invalid())).toBe(true);
  expect(await isRefused(pending(), broken())).toBe(false);
});

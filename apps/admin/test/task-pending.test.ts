// A staff call whose work is still being done (T12HS07b): the API answers `CONFLICT` `task_pending`, and
// the link of `src/api.ts` repeats the same call with the header `x-staff-task` until it is answered, at
// most 2 minutes. The app's real client and oRPC's real link; only `fetch` is a fake.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

interface Sent {
  url: string;
  task: string | null;
  requestId: string | null;
  body: string;
  at: number;
}
const TASK = '0190b0a0-0000-7000-8000-000000000001';
const sent: Sent[] = [];
let answer: (n: number) => Response | Promise<Response>;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify({ json: body }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const conflict = (reason: string, fields?: string[]) =>
  json(409, {
    defined: true,
    code: 'CONFLICT',
    status: 409,
    message: 'Changed by someone else',
    data: { reason, ...(fields ? { fields } : {}) },
  });
const pending = () => conflict('task_pending', [TASK]);

let client: typeof import('../src/api');
beforeEach(async () => {
  vi.useFakeTimers();
  sent.length = 0;
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push({
      url: request.url,
      task: request.headers.get('x-staff-task'),
      requestId: request.headers.get('x-request-id'),
      body: await request.text(),
      at: performance.now(),
    });
    return answer(sent.length);
  });
  // The link takes `fetch` as it is when the module loads.
  vi.resetModules();
  client = await import('../src/api');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Makes the call; what it settled as, once it did. */
function ask(): { ok?: unknown; error?: unknown }[] {
  const settled: { ok?: unknown; error?: unknown }[] = [];
  void client.api.jobs.retry({ id: 'f1' }).then(
    (ok) => settled.push({ ok }),
    (error: unknown) => settled.push({ error }),
  );
  return settled;
}
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it('task_pending twice, then the answer: one answer to the page, each repeat names the task', async () => {
  answer = (n) => (n <= 2 ? pending() : json(200, { ok: true }));
  const settled = ask();
  await after(900);
  expect(sent).toHaveLength(1);
  await after(1_000);
  expect(sent).toHaveLength(2);
  expect(settled).toEqual([]);
  await after(60_000);
  expect(settled).toEqual([{ ok: { ok: true } }]);
  expect(sent.map((s) => s.task)).toEqual([null, TASK, TASK]);
  // The same call each time.
  expect(new Set(sent.map((s) => `${s.url} ${s.body}`)).size).toBe(1);
  expect(sent[0]?.url).toMatch(/\/api\/rpc\/jobs\/retry$/);
  expect(JSON.parse(sent[0]?.body ?? '')).toEqual({ json: { id: 'f1' } });

  // The next call begins without the task of the one before.
  answer = () => json(200, { ok: true });
  ask();
  await after(0);
  expect(sent.at(-1)?.task).toBeNull();
});

it('each repeat keeps the request id the page gave, and one without an id sends none', async () => {
  const requestId = '0190a000-0000-7000-8000-000000000009';
  answer = (n) => (n <= 2 ? pending() : json(200, { ok: true }));
  void client.api.jobs.retry({ id: 'f1' }, { context: { requestId } });
  await after(5_000);
  expect(sent.map((s) => [s.task, s.requestId])).toEqual([
    [null, requestId],
    [TASK, requestId],
    [TASK, requestId],
  ]);
  sent.length = 0;
  answer = (n) => (n === 1 ? pending() : json(200, { ok: true }));
  ask();
  await after(5_000);
  expect(sent.map((s) => [s.task, s.requestId])).toEqual([
    [null, null],
    [TASK, null],
  ]);
});

it('a call that stays pending ends after 2 minutes with the CONFLICT', async () => {
  // As the API does: it holds each call for 8 seconds.
  answer = async () => {
    await new Promise((done) => setTimeout(done, 8_000));
    return pending();
  };
  const settled = ask();
  await after(110_000);
  expect(settled).toEqual([]);
  await after(20_000);
  expect(settled).toMatchObject([
    { error: { code: 'CONFLICT', data: { reason: 'task_pending', fields: [TASK] } } },
  ]);
  const calls = sent.length;
  expect((sent.at(-1)?.at ?? 0) - (sent[0]?.at ?? 0)).toBeLessThanOrEqual(120_000);
  await after(60_000);
  expect(sent).toHaveLength(calls);
});

it('another CONFLICT, and one that names no task, go to the page at once', async () => {
  for (const refuse of [() => conflict('not_open'), () => conflict('task_pending')]) {
    sent.length = 0;
    answer = refuse;
    const settled = ask();
    await after(5_000);
    expect(settled).toMatchObject([{ error: { code: 'CONFLICT' } }]);
    expect(sent).toHaveLength(1);
  }
});

it('an error of a repeat ends the wait; a session that ended is told once', async () => {
  let ended = 0;
  const stop = client.onUnauthenticated(() => {
    ended += 1;
  });
  const refused = { defined: true, code: 'UNAUTHENTICATED', status: 401, message: 'Sign in' };
  answer = (n) => (n === 1 ? pending() : json(401, refused));
  const settled = ask();
  await after(10_000);
  stop();
  expect(settled).toMatchObject([{ error: { code: 'UNAUTHENTICATED' } }]);
  expect(sent).toHaveLength(2);
  expect(ended).toBe(1);
});

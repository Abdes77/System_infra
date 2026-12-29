// One `commandId` per user action, repeated only when no HTTP answer came, and the conflict
// members that reach a block (design part 03 section 4.9).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endedWithoutAnswer } from '../../src/data/RuntimeDataProvider.tsx';
import { toDataError } from '../../src/index.ts';
import {
  actions,
  FakeApiError,
  type Fn,
  fakeApi,
  flush,
  type Mounted,
  mountRuntime,
  Probe,
  row,
  tick,
} from './helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const networkError = () => new TypeError('Failed to fetch');
const abortError = () => new DOMException('aborted', 'AbortError');
/** An API answer with an HTTP status, as oRPC delivers it. */
const answer = (code: string, status: number, data?: unknown) =>
  Object.assign(new FakeApiError(code, data), { status });

type Change = (fake: ReturnType<typeof fakeApi>) => { fn: Fn; run: () => Promise<unknown> };
const changes: Record<string, Change> = {
  create: (fake) => ({
    fn: fake.create,
    run: () => actions().createRecord('task', { title: 'New' }),
  }),
  update: (fake) => ({
    fn: fake.update,
    run: () => actions().updateRecord('task', 'a', 1, { title: 'Mine' }),
  }),
  remove: (fake) => ({ fn: fake.remove, run: () => actions().removeRecord('task', 'a', 1) }),
};

/** Runs the change and lets every retry delay pass; returns how it ended. */
async function settleChange(run: () => Promise<unknown>) {
  let error: unknown;
  let done = false;
  const call = run().then(
    () => {
      done = true;
    },
    (e) => {
      error = e;
      done = true;
    },
  );
  await tick(10_000);
  await call;
  return { error, done };
}

describe.each(Object.keys(changes))('%s: commandId and retry', (name) => {
  const make = async () => {
    const fake = fakeApi([row('a', { title: 'A' })]);
    mounted = await mountRuntime(fake.api, <Probe />);
    return { fake, ...(changes[name] as Change)(fake) };
  };

  it('sends one commandId and repeats it unchanged after a network error', async () => {
    const { fn, run } = await make();
    fn.mockRejectedValueOnce(networkError()).mockRejectedValueOnce(abortError());
    const out = await settleChange(run);
    expect(out.done).toBe(true);
    expect(out.error).toBeUndefined();
    expect(fn).toHaveBeenCalledTimes(3);
    const ids = fn.mock.calls.map((c) => (c[0] as { commandId: string }).commandId);
    expect(ids[0]).toMatch(UUID);
    expect(new Set(ids).size).toBe(1);
  });

  it('repeats at most twice, then rejects with the failure', async () => {
    const { fn, run } = await make();
    fn.mockRejectedValue(networkError());
    const out = await settleChange(run);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(out.error).toMatchObject({ code: 'UNKNOWN' });
    expect(new Set(fn.mock.calls.map((c) => (c[0] as { commandId: string }).commandId)).size).toBe(
      1,
    );
  });

  it.each([
    ['CONFLICT', 409],
    ['VALIDATION', 422],
    ['INTERNAL_SERVER_ERROR', 500],
  ])('does not repeat after a %s answer (%i)', async (code, status) => {
    const { fn, run } = await make();
    fn.mockRejectedValue(answer(code, status));
    const out = await settleChange(run);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(out.error).toMatchObject({ code });
  });

  it('gives a new action a new commandId', async () => {
    const { fn, run } = await make();
    await settleChange(run);
    await settleChange(run);
    expect(fn).toHaveBeenCalledTimes(2);
    const [first, second] = fn.mock.calls.map((c) => (c[0] as { commandId: string }).commandId);
    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(second).not.toBe(first);
  });
});

describe('endedWithoutAnswer', () => {
  it('is true only for a network failure or an abort', () => {
    expect(endedWithoutAnswer(new TypeError('x'))).toBe(true);
    expect(endedWithoutAnswer(abortError())).toBe(true);
    expect(endedWithoutAnswer(answer('CONFLICT', 409))).toBe(false);
    expect(endedWithoutAnswer(Object.assign(new TypeError('x'), { status: 502 }))).toBe(false);
    expect(endedWithoutAnswer(new FakeApiError('FORBIDDEN'))).toBe(false);
    expect(endedWithoutAnswer(new Error('boom'))).toBe(false);
    expect(endedWithoutAnswer(null)).toBe(false);
  });
});

describe('conflict members', () => {
  it('copies fields and reason beside current', () => {
    const current = row('a', { title: 'Theirs' }, 5);
    const e = toDataError(
      new FakeApiError('CONFLICT', { current, fields: ['f1', 'f2'], reason: 'referenced' }),
    );
    expect(e).toMatchObject({
      code: 'CONFLICT',
      current: { id: 'a', version: 5 },
      fields: ['f1', 'f2'],
      reason: 'referenced',
    });
  });

  it('gives only current when the data has neither', () => {
    const current = row('a', {}, 5);
    const e = toDataError(new FakeApiError('CONFLICT', { current }));
    expect(e.current).toEqual(current);
    expect(e.fields).toBeUndefined();
    expect(e.reason).toBeUndefined();
  });

  it('ignores fields and reason on any other code or of the wrong shape', () => {
    expect(toDataError(new FakeApiError('VALIDATION', { fields: ['x'] })).fields).toBeUndefined();
    const odd = toDataError(new FakeApiError('CONFLICT', { fields: [1], reason: 3 }));
    expect(odd.fields).toBeUndefined();
    expect(odd.reason).toBeUndefined();
  });

  it('reaches the block as BlockDataError.fields and .reason', async () => {
    const current = row('a', { title: 'Theirs' }, 5);
    const fake = fakeApi([row('a', { title: 'A' })]);
    fake.update.mockRejectedValue(
      answer('CONFLICT', 409, { current, fields: ['title'], reason: 'stale_base' }),
    );
    mounted = await mountRuntime(fake.api, <Probe />);
    fake.list.mockImplementation(() => new Promise(() => {}));
    const out = await settleChange(() => actions().updateRecord('task', 'a', 1, { title: 'Mine' }));
    await flush();
    expect(out.error).toMatchObject({
      code: 'CONFLICT',
      current: { version: 5 },
      fields: ['title'],
      reason: 'stale_base',
    });
  });
});

describe('the issue of a QUERY_LIMIT', () => {
  const issuesOf = (code: string, data?: unknown) =>
    toDataError(new FakeApiError(code, data)).issues;

  it('is its own code at the field it names, and nothing else of it', () => {
    const data = { code: 'FILTER_NOT_INDEXED', typeId: 'task', field: 'f1' };
    expect(issuesOf('QUERY_LIMIT', data)).toEqual([{ path: 'f1', code: 'FILTER_NOT_INDEXED' }]);
    expect(issuesOf('QUERY_LIMIT', { code: 'QUERY_TOO_SLOW', typeId: 'task' })).toEqual([
      { path: '', code: 'QUERY_TOO_SLOW' },
    ]);
  });

  it('is absent for data of another shape, and for any other code', () => {
    for (const data of [undefined, null, 'x', {}, { code: 3, field: 'f1' }]) {
      expect(issuesOf('QUERY_LIMIT', data)).toBeUndefined();
    }
    expect(issuesOf('CONFLICT', { code: 'QUERY_TOO_SLOW', field: 'f1' })).toBeUndefined();
  });
});

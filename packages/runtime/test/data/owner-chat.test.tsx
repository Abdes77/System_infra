// The calls of the chat, with the same check as the other members (`owner-print.test.tsx`).
import { type AskRunner, useAsk } from '@erp/blocks';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { deferred, FakeApiError, fakeApi, flush, meOf } from './helpers.tsx';

const FEATURES = ['core', 'ai.chat', 'ai.history', 'ai.actions'];
const meAs = (user: string) => ({ ...meOf({ user }), features: FEATURES });

type Runner = Required<AskRunner>;
/** Each member with the procedure it calls, what it is called with and a good answer. */
const CALLS = {
  confirm: ['actionConfirm', (r: Runner) => r.confirm('p1'), { status: 'done', typeId: 'deal' }],
  dismiss: ['actionDismiss', (r: Runner) => r.dismiss('p1'), {}],
  ask: [
    'ask',
    (r: Runner) => r.ask([{ role: 'user', content: 'q' }]),
    { answer: 'a', stopped: 'done' },
  ],
  converse: [
    'converse',
    (r: Runner) => r.converse({ conversationId: null, messageId: 'm1', text: 'q' }),
    {
      conversationId: 'c1',
      title: 't',
      message: { seq: 2, createdAt: '', stopped: 'done', parts: [{ kind: 'text', text: 'a' }] },
    },
  ],
  list: ['conversationList', (r: Runner) => r.list(), { items: [], nextCursor: null }],
  get: ['conversationGet', (r: Runner) => r.get('c1'), { id: 'c1', messages: [] }],
  remove: ['conversationRemove', (r: Runner) => r.remove('c1'), {}],
} as const;
const NAMES = Object.keys(CALLS) as (keyof typeof CALLS)[];

let runner: Runner;
function Reader() {
  runner = useAsk() as Runner;
  return null;
}

let root: Root;
let cache = createRuntimeQueryClient();
beforeEach(() => {
  vi.useFakeTimers();
  cache = createRuntimeQueryClient();
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

async function mount() {
  const base = fakeApi();
  base.me.mockImplementation(async () => meAs('u1'));
  const ai = Object.fromEntries(
    Object.values(CALLS).map(([name, , answer]) => [
      name,
      vi.fn(async (): Promise<unknown> => answer),
    ]),
  );
  const api = { ...base.api, ai } as unknown as RuntimeApi;
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={cache}>
        <Reader />
      </RuntimeDataProvider>,
    );
  });
  await flush();
  /** The second is signed in now, and the page learns it. */
  const second = async () => {
    base.me.mockImplementation(async () => meAs('u2'));
    await act(async () => cache.setQueryData(['me'], meAs('u2')));
    await flush();
  };
  const sentBy = (name: keyof typeof CALLS) => ai[CALLS[name][0]] as ReturnType<typeof vi.fn>;
  return { second, sentBy };
}

describe.each(NAMES)('%s of the first', (name) => {
  const call = CALLS[name][1] as (r: Runner) => Promise<unknown>;

  it('is not sent in the name of the second, who sends their own', async () => {
    const { second, sentBy } = await mount();
    const old = runner;
    await second();
    await expect(call(old)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(sentBy(name)).not.toHaveBeenCalled();
    await call(runner);
    expect(sentBy(name)).toHaveBeenCalledTimes(1);
  });

  it.each(['answered', 'refused'] as const)('%s late, tells the second nothing', async (how) => {
    const { second, sentBy } = await mount();
    const late = deferred<unknown>();
    sentBy(name).mockImplementationOnce(() => late.promise);
    const ended = call(runner).then(
      () => 'an answer',
      (error: unknown) => error,
    );
    await second();
    if (how === 'answered') late.resolve(CALLS[name][2]);
    else late.reject(new FakeApiError('CONFLICT'));
    expect(await ended).toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

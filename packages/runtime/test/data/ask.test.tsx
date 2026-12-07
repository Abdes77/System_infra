// The chat's question runner of the data layer (step S096): present only with the feature
// `ai.chat`, it calls `ai.ask` and turns the daily limit into a code of its own.
import { type AskRunner, useAsk } from '@erp/blocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeApiError, fakeApi, type Mounted, meOf, mountRuntime } from './helpers.tsx';

let mounted: Mounted | undefined;
let runner: AskRunner | null | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  runner = undefined;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

function Probe() {
  runner = useAsk();
  return null;
}

function withChat(features: string[], ask = vi.fn()) {
  const fake = fakeApi();
  fake.me.mockResolvedValue({ ...meOf(), features });
  return { fake: { ...fake, api: { ...fake.api, ai: { ask } } }, ask };
}

describe('useAsk', () => {
  it('is null for a tenant without ai.chat, even when the client has the procedure', async () => {
    const { fake, ask } = withChat(['core']);
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(runner).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it('calls ai.ask with the messages and gives back the answer', async () => {
    const ask = vi.fn(async () => ({ answer: 'Three.', stopped: 'done' as const, steps: 2 }));
    const { fake } = withChat(['core', 'ai.chat'], ask);
    mounted = await mountRuntime(fake.api, <Probe />);
    const messages = [{ role: 'user' as const, content: 'How many?' }];
    await expect(runner?.ask(messages)).resolves.toEqual({ answer: 'Three.', stopped: 'done' });
    expect(ask).toHaveBeenCalledWith({ messages });
  });

  it('turns the daily limit into the code DAILY_LIMIT and keeps other codes', async () => {
    const ask = vi
      .fn()
      .mockRejectedValueOnce(
        new FakeApiError('VALIDATION', { issues: [{ path: 'aiRequests', code: 'daily_limit' }] }),
      )
      .mockRejectedValueOnce(new FakeApiError('TENANT_LOCKED'));
    const { fake } = withChat(['core', 'ai.chat'], ask);
    mounted = await mountRuntime(fake.api, <Probe />);
    const messages = [{ role: 'user' as const, content: 'Hi' }];
    await expect(runner?.ask(messages)).rejects.toMatchObject({ code: 'DAILY_LIMIT' });
    await expect(runner?.ask(messages)).rejects.toMatchObject({ code: 'TENANT_LOCKED' });
  });
});

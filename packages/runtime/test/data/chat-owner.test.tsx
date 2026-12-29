// The chat block under the real provider when somebody else signs in (step TUI16S08a): the open
// conversation and the list are held in the block's own state, so the provider drawing everything
// anew is what keeps them from the next person.

import { readFileSync } from 'node:fs';
import { BlockBoundary, createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { chatBlock } from '../../../blocks/src/blocks/chat/definition.ts';
import { createRuntimeQueryClient, RuntimeDataProvider } from '../../src/index.ts';
import { deferred, fakeApi, meOf } from './helpers.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const AT = '2026-12-25T10:00:00.000000Z';

let host: HTMLElement;
let root: Root;
let client: QueryClient;

beforeAll(async () => {
  await chatBlock.component();
});
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const text = (words: string) => ({ kind: 'text' as const, text: words });
const answered = (title: string, seq: number, words: string) => ({
  conversationId: 'c1',
  title,
  message: { seq, createdAt: AT, stopped: 'done' as const, parts: [text(words)] },
});
const listOf = (title: string) => ({
  items: [{ id: `id of ${title}`, title, updatedAt: AT, closed: false }],
  nextCursor: null,
});

const input = () => host.querySelector('input') as HTMLInputElement;
async function type(words: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), words);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function ask(words: string): Promise<void> {
  await type(words);
  await act(async () => input().form?.requestSubmit());
  await settle();
}

it('nothing of the chat is left for the next person', async () => {
  const fake = fakeApi([]);
  const me = (user: string) => ({
    ...meOf({ user }),
    features: ['core', 'ai.chat', 'ai.history'],
  });
  fake.me.mockImplementation(async () => me('u1'));
  const late = deferred<ReturnType<typeof answered>>();
  const ai = {
    ask: vi.fn(),
    converse: vi
      .fn()
      .mockImplementationOnce(async () => answered('Title of the first', 2, 'Answer of the first'))
      .mockImplementationOnce(() => late.promise),
    conversationList: vi.fn(async () => listOf('Entry of the first')),
    conversationGet: vi.fn(),
    conversationRemove: vi.fn(),
  };
  Object.assign(fake.api, { ai });
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const node = { id: 'b1', type: 'chat', v: 1, settings: {} } as BlockNode;
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={fake.api} queryClient={client}>
          <BlockBoundary registry={registry} node={node} emit={() => {}} />
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  await settle();

  await ask('First question of the first');
  await ask('Second question of the first');
  await type('Half a question of the first');
  const page = () => document.body.innerHTML + (input()?.value ?? '');
  for (const words of [
    'Entry of the first',
    'First question of the first',
    'Answer of the first',
    'Second question of the first',
    'Half a question of the first',
  ]) {
    expect(page()).toContain(words);
  }

  fake.me.mockImplementation(async () => me('u2'));
  ai.conversationList.mockImplementation(async () => listOf('Entry of the second'));
  const readBefore = ai.conversationList.mock.calls.length;
  await act(async () => {
    client.setQueryData(['me'], me('u2'));
  });
  await settle();
  expect(page()).not.toContain('of the first');
  expect(ai.conversationList.mock.calls.length).toBe(readBefore + 1);
  expect(page()).toContain('Entry of the second');

  await act(async () =>
    late.resolve(answered('Late title of the first', 4, 'Late answer of the first')),
  );
  await settle();
  expect(page()).not.toContain('of the first');
  expect(page()).toContain('Entry of the second');
  expect(input().value).toBe('');
});

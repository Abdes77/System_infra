// The search box after the server refused what it found before (keeper's repairs 7, order 528):
// in the app it reads through the runtime's client, which forgets what is refused.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { createRuntimeQueryClient } from '@erp/runtime';
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  api: {
    config: { resolved: vi.fn<() => Promise<unknown>>() },
    records: { search: vi.fn<(input: unknown) => Promise<unknown>>() },
  },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history: { push: () => {} } }),
}));

const { queryClient: appClient } = await import('../src/api.ts');
const { SearchBox } = await import('../src/views/search.tsx');

const TYPE = '0190f200-0000-7000-8000-000000000103';
const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

let host: HTMLElement;
let root: Root;
let client: ReturnType<typeof createRuntimeQueryClient>;

beforeEach(async () => {
  fake.api.config.resolved.mockReset().mockResolvedValue({
    version: 1,
    config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
  });
  fake.api.records.search
    .mockReset()
    .mockResolvedValue({ rows: [{ typeId: TYPE, id: 'Hidden deal', values: {} }] });
  appClient.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient();
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <SearchBox />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await type('big');
  await vi.waitFor(async () => {
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    expect(host.textContent).toContain('Hidden deal');
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
});

async function type(value: string): Promise<void> {
  const input = host.querySelector('input') as HTMLInputElement;
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
/** Searches the same words again. */
const again = () =>
  act(async () => {
    await client.refetchQueries({ queryKey: ['records.search'] });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const failure = (code: string) => Object.assign(new Error(code), { code });

it.each(['FORBIDDEN', 'NOT_FOUND'])(
  'draws no hit of before after %s, nor after a fault that follows it',
  async (code) => {
    fake.api.records.search.mockRejectedValue(failure(code));
    await again();
    expect(host.querySelector('[role="dialog"]')?.textContent).not.toBe('');
    expect(host.textContent).not.toContain('Hidden deal');
    fake.api.records.search.mockRejectedValue(failure('INTERNAL_SERVER_ERROR'));
    await again();
    expect(host.textContent).not.toContain('Hidden deal');
  },
);

it('keeps the hits when the network fails', async () => {
  fake.api.records.search.mockRejectedValue(new TypeError('Failed to fetch'));
  await again();
  expect(host.textContent).toContain('Hidden deal');
});

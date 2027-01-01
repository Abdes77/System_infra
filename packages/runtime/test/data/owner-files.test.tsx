// The files of a record, with the same check as the other members (`owner-print.test.tsx`).
import type { RecordFilesAccess } from '@erp/blocks';
import { useBlockRuntime } from '@erp/blocks';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { deferred, FakeApiError, fakeApi, flush, meOf } from './helpers.tsx';

// Loaded at the first use, which takes the machine's time and not the test's clock.
await import('../../src/data/files.ts');

const meAs = (user: string) => ({ ...meOf({ user }), features: ['core', 'files.attachments'] });
const FILE = ['type', 'r1', 'field', 'f1'] as const;
const LINK = { url: 'https://files.example.test/f1', expiresAt: '' };

let files: RecordFilesAccess;
function Reader() {
  files = useBlockRuntime('Reader').recordFiles as RecordFilesAccess;
  return null;
}

let root: Root;
let cache = createRuntimeQueryClient();
const tab = { opener: null, close: vi.fn(), followed: [] as string[] };
beforeEach(() => {
  vi.useFakeTimers();
  cache = createRuntimeQueryClient();
  root = createRoot(document.createElement('div'));
  tab.close.mockClear();
  tab.followed = [];
  const createElement = () => {
    const link = { href: '', rel: '', click: () => tab.followed.push(link.href) };
    return link;
  };
  vi.spyOn(window, 'open').mockImplementation(
    () =>
      ({
        ...tab,
        sessionStorage: { clear() {} },
        document: { createElement, body: { append() {} } },
      }) as unknown as Window,
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The page of the first; answers what makes the second the one who is signed in. */
async function mount(download: () => Promise<typeof LINK>) {
  const base = fakeApi();
  base.me.mockImplementation(async () => meAs('u1'));
  const api = { ...base.api, files: { info: vi.fn(), download } } as unknown as RuntimeApi;
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={cache}>
        <Reader />
      </RuntimeDataProvider>,
    );
  });
  await flush();
  return async () => {
    base.me.mockImplementation(async () => meAs('u2'));
    await act(async () => cache.setQueryData(['me'], meAs('u2')));
    await flush();
  };
}

it('the address the first asked for opens no file once the second is known', async () => {
  const link = deferred<typeof LINK>();
  const download = vi.fn(() => link.promise);
  const second = await mount(download);
  const ended = files.open(...FILE).catch((error: unknown) => error);
  await flush();
  expect(download).toHaveBeenCalledTimes(1);
  await second();
  link.resolve(LINK);
  expect(await ended).toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(tab.followed).toEqual([]);
  expect(tab.close).toHaveBeenCalledTimes(1);
});

it('the second is not told why the first was refused', async () => {
  const link = deferred<typeof LINK>();
  const second = await mount(() => link.promise);
  const ended = files.open(...FILE).catch((error: unknown) => error);
  await flush();
  await second();
  link.reject(new FakeApiError('NOT_FOUND'));
  expect(await ended).toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(tab.close).toHaveBeenCalledTimes(1);
});

it('a press of the first page sends nothing in the name of the second, who opens their own', async () => {
  const download = vi.fn(async () => LINK);
  const second = await mount(download);
  const { open } = files;
  await second();
  await expect(open(...FILE)).rejects.toBeDefined();
  expect(download).not.toHaveBeenCalled();
  await files.open(...FILE);
  expect(tab.followed).toEqual([LINK.url]);
});

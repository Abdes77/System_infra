// The code of a record's head comes late (TUI01S20): until it is here, and when it cannot be loaded,
// the page's own title stands there and the page works; who opens the page by the app's loader
// waits for it with the blocks' code, so that the head is there with the first paint.
import type { BlockDefinition } from '@erp/blocks';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { deferred, fakeApi, meOf } from '../data/helpers.tsx';
import type { MountedApp } from './helpers.tsx';

const PATH = '../../src/render/RecordHead.tsx';
const ID = '0190a2c4-0000-7000-8000-0000000000a1';

let app: MountedApp | undefined;
beforeEach(() => {
  vi.resetModules();
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.doUnmock(PATH);
});

/** The page of a record, whose head has the code `chunk` answers; everything is loaded anew. */
async function setup(chunk: () => Promise<object>) {
  vi.doMock(PATH, chunk);
  const helpers = await import('./helpers.tsx');
  const { loadPage, openablePages, PageView } = await import('../../src/index.ts');
  const { config, mountApp, nav, node, page, testRegistry } = helpers;
  const detail = node('detail', { typeId: 'task', recordId: { var: 'page.item' } });
  const params = [{ name: 'item', type: 'id' as const }];
  const cfg = config([page('task', 'Task', detail, { params })], [nav('i', 'Task', 'task')]);
  const registry = testRegistry();
  const block: BlockDefinition<object> = {
    type: 'detail',
    version: 1,
    feature: 'core',
    settings: z.object({}),
    migrate: (settings) => settings as object,
    component: async () => ({ default: () => <p data-testid="block">the block</p> }),
  };
  registry.register(block);
  const { api } = fakeApi();
  const href = `/p/task?item=${ID}`;
  const rt = { config: cfg, registry, api, openable: openablePages(cfg) };
  return {
    ...helpers,
    open: async () => {
      app = await mountApp(cfg, href, { api, registry, children: <PageView /> });
    },
    load: () => loadPage(rt, new QueryClient(), href, meOf() as never),
  };
}
const named = { default: () => <h1>The name</h1> };
const block = () => document.querySelector('[data-testid="block"]')?.textContent;

it('the page is there with its own title until the code has come', async () => {
  const chunk = deferred<object>();
  const { h1, open, settle } = await setup(() => chunk.promise);
  await open();
  expect(h1()).toBe('Task');
  expect(block()).toBe('the block');
  chunk.resolve(named);
  await vi.waitFor(async () => {
    await settle();
    expect(h1()).toBe('The name');
  });
});

it('code that cannot be loaded leaves the page its own title', async () => {
  const { h1, open, load } = await setup(async () => {
    throw new Error('no network');
  });
  await load();
  await open();
  expect(h1()).toBe('Task');
  expect(document.querySelectorAll('[data-slot="page-header"]')).toHaveLength(1);
  expect(block()).toBe('the block');
});

it('the loader of the page waits for it', async () => {
  const chunk = deferred<object>();
  const { load } = await setup(() => chunk.promise);
  let done = false;
  const loading = load().then(() => {
    done = true;
  });
  await new Promise((r) => setTimeout(r, 50));
  expect(done).toBe(false);
  chunk.resolve(named);
  await loading;
  expect(done).toBe(true);
});

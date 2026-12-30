// The switch between the tree and the visual mode of the page editor: offered only with the
// feature `editor.visual`, and the visual editor (Puck) is a chunk loaded when it is chosen.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { AppShell, MainAction, PageHeader } from '@erp/ui';
import { act, type ReactNode } from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { puckConfig } from '../../src/puck/config.tsx';
import { VisualEnvProvider } from '../../src/puck/env.tsx';
import { click, lookups, type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID, puckTimersOver, registry } from './session.tsx';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const page = {
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: {
    id: id(1),
    type: 'text',
    v: 1,
    settings: { text: { en: 'Top' } },
    children: [
      { id: id(2), type: 'text', v: 1, settings: { text: { en: 'First' } } },
      { id: id(3), type: 'text', v: 1, settings: { text: { en: 'Second' } } },
    ],
  },
};

const me = (features: string[]) =>
  ({ me: { get: vi.fn(async () => ({ features })) }, builder: {} }) as unknown as BuilderApi;

let view: Mounted | undefined;
afterAll(puckTimersOver);
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function open(features: string[]) {
  const source = memorySource(page);
  view = mount();
  await view.render(<Builder api={me(features)} registry={registry} source={source} />);
  await settle();
  const list = view.host.querySelector('[data-slot="page-list"] button');
  await click(list);
  await settle();
  expect(PAGE_ID).toBeTruthy();
  return { host: view.host, source };
}

describe('the canvas', () => {
  it('keeps the main button of a block it draws, which never lands in the page around it', async () => {
    const own = createRegistry();
    registerStandardBlocks(own);
    own.register({
      type: 'x_main',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: () => ({}),
      component: async () => ({ default: () => <MainAction>Save the deal</MainAction> }),
    });
    const [first] = page.root.children;
    const source = memorySource({
      ...page,
      root: { ...page.root, children: [{ ...first, type: 'x_main', settings: {} }] },
    } as typeof page);
    view = mount();
    await view.render(
      <AppShell
        nav={[]}
        user={{ name: 'A' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Sidebar"
        closeLabel="Close"
      >
        <PageHeader title="Customize" />
        <Builder api={me(['core', 'builder', 'editor.visual'])} registry={own} source={source} />
      </AppShell>,
    );
    await settle();
    const { host } = view;
    await click(host.querySelector('[data-slot="page-list"] button'));
    await settle();
    await click(host.querySelector('[data-slot="editor-mode"] [data-mode="visual"]'));
    const save = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save the deal');
    for (let i = 0; i < 40 && !save(); i++) await settle(50);
    expect(save()?.closest('[data-slot="visual-block"]')?.getAttribute('data-block-type')).toBe(
      'x_main',
    );
  });
});

describe('the mode switch', () => {
  it('is not offered without the feature', async () => {
    const { host } = await open(['core', 'builder']);
    expect(host.querySelector('[data-slot="editor-mode"]')).toBeNull();
    expect(host.querySelector('[data-slot="block-tree"]')).not.toBeNull();
  });

  it('is offered with the feature; the visual mode draws the blocks of the page in Puck', async () => {
    const { host, source } = await open(['core', 'builder', 'editor.visual']);
    const mode = host.querySelector('[data-slot="editor-mode"]');
    expect(mode).not.toBeNull();
    expect(mode?.querySelector('[data-mode="tree"]')?.getAttribute('aria-pressed')).toBe('true');
    await click(mode?.querySelector('[data-mode="visual"]'));
    for (let i = 0; i < 40 && host.querySelectorAll('[data-slot="visual-block"]').length < 3; i++) {
      await settle(50);
    }
    expect(host.querySelector('[data-slot="visual-editor"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="block-tree"]')).toBeNull();
    const blocks = [...host.querySelectorAll('[data-slot="visual-block"]')].map((b) =>
      b.getAttribute('data-block-id'),
    );
    expect(blocks).toEqual([id(1), id(2), id(3)]);
    // Looking at the page changes nothing: no operation is sent.
    expect(source.calls).toHaveLength(0);
    await click(host.querySelector('[data-mode="tree"]'));
    expect(host.querySelector('[data-slot="block-tree"]')).not.toBeNull();
  });
});

describe('the actions of a block', () => {
  it('the button of an event has its visible text as its name (QU05.38)', async () => {
    const config = puckConfig({
      registry,
      features: ['core'],
      page,
      label: (key) => key,
      categoryTitle: 'Blocks',
    });
    const field = config.components.list?.fields?.on as unknown as {
      render(props: object): ReactNode;
    };
    view = mount();
    await view.render(
      <VisualEnvProvider value={{ lookups, registry }}>
        {field.render({ value: undefined, onChange: vi.fn() })}
      </VisualEnvProvider>,
    );
    const buttons = [...view.host.querySelectorAll('[data-slot="block-events"] button')];
    expect(buttons.map((b) => b.textContent)).toContain('Add an action: On rowClick');
    for (const b of buttons) {
      expect(b.getAttribute('aria-label') ?? b.textContent).toContain(b.textContent);
    }
  });
});

// A block with `shown` on the canvas of the visual editor (TIP14S03): the canvas has no records,
// so such a block has nothing to show there and gets a labelled stand-in, to be seen and picked.
import {
  type AnyBlockDefinition,
  createRegistry,
  registerStandardBlocks,
  settingsJsonSchema,
} from '@erp/blocks';
import type { BlockNode, JsonObject } from '@erp/config';
import { act } from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi, emptySettings } from '../../src/index.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, puckTimersOver } from './session.tsx';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PANELS = id(2);
const TEXT = id(3);
const VALID = { on: 'customer', typeId: id(90), recordId: { value: id(91) } };
const SENTENCE = 'Shown to people on the published page when there is something to show.';

const page = (settings: JsonObject) => ({
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: {
    id: id(1),
    type: 'text',
    v: 1,
    settings: { text: { en: 'Top' } },
    children: [
      { id: PANELS, type: 'module_panels', v: 1, settings },
      { id: TEXT, type: 'text', v: 1, settings: { text: { en: 'Words' } } },
    ] satisfies BlockNode[],
  },
});

const standard = createRegistry();
registerStandardBlocks(standard);

/** The standard blocks, with members of `module_panels` replaced. */
function registryWith(over: Partial<AnyBlockDefinition> = {}) {
  const registry = createRegistry();
  for (const def of standard.list()) {
    registry.register(def.type === 'module_panels' ? { ...def, ...over } : def);
  }
  return registry;
}

let view: Mounted | undefined;
afterAll(puckTimersOver);
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.restoreAllMocks();
});

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

/** Opens the page in the visual mode and answers what the canvas draws of a block. */
async function canvas(settings: JsonObject, registry = registryWith()) {
  const api = {
    me: { get: async () => ({ features: ['core', 'builder', 'editor.visual'] }) },
    builder: {},
  } as unknown as BuilderApi;
  view = mount();
  const { host } = view;
  await view.render(
    <Builder api={api} registry={registry} source={memorySource(page(settings))} />,
  );
  await settle();
  await click(host.querySelector('[data-slot="page-list"] button'));
  await settle();
  await click(host.querySelector('[data-mode="visual"]'));
  const words = () => host.querySelector(`[data-block-id="${TEXT}"]`)?.textContent ?? '';
  for (let i = 0; i < 80 && !words().includes('Words'); i++) await settle(50);
  expect(words()).toBe('Words');
  return (blockId: string) =>
    host.querySelector(`[data-slot="visual-block"][data-block-id="${blockId}"]`) as HTMLElement;
}
const standIn = (block: HTMLElement) => block.querySelector('[data-slot="visual-block-absent"]');
const placeholder = (block: HTMLElement) =>
  block.querySelector('[data-slot="block-placeholder"]')?.getAttribute('data-reason') ?? null;

describe('a block with `shown` on the canvas', () => {
  it('has a stand-in with its name and one sentence, the other blocks have none', async () => {
    const blockOf = await canvas(VALID);
    const lines = [...(standIn(blockOf(PANELS))?.children ?? [])].map((c) => c.textContent);
    expect(lines).toEqual(['Record panels', SENTENCE]);
    expect(blockOf(PANELS).children).toHaveLength(1);
    expect(standIn(blockOf(TEXT))).toBeNull();
  });

  it('has none when its feature is off', async () => {
    const blockOf = await canvas(VALID, registryWith({ feature: 'records.pdf' }));
    expect(blockOf(PANELS).innerHTML).toBe('');
  });

  it('shows the usual placeholder with the settings it is inserted with', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const def = standard.get('module_panels') as AnyBlockDefinition;
    const inserted = emptySettings(settingsJsonSchema(def)) as JsonObject;
    expect(def.settings.safeParse(inserted).success).toBe(false);
    const blockOf = await canvas(inserted);
    expect(placeholder(blockOf(PANELS))).toBe('migrate');
    expect(standIn(blockOf(PANELS))).toBeNull();
  });

  it('is drawn itself, without a stand-in, when it has something to show', async () => {
    const component = async () => ({ default: () => <p>the block itself</p> });
    const blockOf = await canvas(VALID, registryWith({ shown: () => true, component }));
    await settle();
    expect(blockOf(PANELS).textContent).toBe('the block itself');
    expect(standIn(blockOf(PANELS))).toBeNull();
  });
});

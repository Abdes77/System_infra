// The button of a list that makes a record: its text from `createLabel` in the page's language.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { click, itemType, listRuntime, TITLE, TYPE, wait } from './helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b4';
const settings = { typeId: TYPE, columns: [{ field: TITLE }] };

let view: Mounted;
let registry: BlockRegistry;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await listBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  emit = vi.fn();
});
afterEach(async () => {
  view.unmount();
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

async function show(extra: Record<string, unknown> = {}, canCreate = true) {
  const node = { id: NODE_ID, type: 'list', v: 1, settings: { ...settings, ...extra } };
  await view.render(
    <BlockRuntimeContext.Provider value={listRuntime({ type: itemType(canCreate) }).runtime}>
      <BlockBoundary registry={registry} node={node as BlockNode} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !view.host.querySelector('[data-slot="list-block"]'); i++) {
    await wait(10);
  }
}
/** The button at the end of the toolbar. */
const button = () =>
  view.host.querySelector('[data-slot="list-toolbar"] button.ms-auto') as HTMLButtonElement | null;

describe('list block: the create button', () => {
  it("says createLabel in the page's language and emits create", async () => {
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    await show({ createLabel: { en: 'New quote', de: 'Neues Angebot' } });
    expect(button()?.textContent).toBe('Neues Angebot');
    await click(button());
    expect(emit).toHaveBeenCalledWith('create');
  });

  it("takes another language of the map when the page's is missing", async () => {
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    await show({ createLabel: { en: 'New quote' } });
    expect(button()?.textContent).toBe('New quote');
  });

  it('says "New record" without a label or with an empty one', async () => {
    await show();
    expect(button()?.textContent).toBe('New record');
    await show({ createLabel: {} });
    expect(button()?.textContent).toBe('New record');
  });

  it('is absent without the create right, whatever its label', async () => {
    await show({ createLabel: { en: 'New quote' } }, false);
    expect(button()).toBeNull();
    expect(view.host.textContent).not.toContain('New quote');
  });
});

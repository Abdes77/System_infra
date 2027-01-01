// "Who can see this?" on a record (TUI02S12b): the last button of the detail block, there only when
// the runtime has `recordAccess`.
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../src';
import { detailBlock } from '../src/blocks/detail/definition.ts';
import { type Mounted, mount } from './contract/helpers.tsx';
import { click, formRuntime, formType, RECORD, TITLE, TYPE, wait } from './form/helpers.tsx';

const NODE: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000b4',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { var: 'page.item' },
    sections: [{ fields: [TITLE] }],
    showPdf: true,
  },
};

let view: Mounted;
let registry: BlockRegistry;
beforeAll(async () => {
  await detailBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(() => view.unmount());

/** The detail block for a user who may change the record, or may not. */
async function show(more: Partial<BlockRuntime>, update = true) {
  const { runtime } = formRuntime({ type: formType({ update }) });
  await view.render(
    <BlockRuntimeContext.Provider value={{ ...runtime, ...more }}>
      <BlockBoundary registry={registry} node={NODE} emit={vi.fn()} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !view.host.querySelector('[data-slot="detail-block"]'); i++) {
    await wait(10);
  }
  expect(view.host.textContent).toContain('Item 7');
}
const buttons = () => [...view.host.querySelectorAll('button')].map((b) => b.textContent);
const button = () => view.host.querySelector('[data-slot="record-access"]');

describe('"Who can see this?" on a record', () => {
  it('is the last of the buttons and opens the page for this record', async () => {
    const open = vi.fn();
    await show({ recordAccess: { open } });
    expect(buttons()).toEqual(['Edit', 'Who can see this?']);
    await click(button());
    expect(open.mock.calls).toEqual([[TYPE, RECORD]]);
  });

  it('is drawn when it is the only button', async () => {
    await show({ recordAccess: { open: vi.fn() } }, false);
    expect(buttons()).toEqual(['Who can see this?']);
  });

  it('leaves no sign where the app does not offer it', async () => {
    await show({});
    expect(buttons()).toEqual(['Edit']);
    expect(view.host.innerHTML).not.toMatch(/record-access|who can see/i);
  });

  it('leaves no empty row of buttons', async () => {
    await show({}, false);
    expect(buttons()).toEqual([]);
    expect(view.host.querySelector('[data-slot="detail-block"] > .justify-end')).toBeNull();
  });
});

// The detail block on a page: a record in sections, only the fields the user sees, and the
// event `edit` for a user who may change the record.
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { detailBlock } from '../../src/blocks/detail/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  type FormRuntime,
  formRuntime,
  formType,
  PRICE,
  QTY,
  RECORD,
  row,
  SECRET,
  STATUS,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b3';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'detail', v: 1, settings }) as BlockNode;
const settings = {
  typeId: TYPE,
  recordId: { var: 'page.item' },
  sections: [
    { title: { en: 'Main' }, fields: [TITLE, QTY, SECRET] },
    { fields: [PRICE, STATUS, 'version'] },
  ],
};

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await detailBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = formRuntime();
  emit = vi.fn();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(s: Record<string, unknown> = settings, runtime = rt) {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime.runtime}>
      <BlockBoundary registry={registry} node={node(s)} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="detail-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const texts = (sel: string) => all(sel).map((e) => e.textContent?.trim());

describe('detail block', () => {
  it('shows the fields the user sees in their sections, system fields included', async () => {
    await show();
    expect(rt.reads.at(-1)).toBe(RECORD);
    expect(texts('h3')).toEqual(['Main']);
    expect(texts('dt')).toEqual(['Title', 'Quantity', 'Price', 'Status', 'Version']);
    expect(texts('dd')).toEqual(['Item 7', '7', '€70.00', 'Open', '3']);
  });

  it('emits edit with the record for a user who may update it, and offers nothing else', async () => {
    await show();
    const edit = all('button').find((b) => b.textContent === 'Edit');
    await click(edit);
    expect(emit).toHaveBeenCalledWith(
      'edit',
      expect.objectContaining({ id: row(7).id, version: 3, [TITLE]: 'Item 7' }),
    );
    rt = formRuntime({ type: formType({ update: false }) });
    await show(settings, rt);
    expect(all('button')).toHaveLength(0);
  });

  it('says so when no record is named, it does not exist, or the type is not visible', async () => {
    const text = () => q('[data-slot="detail-block"]')?.textContent;
    rt = formRuntime({ page: {} });
    await show(settings, rt);
    expect(text()).toBe('No record is chosen.');
    rt = formRuntime();
    rt.server.row = null;
    await show(settings, rt);
    expect(text()).toBe('This record does not exist or you may not see it.');
    await show({ ...settings, typeId: '0190a2c4-0000-7000-8000-0000000000c1' }, rt);
    expect(text()).toBe('This view is not available.');
  });
});

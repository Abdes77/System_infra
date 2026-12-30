// The look of a record's details (mock-up 24): a card per section, label above value, long text
// over the full width, a choice as a badge, and the buttons above the cards.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { detailBlock } from '../../src/blocks/detail/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  formRuntime,
  formType,
  PRICE,
  QTY,
  row,
  STATUS,
  TITLE,
  TYPE,
  wait,
} from '../form/helpers.tsx';

const NOTES = '0190a2c4-0000-7000-8000-000000000016';
const base = formType();
const type = {
  ...base,
  fields: [
    ...base.fields,
    { ...base.fields[0], id: NOTES, key: 'x_notes', type: 'longText', name: { en: 'Notes' } },
  ],
} as ResolvedRecordType;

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

async function show(values = row(7).values) {
  const rt = formRuntime({ type });
  rt.server.row = { ...row(7), values };
  const settings = {
    typeId: TYPE,
    recordId: { var: 'page.item' },
    sections: [{ title: { en: 'Main' }, fields: [TITLE, QTY, PRICE, STATUS] }, { fields: [NOTES] }],
  };
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary
        registry={registry}
        node={
          {
            id: '0190a2c4-0000-7000-8000-0000000000b4',
            type: 'detail',
            v: 1,
            settings,
          } as BlockNode
        }
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="detail-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];

describe('detail block: the look of mock-up 24', () => {
  it('puts each section in a card, each label before its value', async () => {
    await show();
    expect(all('[data-slot="detail-section"]')).toHaveLength(2);
    expect(q('[data-slot="detail-section"]')?.className).toContain('bg-card');
    for (const pair of all('dl > div[data-field]'))
      expect([...pair.children].map((c) => c.tagName)).toEqual(['DT', 'DD']);
    expect(all('dl > div[data-field]')).toHaveLength(5);
  });

  it('gives long text the full width, and no other field', async () => {
    await show();
    const wide = all('div[data-field]').filter((d) => d.classList.contains('col-span-full'));
    expect(wide.map((d) => d.getAttribute('data-field'))).toEqual([NOTES]);
  });

  it('shows a choice as a badge and keeps the value first in its cell', async () => {
    await show();
    const status = q(`div[data-field="${STATUS}"] dd`)?.firstElementChild;
    expect(status?.getAttribute('data-variant')).toBe('secondary');
    expect(status?.textContent).toBe('Open');
    expect(q(`div[data-field="${PRICE}"] dd`)?.innerHTML).toBe(
      '<span data-slot="field-value" data-type="money">€70.00</span>',
    );
  });

  it('shows an empty choice as empty', async () => {
    const { [STATUS]: _, ...values } = row(7).values;
    await show(values);
    const status = q(`div[data-field="${STATUS}"] dd`)?.firstElementChild;
    expect(status?.hasAttribute('data-empty')).toBe(true);
    expect(status?.hasAttribute('data-variant')).toBe(false);
  });

  it('puts the buttons above the cards', async () => {
    await show();
    const first = q('[data-slot="detail-block"]')?.firstElementChild;
    expect(first?.querySelector('button')?.textContent).toBe('Edit');
  });
});

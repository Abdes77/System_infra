// The look of the form (mock-up 25): the note on required fields, the two columns and what
// spans them, and the one footer with Cancel before Save. happy-dom lays nothing out, so the
// columns are checked as the classes that make them.
import type { ResolvedRecordType } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { formBlock } from '../../src/blocks/form/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  formRuntime,
  formType,
  QTY,
  row,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const NOTE = 'Fields marked * are required.';
const LONG = '0190a2c4-0000-7000-8000-0000000000e1';
const MANY = '0190a2c4-0000-7000-8000-0000000000e2';
const settings = {
  typeId: TYPE,
  mode: 'create',
  sections: [{ fields: [TITLE, QTY, STATUS, LONG, MANY] }],
};

function type(change: Record<string, unknown> = {}, create = true): ResolvedRecordType {
  const base = formType({ create });
  const extra = [
    { id: LONG, key: 'x_note', type: 'longText', label: { en: 'Note' } },
    {
      id: MANY,
      key: 'x_tags',
      type: 'multiChoice',
      label: { en: 'Tags' },
      options: [{ id: 'a', label: { en: 'A' } }],
    },
  ];
  return {
    ...base,
    fields: [...base.fields, ...extra].map((f) => (f.id === TITLE ? { ...f, ...change } : f)),
  } as ResolvedRecordType;
}

let view: Mounted;
let registry: BlockRegistry;

beforeAll(async () => {
  await formBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(() => {
  view.unmount();
});

async function show(
  record: ResolvedRecordType,
  props: Record<string, unknown> = settings,
  rt = formRuntime({ type: record }),
) {
  const node = { id: '0190a2c4-0000-7000-8000-0000000000b2', type: 'form', v: 1, settings: props };
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node as never} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="form-footer"]'); i++) await wait(10);
  // A block that never rendered its form would pass every "has no note".
  expect(q('[data-slot="form-footer"]')).not.toBeNull();
}
const q = <E extends Element = Element>(sel: string) => view.host.querySelector<E>(sel);
const text = () => view.host.textContent ?? '';

describe('form block: look', () => {
  it('says what the star means, above the fields, when a required field can be edited', async () => {
    await show(type());
    expect(text()).toContain(NOTE);
    expect(text().indexOf(NOTE)).toBeLessThan(text().indexOf('Title'));
  });

  it.each([
    ['no field is required', { required: false }],
    ['the required field is read-only', { readonly: true }],
  ])('has no note when %s', async (_name, change) => {
    await show(type(change));
    expect(text()).not.toContain(NOTE);
  });

  it('has no note when the record may not be changed', async () => {
    const record = type();
    await show(
      { ...record, access: { ...record.access, update: { allow: false } } } as ResolvedRecordType,
      { ...settings, mode: 'edit', recordId: { var: 'page.item' } },
    );
    expect(text()).not.toContain(NOTE);
  });

  it('puts fields in two columns from 480 px, long text and multiple choice over both', async () => {
    await show(type());
    const section = q('[data-slot="form-section"]');
    expect(section?.classList).toContain('grid-cols-1');
    expect(section?.classList).toContain('@min-[480px]:grid-cols-2');
    expect(section?.parentElement?.classList).toContain('@container');
    const spans = (field: string) =>
      q(`[data-field="${field}"]`)?.classList.contains('@min-[480px]:col-span-2');
    expect([TITLE, QTY, STATUS, LONG, MANY].map(spans)).toEqual([false, false, false, true, true]);
  });

  it('draws Cancel, then Save, in one footer', async () => {
    await show(type());
    const buttons = [...view.host.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Save']);
    expect(buttons.every((b) => b.closest('[data-slot="form-footer"]'))).toBe(true);
    expect(buttons.map((b) => [b.type, b.dataset.variant, b.dataset.size])).toEqual([
      ['button', 'outline', 'default'],
      ['submit', 'default', 'default'],
    ]);
  });

  it('draws the reload button of a conflict as high as the other buttons', async () => {
    const rt = formRuntime({ type: type() });
    rt.conflict = { ...row(7), version: 5 };
    await show(type(), { ...settings, mode: 'edit', recordId: { var: 'page.item' } }, rt);
    await setValue(q(`[data-field="${TITLE}"] input`) as HTMLInputElement, 'Mine');
    q('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    for (let i = 0; i < 100 && !q('[data-slot="form-conflict"]'); i++) await wait(10);
    const reload = q<HTMLButtonElement>('[data-slot="form-conflict"] button');
    expect(reload?.textContent).toBe('Reload');
    expect(reload?.dataset.size).toBe('default');
  });
});

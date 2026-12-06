// The form block on a page: create, edit with only the changed fields, required fields, a save
// on an outdated version (conflict), read-only fields and fields the user does not see.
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
import { formBlock } from '../../src/blocks/form/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  type FormRuntime,
  formRuntime,
  formType,
  QTY,
  RECORD,
  row,
  SECRET,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b2';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'form', v: 1, settings }) as BlockNode;
const sections = [{ fields: [TITLE, QTY, STATUS, SECRET] }];
const edit = { typeId: TYPE, mode: 'edit', recordId: { var: 'page.item' }, sections };
const create = { typeId: TYPE, mode: 'create', sections };

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await formBlock.component();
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

async function show(settings: Record<string, unknown> = edit, runtime = rt) {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime.runtime}>
      <BlockBoundary registry={registry} node={node(settings)} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="form-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const input = (field: string) => q(`[data-field="${field}"] input, [data-field="${field}"] select`);
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const submit = () => click(button('Save'));

describe('form block: edit', () => {
  it('shows the record in the fields the user sees, with labels and the required mark', async () => {
    await show();
    expect(rt.reads.at(-1)).toBe(RECORD);
    expect(all('label').map((l) => l.textContent)).toEqual(['Title *', 'Quantity', 'Status']);
    expect((input(TITLE) as HTMLInputElement).value).toBe('Item 7');
    expect((input(QTY) as HTMLInputElement).value).toBe('7');
    expect((input(STATUS) as HTMLSelectElement).value).toBe('open');
    // Nothing changed yet: nothing to save.
    expect(button('Save')?.disabled).toBe(true);
  });

  it('sends only the changed fields with the version it started from, then emits saved', async () => {
    await show();
    await setValue(input(QTY), '12');
    expect(button('Save')?.disabled).toBe(false);
    await submit();
    expect(rt.updates).toEqual([
      { typeId: TYPE, id: RECORD, expectedVersion: 3, values: { [QTY]: 12 } },
    ]);
    expect(emit).toHaveBeenCalledWith(
      'saved',
      expect.objectContaining({ id: row(7).id, version: 4, [QTY]: 12 }),
    );
    expect(q('[data-slot="form-saved"]')?.textContent).toBe('Saved.');
  });

  it('sends a cleared field as null', async () => {
    await show();
    await setValue(input(QTY), '');
    await submit();
    expect(rt.updates[0]?.values).toEqual({ [QTY]: null });
  });

  it('refuses a save with a required field emptied and names the field', async () => {
    await show();
    await setValue(input(TITLE), '');
    await submit();
    expect(rt.updates).toHaveLength(0);
    expect(q(`[data-field="${TITLE}"] [data-slot="field-required"]`)?.textContent).toBe(
      'This field is required.',
    );
    expect(q(`[data-field="${QTY}"] [data-slot="field-required"]`)).toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it('refuses a save while an input is invalid', async () => {
    await show();
    await setValue(input(QTY), 'abc');
    await setValue(input(TITLE), 'Changed');
    await submit();
    expect(rt.updates).toHaveLength(0);
    expect(q(`[data-field="${QTY}"] [role="alert"]`)?.textContent).toBe(
      'This value has the wrong kind.',
    );
  });

  it('keeps the input on a conflict, marks the fields that differ and overwrites nothing', async () => {
    rt.conflict = {
      ...row(7),
      version: 5,
      values: { ...row(7).values, [TITLE]: 'Theirs', [QTY]: 7 },
    };
    await show();
    await setValue(input(TITLE), 'Mine');
    await setValue(input(QTY), '7');
    await submit();
    expect(rt.updates).toHaveLength(1);
    expect(q('[data-slot="form-conflict"]')?.textContent).toContain('Someone else changed');
    expect((input(TITLE) as HTMLInputElement).value).toBe('Mine');
    expect(all('[data-conflict]').map((e) => e.getAttribute('data-field'))).toEqual([TITLE]);
    expect(q(`[data-field="${TITLE}"] [data-slot="field-differs"]`)).not.toBeNull();
    expect(emit).not.toHaveBeenCalled();
    // A second save is not sent on an outdated version.
    expect(button('Save')?.disabled).toBe(true);
    await submit();
    expect(rt.updates).toHaveLength(1);
  });

  it("reloads after a conflict: the user's input is dropped and the record is read again", async () => {
    rt.conflict = { ...row(7), version: 5, values: { ...row(7).values, [TITLE]: 'Theirs' } };
    await show();
    await setValue(input(TITLE), 'Mine');
    await submit();
    rt.server.row = rt.conflict;
    rt.conflict = null;
    await click(button('Reload'));
    expect(rt.refetch).toHaveBeenCalled();
    await show(); // the runtime re-renders the block when the read finishes
    expect(q('[data-slot="form-conflict"]')).toBeNull();
    expect((input(TITLE) as HTMLInputElement).value).toBe('Theirs');
    await setValue(input(QTY), '8');
    await submit();
    expect(rt.updates.at(-1)).toEqual({
      typeId: TYPE,
      id: RECORD,
      expectedVersion: 5,
      values: { [QTY]: 8 },
    });
  });

  it('shows a newer version from the server only while the user has no edits', async () => {
    await show();
    await setValue(input(QTY), '9');
    rt.server.row = { ...row(7), version: 6, values: { ...row(7).values, [QTY]: 100 } };
    await show();
    await submit();
    expect(rt.updates[0]).toMatchObject({ expectedVersion: 3, values: { [QTY]: 9 } });
  });

  it('shows a failed save without a conflict as a plain message', async () => {
    rt.runtime.useAction = () => ({
      run: async () => {},
      removeRecord: async () => {},
      createRecord: async () => row(1),
      updateRecord: async () => {
        throw Object.assign(new Error('no'), { code: 'FORBIDDEN' });
      },
    });
    await show();
    await setValue(input(QTY), '1');
    await submit();
    expect(q('[data-slot="form-error"]')?.textContent).toBe('The record could not be saved.');
    expect(q('[data-slot="form-conflict"]')).toBeNull();
    expect((input(QTY) as HTMLInputElement).value).toBe('1');
  });

  it('renders read-only fields as values and offers no save without the right to update', async () => {
    const type = formType({ update: false });
    rt = formRuntime({ type });
    await show(edit, rt);
    expect(input(TITLE)).toBeNull();
    expect(q(`[data-field="${TITLE}"] [data-slot="field-value"]`)?.textContent).toBe('Item 7');
    expect(button('Save')).toBeUndefined();

    const readonlyType = formType();
    rt = formRuntime({
      type: {
        ...readonlyType,
        fields: readonlyType.fields.map((f) => (f.id === QTY ? { ...f, readonly: true } : f)),
      },
    });
    await show({ ...edit, sections: [{ fields: [TITLE, QTY] }] }, rt);
    expect(input(QTY)).toBeNull();
    expect(q(`[data-field="${QTY}"] [data-slot="field-value"]`)?.textContent).toBe('7');
    expect(input(TITLE)).not.toBeNull();
  });

  it('says so when no record is named, it does not exist, or the type is not visible', async () => {
    const text = () => q('[data-slot="form-block"]')?.textContent;
    rt = formRuntime({ page: {} });
    await show(edit, rt);
    expect(text()).toBe('No record is chosen.');
    rt = formRuntime();
    rt.server.row = null;
    await show(edit, rt);
    expect(text()).toBe('This record does not exist or you may not see it.');
    await show({ ...edit, typeId: '0190a2c4-0000-7000-8000-0000000000c1' }, rt);
    expect(text()).toBe('This form is not available.');
  });

  it('emits cancelled and drops the edits', async () => {
    await show();
    await setValue(input(QTY), '99');
    await click(button('Cancel'));
    expect(emit).toHaveBeenCalledWith('cancelled');
    expect((input(QTY) as HTMLInputElement).value).toBe('7');
  });
});

describe('form block: create', () => {
  it('reads no record, requires the required fields and creates with what was entered', async () => {
    await show(create);
    expect(rt.reads.every((id) => id === null)).toBe(true);
    await submit();
    expect(rt.creates).toHaveLength(0);
    expect(q(`[data-field="${TITLE}"] [data-slot="field-required"]`)).not.toBeNull();
    await setValue(input(TITLE), 'Brand new');
    await setValue(input(QTY), '5');
    await submit();
    expect(rt.creates).toEqual([{ typeId: TYPE, values: { [TITLE]: 'Brand new', [QTY]: 5 } }]);
    expect(emit).toHaveBeenCalledWith('saved', expect.objectContaining({ id: row(99).id }));
    // The form is empty again for the next record.
    expect((input(TITLE) as HTMLInputElement).value).toBe('');
    expect(q('[data-slot="field-required"]')).toBeNull();
  });

  it('is not offered to a user who may not create records of the type', async () => {
    rt = formRuntime({ type: formType({ create: false }) });
    await show(create, rt);
    expect(q('[data-slot="form-block"]')?.textContent).toBe(
      'You may not create records of this type.',
    );
  });
});

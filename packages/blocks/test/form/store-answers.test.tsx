// The existing form block with what the record store now answers: a required numbered field
// (`autoNumber`) the store fills, an update answered with a merged row, and a `CONFLICT` that
// carries the clashing `fields` of a refused merge. The form keeps today's behaviour; it gains nothing visible.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockDataError,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { formBlock } from '../../src/blocks/form/definition.ts';
import { missingRequired } from '../../src/blocks/form/model.ts';
import { fieldOf, type ListField } from '../../src/blocks/list/query.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  type FormRuntime,
  formRuntime,
  formType,
  QTY,
  RECORD,
  row,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b3';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'form', v: 1, settings }) as BlockNode;
const sections = [{ fields: [TITLE, QTY, STATUS] }];
const edit = { typeId: TYPE, mode: 'edit', recordId: { var: 'page.item' }, sections };
const create = { typeId: TYPE, mode: 'create', sections };

/** The item type with the title required and numbered by the store. */
function numberedType(): ResolvedRecordType {
  const base = formType();
  return {
    ...base,
    fields: base.fields.map((f) =>
      f.id === TITLE ? { ...f, required: true, autoNumber: { prefix: 'IT-', digits: 4 } } : f,
    ),
  } as ResolvedRecordType;
}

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

describe('form block: a required numbered field', () => {
  it('is never asked for, while a required field without a number still is', () => {
    const type = numberedType();
    const fields = [TITLE, QTY].map((ref) => fieldOf(type, ref) as ListField);
    expect(missingRequired(fields, () => undefined)).toEqual([]);
    const plain = formType();
    const plainFields = [TITLE, QTY].map((ref) => fieldOf(plain, ref) as ListField);
    expect(missingRequired(plainFields, () => undefined)).toEqual([TITLE]);
    expect(missingRequired(plainFields, () => '')).toEqual([TITLE]);
    expect(missingRequired(plainFields, () => 'x')).toEqual([]);
  });

  it('does not block a create: the record is created without it and the store numbers it', async () => {
    rt = formRuntime({ type: numberedType() });
    await show(create, rt);
    await setValue(input(QTY), '5');
    await submit();
    expect(q(`[data-field="${TITLE}"] [data-slot="field-required"]`)).toBeNull();
    expect(rt.creates).toEqual([{ typeId: TYPE, values: { [QTY]: 5 } }]);
    expect(emit).toHaveBeenCalledWith('saved', expect.objectContaining({ id: row(99).id }));
  });

  it('does not block an update of a record whose number is empty', async () => {
    rt = formRuntime({ type: numberedType() });
    const { [TITLE]: _none, ...rest } = row(7).values;
    rt.server.row = { ...row(7), values: rest };
    await show(edit, rt);
    await setValue(input(QTY), '12');
    await submit();
    expect(rt.updates).toEqual([
      { typeId: TYPE, id: RECORD, expectedVersion: 3, values: { [QTY]: 12 } },
    ]);
  });
});

describe('form block: what the store answers to an update', () => {
  it('a merged answer leaves the form saved and shows the merged row', async () => {
    // Another person changed the quantity (version 4); the store merged the person's title.
    const merged: RecordRow = {
      ...row(7),
      version: 5,
      values: { ...row(7).values, [TITLE]: 'Mine', [QTY]: 100 },
    };
    rt.runtime.useAction = () => ({
      run: async () => {},
      removeRecord: async () => {},
      createRecord: async () => row(1),
      updateRecord: async (typeId, id, expectedVersion, values) => {
        rt.updates.push({ typeId, id, expectedVersion, values });
        return merged;
      },
    });
    await show();
    await setValue(input(TITLE), 'Mine');
    await submit();
    expect(rt.updates).toEqual([
      { typeId: TYPE, id: RECORD, expectedVersion: 3, values: { [TITLE]: 'Mine' } },
    ]);
    expect(q('[data-slot="form-saved"]')?.textContent).toBe('Saved.');
    expect(q('[data-slot="form-conflict"]')).toBeNull();
    expect(emit).toHaveBeenCalledWith(
      'saved',
      expect.objectContaining({ id: RECORD, version: 5, [TITLE]: 'Mine', [QTY]: 100 }),
    );
    // The data layer hands the merged row to the block: it is what the form shows.
    rt.server.row = merged;
    await show();
    expect((input(TITLE) as HTMLInputElement).value).toBe('Mine');
    expect((input(QTY) as HTMLInputElement).value).toBe('100');
    expect(q('[data-slot="form-saved"]')?.textContent).toBe('Saved.');
    // The next save starts from the merged version.
    await setValue(input(QTY), '101');
    await submit();
    expect(rt.updates.at(-1)).toMatchObject({ expectedVersion: 5, values: { [QTY]: 101 } });
  });

  it('a CONFLICT with the clashing fields keeps the message, the marks and the input', async () => {
    const current: RecordRow = {
      ...row(7),
      version: 5,
      values: { ...row(7).values, [TITLE]: 'Theirs', [QTY]: 7 },
    };
    rt.runtime.useAction = () => ({
      run: async () => {},
      removeRecord: async () => {},
      createRecord: async () => row(1),
      updateRecord: async (typeId, id, expectedVersion, values) => {
        rt.updates.push({ typeId, id, expectedVersion, values });
        const error: BlockDataError = {
          code: 'CONFLICT',
          message: 'conflict',
          current,
          fields: [TITLE],
        };
        throw Object.assign(new Error('conflict'), error);
      },
    });
    await show();
    await setValue(input(TITLE), 'Mine');
    await setValue(input(QTY), '8');
    await submit();
    expect(rt.updates).toHaveLength(1);
    const message = q('[data-slot="form-conflict"]');
    expect(message?.textContent).toContain('Someone else changed this record.');
    expect(message?.textContent).toContain('reload');
    expect(button('Reload')).toBeTruthy();
    // The input is kept; the marks are those of `differing` (the person's changed fields whose
    // value on the server is different), as before: not narrowed to `fields`.
    expect((input(TITLE) as HTMLInputElement).value).toBe('Mine');
    expect((input(QTY) as HTMLInputElement).value).toBe('8');
    expect(all('[data-conflict]').map((e) => e.getAttribute('data-field'))).toEqual([TITLE, QTY]);
    // No per-field choice: the only control the message adds is the reload button.
    expect(message?.querySelectorAll('button')).toHaveLength(1);
    expect(emit).not.toHaveBeenCalled();
    expect(button('Save')?.disabled).toBe(true);
  });
});

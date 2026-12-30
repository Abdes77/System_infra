// A required company (`legalEntity`) in the form (step T14FS03): a new record is saved with the
// field empty, because the record store fills the default company; on edit it stays required,
// because an update never fills.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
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
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const ENTITY_FIELD = '0190a2c4-0000-7000-8000-000000000019';

function type(): ResolvedRecordType {
  const base = formType();
  return {
    ...base,
    fields: [
      ...base.fields,
      {
        ...(base.fields[0] as (typeof base.fields)[number]),
        id: ENTITY_FIELD,
        key: 'x_company',
        type: 'legalEntity',
        name: { en: 'Company' },
        order: 50,
        required: true,
      },
    ],
  } as ResolvedRecordType;
}

const sections = [{ fields: [TITLE, QTY, ENTITY_FIELD] }];
const edit = { typeId: TYPE, mode: 'edit', recordId: { var: 'page.item' }, sections };
const create = { typeId: TYPE, mode: 'create', sections };

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;

beforeAll(async () => {
  await formBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = formRuntime({ type: type() });
  // A member: who gets no list of the members is not offered the company at all.
  rt.runtime.people = {
    usePeople: () => ({ status: 'success', people: [] }),
    useNames: () => ({}),
  };
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

const q = (sel: string) => view.host.querySelector(sel);
const input = (field: string) => q(`[data-field="${field}"] input`);
const submit = () =>
  click(
    [...view.host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Save') as
      | HTMLButtonElement
      | undefined,
  );

async function show(settings: Record<string, unknown>) {
  const node = { id: '0190a2c4-0000-7000-8000-0000000000b4', type: 'form', v: 1, settings };
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node as BlockNode} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="form-block"]'); i++) await wait(10);
}

describe('form block: a required company', () => {
  it('is not asked for when the form creates, and is asked for otherwise', () => {
    const fields = [TITLE, ENTITY_FIELD].map((ref) => fieldOf(type(), ref) as ListField);
    const none = () => undefined;
    expect(missingRequired(fields, none, true)).toEqual([TITLE]);
    expect(missingRequired(fields, none, false)).toEqual([TITLE, ENTITY_FIELD]);
    expect(missingRequired(fields, none)).toEqual([TITLE, ENTITY_FIELD]);
  });

  it('saving a new record with the company empty reaches createRecord without it', async () => {
    await show(create);
    await setValue(input(TITLE), 'New item');
    await submit();
    expect(rt.creates).toEqual([{ typeId: TYPE, values: { [TITLE]: 'New item' } }]);
    expect(q('[data-slot="field-required"]')).toBeNull();
  });

  it('on edit a record with the company empty is not saved', async () => {
    await show(edit);
    await setValue(input(QTY), '12');
    await submit();
    expect(rt.updates).toEqual([]);
    expect(rt.creates).toEqual([]);
    expect(q(`[data-field="${ENTITY_FIELD}"] [data-slot="field-required"]`)).not.toBeNull();
  });
});

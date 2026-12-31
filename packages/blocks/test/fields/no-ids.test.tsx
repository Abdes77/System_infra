// No id of anything on the screen (spec of track TUI23, QU23.16): what stands in place of one in the
// values the blocks of the portal draw, for a customer (a runtime without the people lookup) and for
// a member, before and after the names have answered; and what a form of a customer has no input for.
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow, FieldValue as Stored } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  FieldInput,
  FieldValue,
  type LabelsState,
  registerPortalBlocks,
  type WidgetField,
} from '../../src';
import { type Mounted, mount } from '../contract/helpers';
import { formRuntime } from '../form/helpers';
import { itemType, QTY, row, setValue, TITLE, TYPE, wait } from '../list/helpers';

const id = (n: number) => `0190b7d1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const REF = id(1);
const USER = id(2);
const UNIT = id(3);
const ENTITY = id(4);
const FILE = id(5);
/** The record, the person, the unit, the company and the files the fields hold. */
const DEAL = id(11);
const PERSON = id(12);
const TEAM = id(13);
const COMPANY = id(14);
const TARGET = id(20);
const UNSEEN = 'A record you cannot see';

const holding: [string, WidgetField['type'], Stored][] = [
  [REF, 'reference', DEAL],
  [USER, 'user', PERSON],
  [UNIT, 'orgUnit', TEAM],
  [ENTITY, 'legalEntity', COMPANY],
  [FILE, 'attachment', [id(15), id(16)]],
];

/** The item type with a field of each kind that holds ids; `required` ones may not be empty. */
function type(required: readonly string[] = []): ResolvedRecordType {
  const base = itemType();
  const more = holding.map(([fieldId, fieldType]) => ({
    ...(base.fields[0] as ResolvedField),
    id: fieldId,
    key: `x_${fieldType}`,
    type: fieldType,
    name: { en: `The ${fieldType}` },
    required: required.includes(fieldId),
    ...(fieldType === 'reference' ? { targetTypeId: TARGET } : {}),
  }));
  return { ...base, fields: [...base.fields, ...more] } as ResolvedRecordType;
}

const record: RecordRow = {
  ...row(7),
  values: { ...row(7).values, ...Object.fromEntries(holding.map(([f, , v]) => [f, v])) },
};

/** What `useLabels` answers, whatever it is asked. */
let names: LabelsState;
let rt: ReturnType<typeof formRuntime>;
let view: Mounted;

beforeEach(() => {
  names = { status: 'success', labels: {} };
  view = mount();
  use(type());
});
afterEach(() => view.unmount());

function use(recordType: ResolvedRecordType): void {
  rt = formRuntime({ type: recordType });
  rt.server.row = record;
  const { runtime } = rt;
  runtime.useLabels = () => names;
  runtime.useRecords = () => ({
    status: 'success',
    rows: [record],
    error: null,
    hasMore: false,
    loadMore() {},
    refetch() {},
  });
}

const asMember = (runtime: BlockRuntime): BlockRuntime => ({
  ...runtime,
  people: {
    usePeople: () => ({ status: 'success', people: [{ id: PERSON, name: '' }] }),
    useNames: () => ({ [PERSON]: '' }),
  },
});

/** Everything a person sees or hears, without the attributes for the code. */
function readable(): string {
  const { host } = view;
  const said = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'].flatMap((name) =>
    [...host.querySelectorAll(`[${name}]`)].map((e) => e.getAttribute(name) ?? ''),
  );
  const typed = [...host.querySelectorAll('input')].map((i) => i.value);
  return [host.textContent, ...said, ...typed].join('\n');
}
const noIds = () => expect(readable()).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

async function show(node: React.ReactNode, runtime = rt.runtime) {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>{node}</BlockRuntimeContext.Provider>,
  );
}

async function showBlock(block: string, settings: Record<string, unknown>, runtime = rt.runtime) {
  const registry = createRegistry();
  registerPortalBlocks(registry);
  const node = { id: id(99), type: block, v: registry.get(block)?.version, settings } as BlockNode;
  await show(<BlockBoundary registry={registry} node={node} emit={() => {}} />, runtime);
  for (let k = 0; k < 200 && !view.host.querySelector('[data-block-id]'); k++) await wait(10);
  expect(view.host.querySelector('[data-block-id]')).not.toBeNull();
}
const value = (fieldId: string) =>
  view.host.querySelector(`[data-field="${fieldId}"] [data-slot="field-value"]`)?.textContent;
const save = () =>
  act(async () => {
    [...view.host.querySelectorAll('button')].find((b) => b.textContent === 'Save')?.click();
  });

const reference: WidgetField = {
  id: REF,
  key: 'deal',
  type: 'reference',
  targetTypeId: TARGET,
};

describe('a stored reference', () => {
  const said = async (state: LabelsState, field = reference) => {
    names = state;
    await show(<FieldValue field={field} value={DEAL} />);
    noIds();
    return view.host.textContent;
  };

  it('is named; nothing is said before the names have answered, nor when they fail', async () => {
    expect(await said({ status: 'pending', labels: {} })).toBe('');
    expect(await said({ status: 'error', labels: {} })).toBe('');
    expect(await said({ status: 'success', labels: { [DEAL]: 'Alpha heat pumps' } })).toBe(
      'Alpha heat pumps',
    );
  });

  it('is one the reader cannot see when the answer came without it', async () => {
    expect(await said({ status: 'success', labels: {} })).toBe(UNSEEN);
  });

  it('is a dash when it points to no type, as the system field `id`', async () => {
    const { targetTypeId: _none, ...nowhere } = reference;
    expect(await said({ status: 'success', labels: {} }, nowhere)).toBe('—');
  });

  it('is a dash when the reader may see the record, but no name of it', async () => {
    expect(await said({ status: 'success', labels: { [DEAL]: '' } })).toBe('—');
  });

  it('is the same in the input of a form', async () => {
    const input = () => <FieldInput field={reference} value={DEAL} onChange={() => {}} />;
    const chosen = () => view.host.querySelector('[data-slot="reference-selected"]')?.textContent;
    names = { status: 'pending', labels: {} };
    await show(input());
    noIds();
    expect(chosen()).toBe('');
    names = { status: 'success', labels: {} };
    await show(input());
    noIds();
    expect(chosen()).toBe(UNSEEN);
    // Open, with its choices.
    await act(async () => view.host.querySelector('input')?.focus());
    noIds();
    expect(view.host.querySelector('[role="option"]')).not.toBeNull();
  });
});

const fields = holding.map(([fieldId]) => fieldId);
const BLOCKS: [string, Record<string, unknown>][] = [
  ['list', { typeId: TYPE, columns: fields.map((field) => ({ field })), pageSize: 10, sort: [] }],
  ['detail', { typeId: TYPE, recordId: { var: 'page.item' }, sections: [{ fields }] }],
  [
    'board',
    { typeId: TYPE, columnFieldId: id(30), titleFieldId: REF, cardFieldIds: [USER, UNIT, ENTITY] },
  ],
  ['form', { typeId: TYPE, mode: 'edit', recordId: { var: 'page.item' }, sections: [{ fields }] }],
];

describe.each([
  ['a customer', (runtime: BlockRuntime) => runtime],
  ['a member', asMember],
])('the blocks, for %s', (who, as) => {
  it.each(BLOCKS)('%s', async (block, settings) => {
    const status = itemType().fields.find((f) => f.type === 'choice');
    const full = type();
    use({ ...full, fields: [...full.fields, { ...status, id: id(30) } as ResolvedField] });
    await showBlock(block, settings, as(rt.runtime));
    const page = readable();
    expect(page).toContain(UNSEEN);
    if (who === 'a member') {
      expect(page).toContain('A member without a name');
      // The one control that takes a company's id is a member's: its text is what they typed.
      if (block === 'form') return;
    } else expect(page).not.toMatch(/a member|switched off/i);
    noIds();
  });
});

describe('a form of a customer', () => {
  const settings = {
    typeId: TYPE,
    mode: 'edit',
    recordId: { var: 'page.item' },
    sections: [{ fields: [TITLE, QTY, ...fields] }],
  };
  const NOT_OFFERED = [USER, UNIT, ENTITY, FILE];

  it('has no input for a person, a unit, a company or files: a dash, or how many', async () => {
    await showBlock('form', settings);
    for (const fieldId of NOT_OFFERED) {
      expect(view.host.querySelector(`[data-field="${fieldId}"] input`)).toBeNull();
      expect(view.host.querySelector(`[data-field="${fieldId}"] button`)).toBeNull();
    }
    expect(NOT_OFFERED.map(value)).toEqual(['—', '—', '—', '2 files']);
    expect(view.host.querySelector(`[data-field="${REF}"] input`)).not.toBeNull();
    noIds();
  });

  it('does not miss them when they are required and empty, and sends none of them', async () => {
    use(type(NOT_OFFERED));
    await showBlock('form', { ...settings, mode: 'create', recordId: undefined });
    expect(NOT_OFFERED.map(value)).toEqual(['—', '—', '—', '—']);
    await setValue(view.host.querySelector(`[data-field="${TITLE}"] input`), 'New');
    await save();
    expect(rt.creates).toEqual([{ typeId: TYPE, values: { [TITLE]: 'New' } }]);
  });

  it('offers a member the person, and nobody a file', async () => {
    await showBlock('form', settings, asMember(rt.runtime));
    expect(view.host.querySelector(`[data-field="${USER}"] [role="combobox"]`)).not.toBeNull();
    expect(view.host.querySelector(`[data-field="${FILE}"] input`)).toBeNull();
    expect(value(FILE)).toBe('2 files');
  });
});

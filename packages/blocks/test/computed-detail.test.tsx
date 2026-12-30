// Calculated values on the real detail page: `read` and `job` fields from `useComputed`, all
// others from the row, their marks and the one note, and the reads that are refused.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  type ComputedEntry,
  type ComputedState,
  createRegistry,
  registerStandardBlocks,
  type TypePlans,
} from '../src';
import { detailBlock } from '../src/blocks/detail/definition.ts';
import { type Mounted, mount } from './contract/helpers.tsx';
import {
  type FormRuntime,
  formRuntime,
  formType,
  RECORD,
  row,
  STATUS,
  TITLE,
  TYPE,
  wait,
} from './form/helpers.tsx';

/** Computed on read, on write by a job, and on save; and a field of a type nobody knows. */
const AGE = '0190a2c4-0000-7000-8000-000000000021';
const SUM = '0190a2c4-0000-7000-8000-000000000022';
const TWICE = '0190a2c4-0000-7000-8000-000000000023';
const ODD = '0190a2c4-0000-7000-8000-000000000024';

function computedType(): ResolvedRecordType {
  const base = formType();
  const field = (id: string, name: string, type = 'number') => ({
    id,
    key: name.toLowerCase(),
    typeId: TYPE,
    type,
    name: { en: name },
    order: 50,
    readonly: true,
    ...(type === 'number' ? { computed: { formula: 'quantity * 2' } } : {}),
  });
  return {
    ...base,
    fields: [
      ...base.fields,
      field(AGE, 'Age'),
      field(SUM, 'Sum'),
      field(TWICE, 'Twice'),
      field(ODD, 'Odd', 'somethingNew'),
    ],
  } as ResolvedRecordType;
}
const plans = {
  computed: {
    [AGE]: { plan: {}, mode: 'read' },
    [SUM]: { plan: {}, mode: 'job' },
    [TWICE]: { plan: {}, mode: 'save' },
  },
  defaults: {},
  showWhen: {},
  rules: [],
} as unknown as TypePlans;
const entry = (value: number | null, more: Partial<ComputedEntry> = {}): ComputedEntry => ({
  value,
  partial: false,
  ...more,
});

let view: Mounted;
let registry: BlockRegistry;
let rt: FormRuntime;
let computed: ComputedState;
let asked: (readonly string[])[];

beforeAll(async () => {
  await detailBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = formRuntime({ type: computedType() });
  const record = row(7);
  rt.server.row = {
    ...record,
    values: { ...record.values, [SUM]: 107, [TWICE]: 14, [ODD]: 'odd' },
  } as RecordRow;
  asked = [];
  computed = { values: {}, loading: false, error: null };
  rt.runtime.formulas = {
    usePlans: () => plans,
    useComputed: (_typeId, ids) => {
      asked.push(ids);
      return computed;
    },
  };
});
afterEach(() => {
  view.unmount();
});

const EVERY = [
  { title: { en: 'Main' }, fields: [TITLE, AGE, STATUS] },
  { fields: [SUM, TWICE, ODD, 'version'] },
];
async function show(sections: { fields: string[] }[] = EVERY) {
  const settings = { typeId: TYPE, recordId: { var: 'page.item' }, sections };
  await view.render(
    <BlockRuntimeContext.Provider value={{ ...rt.runtime }}>
      <BlockBoundary
        registry={registry}
        node={{ id: row(90).id, type: 'detail', v: 1, settings } as BlockNode}
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="detail-block"]'); i++) await wait(10);
}
const answer = (
  fields: Record<string, ComputedEntry>,
  more: Partial<ComputedState> = {},
): Promise<void> => {
  computed = { values: { [RECORD]: fields }, loading: false, error: null, ...more };
  return show();
};
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const dd = (field: string) => q(`[data-field="${field}"] dd`)?.textContent;

describe('detail block: calculated values', () => {
  it('QU05.10: shows read and unready job fields as computed, every other from the row', async () => {
    await answer({ [AGE]: entry(11), [SUM]: entry(7, { stale: true }) });
    expect(asked.at(-1)).toEqual([RECORD]);
    expect(dd(AGE)).toBe('11');
    expect(dd(SUM)).toContain('7');
    expect(dd(SUM)).not.toContain('107');
    expect([dd(TITLE), dd(TWICE), dd(ODD), dd('version')]).toEqual(['Item 7', '14', 'odd', '3']);
    // The look of the cards stays: a choice is a badge.
    const badge = q(`[data-field="${STATUS}"] dd [data-type="choice"][data-variant="secondary"]`);
    expect(badge?.textContent).toBe('Open');
  });

  it('QU05.10: reads the record again once when a job field is ready', async () => {
    await answer({ [AGE]: entry(11), [SUM]: entry(7, { stale: true }) });
    expect(rt.refetch).not.toHaveBeenCalled();
    await answer({ [AGE]: entry(11) });
    expect(dd(SUM)).toBe('107');
    expect(rt.refetch).toHaveBeenCalledTimes(1);
    await answer({ [AGE]: entry(12) });
    expect(rt.refetch).toHaveBeenCalledTimes(1);
  });

  it('QU05.10: asks nothing without a field that needs it; says so while it is read', async () => {
    await show([{ fields: [TITLE, TWICE] }]);
    expect(asked.flat()).toEqual([]);
    computed = { values: {}, loading: true, error: null };
    await show();
    expect(dd(AGE)).toBe('…Loading…');
    expect(dd(SUM)).toBe('107');
  });

  it('QU05.10: a refused read takes the values away, a later fault does not bring them back', async () => {
    const values = { [AGE]: entry(11), [SUM]: entry(7, { stale: true }) };
    const failed = '—!This value could not be calculated.';
    await answer(values);
    // A fault alone keeps what was read; the runtime hands it on beside the error.
    await answer(values, { error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } });
    expect(dd(AGE)).toBe('11');
    await answer(values, { error: { code: 'NOT_FOUND', message: 'x' } });
    expect([dd(AGE), dd(SUM)]).toEqual([failed, failed]);
    await answer(values, { error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' } });
    expect([dd(AGE), dd(SUM)]).toEqual([failed, failed]);
    await answer({}, { loading: true });
    expect(dd(AGE)).toBe('…Loading…');
    await answer(values);
    expect(dd(AGE)).toBe('11');
  });

  it('QU05.10: an answer without the record takes the values away as well', async () => {
    await answer({ [AGE]: entry(11) });
    await answer({}, { values: {}, loading: true });
    expect(dd(AGE)).toBe('11');
    // The server leaves out what the person may not read, without an error.
    await answer({}, { values: {} });
    expect(dd(AGE)).toBe('—');
  });

  it('QU05.11: marks with a text for screen readers, and one note for each kind', async () => {
    await answer({
      [AGE]: entry(11, { partial: true }),
      [SUM]: entry(7, { stale: true, partial: true }),
    });
    const marks = all('[data-slot="computed-mark"]');
    expect(marks.map((m) => m.getAttribute('data-kind'))).toEqual(['partial', 'partial', 'stale']);
    expect(marks.every((m) => m.querySelector('.sr-only')?.textContent)).toBe(true);
    expect(all('[data-slot="computed-notes"] span').map((s) => s.textContent)).toEqual([
      '* Based only on the records you may see.',
      '… Being calculated again; the last value is shown.',
    ]);
    const notes = q('[data-slot="computed-notes"]');
    expect(notes?.previousElementSibling).toBe(all('[data-slot="detail-section"]').at(-1));
    await answer({ [AGE]: entry(null, { error: 'div_zero' }) });
    expect(dd(AGE)).toBe('—!This value could not be calculated.');
    expect(q('[data-slot="computed-notes"]')).toBeNull();
  });
});

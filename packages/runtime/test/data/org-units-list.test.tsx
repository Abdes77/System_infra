// The list block on the real unit lookup (step TUI02S04b): every unit cell of a page shares one
// `org.unitsList` call, and a page without a unit field makes none.
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import { fakeApi, flush, type Mounted, meOf, mountRuntime, tick } from './helpers.tsx';

const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => ({}) }) });
const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const TITLE = '0190a2c4-0000-7000-8000-000000000011';
const FIRST = '0190a2c4-0000-7000-8000-000000000012';
const SECOND = '0190a2c4-0000-7000-8000-000000000013';
const UNIT = '0190a2c4-0000-7000-8000-000000000021';

const field = (id: string, key: string, type: 'text' | 'orgUnit') => ({
  id,
  key,
  typeId: TYPE,
  type,
  name: { en: key },
  order: 1,
  readonly: false,
});
const type = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [
    field(TITLE, 'title', 'text'),
    field(FIRST, 'first', 'orgUnit'),
    field(SECOND, 'second', 'orgUnit'),
  ],
  access: {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
  },
} as unknown as ResolvedRecordType;
const rows = Array.from({ length: 25 }, (_, i) => ({
  id: `row-${i}`,
  typeId: TYPE,
  version: 1,
  values: { [TITLE]: `Item ${i}`, [FIRST]: UNIT, [SECOND]: UNIT },
})) as unknown as RecordRow[];

const registry = createRegistry();
registerStandardBlocks(registry);

/** The list block on a page of 25 rows; only the unit lookup is that of the data layer. */
function ListPage({ columns }: { columns: string[] }) {
  const { orgUnits, features } = useBlockRuntime();
  const node = {
    id: '0190a2c4-0000-7000-8000-0000000000b1',
    type: 'list',
    v: 1,
    settings: { typeId: TYPE, columns: columns.map((f) => ({ field: f })), pageSize: 25 },
  } as unknown as BlockNode;
  const unused = (): never => {
    throw new Error('not used by the list block');
  };
  return (
    <BlockRuntimeContext.Provider
      value={{
        features,
        ...(orgUnits ? { orgUnits } : {}),
        useRecords: () => ({
          status: 'success',
          rows,
          error: null,
          hasMore: false,
          loadMore: () => {},
          refetch: () => {},
        }),
        useTotals: () => ({ status: 'success', truncated: false, error: null, groups: [] }),
        useLabels: () => ({ status: 'success', labels: {} }),
        useRecord: unused,
        useAction: unused,
        usePageScope: () => ({
          pageId: '0190a2c4-0000-7000-8000-0000000000aa',
          scope: { user: { id: 'u' }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
          recordTypes: [type],
          setVariable: unused,
        }),
      }}
    >
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>
  );
}

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

async function show(columns: string[]) {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'org.units'] }));
  const unitsList = vi.fn(async () => ({
    units: [
      {
        id: UNIT,
        parentId: null,
        kind: 'branch',
        code: null,
        name: { en: 'Oslo' },
        archived: false,
        version: 1,
      },
    ],
  }));
  mounted = await mountRuntime(
    { ...fake.api, org: { unitsList } } as unknown as RuntimeApi,
    <I18nextProvider i18n={i18n}>
      <ListPage columns={columns} />
    </I18nextProvider>,
  );
  // The list is a lazy chunk.
  await vi.waitFor(async () => {
    await flush();
    expect(document.querySelectorAll('tbody tr')).toHaveLength(25);
  });
  await tick(1000);
  return unitsList;
}

describe('the list and the unit lookup', () => {
  it('makes one call for 25 rows with two unit columns', async () => {
    const unitsList = await show([TITLE, FIRST, SECOND]);
    const cells = [...document.querySelectorAll(`td[data-column="${FIRST}"]`)];
    expect(cells).toHaveLength(25);
    expect(document.querySelectorAll('[data-slot=field-value][data-type=orgUnit]')).toHaveLength(
      50,
    );
    expect(cells.every((c) => c.querySelector('[data-slot=field-value]') !== null)).toBe(true);
    expect(unitsList).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain(UNIT);
  });

  it('makes none for a page without a unit field', async () => {
    const unitsList = await show([TITLE]);
    expect(unitsList).not.toHaveBeenCalled();
  });
});

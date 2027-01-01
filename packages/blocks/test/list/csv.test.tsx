// The "Export" and "Import" entries of the list toolbar (step S095): present only with a CSV
// transfer from the runtime (feature `records.csv`), export with the list's own sort, import with
// a dry-run report before the confirmation.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  type CsvImportRequest,
  type CsvImportResult,
  type CsvTransfer,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  itemType,
  type ListRuntime,
  listRuntime,
  QTY,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const node = (): BlockNode =>
  ({
    id: '0190a2c4-0000-7000-8000-0000000000b1',
    type: 'list',
    v: 1,
    settings: {
      typeId: TYPE,
      columns: [{ field: TITLE }, { field: QTY }],
      sort: [{ field: QTY, dir: 'asc' }],
      pageSize: 10,
    },
  }) as BlockNode;

let view: Mounted;
let registry: BlockRegistry;
let rt: ListRuntime;
const exported = vi.fn<CsvTransfer['exportCsv']>();
const imports: CsvImportRequest[] = [];
const report = (dryRun: boolean): CsvImportResult => ({
  dryRun,
  rows: 3,
  created: 2,
  updated: 0,
  failed: 1,
  errors: [{ row: 4, field: 'x_quantity', message: 'invalid_type' }],
});
const csv: CsvTransfer = {
  exportCsv: exported,
  importCsv: async (request) => {
    imports.push(request);
    return report(request.dryRun);
  },
};

beforeAll(async () => {
  await listBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  exported.mockReset();
  exported.mockResolvedValue({ csv: 'id,x_title\r\n', rows: 0, truncated: false });
  imports.length = 0;
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(withCsv: boolean, type = itemType()) {
  rt = listRuntime({ type });
  if (withCsv) rt.runtime.csv = csv;
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node()} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="list-block"]'); i++) await wait(10);
}
// The import dialog is rendered in a portal of the document, not inside the page.
const q = (sel: string) => document.querySelector(sel);

describe('list block: CSV entries', () => {
  it('shows neither entry without the feature', async () => {
    await show(false);
    expect(q('[data-slot="csv-export"]')).toBeNull();
    expect(q('[data-slot="csv-import-open"]')).toBeNull();
  });

  it('exports with the sort of the list and starts a download', async () => {
    const url = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: url, revokeObjectURL: vi.fn() });
    await show(true);
    await click(q('[data-slot="csv-export"]'));
    await wait(10);
    expect(exported).toHaveBeenCalledWith({ typeId: TYPE, sort: [{ field: QTY, dir: 'asc' }] });
    expect(url).toHaveBeenCalledTimes(1);
  });

  it('offers no import to a user who may neither create nor update', async () => {
    const type = itemType(false);
    type.access.update = { allow: false };
    await show(true, type);
    expect(q('[data-slot="csv-export"]')).not.toBeNull();
    expect(q('[data-slot="csv-import-open"]')).toBeNull();
  });

  it.each([
    [undefined, true],
    [{ allow: true }, true],
    [{ allow: true, opaque: true }, true],
    [{ allow: false }, false],
  ])('with the export answer %o it offers the export: %s', async (answer, offered) => {
    const type = itemType();
    if (answer) type.access.export = answer as typeof type.access.read;
    await show(true, type);
    expect(q('[data-slot="csv-export"]') !== null).toBe(offered);
    // Importing is a right of its own.
    expect(q('[data-slot="csv-import-open"]')).not.toBeNull();
  });

  it('leaves nothing of either behind for a user who may neither export nor write', async () => {
    const type = itemType(false);
    type.access.update = { allow: false };
    type.access.export = { allow: false };
    await show(true, type);
    const toolbar = q('[data-slot="list-toolbar"]');
    expect([...(toolbar?.children ?? [])].map((el) => el.textContent)).toEqual(['Filter']);
  });

  it('says a refused export in its own words', async () => {
    exported.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'FORBIDDEN' }));
    await show(true);
    await click(q('[data-slot="csv-export"]'));
    await wait(10);
    expect(q('[data-slot="list-toolbar"] [role="alert"]')?.textContent).toBe(
      'You may not export this list.',
    );
  });

  it('checks the file first and writes only after the confirmation', async () => {
    await show(true);
    await click(q('[data-slot="csv-import-open"]'));
    const file = q('[data-slot="csv-file"]') as HTMLInputElement;
    const chosen = new File(['x_title\r\nA\r\n'], 'in.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'files', { value: [chosen] });
    await act(async () => {
      file.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await wait(20);
    expect(imports).toEqual([
      { typeId: TYPE, mode: 'create', dryRun: true, csv: 'x_title\r\nA\r\n' },
    ]);
    expect(q('[data-slot="csv-report"]')?.getAttribute('data-dry-run')).toBe('true');
    expect(q('[data-slot="csv-errors"]')?.textContent).toContain('x_quantity');
    expect(q('[data-slot="csv-errors"]')?.textContent).toContain('This value has the wrong kind.');
    await click(q('[data-slot="csv-confirm"]'));
    await wait(10);
    expect(imports.map((i) => i.dryRun)).toEqual([true, false]);
    expect(q('[data-slot="csv-report"]')?.getAttribute('data-dry-run')).toBe('false');
    expect(q('[data-slot="csv-confirm"]')).toBeNull();
  });
});

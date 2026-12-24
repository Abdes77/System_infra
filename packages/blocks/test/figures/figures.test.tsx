// The figure and chart blocks: queries sent to the totals call, numbers from a fake `useTotals` in
// the figure and in the chart's hidden table.
import { readFileSync } from 'node:fs';
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  migrateNode,
  registerStandardBlocks,
} from '../../src';
import { chartBlock } from '../../src/blocks/chart/definition.ts';
import { chartData } from '../../src/blocks/chart/query.ts';
import { figureBlock } from '../../src/blocks/figure/definition.ts';
import { formatNumber } from '../../src/fields/format.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { listRuntime, PRICE, QTY, STATUS, TYPE, wait } from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000b1';
const node = (type: string, settings: Record<string, unknown>) =>
  ({ id: ID, type, v: 1, settings }) as BlockNode;

let view: Mounted;
beforeAll(async () => {
  await figureBlock.component();
  await chartBlock.component();
});
afterEach(() => view.unmount());
beforeEach(() => {
  view = mount();
});

async function show(n: BlockNode, rt: ReturnType<typeof listRuntime>) {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={n} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
}

describe('definitions', () => {
  it('declare a totals need', () => {
    const s = figureBlock.settings.parse({ typeId: TYPE, measure: { fn: 'sum', field: QTY } });
    const needs = figureBlock.data?.(s, { user: { id: 'u' }, now: 'n' } as never);
    expect(needs).toEqual([
      { source: 'records', kind: 'totals', typeId: TYPE, measures: [{ fn: 'sum', field: QTY }] },
    ]);
    const c = chartBlock.settings.parse({
      typeId: TYPE,
      groupBy: { field: STATUS },
      measure: { fn: 'count' },
    });
    expect(chartBlock.data?.(c, { user: { id: 'u' }, now: 'n' } as never)).toEqual([
      {
        source: 'records',
        kind: 'totals',
        typeId: TYPE,
        groupBy: { field: STATUS },
        measures: [{ fn: 'count' }],
      },
    ]);
  });
  it('refuse sum without a field', () => {
    expect(figureBlock.settings.safeParse({ typeId: TYPE, measure: { fn: 'sum' } }).success).toBe(
      false,
    );
  });
});

describe('version 2', () => {
  const scope = { user: { id: 'u' }, now: 'n' } as never;
  const figure = { typeId: TYPE, measure: { fn: 'sum', field: QTY }, format: 'compact' };
  const chart = { typeId: TYPE, groupBy: { field: STATUS }, measure: { fn: 'count' }, kind: 'pie' };

  it('QU05.40: opens what version 1 stored, unchanged', () => {
    expect([figureBlock.version, chartBlock.version]).toEqual([2, 2]);
    const old = (type: string, settings: Record<string, unknown>) => ({
      ...node(type, settings),
      v: 1,
    });
    expect(migrateNode(figureBlock, old('figure', figure)).settings).toEqual(figure);
    expect(migrateNode(chartBlock, old('chart', chart)).settings).toEqual(chart);
  });

  it('refuses a chart without a grouping and without a view', () => {
    const viewId = '0190a2c4-0000-7000-8000-0000000000c1';
    expect(chartBlock.settings.safeParse({ typeId: TYPE }).error?.issues[0]?.path).toEqual([
      'groupBy',
    ]);
    expect(chartBlock.settings.parse({ typeId: TYPE, viewId }).measure).toEqual({ fn: 'count' });
    expect(figureBlock.settings.parse({ typeId: TYPE }).measure).toEqual({ fn: 'count' });
    expect(figureBlock.data?.(figureBlock.settings.parse({ typeId: TYPE, viewId }), scope)).toEqual(
      [],
    );
  });
});

describe('chartData', () => {
  it('makes one series per currency', () => {
    const d = chartData(
      [
        { key: 'a', values: [[{ currency: 'EUR', amount: 5 }]] },
        {
          key: 'b',
          values: [
            [
              { currency: 'EUR', amount: 7 },
              { currency: 'USD', amount: 9 },
            ],
          ],
        },
      ],
      String,
    );
    expect(d.series.map((s) => s.currency)).toEqual(['EUR', 'USD']);
    expect(d.rows[1]).toEqual({ name: 'b', 'c:EUR': 7, 'c:USD': 9 });
  });
});

describe('figure block', () => {
  it('shows the number from the totals', async () => {
    const rt = listRuntime();
    rt.totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [{ key: null, values: [1234] }],
    };
    await show(node('figure', { typeId: TYPE, measure: { fn: 'sum', field: QTY } }), rt);
    expect(view.host.querySelector('[data-slot="figure-value"]')?.textContent).toBe('1,234');
    expect(view.host.textContent).toContain('Quantity');
    expect(rt.totals[0]?.measures).toEqual([{ fn: 'sum', field: QTY }]);
  });
  describe('capped count', () => {
    const capped = (extra: object = {}) => {
      const rt = listRuntime();
      rt.totalsState = {
        status: 'success',
        truncated: false,
        error: null,
        groups: [{ key: null, values: [10000] }],
        ...extra,
      };
      return rt;
    };
    const value = () => view.host.querySelector('[data-slot="figure-value"]')?.textContent;
    it('shows 10,000+ in English', async () => {
      await show(
        node('figure', { typeId: TYPE, measure: { fn: 'count' } }),
        capped({ capped: true }),
      );
      expect(value()).toBe('10,000+');
    });
    it('shows the test language form in the test language', async () => {
      const bundle = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8')) as {
        records: unknown;
      };
      i18n.addResourceBundle('ar-XB', 'records', bundle.records, true, true);
      await i18n.changeLanguage('ar-XB');
      try {
        await show(
          node('figure', { typeId: TYPE, measure: { fn: 'count' } }),
          capped({ capped: true }),
        );
        expect(value()).toBe(`⟦${formatNumber(10000, 'ar-XB')}+⟧`);
      } finally {
        await i18n.changeLanguage('en');
      }
    });
    it('uses the compact format when the block asks for it', async () => {
      await show(
        node('figure', { typeId: TYPE, measure: { fn: 'count' }, format: 'compact' }),
        capped({ capped: true }),
      );
      expect(value()).toBe('10K+');
    });
    it('shows a count without capped as before', async () => {
      await show(node('figure', { typeId: TYPE, measure: { fn: 'count' } }), capped());
      expect(value()).toBe('10,000');
    });
    it('never shows a sum with a plus', async () => {
      await show(
        node('figure', { typeId: TYPE, measure: { fn: 'sum', field: QTY } }),
        capped({ capped: true }),
      );
      expect(value()).toBe('10,000');
    });
  });
  it('shows one figure per currency', async () => {
    const rt = listRuntime();
    rt.totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [
        {
          key: null,
          values: [
            [
              { currency: 'EUR', amount: 150000 },
              { currency: 'USD', amount: 2500 },
            ],
          ],
        },
      ],
    };
    await show(node('figure', { typeId: TYPE, measure: { fn: 'sum', field: PRICE } }), rt);
    const values = [...view.host.querySelectorAll('[data-slot="figure-value"]')].map(
      (e) => e.textContent,
    );
    expect(values).toHaveLength(2);
    expect(values[0]).toContain('1,500.00');
    expect(values[1]).toContain('25.00');
  });
  it('says so when the field is not available', async () => {
    const rt = listRuntime();
    await show(
      node('figure', {
        typeId: TYPE,
        measure: { fn: 'sum', field: '0190a2c4-0000-7000-8000-0000000000ee' },
      }),
      rt,
    );
    expect(view.host.querySelector('[data-slot="figure-value"]')).toBeNull();
    expect(view.host.textContent).toContain('not available');
  });
});

describe('chart block', () => {
  it('has a hidden table with the same numbers', async () => {
    const rt = listRuntime();
    rt.totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [
        { key: 'open', values: [12] },
        { key: 'closed', values: [345] },
      ],
    };
    await show(
      node('chart', {
        typeId: TYPE,
        groupBy: { field: STATUS },
        measure: { fn: 'count' },
        kind: 'pie',
      }),
      rt,
    );
    const table = view.host.querySelector('table.sr-only');
    expect(table).not.toBeNull();
    const text = table?.textContent ?? '';
    expect(text).toContain('Open');
    expect(text).toContain('12');
    expect(text).toContain('Closed');
    expect(text).toContain('345');
    expect(rt.totals[0]?.groupBy).toEqual({ field: STATUS });
  });
  it.each(['bar', 'line'])('renders the %s kind', async (kind) => {
    const rt = listRuntime();
    rt.totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [{ key: 'open', values: [[{ currency: 'EUR', amount: 100 }]] }],
    };
    await show(
      node('chart', {
        typeId: TYPE,
        groupBy: { field: STATUS },
        measure: { fn: 'sum', field: PRICE },
        kind,
      }),
      rt,
    );
    expect(view.host.querySelector('table.sr-only')?.textContent).toContain('€1.00');
  });
});

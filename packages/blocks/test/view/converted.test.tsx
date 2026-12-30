// `convertMoney` beside a saved view (track TUI06's setting, track TUI05's view): the measure, the
// filter and the grouping come from the view, whether the amounts are converted from the block. The
// server converts every money measure of the query it gets and knows nothing of the view. And the
// stored versions of the four blocks: 1 (with and without the setting) and 2 (with and without the
// view) are all read by the version of today.
import type { BlockNode, ResolvedView } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AnyBlockDefinition,
  BlockBoundary,
  type BlockDataError,
  BlockRuntimeContext,
  createRegistry,
  type MoneyState,
  migrateNode,
  registerStandardBlocks,
  type TotalsConversion,
  type TotalsQuery,
  type TotalsState,
} from '../../src';
import { boardBlock } from '../../src/blocks/board/definition.ts';
import { formatSum } from '../../src/blocks/board/model.ts';
import { chartBlock } from '../../src/blocks/chart/definition.ts';
import { figureBlock } from '../../src/blocks/figure/definition.ts';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { boardRuntime } from '../board/helpers.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { PRICE, QTY, STATUS, TITLE, TYPE, wait } from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000b1';
const VIEW = '0190a2c4-0000-7000-8000-0000000000c1';
const FILTER = {
  v: 1 as const,
  root: { op: 'eq' as const, left: { field: STATUS }, right: { value: 'open' } },
};

const BLOCKS = { figure: figureBlock, chart: chartBlock, board: boardBlock, list: listBlock };
type Kind = keyof typeof BLOCKS;
const KINDS = Object.keys(BLOCKS) as Kind[];
const defOf = (kind: Kind) => BLOCKS[kind] as unknown as AnyBlockDefinition;

/** The block's own settings. Its measure is a count, except the board's sum, which no view brings. */
const OWN: Record<Kind, Record<string, unknown>> = {
  figure: { typeId: TYPE, measure: { fn: 'count' } },
  chart: { typeId: TYPE, groupBy: { field: TITLE }, measure: { fn: 'count' } },
  board: { typeId: TYPE, columnFieldId: STATUS, titleFieldId: TITLE, sumFieldId: PRICE },
  list: { typeId: TYPE, columns: [{ field: TITLE }] },
};
const grouped = (kind: Kind) => kind === 'chart' || kind === 'board';
const viewOf = (kind: Kind, field = PRICE): ResolvedView => ({
  id: VIEW,
  key: 'open_items',
  name: { en: 'Open items' },
  typeId: TYPE,
  filter: FILTER,
  measures: [{ fn: 'sum', field }],
  ...(kind === 'chart' ? { groupBy: { field: STATUS } } : {}),
  ...(kind === 'list' ? { columns: [TITLE, field] } : {}),
});
const QUERY: Record<Kind, object> = Object.fromEntries(
  KINDS.map((kind) => [
    kind,
    {
      typeId: TYPE,
      filter: FILTER,
      ...(grouped(kind) ? { groupBy: { field: STATUS } } : {}),
      measures: [{ fn: 'sum', field: PRICE }],
    },
  ]),
) as Record<Kind, object>;

const conversion: TotalsConversion = {
  currency: 'SEK',
  day: '2026-12-24',
  rateType: 'spot',
  rates: { EUR: { rate: '11.25', day: '2026-12-23', source: 'ecb', stale: false } },
  missing: ['GBP'],
};
const sek = { currency: 'SEK', amount: 123400 };
const gbp = { currency: 'GBP', amount: 7700 };
const answer = (
  kind: Kind,
  value: TotalsState['groups'][number]['values'][number],
  c?: TotalsConversion,
): TotalsState => ({
  status: 'success',
  truncated: false,
  error: null,
  groups: (grouped(kind) ? ['open', 'closed'] : [null]).map((key) => ({ key, values: [value] })),
  ...(c ? { conversion: c } : {}),
});
const refused = (path: string, code: string): TotalsState => {
  const error: BlockDataError = { code: 'VALIDATION', message: 'no', issues: [{ path, code }] };
  return { status: 'error', truncated: false, error, groups: [] };
};

let host: Mounted;
beforeAll(async () => {
  for (const def of Object.values(BLOCKS)) await def.component();
});
beforeEach(() => {
  host = mount();
});
afterEach(() => host.unmount());

async function show(
  kind: Kind,
  totals: (query: TotalsQuery) => TotalsState,
  { views = [viewOf(kind)], viewId = VIEW as string | undefined } = {},
) {
  const rt = boardRuntime({ views });
  const queries: TotalsQuery[] = [];
  const money: MoneyState = {
    status: 'ready',
    rates: null,
    context: {
      entities: [],
      defaultEntityId: 'e1',
      baseCurrency: 'SEK',
      currencies: ['SEK'],
    },
  };
  const useMoney = vi.fn(() => money);
  const runtime = {
    ...rt.runtime,
    hasMoneyRates: true,
    useMoney,
    useTotals: (query: TotalsQuery) => {
      queries.push(query);
      return totals(query);
    },
  };
  const settings = { ...OWN[kind], convertMoney: true, ...(viewId ? { viewId } : {}) };
  const registry = createRegistry();
  registerStandardBlocks(registry);
  await host.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary
        registry={registry}
        node={{ id: ID, type: kind, v: 2, settings } as BlockNode}
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
  return {
    rt,
    useMoney,
    asked: [...new Set(queries.map((q) => JSON.stringify(q)))].map((q) => JSON.parse(q)),
  };
}
const slots = (name: string) => host.host.querySelectorAll(`[data-slot="${name}"]`);
const text = () => host.host.textContent ?? '';

describe.each(KINDS)('%s with a saved view and convertMoney', (kind) => {
  it('asks the measure and the filter of the view, converted, and shows the answer once', async () => {
    const { asked } = await show(kind, () => answer(kind, [gbp, sek], conversion));
    expect(asked).toEqual([{ ...QUERY[kind], convert: {} }]);
    expect(slots('converted-note')).toHaveLength(1);
    // The converted amount first, then the currency without a rate.
    expect(text()).toMatch(/SEK\s1,234\.00.*£77\.00/s);
  });

  it('asks once more without the conversion the server refuses, with the filter of the view', async () => {
    const { asked } = await show(kind, (q) =>
      q.convert ? refused('convert', 'out_of_range') : answer(kind, [gbp]),
    );
    expect(asked).toEqual([{ ...QUERY[kind], convert: {} }, QUERY[kind]]);
    expect(slots('convert-refused')).toHaveLength(1);
    expect(text()).toContain('£77.00');
  });

  it('a field still being calculated is no refused conversion: it says so and asks nothing else', async () => {
    const { asked } = await show(kind, () => refused('measures.0.field', 'field_not_ready'));
    expect(asked).toEqual([{ ...QUERY[kind], convert: {} }]);
    expect(text()).toMatch(/being calculated/i);
    expect(slots('convert-refused')).toHaveLength(0);
  });

  it('without the view asks for nothing, not for the money context either', async () => {
    const { asked, rt, useMoney } = await show(kind, () => answer(kind, [sek]), { views: [] });
    expect(asked).toEqual([]);
    expect(rt.records).toEqual([]);
    expect(useMoney).not.toHaveBeenCalled();
    expect(text()).toBe('This view is not available to you');
  });

  it('declares no totals for prefetching, with the view or without it', () => {
    const scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} };
    for (const viewId of [undefined, VIEW]) {
      const settings = defOf(kind).settings.parse({ ...OWN[kind], convertMoney: true, viewId });
      const needs = defOf(kind).data?.(settings as never, scope, undefined, [viewOf(kind)]) ?? [];
      expect(needs.filter((n) => n.source === 'records' && n.kind === 'totals')).toEqual([]);
      const plain = defOf(kind).settings.parse({ ...OWN[kind], viewId });
      const before = defOf(kind).data?.(plain as never, scope, undefined, [viewOf(kind)]) ?? [];
      const totals = before.filter((n) => n.source === 'records' && n.kind === 'totals');
      // The list of `OWN` has no total of its own.
      expect(totals).toHaveLength(kind === 'list' && !viewId ? 0 : 1);
    }
  });

  it('reads every stored version: 1 and 2, with and without the setting and the view', () => {
    const def = defOf(kind);
    const read = (v: number, settings: object) =>
      migrateNode(def, { id: ID, type: kind, v, settings } as BlockNode);
    const defaults = def.settings.parse(OWN[kind]);
    for (const v of [1, 2]) {
      expect(read(v, OWN[kind])).toMatchObject({ v: def.version, settings: defaults });
      for (const convertMoney of [true, false]) {
        expect(read(v, { ...OWN[kind], convertMoney }).settings).toEqual({
          ...(defaults as object),
          convertMoney,
        });
      }
    }
    // What this track stored as its version 2 before the setting was there, and with it.
    const viewed = { ...OWN[kind], viewId: VIEW };
    expect(read(2, viewed).settings).toEqual({ ...(defaults as object), viewId: VIEW });
    expect(read(2, viewed).settings).not.toHaveProperty('convertMoney');
    expect(read(2, { ...viewed, convertMoney: true }).settings).toEqual({
      ...(defaults as object),
      viewId: VIEW,
      convertMoney: true,
    });
    expect(() => read(def.version + 1, OWN[kind])).toThrow();
  });
});

// Not the board: the measure of a view is not its sum.
it.each(['figure', 'chart', 'list'] as const)(
  'a %s says nothing of a conversion where the measure of the view is no money',
  async (kind) => {
    const none = { ...conversion, rates: {}, missing: [] };
    const { asked } = await show(kind, () => answer(kind, 7, none), { views: [viewOf(kind, QTY)] });
    expect(asked).toMatchObject([{ measures: [{ fn: 'sum', field: QTY }], convert: {} }]);
    expect(slots('converted-note')).toHaveLength(0);
    expect(text()).toContain('7');
  },
);

it('the sum of a column names the converted amount first, then the currencies without a rate', () => {
  expect(formatSum([gbp, sek], 'en', conversion)).toMatch(/^SEK\s1,234\.00, £77\.00$/);
  expect(formatSum([gbp, sek], 'en')).toMatch(/^£77\.00, SEK\s1,234\.00$/);
  expect(formatSum([], 'en', conversion)).toBe('—');
});

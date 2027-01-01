// What a chart calls its groups (QU05.41): system fields are drawn, ids are shown as names and
// never as they are; and chart and figure wait for a field that is still being calculated
// (QU05.15).
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import { act, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  type TotalsGroupState,
  type TotalsState,
} from '../../src';
import { chartBlock } from '../../src/blocks/chart/definition.ts';
import { periodName } from '../../src/blocks/chart/names.ts';
import { figureBlock } from '../../src/blocks/figure/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  itemType,
  type ListRuntime,
  listRuntime,
  QTY,
  STATUS,
  TITLE,
  TYPE,
  wait,
} from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000b1';
const PARTNER = '0190a2c4-0000-7000-8000-000000000021';
const UNIT = '0190a2c4-0000-7000-8000-000000000022';
const BUYER = '0190a2c4-0000-7000-8000-000000000023';
const DONE = '0190a2c4-0000-7000-8000-000000000024';
const ODD = '0190a2c4-0000-7000-8000-000000000025';
const DUE = '0190a2c4-0000-7000-8000-000000000026';
const TARGET = '0190a2c4-0000-7000-8000-000000000003';
const uuid = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;

const extra = (id: string, type: string, name: string, more: object = {}) =>
  ({
    id,
    key: name,
    typeId: TYPE,
    type,
    name: { en: name },
    order: 50,
    ...more,
  }) as unknown as ResolvedField;
const type = (): ResolvedRecordType => {
  const t = itemType();
  t.fields.push(
    extra(PARTNER, 'reference', 'Partner', { targetTypeId: TARGET }),
    extra(UNIT, 'orgUnit', 'Unit'),
    extra(BUYER, 'user', 'Buyer'),
    extra(DONE, 'boolean', 'Done'),
    extra(ODD, 'geoPoint', 'Place'),
    extra(DUE, 'date', 'Due'),
  );
  return t;
};

let view: Mounted;
beforeAll(async () => {
  await figureBlock.component();
  await chartBlock.component();
});
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.useRealTimers();
});

async function show(block: 'chart' | 'figure', settings: object, rt: ListRuntime) {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const node = { id: ID, type: block, v: 2, settings } as BlockNode;
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
}
const rows = () =>
  [...view.host.querySelectorAll('table.sr-only tbody th')].map((e) => e.textContent);
const head = () => view.host.querySelector('table.sr-only thead th')?.textContent;

/** A runtime whose totals are one count per key, with `names` of people and `labels` of records. */
function runtimeOf(
  keys: TotalsGroupState['key'][],
  { names, labels }: { names?: Record<string, string>; labels?: Record<string, string> } = {},
) {
  const rt = listRuntime({ type: type() });
  rt.totalsState = {
    status: 'success',
    truncated: false,
    error: null,
    groups: keys.map((key, i) => ({ key, values: [i + 1] })),
  };
  const calls = { labels: [] as [string, string[]][], names: [] as string[][] };
  rt.runtime.useLabels = (typeId, ids) => {
    if (ids.length > 0) calls.labels.push([typeId, [...ids]]);
    return {
      status: 'success',
      labels: Object.fromEntries(ids.flatMap((i) => (labels?.[i] ? [[i, labels[i]]] : []))),
    };
  };
  if (names) {
    rt.runtime.people = {
      usePeople: () => ({ status: 'success', people: [] }),
      useNames: (ids) => {
        if (ids.length > 0) calls.names.push([...ids]);
        return Object.fromEntries(ids.flatMap((i) => (i in names ? [[i, names[i] ?? '']] : [])));
      },
    };
  }
  return Object.assign(rt, { calls });
}
const chart = (field: string, period?: string) => ({
  typeId: TYPE,
  groupBy: { field, ...(period ? { period } : {}) },
  measure: { fn: 'count' },
});

describe('the groups of a chart', () => {
  it('QU05.41: created per month, with the names of the months', async () => {
    const rt = runtimeOf(['2030-01-01', '2030-02-01', null]);
    await show('chart', chart('createdAt', 'month'), rt);
    expect(rt.totals.at(-1)?.groupBy).toEqual({ field: 'createdAt', period: 'month' });
    expect(head()).toBe('Created');
    expect(rows()).toEqual(['January 2030', 'February 2030', '—']);
    await show('chart', chart('createdAt', 'year'), runtimeOf(['2030-01-01']));
    expect(rows()).toEqual(['2030']);
    // Gregorian periods keep their year in a language with another calendar (here 1408).
    expect(periodName('2030-01-01', 'year', 'fa-u-nu-latn')).toBe('2030');
    await show('chart', chart('updatedAt', 'week'), runtimeOf(['2030-01-07']));
    expect(head()).toBe('Updated');
    expect(rows()).toEqual(['Jan 7, 2030']);
  });

  it.each([
    ['ownerId', 'Owner'],
    ['createdBy', 'Created by'],
    ['updatedBy', 'Updated by'],
    [BUYER, 'Buyer'],
  ])('QU05.41: by %s with the names of the people', async (field, label) => {
    const keys = [uuid(1), uuid(2), uuid(3), null];
    const rt = runtimeOf(keys, { names: { [uuid(1)]: 'Ada', [uuid(2)]: '' } });
    await show('chart', chart(field), rt);
    expect(head()).toBe(label);
    expect(rows()).toEqual(['Ada', 'Unnamed (2)', 'Former member', '—']);
    expect(rt.calls.names.at(-1)).toEqual([uuid(1), uuid(2), uuid(3)]);
    expect(rt.calls.labels).toEqual([]);
    expect(view.host.textContent).not.toContain('0190a2c4');
  });

  it('QU05.41: without a people lookup no id is shown', async () => {
    await show('chart', chart('ownerId'), runtimeOf([uuid(1), uuid(2)]));
    expect(rows()).toEqual(['Unnamed (1)', 'Unnamed (2)']);
  });

  it('QU05.41: a reference with the labels of its records, in batches the server takes', async () => {
    const keys = Array.from({ length: 1000 }, (_, i) => uuid(i + 1));
    const labels = Object.fromEntries(keys.slice(0, 999).map((k, i) => [k, `Partner ${i + 1}`]));
    const rt = runtimeOf(keys, { labels });
    await show('chart', chart(PARTNER), rt);
    expect(rows()[0]).toBe('Partner 1');
    expect(rows()[998]).toBe('Partner 999');
    expect(rows()[999]).toBe('Unnamed (1000)');
    const last = rt.calls.labels.slice(-5);
    expect(last.map(([t]) => t)).toEqual(Array(5).fill(TARGET));
    expect(last.flatMap(([, ids]) => ids)).toEqual(keys);
    expect(Math.max(...last.map(([, ids]) => ids.length))).toBe(200);
  });

  it('QU05.41: records whose label is hidden from the reader are told apart, not blank', async () => {
    const labels = { [uuid(1)]: '', [uuid(2)]: '', [uuid(3)]: 'Seen' };
    const rt = runtimeOf([uuid(1), uuid(2), uuid(3)]);
    rt.runtime.useLabels = () => ({ status: 'success', labels });
    await show('chart', chart(PARTNER), rt);
    expect(rows()).toEqual(['Unnamed (1)', 'Unnamed (2)', 'Seen']);
  });

  it('QU05.41: no id while the labels are read, and none of an option that was removed', async () => {
    const rt = runtimeOf([uuid(1), uuid(2)]);
    rt.runtime.useLabels = () => ({ status: 'pending', labels: {} });
    await show('chart', chart(PARTNER), rt);
    expect(rows()).toEqual(['…', '…']);
    await show('chart', chart(STATUS), runtimeOf(['open', 'gone']));
    expect(rows()).toEqual(['Open', 'Unnamed (2)']);
  });

  it('QU05.41: numbers and dates as their cells show them', async () => {
    await show('chart', chart(QTY), runtimeOf([1234.5, null]));
    expect(rows()).toEqual(['1,234.5', '—']);
    await show('chart', chart(DUE), runtimeOf(['2030-01-07']));
    expect(rows()).toEqual(['Jan 7, 2030']);
  });

  it('QU05.41: a unit has no name here yet, and yes or no are words', async () => {
    await show('chart', chart(UNIT), runtimeOf([uuid(7), uuid(8)]));
    expect(rows()).toEqual(['Unnamed (1)', 'Unnamed (2)']);
    await show('chart', chart(DONE), runtimeOf([true, false]));
    expect(rows()).toEqual(['Yes', 'No']);
  });

  it('QU05.41: a field type this code does not know shows its values, and is no measure', async () => {
    await show('chart', chart(ODD), runtimeOf(['north']));
    expect(head()).toBe('Place');
    expect(rows()).toEqual(['north']);
    // A type of ids that comes later shows no id; a text that looks like one is still a text.
    await show('chart', chart(ODD), runtimeOf([uuid(1), uuid(2)]));
    expect(rows()).toEqual(['Unnamed (1)', 'Unnamed (2)']);
    await show('chart', chart(TITLE), runtimeOf([uuid(1)]));
    expect(rows()).toEqual([uuid(1)]);
    const sum = { fn: 'sum', field: ODD };
    await show('chart', { ...chart(QTY), measure: sum }, runtimeOf(['1']));
    expect(view.host.textContent).toBe('This chart is not available.');
    await show('figure', { typeId: TYPE, measure: sum }, runtimeOf([null]));
    expect(view.host.textContent).toBe('This figure is not available.');
  });
});

const NOT_READY: TotalsState = {
  status: 'error',
  groups: [],
  truncated: false,
  error: { code: 'BAD_REQUEST', message: 'x', issues: [{ code: 'field_not_ready' }] } as never,
};

describe('a total on a field being calculated', () => {
  it.each([
    ['chart', chart(QTY), () => rows()],
    [
      'figure',
      { typeId: TYPE, measure: { fn: 'sum', field: QTY } },
      () => [view.host.querySelector('[data-slot="figure-value"]')?.textContent],
    ],
  ] as const)(
    'QU05.15: a %s says so, asks again after 5 seconds and shows the numbers',
    async (block, settings, shown) => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      let ready = false;
      let asked = 0;
      const rt = listRuntime();
      rt.runtime.useTotals = () => {
        const [, again] = useState(0);
        const refetch = async () => {
          asked++;
          again(asked);
        };
        return ready
          ? {
              status: 'success',
              truncated: false,
              error: null,
              groups: [{ key: null, values: [42] }],
              refetch,
            }
          : { ...NOT_READY, refetch };
      };
      await show(block, settings, rt);
      const filling = () => view.host.querySelector('[data-slot="list-filling"]');
      expect(filling()?.textContent).toContain('being calculated');
      expect(view.host.querySelector('[role="alert"]')).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(4_999);
      });
      expect(asked).toBe(0);
      ready = true;
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(asked).toBe(1);
      expect(filling()).toBeNull();
      expect(shown().join()).toBe(block === 'chart' ? '—' : '42');
    },
  );
});

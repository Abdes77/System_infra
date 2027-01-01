// @vitest-environment node
// The print renderer: a page's block tree gives a PrintNode (`print` of each block that has one),
// and the PrintNode becomes a PDF. The detail block prints the fields the user sees; a block
// without `print` is skipped without an error.

import {
  type BlockDefinition,
  createRegistry,
  type PrintContext,
  type PrintNode,
  registerStandardBlocks,
} from '@erp/blocks';
import type { BlockNode, ResolvedPage } from '@erp/config';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  AT,
  TITLE as CAL_TITLE,
  itemType as calendarItemType,
  record as calendarRecord,
  DUE,
  ITEM,
  MEETING,
  meetingType,
  SUBJECT,
} from '../../../blocks/test/calendar/helpers.tsx';
import {
  itemType,
  PRICE,
  QTY,
  row,
  SECRET,
  STATUS,
  TITLE,
  TYPE,
} from '../../../blocks/test/list/helpers.tsx';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import { renderPdf } from '../../src/print/pdf.tsx';
import { loadPrintContext, type PrintEnv, savePagePdf } from '../../src/print/printPage.ts';
import { printNeeds, printTree } from '../../src/print/tree.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const registry = createRegistry();
registerStandardBlocks(registry);

const record = { ...row(7), values: { ...row(7).values, [SECRET]: 'TOP-SECRET-VALUE' } };
const ctx: PrintContext = {
  lang: 'en',
  scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
  recordTypes: [itemType()],
  record: (typeId, id) => (typeId === TYPE && id === record.id ? record : null),
  label: () => undefined,
  t: (key) => ({ 'field.empty': '—', 'field.yes': 'Yes', 'field.no': 'No' })[key] ?? key,
};
const walk = { registry, features: ['core'], scope: ctx.scope };

const detail: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d1',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { value: record.id },
    sections: [
      { title: { en: 'Main' }, fields: [TITLE, QTY, PRICE, STATUS] },
      { title: { en: 'Hidden' }, fields: [SECRET] },
    ],
  },
};
const chart: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d2',
  type: 'figure',
  v: 1,
  settings: {},
};
const page: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d3',
  type: 'tabs',
  v: 1,
  settings: { variable: 'tab', tabs: [{ id: 'a', label: { en: 'A' } }] },
  slots: {
    a: [
      {
        id: '0190a2c4-0000-7000-8000-0000000000d4',
        type: 'text',
        v: 1,
        settings: { text: { en: 'Intro' } },
      },
      chart,
      detail,
    ],
  },
};

function flat(n: PrintNode): PrintNode[] {
  return 'children' in n ? [n, ...n.children.flatMap(flat)] : [n];
}

describe('printTree', () => {
  it('prints the detail block with labels and formatted values, only for visible fields', () => {
    const fields = flat(printTree(page, walk, ctx)).filter((n) => n.kind === 'field');
    expect(fields).toEqual([
      { kind: 'field', label: 'Title', value: 'Item 7' },
      { kind: 'field', label: 'Quantity', value: '7' },
      { kind: 'field', label: 'Price', value: '€70.00' },
      { kind: 'field', label: 'Status', value: 'Open' },
    ]);
    expect(JSON.stringify(printTree(page, walk, ctx))).not.toContain('TOP-SECRET-VALUE');
  });

  it('skips a block without print, and keeps the blocks around it, without an error', () => {
    const tree = printTree(page, walk, ctx);
    const texts = flat(tree).filter((n) => n.kind === 'text');
    expect(texts.map((n) => (n.kind === 'text' ? n.text : ''))).toEqual(['Intro', 'Main']);
    expect(registry.get('figure')?.print).toBeUndefined();
  });

  it('leaves out a block whose feature the tenant lacks and an unknown block', () => {
    const unknown = { ...chart, type: 'nothing_here' };
    expect(flat(printTree(unknown, walk, ctx))).toHaveLength(1);
    expect(flat(printTree(page, { ...walk, features: [] }, ctx))).toHaveLength(1);
  });
});

describe('a tab whose feature is off', () => {
  const TEMPLATES = 'print.templates';
  const tabs: BlockNode = {
    ...page,
    settings: {
      variable: 'tab',
      tabs: [
        { id: 'a', label: { en: 'A' }, feature: TEMPLATES },
        { id: 'b', label: { en: 'B' } },
      ],
    },
    slots: {
      a: page.slots?.a ?? [],
      b: [{ ...chart, type: 'text', settings: { text: { en: 'Always' } } }],
    },
  };
  const printed = (features: string[]) => {
    const at = { ...walk, features };
    const texts = flat(printTree(tabs, at, ctx)).flatMap((n) => (n.kind === 'text' ? n.text : []));
    return { texts, needs: printNeeds(tabs, at).length };
  };

  it('key on: its blocks are printed and what they need is read', () => {
    expect(printed(['core', TEMPLATES])).toEqual({ texts: ['Intro', 'Main', 'Always'], needs: 1 });
  });

  it('key off: neither its title nor its blocks, and nothing is read for them', () => {
    expect(printed(['core'])).toEqual({ texts: ['Always'], needs: 0 });
  });
});

describe('the PDF', () => {
  it('contains the record and its visible field labels, and no hidden value', async () => {
    const blob = await renderPdf(printTree(page, walk, ctx), 'Item page');
    const bytes = Buffer.from(await blob.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(bytes);
    for (const wanted of ['Item page', 'Item 7', 'Title', 'Quantity', 'Price', 'Status', 'Intro']) {
      expect(text).toContain(wanted);
    }
    expect(text).not.toContain('TOP-SECRET-VALUE');
  }, 60_000);
});

describe('loadPrintContext', () => {
  const task = calendarRecord(ITEM, { [CAL_TITLE]: 'Ship it', [DUE]: '2030-02-12' });
  const call = calendarRecord(MEETING, { [SUBJECT]: 'Call', [AT]: '2030-02-11T10:00:00.000Z' });
  const calendar: BlockNode = {
    id: '0190a2c4-0000-7000-8000-0000000000e1',
    type: 'calendar',
    v: 1,
    settings: {
      label: { en: 'Plan' },
      sources: [
        { typeId: ITEM, startFieldId: DUE, titleFieldId: CAL_TITLE },
        { typeId: MEETING, startFieldId: AT, titleFieldId: SUBJECT },
      ],
    },
  };
  const calendarScope = {
    user: { id: null },
    now: '2030-02-10T12:00:00.000Z',
    today: '2030-02-10',
    page: {},
    vars: {},
  };
  const stub = (list: (q: { typeId: string }) => Promise<{ rows: unknown[] }>) => {
    const api = {
      records: {
        list: vi.fn(list),
        get: vi.fn(async ({ id }: { id: string }) => (id === record.id ? record : null)),
        labels: vi.fn(async () => ({})),
      },
    };
    return api;
  };
  const env = (root: BlockNode, api: ReturnType<typeof stub>): PrintEnv =>
    ({
      page: { root } as unknown as ResolvedPage,
      title: 'Plan',
      registry,
      api: api as unknown as PrintEnv['api'],
      features: ['core', 'calendar.view'],
      scope: calendarScope,
      recordTypes: [calendarItemType(), meetingType(), itemType()],
      lang: 'en',
      t: (key) => ({ 'field.empty': '—' })[key] ?? key,
    }) as PrintEnv;
  const rowsOf = (typeId: string) => (typeId === ITEM ? [task] : [call]);

  it('hands the record types to the blocks, loads each list need and answers list() by query', async () => {
    const api = stub(async (q) => ({ rows: rowsOf(q.typeId) }));
    const e = env(calendar, api);
    const needs = printNeeds(calendar, {
      registry,
      features: e.features,
      scope: calendarScope,
      recordTypes: e.recordTypes,
    });
    expect(needs.map((n) => n.kind)).toEqual(['list', 'list']);
    // Without the record types the calendar declares nothing.
    expect(printNeeds(calendar, { registry, features: e.features, scope: calendarScope })).toEqual(
      [],
    );

    const ctx = await loadPrintContext(e);
    expect(api.records.list).toHaveBeenCalledTimes(2);
    for (const need of needs) {
      const { source: _s, kind: _k, ...query } = need as typeof need & { typeId: string };
      expect(ctx.list?.(query)).toEqual(rowsOf(query.typeId));
    }
    expect(ctx.list?.({ typeId: ITEM })).toEqual([]);

    const tree = printTree(
      calendar,
      { registry, features: e.features, scope: calendarScope, recordTypes: e.recordTypes },
      ctx,
    );
    expect(JSON.stringify(tree)).toContain('Ship it');
    expect(JSON.stringify(tree)).toContain('Call');
  });

  it('gives [] for a list need that fails to load, and the other needs still load', async () => {
    const api = stub(async (q) => {
      if (q.typeId === MEETING) throw new Error('boom');
      return { rows: rowsOf(q.typeId) };
    });
    const e = env(calendar, api);
    const ctx = await loadPrintContext(e);
    const queries = printNeeds(calendar, {
      registry,
      features: e.features,
      scope: calendarScope,
      recordTypes: e.recordTypes,
    }).map(({ source: _s, kind: _k, ...q }) => q as { typeId: string });
    expect(ctx.list?.(queries[0] as { typeId: string })).toEqual([task]);
    expect(ctx.list?.(queries[1] as { typeId: string })).toEqual([]);
  });

  it('prints a block over a view of a module without rows, and the others as ever', async () => {
    const settings = z.object({ view: z.string() });
    const printed = vi.fn(
      (ctx: PrintContext): PrintNode => ({
        kind: 'table',
        columns: ['People'],
        rows: (ctx.list?.({ typeId: 'people.list' }) ?? []).map((r) => [r.id]),
      }),
    );
    const people: BlockDefinition<z.infer<typeof settings>> = {
      type: 'people',
      version: 1,
      feature: 'core',
      settings,
      migrate: (s) => settings.parse(s),
      data: ({ view }) => [
        { source: 'module', kind: 'list', view, limit: 25 },
        { source: 'module', kind: 'one', view: 'people.seats' },
      ],
      print: (_props, ctx) => printed(ctx),
      component: async () => ({ default: () => null }),
    };
    const both = createRegistry();
    registerStandardBlocks(both);
    both.register(people);
    const root: BlockNode = {
      id: '0190a2c4-0000-7000-8000-0000000000e3',
      type: 'people',
      v: 1,
      settings: { view: 'people.list' },
      children: [calendar],
    };
    const api = stub(async (q) => ({ rows: rowsOf(q.typeId) }));
    const alone = await loadPrintContext(env(calendar, api));
    const asked = api.records.list.mock.calls.map(([q]) => q);
    api.records.list.mockClear();

    const call = vi.fn(async () => ({}));
    const e = {
      ...env(root, api),
      registry: both,
      api: { ...api, call } as unknown as PrintEnv['api'],
    };
    const ctx = await loadPrintContext(e);
    expect(api.records.list.mock.calls.map(([q]) => q)).toEqual(asked);
    expect(api.records.get).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
    const walk = {
      registry: both,
      features: e.features,
      scope: calendarScope,
      recordTypes: e.recordTypes,
    };
    expect(printTree(root, walk, ctx)).toEqual({
      kind: 'stack',
      children: [
        { kind: 'table', columns: ['People'], rows: [] },
        ...(printTree(calendar, walk, alone) as Extract<PrintNode, { kind: 'stack' }>).children,
      ],
    });
  });

  it('still loads and prints a detail block as before', async () => {
    const api = stub(async () => ({ rows: [] }));
    const root: BlockNode = { ...page, id: '0190a2c4-0000-7000-8000-0000000000e2' };
    const e = env(root, api);
    const ctx = await loadPrintContext(e);
    expect(api.records.get).toHaveBeenCalledTimes(1);
    expect(api.records.list).not.toHaveBeenCalled();
    expect(ctx.record(TYPE, record.id)).toEqual(record);
    expect(ctx.list?.({ typeId: TYPE })).toEqual([]);
  });

  it('the page of a record is printed and saved under its own title, not the name in its head', async () => {
    const api = stub(async () => ({ rows: [] }));
    const root: BlockNode = { ...page, id: '0190a2c4-0000-7000-8000-0000000000e3' };
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } });
    let saved: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      saved = blob as Blob;
      return 'blob:x';
    });
    try {
      const { title: _, ...rest } = env(root, api);
      const open = { ...rest, page: { ...rest.page, title: { en: 'One item' } } };
      await savePagePdf(open, () => true);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(link.download).toBe('One-item.pdf');
    const lines = pdfText(Buffer.from(await (saved as Blob).arrayBuffer())).split('\n');
    expect(lines[0]).toBe('One item');
    // The record is there below, by its name.
    expect(lines.slice(1).join(' ')).toContain('Item 7');
  }, 60_000);

  it('loads the labels of the records a multiReference field points to', async () => {
    const RELATED = '0190a2c4-0000-7000-8000-000000000016';
    const [a, b] = [row(8).id, row(9).id];
    const base = itemType();
    const withList = {
      ...base,
      fields: [
        ...base.fields,
        {
          ...(base.fields[0] as (typeof base.fields)[number]),
          id: RELATED,
          key: 'x_related',
          type: 'multiReference' as const,
          name: { en: 'Related' },
          order: 90,
          targetTypeId: TYPE,
        },
      ],
    };
    const linked = { ...record, values: { ...record.values, [RELATED]: [a, b] } };
    const api = {
      records: {
        list: vi.fn(async () => ({ rows: [] })),
        get: vi.fn(async ({ id }: { id: string }) => (id === record.id ? linked : null)),
        labels: vi.fn(async () => ({ [a]: 'Item 8' })),
      },
    };
    const e = { ...env(detail, api), recordTypes: [withList] } as PrintEnv;
    const ctx = await loadPrintContext(e);
    expect(api.records.labels).toHaveBeenCalledTimes(1);
    expect(api.records.labels).toHaveBeenCalledWith({ typeId: TYPE, ids: [a, b] });
    expect(ctx.label(TYPE, a)).toBe('Item 8');
    expect(ctx.label(TYPE, b)).toBeUndefined();

    // More ids than one labels call takes (200) are asked for in batches.
    const many = Array.from({ length: 250 }, (_, i) => row(100 + i).id);
    api.records.get.mockImplementation(async ({ id }: { id: string }) =>
      id === record.id ? { ...record, values: { ...record.values, [RELATED]: many } } : null,
    );
    api.records.labels.mockClear();
    await loadPrintContext(e);
    const sizes = api.records.labels.mock.calls.map(
      (c) => (c as unknown as [{ ids: string[] }])[0].ids.length,
    );
    expect(sizes).toEqual([200, 50]);
  });
});

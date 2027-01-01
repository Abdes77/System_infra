// The starter "Report page" (QU10.13): what it makes for a type with and without a choice, a date
// or any field, with the export on and off, in the menu and not.

import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { type BlockNode, type ConfigObject, type PageBody, parseConfigDoc } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { typesOf } from '../../src/schema-editor/model.ts';
import { reportPage } from '../../src/starters/model.ts';
import '../forms/helpers.tsx';
import { DEAL, EMPTY_TYPE, id, memorySource, recordType } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

/** A type whose fields are of the given kinds, in this order. */
const TASK = id(12);
const taskField = (n: number, type: string, more: object = {}): ConfigObject =>
  ({
    id: id(40 + n),
    kind: 'field',
    key: `t${n}`,
    rev: 1,
    body: {
      typeId: TASK,
      type,
      name: { en: `T${n}` },
      order: n,
      ...(type === 'choice' ? { options: [{ id: 'open', label: { en: 'Open' } }] } : {}),
      ...more,
    },
  }) as ConfigObject;

async function made(
  typeId: string,
  kinds: (string | [type: string, more: object])[] = [],
  { features = ['reports.pages', 'reports.export'], toMenu = false } = {},
) {
  const source = memorySource([
    recordType(TASK, 'task', 'Task'),
    ...kinds.map((kind, i) =>
      typeof kind === 'string' ? taskField(i + 1, kind) : taskField(i + 1, ...kind),
    ),
  ]);
  const objects = source.live();
  const type = typesOf(objects, new Set()).find((t) => t.id === typeId);
  const { ops, pageId } = reportPage.ops({
    type,
    title: { en: 'Task (report)' },
    takenKeys: new Set(),
    prefix: 'x_',
    registry,
    objects,
    features,
    toMenu,
  });
  await source.apply(await source.load(), ops);
  const live = source.live();
  expect(() => parseConfigDoc({ schemaVersion: 1, objects: live })).not.toThrow();
  const page = live.find((o) => o.id === pageId);
  if (page?.kind !== 'page') throw new Error('no page');
  const body = page.body as PageBody;
  for (const n of [body.root, ...(body.root.children ?? [])]) {
    const def = registry.get(n.type);
    expect(n.v, n.type).toBe(def?.version);
    expect(def?.settings.safeParse(n.settings).success, n.type).toBe(true);
  }
  const block = (kind: string): BlockNode | undefined =>
    body.root.children?.find((n) => n.type === kind);
  return { body, block, live, pageId, key: page.key };
}

describe('the starter "Report page"', () => {
  it('makes a page with the two dates, this month, a count and both exports', async () => {
    const { body, block, key } = await made(TASK, ['text', 'date', 'choice']);
    expect(key).toBe('x_task_report');
    expect(body.feature).toBe('reports.pages');
    expect(body.params).toEqual([]);
    expect(body.vars).toEqual([
      { name: 'from', type: 'date' },
      { name: 'to', type: 'date' },
    ]);
    expect(body.root.type).toBe('text');
    expect(body.root.children?.map((n) => n.type)).toEqual([
      'report.params',
      'report.table',
      'report.export',
    ]);
    expect(block('report.params')?.settings).toEqual({
      items: [{ kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisMonth' }],
    });
    expect(block('report.table')?.settings).toEqual({
      typeId: TASK,
      range: { fieldId: id(42), fromVar: 'from', toVar: 'to' },
      groupBy: { field: id(43) },
      measures: [{ key: 'count', fn: 'count' }],
    });
    expect(block('report.export')?.settings).toEqual({ formats: ['pdf', 'xlsx'] });
  });

  it('takes a date and time field for the period as it takes a date', async () => {
    const { block } = await made(TASK, ['dateTime']);
    expect(block('report.table')?.settings.range).toMatchObject({ fieldId: id(41) });
  });

  it('without a choice groups by the first field that can be grouped by', async () => {
    const { block } = await made(TASK, ['longText', 'money', 'boolean', 'text']);
    expect(block('report.table')?.settings).toMatchObject({
      groupBy: { field: id(43) },
      range: { fieldId: 'createdAt' },
    });
  });

  it.each([
    ['any field', EMPTY_TYPE, []],
    ['a field to group by', TASK, ['longText', 'money']],
  ])('without %s groups by the month of creation', async (_, typeId, kinds) => {
    const { block } = await made(typeId, kinds);
    expect(block('report.table')?.settings).toMatchObject({
      groupBy: { field: 'createdAt', period: 'month' },
      range: { fieldId: 'createdAt' },
    });
  });

  it('passes over a calculated field, which the totals may not know', async () => {
    const computed = { computed: { formula: 'TODAY()' } };
    const kinds: [string, object][] = [
      ['date', computed],
      ['boolean', {}],
      ['date', {}],
    ];
    const { block } = await made(TASK, kinds);
    expect(block('report.table')?.settings).toMatchObject({
      groupBy: { field: id(42) },
      range: { fieldId: id(43) },
    });
    const only = await made(TASK, kinds.slice(0, 1));
    expect(only.block('report.table')?.settings).toMatchObject({
      groupBy: { field: 'createdAt', period: 'month' },
      range: { fieldId: 'createdAt' },
    });
  });

  it('has no export without the feature `reports.export`', async () => {
    const { block, body } = await made(DEAL, [], { features: ['reports.pages'] });
    expect(block('report.export')).toBeUndefined();
    expect(body.root.children).toHaveLength(2);
  });

  it('adds a navigation item at the end only when asked', async () => {
    const off = await made(DEAL);
    expect(off.live.filter((o) => o.kind === 'nav_item')).toEqual([]);
    const on = await made(DEAL, [], { toMenu: true });
    const items = on.live.flatMap((o) => (o.kind === 'nav_item' ? [o] : []));
    expect(items).toHaveLength(1);
    expect(items[0]?.body).toEqual({
      label: { en: 'Task (report)' },
      order: 10,
      pageId: on.pageId,
    });
    expect(items[0]?.key.startsWith('x_')).toBe(true);
  });

  it('needs a record type', () => {
    expect(() =>
      reportPage.ops({
        title: { en: 'A' },
        takenKeys: new Set(),
        prefix: 'x_',
        registry,
        objects: [],
        features: [],
      }),
    ).toThrow();
  });
});

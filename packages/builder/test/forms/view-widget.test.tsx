// The saved view of a block in the settings form, and on the way there through both editors of the
// builder: chosen by name, the settings it supplies named as such, and nothing written or dropped
// that a person did not change.
import {
  type AnyBlockDefinition,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '@erp/blocks';
import type { BlockNode, ConfigDoc, LiveObject, PageBody, ViewBody } from '@erp/config';
import { act, useContext, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BuilderContextValue, useBuilder } from '../../src/context.tsx';
import { Builder, type BuilderApi, type FormLookups, SettingsForm } from '../../src/index.tsx';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { PageEditor } from '../../src/page-editor/PageEditor.tsx';
import { memorySource } from '../puck/session.tsx';
import {
  byLabel,
  click,
  labels,
  lookups,
  type Mounted,
  mount,
  OTHER_TYPE,
  PRICE,
  QTY,
  STATUS,
  setValue,
  TITLE,
  TYPE,
} from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
const def = (type: string) => registry.get(type) as AnyBlockDefinition;

const id = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
const FULL = id(1);
const BARE = id(2);
const CONTACTS = id(3);
const GONE = id(9);

const view = (viewId: string, name: string, body: Omit<ViewBody, 'name'>) => ({
  id: viewId,
  key: `x_${name.toLowerCase().replaceAll(' ', '_')}`,
  name: { en: name },
  typeId: body.typeId,
  body: { name: { en: name }, ...body },
});
const views = [
  view(FULL, 'Open items', {
    typeId: TYPE,
    columns: [TITLE, PRICE],
    sort: [{ field: TITLE, dir: 'asc' }],
    groupBy: { field: STATUS },
    measures: [{ fn: 'sum', field: PRICE }],
  }),
  view(BARE, 'All items', { typeId: TYPE }),
  view(CONTACTS, 'Contacts by name', { typeId: OTHER_TYPE }),
];
const withViews: FormLookups = { ...lookups, views };

type Settings = Record<string, unknown>;
const LIST: Settings = {
  typeId: TYPE,
  columns: [{ field: QTY }],
  sort: [{ field: QTY, dir: 'desc' }],
  pageSize: 25,
  userFilter: true,
};
const CHART: Settings = {
  typeId: TYPE,
  groupBy: { field: QTY },
  measure: { fn: 'sum', field: QTY },
  kind: 'bar',
};

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

interface Seen {
  value: Settings;
  valid: boolean;
}

async function show(type: string, start: Settings, forms: FormLookups = withViews) {
  const seen: Seen[] = [];
  function Harness() {
    const [value, setState] = useState<Settings>(start);
    return (
      <SettingsForm
        def={def(type)}
        value={value}
        lookups={forms}
        onChange={(next, { valid }) => {
          seen.push({ value: next, valid });
          setState(next);
        }}
      />
    );
  }
  mounted?.unmount();
  mounted = mount();
  await mounted.render(<Harness />);
  return { seen, host: mounted.host };
}

const picker = (host: HTMLElement) => byLabel(host, 'Saved view') as HTMLSelectElement | null;
const offered = (host: HTMLElement) => [...(picker(host)?.options ?? [])].map((o) => o.textContent);
/** The labels of the settings that say they come from the view. */
const fromView = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-slot="from-view"]')].map((p) => {
    expect(p.textContent).toBe('Comes from the view');
    return p.closest('[data-slot="settings-row"]')?.querySelector('label')?.textContent;
  });

describe('the view picker', () => {
  it('QU05.47: offers the views of the chosen record type by name', async () => {
    for (const type of ['list', 'board', 'chart', 'figure']) {
      const { host, seen } = await show(type, { typeId: TYPE });
      expect(offered(host), type).toEqual(['Choose…', 'Open items', 'All items']);
      expect(seen).toEqual([]);
    }
    const { host } = await show('list', { typeId: OTHER_TYPE });
    expect(offered(host)).toEqual(['Choose…', 'Contacts by name']);
  });

  it('QU05.47: says that a record type has no saved view yet', async () => {
    const none = 'There is no saved view of this record type yet.';
    const { host } = await show('list', LIST, { ...lookups, views: [] });
    expect(host.textContent).toContain(none);
    const other = await show('list', LIST);
    expect(other.host.textContent).not.toContain(none);
    // Before a record type is chosen there is nothing to say of it.
    const untyped = await show('list', {});
    expect(untyped.host.textContent).not.toContain(none);
  });

  it('QU05.47: keeps a view that is gone or of another type visible, and can clear it', async () => {
    for (const viewId of [GONE, CONTACTS]) {
      const stored = { ...LIST, viewId };
      const { host, seen } = await show('list', stored);
      expect(picker(host)?.value).toBe(viewId);
      expect(picker(host)?.selectedOptions[0]?.textContent).toBe(`${viewId} (not found)`);
      // It supplies nothing, so every setting keeps its editor, and nothing is written.
      expect(fromView(host)).toEqual([]);
      expect(seen).toEqual([]);
      await setValue(byLabel(host, 'Rows per page'), '10');
      expect(seen.at(-1)?.value).toStrictEqual({ ...stored, pageSize: 10 });
      await setValue(picker(host), '');
      expect(seen.at(-1)?.value).toStrictEqual({ ...LIST, pageSize: 10 });
      expect(seen.at(-1)?.valid).toBe(true);
    }
  });

  it('QU05.47: says once that a stored view is no id', async () => {
    const { host } = await show('list', { ...LIST, viewId: 'open' });
    expect(picker(host)?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelectorAll('[data-slot="field-errors"]')).toHaveLength(1);
  });

  it('QU05.47: without saved views there is no row, unless a view is stored', async () => {
    const { host } = await show('list', LIST, lookups);
    expect(picker(host)).toBeNull();
    expect(labels(host)).not.toContain('Saved view');

    const held = await show('list', { ...LIST, viewId: FULL }, { ...lookups, viewsNote: 'Note' });
    expect(picker(held.host)?.value).toBe(FULL);
    expect(offered(held.host)).toEqual(['Choose…', 'This view is not available to you']);
    expect(held.host.textContent).not.toContain('There is no saved view');
    expect(fromView(held.host)).toEqual([]);
    expect(held.seen).toEqual([]);
    await setValue(picker(held.host), '');
    expect(held.seen.at(-1)?.value).toStrictEqual(LIST);
    expect(picker(held.host)).toBeNull();
  });

  it('shows the note under the picker when there is one, and nothing without', async () => {
    const { host } = await show('list', LIST, { ...withViews, viewsNote: 'Only with the plan.' });
    const note = host.querySelector('[data-slot="views-note"]');
    expect(note?.textContent).toBe('Only with the plan.');
    expect(note?.previousElementSibling).toBe(picker(host));
    const plain = await show('list', LIST);
    expect(plain.host.querySelector('[data-slot="views-note"]')).toBeNull();
  });
});

describe('what the view supplies', () => {
  it('QU05.48: opening a block with a view writes nothing, and keeps what is stored', async () => {
    const stored = { ...LIST, viewId: FULL };
    const { host, seen } = await show('list', stored);
    expect(fromView(host)).toEqual(['Columns', 'Sort']);
    expect(seen).toEqual([]);
    await setValue(byLabel(host, 'Rows per page'), '10');
    expect(seen.at(-1)?.value).toStrictEqual({ ...stored, pageSize: 10 });
  });

  it('QU05.48: choosing a view removes the stored values it supplies', async () => {
    const list = await show('list', LIST);
    await setValue(picker(list.host), FULL);
    expect(list.seen.at(-1)).toStrictEqual({
      value: { typeId: TYPE, pageSize: 25, userFilter: true, viewId: FULL },
      valid: true,
    });
    expect(fromView(list.host)).toEqual(['Columns', 'Sort']);

    const chart = await show('chart', CHART);
    await setValue(picker(chart.host), FULL);
    expect(chart.seen.at(-1)).toStrictEqual({
      value: { typeId: TYPE, kind: 'bar', viewId: FULL },
      valid: true,
    });
    expect(fromView(chart.host)).toEqual(['Group by', 'Measure']);

    const figure = await show('figure', { typeId: TYPE, measure: { fn: 'count' } });
    await setValue(picker(figure.host), FULL);
    expect(figure.seen.at(-1)?.value).toStrictEqual({ typeId: TYPE, viewId: FULL });
    expect(fromView(figure.host)).toEqual(['Measure']);
  });

  it('QU05.48: what a view leaves open keeps its editor and its value', async () => {
    const { host, seen } = await show('chart', CHART);
    await setValue(picker(host), BARE);
    expect(seen.at(-1)?.value).toStrictEqual({ ...CHART, viewId: BARE });
    expect(fromView(host)).toEqual([]);
    expect(byLabel(host, 'Saved view')).not.toBeNull();
  });

  it('QU05.48: clearing the view brings the editors back and asks for what is missing', async () => {
    const { host, seen } = await show('list', { typeId: TYPE, viewId: FULL });
    await setValue(picker(host), '');
    expect(seen.at(-1)).toStrictEqual({ value: { typeId: TYPE }, valid: false });
    expect(fromView(host)).toEqual([]);
    expect(host.querySelector('[data-slot="field-errors"]')).not.toBeNull();
  });

  it('QU05.48: changing the record type removes a view of another type', async () => {
    const { host, seen } = await show('list', { ...LIST, viewId: FULL });
    await setValue(byLabel(host, 'Record type'), OTHER_TYPE);
    expect(seen.at(-1)?.value).not.toHaveProperty('viewId');
    expect(seen.at(-1)?.value.typeId).toBe(OTHER_TYPE);
    expect(offered(host)).toEqual(['Choose…', 'Contacts by name']);
  });

  it('QU05.48: a change to the record type of the stored view takes what that view supplies', async () => {
    const { host, seen } = await show('list', { ...LIST, typeId: OTHER_TYPE, viewId: FULL });
    expect(fromView(host)).toEqual([]);
    await setValue(byLabel(host, 'Record type'), TYPE);
    expect(seen.at(-1)).toStrictEqual({
      value: { typeId: TYPE, viewId: FULL, pageSize: 25, userFilter: true },
      valid: true,
    });
    expect(fromView(host)).toEqual(['Columns', 'Sort']);
  });

  it('QU05.48: a refused value under a setting of the view says so', async () => {
    const stored = { typeId: TYPE, kind: 'bar', viewId: FULL };
    const errors = () => mounted?.host.querySelectorAll('[data-slot="field-errors"]').length;
    await show('chart', stored);
    expect(errors()).toBe(0);
    const { host, seen } = await show('chart', { ...stored, measure: { fn: 'sum' } });
    expect(fromView(host)).toEqual(['Group by', 'Measure']);
    expect(host.textContent).toContain('sum and avg need a field');
    expect(seen).toEqual([]);
  });

  it('QU05.48: changing the record type keeps a view nobody can tell the type of', async () => {
    for (const [viewId, forms] of [
      [GONE, withViews],
      [FULL, lookups],
    ] as const) {
      const { host, seen } = await show('list', { ...LIST, viewId }, forms);
      await setValue(byLabel(host, 'Record type'), OTHER_TYPE);
      expect(seen.at(-1)?.value).toHaveProperty('viewId', viewId);
    }
  });
});

const field = (n: number, typeId: string, more: object): LiveObject =>
  ({
    id: id(n),
    kind: 'field',
    key: `x_f${n}`,
    rev: 1,
    body: { typeId, type: 'text', name: { en: `F${n}` }, order: n, ...more },
  }) as unknown as LiveObject;

describe('the lookups', () => {
  const objects = [
    { id: TYPE, kind: 'record_type', key: 'x_item', rev: 1, body: { name: { en: 'Item' } } },
    field(21, TYPE, { indexed: true }),
    field(22, TYPE, {}),
    { id: FULL, kind: 'view', key: 'x_open', rev: 1, body: { name: { en: 'O' }, typeId: TYPE } },
  ] as unknown as LiveObject[];

  it('QU05.47: hold the views only with views.core, and always what is indexed', () => {
    const on = lookupsOf(objects, { features: ['views.core'] });
    expect(on.views).toEqual([
      { id: FULL, key: 'x_open', name: { en: 'O' }, typeId: TYPE, body: objects[3]?.body },
    ]);
    for (const off of [lookupsOf(objects), lookupsOf(objects, { features: ['core'] })]) {
      expect('views' in off).toBe(false);
      expect(off.recordTypes[0]?.fields.map((f) => f.indexed)).toEqual([true, false]);
    }
  });
});

describe('in the builder', () => {
  const node = (n: number, settings: object, v = 2) => ({
    id: id(100 + n),
    type: 'list',
    v,
    settings: settings as BlockNode['settings'],
  });
  const stored = { typeId: TYPE, viewId: FULL, columns: [{ field: QTY }], pageSize: 25 };
  const page: PageBody = {
    title: { en: 'Sample' },
    params: [],
    vars: [],
    root: {
      id: id(100),
      type: 'text',
      v: 1,
      settings: { text: { en: 'Top' } },
      children: [node(1, stored), node(2, { ...stored, viewId: GONE })],
    },
  };
  const objects = views.map((v) => ({
    id: v.id,
    kind: 'view' as const,
    key: v.key,
    rev: 1,
    body: v.body,
  })) as ConfigDoc['objects'];

  const settle = (ms = 400) =>
    act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });

  let builder: BuilderContextValue;
  /** The page editor, with the builder's store in reach of the test. */
  function Pages() {
    builder = useBuilder();
    return <PageEditor />;
  }
  const sections = [{ key: 'pages', Component: Pages, grant: 'config.edit.pages' as const }];

  async function open(features: string[], viewsNote?: string, body = page, blocks = registry) {
    const source = memorySource(body, objects);
    const api = {
      me: { get: vi.fn(async () => ({ features: ['core', 'builder', ...features] })) },
      builder: {},
    } as unknown as BuilderApi;
    mounted = mount();
    await mounted.render(
      <Builder
        api={api}
        registry={blocks}
        source={source}
        sections={sections}
        {...(viewsNote ? { viewsNote } : {})}
      />,
    );
    await settle(30);
    const host = mounted.host;
    await click(host.querySelector('[data-slot="page-list"] button'));
    await settle(30);
    return { host, source };
  }

  const inTree = (host: HTMLElement, n: number) =>
    click(host.querySelector(`[data-block-id="${id(100 + n)}"] [data-slot="block-select"]`));

  it('QU05.47: the tree editor names the draft view and the note, and writes nothing', async () => {
    const { host, source } = await open(['views.core'], 'Only with the plan.');
    await inTree(host, 1);
    expect(picker(host)?.selectedOptions[0]?.textContent).toBe('Open items');
    expect(host.querySelector('[data-slot="views-note"]')?.textContent).toBe('Only with the plan.');
    await inTree(host, 2);
    expect(picker(host)?.selectedOptions[0]?.textContent).toBe(`${GONE} (not found)`);
    await inTree(host, 1);
    await settle();
    expect(source.calls).toHaveLength(0);
  });

  it('QU05.47: the visual editor does the same, and its canvas finds the draft view', async () => {
    const { host, source } = await open(['views.core', 'editor.visual'], 'Only with the plan.');
    await click(host.querySelector('[data-mode="visual"]'));
    const drawn = () => host.querySelectorAll('[data-slot="visual-block"]');
    for (let i = 0; i < 600 && drawn().length < 3; i++) await settle(50);
    expect(drawn()).toHaveLength(3);
    const block = (n: number) => host.querySelector(`[data-block-id="${id(100 + n)}"]`);
    // The blocks are loaded on first use: wait until both say something.
    for (let i = 0; i < 400 && !(block(1)?.textContent && block(2)?.textContent); i++) {
      await settle(25);
    }
    expect(block(2)?.textContent).toContain('This view is not available to you');
    expect(block(1)?.textContent).not.toBe('');
    expect(block(1)?.textContent).not.toContain('This view is not available to you');

    await click(block(1));
    for (let i = 0; i < 200 && !picker(host); i++) await settle(25);
    expect(picker(host)?.selectedOptions[0]?.textContent).toBe('Open items');
    // Puck may draw its field panel twice; one is looked at.
    const panel = picker(host)?.closest<HTMLElement>('[data-slot="block-panel"]') as HTMLElement;
    expect(fromView(panel)).toEqual(['Columns', 'Sort']);
    expect(host.querySelector('[data-slot="views-note"]')?.textContent).toBe('Only with the plan.');
    await click(host.querySelector('[data-slot="visual-save"]'));
    await settle();
    expect(source.calls).toHaveLength(0);
  });

  /** The visual editor with block `n` chosen: Puck shows its settings. */
  async function visual(host: HTMLElement, n: number) {
    await click(host.querySelector('[data-mode="visual"]'));
    const block = () => host.querySelector(`[data-slot="visual-block"][data-block-id="${id(n)}"]`);
    for (let i = 0; i < 600 && !block(); i++) await settle(50);
    await click(block());
    for (let i = 0; i < 200 && !byLabel(host, 'Rows per page'); i++) await settle(25);
  }

  it('QU05.48: both editors store the same block for the same choices, and undo brings it back', {
    timeout: 60_000,
  }, async () => {
    const own = { ...stored, sort: [{ field: QTY, dir: 'desc' }], viewId: undefined };
    const { viewId: _, ...settings } = own;
    const one = (v: number): PageBody => ({
      ...page,
      root: { ...page.root, children: [node(1, settings, v)] },
    });
    const kept = (source: ReturnType<typeof memorySource>) => source.stored().root.children?.[0];
    for (const v of [1, 2]) {
      const seen: unknown[][] = [];
      for (const mode of ['tree', 'visual']) {
        const { host, source } = await open(['views.core', 'editor.visual'], undefined, one(v));
        if (mode === 'tree') await inTree(host, 1);
        else await visual(host, 101);
        const steps: unknown[] = [];
        for (const viewId of [BARE, FULL]) {
          await setValue(picker(host), viewId);
          await settle();
          steps.push(structuredClone(kept(source)));
        }
        expect(kept(source)).toMatchObject({ v: 2, settings: { typeId: TYPE, viewId: FULL } });
        expect(JSON.stringify(kept(source))).not.toContain(QTY);
        // Without the view the list has no column: the draft keeps the last block that was whole.
        await setValue(picker(host), '');
        await settle();
        steps.push(structuredClone(kept(source)));
        expect(steps[2]).toEqual(steps[1]);
        await setValue(picker(host), FULL);
        await settle();
        steps.push(structuredClone(kept(source)));
        seen.push(steps);
        if (mode === 'visual') {
          const undo = () => host.querySelector<HTMLButtonElement>('button[title="undo"]');
          for (let i = 0; i < 6 && undo() && !undo()?.disabled; i++) {
            await click(undo());
            await settle();
          }
          expect(kept(source)?.settings).toMatchObject(settings);
          expect(kept(source)?.settings).not.toHaveProperty('viewId');
        }
        mounted?.unmount();
        mounted = undefined;
      }
      // Puck keeps a block at its old version, so a block of version 1 gets its defaults written
      // out at every change there: the same block, read with the defaults of the list.
      const read = (steps: unknown[] = []) =>
        steps.map((s) => def('list').settings.parse((s as BlockNode).settings));
      expect(read(seen[1]), `version ${v}`).toEqual(read(seen[0]));
      if (v === 2) expect(seen[1]).toEqual(seen[0]);
    }
  });

  it('QU05.47: the canvas follows the views of the draft, and only them', {
    timeout: 60_000,
  }, async () => {
    // A block that notes which views the canvas hands to the blocks.
    const handed: unknown[] = [];
    const blocks = createRegistry();
    registerStandardBlocks(blocks);
    blocks.register({
      ...def('text'),
      type: 'probe',
      component: async () => ({
        default: () => {
          handed.push(useContext(BlockRuntimeContext)?.views);
          return <p>probe</p>;
        },
      }),
    });
    const probe = { ...node(3, { text: { en: 'P' } }, 1), type: 'probe' };
    const children = [node(1, { ...stored, columns: [] }), probe];
    const body = { ...page, root: { ...page.root, children } };
    const { host } = await open(['views.core', 'editor.visual'], undefined, body, blocks);
    await visual(host, 101);
    for (let i = 0; i < 200 && handed.length === 0; i++) await settle(25);
    const names = () => (handed.at(-1) as { id: string }[]).map((v) => v.id);
    expect(names()).toEqual([FULL, BARE, CONTACTS]);
    expect(handed.at(-1)).not.toContainEqual(expect.objectContaining({ roles: expect.anything() }));

    // Typing in a block's settings and a save hand on the same list.
    await setValue(byLabel(host, 'Rows per page'), '10');
    await setValue(byLabel(host, 'Rows per page'), '11');
    await settle();
    expect(new Set(handed).size).toBe(1);

    const block = () =>
      host.querySelector(`[data-slot="visual-block"][data-block-id="${id(101)}"]`)?.textContent;
    const apply = async (ops: Parameters<BuilderContextValue['store']['applyOps']>[0]) => {
      await act(async () => {
        expect(await builder.store.applyOps(ops)).toBe(true);
      });
      await settle(50);
    };
    // A view that names a field nobody has still draws the block.
    const broken = { name: { en: 'Renamed' }, typeId: TYPE, columns: [id(77)], roles: [id(78)] };
    await apply([{ op: 'update', id: FULL, body: broken }]);
    expect(handed.at(-1)).toContainEqual(expect.objectContaining({ id: FULL, columns: [id(77)] }));
    expect(handed.at(-1)).not.toContainEqual(expect.objectContaining({ roles: expect.anything() }));
    expect(offered(host)).toContain('Renamed');
    expect(block()).not.toContain('This view is not available to you');
    await apply([{ op: 'remove', id: FULL }]);
    expect(names()).toEqual([BARE, CONTACTS]);
    expect(block()).toContain('This view is not available to you');
    expect(picker(host)?.value).toBe(FULL);
  });
});

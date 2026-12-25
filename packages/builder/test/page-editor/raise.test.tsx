// A block of an older version in the two editors of the builder, as a person uses them: the tree
// editor's settings form and the visual editor (Puck). Only an edit of its settings stores the
// block's new version; opening, selecting, moving and the visual editor's Save write nothing.

import type { BlockNode, PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { byLabel, click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { memorySource, registry } from '../puck/session.tsx';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const VIEW = id(902);
const settings = { typeId: id(900), columns: [{ field: id(901) }] };
const page: PageBody = {
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: {
    id: id(1),
    type: 'text',
    v: 1,
    settings: { text: { en: 'Top' } },
    children: [
      { id: id(2), type: 'list', v: 1, settings },
      { id: id(3), type: 'list', v: 1, settings },
    ],
  },
};

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

/** Longer than the store's wait before it sends a change of settings. */
const settle = (ms = 400) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function open(
  body: PageBody = page,
  more: { features?: string[]; objects?: Parameters<typeof memorySource>[1] } = {},
) {
  const source = memorySource(body, more.objects);
  const features = ['core', 'builder', 'editor.visual', ...(more.features ?? [])];
  const api = {
    me: { get: vi.fn(async () => ({ features })) },
    builder: {},
  } as unknown as BuilderApi;
  view = mount();
  await view.render(<Builder api={api} registry={registry} source={source} />);
  await settle(30);
  const host = view.host;
  await click(host.querySelector('[data-slot="page-list"] button'));
  await settle(30);
  return { host, source };
}

const select = (host: HTMLElement, n: number) =>
  click(host.querySelector(`[data-block-id="${id(n)}"] [data-slot="block-select"]`));
const nodes = (source: ReturnType<typeof memorySource>) =>
  source.stored().root.children as BlockNode[];

async function visual(host: HTMLElement) {
  await click(host.querySelector('[data-mode="visual"]'));
  // The first look loads Puck, which takes long on a busy machine.
  for (let i = 0; i < 600 && host.querySelectorAll('[data-slot="visual-block"]').length < 3; i++) {
    await settle(50);
  }
  expect(host.querySelectorAll('[data-slot="visual-block"]')).toHaveLength(3);
}

/** Selects a block on Puck's canvas and waits until Puck shows it as chosen, with its settings. */
async function choose(host: HTMLElement, n: number) {
  await click(host.querySelector(`[data-block-id="${id(n)}"]`));
  const chosen = () =>
    /isSelected/.test(
      host.querySelector(`[data-puck-layer-tree-id="${id(n)}"]`)?.className ?? '',
    ) && byLabel(host, 'Rows per page') !== null;
  for (let i = 0; i < 200 && !chosen(); i++) await settle(25);
  expect(chosen()).toBe(true);
}

describe('the tree editor', () => {
  it('QU05.49: opening a list of version 1 and its settings writes nothing', async () => {
    const { host, source } = await open();
    await select(host, 2);
    expect(byLabel(host, 'Rows per page')).not.toBeNull();
    await select(host, 3);
    await settle();
    expect(source.calls).toHaveLength(0);
  });

  it('QU05.49: a condition typed again with other spacing leaves the version', async () => {
    // A condition the lines cannot show stands as text; a space there hands the same value on.
    const filter = { v: 1, root: { op: 'empty', arg: { var: 'page.item' } } };
    const list = { id: id(2), type: 'list', v: 1, settings: { ...settings, filter } };
    const { host, source } = await open({ ...page, root: { ...page.root, children: [list] } });
    await select(host, 2);
    const area = host.querySelector<HTMLTextAreaElement>('[data-slot="block-panel"] textarea');
    await setValue(area, `${area?.value} `);
    await settle();
    expect(nodes(source)).toEqual([list]);
  });

  it('QU05.49: an edit of a list of version 1 stores version 2 in one save', async () => {
    const { host, source } = await open();
    await select(host, 2);
    await setValue(byLabel(host, 'Rows per page'), '10');
    await settle();
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(source.calls[0]).toHaveLength(1);
    expect(nodes(source)[0]).toMatchObject({ v: 2, settings: { ...settings, pageSize: 10 } });
    expect(nodes(source)[1]).toEqual(page.root.children?.[1]);
    expect(source.stored().root.v).toBe(1);
  });

  it('QU05.49: a block given a view waits for valid settings and is stored in version 2', async () => {
    const { host, source } = await open(page, {
      features: ['views.core'],
      objects: [
        {
          id: VIEW,
          kind: 'view',
          key: 'x_open',
          rev: 1,
          body: { name: { en: 'Open' }, typeId: id(900) },
        },
      ],
    });
    await select(host, 2);
    await setValue(byLabel(host, 'Rows per page'), '500');
    await setValue(byLabel(host, 'Saved view'), VIEW);
    await settle();
    expect(source.calls).toHaveLength(0);
    await setValue(byLabel(host, 'Rows per page'), '10');
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(nodes(source)[0]).toMatchObject({ v: 2, settings: { viewId: VIEW, pageSize: 10 } });
  });

  it('QU05.49: a block type without a newer version keeps its version', async () => {
    const { host, source } = await open();
    await setValue(host.querySelector('[data-slot="block-panel"] textarea'), 'Changed');
    await settle();
    expect(source.stored().root).toMatchObject({ v: 1, settings: { text: { en: 'Changed' } } });
    expect(nodes(source)).toEqual(page.root.children);
  });
});

describe('the tree editor, more than one change', () => {
  it('QU05.49: a copy keeps the version of its original; two lists edited are both raised', async () => {
    const { host, source } = await open();
    const copy = async (n: number) => {
      await select(host, n);
      const buttons = [...host.querySelectorAll('[data-slot="block-actions"] button')];
      await click(buttons.find((b) => b.textContent === 'Duplicate'));
    };
    await copy(2);
    await settle();
    expect(nodes(source).map((c) => c.v)).toEqual([1, 1, 1]);
    expect(nodes(source)[1]?.settings).toEqual(settings);
    // Both edits before the first is sent.
    await select(host, 2);
    await setValue(byLabel(host, 'Rows per page'), '10');
    await select(host, 3);
    await setValue(byLabel(host, 'Rows per page'), '11');
    await settle();
    expect(nodes(source).map((c) => [c.v, c.settings.pageSize])).toEqual([
      [2, 10],
      [1, undefined],
      [2, 11],
    ]);
    // A copy of an edited one is of version 2; the old value typed again leaves it there.
    await copy(2);
    await select(host, 2);
    await setValue(byLabel(host, 'Rows per page'), '25');
    await settle();
    expect(nodes(source).map((c) => [c.v, c.settings.pageSize])).toEqual([
      [2, 25],
      [2, 10],
      [1, undefined],
      [2, 11],
    ]);
  });

  it('QU05.49: a block of a version newer than this client knows is not touched', async () => {
    const newer = { id: id(2), type: 'list', v: 3, settings: { ...settings, later: { a: 1 } } };
    const body = {
      ...page,
      root: { ...page.root, children: [newer, page.root.children?.[1] as BlockNode] },
    };
    const { host, source } = await open(body);
    await select(host, 2);
    await settle();
    expect(source.calls).toHaveLength(0);
    await select(host, 3);
    await setValue(byLabel(host, 'Rows per page'), '10');
    await settle();
    expect(nodes(source)[0]).toEqual(newer);
    expect(nodes(source)[1]?.v).toBe(2);
  });
});

describe('the visual editor', { timeout: 60_000 }, () => {
  it('QU05.49: a page only opened and saved there is not written', async () => {
    const { host, source } = await open();
    await visual(host);
    await choose(host, 2);
    await click(host.querySelector('[data-slot="visual-save"]'));
    await settle();
    expect(source.calls).toHaveLength(0);
  });

  it('QU05.49: an edit in the block settings of Puck stores version 2 in one save', async () => {
    const { host, source } = await open();
    await visual(host);
    await choose(host, 2);
    await setValue(byLabel(host, 'Rows per page'), '10');
    await settle();
    await click(host.querySelector('[data-slot="visual-save"]'));
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(nodes(source)[0]).toMatchObject({ v: 2, settings: { ...settings, pageSize: 10 } });
    expect(nodes(source)[1]).toEqual(page.root.children?.[1]);
  });

  it('QU05.49: a list copied in Puck keeps its version, a copy of an edited one is raised', async () => {
    const { host, source } = await open();
    await visual(host);
    /** Presses the button of Puck with this title, for a block the one on its row of the outline. */
    const press = async (title: string, n?: number) => {
      const row = n === undefined ? '' : `[data-puck-layer-tree-id="${id(n)}"] `;
      const find = () => host.querySelector(`${row}button[title="${title}"]`);
      for (let i = 0; i < 100 && !find(); i++) await settle(25);
      await click(find());
      await settle();
    };
    await choose(host, 2);
    await press('Duplicate', 2);
    expect(nodes(source).map((c) => c.v)).toEqual([1, 1, 1]);
    expect(nodes(source)[1]?.settings).toEqual(settings);
    await choose(host, 3);
    await setValue(byLabel(host, 'Rows per page'), '10');
    await settle();
    await choose(host, 3);
    await press('Duplicate', 3);
    expect(nodes(source).map((c) => [c.v, c.settings.pageSize])).toEqual([
      [1, undefined],
      [1, undefined],
      [2, 10],
      [2, 10],
    ]);
    // Puck's undo takes the copy away, its redo brings it back as it was.
    const all = nodes(source);
    await press('undo');
    expect(nodes(source)).toEqual(all.slice(0, 3));
    await press('redo');
    expect(nodes(source)).toEqual(all);
  });
});

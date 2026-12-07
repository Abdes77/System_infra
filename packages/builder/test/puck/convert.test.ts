// The converter: a page survives a round trip through Puck's data untouched, and a move, an
// insert and a delete made in Puck's data give the page that was meant.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, PageBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { fromPuck, type PuckData, type PuckItem, toPuck } from '../../src/puck/convert.ts';
import { allPages } from './pages.ts';

const registry = createRegistry();
registerStandardBlocks(registry);

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const text = (n: number, more: Partial<BlockNode> = {}): BlockNode => ({
  id: id(n),
  type: 'text',
  v: 1,
  settings: { text: { en: `t${n}` } },
  ...more,
});
const page = (root: BlockNode): PageBody => ({ title: { en: 'P' }, params: [], vars: [], root });

const sample = page(
  text(1, {
    children: [
      text(2, {
        on: { click: { do: 'openPage', pageId: id(50) } },
        visibleWhen: { v: 1, root: { op: 'empty', arg: { var: 'vars.a' } } },
      }),
      {
        id: id(3),
        type: 'tabs',
        v: 1,
        settings: {
          tabs: [
            { id: 'one', label: { en: 'One' } },
            { id: 'two', label: { en: 'Two' } },
          ],
          variable: 'tab',
        },
        slots: { one: [text(4)], two: [] },
      },
      text(5, { children: [] }),
    ],
  }),
);

const topItem = (data: PuckData): PuckItem => {
  const first = data.content[0];
  if (!first) throw new Error('no top-level block');
  return first;
};
/** The blocks in the children of the top-level block: the list itself, to be changed. */
const list = (data: PuckData): PuckItem[] => topItem(data).props.children as PuckItem[];
const items = list;

describe('the pages of the fixtures and of the CRM template', () => {
  const pages = allPages();
  it('are found', () => {
    expect(pages.length).toBeGreaterThan(3);
  });
  it.each(pages.map((p) => [p.name, p.body] as const))(
    '%s: fromPuck(toPuck(p)) equals p',
    (_n, body) => {
      expect(fromPuck(toPuck(body, registry), body)).toEqual(body);
      // Puck's data holds no zones.
      expect(Object.keys(toPuck(body, registry)).sort()).toEqual(['content', 'root']);
    },
  );
});

describe('the converter', () => {
  it('round-trips a page with events, a condition, named slots and empty lists', () => {
    expect(fromPuck(toPuck(sample, registry), sample)).toEqual(sample);
  });

  it('puts children and slots in Puck slots and keeps ids, settings, events and conditions', () => {
    const data = toPuck(sample, registry);
    const top = data.content[0]?.props;
    expect(top?.id).toBe(id(1));
    const [first, tabs] = items(data);
    expect(first?.props.on).toEqual(sample.root.children?.[0]?.on);
    expect(first?.props.visibleWhen).toEqual(sample.root.children?.[0]?.visibleWhen);
    expect(((tabs as PuckItem).props.s_one as PuckItem[]).map((i) => i.props.id)).toEqual([id(4)]);
    expect(tabs?.props.s_two).toEqual([]);
  });

  it('moves a block', () => {
    const data = structuredClone(toPuck(sample, registry));
    const [a, b, c] = list(data);
    topItem(data).props.children = [c, a, b];
    const out = fromPuck(data, sample);
    expect(out.root.children?.map((n) => n.id)).toEqual([id(5), id(2), id(3)]);
    // Moving a block into a slot.
    const data2 = structuredClone(toPuck(sample, registry));
    const kids = list(data2);
    const moved = kids.shift() as PuckItem;
    ((kids[0] as PuckItem).props.s_two as PuckItem[]).push(moved);
    const out2 = fromPuck(data2, sample);
    expect(out2.root.children?.map((n) => n.id)).toEqual([id(3), id(5)]);
    expect(out2.root.children?.[0]?.slots?.two?.map((n) => n.id)).toEqual([id(2)]);
    expect(out2.root.children?.[0]?.slots?.two?.[0]?.on).toEqual(sample.root.children?.[0]?.on);
  });

  it('inserts a block: Puck gives it an id of its own, the page a platform id, kept in the session', () => {
    const data = structuredClone(toPuck(sample, registry));
    list(data).unshift({
      type: 'text',
      props: { id: 'text-1234', v: 1, settings: { text: { en: 'new' } }, children: [] },
    });
    const ids = new Map<string, string>();
    const out = fromPuck(data, sample, { ids });
    const added = out.root.children?.[0] as BlockNode;
    expect(added.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(added).toEqual({ id: added.id, type: 'text', v: 1, settings: { text: { en: 'new' } } });
    expect(out.root.children?.slice(1)).toEqual(sample.root.children);
    expect(fromPuck(data, sample, { ids }).root.children?.[0]?.id).toBe(added.id);
  });

  it('deletes a block with what it holds', () => {
    const data = structuredClone(toPuck(sample, registry));
    list(data).splice(1, 1);
    const out = fromPuck(data, sample);
    expect(out.root.children?.map((n) => n.id)).toEqual([id(2), id(5)]);
  });

  it('puts several top-level blocks into one text block and keeps its id for the session', () => {
    const data = structuredClone(toPuck(sample, registry));
    data.content.unshift({ type: 'text', props: { id: 'text-9', v: 1, settings: { text: {} } } });
    const ids = new Map<string, string>();
    const a = fromPuck(data, sample, { ids });
    expect(a.root.type).toBe('text');
    expect(a.root.children?.map((n) => n.type)).toEqual(['text', 'text']);
    expect(a.root.children?.[1]).toEqual(sample.root);
    expect(fromPuck(data, sample, { ids }).root.id).toBe(a.root.id);
  });

  it('carries unknown block types through untouched', () => {
    const odd = page(
      text(1, {
        children: [
          {
            id: id(7),
            type: 'gizmo',
            v: 3,
            settings: { a: [1, { b: 2 }] },
            slots: { side: [text(8)] },
          },
        ],
      }),
    );
    expect(fromPuck(toPuck(odd, registry), odd)).toEqual(odd);
  });
});

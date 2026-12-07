// The block tree edits are pure functions of the page's root: they keep the contract's shape
// (a node holds `children` or `slots`, never both) and refuse what makes no sense.
import type { BlockNode } from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  cloneWithNewIds,
  countNodes,
  depthOf,
  duplicateBlock,
  findNode,
  insertBlock,
  listOf,
  locate,
  moveBlock,
  nestBlock,
  placesFor,
  removeBlock,
  slotNames,
  unnestBlock,
} from '../../src/page-editor/tree.ts';

const n = (id: string, type = 'list', more: Partial<BlockNode> = {}): BlockNode => ({
  id,
  type,
  v: 1,
  settings: {},
  ...more,
});
const ids = (list: BlockNode[] | undefined) => (list ?? []).map((b) => b.id);

const tabs = n('tabs', 'tabs', {
  settings: {
    tabs: [
      { id: 'one', label: { en: 'One' } },
      { id: 'two', label: { en: 'Two' } },
    ],
    variable: 'tab',
  },
  slots: { one: [n('t1')], two: [] },
});
const root = n('root', 'text', {
  children: [n('a'), n('b', 'figure', { children: [n('b1')] }), n('c'), tabs],
});
const defOf = (type: string) =>
  type === 'text' || type === 'figure' ? { slots: 'children' as const } : undefined;

describe('slots', () => {
  it('a container with slots: children has one slot; tabs reads the ids from its settings', () => {
    expect(slotNames(root, defOf('text'))).toEqual(['children']);
    expect(slotNames(tabs, defOf('tabs'))).toEqual(['one', 'two']);
    expect(slotNames(n('x', 'list'), undefined)).toEqual([]);
    expect(slotNames(n('y', 'columns'), { slots: ['start', 'end'] })).toEqual(['start', 'end']);
  });
});

describe('moving among siblings', () => {
  it('moves a block up and down and refuses the edges and the root', () => {
    expect(ids(moveBlock(root, 'c', -1)?.children)).toEqual(['a', 'c', 'b', 'tabs']);
    expect(ids(moveBlock(root, 'a', 1)?.children)).toEqual(['b', 'a', 'c', 'tabs']);
    expect(moveBlock(root, 'a', -1)).toBeUndefined();
    expect(moveBlock(root, 'tabs', 1)).toBeUndefined();
    expect(moveBlock(root, 'root', 1)).toBeUndefined();
  });

  it('does not change the tree it was given', () => {
    const before = structuredClone(root);
    moveBlock(root, 'c', -1);
    removeBlock(root, 'a');
    nestBlock(root, 'a', { parentId: 'b', slot: 'children' });
    expect(root).toEqual(before);
  });
});

describe('adding and removing', () => {
  it('adds into children, into a named slot and at an index', () => {
    expect(
      ids(insertBlock(root, { parentId: 'root', slot: 'children' }, n('new'))?.children),
    ).toEqual(['a', 'b', 'c', 'tabs', 'new']);
    const into = insertBlock(root, { parentId: 'tabs', slot: 'two' }, n('new'));
    expect(ids(findNode(into as BlockNode, 'tabs')?.slots?.two)).toEqual(['new']);
    expect(
      ids(insertBlock(root, { parentId: 'root', slot: 'children' }, n('new'), 0)?.children)[0],
    ).toBe('new');
  });

  it('puts the first block of a childless block under `children`, and drops the key when it empties', () => {
    const one = n('r', 'text');
    const filled = insertBlock(one, { parentId: 'r', slot: 'children' }, n('x'));
    expect(ids(filled?.children)).toEqual(['x']);
    expect(removeBlock(filled as BlockNode, 'x')).toEqual(one);
  });

  it('removes a block with everything in it; the root stays', () => {
    const out = removeBlock(root, 'b') as BlockNode;
    expect(findNode(out, 'b1')).toBeUndefined();
    expect(countNodes(out)).toBe(countNodes(root) - 2);
    expect(removeBlock(root, 'root')).toBeUndefined();
    expect(removeBlock(root, 'nope')).toBeUndefined();
  });
});

describe('nesting', () => {
  it('moves a block into a container, into a slot, and out again after its container', () => {
    const into = nestBlock(root, 'a', { parentId: 'b', slot: 'children' }) as BlockNode;
    expect(ids(findNode(into, 'b')?.children)).toEqual(['b1', 'a']);
    expect(ids(into.children)).toEqual(['b', 'c', 'tabs']);

    const slot = nestBlock(root, 'c', { parentId: 'tabs', slot: 'two' }) as BlockNode;
    expect(ids(findNode(slot, 'tabs')?.slots?.two)).toEqual(['c']);

    const out = unnestBlock(into, 'a') as BlockNode;
    expect(ids(out.children)).toEqual(['b', 'a', 'c', 'tabs']);
    const outOfSlot = unnestBlock(slot, 'c') as BlockNode;
    expect(ids(outOfSlot.children)).toEqual(['a', 'b', 'tabs', 'c']);
    expect(unnestBlock(root, 'a')).toBeUndefined();
  });

  it('refuses a block into itself or into one of its own blocks', () => {
    expect(nestBlock(root, 'b', { parentId: 'b', slot: 'children' })).toBeUndefined();
    expect(nestBlock(root, 'root', { parentId: 'b', slot: 'children' })).toBeUndefined();
    const deeper = nestBlock(root, 'a', { parentId: 'b', slot: 'children' }) as BlockNode;
    expect(nestBlock(deeper, 'b', { parentId: 'b', slot: 'children' })).toBeUndefined();
  });

  it('lists the places a block can go: other containers and slots, not its own subtree or place', () => {
    const places = placesFor(root, 'b', defOf).map((p) => `${p.parentId}/${p.slot}`);
    expect(places).toEqual(['tabs/one', 'tabs/two']);
    expect(placesFor(root, 'a', defOf).map((p) => `${p.parentId}/${p.slot}`)).toEqual([
      'b/children',
      'tabs/one',
      'tabs/two',
    ]);
  });
});

describe('duplicating', () => {
  it('copies a block and its blocks with new ids, right after it', () => {
    let k = 0;
    const done = duplicateBlock(root, 'b', () => `copy${++k}`);
    expect(done).toBeDefined();
    expect(ids(done?.root.children)).toEqual(['a', 'b', done?.id, 'c', 'tabs']);
    const copy = findNode(done?.root as BlockNode, done?.id as string);
    expect(copy?.children?.[0]?.id).toBe('copy2');
    expect(countNodes(done?.root as BlockNode)).toBe(countNodes(root) + 2);
  });

  it('copies the slots of a block too', () => {
    const copy = cloneWithNewIds(
      tabs,
      (() => {
        let k = 0;
        return () => `x${++k}`;
      })(),
    );
    expect(copy.slots?.one?.[0]?.id).toBe('x2');
    expect(copy.settings).toEqual(tabs.settings);
    expect(depthOf(root)).toBe(3);
    expect(locate(root, 'b1')?.parent.id).toBe('b');
    expect(listOf(tabs, 'one')).toHaveLength(1);
  });
});

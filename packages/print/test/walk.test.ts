// The print walk with toy definitions: one case for each row of the table of the brief
// (autobuild/steps/T10PS06.md), the needs, the registry and `definePrint`.
import type { BlockNode } from '@erp/config';
import type { Expr, Scope } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { DocNode } from '../src/model.ts';
import {
  buildTree,
  collectNeeds,
  createPrintRegistry,
  definePrint,
  type PrintCtx,
  type PrintDef,
  PrintDefinitionError,
  type PrintNeed,
  type PrintWalk,
} from '../src/walk.ts';

const scope: Scope = { user: { id: 'u1' }, now: '2026-01-01T00:00:00.000Z', vars: { show: true } };
const shown: Expr = {
  v: 1,
  root: { op: 'eq', left: { var: 'vars.show' }, right: { value: true } },
};
const hidden: Expr = {
  v: 1,
  root: { op: 'eq', left: { var: 'vars.show' }, right: { value: false } },
};
const broken = { v: 1, root: { op: 'nope' } } as unknown as Expr;

const ctx = {} as PrintCtx;
const text = (s: string): DocNode => ({ kind: 'text', text: s });
const texts = (tree: DocNode): string[] =>
  JSON.stringify(tree)
    .match(/"text":"[^"]*"/g)
    ?.map((m) => m.slice(8, -1)) ?? [];

function node(
  id: string,
  type: string,
  settings: Record<string, unknown> = {},
  more: Partial<BlockNode> = {},
): BlockNode {
  return { id, type, v: 1, settings: settings as BlockNode['settings'], ...more };
}

/** What each `probe` node received, by node text. */
const received: Record<string, Readonly<Record<string, DocNode[]>>> = {};

function makeWalk(features: readonly string[] = ['core']): PrintWalk {
  const registry = createPrintRegistry();
  // Version 2 reads `{ text }`; version 1 wrote `{ title }`.
  registry.register(
    definePrint({
      type: 'leaf',
      version: 2,
      feature: 'core',
      settings: z.object({ text: z.string() }),
      migrate: (s) => ({ text: (s as { title: string }).title }),
      needs: (s) => [{ source: 'records', kind: 'record', typeId: 't', id: s.text }],
      print: (s) => text(s.text),
    }),
  );
  registry.register(
    definePrint({
      type: 'box',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: (s) => s as object,
      slots: 'children',
      print: (_s, _c, children) => ({ kind: 'stack', children: children.children ?? [] }),
    }),
  );
  registry.register(
    definePrint({
      type: 'cols',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: (s) => s as object,
      slots: ['start', 'end'],
      print: (_s, _c, c) => ({
        kind: 'row',
        children: [
          { kind: 'stack', children: c.start ?? [] },
          { kind: 'stack', children: c.end ?? [] },
        ],
      }),
    }),
  );
  registry.register(
    definePrint({
      type: 'probe',
      version: 1,
      feature: 'core',
      settings: z.object({ name: z.string() }),
      migrate: (s) => s as { name: string },
      slots: 'children',
      print: (s, _c, children) => {
        received[s.name] = children;
        return text(`probe:${s.name}`);
      },
    }),
  );
  registry.register(
    definePrint({
      type: 'bare',
      version: 1,
      feature: 'core',
      settings: z.object({ name: z.string() }),
      migrate: (s) => s as { name: string },
      print: (s, _c, children) => {
        received[s.name] = children;
        return text(`bare:${s.name}`);
      },
    }),
  );
  registry.register(
    definePrint({
      type: 'boom',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: (s) => s as object,
      slots: 'children',
      needs: () => {
        throw new Error('needs fails');
      },
      print: () => {
        throw new Error('print fails');
      },
    }),
  );
  registry.register(
    definePrint({
      type: 'nothing',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: (s) => s as object,
      slots: 'children',
      print: () => null,
    }),
  );
  registry.register(
    definePrint({
      type: 'pdfonly',
      version: 1,
      feature: 'records.pdf',
      settings: z.object({}),
      migrate: (s) => s as object,
      slots: 'children',
      needs: () => [{ source: 'formula', typeId: 't', id: 'x', formula: 'f' }],
      print: (_s, _c, c) => ({ kind: 'stack', children: [text('pdfonly'), ...(c.children ?? [])] }),
    }),
  );
  return { registry, features, scope };
}

const leaf = (id: string, t: string, more: Partial<BlockNode> = {}): BlockNode => ({
  id,
  type: 'leaf',
  v: 2,
  settings: { text: t },
  ...more,
});
const root = (...children: BlockNode[]): BlockNode => node('root', 'box', {}, { children });

describe('buildTree: the table of rules', () => {
  it('wraps the output of the root in a stack', () => {
    const { tree, notices } = buildTree(root(leaf('a', 'A'), leaf('b', 'B')), makeWalk(), ctx);
    expect(tree).toEqual({
      kind: 'stack',
      children: [{ kind: 'stack', children: [text('A'), text('B')] }],
    });
    expect(notices).toEqual([]);
  });

  it('leaves out a node whose visibleWhen is false, with its children, without notice', () => {
    for (const visibleWhen of [hidden, broken]) {
      const { tree, notices } = buildTree(
        root(
          leaf('a', 'A'),
          node(
            'p',
            'probe',
            { name: 'hid' },
            { visibleWhen, children: [node('c', 'boom'), leaf('l', 'inside')] },
          ),
        ),
        makeWalk(),
        ctx,
      );
      expect(texts(tree)).toEqual(['A']);
      expect(notices).toEqual([]);
      expect(received.hid).toBeUndefined();
    }
    const { tree } = buildTree(
      root(node('p', 'probe', { name: 'vis' }, { visibleWhen: shown })),
      makeWalk(),
      ctx,
    );
    expect(texts(tree)).toEqual(['probe:vis']);
  });

  it('leaves out a node whose feature is off, with its subtree, without notice', () => {
    const tree = root(
      leaf('a', 'A'),
      node('x', 'pdfonly', {}, { children: [leaf('in', 'inside'), node('b', 'boom')] }),
    );
    const off = buildTree(tree, makeWalk(['core']), ctx);
    expect(texts(off.tree)).toEqual(['A']);
    expect(off.notices).toEqual([]);
    const on = buildTree(tree, makeWalk(['core', 'records.pdf']), ctx);
    expect(texts(on.tree)).toEqual(['A', 'pdfonly', 'inside']);
    expect(on.notices).toEqual([{ nodeId: 'b', type: 'boom', reason: 'error' }]);
  });

  it('walks through a type without a definition: its nodes take its place, in order', () => {
    const { tree, notices } = buildTree(
      root(
        leaf('a', 'A'),
        node(
          'u',
          'no.such',
          {},
          {
            children: [leaf('c1', 'C1')],
            slots: { s1: [leaf('s1a', 'S1')], s2: [leaf('s2a', 'S2')] },
          },
        ),
        leaf('z', 'Z'),
      ),
      makeWalk(),
      ctx,
    );
    expect(tree).toEqual({
      kind: 'stack',
      children: [
        {
          kind: 'stack',
          children: [text('A'), text('C1'), text('S1'), text('S2'), text('Z')],
        },
      ],
    });
    expect(notices).toEqual([]);
  });

  it('migrates settings of version 1 to version 2', () => {
    const { tree, notices } = buildTree(
      root(node('a', 'leaf', { title: 'Old' }, { v: 1 })),
      makeWalk(),
      ctx,
    );
    expect(texts(tree)).toEqual(['Old']);
    expect(notices).toEqual([]);
  });

  it('gives notice migrate and leaves out node and children when settings cannot be read', () => {
    const cases: BlockNode[] = [
      // stored version newer than the definition
      node('n', 'probe', { name: 'newer' }, { v: 9, children: [leaf('c', 'child')] }),
      // a migrate that throws (leaf v1 without `title` is fine; a non-object breaks it)
      node('n', 'leaf', null as unknown as Record<string, unknown>, {
        v: 1,
        children: [leaf('c', 'child')],
      }),
      // settings the schema refuses
      node('n', 'probe', { name: 5 }, { children: [leaf('c', 'child')] }),
      // a version that is not an integer
      node('n', 'probe', { name: 'frac' }, { v: 1.5, children: [leaf('c', 'child')] }),
    ];
    for (const bad of cases) {
      const { tree, notices } = buildTree(root(leaf('a', 'A'), bad), makeWalk(), ctx);
      expect(texts(tree)).toEqual(['A']);
      expect(notices).toEqual([{ nodeId: 'n', type: bad.type, reason: 'migrate' }]);
    }
    expect(received.newer).toBeUndefined();
  });

  it('counts a throwing print as error: the node is left out, its children printed then discarded', () => {
    const { tree, notices } = buildTree(
      root(
        leaf('a', 'A'),
        node('b', 'boom', {}, { children: [node('inner', 'nothing'), leaf('c', 'child')] }),
        leaf('z', 'Z'),
      ),
      makeWalk(),
      ctx,
    );
    expect(texts(tree)).toEqual(['A', 'Z']);
    // the child was printed first: its own notice is there, before the parent's
    expect(notices).toEqual([
      { nodeId: 'inner', type: 'nothing', reason: 'empty' },
      { nodeId: 'b', type: 'boom', reason: 'error' },
    ]);
  });

  it('counts a null print as empty: the node is left out, its children printed then discarded', () => {
    const { tree, notices } = buildTree(
      root(
        leaf('a', 'A'),
        node('n', 'nothing', {}, { children: [node('inner', 'boom'), leaf('c', 'child')] }),
        leaf('z', 'Z'),
      ),
      makeWalk(),
      ctx,
    );
    expect(texts(tree)).toEqual(['A', 'Z']);
    expect(notices).toEqual([
      { nodeId: 'inner', type: 'boom', reason: 'error' },
      { nodeId: 'n', type: 'nothing', reason: 'empty' },
    ]);
  });

  it("hands children to print by slot: key children for slots 'children'", () => {
    const { tree, notices } = buildTree(
      root(node('p', 'probe', { name: 'kids' }, { children: [leaf('a', 'A'), leaf('b', 'B')] })),
      makeWalk(),
      ctx,
    );
    expect(received.kids).toEqual({ children: [text('A'), text('B')] });
    expect(texts(tree)).toEqual(['probe:kids']);
    expect(notices).toEqual([]);
  });

  it('hands children by slot name, in order, for named slots', () => {
    const { tree } = buildTree(
      root(
        node(
          'c',
          'cols',
          {},
          {
            slots: {
              end: [leaf('e1', 'E1'), leaf('e2', 'E2')],
              start: [leaf('s1', 'S1')],
              other: [leaf('o', 'Other')],
            },
            children: [leaf('ch', 'NotASlot')],
          },
        ),
      ),
      makeWalk(),
      ctx,
    );
    expect(tree).toEqual({
      kind: 'stack',
      children: [
        {
          kind: 'stack',
          children: [
            {
              kind: 'row',
              children: [
                { kind: 'stack', children: [text('S1')] },
                { kind: 'stack', children: [text('E1'), text('E2')] },
              ],
            },
          ],
        },
      ],
    });
  });

  it('gives an empty list for a named slot the node does not hold, even one named like a prototype member', () => {
    const registry = createPrintRegistry();
    let got: Readonly<Record<string, DocNode[]>> | undefined;
    registry.register(
      definePrint({
        type: 'odd',
        version: 1,
        feature: 'core',
        settings: z.object({}),
        migrate: (s) => s as object,
        slots: ['toString', 'constructor', 'main'],
        print: (_s, _c, children) => {
          got = children;
          return text('odd');
        },
      }),
    );
    const { tree, notices } = buildTree(
      node('o', 'odd', {}, { slots: { main: [] } }),
      { registry, features: ['core'], scope },
      ctx,
    );
    expect(got).toEqual({ toString: [], constructor: [], main: [] });
    expect(texts(tree)).toEqual(['odd']);
    expect(notices).toEqual([]);
  });

  it('gives a node without slots an empty record, and does not walk its children', () => {
    const { tree, notices } = buildTree(
      root(
        node(
          'b',
          'bare',
          { name: 'bare' },
          { children: [node('inner', 'boom'), leaf('c', 'child')] },
        ),
      ),
      makeWalk(),
      ctx,
    );
    expect(received.bare).toEqual({});
    expect(texts(tree)).toEqual(['bare:bare']);
    expect(notices).toEqual([]);
  });
});

describe('collectNeeds', () => {
  const need = (id: string): PrintNeed => ({ source: 'records', kind: 'record', typeId: 't', id });

  it('gives the needs of every printed node, once each', () => {
    const tree = root(
      leaf('a', 'one'),
      leaf('b', 'two'),
      leaf('c', 'one'),
      node('u', 'no.such', {}, { slots: { s: [leaf('d', 'three')] } }),
    );
    expect(collectNeeds(tree, makeWalk())).toEqual([need('one'), need('two'), need('three')]);
  });

  it('skips hidden nodes, features that are off, unreadable settings and unwalked children', () => {
    const tree = root(
      leaf('a', 'shown'),
      leaf('b', 'hidden', { visibleWhen: hidden }),
      node('x', 'pdfonly', {}, { children: [leaf('c', 'underOff')] }),
      node('n', 'probe', { name: 'p' }, { v: 9, children: [leaf('d', 'underBad')] }),
      node('bare', 'bare', { name: 'q' }, { children: [leaf('e', 'underBare')] }),
    );
    expect(collectNeeds(tree, makeWalk(['core']))).toEqual([need('shown')]);
    expect(collectNeeds(tree, makeWalk(['core', 'records.pdf']))).toEqual([
      need('shown'),
      { source: 'formula', typeId: 't', id: 'x', formula: 'f' },
      need('underOff'),
    ]);
  });

  it('survives a needs that throws: that node gives none, the children still count', () => {
    const tree = root(node('b', 'boom', {}, { children: [leaf('a', 'kept')] }));
    expect(collectNeeds(tree, makeWalk())).toEqual([need('kept')]);
  });
});

describe('a tab whose feature is off', () => {
  /** A block `tabs` as the screen has it: no definition prints it, its blocks take its place. */
  const tabs = (...list: unknown[]) =>
    node('t', 'tabs', { variable: 'tab', tabs: list } as Record<string, unknown>, {
      slots: {
        open: [leaf('a', 'always')],
        files: [leaf('b', 'files'), node('box', 'box', {}, { children: [leaf('c', 'deep')] })],
        old: [leaf('d', 'old')],
      },
    });
  const page = tabs(
    { id: 'open', label: { en: 'Open' } },
    { id: 'files', label: { en: 'Files' }, feature: 'records.pdf' },
  );
  const both = (features: readonly string[], root_: BlockNode) => {
    const walk = makeWalk(features);
    const needs = collectNeeds(root_, walk).map((n) => (n as { id: string }).id);
    return { printed: texts(buildTree(root_, walk, ctx).tree), needs };
  };

  it('key on: its blocks are printed and read', () => {
    const all = ['always', 'files', 'deep', 'old'];
    expect(both(['core', 'records.pdf'], page)).toEqual({ printed: all, needs: all });
  });

  it('key off: neither printed nor read, without notice', () => {
    const rest = ['always', 'old'];
    expect(both(['core'], page)).toEqual({ printed: rest, needs: rest });
    expect(both(['core'], root(page))).toEqual({ printed: rest, needs: rest });
    expect(buildTree(page, makeWalk(['core']), ctx).notices).toEqual([]);
  });

  it('is asked of the block `tabs` only, and settings that cannot be read hide nothing', () => {
    const all = ['always', 'files', 'deep', 'old'];
    for (const other of [
      { ...page, type: 'columns_x' },
      tabs(null, 'files', { id: 'files' }, { id: 'files', feature: '' }),
      { ...page, settings: {} },
      { ...page, settings: { tabs: 'files' } },
    ]) {
      expect(both(['core'], other as BlockNode).printed).toEqual(all);
    }
  });
});

describe('createPrintRegistry', () => {
  it('registers, gets and lists types; a second registration throws', () => {
    const registry = createPrintRegistry();
    const def = definePrint({
      type: 'a.b',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: (s) => s as object,
      print: () => null,
    });
    expect(registry.get('a.b')).toBeUndefined();
    registry.register(def);
    expect(registry.get('a.b')).toBe(def);
    expect(registry.types()).toEqual(['a.b']);
    expect(() => registry.register(def)).toThrow(PrintDefinitionError);
  });
});

describe('definePrint', () => {
  const good = (): PrintDef<object> => ({
    type: 'good',
    version: 1,
    feature: 'core',
    settings: z.object({}),
    migrate: (s) => s as object,
    print: () => null,
  });
  const bad = (patch: Record<string, unknown>): PrintDef<object> =>
    ({ ...good(), ...patch }) as PrintDef<object>;

  it('returns a valid definition as it is', () => {
    const def = good();
    expect(definePrint(def)).toBe(def);
    expect(definePrint(bad({ slots: 'children' }))).toBeTruthy();
    expect(definePrint(bad({ slots: ['start', 'end'], needs: () => [] }))).toBeTruthy();
  });

  it.each([
    ['a type that is not a string', { type: 5 }],
    ['an upper-case type', { type: 'Bad' }],
    ['a type with a space', { type: 'a b' }],
    ['an empty type', { type: '' }],
    ['a type longer than 64', { type: `a${'b'.repeat(64)}` }],
    ['no feature', { feature: undefined }],
    ['an empty feature', { feature: '' }],
    ['an unknown feature', { feature: 'no.such.feature' }],
    ['version 0', { version: 0 }],
    ['a fractional version', { version: 1.5 }],
    ['a version that is not a number', { version: '1' }],
    ['settings that are no Zod schema', { settings: { parse: () => ({}) } }],
    ['no migrate', { migrate: undefined }],
    ['no print', { print: undefined }],
    ['a needs that is no function', { needs: 'x' }],
    ['an empty slot list', { slots: [] }],
    ['slots of a wrong kind', { slots: 'start' }],
    ['a slot name that does not match', { slots: ['Start'] }],
    ['a slot name that is no string', { slots: [1] }],
    ['a slot listed twice', { slots: ['a', 'a'] }],
  ])('refuses %s', (_name, patch) => {
    expect(() => definePrint(bad(patch))).toThrow(PrintDefinitionError);
  });
});

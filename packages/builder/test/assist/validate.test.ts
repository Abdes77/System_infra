// The settings of the proposed blocks against each block's own schema: what the server's JSON
// schema lets through is found, what was wrong before is left to the builder.
import {
  type AnyBlockDefinition,
  createRegistry,
  defineBlock,
  registerStandardBlocks,
} from '@erp/blocks';
import type { BlockNode, ConfigDoc, DraftOp, PageBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import catalogue from '../../../server/src/ai/block-catalogue.json';
import { type DraftState, noGrants, type Proposal } from '../../src';
import { settingsIssues } from '../../src/assist/validate.ts';

const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [PAGE, TYPE, ROOT, A, B, C] = [1, 2, 20, 21, 22, 23].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

const registry = createRegistry();
registerStandardBlocks(registry);

const text = (nodeId: string, more: Partial<BlockNode> = {}): BlockNode => ({
  id: nodeId,
  type: 'text',
  v: 1,
  settings: { text: { en: 'Hello' } },
  ...more,
});
const block = (nodeId: string, type: string, settings: object, v = 2): BlockNode =>
  ({ id: nodeId, type, v, settings }) as BlockNode;
const page = (root: BlockNode): PageBody => ({ title: { en: 'P' }, params: [], vars: [], root });
const doc = (body?: PageBody): ConfigDoc => ({
  schemaVersion: 2,
  objects: body ? [{ id: PAGE, kind: 'page', key: 'x_p', rev: 1, body }] : [],
});
const state = (body?: PageBody): DraftState => ({
  open: true,
  baseVersion: 1,
  rev: 1,
  doc: doc(body),
  layers: [],
  issues: [],
  grants: noGrants(),
});
const proposal = (body: PageBody, before?: PageBody, issues: Proposal['issues'] = []): Proposal => {
  const op: DraftOp = before
    ? { op: 'update', id: PAGE, body }
    : { op: 'add', object: { id: PAGE, kind: 'page', key: 'x_p', body } };
  return { ops: [op] as Proposal['ops'], summary: '', issues, doc: doc(body) };
};
const wrong = (...ids: string[]) =>
  ids.map((n) => ({ path: `objects.${PAGE}.nodes.${n}`, code: 'block_settings' }));
const check = (body: PageBody, before?: PageBody, issues?: Proposal['issues']) =>
  settingsIssues(registry, state(before), proposal(body, before, issues));

/** As the server judges a block: the catalogue's JSON schema. */
const serverAccepts = (type: string, settings: object) =>
  z.fromJSONSchema(catalogue.find((e) => e.type === type)?.settings as never).safeParse(settings)
    .success;

describe('QU05.87 the settings of each proposed block', () => {
  it.each([
    ['list', 'a list without columns and view', { typeId: TYPE }],
    ['chart', 'a chart without grouping and view', { typeId: TYPE, kind: 'bar' }],
  ])('finds %s: %s, which the server lets through', (type, _what, settings) => {
    expect(serverAccepts(type, settings)).toBe(true);
    expect(check(page(block(A, type, settings)))).toEqual(wrong(A));
  });

  it('passes the same blocks once they have them, or a view', () => {
    const blocks = [
      block(A, 'list', { typeId: TYPE, columns: [{ field: 'createdAt' }] }),
      block(B, 'list', { typeId: TYPE, viewId: id(50) }),
      block(C, 'chart', { typeId: TYPE, kind: 'bar', groupBy: { field: 'createdAt' } }),
    ];
    expect(check(page(text(ROOT, { children: blocks })))).toEqual([]);
  });

  it('looks into children and slots, however deep', () => {
    const tabs: BlockNode = {
      ...block(B, 'tabs', { tabs: [{ id: 'one', label: { en: 'One' } }], variable: 'tab' }, 1),
      slots: { one: [text(C, { children: [block(A, 'list', { typeId: TYPE })] })] },
    };
    expect(check(page(text(ROOT, { children: [tabs] })))).toEqual(wrong(A));
  });

  it('finds a type this build does not know, and a version newer than the block’s', () => {
    const blocks = [block(A, 'hologram', {}, 1), block(B, 'constructor', {}, 1), text(C, { v: 9 })];
    expect(check(page(text(ROOT, { children: blocks })))).toEqual(wrong(A, B, C));
  });

  it('brings an older version up to date before it judges', () => {
    const own = createRegistry();
    const renamed = z.object({ label: z.string() });
    own.register(
      defineBlock({
        type: 'renamed',
        version: 2,
        feature: 'core',
        settings: renamed,
        migrate: (old) => {
          const { title } = old as { title: string };
          return renamed.parse({ label: title });
        },
        component: async () => ({ default: () => null }),
      }) as unknown as AnyBlockDefinition,
    );
    const judge = (settings: object, v: number) =>
      settingsIssues(own, state(), proposal(page(block(A, 'renamed', settings, v))));
    expect(judge({ title: 'x' }, 1)).toEqual([]);
    expect(judge({ title: 'x' }, 2)).toEqual(wrong(A));
    // A migration that throws.
    expect(judge({ title: 3 }, 1)).toEqual(wrong(A));
  });

  it('leaves out a block that is the same in the draft, wherever it stands now', () => {
    const bad = block(A, 'list', { typeId: TYPE });
    const before = page(text(ROOT, { children: [bad, text(B)] }));
    expect(check(page(text(ROOT, { children: [text(B), bad] })), before)).toEqual([]);
    // A container is judged by its own settings, not by what is in it.
    const container = (...children: BlockNode[]) => page(text(ROOT, { settings: {}, children }));
    expect(check(container(text(B)), container())).toEqual([]);
    // Other settings, still wrong: it is the proposal's now.
    const changed = block(A, 'list', { typeId: TYPE, filter: { op: 'x' } });
    expect(check(page(text(ROOT, { children: [changed] })), before)).toEqual(wrong(A));
  });

  it('drops what the server has reported', () => {
    const body = page(
      text(ROOT, { children: [block(A, 'hologram', {}), block(B, 'hologram', {})] }),
    );
    const reported = [{ ...wrong(A)[0], message: 'unknown block type hologram' }] as never;
    expect(check(body, undefined, reported)).toEqual(wrong(B));
  });

  it('judges the pages the operations name, and survives one it does not know', () => {
    const body = page(block(A, 'hologram', {}));
    const judge = (ops: unknown[]) =>
      settingsIssues(registry, state(), {
        ops: ops as Proposal['ops'],
        summary: '',
        issues: [],
        doc: doc(body),
      });
    expect(judge([])).toEqual([]);
    expect(judge([null, { op: 'rename' }, { op: 'remove', id: id(9) }])).toEqual([]);
    expect(judge([{ op: 'restore', id: PAGE }])).toEqual(wrong(A));
  });
});

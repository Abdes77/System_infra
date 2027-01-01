// The starters of "New page": what each makes, with and without a record type, as the draft and
// the blocks' own schemas take it.

import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  type BlockNode,
  DEFAULT_CONFIG_LIMITS,
  KEY_PATTERN,
  type PageBody,
  TEXT_MAX,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { countNodes, depthOf, PAGE_DEPTH_MAX } from '../../src/page-editor/tree.ts';
import { builderRegistry } from '../../src/print/registry.ts';
import { typesOf } from '../../src/schema-editor/model.ts';
import { emailTemplate, printTemplate, type Starter, starters } from '../../src/starters/model.ts';
import '../forms/helpers.tsx';
import { DEAL, EMPTY_TYPE, FIELDS, memorySource } from './helpers.tsx';

const base = createRegistry();
registerStandardBlocks(base);
const blocks = builderRegistry(base, ['print.templates', 'print.emails']);

function run(
  starter: Starter,
  typeId: string | undefined,
  more: { taken?: string[]; prefix?: string; title?: string } = {},
) {
  const source = memorySource();
  const objects = source.live();
  const type = typesOf(objects, new Set()).find((t) => t.id === typeId);
  const made = starter.ops({
    type,
    title: { en: more.title ?? 'A title' },
    takenKeys: new Set(more.taken ?? []),
    prefix: more.prefix ?? 'x_',
    registry: blocks,
    objects,
    features: ['reports.pages', 'reports.export'],
  });
  return { ...made, source };
}

/** The page as the draft takes it: `applyOps` checks the whole document. */
async function stored(starter: Starter, typeId: string | undefined, more = {}) {
  const { ops, pageId, source } = run(starter, typeId, more);
  await source.apply(await source.load(), ops);
  const object = source.live().find((o) => o.id === pageId);
  if (object?.kind !== 'page') throw new Error('no page');
  return { key: object.key, body: object.body as PageBody };
}

const nodes = (n: BlockNode): BlockNode[] => [
  n,
  ...[...(n.children ?? []), ...Object.values(n.slots ?? {}).flat()].flatMap(nodes),
];

function validates(body: PageBody): void {
  for (const n of nodes(body.root)) {
    const def = blocks.get(n.type);
    expect(def, n.type).toBeDefined();
    expect(n.v).toBe(def?.version);
    expect(def?.settings.safeParse(n.settings).success, n.type).toBe(true);
  }
  expect(countNodes(body.root)).toBeLessThanOrEqual(DEFAULT_CONFIG_LIMITS.pageNodes);
  expect(depthOf(body.root)).toBeLessThanOrEqual(PAGE_DEPTH_MAX);
  const all = nodes(body.root).map((n) => n.id);
  expect(new Set(all).size).toBe(all.length);
}

describe('the starters', () => {
  it('are the two templates and the report page, each with its feature', () => {
    expect(starters.map((s) => [s.key, s.feature, s.needsType])).toEqual([
      ['print', 'print.templates', 'yes'],
      ['email', 'print.emails', 'optional'],
      ['report', 'reports.pages', 'yes'],
    ]);
  });

  it('makes a print template with the type name, its first five fields and a page number', async () => {
    const { key, body } = await stored(printTemplate, DEAL);
    validates(body);
    expect(key).toBe('x_deal_print');
    expect(body.feature).toBe('print.templates');
    expect(body.params).toEqual([{ name: 'id', type: 'id', required: true }]);
    expect(body.root.settings).toMatchObject({ typeId: DEAL });
    expect(body.root.slots?.header).toEqual([]);
    const [title, fields] = body.root.slots?.body ?? [];
    expect(title).toMatchObject({
      type: 'print.text',
      settings: { text: { en: 'Deal' }, style: 'title' },
    });
    expect(fields?.settings.fields).toEqual(FIELDS.slice(0, 5).map((fieldId) => ({ fieldId })));
    expect(body.root.slots?.footer?.map((n) => n.type)).toEqual(['print.pageNumber']);
  });

  it('gives a type without fields no list of fields', async () => {
    const { body } = await stored(printTemplate, EMPTY_TYPE);
    validates(body);
    expect(body.root.slots?.body?.map((n) => n.type)).toEqual(['print.text']);
  });

  it('needs a record type for a print template', () => {
    expect(() => run(printTemplate, undefined)).toThrow();
  });

  it('makes an e-mail template with and without a record type', async () => {
    const withType = await stored(emailTemplate, DEAL);
    validates(withType.body);
    expect(withType.key).toBe('x_deal_email');
    expect(withType.body.feature).toBe('print.emails');
    expect(withType.body.params).toEqual([{ name: 'id', type: 'id', required: true }]);
    expect(withType.body.root.settings).toEqual({ typeId: DEAL, subject: { en: 'A title' } });
    expect(withType.body.root.slots?.body?.map((n) => n.type)).toEqual(['print.text']);

    const without = await stored(emailTemplate, undefined);
    validates(without.body);
    expect(without.key).toBe('x_email');
    expect(without.body.params).toEqual([]);
    expect(without.body.root.settings).toEqual({ subject: { en: 'A title' } });
  });

  it('takes a free key when the plain one is taken', async () => {
    const { key } = await stored(printTemplate, DEAL, { taken: ['x_deal_print'] });
    expect(key).not.toBe('x_deal_print');
    expect(key.startsWith('x_deal_print_')).toBe(true);
    expect(key).toMatch(KEY_PATTERN);
    const email = await stored(emailTemplate, undefined, { taken: ['x_email'] });
    expect(email.key).not.toBe('x_email');
    expect(email.key).toMatch(KEY_PATTERN);
  });

  // A template's own editor adds keys without `x_`; a tenant's draft would refuse them.
  it("starts the key with the editor's prefix (the staff builder's)", () => {
    const keyOfOps = (made: ReturnType<typeof run>) =>
      made.ops[0]?.op === 'add' ? made.ops[0].object.key : undefined;
    expect(keyOfOps(run(printTemplate, DEAL, { prefix: 'crm_' }))).toBe('crm_deal_print');
    expect(keyOfOps(run(emailTemplate, undefined, { prefix: '' }))).toBe('email');
  });

  it('keeps a long key and a long title within their limits', async () => {
    const source = memorySource();
    const type = typesOf(source.live(), new Set()).find((t) => t.id === DEAL);
    if (!type) throw new Error('no type');
    const long = { ...type, key: `a${'b'.repeat(39)}` };
    for (const starter of starters) {
      const { ops } = starter.ops({
        type: long,
        title: { en: 't'.repeat(TEXT_MAX + 30) },
        takenKeys: new Set(),
        prefix: 'x_',
        registry: blocks,
        objects: source.live(),
        features: ['reports.pages'],
        toMenu: true,
      });
      await source.apply(await source.load(), ops);
    }
    const pages = source.live().filter((o) => o.kind === 'page' && o.key !== 'home');
    expect(pages).toHaveLength(3);
    for (const page of pages) {
      expect(page.key).toMatch(KEY_PATTERN);
      expect((page.body as PageBody).title.en).toHaveLength(TEXT_MAX);
    }
  });
});

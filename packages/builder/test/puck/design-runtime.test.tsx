// The canvas's runtime hands the blocks the record types and fields of the draft (step TUI10S09):
// every block of the CRM template's pages still draws with them, and an inner print block names its
// field.
import { readdirSync, readFileSync } from 'node:fs';
import {
  BlockBoundary,
  type BlockNode,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
} from '@erp/blocks';
import type { LiveObject, PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { builderRegistry } from '../../src/print/registry.ts';
import { DesignRuntime, designRecordTypes } from '../../src/puck/env.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';

const dir = 'templates/crm/objects';
const objects = readdirSync(dir).flatMap(
  (file) =>
    (JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) as { objects: LiveObject[] }).objects,
);
const recordTypes = designRecordTypes(objects);
const pages = objects.flatMap((o) => (o.kind === 'page' ? [[o.key, o.body as PageBody]] : [])) as [
  string,
  PageBody,
][];

const features = [
  ...new Set(
    (() => {
      const base = createRegistry();
      registerStandardBlocks(base);
      return builderRegistry(base, [])
        .list()
        .map((d) => d.feature);
    })(),
  ),
];
const base = createRegistry();
registerStandardBlocks(base);
const registry = builderRegistry(base, features);
// Loaded before they are drawn: one still on its way has no placeholder, and would pass for drawn.
beforeAll(async () => {
  await Promise.all(registry.list().map(loadBlock));
}, 60_000);

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const nodes = (n: BlockNode): BlockNode[] => [
  n,
  ...[...(n.children ?? []), ...Object.values(n.slots ?? {}).flat()].flatMap(nodes),
];

/** Each block of the page, drawn as the canvas draws it: by itself. */
async function draw(blocks: BlockNode[]): Promise<HTMLElement> {
  view = mount();
  await view.render(
    <DesignRuntime features={features} pageId="page" recordTypes={recordTypes}>
      {blocks.map((node) => (
        <BlockBoundary key={node.id} registry={registry} node={node} />
      ))}
    </DesignRuntime>,
  );
  for (let i = 0; i < 20; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
  return view.host;
}

describe('the canvas with record types', () => {
  it('gives every record type with its fields', () => {
    expect(recordTypes.length).toBeGreaterThan(5);
    for (const type of recordTypes) {
      expect(type.fields.length, type.key).toBeGreaterThan(0);
      expect(type.access.read.allow).toBe(true);
    }
  });

  it.each(pages)('draws every block of the page %s', async (_key, body) => {
    const host = await draw(nodes(body.root));
    expect(
      [...host.querySelectorAll('[data-slot="block-placeholder"]')].map(
        (p) => `${p.getAttribute('data-block-type')}: ${p.getAttribute('data-reason')}`,
      ),
    ).toEqual([]);
  });

  it('names the field of an inner print block', async () => {
    const deal = recordTypes.find((t) => t.key === 'deal');
    const field = deal?.fields.find((f) => f.key === 'amount');
    const host = await draw([
      { id: 'a', type: 'print.field', v: 1, settings: { fieldId: field?.id as string } },
    ]);
    expect(host.textContent).toBe(`Field: ${field?.name.en}`);
  });
});

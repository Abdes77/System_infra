// A block's condition with an amount that has no currency, in the page editor: the page keeps the
// condition it had and the editor says why.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { applyOps, type ConfigDoc, type ConfigLayer, type DraftOp } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { allGrants } from '../../src/access.ts';
import { Builder, type BuilderApi, type DraftSource, type DraftState } from '../../src/index.tsx';
import { click, i18n, type Mounted, mount, setValue } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

const id = (n: number) => `0190f500-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const PRICE = id(2);
const PAGE = id(3);
const BLOCK = id(4);
const text = (en: string) => ({ en });
const price = (amount: number, currency: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: PRICE }, right: { value: { amount, currency } } },
});

const layer: ConfigLayer = {
  templateId: id(9),
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      {
        id: TYPE,
        kind: 'record_type',
        key: 'item',
        rev: 1,
        body: { name: text('Item'), pluralName: text('Items'), storage: 'json' },
      },
      {
        id: PRICE,
        kind: 'field',
        key: 'price',
        rev: 1,
        body: { typeId: TYPE, type: 'money', name: text('Price'), order: 10 },
      },
      {
        id: PAGE,
        kind: 'page',
        key: 'items',
        rev: 1,
        body: {
          title: text('Items'),
          params: [],
          vars: [],
          root: {
            id: id(5),
            type: 'text',
            v: 1,
            settings: { text: text('Top') },
            children: [
              {
                id: BLOCK,
                type: 'figure',
                v: registry.get('figure')?.version ?? 1,
                settings: {
                  typeId: TYPE,
                  measure: { fn: 'count' },
                  filter: price(10000, 'EUR'),
                },
              },
            ],
          },
        },
      },
    ],
  } as ConfigDoc,
};

function memorySource() {
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants: allGrants(),
  };
  const writes: DraftOp[][] = [];
  const source: DraftSource = {
    load: async () => structuredClone(state),
    async apply(_now, ops) {
      writes.push(ops);
      const base = { schemaVersion: 1, objects: [] } as ConfigDoc;
      const doc = applyOps({ owner: 'tenant', layers: [layer], base, doc: state.doc }, ops);
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: async () => state,
    publish: async () => undefined,
  };
  return { source, writes };
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

// Longer than the page editor holds an edit of settings back (300 ms), so "nothing sent" means it.
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 500));
  });

describe('an amount without a currency in the condition of a block', () => {
  it('QU05.54 is not sent: the page keeps its condition until the currency is typed', async () => {
    view = mount();
    const { host } = view;
    const { source, writes } = memorySource();
    const api = { me: { get: async () => ({ features: ['core', 'builder'] }) }, builder: {} };
    await view.render(
      <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
    );
    await settle();
    await click(host.querySelector('[data-slot="page-list"] button'));
    await settle();
    await click(host.querySelector(`[data-block-id="${BLOCK}"] [data-slot="block-select"]`));
    await settle();
    const input = () =>
      host.querySelector('[data-slot="expr-editor"] input.rule-value') as HTMLInputElement;
    const said = () =>
      host.querySelector('[data-slot="expr-editor"] [role="alert"]')?.textContent ?? '';
    const words = String(i18n.t('builder:forms.amountWaits'));
    expect(input().value).toBe('100.00 EUR');

    await setValue(input(), '100');
    await settle();
    expect(said()).toContain(words);
    expect(writes).toEqual([]);

    await setValue(input(), '250 SEK');
    await settle();
    expect(said()).toBe('');
    expect(JSON.stringify(writes.at(-1))).toContain(JSON.stringify(price(25000, 'SEK').root.right));
    const sent = writes.length;

    await setValue(input(), '250');
    await settle();
    expect(said()).toContain(words);
    expect(writes).toHaveLength(sent);
  });
});

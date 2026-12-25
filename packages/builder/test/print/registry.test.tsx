// The builder's registry, and an inner print block added, set and seen in both editors of the
// page editor, only with its feature.

import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { builderRegistry, offeredIn, templateTypeOf } from '../../src/print/registry.ts';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  AMOUNT,
  DEAL,
  emailPage,
  home,
  id,
  memorySource,
  openBuilder,
  pageObject,
  selectPage,
  settle,
  waitFor,
} from '../starters/helpers.tsx';

const PARTS = [
  'print.barcode',
  'print.columns',
  'print.divider',
  'print.field',
  'print.fields',
  'print.image',
  'print.lines',
  'print.pageBreak',
  'print.pageNumber',
  'print.spacer',
  'print.text',
  'print.totals',
  'print.value',
];

const base = createRegistry();
registerStandardBlocks(base);
const size = base.list().length;

describe('builderRegistry', () => {
  it('adds the thirteen inner blocks and leaves the given registry as it is', () => {
    const out = builderRegistry(base, ['print.templates']);
    expect(out.list()).toHaveLength(size + 13);
    expect(base.list()).toHaveLength(size);
    for (const def of base.list()) expect(out.get(def.type)).toBe(def);
    for (const type of PARTS) {
      const def = out.get(type);
      expect(def?.feature).toBe('print.templates');
      if (def) expect(offeredIn(def, 'text')).toBe(true);
    }
    // Given its own result, it adds nothing twice.
    expect(builderRegistry(out, ['print.templates']).list()).toHaveLength(size + 13);
  });

  it('gives a company with e-mails alone the parts under print.emails, for e-mails only', () => {
    const out = builderRegistry(base, ['print.emails']);
    for (const type of PARTS) {
      const def = out.get(type);
      expect(def?.feature, type).toBe('print.emails');
      if (!def) continue;
      expect(offeredIn(def, 'email.document')).toBe(true);
      expect(offeredIn(def, 'print.document')).toBe(false);
      expect(offeredIn(def, 'text')).toBe(false);
    }
    expect(out.get('print.document')?.feature).toBe('print.templates');
  });

  it('keeps the parts under print.templates with both features and with neither', () => {
    for (const features of [['print.templates', 'print.emails'], []]) {
      expect(builderRegistry(base, features).get('print.text')?.feature).toBe('print.templates');
    }
  });

  it('knows the record type of a template by its root', () => {
    expect(templateTypeOf(emailPage().root)).toBe(DEAL);
    expect(templateTypeOf(home.root)).toBeUndefined();
    expect(templateTypeOf(undefined)).toBeUndefined();
  });
});

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  document.body.innerHTML = '';
});

const MAIL = id(40);
const field: BlockNode = { id: id(950), type: 'print.field', v: 1, settings: { fieldId: AMOUNT } };

async function open(features: string[], body: PageBody, title = 'Mail') {
  const source = memorySource([pageObject(MAIL, 'mail', body)]);
  const opened = await openBuilder(['core', 'builder', ...features], source);
  view = opened.view;
  await selectPage(opened.host, title);
  return opened;
}

const offered = (host: HTMLElement) =>
  [...(host.querySelector('[data-slot="add-block"] select')?.querySelectorAll('option') ?? [])].map(
    (o) => o.value,
  );
const stored = (source: ReturnType<typeof memorySource>) => {
  const body = source.live().find((o) => o.id === MAIL)?.body as PageBody | undefined;
  return body?.root.slots?.body ?? [];
};
const line = (host: ParentNode) =>
  [...host.querySelectorAll('[data-slot="template-part"]')].map((p) => p.textContent);
const selectWith = (host: ParentNode, value: string) =>
  [...host.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === value));

describe.each([['print.emails'], ['print.templates']])('in an e-mail or print page, %s', (only) => {
  const page = (): PageBody => {
    if (only === 'print.emails') return emailPage();
    return {
      ...emailPage(),
      feature: 'print.templates',
      root: {
        id: id(910),
        type: 'print.document',
        v: 1,
        settings: { typeId: DEAL },
        slots: { header: [], body: [], footer: [] },
      },
    };
  };

  it('adds a field in the tree editor and picks it from the type of the root', async () => {
    const { host, source } = await open([only], page());
    expect(offered(host)).toContain('print.field');
    await setValue(host.querySelector('[data-slot="add-block"] select'), 'print.field');
    if (only === 'print.templates') {
      const slot = selectWith(host.querySelector('[data-slot="add-block"]') as Element, 'body');
      await setValue(slot, 'body');
    }
    await click(host.querySelector('[data-slot="add-block"] > button'));
    const panel = () => host.querySelector('[data-slot="block-panel"]') as HTMLElement;
    const picker = selectWith(panel(), AMOUNT);
    expect(picker).toBeDefined();
    await setValue(picker, AMOUNT);
    await settle(500);
    expect(stored(source).map((n) => n.settings)).toMatchObject([{ fieldId: AMOUNT }]);
  });
});

describe('the visual editor', () => {
  async function visual(features: string[], body: PageBody) {
    const opened = await open(['editor.visual', ...features], body, body.title.en);
    await click(opened.host.querySelector('[data-mode="visual"]'));
    await waitFor(() => opened.host.querySelector('[data-slot="visual-block"]') !== null);
    await settle(100);
    return opened;
  }
  const drawer = (host: HTMLElement) => host.textContent ?? '';

  it('offers, draws and sets an inner block for a company with e-mails alone', async () => {
    const { host, source } = await visual(['print.emails'], emailPage([field]));
    await waitFor(() => line(host).includes('Field: Amount'));
    expect(line(host)).toEqual(['Field: Amount']);
    // The drawer of blocks offers the parts.
    expect(drawer(host)).toContain('Page break');
    await act(async () => {
      host
        .querySelector<HTMLElement>(`[data-slot="visual-block"][data-block-id="${field.id}"]`)
        ?.click();
    });
    await waitFor(() => selectWith(host, FIELD_3) !== undefined);
    await setValue(selectWith(host, FIELD_3), FIELD_3);
    await waitFor(() => line(host).includes('Field: Field 3'));
    expect(line(host)).toEqual(['Field: Field 3']);
    await settle(500);
    expect(stored(source).map((n) => n.settings)).toMatchObject([{ fieldId: FIELD_3 }]);
  });

  it('offers no part outside an e-mail to a company with e-mails alone', async () => {
    const { host } = await visual(['print.emails'], home);
    expect(drawer(host)).not.toContain('Page break');
  });

  it('offers no part without a print feature', async () => {
    const { host } = await visual([], home);
    expect(drawer(host)).not.toContain('Page break');
    view?.unmount();
    const tree = await open([], home, 'Home');
    expect(offered(tree.host).filter((t) => t.startsWith('print.'))).toEqual([]);
  });
});

const FIELD_3 = id(23);

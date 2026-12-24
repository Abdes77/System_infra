// `useRecordOpener` of `AppRuntime`: which page shows a record, and where it opens (the drawer; the
// modal window from inside the drawer), so that the block that opens it stays on screen.
import {
  type BlockDefinition,
  type BlockRegistry,
  useRecordOpener,
  useRecordTypes,
} from '@erp/blocks';
import type { ResolvedConfig, ResolvedRecordType } from '@erp/config';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { recordPageOf } from '../../src/index.ts';
import {
  button,
  click,
  config,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  scopeOf,
  testRegistry,
} from './helpers.tsx';

const DEAL = '0190f200-0000-7000-8000-000000000101';
const TASK = '0190f200-0000-7000-8000-000000000102';
const RECORD = '0190f200-0000-7000-8000-000000000201';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

/** Opens a deal, and holds a count: a new mount of it starts at 0 again. */
function Opener({ name }: { name: string }) {
  const opener = useRecordOpener();
  const types = useRecordTypes();
  const [count, setCount] = useState(0);
  return (
    <div>
      <output data-testid={`href-${name}`}>{String(opener?.hrefOf(DEAL, RECORD))}</output>
      <output data-testid={`types-${name}`}>{types.map((t) => t.id).join(' ')}</output>
      <button
        type="button"
        onClick={() => setCount(count + 1)}
      >{`${name} counted ${count}`}</button>
      <button type="button" onClick={() => opener?.open(DEAL, RECORD)}>{`${name} opens`}</button>
    </div>
  );
}

const openerSettings = z.object({ name: z.string() });
const openerBlock: BlockDefinition<z.infer<typeof openerSettings>> = {
  type: 'opener',
  version: 1,
  feature: 'core',
  settings: openerSettings,
  migrate: (s) => openerSettings.parse(s),
  component: async () => ({ default: ({ settings }) => <Opener name={settings.name} /> }),
};
/** Stands for the `detail` block: shows the scope of the page it is on. */
const detailSettings = z.object({ typeId: z.string(), recordId: z.object({ var: z.string() }) });
const detailBlock: BlockDefinition<z.infer<typeof detailSettings>> = {
  type: 'detail',
  version: 1,
  feature: 'core',
  settings: detailSettings,
  migrate: (s) => detailSettings.parse(s),
  component: async () => ({ default: () => <p data-testid="detail">detail</p> }),
};
function registry(): BlockRegistry {
  const all = testRegistry();
  all.register(openerBlock);
  all.register(detailBlock);
  return all;
}

const detail = (typeId: string, variable = 'page.item') =>
  node('detail', { typeId, recordId: { var: variable } });
/** A page that shows a record of the type, with the scope it was opened with. */
const shows = (id: string, typeId: string) =>
  page(
    id,
    `Page ${id}`,
    node('columns', {}, { slots: { start: [node('scope', {}, { id })], end: [detail(typeId)] } }),
    { params: [{ name: 'item', type: 'id' }] },
  );
const home = page('home', 'Home', node('opener', { name: 'home' }), {
  params: [{ name: 'tab', type: 'text' }],
});
const side = page('side', 'Side', node('opener', { name: 'side' }));

const recordTypes = [
  { id: DEAL, fields: [] },
  { id: TASK, fields: [] },
] as unknown as ResolvedRecordType[];
const cfg = (pages: ResolvedConfig['pages'], linked = pages.map((p) => p.id)): ResolvedConfig => ({
  ...config(
    pages,
    linked.map((id) => nav(`n-${id}`, id, id)),
  ),
  recordTypes,
});

const textOf = (id: string) =>
  document.querySelector(`[data-testid="${id}"]`)?.textContent ?? undefined;
const sheet = () => document.querySelector('[data-slot="sheet-content"]');
const modal = () => document.querySelector('[data-slot="dialog-content"]');

describe('useRecordOpener in the app', () => {
  it('no page shows the type: no address, and opening does nothing', async () => {
    // One page shows another type, one takes the record from a variable, not from the address.
    const variable = page('variable', 'Variable', detail(DEAL, 'vars.item'), {
      params: [{ name: 'item', type: 'id' }],
    });
    app = await mountApp(cfg([home, shows('task', TASK), variable]), '/p/home', {
      registry: registry(),
    });
    expect(textOf('href-home')).toBe('null');
    await click(button('home opens'));
    expect(app.navigate).not.toHaveBeenCalled();
    expect(app.href()).toBe('/p/home');
  });

  it('a page the user cannot open is passed over for the next one that shows the type', async () => {
    const hidden = shows('hidden', DEAL);
    app = await mountApp(cfg([hidden, home], ['home']), '/p/home', { registry: registry() });
    expect(recordPageOf([hidden], DEAL)).toEqual({ pageId: 'hidden', param: 'item' });
    expect(textOf('href-home')).toBe('null');
    await click(button('home opens'));
    expect(app.navigate).not.toHaveBeenCalled();
    await app.unmount();

    const pages = [hidden, home, shows('deal', DEAL), shows('second', DEAL)];
    app = await mountApp(cfg(pages, ['home', 'second', 'deal']), '/p/home', {
      registry: registry(),
    });
    expect(textOf('href-home')).toBe(`/p/deal?item=${RECORD}`);
  });

  it('opens in the drawer and keeps the page', async () => {
    app = await mountApp(cfg([home, side, shows('deal', DEAL)]), '/p/home?tab=one&modal=side', {
      registry: registry(),
    });
    await click(button('home counted 0'));
    await click(button('home opens'));
    // The page's parameters and the window's part of the address stay.
    expect(app.navigate.mock.calls).toEqual([
      [`/p/home?tab=one&modal=side&drawer=deal&drawer.item=${RECORD}`],
    ]);
    expect(sheet()?.getAttribute('data-page-id')).toBe('deal');
    expect(sheet()?.querySelector('[data-testid="detail"]')).not.toBeNull();
    expect(scopeOf('deal').page).toEqual({ item: RECORD });
    expect(modal()?.getAttribute('data-page-id')).toBe('side');
    expect(h1()).toBe('Home');
    expect(button('home counted 1')).toBeDefined();
  });

  it('opens in the drawer from a modal window, which stays', async () => {
    app = await mountApp(cfg([home, side, shows('deal', DEAL)]), '/p/home?modal=side', {
      registry: registry(),
    });
    await click(button('side counted 0'));
    await click(button('side opens'));
    expect(app.href()).toBe(`/p/home?modal=side&drawer=deal&drawer.item=${RECORD}`);
    expect(sheet()?.getAttribute('data-page-id')).toBe('deal');
    expect(button('side counted 1')).toBeDefined();
  });

  it('opens in a window from inside the drawer, whose page stays', async () => {
    app = await mountApp(cfg([home, side, shows('deal', DEAL)]), '/p/home?drawer=side', {
      registry: registry(),
    });
    await click(button('side counted 0'));
    await click(button('side opens'));
    expect(app.navigate.mock.calls).toEqual([
      [`/p/home?drawer=side&modal=deal&modal.item=${RECORD}`],
    ]);
    expect(modal()?.getAttribute('data-page-id')).toBe('deal');
    expect(scopeOf('deal').page).toEqual({ item: RECORD });
    expect(sheet()?.getAttribute('data-page-id')).toBe('side');
    expect(button('side counted 1')).toBeDefined();
  });

  it('works without an open page: the types, the address, and the drawer over what is there', async () => {
    app = await mountApp(cfg([home, shows('deal', DEAL)]), '/chat', {
      registry: registry(),
      children: <Opener name="alone" />,
    });
    expect(textOf('types-alone')).toBe(`${DEAL} ${TASK}`);
    expect(textOf('href-alone')).toBe(`/p/deal?item=${RECORD}`);
    await click(button('alone counted 0'));
    await click(button('alone opens'));
    expect(app.href()).toBe(`/chat?drawer=deal&drawer.item=${RECORD}`);
    expect(sheet()?.getAttribute('data-page-id')).toBe('deal');
    expect(button('alone counted 1')).toBeDefined();
  });
});

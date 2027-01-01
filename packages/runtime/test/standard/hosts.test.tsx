// A drawer and a dialog over a page that ships with the app: the file's are opened by the tree of
// the page, the company's by the app's own hosts. Each is drawn once, whatever is mixed, and only
// the file's are `ours`.
import { afterEach, describe, expect, it } from 'vitest';
import { type MountedApp, mountApp, node, page } from '../render/helpers.tsx';
import {
  catalog,
  company,
  dialogs,
  drawers,
  listOf,
  mountPage,
  pressEscape,
  says,
  things,
} from './support.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const HERE = '/settings/things';
const pageIds = (layers: HTMLElement[]) => layers.map((el) => el.getAttribute('data-page-id'));
const search = (drawer?: string, modal?: string) =>
  `?${new URLSearchParams({ ...(drawer ? { drawer } : {}), ...(modal ? { modal } : {}) })}`;

describe('a drawer and a dialog over a page that ships with the app', () => {
  for (const [drawerOf, modalOf] of [
    ['file', 'file'],
    ['file', 'company'],
    ['company', 'file'],
    ['company', 'company'],
  ] as const) {
    it(`the drawer of the ${drawerOf}, the dialog of the ${modalOf}: each once, and who is ours`, async () => {
      const { file, ids } = things();
      const { pages } = listOf(file);
      const [drawer, drawerSays] = drawerOf === 'file' ? [ids.side, 'side'] : ['c-side', 'c-side'];
      const [modal, modalSays] = modalOf === 'file' ? [ids.ask, 'ask'] : ['c-ask', 'c-ask'];
      const ours = (of: 'file' | 'company') => (of === 'file' ? [true] : [undefined]);
      const check = () => {
        expect(pageIds(drawers())).toEqual([drawer]);
        expect(pageIds(dialogs())).toEqual([modal]);
        expect(says('page').map((s) => s.ours)).toEqual([true]);
        expect(says(drawerSays).map((s) => s.ours)).toEqual(ours(drawerOf));
        expect(says(modalSays).map((s) => s.ours)).toEqual(ours(modalOf));
      };
      // Opened from a cold address, and one after the other in both orders.
      for (const steps of [
        [search(drawer, modal)],
        ['', search(drawer), search(drawer, modal)],
        ['', search(undefined, modal), search(drawer, modal)],
      ]) {
        const [start = '', ...further] = steps;
        app = await mountPage(await catalog(), HERE + start, { pages });
        for (const step of further) await app.go(HERE + step);
        check();
        // Escape closes the dialog first, whichever lies on top, then the drawer.
        await pressEscape();
        expect(app.href()).toBe(HERE + search(drawer));
        expect(pageIds(drawers())).toEqual([drawer]);
        expect(dialogs()).toEqual([]);
        await pressEscape();
        expect(app.href()).toBe(HERE);
        expect(drawers()).toEqual([]);
        await app.unmount();
        app = undefined;
      }
    });
  }

  it("a page of the company with the id of a drawer of the file: the company's, once, and not ours", async () => {
    const { file, ids } = things();
    const own = company([page(ids.side, 'Taken', node('says', { name: 'taken' }))]);
    app = await mountPage(
      await catalog(),
      HERE + search(ids.side),
      { pages: listOf(file).pages },
      { config: own },
    );
    expect(pageIds(drawers())).toEqual([ids.side]);
    expect(says('side')).toEqual([]);
    expect(says('taken').map((s) => s.ours)).toEqual([undefined]);
  });

  it('a page of the company nobody can open with that id does not stand in the way', async () => {
    const { file, ids } = things();
    const cfg = company();
    cfg.pages.unshift(page(ids.side, 'Closed', node('says', { name: 'closed' })));
    app = await mountPage(
      await catalog(),
      HERE + search(ids.side),
      { pages: listOf(file).pages },
      { config: cfg },
    );
    expect(says('closed')).toEqual([]);
    expect(says('side').map((s) => s.ours)).toEqual([true]);
  });

  it('the pages of the file open nowhere else', async () => {
    const { file, ids } = things();
    const words = await catalog();
    app = await mountPage(words, HERE, { pages: listOf(file).pages });
    await app.unmount();
    app = await mountApp(company(), `/p/${ids.page}?drawer=${ids.side}`);
    expect(document.querySelector('[data-slot="page-not-found"]')).not.toBeNull();
    expect(drawers()).toEqual([]);
  });

  it('an id of nobody opens nothing', async () => {
    const { file } = things();
    app = await mountPage(await catalog(), HERE + search('nobody', 'nobody'), {
      pages: listOf(file).pages,
    });
    expect([...drawers(), ...dialogs()]).toEqual([]);
  });
});

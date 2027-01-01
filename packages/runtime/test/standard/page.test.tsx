// A page that ships with the app (design part 60, 4.7), drawn from a made-up file: its texts, its
// parameters, its drawer, a link to a record of the company, the key of the general blocks, what is
// asked for, and what its route loads before it is drawn.
import { type BlockDefinition, createRegistry } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endOwnWork } from '../../src/data/cache.ts';
import {
  AnswerScreen,
  createRuntimeQueryClient,
  openablePages,
  type RuntimeApi,
} from '../../src/index.ts';
import { loadStandardPage } from '../../src/standard/index.ts';
import { deferred, fakeApi, meOf } from '../data/helpers.tsx';
import {
  button,
  click,
  h1,
  type MountedApp,
  node,
  page,
  scopeOf,
  settle,
} from '../render/helpers.tsx';
import {
  accessProblems,
  all,
  at,
  block,
  catalog,
  company,
  DEAL,
  dialogs,
  drawers,
  listOf,
  mountPage,
  pressEscape,
  quiet,
  RECORD,
  registry,
  says,
  things,
} from './support.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
});

const HERE = '/settings/things';
const withFeatures = (...features: string[]) => {
  const fake = fakeApi([]);
  fake.me.mockImplementation(async () => ({ ...meOf(), features: ['core', ...features] }));
  return fake;
};

describe('a page that ships with the app', () => {
  it('is drawn in the language on screen, and anew when that changes', async () => {
    const words = await catalog();
    const { file, ids } = things();
    const { pages, state } = listOf(file);
    app = await mountPage(words, HERE, { pages });
    expect(h1()).toBe('Things');
    expect(at(`words-${ids.intro}`)).toBe('All your things');
    await click(button('Mark'));
    await act(async () => {
      await words.i18n.changeLanguage('de');
    });
    await settle();
    expect(h1()).toBe('Dinge');
    expect(at(`words-${ids.intro}`)).toBe('Alle deine Dinge');
    // What was done on the page stays.
    expect(scopeOf(ids.scope).vars).toEqual({ open: true });
    expect(all('h1')).toHaveLength(1);
    expect(state.loads).toBe(1);
  });

  it('a language the catalog lacks: the English texts', async () => {
    const words = await catalog('de', ['de']);
    app = await mountPage(words, HERE, { pages: listOf(things().file).pages });
    expect(h1()).toBe('Things');
  });

  it('takes a parameter of the route before the query, and the others from the query', async () => {
    const { file, ids } = things();
    const { pages } = listOf(file);
    const href = `${HERE}?module=assistant&tab=two`;
    app = await mountPage(await catalog(), href, { pages, params: { module: 'shell' } });
    expect(scopeOf(ids.scope).page).toEqual({ module: 'shell', tab: 'two' });
    await app.unmount();
    // The route knows the name and has no value: still not the query's.
    app = await mountPage(await catalog(), href, { pages, params: { module: undefined } });
    expect(scopeOf(ids.scope).page).toEqual({ module: null, tab: 'two' });
  });

  it('opens its drawer over the address, closes it and gives the focus back', async () => {
    const { file, ids } = things();
    app = await mountPage(await catalog(), `${HERE}?tab=two`, { pages: listOf(file).pages });
    const opener = button('Show one');
    await act(async () => opener?.focus());
    await click(opener);
    expect(app.href()).toBe(`${HERE}?tab=two&drawer=${ids.side}&drawer.item=a`);
    expect(drawers().map((el) => el.getAttribute('data-page-id'))).toEqual([ids.side]);
    expect(drawers()[0]?.querySelector('h2')?.textContent).toBe('One thing');
    expect(drawers()[0]?.contains(document.activeElement)).toBe(true);
    await pressEscape();
    expect(app.href()).toBe(`${HERE}?tab=two`);
    expect(drawers()).toEqual([]);
    expect(document.activeElement).toBe(opener);
  });

  it('opens a dialog from its drawer, and the focus goes back step by step', async () => {
    const { file, ids } = things();
    app = await mountPage(await catalog(), HERE, { pages: listOf(file).pages });
    const opener = button('Show one');
    await act(async () => opener?.focus());
    await click(opener);
    const inside = button('Ask');
    await act(async () => inside?.focus());
    await click(inside);
    expect(dialogs().map((el) => el.getAttribute('data-page-id'))).toEqual([ids.ask]);
    await pressEscape();
    expect(dialogs()).toEqual([]);
    expect(document.activeElement).toBe(inside);
    await pressEscape();
    expect(document.activeElement).toBe(opener);
  });

  it("gives the focus back to the page when a drawer of the company took the place of the file's", async () => {
    const { file, ids } = things();
    const [, , ask] = file.pages;
    if (!ask) throw new Error('no dialog');
    ask.root = block('stack', { testId: 'ask' }, { children: [block('opener')] });
    app = await mountPage(await catalog(), HERE, { pages: listOf(file).pages });
    const opener = button('Show one');
    await act(async () => opener?.focus());
    await click(opener);
    await act(async () => button('Ask')?.focus());
    await click(button('Ask'));
    // A link to a record in a dialog opens in the drawer, where the file's own stands.
    const link = [...(dialogs()[0]?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'Open the deal',
    );
    await act(async () => link?.focus());
    await click(link);
    await quiet();
    expect(drawers().map((el) => el.getAttribute('data-page-id'))).toEqual(['deal']);
    expect(dialogs().map((el) => el.getAttribute('data-page-id'))).toEqual([ids.ask]);
    await pressEscape();
    expect(dialogs()).toEqual([]);
    expect(drawers()[0]?.contains(document.activeElement)).toBe(true);
    await pressEscape();
    expect(app.href()).toBe(HERE);
    expect(document.activeElement).toBe(opener);
  });

  it("a link to a record opens the company's page of its type", async () => {
    app = await mountPage(await catalog(), HERE, { pages: listOf(things().file).pages });
    await click(button('Open the deal'));
    expect(app.href()).toBe(`${HERE}?drawer=deal&drawer.item=${RECORD}`);
    expect(drawers().map((el) => el.getAttribute('data-page-id'))).toEqual(['deal']);
    expect(all('[data-testid="detail"]')).toHaveLength(1);
  });

  it('draws the general blocks with and without `blocks.general`, every other by its own key', async () => {
    for (const has of [[], ['blocks.general']]) {
      const { api, me, list } = withFeatures(...has);
      const { file, ids } = things();
      const own = company([page('own', 'Own', node('general', { name: 'own' }))]);
      app = await mountPage(
        await catalog(),
        `${HERE}?drawer=${ids.side}&modal=own`,
        { pages: listOf(file).pages },
        { api, config: own },
      );
      expect(at('general-page')).toBe('page');
      expect(at('general-side')).toBe('side');
      expect(at('general-sold')).toBeNull();
      expect(says('page')[0]?.features).toEqual(['core', 'blocks.general']);
      // A page of the company needs the key, also over a page of ours.
      expect(at('general-own')).toBe(has.length ? 'own' : null);
      // No request names a feature.
      expect(JSON.stringify([...me.mock.calls, ...list.mock.calls])).not.toContain('general');
      await app.unmount();
    }
    app = undefined;
  });

  it('is ours; a screen of the assistant on it is not', async () => {
    const text: BlockDefinition<object> = {
      ...(registry().get('says') as BlockDefinition<object>),
      type: 'text',
    };
    const screen: BlockDefinition<object> = {
      ...text,
      type: 'screen',
      component: async () => ({
        default: () => (
          <AnswerScreen
            screen={
              {
                title: 'Made',
                root: { id: 'r', type: 'text', v: 1, settings: { name: 'made' } },
              } as never
            }
          />
        ),
      }),
    };
    const mixed = createRegistry();
    for (const def of [text, screen, registry().get('says'), registry().get('stack')])
      if (def) mixed.register(def as never);
    const { file } = things();
    const [first] = file.pages;
    if (!first) throw new Error('no page');
    first.root = block(
      'stack',
      { testId: 'page' },
      {
        children: [block('says', { name: 'page' }), block('screen', { name: 'screen' })],
      },
    );
    app = await mountPage(
      await catalog(),
      HERE,
      { pages: listOf(file).pages },
      { registry: mixed },
    );
    await settle();
    expect(says('page')).toMatchObject([{ ours: true }]);
    expect(says('made')).toHaveLength(1);
    expect(says('made')[0]).not.toHaveProperty('ours');
  });
});

describe('what stands around it', () => {
  it('the way back and its neighbours, above the page, without loading the app again', async () => {
    app = await mountPage(await catalog(), HERE, {
      pages: listOf(things().file).pages,
      back: { label: 'All things', href: '/settings' },
      links: {
        label: 'Plan pages',
        items: [
          { label: 'Billing', href: '/billing' },
          { label: 'Usage', href: '/settings/usage' },
        ],
      },
    });
    const links = all('a[href]');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['All things', '/settings'],
      ['Billing', '/billing'],
      ['Usage', '/settings/usage'],
    ]);
    for (const link of links) expect(link.className).toContain('max-md:min-h-11');
    const row = document.querySelector('nav[aria-label="Plan pages"]');
    const title = document.querySelector('h1') as HTMLElement;
    expect(row?.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(accessProblems(app.host)).toEqual([]);
    await click(links[1]);
    expect(app.navigate.mock.calls).toEqual([['/billing']]);
  });

  it('nothing when there is neither', async () => {
    const links = { label: 'Plan pages', items: [] };
    app = await mountPage(await catalog(), HERE, { pages: listOf(things().file).pages, links });
    expect(all('nav')).toEqual([]);
    expect(all('a[href]')).toEqual([]);
  });
});

describe('what it asks for', () => {
  it('one file of its own; what two pages share is loaded once a session', async () => {
    const words = await catalog();
    const started = words.asked.length;
    const first = listOf(things('first').file, 'first');
    const second = listOf(things('second').file, 'second');
    const pages = { ...first.pages, ...second.pages };
    const blocks = registry();
    const chunks: string[] = [];
    for (const type of ['words', 'says', 'general', 'opener']) {
      const def = blocks.get(type);
      if (!def) throw new Error(type);
      const { component } = def;
      def.component = () => {
        chunks.push(type);
        return component();
      };
    }
    const open = async (name: string) => {
      app = await mountPage(words, HERE, { pages, name }, { registry: blocks });
      expect(h1()).toBe('Things');
      await app.unmount();
      app = undefined;
    };
    await open('first');
    expect([first.state.loads, second.state.loads]).toEqual([1, 0]);
    expect(chunks.toSorted()).toEqual(['general', 'opener', 'says', 'words']);
    await open('second');
    expect([first.state.loads, second.state.loads]).toEqual([1, 1]);
    await open('first');
    expect([first.state.loads, second.state.loads]).toEqual([1, 1]);
    expect(chunks).toHaveLength(4);
    // The language is one file, which the start of the app has read.
    expect(words.asked).toHaveLength(started);
  });
});

describe('loadStandardPage', () => {
  const source = (api: RuntimeApi, blocks = registry()) => {
    const config = company();
    return { config, registry: blocks, api, openable: openablePages(config) };
  };

  it('loads the file, the code and what the blocks read first: the page is drawn at once', async () => {
    const words = await catalog();
    const { file } = things();
    const { pages, state } = listOf(file);
    const { api, list } = withFeatures();
    const client = createRuntimeQueryClient({ owner: meOf() });
    const me = meOf();
    await loadStandardPage(pages, 'things', { source: source(api), client, me });
    expect(state.loads).toBe(1);
    // That of the general block, without its key; not that of the one sold apart.
    expect(list.mock.calls.map(([input]) => input.typeId)).toEqual([DEAL]);

    const seen: boolean[] = [];
    const watch = new MutationObserver(() => {
      seen.push(at('pending') !== null);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    app = await mountPage(words, HERE, { pages }, { api, queryClient: client });
    watch.disconnect();
    expect(h1()).toBe('Things');
    expect(seen).not.toContain(true);
    expect(state.loads).toBe(1);
  });

  it('reads by the parameters of the route before the query', async () => {
    await catalog();
    const blocks = registry();
    const general = blocks.get('general');
    if (!general) throw new Error('no general block');
    const pagesRead: unknown[] = [];
    general.data = (_settings, scope) => {
      pagesRead.push(scope.page);
      return [];
    };
    await loadStandardPage(listOf(things().file).pages, 'things', {
      source: source(withFeatures().api, blocks),
      client: createRuntimeQueryClient({ owner: meOf() }),
      me: meOf(),
      params: { module: 'shell' },
      query: new URLSearchParams('module=assistant&tab=two'),
    });
    expect(pagesRead).toEqual([{ module: 'shell', tab: 'two' }]);
  });

  it('reads nothing once the session ended while the file was on its way', async () => {
    await catalog();
    const { file } = things();
    const coming = deferred<{ default: unknown }>();
    const { api, list } = withFeatures();
    const loading = loadStandardPage({ things: () => coming.promise }, 'things', {
      source: source(api),
      client: createRuntimeQueryClient({ owner: meOf() }),
      me: meOf(),
    });
    endOwnWork();
    coming.resolve({ default: file });
    await loading;
    expect(list).not.toHaveBeenCalled();
  });

  it('never rejects, and the next visit tries again', async () => {
    await catalog();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { pages, state } = listOf(things().file);
    state.error = new Error('offline');
    await loadStandardPage(pages, 'things');
    expect(warn).toHaveBeenCalledTimes(1);
    state.error = null;
    await loadStandardPage(pages, 'things');
    expect(state.loads).toBe(2);
    await quiet();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

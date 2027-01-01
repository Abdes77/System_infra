// A page that ships with the app while it loads, and when it cannot be opened: never a blank page,
// and "Try again" opens it once what was wrong is gone.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { deferred } from '../data/helpers.tsx';
import { button, click, h1, type MountedApp, settle } from '../render/helpers.tsx';
import {
  accessProblems,
  all,
  at,
  block,
  catalog,
  listOf,
  mountPage,
  quiet,
  type TestCatalog,
  type ThingsFile,
  things,
} from './support.tsx';

// The code of the periods of a report page can fail to come.
const periods = vi.hoisted(() => ({ gone: false }));
vi.mock('../../src/render/periods.ts', async (original) => {
  const real = await original<typeof import('../../src/render/periods.ts')>();
  return {
    ...real,
    loadPeriods: () => (periods.gone ? Promise.reject(new Error('chunk')) : real.loadPeriods()),
  };
});

let app: MountedApp | undefined;
let warn: MockInstance;
beforeEach(() => {
  periods.gone = false;
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
});

const HERE = '/settings/things';
const FAILED = 'This page could not be opened';
const alert = () => document.querySelector('[role="alert"]');

/** The page says that it could not be opened, and only that; its surroundings stay. */
function expectFailed() {
  expect(alert()?.querySelector('h1')?.textContent).toBe(FAILED);
  expect(all('h1')).toHaveLength(1);
  expect(all('[data-slot="page"]')).toEqual([]);
  expect(button('Try again')).toBeDefined();
}

describe('while it loads', () => {
  it('the pending view of the route, until the title is known', async () => {
    const coming = deferred<{ default: unknown }>();
    app = await mountPage(await catalog(), HERE, { pages: { things: () => coming.promise } });
    expect(at('pending')).toBe('the route waits');
    await act(async () => coming.resolve({ default: things().file }));
    await settle();
    expect(at('pending')).toBeNull();
    expect(h1()).toBe('Things');
  });

  it('its title once that is known, while other texts are on their way', async () => {
    const words = await catalog();
    const { file } = things();
    // The title is in a part of the catalog that is there from the start.
    (file.pages[0] as { title: unknown }).title = { key: 'common:close' };
    const coming = deferred<void>();
    const reload = words.i18n.reloadResources.bind(words.i18n);
    vi.spyOn(words.i18n, 'reloadResources').mockImplementation((async (
      ...args: Parameters<typeof reload>
    ) => {
      await coming.promise;
      await reload(...args);
    }) as typeof reload);
    app = await mountPage(words, HERE, { pages: listOf(file).pages });
    expect(h1()).toBe('Close');
    expect(document.querySelector('[data-slot="standard-page-loading"]')?.textContent).toContain(
      'Loading…',
    );
    await act(async () => coming.resolve());
    await settle();
    expect(h1()).toBe('Close');
    expect(all('[data-slot="page"]')).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('when it cannot be opened', () => {
  /** Breaks something, opens the page, mends it and tries again. */
  async function tried(
    break_: (state: ReturnType<typeof listOf>['state'], words: TestCatalog) => () => void,
    words?: TestCatalog,
  ) {
    const used = words ?? (await catalog());
    const { pages, state } = listOf(things().file);
    const mend = break_(state, used);
    const back = { label: 'All things', href: '/settings' };
    app = await mountPage(used, HERE, { pages, back });
    expectFailed();
    expect(all('a[href="/settings"]')).toHaveLength(1);
    expect(accessProblems(app.host)).toEqual([]);
    expect(warn).toHaveBeenCalledWith('the page "things" could not be opened', expect.any(Error));
    // Not mended yet: it says the same, and the button keeps the focus.
    await act(async () => button('Try again')?.focus());
    await click(button('Try again'));
    expectFailed();
    expect(document.activeElement).toBe(button('Try again'));
    mend();
    await click(button('Try again'));
    expect(alert()).toBeNull();
    expect(h1()).toBe('Things');
    await quiet();
    expect(document.activeElement).toBe(document.querySelector('h1'));
  }

  it('its file does not come', () =>
    tried((state) => {
      state.error = new TypeError('Failed to fetch dynamically imported module');
      return () => {
        state.error = null;
      };
    }));

  it('the catalog with its texts does not come', async () => {
    const words = await catalog();
    // The start of the app read the language; the part this page names was not there.
    words.i18n.removeResourceBundle('en', 'thing');
    const loads = (['reloadResources', 'loadNamespaces'] as const).map((how) =>
      vi.spyOn(words.i18n, how).mockResolvedValue(undefined),
    );
    await tried(
      () => () => {
        for (const load of loads) load.mockRestore();
      },
      words,
    );
  });

  it('a part of the catalog that failed once is asked for again', async () => {
    const words = await catalog();
    words.state.gone = ['de'];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // A language whose file was never read.
    await act(async () => {
      await words.i18n.changeLanguage('de');
    });
    words.state.gone = [];
    const asked = words.asked.length;
    app = await mountPage(words, HERE, { pages: listOf(things().file).pages });
    expect(words.asked.length).toBe(asked + 1);
    expect(h1()).toBe('Dinge');
  });

  it('the code it cannot start without does not come', () =>
    tried((state) => {
      periods.gone = true;
      const file = structuredClone(state.file) as ThingsFile;
      const first = file.pages[0];
      if (!first) throw new Error('no page');
      first.root = block(
        'stack',
        { testId: 'page' },
        {
          children: [block('report.params', { periods: [] })],
        },
      );
      state.file = file;
      return () => {
        periods.gone = false;
      };
    }));

  type Broken = ThingsFile & Record<string, unknown>;
  const first = (file: Broken) => file.pages[0] as unknown as Record<string, unknown>;
  const spoiled: Record<string, (file: Broken) => void> = {
    'a text nobody wrote': (file) => {
      first(file).title = { key: 'thing:nowhere' };
    },
    'a title that is no text': (file) => {
      first(file).title = 'Things';
    },
    'the name of another file': (file) => {
      file.name = 'others';
    },
    'no page': (file) => {
      file.pages = [];
    },
    'a page without a tree': (file) => {
      delete first(file).root;
    },
    'an id that is none': (file) => {
      first(file).id = 'things';
    },
    'an id twice': (file) => {
      first(file).id = file.pages[1]?.id;
    },
    'a page that calls itself ours': (file) => {
      first(file).ours = true;
    },
    'a file that calls itself ours': (file) => {
      file.ours = true;
    },
    'a page for some roles': (file) => {
      first(file).roles = [first(file).id];
    },
    'a block for some roles': (file) => {
      (first(file).root as Record<string, unknown>).roles = [first(file).id];
    },
  };
  for (const [what, spoil] of Object.entries(spoiled)) {
    it(`the check refuses it: ${what}`, () =>
      tried((state) => {
        const good = state.file;
        const bad = structuredClone(good) as Broken;
        spoil(bad);
        state.file = bad;
        return () => {
          state.file = good;
        };
      }));
  }

  it('a file that is nothing at all', () =>
    tried((state) => {
      const good = state.file;
      state.file = undefined;
      return () => {
        state.file = good;
      };
    }));

  for (const name of ['nowhere', 'constructor', 'Things', '__proto__']) {
    it(`no page has the name ${name}: it says so, with a warning that names it`, async () => {
      const { pages, state } = listOf(things().file);
      app = await mountPage(await catalog(), HERE, { pages, name });
      expectFailed();
      expect(state.loads).toBe(0);
      expect(String(warn.mock.calls[0]?.[1])).toContain(`"${name}"`);
      await click(button('Try again'));
      expectFailed();
    });
  }

  it('a page that is not in the list yet opens once it is', async () => {
    const { pages } = listOf(things().file);
    const list: Record<string, () => Promise<{ default: unknown }>> = {};
    app = await mountPage(await catalog(), HERE, { pages: list });
    expectFailed();
    Object.assign(list, pages);
    await click(button('Try again'));
    expect(h1()).toBe('Things');
  });

  it('two presses load once', async () => {
    const { pages, state } = listOf(things().file);
    state.error = new Error('offline');
    app = await mountPage(await catalog(), HERE, { pages });
    state.error = null;
    await act(async () => {
      button('Try again')?.click();
      button('Try again')?.click();
    });
    await settle();
    expect(state.loads).toBe(2);
    expect(h1()).toBe('Things');
  });
});

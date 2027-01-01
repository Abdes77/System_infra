// The code that lays a user's own order is a chunk of its own (TUP1S07): the start of who has none
// does not ask for it, a start with a layer waits for it, and without it the role's app is drawn.
// Every case loads the runtime afresh, so that the code is not there yet.
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PersonalLayer } from '../../src/index.ts';
import { deferred } from '../data/helpers.tsx';
import { config, type MountedApp, nav, node, page, settle } from '../render/helpers.tsx';

let app: MountedApp | undefined;

describe('the code that lays a layer, loaded only for who has one', () => {
  const home = page(
    'home',
    'Home',
    node(
      'stack',
      { testId: 'home' },
      { id: 'root', children: ['a', 'b', 'c'].map((id) => node('text', { text: id }, { id })) },
    ),
  );
  const cfg = config([home], [nav('i', 'Home', 'home')]);
  const mine: PersonalLayer = {
    layouts: { home: { 'root/children': { order: ['c', 'a'], hidden: ['b'] } } },
    fields: [],
    pages: [],
  };
  const texts = () =>
    [...document.querySelectorAll('[data-testid="home"] > p')].map((p) => p.textContent);
  /** The app of modules loaded afresh, whose code of the layer is what `code` gives. */
  const freshApp = async (
    code: () => unknown,
    personal?: PersonalLayer,
    before?: () => Promise<void>,
  ) => {
    vi.resetModules();
    const asked = vi.fn(code);
    vi.doMock('../../src/personal/laying.ts', async () => (await asked()) as object);
    const { mountApp: mountFresh } = await import('../render/helpers.tsx');
    await before?.();
    app = await mountFresh(cfg, '/p/home', personal ? { personal } : {});
    return asked;
  };
  afterEach(async () => {
    await app?.unmount();
    app = undefined;
    vi.doUnmock('../../src/personal/laying.ts');
    vi.resetModules();
  });
  const real = () => import('@erp/config');

  it('code 1: a start with a layer waits for it, and never shows the role’s order', async () => {
    const gate = deferred<undefined>();
    await freshApp(async () => {
      await gate.promise;
      return real();
    }, mine);
    expect(app?.host.textContent).toBe('loading');
    const seen = new Set<string>();
    const watch = new MutationObserver(() => seen.add(texts().join()));
    watch.observe(document.body, { childList: true, subtree: true });
    await act(async () => gate.resolve(undefined));
    await vi.waitFor(async () => {
      await settle();
      expect(texts()).toEqual(['c', 'a']);
    });
    watch.disconnect();
    expect([...seen].filter((was) => was !== '')).toEqual(['c,a']);
  });

  it('code 2: when it cannot be loaded the role’s app is drawn, and the next page tries again', async () => {
    await freshApp(() => {
      throw new Error('the chunk is gone');
    }, mine);
    await vi.waitFor(async () => {
      await settle();
      expect(texts()).toEqual(['a', 'b', 'c']);
    });
    // The network is back: the loader of the next page asks for it, and the app is drawn with it.
    vi.doMock('../../src/personal/laying.ts', real);
    const { loadPersonalCode } = await import('../../src/index.ts');
    await loadPersonalCode();
    await app?.go('/p/home?again=1');
    expect(texts()).toEqual(['c', 'a']);
  });

  it('code 3: without a layer it is not asked for; one that comes later leaves the app on screen', async () => {
    const gate = deferred<undefined>();
    const asked = await freshApp(async () => {
      await gate.promise;
      return real();
    });
    const role = ['a', 'b', 'c'];
    expect(texts()).toEqual(role);
    expect(asked).not.toHaveBeenCalled();
    await app?.arrange(mine);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual(role);
    await act(async () => gate.resolve(undefined));
    await vi.waitFor(async () => {
      await settle();
      expect(texts()).toEqual(['c', 'a']);
    });
  });

  it('code 4: a start with own pages alone waits as well: they stand in the menu', async () => {
    const gate = deferred<undefined>();
    const own = { id: 'mine', title: 'My week', position: 1 };
    const asked = await freshApp(
      async () => {
        await gate.promise;
        return real();
      },
      { layouts: {}, fields: [], pages: [own] },
    );
    expect(asked).toHaveBeenCalledTimes(1);
    expect(app?.host.textContent).toBe('loading');
    await act(async () => gate.resolve(undefined));
    await vi.waitFor(async () => {
      await settle();
      expect(texts()).toEqual(['a', 'b', 'c']);
    });
  });

  it('code 5: a start waits once in all, and what comes after that is drawn when it is there', async () => {
    const gate = deferred<undefined>();
    const asked = await freshApp(
      async () => {
        await gate.promise;
        return real();
      },
      mine,
      // The loader of the page has waited its time before the shell is there.
      async () => {
        const { loadPersonalCode } = await import('../../src/index.ts');
        vi.useFakeTimers();
        try {
          let over = false;
          const loader = loadPersonalCode().then(() => {
            over = true;
          });
          await vi.advanceTimersByTimeAsync(2900);
          expect(over).toBe(false);
          await vi.advanceTimersByTimeAsync(100);
          await loader;
        } finally {
          vi.useRealTimers();
        }
      },
    );
    expect(texts()).toEqual(['a', 'b', 'c']);
    // Nothing else draws the app again.
    await act(async () => gate.resolve(undefined));
    await vi.waitFor(async () => {
      await settle();
      expect(texts()).toEqual(['c', 'a']);
    });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('code 6: a start with own fields alone waits as well: they stand in the forms of its pages', async () => {
    const gate = deferred<undefined>();
    const field = { id: 'own', typeId: 'type' } as PersonalLayer['fields'][number];
    await freshApp(
      async () => {
        await gate.promise;
        return real();
      },
      { layouts: {}, fields: [field], pages: [] },
    );
    expect(app?.host.textContent).toBe('loading');
    await act(async () => gate.resolve(undefined));
    await vi.waitFor(async () => {
      await settle();
      expect(texts()).toEqual(['a', 'b', 'c']);
    });
  });
});

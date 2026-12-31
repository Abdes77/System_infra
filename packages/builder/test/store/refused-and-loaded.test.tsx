// What is typed or pressed around a refusal and a load of the draft. Whatever the moment: a change
// that stands on what the draft held before never goes over what somebody else wrote since, and a
// change that goes is said to be gone, whatever succeeds after it.
import type { DraftOp, PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
  type DraftStore,
  useDraftStore,
} from '../../src';
import { toPuck } from '../../src/puck/convert.ts';
import { saveVisual } from '../../src/puck/save.ts';
import { click, i18n, type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID, registry } from '../puck/session.tsx';

const OTHER_ID = '0190f200-0000-7000-8000-0000000000d1';
const page = (title: string, block: string): PageBody => ({
  title: { en: title },
  params: [],
  vars: [],
  root: { id: block, type: 'text', v: 1, settings: { text: { en: 'Hello' } } },
});
const FIRST = page('Hello', '0190f200-0000-7000-8000-0000000000c1');
const SECOND = page('Other', '0190f200-0000-7000-8000-0000000000c2');
const titled = (en: string) => (b: PageBody) => ({ ...b, title: { en } });
const MOVED = String(i18n.t('builder:draftMoved'));

function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
  out.store = useDraftStore(source);
  return null;
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

type Call = 'load' | 'apply' | 'publish' | 'discard' | 'isCurrent';

async function opened() {
  const source = memorySource(FIRST, [
    { id: OTHER_ID, kind: 'page', key: 'other', rev: 1, body: SECOND },
  ]);
  const out: { store?: DraftStore } = {};
  view = mount();
  await view.render(<Probe source={source} out={out} />);
  const plain = { ...source };
  const write = async (id: string, body: PageBody) =>
    plain.apply((await plain.load()) as DraftState, [{ op: 'update', id, body }]);
  return {
    source,
    store: () => out.store as DraftStore,
    /** Somebody else changes the title of a page. */
    theirs: (id = PAGE_ID, title = 'Theirs') =>
      write(id, titled(title)(id === PAGE_ID ? FIRST : SECOND)),
    /** Holds the next call: `asked` once it is made, answered by `answer`. */
    hold(call: Call) {
      let answer = () => {};
      const free = new Promise<void>((done) => {
        answer = done;
      });
      const from = source as unknown as Record<Call, (...args: unknown[]) => Promise<unknown>>;
      const next = from[call];
      const asked = new Promise<void>((made) => {
        from[call] = async (...args) => {
          from[call] = next;
          made();
          await free;
          return next(...args);
        };
      });
      return { asked, answer };
    },
    async stored(id: string) {
      const { objects } = (await plain.load()).doc;
      const own = objects.find((o) => o.id === id) as { body?: PageBody } | undefined;
      return own?.body?.title.en;
    },
  };
}

const shownTitle = (store: DraftStore, id: string) =>
  store.pages.find((p) => p.id === id)?.body.title.en;
const rename = (id: string, title: string): DraftOp => ({
  op: 'update',
  id,
  body: titled(title)(id === PAGE_ID ? FIRST : SECOND),
});
const later = { delayMs: 60_000 };

describe('draft store: a refusal stays said', () => {
  it('when an edit typed during the load is saved in the same turn', async () => {
    const { source, store, theirs, hold, stored } = await opened();
    await theirs();
    const load = hold('load');
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'));
      const saved = store().flush();
      await load.asked;
      store().editPage(OTHER_ID, titled('Kept'), later);
      load.answer();
      await saved;
    });
    expect(await stored(OTHER_ID)).toBe('Kept');
    expect(await stored(PAGE_ID)).toBe('Theirs');
    // "Mine" is gone: the save of the other page must not take the word of it away.
    expect(store().error).toBe('stale rev');
    // The next save after it does, as before.
    await act(async () => {
      store().editPage(OTHER_ID, titled('Again'), later);
      await store().flush();
    });
    expect(store().error).toBeNull();
    expect(source.calls).toHaveLength(3);
  });

  it('when a change of another object was to go after the refused page', async () => {
    const { source, store, theirs } = await opened();
    await theirs();
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      expect(await store().applyOps([rename(OTHER_ID, 'Sent')])).toBe(false);
    });
    expect(store().error).toBe('stale rev');
    expect(source.calls).toHaveLength(1);
    // The person looks at the new draft and presses again.
    await act(async () => {
      expect(await store().applyOps([rename(OTHER_ID, 'Sent')])).toBe(true);
    });
    expect(store().error).toBeNull();
  });

  it('when the draft could not be loaded after it either', async () => {
    const { source, store } = await opened();
    const { apply, load } = source;
    source.apply = async () => {
      source.apply = apply;
      throw new Error('refused');
    };
    source.load = async () => {
      source.load = load;
      throw new Error('offline');
    };
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      expect(await store().applyOps([rename(OTHER_ID, 'Sent')])).toBe(false);
    });
    expect(store().error).toBe('refused');
    expect(source.calls).toEqual([]);
  });

  it('and nothing is published that the person has not seen', async () => {
    const { source, store, theirs } = await opened();
    await theirs();
    let published = 0;
    source.publish = async () => {
      published += 1;
    };
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      expect(await store().publish()).toBe(false);
    });
    expect(published).toBe(0);
    expect(store().error).toBe('stale rev');
    await act(async () => {
      expect(await store().publish()).toBe(true);
    });
    expect(published).toBe(1);
    expect(store().error).toBeNull();
  });

  it('when a save is refused while the draft is published', async () => {
    const { source, store, theirs, hold } = await opened();
    source.publish = async () => {
      await theirs();
    };
    const publish = hold('publish');
    await act(async () => {
      const published = store().publish();
      await publish.asked;
      await theirs(PAGE_ID, 'Theirs first');
      store().editPage(PAGE_ID, titled('Mine'), later);
      await store().flush();
      publish.answer();
      expect(await published).toBe(true);
    });
    expect(shownTitle(store(), PAGE_ID)).toBe('Theirs');
    expect(store().error).toBe('stale rev');
  });

  // What is saved while the server judges a publish was asked for before the refusal is said.
  it.each([
    [
      'a page is saved',
      (store: DraftStore) => {
        store.editPage(PAGE_ID, titled('Mine'), later);
        return store.flush();
      },
    ],
    ['a role is changed', (store: DraftStore) => store.applyOps([rename(PAGE_ID, 'Mine')])],
  ])('when %s while a publish is refused', async (_what, save) => {
    const { source, store, hold, stored } = await opened();
    const issue = { path: `objects.${OTHER_ID}`, code: 'exceeds_own_rights' };
    source.publish = async () => {
      throw Object.assign(new Error('not yours'), { data: { issues: [issue] } });
    };
    const publish = hold('publish');
    const apply = hold('apply');
    let saved: Promise<unknown> | undefined;
    await act(async () => {
      const published = store().publish();
      await publish.asked;
      saved = save(store());
      await apply.asked;
      publish.answer();
      expect(await published).toBe(false);
    });
    const said = store().error;
    expect(said).toContain('not yours');
    await act(async () => {
      apply.answer();
      await saved;
    });
    expect(await stored(PAGE_ID)).toBe('Mine');
    expect(store().error).toBe(said);
    expect(store().refused).toEqual([issue]);
    // The next save takes it away, as before.
    await act(async () => {
      expect(await store().applyOps([rename(OTHER_ID, 'Again')])).toBe(true);
    });
    expect(store().error).toBeNull();
    expect(store().refused).toEqual([]);
  });

  it('when a page typed on while the server judged a publish is saved after the refusal', async () => {
    const { source, store, hold, stored } = await opened();
    source.publish = async () => {
      throw new Error('not yours');
    };
    const publish = hold('publish');
    await act(async () => {
      const published = store().publish();
      await publish.asked;
      // Typed before the refusal; the wait of the typing ends after it.
      store().editPage(PAGE_ID, titled('Mine'), later);
      publish.answer();
      expect(await published).toBe(false);
      await store().flush();
    });
    expect(await stored(PAGE_ID)).toBe('Mine');
    expect(store().error).toBe('not yours');
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine again'), later);
      await store().flush();
    });
    expect(store().error).toBeNull();
  });

  it('when it is the draft that could not be discarded', async () => {
    const { source, store } = await opened();
    source.discard = async () => {
      throw new Error('not now');
    };
    await act(async () => {
      expect(await store().discard()).toBe(false);
    });
    expect(store().error).toBe('not now');
  });
});

describe('draft store: nothing goes over what somebody else wrote', () => {
  it('a change pressed while the draft is loaded after a refusal', async () => {
    const { store, theirs, hold, stored } = await opened();
    await theirs();
    const load = hold('load');
    await act(async () => {
      const first = store().applyOps([rename(OTHER_ID, 'First')]);
      await load.asked;
      const second = store().applyOps([rename(PAGE_ID, 'Second')]);
      load.answer();
      expect([await first, await second]).toEqual([false, false]);
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(store().error).toBe('stale rev');
  });

  it('an edit typed while a refused publish loads the draft', async () => {
    const { source, store, theirs, hold, stored } = await opened();
    await theirs();
    source.publish = async () => {
      throw new Error('changed');
    };
    const load = hold('load');
    await act(async () => {
      const published = store().publish();
      await load.asked;
      store().editPage(PAGE_ID, titled('Mine'), later);
      load.answer();
      expect(await published).toBe(false);
      await store().flush();
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(shownTitle(store(), PAGE_ID)).toBe('Theirs');
    expect(store().error).toBe('changed');
  });

  it('an edit held back as invalid when the draft is loaded again, and it says so', async () => {
    const { store, theirs, stored } = await opened();
    await act(async () => {
      store().editPage(PAGE_ID, titled(''), { valid: false, source: 'title' });
    });
    await theirs();
    await act(() => store().reload());
    expect(store().error).toBe(MOVED);
    await act(async () => {
      store().editPage(PAGE_ID, (b) => ({ ...b, params: [] }), { ...later, source: 'title' });
      await store().flush();
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
  });

  it('but an edit of a page that is as it was stays over a load', async () => {
    const { store, theirs, stored } = await opened();
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
    });
    await theirs(OTHER_ID);
    await act(() => store().reload());
    expect(store().error).toBeNull();
    await act(() => store().flush());
    expect(await stored(PAGE_ID)).toBe('Mine');
    expect(await stored(OTHER_ID)).toBe('Theirs');
  });

  it('what is typed on while the load already holds the save on its way stays', async () => {
    const { source, store, stored } = await opened();
    // The write is stored; its answer comes after that of the load.
    const { apply } = source;
    let answer = () => {};
    const free = new Promise<void>((done) => {
      answer = done;
    });
    source.apply = async (state, ops) => {
      const next = await apply(state, ops);
      source.apply = apply;
      await free;
      return next;
    };
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      const saved = store().flush();
      await Promise.resolve();
      store().editPage(PAGE_ID, titled('Mine, later'), later);
      await store().reload();
      answer();
      await saved;
    });
    expect(store().error).toBeNull();
    expect(await stored(PAGE_ID)).toBe('Mine, later');
  });

  it('an edit typed while the draft is discarded does not bring it back, and it says so', async () => {
    const { source, store, hold } = await opened();
    await act(async () => {
      store().editPage(PAGE_ID, titled('Dropped'), later);
      await store().flush();
    });
    const empty = await source.load();
    source.discard = async () => {
      const state = { ...empty, open: false, doc: { ...empty.doc, objects: [] } };
      source.load = async () => state;
      return state;
    };
    const discard = hold('discard');
    await act(async () => {
      const discarded = store().discard();
      await discard.asked;
      store().editPage(PAGE_ID, (b) => ({ ...b, params: [] }), later);
      discard.answer();
      expect(await discarded).toBe(true);
    });
    expect(shownTitle(store(), PAGE_ID)).toBe('Hello');
    expect(store().dirty).toBe(false);
    expect(store().error).toBe(MOVED);
    await act(() => store().flush());
    expect(source.calls).toHaveLength(1);
  });
});

describe('draft store: a second refusal and an answer that was lost', () => {
  it('says both times what goes, and never writes over the other one', async () => {
    const { store, theirs, hold, stored } = await opened();
    await theirs();
    const load = hold('load');
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      const saved = store().flush();
      await load.asked;
      store().editPage(OTHER_ID, titled('Mine too'), later);
      load.answer();
      const apply = hold('apply');
      await apply.asked;
      await theirs(OTHER_ID, 'Theirs too');
      apply.answer();
      await saved;
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(await stored(OTHER_ID)).toBe('Theirs too');
    expect(shownTitle(store(), OTHER_ID)).toBe('Theirs too');
    expect(store().error).toBe('stale rev');
  });

  it('keeps what a write stored whose answer was lost', async () => {
    const { source, store, hold, stored } = await opened();
    const { apply } = source;
    source.apply = async (state, ops) => {
      await apply(state, ops);
      source.apply = apply;
      throw new Error('lost');
    };
    const load = hold('load');
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      const saved = store().flush();
      await load.asked;
      // On the page as it was before the lost write: sent, it would undo that write.
      store().editPage(PAGE_ID, (b) => ({ ...b, params: [] }), later);
      load.answer();
      await saved;
      await store().flush();
    });
    expect(await stored(PAGE_ID)).toBe('Mine');
    expect(shownTitle(store(), PAGE_ID)).toBe('Mine');
    expect(store().error).toBe('lost');
  });
});

describe('a change whose caller says its refusal itself', () => {
  it('is not told of an earlier refusal, which stays said', async () => {
    const { source, store, theirs } = await opened();
    await theirs();
    const told: unknown[] = [];
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'), later);
      const sent = store().applyOps([rename(OTHER_ID, 'Sent')], (e) => told.push(e));
      expect(await sent).toBe(false);
    });
    expect(told).toEqual([]);
    expect(store().error).toBe('stale rev');
    expect(source.calls).toHaveLength(1);
  });

  it('is told of its own, once, and nothing else says it', async () => {
    const { store, theirs, stored } = await opened();
    await theirs();
    const told: unknown[] = [];
    await act(async () => {
      const sent = store().applyOps([rename(PAGE_ID, 'Sent')], (e) => told.push(e));
      expect(await sent).toBe(false);
    });
    expect(told).toEqual([new Error('stale rev')]);
    expect(store().error).toBeNull();
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(shownTitle(store(), PAGE_ID)).toBe('Theirs');
  });

  it('the page edit that goes with it is said to be gone', async () => {
    const { store, theirs, hold, stored } = await opened();
    await theirs();
    const apply = hold('apply');
    await act(async () => {
      const sent = store().applyOps([rename(OTHER_ID, 'Sent')], () => {});
      await apply.asked;
      store().editPage(PAGE_ID, titled('Mine'), later);
      apply.answer();
      expect(await sent).toBe(false);
    });
    expect(shownTitle(store(), PAGE_ID)).toBe('Theirs');
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(store().error).toBe(MOVED);
  });

  it('a change that waited behind it is not sent, and that is said', async () => {
    const { source, store, theirs, stored } = await opened();
    await theirs();
    await act(async () => {
      const first = store().applyOps([rename(OTHER_ID, 'First')], () => {});
      const second = store().applyOps([rename(PAGE_ID, 'Second')]);
      expect([await first, await second]).toEqual([false, false]);
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(source.calls).toHaveLength(1);
    expect(store().error).toBe(MOVED);
  });
});

describe('a change that waits behind a proposal', () => {
  it('is not sent on the draft of somebody else the proposal found, and that is said', async () => {
    const { source, store, theirs, hold, stored } = await opened();
    const base = store().state as DraftState;
    await theirs();
    source.isCurrent = async () => false;
    const asks = hold('isCurrent');
    await act(async () => {
      const applied = store().applyProposal({ ops: [rename(OTHER_ID, 'Proposed')], base });
      await asks.asked;
      const change = store().applyOps([rename(PAGE_ID, 'Mine')]);
      asks.answer();
      expect([await applied, await change]).toEqual(['stale', false]);
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(shownTitle(store(), PAGE_ID)).toBe('Theirs');
    expect(store().error).toBe(MOVED);
  });
});

describe('an editor that hands over the whole page', () => {
  it('the title typed before the loaded draft is drawn does not go over the new page', async () => {
    const source = memorySource(FIRST);
    const { load } = source;
    let answer = () => {};
    const api = { me: { get: async () => ({ features: ['core', 'builder'] }) }, builder: {} };
    view = mount();
    const { host } = view;
    await view.render(
      <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
    );
    await click(host.querySelector('[data-slot="page-list"] button'));
    const title = () =>
      host.querySelector<HTMLInputElement>('[data-slot="page-meta"] input') as HTMLInputElement;
    const type = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        title(),
        value,
      );
      title().dispatchEvent(new Event('input', { bubbles: true }));
    };
    expect(title().value).toBe('Hello');
    await source.apply((await load()) as DraftState, [
      { op: 'update', id: PAGE_ID, body: { ...FIRST, title: { en: 'Theirs' } } },
    ]);
    const asked = new Promise<void>((made) => {
      source.load = async () => {
        source.load = load;
        made();
        await new Promise<void>((done) => {
          answer = done;
        });
        return load();
      };
    });
    await act(async () => {
      type('Mine');
      await asked;
    });
    await act(async () => {
      answer();
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
      expect(title().value).toBe('Hello'); // the new draft is there and not drawn yet
      type('Hello!');
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
    expect(source.stored().title).toEqual({ en: 'Theirs' });
    expect(title().value).toBe('Theirs');
    expect(host.querySelector('[data-slot="builder-error"]')).not.toBeNull();
  });

  it('nor does a change of the visual editor, and nothing is held back for it', async () => {
    const { store, theirs, stored } = await opened();
    await theirs();
    await act(() => store().reload());
    const data = toPuck(FIRST, registry);
    const [first] = data.content;
    if (first) first.props.settings = { text: 7 };
    await act(async () => {
      expect(saveVisual(store(), PAGE_ID, FIRST, data, { registry }).status).toBe('saved');
      await store().flush();
    });
    expect(await stored(PAGE_ID)).toBe('Theirs');
    expect(shownTitle(store(), PAGE_ID)).toBe('Theirs');
    expect(store().error).toBe(MOVED);
    expect([store().invalid.size, store().held.size, store().dirty]).toEqual([0, 0, false]);
  });
});

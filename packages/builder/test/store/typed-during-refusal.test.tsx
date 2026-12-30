// An edit typed while the draft is loaded after a refusal. Somebody else changed the same page: the
// edit stands on the page before that, and sent under the new revision it would undo their change
// without a word. An edit of a page nobody else touched is kept and sent.
import type { PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DraftSource, DraftState, DraftStore } from '../../src';
import { useDraftStore } from '../../src';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID } from '../puck/session.tsx';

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

function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
  out.store = useDraftStore(source);
  return null;
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

/** A store whose next load waits for `answer`, with the title of the page already changed elsewhere. */
async function opened() {
  const source = memorySource(FIRST, [
    {
      id: OTHER_ID,
      kind: 'page',
      key: 'other',
      rev: 1,
      body: SECOND,
    },
  ]);
  const out: { store?: DraftStore } = {};
  view = mount();
  await view.render(<Probe source={source} out={out} />);
  const store = () => out.store as DraftStore;
  const mine = store().state as DraftState;
  await source.apply(mine, [{ op: 'update', id: PAGE_ID, body: titled('Theirs')(FIRST) }]);
  const { load } = source;
  let answer = () => {};
  const asked = new Promise<void>((loading) => {
    source.load = async () => {
      loading();
      await new Promise<void>((done) => {
        answer = done;
      });
      return load();
    };
  });
  return { source, store, asked, answer: () => answer() };
}

const titleOf = (store: DraftStore, id: string) =>
  store.pages.find((p) => p.id === id)?.body.title.en;

describe('draft store: typed while the draft is loaded after a refusal', () => {
  it('does not undo what somebody else changed on that page, after a refused save', async () => {
    const { source, store, asked, answer } = await opened();
    await act(async () => {
      store().editPage(PAGE_ID, titled('Mine'));
      const saved = store().flush();
      await asked;
      store().editPage(PAGE_ID, titled('Mine, later'), { delayMs: 60_000 });
      answer();
      await saved;
      await store().flush();
    });
    expect(source.stored().title).toEqual({ en: 'Theirs' });
    expect(titleOf(store(), PAGE_ID)).toBe('Theirs');
    expect(store().error).not.toBeNull();
    expect(store().dirty).toBe(false);
  });

  it('does not undo it after a refused change of something else either', async () => {
    const { source, store, asked, answer } = await opened();
    await act(async () => {
      const applied = store().applyOps([
        { op: 'update', id: OTHER_ID, body: titled('Renamed')(SECOND) },
      ]);
      await asked;
      store().editPage(PAGE_ID, titled('Mine, later'), { delayMs: 60_000 });
      answer();
      expect(await applied).toBe(false);
      await store().flush();
    });
    expect(source.stored().title).toEqual({ en: 'Theirs' });
    expect(titleOf(store(), PAGE_ID)).toBe('Theirs');
  });

  it('keeps and sends an edit of a page nobody else changed', async () => {
    const { source, store, asked, answer } = await opened();
    await act(async () => {
      const applied = store().applyOps([
        { op: 'update', id: PAGE_ID, body: titled('Refused')(FIRST) },
      ]);
      await asked;
      store().editPage(OTHER_ID, titled('Kept'), { delayMs: 60_000 });
      answer();
      expect(await applied).toBe(false);
      await store().flush();
    });
    expect(source.stored().title).toEqual({ en: 'Theirs' });
    expect(titleOf(store(), OTHER_ID)).toBe('Kept');
    expect(store().dirty).toBe(false);
  });
});

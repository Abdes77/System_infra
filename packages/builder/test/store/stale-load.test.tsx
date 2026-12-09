// A draft load that answers late must not take the store back to an older revision. In the
// browser, React's development double mount loads the draft twice; when the second answer
// arrives after a save, the store held the older revision, the next save was refused as stale
// and the edit in it was dropped (e2e/builder-page.spec.ts lost the text of the new block).
import type { PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DraftSource, DraftState, DraftStore } from '../../src';
import { useDraftStore } from '../../src';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID } from '../puck/session.tsx';

const page: PageBody = {
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: {
    id: '0190f200-0000-7000-8000-0000000000b1',
    type: 'text',
    v: 1,
    settings: { text: { en: 'Hello' } },
  },
};

/** The memory source, with a way to hold a load: it reads the draft at once, answers later. */
function heldSource() {
  const inner = memorySource(page);
  let hold = false;
  const held: { answer: DraftState; release(): void }[] = [];
  const source: DraftSource = {
    ...inner,
    async load() {
      const answer = await inner.load();
      if (!hold) return answer;
      return new Promise<DraftState>((resolve) => {
        held.push({ answer, release: () => resolve(answer) });
      });
    },
  };
  return {
    inner,
    source,
    holdNextLoad() {
      hold = true;
    },
    release() {
      hold = false;
      for (const h of held.splice(0)) h.release();
    },
  };
}

function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
  out.store = useDraftStore(source);
  return null;
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

describe('draft store: a late load', () => {
  it('keeps the newer revision a save returned, so the next save is not refused', async () => {
    const s = heldSource();
    const out: { store?: DraftStore } = {};
    view = mount();
    await view.render(<Probe source={s.source} out={out} />);
    const store = () => out.store as DraftStore;
    expect(store().state?.rev).toBe(0);

    // A second load starts (as React's double mount does) and reads revision 0.
    s.holdNextLoad();
    let reloaded: Promise<void> | undefined;
    act(() => {
      reloaded = store().reload();
    });

    // A save goes out and comes back as revision 1.
    act(() => store().editPage(PAGE_ID, (b) => ({ ...b, title: { en: 'One' } })));
    await act(async () => {
      await store().flush();
    });
    expect(store().state?.rev).toBe(1);

    // The late load answers with revision 0.
    s.release();
    await act(async () => {
      await reloaded;
    });
    expect(store().state?.rev).toBe(1);

    // The next edit is saved, not refused and dropped.
    act(() => store().editPage(PAGE_ID, (b) => ({ ...b, title: { en: 'Two' } })));
    await act(async () => {
      await store().flush();
    });
    expect(store().error).toBeNull();
    expect(store().state?.rev).toBe(2);
    expect(s.inner.stored().title).toEqual({ en: 'Two' });
    expect(store().pages.find((p) => p.id === PAGE_ID)?.body.title).toEqual({ en: 'Two' });
  });

  it('still takes a newer revision from a load', async () => {
    const s = heldSource();
    const out: { store?: DraftStore } = {};
    view = mount();
    await view.render(<Probe source={s.source} out={out} />);
    const store = () => out.store as DraftStore;
    // Another tab saves: the source is at revision 1, the store still at 0.
    await s.inner.apply((await s.inner.load()) as DraftState, [
      { op: 'update', id: PAGE_ID, body: { ...page, title: { en: 'Elsewhere' } } },
    ]);
    await act(async () => {
      await store().reload();
    });
    expect(store().state?.rev).toBe(1);
    expect(store().pages.find((p) => p.id === PAGE_ID)?.body.title).toEqual({ en: 'Elsewhere' });
  });
});

// A source can hand the store a draft that is already loaded (the client's `/builder` route
// loader loads it before the page shows, QNAV2.1), or the error of that load. The store then
// starts ready (or failed) on its first render and loads nothing on mount, also under StrictMode's
// double mount; a source without either loads on mount as before (the admin template editor, the
// tenant configuration and every other source).
import type { PageBody } from '@erp/config';
import { act, StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DraftSource, DraftState, DraftStore } from '../../src';
import { useDraftStore } from '../../src';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID } from '../puck/session.tsx';

const page: PageBody = {
  title: { en: 'Sample' },
  params: [],
  vars: [],
  root: {
    id: '0190f200-0000-7000-8000-0000000000c1',
    type: 'text',
    v: 1,
    settings: { text: { en: 'Hello' } },
  },
};

/** The memory source with a counted `load`. */
function countedSource(extra: Partial<DraftSource> = {}) {
  const inner = memorySource(page);
  const load = vi.fn(() => inner.load());
  const source: DraftSource = { ...inner, load, ...extra };
  return { inner, load, source };
}

/** Records what every render of the store saw, from the first one. */
function Probe({ source, seen }: { source: DraftSource; seen: DraftStore[] }) {
  seen.push(useDraftStore(source));
  return null;
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

describe('draft store: a preloaded draft', () => {
  it('starts ready with a preloaded draft and loads nothing on mount', async () => {
    const initial = (await memorySource(page).load()) as DraftState;
    const { inner, load, source } = countedSource({ initial });
    const seen: DraftStore[] = [];
    view = mount();
    await view.render(
      <StrictMode>
        <Probe source={source} seen={seen} />
      </StrictMode>,
    );
    expect(seen.length).toBeGreaterThan(0);
    for (const store of seen) {
      expect(store.status).toBe('ready');
      expect(store.state).toEqual(initial);
      expect(store.error).toBeNull();
      expect(store.pages.find((p) => p.id === PAGE_ID)?.body.title).toEqual({ en: 'Sample' });
    }
    expect(load).not.toHaveBeenCalled();

    // The store works from the handed draft: an edit is saved on top of its revision.
    const store = () => seen[seen.length - 1] as DraftStore;
    act(() => store().editPage(PAGE_ID, (b) => ({ ...b, title: { en: 'Edited' } })));
    await act(async () => {
      await store().flush();
    });
    expect(store().error).toBeNull();
    expect(store().state?.rev).toBe(1);
    expect(inner.stored().title).toEqual({ en: 'Edited' });
    expect(load).not.toHaveBeenCalled();
  });

  it('starts failed with a preloaded load error and loads nothing on mount', async () => {
    const { load, source } = countedSource({ initialError: 'draft unavailable' });
    const seen: DraftStore[] = [];
    view = mount();
    await view.render(
      <StrictMode>
        <Probe source={source} seen={seen} />
      </StrictMode>,
    );
    expect(seen.length).toBeGreaterThan(0);
    for (const store of seen) {
      expect(store.status).toBe('failed');
      expect(store.state).toBeNull();
      expect(store.error).toBe('draft unavailable');
    }
    expect(load).not.toHaveBeenCalled();

    // Asking again still loads through the source.
    const store = () => seen[seen.length - 1] as DraftStore;
    await act(async () => {
      await store().reload();
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(store().status).toBe('ready');
    expect(store().error).toBeNull();
  });

  it('loads the draft on mount when none was preloaded', async () => {
    const { load, source } = countedSource();
    const seen: DraftStore[] = [];
    view = mount();
    await view.render(<Probe source={source} seen={seen} />);
    expect(seen[0]?.status).toBe('loading');
    expect(seen[0]?.state).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
    const store = seen[seen.length - 1] as DraftStore;
    expect(store.status).toBe('ready');
    expect(store.state?.rev).toBe(0);
    expect(store.pages.find((p) => p.id === PAGE_ID)?.body.title).toEqual({ en: 'Sample' });
  });
});

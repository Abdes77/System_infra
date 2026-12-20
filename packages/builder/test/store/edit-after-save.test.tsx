// An edit made after a save returned and before React renders again starts from what that save
// returned. The store drops a saved page from its working edits when the save answers; the base
// an edit starts from moved only at the next render, so an edit in between (a click the browser
// delivered before that render) started from the page before the save and undid it
// (e2e/builder-page.spec.ts: "Move up" right after the text was saved lost the new block's text).
import type { PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DraftSource, DraftStore } from '../../src';
import { useDraftStore } from '../../src';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, PAGE_ID } from '../puck/session.tsx';

const page: PageBody = {
  title: { en: 'Hello' },
  params: [],
  vars: [],
  root: {
    id: '0190f200-0000-7000-8000-0000000000c1',
    type: 'text',
    v: 1,
    settings: { text: { en: 'Hello' } },
  },
};

function Probe({ source, out }: { source: DraftSource; out: { store?: DraftStore } }) {
  out.store = useDraftStore(source);
  return null;
}

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const append = (suffix: string) => (b: PageBody) => ({
  ...b,
  title: { en: `${b.title.en ?? ''}${suffix}` },
});

describe('draft store: an edit right after a save', () => {
  it('starts from what the save returned, before React renders it', async () => {
    const source = memorySource(page);
    const out: { store?: DraftStore } = {};
    view = mount();
    await view.render(<Probe source={source} out={out} />);
    const store = () => out.store as DraftStore;
    expect(store().state?.rev).toBe(0);

    // Inside one act React renders only at its end: the second edit comes after the save has
    // answered and before the store's new state is rendered.
    await act(async () => {
      store().editPage(PAGE_ID, append(' one'));
      await store().flush();
      expect(source.stored().title).toEqual({ en: 'Hello one' });
      store().editPage(PAGE_ID, append(' two'));
      await store().flush();
    });

    expect(store().error).toBeNull();
    expect(store().state?.rev).toBe(2);
    expect(source.stored().title).toEqual({ en: 'Hello one two' });
    expect(store().pages.find((p) => p.id === PAGE_ID)?.body.title).toEqual({
      en: 'Hello one two',
    });
    expect(store().dirty).toBe(false);
  });

  it('still starts from the unsent edit while one waits', async () => {
    const source = memorySource(page);
    const out: { store?: DraftStore } = {};
    view = mount();
    await view.render(<Probe source={source} out={out} />);
    const store = () => out.store as DraftStore;

    await act(async () => {
      store().editPage(PAGE_ID, append(' one'), { delayMs: 300 });
      store().editPage(PAGE_ID, append(' two'));
      await store().flush();
    });

    expect(source.stored().title).toEqual({ en: 'Hello one two' });
    expect(source.calls).toHaveLength(1);
  });
});

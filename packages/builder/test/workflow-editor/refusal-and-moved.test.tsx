// What a refusal says where two rules of the builder meet: the cards of a refused workflow, the word
// that unsent changes are gone because the draft is another one, and the view of a proposal of the
// AI help, which says its own refusal.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ConfigDoc, PageBody } from '@erp/config';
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
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { RefusedNote } from '../../src/workflow-editor/RefusedNote.tsx';
import { catalog, click, i18n, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { PAGE_ID, memorySource as pageSource } from '../puck/session.tsx';
import {
  ALL_FEATURES,
  button,
  EVERY_MONDAY,
  FOUR,
  layerOf,
  memorySource,
  ON_DEAL,
  type Source,
  settle,
} from './helpers.tsx';
import { sectionTab } from './wait.ts';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
});

const MOVED = String(i18n.t('builder:draftMoved'));
const notes = (catalog.workflowEditor as { refused: Record<string, string> }).refused;
const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
const refusal = (code: string, ...issues: { path: string; code: string }[]) =>
  Object.assign(new Error(code), { code, data: { issues } });
const carded = refusal('VALIDATION', { path: `objects.${ON_DEAL}`, code: 'run_as_exceeds' });

async function probe(source: DraftSource) {
  let held: DraftStore | undefined;
  const Probe = () => {
    held = useDraftStore(source);
    return (
      <BuilderProvider value={{ store: held } as BuilderContextValue}>
        <RefusedNote />
      </BuilderProvider>
    );
  };
  view = mount();
  await view.render(<Probe />);
  await settle();
  return () => held as DraftStore;
}

describe('a change that is dropped unsent', () => {
  const change = [{ op: 'remove' as const, id: EVERY_MONDAY }];

  /** A refusal its caller says, and a change asked for while the draft is loaded after it. */
  async function dropped(source: Source, at: () => DraftStore) {
    source.refuse = refusal('FORBIDDEN');
    await act(async () => {
      const first = at().applyOps(change, () => undefined);
      const second = at().applyOps(change);
      expect([await first, await second]).toEqual([false, false]);
    });
    expect(source.calls).toEqual([]);
  }

  it('is said as a changed draft, not as a draft that could not be loaded', async () => {
    const source = memorySource();
    const at = await probe(source);
    await dropped(source, at);
    expect(at().error).toBe(MOVED);
    expect(at().refused).toEqual([]);
    expect(at().refusedCode).toBe('draft_rev');
    expect(slot('workflow-refused')?.textContent).toBe(notes.draftRev);
    source.refuse = null;
    await act(async () => {
      expect(await at().applyOps(change)).toBe(true);
    });
    expect(at().error).toBeNull();
    expect(at().refusedCode).toBeNull();
    expect(slot('workflow-refused')).toBeNull();
  });

  it('leaves the cards of a refused publish, and is said in the line', async () => {
    const source = memorySource();
    const at = await probe(source);
    source.refuse = carded;
    await act(async () => {
      expect(await at().publish()).toBe(false);
    });
    expect(at().error).toBeNull();
    await dropped(source, at);
    expect(at().error).toBe(MOVED);
    expect(at().refused).toEqual(carded.data.issues);
    expect(slot('workflow-refused')).toBeNull();
  });
});

describe('a refusal and the edits of a page', () => {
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
  const titled = (en: string) => (b: PageBody) => ({ ...b, title: { en } });
  const later = { delayMs: 60_000 };

  async function open() {
    const { objects } = layerOf(FOUR).doc as ConfigDoc;
    const source = pageSource(page, objects);
    const plain = { ...source };
    const at = await probe(source);
    /** Somebody else changes the title of the page. */
    const theirs = async (title: string) =>
      plain.apply((await plain.load()) as DraftState, [
        { op: 'update', id: PAGE_ID, body: titled(title)(page) },
      ]);
    return { source, at, theirs };
  }

  it('the cards say the publish, the line the edit that went with it', async () => {
    const { source, at, theirs } = await open();
    source.publish = async () => {
      await theirs('Theirs');
      at().editPage(PAGE_ID, titled('Mine'), later);
      throw carded;
    };
    await act(async () => {
      expect(await at().publish()).toBe(false);
    });
    expect(at().refused).toEqual(carded.data.issues);
    expect(at().error).toBe(MOVED);
    expect(at().pages.find((p) => p.id === PAGE_ID)?.body.title.en).toBe('Theirs');
  });

  it('a save refused while the draft is published stays said after the publish', async () => {
    const { source, at, theirs } = await open();
    source.publish = async () => {
      await theirs('Theirs');
      at().editPage(PAGE_ID, titled('Mine'), later);
      await at().flush();
    };
    await act(async () => {
      expect(await at().publish()).toBe(true);
    });
    expect(at().error).toBe('stale rev');
    expect(at().refusedCode).toBe('UNKNOWN');
  });
});

describe('beside a proposal of the AI help', () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const label = (key: string) => String(i18n.t(`builder:${key}`));
  /** Its parts load when they are first drawn: each turn in an `act` of its own. */
  const until = async (name: string) => {
    for (let i = 0; i < 200 && slot(name) === null; i++) await settle(25);
    expect(slot(name), name).not.toBeNull();
  };

  async function open(source: Source) {
    source.propose = async (state) => ({
      ops: [{ op: 'remove', id: EVERY_MONDAY }],
      summary: 'I did it.',
      issues: [],
      doc: state.doc,
    });
    const features = [...ALL_FEATURES, 'ai.builder'];
    const api = {
      me: { get: async () => ({ features, stage: 'ok', user: { id: 'user-a' } }) },
      builder: {},
    } as unknown as BuilderApi;
    view = mount();
    await view.render(<Builder api={api} registry={registry} source={source} />);
    await click(await sectionTab(view.host, 'Workflows'));
    await until('workflows');
  }
  async function propose() {
    await click(button(label('assist.open')));
    await until('assist-panel');
    await setValue(document.querySelector('[data-slot="assist-panel"] textarea'), 'Make it');
    await click(button(label('assist.propose')));
    await until('assist-proposal');
  }

  it('the cards stay, and their way to the workflow is off until it is closed', async () => {
    const source = memorySource();
    const { load } = source;
    // A draft that is open already: without one there is nothing to publish.
    source.load = async () => ({ ...(await load()), open: true });
    source.publish = async () => {
      throw carded;
    };
    await open(source);
    await click(button('Publish'));
    await until('refused-workflow');
    const way = () => button('Open the workflow Tell sales');
    expect(way().disabled).toBe(false);
    await propose();
    expect(document.querySelectorAll('[data-slot="refused-workflow"]')).toHaveLength(1);
    expect(way().disabled).toBe(true);
    await click(button(label('assist.proposal.discard')));
    expect(way().disabled).toBe(false);
  });

  it('the cards of the section Versions are in sight while a proposal hides that section', async () => {
    const source = memorySource();
    const { load } = source;
    source.load = async () => ({ ...(await load()), open: true });
    source.publish = async () => {
      throw carded;
    };
    await open(source);
    await click(button('Versions'));
    await click(button('Publish'));
    await until('refused-workflow');
    const seen = () =>
      [...document.querySelectorAll('[data-slot="refused-workflow"]')].filter(
        (card) => card.closest('[inert]') === null,
      );
    expect(seen()).toHaveLength(1);
    expect(seen()[0]?.closest('[data-slot="versions"]')).not.toBeNull();
    await propose();
    expect(seen()).toHaveLength(1);
    await click(button(label('assist.proposal.discard')));
    expect(seen()).toHaveLength(1);
  });

  it('its refusal is said by its view alone: by no card, and by no note once it is closed', async () => {
    const source = memorySource();
    await open(source);
    await propose();
    source.refuse = carded;
    await click(button(label('assist.proposal.apply')));
    await until('assist-refused');
    expect(slot('assist-refused')?.textContent).toContain('run_as_exceeds');
    expect(slot('publish-refusal')).toBeNull();
    expect(slot('builder-error')).toBeNull();
    // Closing it loads the draft; meanwhile nothing else says that error.
    let answer = () => {};
    const { load } = source;
    source.load = async () => {
      await new Promise<void>((done) => {
        answer = done;
      });
      return load();
    };
    await click(button(label('assist.proposal.discard')));
    await settle();
    expect(slot('assist-proposal')).toBeNull();
    expect(slot('workflow-refused')).toBeNull();
    expect(slot('builder-error')).toBeNull();
    await act(async () => answer());
    await settle();
    expect(slot('workflow-refused')).toBeNull();
  });
});

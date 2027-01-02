// The timeline block in a page: each state of autobuild/SPEC.md QU09.3, comments, replies, events
// and changes as people read them, which feed "Load more" and "Try again" ask, hostile text, and a
// history that comes and goes with the tenant's feature.
import type { BlockNode } from '@erp/config';
import { FIELD_TYPES } from '@erp/records/model';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import arXB from '../../../i18n/locales/ar-XB.json';
import en from '../../../i18n/locales/en.json';
import {
  BlockBoundary,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
} from '../../src';
import { tabsBlock } from '../../src/blocks/tabs/definition.ts';
import { textBlock } from '../../src/blocks/text/definition.ts';
import { timelineBlock } from '../../src/blocks/timeline/definition.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { click } from '../list/helpers.tsx';
import {
  ACME,
  ago,
  BEN,
  CUSTOMER,
  change,
  comment,
  DEAL,
  dealType,
  event,
  FUTURE,
  fieldOf,
  GONE,
  HIDDEN,
  NAMELESS,
  NOTES,
  OTHER,
  RECORD,
  refusal,
  SARA,
  STATUS,
  type TimelineRuntime,
  timelineRuntime,
  VALUE,
  withRates,
} from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

// The tests see the block, not the loading of its chunk (one test below is about that).
beforeAll(() => loadBlock(timelineBlock));

let m: Mounted | undefined;
afterEach(async () => {
  m?.unmount();
  m = undefined;
  await i18n.changeLanguage('en');
  vi.restoreAllMocks();
});

const block = (runtime: BlockRuntime, settings: object = {}, blocks = registry) => (
  <BlockRuntimeContext.Provider value={runtime}>
    <BlockBoundary
      registry={blocks}
      node={{
        id: 'node-1',
        type: 'timeline',
        v: 1,
        settings: { typeId: DEAL, recordId: { var: 'page.deal' }, ...settings },
      }}
    />
  </BlockRuntimeContext.Provider>
);
/** Shows the block, or shows it again as the runtime is now. */
async function show(rt: TimelineRuntime, settings: object = {}, options?: { history?: boolean }) {
  m ??= mount();
  await m.render(block(rt.runtime(options), settings));
  return m.host;
}

const root = (h: HTMLElement) => h.querySelector('[data-slot="timeline-block"]');
const entries = (h: HTMLElement) => [
  ...h.querySelectorAll<HTMLElement>('ol > [data-slot="timeline-entry"]'),
];
const entryIds = (h: HTMLElement) => entries(h).map((e) => e.dataset.entryId);
const entry = (h: HTMLElement, id: string) => {
  const found = h.querySelector<HTMLElement>(`[data-entry-id="${id}"]`);
  if (!found) throw new Error(`no entry ${id}`);
  return found;
};
const failed = (h: HTMLElement) => [
  ...h.querySelectorAll<HTMLElement>('[data-slot="timeline-failed"]'),
];
const more = (h: HTMLElement) => h.querySelector<HTMLElement>('[data-slot="timeline-more"]');
const loading = (h: HTMLElement) => h.querySelector('[data-slot="timeline-loading"]');
const EMPTY = 'Nothing has happened yet.';
const minutes = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('its states', () => {
  it('loads: skeleton lines in a status, no empty text', async () => {
    const rt = timelineRuntime();
    rt.comments.loading = true;
    rt.history.loading = true;
    const h = await show(rt);
    expect(loading(h)?.getAttribute('role')).toBe('status');
    expect(loading(h)?.textContent).toBe('Loading…');
    expect(h.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
    expect(h.textContent).not.toContain(EMPTY);
    expect(h.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows what is loaded while the other feed still loads', async () => {
    const rt = timelineRuntime({ comments: [comment('c1', 1)] });
    rt.history.loading = true;
    const h = await show(rt);
    expect(entryIds(h)).toEqual(['c1']);
    expect(loading(h)).not.toBeNull();
    rt.history.loading = false;
    await show(rt);
    expect(loading(h)).toBeNull();
  });

  it('is empty, under its heading', async () => {
    const h = await show(timelineRuntime(), { compose: false });
    expect(h.textContent).toBe(`Latest activity${EMPTY}`);
    expect(h.querySelector('[data-slot="timeline-empty"]')?.textContent).toBe(EMPTY);
    expect(h.querySelector('ol')).toBeNull();
    expect(more(h)).toBeNull();
    const heading = h.querySelector('h3');
    expect(root(h)?.getAttribute('aria-labelledby')).toBe(heading?.id);
  });

  it('shows the title of its settings', async () => {
    const h = await show(timelineRuntime(), { title: { en: 'Activity' } });
    expect(h.querySelector('h3')?.textContent).toBe('Activity');
  });

  it('fails: an alert and "Try again", not the empty text', async () => {
    const rt = timelineRuntime();
    rt.comments.error = refusal('INTERNAL');
    const h = await show(rt, { changes: false });
    expect(h.querySelector('[role="alert"]')?.textContent).toBe(
      'The comments could not be loaded.',
    );
    expect(h.textContent).not.toContain(EMPTY);
    await click(failed(h)[0]?.querySelector('button'));
    expect(rt.comments.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the comments when the history fails alone, and tries only that again', async () => {
    const rt = timelineRuntime({ comments: [comment('c1', 1)] });
    rt.history.error = refusal('INTERNAL');
    const h = await show(rt);
    expect(entryIds(h)).toEqual(['c1']);
    expect(failed(h).map((f) => f.dataset.feed)).toEqual(['changes']);
    const button = failed(h)[0]?.querySelector('button');
    expect(button?.textContent).toBe('Try again');
    const described = button?.getAttribute('aria-describedby') as string;
    expect(document.getElementById(described)?.textContent).toBe(
      'The changes of the record could not be loaded.',
    );
    await click(button);
    expect(rt.history.refetch).toHaveBeenCalledTimes(1);
    expect(rt.comments.refetch).not.toHaveBeenCalled();
  });

  it('keeps the line of a failed feed while it is read again, and drops it when it answers', async () => {
    const rt = timelineRuntime({ comments: [comment('c1', 1)], changes: [change(2, 2)] });
    rt.history.error = refusal('INTERNAL');
    rt.history.entries = [];
    const h = await show(rt);
    const alert = h.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    rt.history.error = null;
    rt.history.loading = true;
    await show(rt);
    // The same element: a screen reader does not read it out again.
    expect(h.querySelector('[role="alert"]')).toBe(alert);
    expect(loading(h)).toBeNull();
    expect(entryIds(h)).toEqual(['c1']);
    rt.history.loading = false;
    rt.history.entries = [change(2, 2)];
    await show(rt);
    expect(failed(h)).toEqual([]);
    expect(entryIds(h)).toEqual(['c1', 'version-2']);
  });

  it('says a line for each feed that failed', async () => {
    const rt = timelineRuntime();
    rt.comments.error = refusal('UNKNOWN');
    rt.history.error = refusal('INTERNAL');
    const h = await show(rt, { comments: false });
    expect(failed(h).map((f) => f.querySelector('p')?.textContent)).toEqual([
      'The events could not be loaded.',
      'The changes of the record could not be loaded.',
    ]);
  });

  it.each([
    ['comments', 'NOT_FOUND'],
    ['comments', 'FORBIDDEN'],
    ['history', 'NOT_FOUND'],
    ['history', 'FORBIDDEN'],
  ] as const)(
    'leaves neither comments nor values on screen once the %s are refused with %s',
    async (feed, code) => {
      const rt = timelineRuntime({ comments: [comment('c1', 1)], changes: [change(2, 2)] });
      const h = await show(rt);
      expect(h.textContent).toContain('Comment c1');
      expect(h.textContent).toContain('Won');
      // The fake keeps the entries beside the error, so this holds without the runtime's own rule.
      rt[feed].error = refusal(code);
      await show(rt);
      expect(root(h)?.textContent).toBe('This record does not exist or you may not see it.');
      expect(entries(h)).toEqual([]);
      // Read again without an answer yet: still nothing.
      rt[feed].error = null;
      rt[feed].loading = true;
      await show(rt);
      expect(root(h)?.textContent).toBe('This record does not exist or you may not see it.');
      rt[feed].loading = false;
      // Another failure after it does not give the record back.
      rt[feed].error = refusal('INTERNAL');
      await show(rt);
      expect(root(h)?.textContent).toBe('This record does not exist or you may not see it.');
      rt[feed].error = null;
      await show(rt);
      expect(entryIds(h)).toEqual(['c1', 'version-2']);
    },
  );

  it('says when the type is not visible or no record is chosen, and asks nothing', async () => {
    const hidden = timelineRuntime({ types: [] });
    expect(root(await show(hidden))?.textContent).toBe('This view is not available.');
    const none = timelineRuntime({ page: {} });
    expect(root(await show(none))?.textContent).toBe('No record is chosen.');
    expect([...hidden.asked, ...none.asked, ...hidden.askedHistory]).toEqual([]);
  });

  it('is not there without its feature; its component is loaded only when it shows', async () => {
    const component = vi.fn(timelineBlock.component);
    const own = createRegistry();
    own.register({ ...timelineBlock, component });
    const rt = timelineRuntime({ comments: [comment('c1', 1)] });
    m = mount();
    await m.render(block({ ...rt.runtime(), features: ['core', 'records.history'] }, {}, own));
    expect(m.host.innerHTML).toBe('');
    expect(component).not.toHaveBeenCalled();
    expect(rt.asked).toEqual([]);
    await m.render(block(rt.runtime(), {}, own));
    expect(component).toHaveBeenCalledTimes(1);
    expect(entryIds(m.host)).toEqual(['c1']);
  });
});

describe('its room in a tab', () => {
  // The blocks around it too: `render` does not wait for a component that still has to be loaded.
  beforeAll(async () => {
    await Promise.all([tabsBlock, textBlock].map(loadBlock));
  });
  const registered = (id: string, type: string, settings: BlockNode['settings']) => (
    <BlockBoundary key={id} registry={registry} node={{ id, type, v: 1, settings }} />
  );
  const timeline = registered('timeline', 'timeline', {
    typeId: DEAL,
    recordId: { var: 'page.deal' },
  });
  const above = registered('above', 'text', { text: { en: 'Above' } });
  /** The block in a tab as the page draws it, below `blocks`. */
  const inTab = async (rt: TimelineRuntime, ...blocks: ReactNode[]) => {
    const settings = { variable: 'tab', tabs: [{ id: 'one', label: { en: 'One' } }] };
    m = mount();
    await m.render(
      <BlockRuntimeContext.Provider value={rt.runtime()}>
        <BlockBoundary
          registry={registry}
          node={{ id: 'tabs', type: 'tabs', v: 1, settings }}
          slots={{ one: [...blocks, timeline] }}
        />
      </BlockRuntimeContext.Provider>,
    );
    const found = root(m.host);
    expect(found?.parentElement?.getAttribute('role')).toBe('tabpanel');
    return found as Element;
  };
  /** The room is the panel's; a margin of the block's own would double it. */
  const margins = (e: Element) => [...e.classList].filter((c) => /(^|:)-?m[tby]?-/.test(c));

  const refused = timelineRuntime();
  refused.comments.error = refusal('NOT_FOUND');
  it.each([
    ['the list', timelineRuntime({ comments: [comment('c1', 1)] }), 'Comment c1'],
    ['a refused record', refused, 'This record does not exist or you may not see it.'],
    ['no record', timelineRuntime({ page: {} }), 'No record is chosen.'],
    ['no type', timelineRuntime({ types: [] }), 'This view is not available.'],
  ])('%s stands in the 16 px of the tab and adds none of its own', async (_name, rt, text) => {
    const below = await inTab(rt, above);
    expect(below.textContent).toContain(text);
    expect(below.matches(':first-child')).toBe(false);
    expect([...(below.parentElement?.classList ?? [])]).toEqual(
      expect.arrayContaining(['flex', 'flex-col', 'gap-4']),
    );
    expect(margins(below)).toEqual([]);
  });
});

describe('the history that comes and goes', () => {
  it('shows comments alone without the key, and says nothing of it', async () => {
    const rt = timelineRuntime({ comments: [comment('c1', 1)], changes: [change(2, 2)] });
    const h = await show(rt, {}, { history: false });
    expect(entryIds(h)).toEqual(['c1']);
    expect(failed(h)).toEqual([]);
    expect(rt.askedHistory).toEqual([]);
  });

  it('follows the key while the block is on screen, and keeps how much shows', async () => {
    const error = vi.spyOn(console, 'error');
    const rt = timelineRuntime({
      comments: minutes(8).map((i) => comment(`c${i}`, i)),
      changes: [change(2, 100)],
    });
    const settings = { pageSize: 5 };
    const h = await show(rt, settings);
    await click(more(h));
    expect(entries(h)).toHaveLength(9);
    await show(rt, settings, { history: false });
    expect(entries(h)).toHaveLength(8);
    await show(rt, settings, { history: true });
    expect(entries(h)).toHaveLength(9);
    expect(h.querySelector('[data-slot="block-placeholder"]')).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it('reads only what the settings show', async () => {
    const rt = timelineRuntime({
      comments: [comment('c1', 1), event('e1', 2, 'Assigned to Sara K.')],
      changes: [change(2, 3)],
    });
    const h = await show(rt, { changes: false, events: false });
    expect(entryIds(h)).toEqual(['c1']);
    expect(rt.askedHistory.every(([, id]) => id === null)).toBe(true);
    m?.unmount();
    m = undefined;
    rt.asked.length = 0;
    expect(entryIds(await show(rt, { comments: false, events: false }))).toEqual(['version-2']);
    expect(rt.asked.every(([, id]) => id === null)).toBe(true);
  });
});

describe('"Load more"', () => {
  it('shows five of 25 changes with a page size of 5, and asks for nothing', async () => {
    const rt = timelineRuntime({ changes: minutes(25).map((i) => change(30 - i, i)) });
    const h = await show(rt, { pageSize: 5 });
    expect(rt.asked[0]).toEqual([DEAL, RECORD, 5]);
    expect(entryIds(h)).toEqual(minutes(5).map((i) => `version-${30 - i}`));
    for (const shown of [10, 15, 20, 25]) {
      await click(more(h));
      expect(entries(h)).toHaveLength(shown);
    }
    expect(more(h)).toBeNull();
    expect(rt.history.loadMore).not.toHaveBeenCalled();
    expect(rt.comments.loadMore).not.toHaveBeenCalled();
  });

  it('asks only the feed that has more', async () => {
    const rt = timelineRuntime({
      comments: [comment('c0', 0), comment('c1', 50), event('e1', 60, 'Assigned to Sara K.')],
      changes: minutes(12).map((i) => change(20 - i, i + 1)),
      pages: [25, 6],
    });
    const h = await show(rt, { pageSize: 5 });
    await click(more(h));
    expect(rt.history.loadMore).toHaveBeenCalledTimes(1);
    expect(rt.comments.loadMore).not.toHaveBeenCalled();
    expect(entries(h)).toHaveLength(10);
    expect(entryIds(h)[0]).toBe('c0');
    await click(more(h));
    expect(entryIds(h).slice(-2)).toEqual(['c1', 'e1']);
    expect(more(h)).toBeNull();
    expect(rt.history.loadMore).toHaveBeenCalledTimes(1);
  });

  it('starts anew with another record', async () => {
    const rt = timelineRuntime({ changes: minutes(25).map((i) => change(30 - i, i)) });
    const h = await show(rt, { pageSize: 5 });
    await click(more(h));
    expect(entries(h)).toHaveLength(10);
    rt.scope = { ...rt.scope, scope: { ...rt.scope.scope, page: { deal: OTHER } } };
    await show(rt, { pageSize: 5 });
    expect(rt.asked.at(-1)).toEqual([DEAL, OTHER, 5]);
    expect(entries(h)).toHaveLength(5);
  });
});

describe('comments and events', () => {
  it('shows author, body, time and "edited" in one ordered list, newest first', async () => {
    const rt = timelineRuntime({
      comments: [
        comment('c1', 1, { body: 'First line\nsecond line', editedAt: ago(0) }),
        event('e1', 2, 'Assigned to Sara K.'),
      ],
      changes: [change(2, 3)],
    });
    const h = await show(rt);
    expect(h.querySelectorAll('ol')).toHaveLength(1);
    expect(entries(h).map((e) => e.dataset.kind)).toEqual(['comment', 'event', 'change']);
    const c = entry(h, 'c1');
    expect(c.querySelector('bdi')?.textContent).toBe('Sara K.');
    const body = c.querySelector('[data-slot="timeline-body"]');
    expect(body?.textContent).toBe('First line\nsecond line');
    expect(body?.className).toContain('whitespace-pre-wrap');
    expect(c.textContent).toContain('edited');
    expect(entry(h, 'e1').textContent).toMatch(/^Assigned to Sara K\./);
    expect(entry(h, 'e1').textContent).not.toContain('edited');
    const time = c.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe(ago(1));
    const format = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
    expect(time?.textContent).toBe(format.format(new Date(ago(1))));
  });

  it('shows the time in the language of the page', async () => {
    const h = await show(timelineRuntime({ comments: [comment('c1', 1)] }));
    await i18n.changeLanguage('de');
    await show(timelineRuntime({ comments: [comment('c1', 1)] }));
    const format = new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeStyle: 'short' });
    expect(h.querySelector('time')?.textContent).toBe(format.format(new Date(ago(1))));
  });

  it('puts replies under their comment and marks one that stands alone', async () => {
    const h = await show(
      timelineRuntime({
        comments: [
          comment('r2', 1, { parentId: 'c1', author: { id: BEN, name: 'Ben Okafor' } }),
          comment('r1', 2, { parentId: 'c1' }),
          comment('c1', 3),
          comment('r0', 4, { parentId: 'not loaded' }),
        ],
      }),
    );
    expect(entryIds(h)).toEqual(['c1', 'r0']);
    const replies = [...entry(h, 'c1').querySelectorAll<HTMLElement>('ul > li')];
    expect(replies.map((r) => r.dataset.entryId)).toEqual(['r1', 'r2']);
    expect(replies.map((r) => r.dataset.slot)).toEqual(['timeline-entry', 'timeline-entry']);
    expect(entry(h, 'r0').textContent).toContain('in reply to a comment');
    expect(entry(h, 'c1').textContent).not.toContain('in reply to a comment');
  });

  it('shows a deleted comment that has replies as deleted, without its author', async () => {
    const h = await show(
      timelineRuntime({
        comments: [
          comment('r1', 1, { parentId: 'c1', author: { id: BEN, name: 'Ben Okafor' } }),
          comment('c1', 2, { deleted: true, body: '' }),
        ],
      }),
    );
    const c = entry(h, 'c1');
    expect(c.textContent).toMatch(/^This comment was deleted/);
    expect(c.textContent).not.toContain('Sara K.');
    expect(c.textContent).toContain('Comment r1');
  });

  it('names authors, mentioned people and who made a change with one lookup', async () => {
    const rt = timelineRuntime({
      comments: [
        comment('c1', 1, {
          author: { id: GONE, name: '' },
          body: `Ask @[${BEN}] or @[${GONE}]`,
          mentions: [{ id: BEN, name: 'Ben Okafor' }],
        }),
      ],
      changes: [
        change(2, 2),
        change(1, 3, { actor: { userId: GONE, staff: false, system: false } }),
      ],
    });
    const h = await show(rt);
    const c = entry(h, 'c1');
    expect(c.querySelector('bdi')?.textContent).toBe('Former member');
    const mentions = [...c.querySelectorAll('[data-slot="timeline-mention"]')];
    expect(mentions.map((x) => [x.tagName, x.textContent])).toEqual([
      ['STRONG', '@Ben Okafor'],
      ['STRONG', '@Former member'],
    ]);
    expect(entry(h, 'version-2').textContent).toMatch(/^Sara K\. changed Status/);
    expect(entry(h, 'version-1').textContent).toMatch(/^Former member changed Status/);
    // Each render asks once, for everybody.
    expect(rt.askedNames.length).toBe(rt.asked.length);
    for (const ids of rt.askedNames) expect([...ids].sort()).toEqual([SARA, BEN, GONE].sort());
  });

  it('says that a member has no name, and never shows the id', async () => {
    const rt = timelineRuntime({
      comments: [
        comment('c1', 1, {
          author: { id: NAMELESS, name: '' },
          body: `Ask @[${NAMELESS}]`,
          mentions: [{ id: NAMELESS, name: '' }],
        }),
      ],
      changes: [change(1, 3, { actor: { userId: NAMELESS, staff: false, system: false } })],
    });
    const h = await show(rt);
    const c = entry(h, 'c1');
    expect(c.querySelector('bdi')?.textContent).toBe('A member without a name');
    expect(c.querySelector('[data-slot="timeline-mention"]')?.textContent).toBe(
      '@A member without a name',
    );
    expect(entry(h, 'version-1').textContent).toMatch(/^A member without a name changed Status/);
    expect(h.textContent).not.toContain(NAMELESS);
  });

  it('never makes markup or a script of what people wrote', async () => {
    const hostile =
      '<img src=x onerror="window.hacked=1"> [x](javascript:alert(1)) javascript:alert(2)';
    const rt = timelineRuntime({
      comments: [
        comment('c1', 1, {
          author: { id: GONE, name: '<b>$t(timeline.deleted)</b>' },
          body: `${hostile} https://example.com/<b>.`,
        }),
        event('e1', 2, hostile),
      ],
      changes: [change(2, 3, { changes: { [FUTURE]: [hostile, 'javascript:alert(3)'] } })],
      types: [dealType([fieldOf(FUTURE, 'x_site', 'url', '{{name}} $t(timeline.deleted) <i>')])],
    });
    const h = await show(rt);
    expect(h.querySelectorAll('img, script, b, i')).toHaveLength(0);
    expect((window as { hacked?: number }).hacked).toBeUndefined();
    const links = [...h.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com/<b>']);
    expect(links[0]?.rel).toBe('noopener noreferrer nofollow');
    expect(links[0]?.target).toBe('_blank');
    expect(entry(h, 'c1').textContent).toContain(hostile);
    expect(entry(h, 'c1').textContent).toContain('<b>$t(timeline.deleted)</b>');
    expect(entry(h, 'e1').textContent).toContain(hostile);
    expect(entry(h, 'version-2').textContent).toContain(
      'changed {{name}} $t(timeline.deleted) <i>',
    );
  });
});

describe('changes', () => {
  const only = async (over: Parameters<typeof change>[2], types = [dealType()]) => {
    const h = await show(timelineRuntime({ changes: [change(2, 1, over)], types }));
    return entry(h, 'version-2');
  };
  const values = (e: HTMLElement) =>
    [...e.querySelectorAll<HTMLElement>('[data-field]')].map((f) => [
      f.querySelector('[data-slot="timeline-old"]')?.textContent,
      f.querySelector('[data-slot="timeline-new"]')?.textContent,
    ]);

  it('shows who changed which field, the old and the new value', async () => {
    const e = await only({});
    expect(e.querySelector('p')?.textContent).toBe('Sara K. changed Status');
    expect(values(e)).toEqual([['New', 'Won']]);
    expect(e.querySelector('li')?.textContent).toBe('before:New\u2192now:Won');
  });

  it('shows a money value and the label of a reference, and an empty value', async () => {
    const e = await only({
      changes: {
        [CUSTOMER]: [null, ACME],
        [VALUE]: [
          { amount: 100000, currency: 'EUR' },
          { amount: 1050, currency: 'EUR' },
        ],
      },
    });
    expect(e.querySelector('p')?.textContent).toBe('Sara K. changed Value and Customer');
    expect(values(e)).toEqual([
      ['€1,000.00', '€10.50'],
      ['—', 'Acme Ltd'],
    ]);
    expect(e.querySelector(`[data-field="${VALUE}"]`)?.textContent).toMatch(/^Value/);
  });

  it("shows an old amount as it was stored, not converted at today's rate", async () => {
    const rt = timelineRuntime({
      changes: [
        change(2, 1, {
          changes: {
            [VALUE]: [
              { amount: 100000, currency: 'EUR' },
              { amount: 1050, currency: 'EUR' },
            ],
          },
        }),
      ],
    });
    const { runtime, useMoney } = withRates(rt.runtime());
    m ??= mount();
    await m.render(block(runtime));
    const e = entry(m.host, 'version-2');
    expect(values(e)).toEqual([['€1,000.00', '€10.50']]);
    expect(e.querySelector('[data-slot="money-converted"]')).toBeNull();
    expect(useMoney).not.toHaveBeenCalled();
  });

  it('names a long text and shows neither value', async () => {
    const e = await only({ changes: { [NOTES]: ['old secret plan', 'new plan'] } });
    expect(e.querySelector('p')?.textContent).toBe('Sara K. changed Notes');
    expect(e.querySelectorAll('[data-field]')).toHaveLength(0);
    expect(e.textContent).not.toContain('plan');
  });

  it.each(['en', 'ar-XB'] as const)('says that a value was erased, in %s', async (lang) => {
    const { records } = { en, 'ar-XB': arXB }[lang];
    // The catalogue has the line in each language, the test one of its own.
    expect(records.timeline.erased).toMatch(lang === 'en' ? /^This value was erased\.$/ : /^⟦.+⟧$/);
    i18n.addResourceBundle(lang, 'records', records, true, true);
    await i18n.changeLanguage(lang);
    const erased = (e: HTMLElement) =>
      [...e.querySelectorAll<HTMLElement>('[data-field]')].map((f) => [
        f.dataset.field,
        f.querySelector('[data-slot="timeline-erased"]')?.textContent,
      ]);
    const none: [null, null] = [null, null];
    // Nothing but the erased field; then beside a changed one, and a long text, which is never drawn.
    const one = await only({ changes: { [STATUS]: none }, erased: [STATUS] });
    expect(erased(one)).toEqual([[STATUS, records.timeline.erased]]);
    expect(values(one)).toEqual([[undefined, undefined]]);
    expect(one.querySelector('li')?.textContent).toBe(records.timeline.erased);
    m?.unmount();
    m = undefined;
    const three = await only({
      changes: { [STATUS]: ['new', 'won'], [VALUE]: none, [NOTES]: none },
      erased: [VALUE, NOTES],
    });
    expect(erased(three)).toEqual([
      [STATUS, undefined],
      [VALUE, records.timeline.erased],
      [NOTES, records.timeline.erased],
    ]);
  });

  it('shows an erased value as an empty one where the answer does not say it was erased', async () => {
    const e = await only({ changes: { [STATUS]: [null, null] } });
    expect(values(e)).toEqual([['—', '—']]);
    expect(e.querySelector('[data-slot="timeline-erased"]')).toBeNull();
  });

  it('leaves out a field the type does not have, and says only that the record changed', async () => {
    const both = await only({ changes: { [HIDDEN]: ['s1', 's2'], [STATUS]: ['new', 'won'] } });
    expect(both.querySelector('p')?.textContent).toBe('Sara K. changed Status');
    expect(both.textContent).not.toMatch(/s1|s2/);
    m?.unmount();
    m = undefined;
    const none = await only({ changes: { [HIDDEN]: ['s1', 's2'] } });
    expect(none.querySelector('p')?.textContent).toBe('Sara K. changed the record');
    expect(none.textContent).not.toMatch(/s1|s2/);
  });

  it.each([
    ['staff', { userId: null, staff: true, system: false }, 'Support changed Status'],
    ['staff as a member', { userId: SARA, staff: true, system: false }, 'Support changed Status'],
    ['system', { userId: null, staff: false, system: true }, 'The system changed Status'],
    ['nobody known', { userId: null, staff: false, system: false }, 'Former member changed Status'],
  ])('names the actor: %s', async (_name, actor, text) => {
    expect((await only({ actor })).querySelector('p')?.textContent).toBe(text);
  });

  it('says that the record was made, without listing its first values', async () => {
    const e = await only({ action: 'create', changes: { [STATUS]: [null, 'new'] } });
    expect(e.querySelector('p')?.textContent).toBe('Sara K. created the record');
    expect(values(e)).toEqual([]);
  });

  it('shows the value of every field type, and of one nobody here knows as plain text', async () => {
    const samples: Record<string, unknown> = {
      number: 7,
      money: { amount: 700, currency: 'EUR' },
      boolean: true,
      multiChoice: ['one'],
      multiReference: [ACME],
      attachment: ['f1', 'f2'],
      date: '2026-12-15',
      dateTime: ago(0),
    };
    for (const type of Object.keys(FIELD_TYPES).filter((x) => x !== 'longText')) {
      const field = fieldOf(FUTURE, 'x_any', type, 'Any');
      const e = await only({ changes: { [FUTURE]: [null, (samples[type] ?? 'x7') as never] } }, [
        dealType([field]),
      ]);
      expect(values(e)[0]?.[1], type).toMatch(/\S/);
      expect(values(e)[0]?.[1], type).not.toContain('{');
      if (type === 'attachment') expect(values(e)[0]?.[1]).toBe('2 files');
      m?.unmount();
      m = undefined;
    }
    for (const [value, text] of [
      ['a <b>', 'a <b>'],
      [3, '3'],
      [false, 'false'],
      [['a', 'b'], 'a, b'],
      [{ any: 1 }, '{"any":1}'],
    ]) {
      const e = await only({ changes: { [FUTURE]: [null, value as never] } }, [
        dealType([fieldOf(FUTURE, 'x_new', 'aTypeOfTomorrow', 'New kind')]),
      ]);
      expect(values(e)).toEqual([['—', text]]);
      m?.unmount();
      m = undefined;
    }
  });
});

// The related records of the timeline in the page: their entries, the two events, the buttons, the
// states of a source and one `useRecords` call per visible source.
import type { ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
  type TypePlans,
} from '../../src';
import { timelineBlock } from '../../src/blocks/timeline/definition.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { click } from '../list/helpers.tsx';
import {
  comment,
  DEAL,
  dealType,
  HIDDEN,
  recordsFeed,
  refusal,
  type TimelineRuntime,
  timelineRuntime,
  withRates,
} from './helpers.tsx';
import {
  CALL,
  CALL_DATE,
  CALL_DEAL,
  CALL_OTHER,
  CALL_PLANNED,
  CALL_TITLE,
  callRow,
  callSource,
  callType,
} from './related.fixtures.ts';

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(() => loadBlock(timelineBlock));

let m: Mounted | undefined;
afterEach(async () => {
  m?.unmount();
  m = undefined;
  await i18n.changeLanguage('en');
  vi.restoreAllMocks();
});

const emit = vi.fn();
async function show(
  rt: TimelineRuntime,
  settings: object = {},
  runtime = rt.runtime(),
  leads?: (event: string) => boolean,
) {
  m ??= mount();
  await m.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary
        registry={registry}
        emit={emit}
        {...(leads ? { leads } : {})}
        node={{
          id: 'node-1',
          type: 'timeline',
          v: 2,
          settings: { typeId: DEAL, recordId: { var: 'page.deal' }, ...settings },
        }}
      />
    </BlockRuntimeContext.Provider>,
  );
  return m.host;
}

const types = (call: ResolvedRecordType = callType()) => [dealType(), call];
const ids = (h: HTMLElement) =>
  [...h.querySelectorAll<HTMLElement>('ol > [data-slot="timeline-entry"]')].map(
    (e) => e.dataset.entryId,
  );
const failed = (h: HTMLElement) => [
  ...h.querySelectorAll<HTMLElement>('[data-slot="timeline-failed"]'),
];
const adds = (h: HTMLElement) => [
  ...h.querySelectorAll<HTMLElement>('[data-slot="timeline-add"] button'),
];
const also = callSource({ fieldId: CALL_OTHER });

describe('a related entry', () => {
  it('shows its title, the label as a button that emits openRelated, and a planned date', async () => {
    emit.mockClear();
    const rt = timelineRuntime({
      types: types(),
      comments: [comment('c1', 1)],
      records: { [CALL_DEAL]: recordsFeed([callRow('rec-1', '2027-01-15T09:30:00.000Z')]) },
    });
    const h = await show(rt, { related: [callSource()] });
    // The planned one is newer than the comment of December 2026.
    expect(ids(h)).toEqual(['related-0-rec-1', 'c1']);
    const item = h.querySelector('[data-entry-id="related-0-rec-1"]');
    expect(item?.getAttribute('data-kind')).toBe('related');
    expect(item?.querySelector('[data-slot="timeline-title"]')?.textContent).toBe('Subject rec-1');
    expect(item?.querySelector('time')?.getAttribute('datetime')).toBe('2027-01-15T09:30:00.000Z');
    const open = item?.querySelector('[data-slot="timeline-open"]');
    expect(open?.classList.contains('min-h-9')).toBe(true);
    expect(open?.textContent).toBe('Label rec-1');
    await click(open);
    expect(emit.mock.calls).toEqual([['openRelated', { id: 'rec-1', typeId: CALL }]]);
  });

  it('is named by its own label field while the labels do not have it, and "Open" without one', async () => {
    const call = { ...callType(), labelFieldId: CALL_TITLE };
    const rows = [callRow('new-1', '2027-01-15T09:30:00.000Z')];
    const rt = timelineRuntime({
      types: types(call),
      records: { [CALL_DEAL]: recordsFeed(rows) },
    });
    const settings = { related: [callSource({ titleFieldId: undefined })] };
    const name = (h: HTMLElement) => h.querySelector('[data-slot="timeline-open"]')?.textContent;
    // `records.labels` answers nothing for an id that does not begin with "rec-".
    expect(name(await show(rt, settings))).toBe('Subject new-1');
    // A label field the user does not see names nothing.
    call.fields = call.fields.filter((f) => f.id !== CALL_TITLE);
    m?.unmount();
    m = undefined;
    expect(name(await show(rt, settings))).toBe('Open');
  });

  it('is plain text, and its page has no add button, where the events lead nowhere', async () => {
    const rows = [callRow('rec-1', '2027-01-15T09:30:00.000Z'), callRow('new-1', null)];
    const rt = timelineRuntime({
      types: types(),
      records: { [CALL_DEAL]: recordsFeed(rows) },
    });
    const settings = {
      related: [callSource()],
      add: [{ label: { en: 'Log call' }, typeId: CALL, value: 'call' }],
    };
    const without = (event: string) => (e: string) => e !== event;
    const label = (h: HTMLElement) =>
      h.querySelector('[data-entry-id="related-0-rec-1"] [data-slot="timeline-label"]');
    const opens = (h: HTMLElement) => h.querySelectorAll('[data-slot="timeline-open"]').length;

    let h = await show(rt, settings, rt.runtime(), without('openRelated'));
    expect([label(h)?.textContent, opens(h), adds(h).length]).toEqual(['Label rec-1', 0, 1]);
    expect(h.textContent).not.toContain('Open');
    h = await show(rt, settings, rt.runtime(), without('add'));
    expect(label(h)).toBeNull();
    expect(opens(h)).toBeGreaterThan(0);
    expect(h.querySelector('[data-slot="timeline-add"]')).toBeNull();
    // Both bound: both are there.
    h = await show(rt, settings, rt.runtime(), () => true);
    expect(opens(h)).toBeGreaterThan(0);
    expect(adds(h).map((b) => b.textContent)).toEqual(['Log call']);
  });

  it('takes the type name without a title, and shows a date without a time', async () => {
    const rt = timelineRuntime({
      types: types(),
      records: {
        [CALL_DEAL]: recordsFeed([callRow('rec-1', null, { [CALL_PLANNED]: '2026-12-15' })]),
      },
    });
    const h = await show(rt, {
      related: [callSource({ dateFieldId: CALL_PLANNED, titleFieldId: undefined })],
    });
    expect(h.querySelector('[data-slot="timeline-title"]')?.textContent).toBe('Call');
    expect(h.querySelector('time')?.textContent).toBe('Dec 15, 2026');
  });

  it('shows an amount as title as it is stored, without a converted one', async () => {
    const call = callType();
    Object.assign(call.fields.find((f) => f.id === CALL_TITLE) as object, { type: 'money' });
    const row = callRow('rec-1', '2026-12-15T09:00:00.000Z');
    const values = { ...row.values, [CALL_TITLE]: { amount: 1050, currency: 'EUR' } };
    const rt = timelineRuntime({
      types: types(call),
      records: { [CALL_DEAL]: recordsFeed([{ ...row, values }]) },
    });
    const h = await show(rt, { related: [callSource()] }, withRates(rt.runtime()).runtime);
    expect(h.querySelector('[data-slot="timeline-title"]')?.textContent).toBe('€10.50');
  });

  it('shows a field type nobody here knows as plain text', async () => {
    const call = callType();
    const title = call.fields.find((f) => f.id === CALL_TITLE);
    Object.assign(title as object, { type: 'somethingNew' });
    const rt = timelineRuntime({
      types: types(call),
      records: { [CALL_DEAL]: recordsFeed([callRow('rec-1', '2026-12-15T09:00:00.000Z')]) },
    });
    const h = await show(rt, { related: [callSource()] });
    expect(h.querySelector('[data-slot="timeline-title"]')?.textContent).toBe('Subject rec-1');
  });

  it('shows while the comments load, and a version 1 node shows as before', async () => {
    const rt = timelineRuntime({
      types: types(),
      records: { [CALL_DEAL]: recordsFeed([callRow('rec-1', '2026-12-15T09:00:00.000Z')]) },
    });
    rt.comments.loading = true;
    const h = await show(rt, { related: [callSource()] });
    expect(ids(h)).toEqual(['related-0-rec-1']);
    expect(h.querySelector('[data-slot="timeline-loading"]')).not.toBeNull();
    m?.unmount();
    m = undefined;
    const old = timelineRuntime({ comments: [comment('c1', 1)] });
    const h2 = await show(old);
    expect(ids(h2)).toEqual(['c1']);
    expect(old.askedRecords).toEqual([]);
    expect(adds(h2)).toEqual([]);
  });
});

describe('sources', () => {
  const dated = (field: string, n: number, hour: number) =>
    recordsFeed(
      Array.from({ length: n }, (_, i) =>
        callRow(`rec-${field.slice(-2)}-${i}`, `2026-12-${20 - i}T0${hour}:00:00.000Z`),
      ),
    );
  /** How often each query was asked, by its reference field and place. */
  const counts = (rt: TimelineRuntime) => {
    const out = new Map<string, number>();
    for (const q of rt.askedRecords) {
      const key = JSON.stringify(q);
      out.set(key, (out.get(key) ?? 0) + 1);
    }
    return [...out.values()];
  };

  it('reads five sources, one call each on every render, also of one type', async () => {
    const rt = timelineRuntime({ types: types() });
    const related = [callSource(), also, callSource(), also, callSource()];
    await show(rt, { related });
    expect(rt.askedRecords.length % 5).toBe(0);
    const renders = rt.askedRecords.length / 5;
    for (let i = 0; i < renders; i++) {
      expect(rt.askedRecords.slice(i * 5, i * 5 + 5).map((q) => q.typeId)).toEqual(
        Array(5).fill(CALL),
      );
    }
    expect(counts(rt)).toEqual([3 * renders, 2 * renders]);
  });

  it('keeps one call per visible source after one becomes hidden', async () => {
    const rt = timelineRuntime({ types: types() });
    const related = [callSource(), also];
    await show(rt, { related });
    const hidden = callType();
    hidden.fields = hidden.fields.filter((f) => f.id !== CALL_OTHER);
    rt.scope.recordTypes = types(hidden);
    rt.askedRecords.length = 0;
    await show(rt, { related });
    expect(rt.askedRecords.length).toBeGreaterThan(0);
    for (const q of rt.askedRecords) expect(JSON.stringify(q)).not.toContain(CALL_OTHER);
  });

  it.each([
    ['a hidden type', callSource({ typeId: HIDDEN })],
    ['a hidden date field', callSource({ dateFieldId: HIDDEN })],
  ])('asks nothing for %s', async (_, source) => {
    const rt = timelineRuntime({ types: types() });
    const h = await show(rt, { related: [source] });
    expect(rt.askedRecords).toEqual([]);
    expect(h.textContent).toContain('Nothing has happened yet.');
  });

  it('says a failed source in one line with "Try again" and hides nothing else', async () => {
    const records = recordsFeed([]);
    records.error = refusal('FORBIDDEN');
    const rt = timelineRuntime({
      types: types(),
      comments: [comment('c1', 1)],
      records: {
        [CALL_DEAL]: records,
        [CALL_OTHER]: recordsFeed([callRow('rec-2', '2026-12-01T09:00:00.000Z')]),
      },
    });
    const h = await show(rt, { related: [callSource(), also] });
    expect(failed(h).map((f) => f.dataset.feed)).toEqual(['related:0']);
    expect(failed(h)[0]?.textContent).toContain('The Call records could not be loaded.');
    expect(ids(h)).toEqual(['c1', 'related-1-rec-2']);
    await click(failed(h)[0]?.querySelector('button'));
    expect(records.refetch).toHaveBeenCalledTimes(1);
  });

  it('hides the loaded records of a source that is refused later, until it is read again', async () => {
    const records = recordsFeed([callRow('rec-1', '2026-12-15T09:00:00.000Z')]);
    const rt = timelineRuntime({
      types: types(),
      comments: [comment('c1', 1)],
      records: { [CALL_DEAL]: records },
    });
    const related = [callSource()];
    expect(ids(await show(rt, { related }))).toContain('related-0-rec-1');
    // A server that is away for a moment takes nothing away.
    records.error = refusal('INTERNAL');
    const h = await show(rt, { related });
    expect(ids(h)).toContain('related-0-rec-1');
    expect(failed(h)).toHaveLength(1);
    records.error = refusal('FORBIDDEN');
    await show(rt, { related });
    expect(ids(h)).toEqual(['c1']);
    expect(failed(h)).toHaveLength(1);
    // Another failure after the refusal does not give them back.
    records.error = refusal('INTERNAL');
    await show(rt, { related });
    expect(ids(h)).toEqual(['c1']);
    records.error = null;
    await show(rt, { related });
    expect(ids(h)).toContain('related-0-rec-1');
    expect(failed(h)).toHaveLength(0);
  });

  it('says that a computed date is being calculated, asks again and shows the records then', async () => {
    const records = recordsFeed([]);
    // As the server refuses a filter on a stored computed field that is not ready.
    const notReady = {
      ...refusal('VALIDATION'),
      issues: [{ path: 'filter', code: 'field_not_ready' }],
    };
    records.error = notReady;
    const rt = timelineRuntime({ types: types(), records: { [CALL_DEAL]: records } });
    const related = [callSource()];
    const filling = (h: HTMLElement) => h.querySelector('[data-slot="list-filling"]')?.textContent;
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const h = await show(rt, { related });
      expect(filling(h)).toMatch(/^This field is being calculated/);
      expect(failed(h)).toEqual([]);
      expect(h.querySelector('[data-slot="timeline-empty"]')).toBeNull();
      await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
      expect(records.refetch).toHaveBeenCalledTimes(1);
      // The new try has no answer yet: neither an error nor skeleton lines in between.
      Object.assign(records, { error: null, loading: true });
      await show(rt, { related });
      expect(filling(h)).toMatch(/^This field is being calculated/);
      expect(h.querySelector('[data-slot="timeline-loading"]')).toBeNull();
      const rows = [callRow('rec-1', '2026-12-15T09:00:00.000Z')];
      Object.assign(records, { loading: false, entries: rows });
      await show(rt, { related });
      expect(filling(h)).toBeUndefined();
      expect(ids(h)).toEqual(['related-0-rec-1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves out a source whose date is computed on read: the server cannot sort by it', async () => {
    const dated = (mode: 'read' | 'job') => ({
      computed: { [CALL_DATE]: { plan: {} as never, mode } },
      defaults: {},
      showWhen: {},
      rules: [],
    });
    const rt = timelineRuntime({ types: types() });
    const withPlans = (plans: TypePlans | null) => ({
      ...rt.runtime(),
      formulas: {
        usePlans: () => plans,
        useComputed: () => ({ values: {}, loading: false, error: null }),
      },
    });
    const related = [callSource(), callSource({ dateFieldId: CALL_PLANNED })];
    const h = await show(rt, { related }, withPlans(dated('read')));
    expect(rt.askedRecords.length).toBeGreaterThan(0);
    for (const q of rt.askedRecords) expect(q.sort?.[0]?.field).toBe(CALL_PLANNED);
    expect(failed(h)).toEqual([]);
    // One that is stored, or whose mode is not known yet, is asked.
    for (const plans of [dated('job'), null]) {
      rt.askedRecords.length = 0;
      await show(rt, { related }, withPlans(plans));
      expect(rt.askedRecords.map((q) => q.sort?.[0]?.field)).toContain(CALL_DATE);
    }
  });

  it('loads the next page of the one feed the merge names', async () => {
    const first = dated(CALL_DEAL, 8, 1);
    first.page = 5;
    const second = dated(CALL_OTHER, 3, 2);
    const rt = timelineRuntime({
      types: types(),
      records: { [CALL_DEAL]: first, [CALL_OTHER]: second },
    });
    const h = await show(rt, { related: [callSource(), also], pageSize: 5 });
    expect(ids(h)).toHaveLength(5);
    await click(h.querySelector('[data-slot="timeline-more"]'));
    await click(h.querySelector('[data-slot="timeline-more"]'));
    expect(first.loadMore).toHaveBeenCalledTimes(1);
    expect(second.loadMore).not.toHaveBeenCalled();
    expect(ids(h)).toHaveLength(11);
    expect(h.querySelector('[data-slot="timeline-more"]')).toBeNull();
  });
});

describe('the add buttons', () => {
  const add = [
    { label: { en: 'Log a call' }, typeId: CALL, value: 'call' },
    { label: { en: 'Log a note' }, typeId: CALL },
    { label: { en: 'Elsewhere' }, typeId: HIDDEN },
  ];

  it('stand in the head for a type the user may create, and emit its value', async () => {
    emit.mockClear();
    const rt = timelineRuntime({ types: types() });
    const h = await show(rt, { add });
    expect(adds(h).map((b) => b.textContent)).toEqual(['Log a call', 'Log a note']);
    expect(h.querySelector('h3')?.parentElement?.contains(adds(h)[0] as Node)).toBe(true);
    for (const b of adds(h)) await click(b);
    expect(emit.mock.calls).toEqual([
      ['add', { typeId: CALL, value: 'call' }],
      ['add', { typeId: CALL, value: null }],
    ]);
  });

  // Seen in a browser at 390 px (TUI09S11): the label ran out of the card and the page scrolled.
  it('wrap a long label inside the card and stay as high as a finger needs', async () => {
    const h = await show(timelineRuntime({ types: types() }), { add });
    const head = h.querySelector('[data-slot="timeline-add"]');
    expect(head?.classList.contains('max-w-full')).toBe(true);
    for (const b of adds(h)) {
      for (const c of ['whitespace-normal', 'max-w-full', 'h-auto', 'min-h-9']) {
        expect(b.classList.contains(c), c).toBe(true);
      }
      for (const c of ['whitespace-nowrap', 'h-9']) expect(b.classList.contains(c), c).toBe(false);
    }
  });

  it('are absent without the create right', async () => {
    const rt = timelineRuntime({ types: types(callType(false)) });
    const h = await show(rt, { add });
    expect(h.querySelector('[data-slot="timeline-add"]')).toBeNull();
  });
});

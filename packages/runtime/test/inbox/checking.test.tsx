// A file that is being checked is read again by itself (TUI17, the exception of spec QU17.3): when,
// how often, and when not.
import type { InboxFile, InboxFilesState } from '@erp/blocks';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHECKING_GAPS_MS } from '../../src/data/inbox/checking.ts';
import { createRuntimeQueryClient } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import { mountInbox, setVisible } from './mount-inbox.tsx';
import { ALL_FEATURES, createStandIn } from './stand-in.ts';

const HOUR = 3_600_000;
const ALL_GAPS = CHECKING_GAPS_MS.reduce<number>((sum, gap) => sum + gap, 0);

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T09:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const file = (id: string, status: InboxFile['status'] = 'scanning'): InboxFile => ({
  id,
  name: `${id}.png`,
  size: 10,
  contentType: 'image/png',
  status,
  createdAt: '2026-12-23T08:59:00.000Z',
});

/** A message for each list of files, and a page that shows the files of all of them. */
function setUp(...lists: InboxFile[][]) {
  // With the feed on nothing else is polled either.
  const s = createStandIn({ features: [...ALL_FEATURES, 'changes.feed'] });
  const conversation = s.addConversation(s.addLead('Ada'), 'whatsapp');
  const ids = lists.map((files) => s.addMessage(conversation, { files }));
  const open = async (options: Parameters<typeof mountInbox>[2] = {}) => {
    const m = await mountInbox(
      s,
      (inbox) => ids.map((id) => inbox.useFiles?.(id) as InboxFilesState),
      options,
    );
    mounted = m;
    return m;
  };
  const reads = (id?: string) =>
    s.calls.filter(
      (c) =>
        c.procedure === 'files.info' &&
        (id === undefined || (c.input as { recordId: string }).recordId === id),
    ).length;
  return { s, ids, message: ids[0] as string, open, reads };
}
const setOnline = (online: boolean) => act(async () => onlineManager.setOnline(online));

it('is ready at the second further read, and then nothing is read any more', async () => {
  const { s, message, open, reads } = setUp([file('a'), file('b', 'clean')]);
  const m = await open();
  s.forget();
  await tick(4_900);
  expect(reads()).toBe(0);
  await tick(200);
  expect(reads()).toBe(1);
  expect(m.now()[0]?.files[0]?.status).toBe('scanning');
  s.setFile(message, 'a', 'clean');
  await tick(9_800);
  expect(reads()).toBe(1);
  await tick(200);
  expect(reads()).toBe(2);
  expect(m.now()[0]?.files.map((f) => f.status)).toEqual(['clean', 'clean']);
  await tick(HOUR);
  expect(s.count()).toBe(2);
});

it('is read eight times in about ten minutes when it never becomes ready, and stays as it is', async () => {
  const { s, open, reads } = setUp([file('a')]);
  const m = await open();
  s.forget();
  expect(CHECKING_GAPS_MS).toHaveLength(8);
  expect(ALL_GAPS).toBeGreaterThan(9 * 60_000);
  expect(ALL_GAPS).toBeLessThan(11 * 60_000);
  for (const [n, gap] of CHECKING_GAPS_MS.entries()) {
    await tick(gap - 100);
    expect(reads(), `before read ${n + 1}`).toBe(n);
    await tick(110);
    expect(reads(), `read ${n + 1}`).toBe(n + 1);
  }
  await tick(HOUR);
  expect(s.count()).toBe(8);
  expect(m.now()[0]).toMatchObject({ status: 'success', error: null });
  expect(m.now()[0]?.files[0]?.status).toBe('scanning');
});

it('of the states only `scanning` is read again', async () => {
  const { s, open } = setUp([
    file('a', 'clean'),
    file('b', 'infected'),
    file('c', 'failed'),
    file('d', 'uploading'),
  ]);
  await open();
  s.forget();
  await tick(HOUR);
  expect(s.count()).toBe(0);
});

it('a read that only fails counts, and the next one follows', async () => {
  const { s, message, open, reads } = setUp([file('a')]);
  const m = await open();
  s.forget();
  s.failNext('files.info');
  await tick(5_010);
  expect(reads()).toBe(1);
  expect(m.now()[0]).toMatchObject({ status: 'success', files: [{ status: 'scanning' }] });
  s.setFile(message, 'a', 'infected');
  await tick(10_010);
  expect(reads()).toBe(2);
  expect(m.now()[0]).toMatchObject({ error: null, files: [{ status: 'infected' }] });
});

it('a hidden page reads nothing, and once on its return when a read was due', async () => {
  const { s, open, reads } = setUp([file('a')]);
  await open();
  s.forget();
  await setVisible(false);
  await tick(HOUR);
  expect(reads()).toBe(0);
  await setVisible(true);
  await flush();
  expect(reads()).toBe(1);
  // The read on the return was the first of the eight.
  await tick(9_900);
  expect(reads()).toBe(1);
  await tick(HOUR);
  expect(reads()).toBe(8);
});

it('looking away and back before a read is due reads nothing', async () => {
  const { s, open, reads } = setUp([file('a')]);
  await open();
  s.forget();
  await setVisible(false);
  await tick(2_000);
  await setVisible(true);
  await tick(2_900);
  expect(reads()).toBe(0);
  await tick(200);
  expect(reads()).toBe(1);
});

it('a device that is offline reads nothing; a connection that comes and goes adds no read', async () => {
  const { s, open, reads } = setUp([file('a')]);
  await open();
  s.forget();
  await setOnline(false);
  await tick(HOUR);
  expect(reads()).toBe(0);
  await setOnline(true);
  await flush();
  expect(reads()).toBe(1);
  for (let k = 0; k < 20; k += 1) {
    await setOnline(false);
    await setOnline(true);
    await flush();
  }
  expect(reads()).toBe(1);
  await tick(HOUR);
  expect(reads()).toBe(8);
});

it('offline nothing is asked for either where queries run without a connection', async () => {
  const { s, open, reads } = setUp([file('a')]);
  // As `serveOffline` sets it for an app with offline use.
  const client = createRuntimeQueryClient({ feed: true });
  const { queries } = client.getDefaultOptions();
  client.setDefaultOptions({ queries: { ...queries, networkMode: 'always' } });
  await open({ client });
  s.forget();
  await setOnline(false);
  await tick(HOUR);
  expect(reads()).toBe(0);
  await setOnline(true);
  await flush();
  expect(reads()).toBe(1);
});

it('nothing is read once the block is gone', async () => {
  const { s, open } = setUp([file('a')]);
  const m = await open();
  await tick(5_010);
  await m.unmount();
  mounted = undefined;
  s.forget();
  await setVisible(false);
  await setVisible(true);
  await tick(HOUR);
  expect(s.count()).toBe(0);
});

it('two messages are read each for itself', async () => {
  const { s, ids, open, reads } = setUp([file('a')], [file('b')], [file('c', 'clean')]);
  const [one, two, three] = ids as [string, string, string];
  await open();
  s.forget();
  await tick(5_010);
  expect([reads(one), reads(two), reads(three)]).toEqual([1, 1, 0]);
  s.setFile(one, 'a', 'clean');
  await tick(HOUR);
  expect([reads(one), reads(two), reads(three)]).toEqual([2, 8, 0]);
});

it('a message that stands twice is read as one, with one timer', async () => {
  const { s, message, open, reads } = setUp([file('a')]);
  const timers = vi.spyOn(globalThis, 'setTimeout');
  const gaps: readonly unknown[] = CHECKING_GAPS_MS;
  const started = () => timers.mock.calls.map(([, ms]) => ms).filter((ms) => gaps.includes(ms));
  await open({ beside: (inbox) => void inbox.useFiles?.(message) });
  expect(started()).toEqual([5_000]);
  s.forget();
  await tick(HOUR);
  expect(reads()).toBe(8);
  expect(started()).toEqual(gaps);
});

it('a message that stood twice is read on when one of the two goes', async () => {
  const { s, message, open, reads } = setUp([file('a')]);
  let isTwice = true;
  const m = await open({ beside: (inbox) => void inbox.useFiles?.(isTwice ? message : null) });
  s.forget();
  await tick(5_010);
  isTwice = false;
  await m.setAccess({});
  expect(reads()).toBe(1);
  await tick(HOUR);
  expect(reads()).toBe(8);
});

it('nothing is read once the field is hidden from the member', async () => {
  const { s, open, reads } = setUp([file('a')]);
  const m = await open();
  await tick(5_010);
  s.forget();
  await m.setAccess({ inbox_message: { hide: ['attachments'] } });
  expect(m.now()[0]?.files).toEqual([]);
  await tick(HOUR);
  expect(reads()).toBe(0);
});

it.each(['NOT_FOUND', 'FORBIDDEN'])(
  'nothing is read after a further read is refused with %s',
  async (code) => {
    const { s, open, reads } = setUp([file('a')]);
    const m = await open();
    s.forget();
    s.refuseNext('files.info', code);
    await tick(5_010);
    expect(reads()).toBe(1);
    expect(m.now()[0]).toMatchObject({ status: 'error', files: [], error: { code } });
    await tick(HOUR);
    expect(reads()).toBe(1);
  },
);

it('a feed that has everything read again and again adds hardly a read to its own', async () => {
  const { s, open, reads } = setUp([file('a')]);
  const m = await open();
  s.forget();
  for (let k = 1; k <= 60; k += 1) {
    await act(async () => s.feed(m.client, { all: true }));
    await tick(15_000);
    expect(reads()).toBeGreaterThanOrEqual(k);
  }
  // Its 60, and those after 5 and 10 s: the third gap is longer than its own.
  expect(reads()).toBe(62);
});

it('the count starts anew with an answer of the feed, `refetch` and a new opening', async () => {
  const { s, open, reads } = setUp([file('a')]);
  const m = await open();
  await tick(HOUR);
  const nineReads = async (start: () => Promise<unknown>) => {
    s.forget();
    await start();
    await flush();
    expect(reads()).toBe(1);
    await tick(5_010);
    expect(reads()).toBe(2);
    await tick(HOUR);
    expect(reads()).toBe(9);
  };
  await nineReads(() => act(async () => s.feed(m.client, { all: true })));
  await nineReads(() => act(async () => m.now()[0]?.refetch()));
  await m.unmount();
  await nineReads(() => open({ client: m.client }));
});

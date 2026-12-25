// How the polled newest page goes into the rows loaded before (spec QU17.3): nothing shown is
// lost, nothing gone stays, and the list starts again where it must.
import type { InboxLeadFilter } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mergeNewest,
  type Order,
  type Page,
  type Pages,
  withItem,
} from '../../src/data/inbox/pages.ts';
import { clearRuntimeCache } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import { type MountedInbox, mountInbox, setVisible } from './mount-inbox.tsx';
import { ALL_FEATURES, COLLEAGUE, createStandIn, MEMBER, type StandIn } from './stand-in.ts';

let mounted: { unmount(): Promise<void> } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T09:00:00.000Z') });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});
const keep = <R,>(m: MountedInbox<R>): MountedInbox<R> => {
  mounted = m;
  return m;
};
const run = async (fn: () => void): Promise<void> => {
  await act(async () => fn());
  await flush();
};
/** Past the 30-second poll. */
const poll = () => tick(30_100);

/** A lead with `n` incoming messages `m0` (oldest) to `m<n-1>`, a second apart. */
function withMessages(n: number, features: readonly string[] = ALL_FEATURES) {
  const s = createStandIn({ features });
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, 'email');
  const write = (from: number, to: number, at: number) => {
    for (let k = from; k < to; k += 1) {
      s.addMessage(conversation, { body: `m${k}`, at: at + (k - from) * 1_000 });
    }
  };
  write(0, n, Date.now() - 3_600_000);
  return { s, lead, conversation, write };
}
const bodies = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, k) => `m${from + k}`);

describe('the messages of a lead', () => {
  const open = async (s: StandIn, lead: string) => {
    const m = keep(await mountInbox(s, (i) => i.useTimeline(lead)));
    const shown = () =>
      m.now().messages.map((x) => {
        const { lead: _, ...row } = { lead, ...x.row };
        return String(Object.values(row.values).find((v) => /^(m\d+|draft)$/.test(String(v))));
      });
    return { m, shown };
  };

  it('are read 50 at a time and shown oldest first', async () => {
    const { s, lead } = withMessages(120);
    const { m, shown } = await open(s, lead);
    expect(shown()).toEqual(bodies(70, 120));
    await run(() => m.now().loadOlder());
    expect(shown()).toEqual(bodies(20, 120));
    await run(() => m.now().loadOlder());
    expect(shown()).toEqual(bodies(0, 120));
    expect(m.now()).toMatchObject({ hasOlder: false, loadingOlder: false });
    const reads = s.count();
    await run(() => m.now().loadOlder());
    expect(s.count()).toBe(reads);
    expect(s.calls.map((c) => (c.input as { limit: number }).limit)).toEqual([50, 50, 50]);
  });

  it('lose none when a new one comes with two pages loaded', async () => {
    const { s, lead, write } = withMessages(120);
    const { m, shown } = await open(s, lead);
    await run(() => m.now().loadOlder());
    write(120, 121, Date.now());
    s.forget();
    await poll();
    expect(s.count('inbox.leads.timeline')).toBe(1);
    // `m70` fell off the end of the newest page and is still there.
    expect(shown()).toEqual(bodies(20, 121));
    // The next older page goes on where the loaded ones end.
    await run(() => m.now().loadOlder());
    expect(shown()).toEqual(bodies(0, 121));
  });

  it('start again after 60 new ones in a hidden time, and all can be read', async () => {
    const { s, lead, write } = withMessages(120);
    const { m, shown } = await open(s, lead);
    await run(() => m.now().loadOlder());
    await setVisible(false);
    write(120, 180, Date.now());
    await tick(600_000);
    expect(shown()).toEqual(bodies(20, 120));
    await run(() => focusManager.setFocused(true));
    // The page and the rows before it leave a gap of 10: the rows start again at the top.
    expect(shown()).toEqual(bodies(130, 180));
    for (let k = 0; k < 3; k += 1) await run(() => m.now().loadOlder());
    expect(shown()).toEqual(bodies(0, 180));
  });

  it('a discarded draft goes, and a page that got shorter for it stays whole', async () => {
    const { s, lead, conversation } = withMessages(60);
    const draft = s.addDraft(conversation, 'draft');
    const { m, shown } = await open(s, lead);
    expect(shown()).toEqual([...bodies(11, 60), 'draft']);
    await run(() => m.now().loadOlder());
    s.colleagueDiscards(draft);
    await poll();
    expect(shown()).toEqual(bodies(0, 60));
  });

  it('a message removed at the very end of the newest page goes too', async () => {
    const { s, lead } = withMessages(60);
    const { m, shown } = await open(s, lead);
    const oldest = m.now().messages[0]?.row.id as string;
    s.colleagueDiscards(oldest);
    await poll();
    // The page reaches one further down now, to `m9`; `m10` lay inside its range.
    expect(shown()).toEqual(['m9', ...bodies(11, 60)]);
  });

  it('go when the rights change, and only the newest page is read again', async () => {
    const { s, lead } = withMessages(120);
    const { m, shown } = await open(s, lead);
    await run(() => m.now().loadOlder());
    const release = s.holdNext('inbox.leads.timeline');
    // This one is the poll under the old rights; the next is under the new ones.
    const releaseNew = s.holdNext('inbox.leads.timeline');
    s.newRights();
    await poll();
    expect(m.now()).toMatchObject({ status: 'pending', messages: [] });
    // The answer of the read before arrives late: nothing of it may show.
    await run(release);
    expect(m.now()).toMatchObject({ status: 'pending', messages: [] });
    await run(releaseNew);
    expect(shown()).toEqual(bodies(70, 120));
  });

  it('a new conversation makes the cursor invalid: all stay until the pages are read anew', async () => {
    const { s, lead } = withMessages(170);
    const { m, shown } = await open(s, lead);
    await run(() => m.now().loadOlder());
    const second = s.addConversation(lead, 'whatsapp');
    s.addMessage(second, { body: 'm170' });
    const release = s.holdNext('inbox.leads.timeline');
    const releaseTop = s.holdNext('inbox.leads.timeline');
    s.forget();
    await run(() => m.now().loadOlder());
    expect(m.now().loadingOlder).toBe(true);
    await run(release);
    expect(shown()).toEqual(bodies(70, 170));
    await run(releaseTop);
    expect(m.now()).toMatchObject({ loadingOlder: false, error: null, hasOlder: true });
    expect(shown()).toEqual(bodies(21, 171));
    await run(() => m.now().loadOlder());
    expect(shown()).toEqual(bodies(0, 171));
  });

  it('the feed’s `all` reads the older pages again as well', async () => {
    const { s, lead } = withMessages(120, [...ALL_FEATURES, 'changes.feed']);
    const { m, shown } = await open(s, lead);
    await run(() => m.now().loadOlder());
    s.colleagueDiscards(m.now().messages[5]?.row.id as string);
    s.forget();
    await run(() => s.feed(m.client, { all: true }));
    expect(shown()).toEqual(['m19', ...bodies(20, 25), ...bodies(26, 120)]);
    // Only one page loaded: the newest page alone.
    await m.unmount();
    const other = withMessages(120, [...ALL_FEATURES, 'changes.feed']);
    const { m: n } = await open(other.s, other.lead);
    other.s.forget();
    await run(() => other.s.feed(n.client, { reset: true }));
    expect(other.s.count()).toBe(1);
  });

  it('the feed’s `all` during the load of an older page reads all of them again after it', async () => {
    const { s, lead } = withMessages(170, [...ALL_FEATURES, 'changes.feed']);
    const { m, shown } = await open(s, lead);
    await run(() => m.now().loadOlder());
    const release = s.holdNext('inbox.leads.timeline');
    await run(() => m.now().loadOlder());
    // `m75` of the second page goes while the third is on its way.
    s.colleagueDiscards(m.now().messages[5]?.row.id as string);
    await run(() => s.feed(m.client, { all: true }));
    await run(release);
    expect(shown()).not.toContain('m75');
    // The press is not lost either.
    expect(m.now().loadingOlder).toBe(false);
    expect(shown().length).toBeGreaterThan(100);
    expect(shown()).toEqual(
      bodies(0, 170)
        .filter((b) => b !== 'm75')
        .slice(-shown().length),
    );
  });

  it('are gone at once when an older page is refused as not the member’s any more', async () => {
    const { s, lead } = withMessages(120);
    const { m, shown } = await open(s, lead);
    s.hideLead(lead);
    await run(() => m.now().loadOlder());
    expect(m.now()).toMatchObject({
      status: 'error',
      hasOlder: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(shown()).toEqual([]);
  });

  it('cause no complaint of React or React Query', async () => {
    const complaints = vi.spyOn(console, 'error');
    const { s, lead } = withMessages(120);
    const { m } = await open(s, lead);
    await run(() => m.now().loadOlder());
    await poll();
    expect(complaints).not.toHaveBeenCalled();
    complaints.mockRestore();
  });

  it('an older page that fails says so and keeps what is shown; another press reads it', async () => {
    const { s, lead } = withMessages(120);
    const { m, shown } = await open(s, lead);
    s.failNext('inbox.leads.timeline');
    await run(() => m.now().loadOlder());
    expect(m.now()).toMatchObject({
      status: 'success',
      loadingOlder: false,
      hasOlder: true,
      error: { refusal: 'INTERNAL_SERVER_ERROR' },
    });
    expect(shown()).toEqual(bodies(70, 120));
    await run(() => m.now().loadOlder());
    expect(m.now().error).toBeNull();
    expect(shown()).toEqual(bodies(20, 120));
  });

  it('all pages that could not be read again are read by the next press, and the error ends', async () => {
    for (const [messages, hasOlder] of [
      [80, false],
      [170, true],
    ] as const) {
      const { s, lead } = withMessages(messages, [...ALL_FEATURES, 'changes.feed']);
      const { m, shown } = await open(s, lead);
      await run(() => m.now().loadOlder());
      const before = shown();
      expect(m.now().hasOlder).toBe(hasOlder);
      // A message of the second page goes; the feed says so, and the newest page alone is read.
      s.colleagueDiscards(m.now().messages[5]?.row.id as string);
      const page = s.holdNext('inbox.leads.timeline');
      s.failNext('inbox.leads.timeline');
      await run(() => s.feed(m.client, { all: true }));
      await run(page);
      expect(m.now().error).toMatchObject({ refusal: 'INTERNAL_SERVER_ERROR' });
      expect(shown()).toEqual(before);
      // It fails once more: said again, and still not the end.
      s.failNext('inbox.leads.timeline');
      s.failNext('inbox.leads.timeline');
      await run(() => m.now().refetch());
      expect(m.now().error).not.toBeNull();

      await run(() => m.now().refetch());
      expect(m.now()).toMatchObject({ error: null, loadingOlder: false });
      // Whole pages are read: an older one takes the place of the row that is gone.
      const left = before.filter((_, k) => k !== 5);
      expect(shown()).toEqual(hasOlder ? ['m69', ...left] : left);
      await m.unmount();
    }
  });

  it('a further page that failed is read again too', async () => {
    const { s, lead } = withMessages(120);
    const { m, shown } = await open(s, lead);
    s.failNext('inbox.leads.timeline');
    await run(() => m.now().loadOlder());
    expect(m.now().error).not.toBeNull();
    await run(() => m.now().refetch());
    expect(m.now().error).toBeNull();
    expect(shown()).toEqual(bodies(20, 120));
  });

  it('a poll and an older page that cross lose nothing', async () => {
    const { s, lead, write } = withMessages(120);
    const { m, shown } = await open(s, lead);
    const releaseOlder = s.holdNext('inbox.leads.timeline');
    await run(() => m.now().loadOlder());
    write(120, 123, Date.now());
    await poll();
    expect(shown()).toEqual(bodies(70, 123));
    await run(releaseOlder);
    expect(shown()).toEqual(bodies(20, 123));
  });

  it('an older page of rows that started again meanwhile is not put below a gap', async () => {
    const { s, lead, write } = withMessages(120);
    const { m, shown } = await open(s, lead);
    const releaseOlder = s.holdNext('inbox.leads.timeline');
    await run(() => m.now().loadOlder());
    write(120, 180, Date.now());
    await poll();
    expect(shown()).toEqual(bodies(130, 180));
    // The page asked for before (`m20` to `m69`) is dropped, and the press reads the right one.
    await run(releaseOlder);
    expect(shown()).toEqual(bodies(80, 180));
  });
});

describe('the list of leads', () => {
  /** `n` leads `l0` (written to last) to `l<n-1>`, a minute apart. */
  function withLeads(n: number) {
    const s = createStandIn();
    const ids = Array.from({ length: n }, (_, k) => {
      const lead = s.addLead(`l${k}`);
      const conversation = s.addConversation(lead, k % 2 ? 'email' : 'whatsapp');
      s.addMessage(conversation, { at: Date.now() - (k + 1) * 60_000 });
      return { lead, conversation };
    });
    return { s, ids };
  }
  const open = async (s: StandIn, client?: MountedInbox<unknown>['client']) => {
    const m = keep(await mountInbox(s, (i) => i.useLeads(), client ? { client } : {}));
    return { m, shown: () => m.now().items.map((x) => x.row.id) };
  };
  const leadsOf = (ids: { lead: string }[]) => ids.map((x) => x.lead);

  it('is read 25 at a time; a lead that moves to the top stands there once', async () => {
    const { s, ids } = withLeads(60);
    const { m, shown } = await open(s);
    await run(() => m.now().loadMore());
    expect(shown()).toEqual(leadsOf(ids.slice(0, 50)));
    const moved = ids[40] as (typeof ids)[number];
    s.customerWrites(moved.conversation, 'again');
    await poll();
    const rest = ids.slice(0, 50).filter((x) => x !== moved);
    expect(shown()).toEqual(leadsOf([moved, ...rest]));
    expect(m.now().items[0]).toMatchObject({ lastMessagePreview: 'again', unreadCount: 2 });
  });

  it('a shared lead that moved is no bridge over a gap', async () => {
    // While the tab is hidden 30 leads nobody loaded write, and then the one shown first: it is
    // in both pages, and 6 of the 30 are in neither.
    const { s, ids } = withLeads(60);
    const { m, shown } = await open(s);
    await setVisible(false);
    for (const x of ids.slice(30, 60)) {
      vi.advanceTimersByTime(1_000);
      s.customerWrites(x.conversation);
    }
    vi.advanceTimersByTime(1_000);
    s.customerWrites((ids[0] as (typeof ids)[number]).conversation);
    await run(() => focusManager.setFocused(true));
    for (let k = 0; k < 2; k += 1) await run(() => m.now().loadMore());
    expect(m.now().hasMore).toBe(false);
    expect(new Set(shown())).toEqual(new Set(leadsOf(ids)));
    expect(shown()).toHaveLength(60);
  });

  it('keeps leads without a message at its end', async () => {
    const { s, ids } = withLeads(24);
    const silent = Array.from({ length: 6 }, (_, k) => s.addLead(`silent${k}`));
    const { m, shown } = await open(s);
    expect(shown()).toEqual([...leadsOf(ids), silent[0]]);
    await run(() => m.now().loadMore());
    s.customerWrites((ids[3] as (typeof ids)[number]).conversation);
    await poll();
    expect(shown()).toHaveLength(30);
    expect(shown().slice(-6)).toEqual(silent);
  });

  it('a changed filter starts at the top and is kept with the depth when the page is left', async () => {
    const { s, ids } = withLeads(60);
    const { m, shown } = await open(s);
    await run(() => m.now().loadMore());
    s.forget();
    await act(async () => m.now().setFilter({ channel: 'email', unreadOnly: false }));
    // Nothing of the other filter shows under this one.
    expect(m.now().filter).toEqual({ channel: 'email' });
    await flush();
    const emails = ids.filter((_, k) => k % 2 === 1);
    expect(shown()).toEqual(leadsOf(emails.slice(0, 25)));
    expect(s.calls.map((c) => c.input)).toEqual([{ filter: { channel: 'email' }, limit: 25 }]);
    await run(() => m.now().loadMore());
    expect(shown()).toEqual(leadsOf(emails));
    const { client } = m;
    await m.unmount();

    // Back on the page: all of it at once, and one read.
    s.forget();
    const back = await open(s, client);
    expect(back.m.now().filter).toEqual({ channel: 'email' });
    expect(back.shown()).toEqual(leadsOf(emails));
    expect(s.count()).toBe(1);
    await back.m.unmount();

    // After the cache let the rows go, down to the depth of before.
    await tick(600_000);
    s.forget();
    const later = await open(s, client);
    await flush();
    expect(later.shown()).toEqual(leadsOf(emails));
    expect(s.count()).toBe(2);
    await later.m.unmount();

    // Signing out forgets both.
    clearRuntimeCache();
    const next = await open(s, client);
    expect(next.m.now().filter).toEqual({});
    expect(next.shown()).toHaveLength(25);
  });

  it('`assignee: null` is a filter of its own', async () => {
    const s = createStandIn();
    const mine = s.addLead('mine', { assignee: MEMBER });
    const free = s.addLead('free');
    const { m, shown } = await open(s);
    const filters: [InboxLeadFilter, string[]][] = [
      [{ assignee: null }, [free]],
      [{ assignee: MEMBER }, [mine]],
      [{}, [mine, free]],
    ];
    for (const [filter, expected] of filters) {
      await run(() => m.now().setFilter(filter));
      expect(new Set(shown())).toEqual(new Set(expected));
    }
  });

  it('the unread list keeps every one of the leads written to at the same time', async () => {
    // Its order among equal times is not that of the other lists.
    const s = createStandIn();
    const at = Date.now() - 60_000;
    const ids = Array.from({ length: 40 }, (_, k) => {
      const lead = s.addLead(`l${k}`);
      s.addMessage(s.addConversation(lead, 'email'), { at });
      return lead;
    });
    const { m, shown } = await open(s);
    expect(shown()).toEqual(ids.slice(0, 25));
    await run(() => m.now().loadMore());
    await poll();
    expect(shown()).toEqual(ids);
    await run(() => m.now().setFilter({ unreadOnly: true }));
    const down = [...ids].reverse();
    expect(shown()).toEqual(down.slice(0, 25));
    await run(() => m.now().loadMore());
    await poll();
    expect(shown()).toEqual(down);
  });

  it('unread leads the member may not read leave no gap and no cursor', async () => {
    const s = createStandIn();
    const add = (k: number, hidden: boolean) => {
      const lead = s.addLead(`l${k}`, { hidden });
      s.addMessage(s.addConversation(lead, 'email'), { at: Date.now() - (k + 1) * 60_000 });
      return lead;
    };
    const ids = Array.from({ length: 60 }, (_, k) => ({ id: add(k, k % 2 === 0), k }));
    const readable = ids.filter(({ k }) => k % 2 === 1).map(({ id }) => id);
    const { m, shown } = await open(s);
    await run(() => m.now().setFilter({ unreadOnly: true }));
    expect(shown()).toEqual(readable.slice(0, 25));
    await run(() => m.now().loadMore());
    expect(shown()).toEqual(readable);
    expect(m.now().hasMore).toBe(false);
  });

  const MINE: InboxLeadFilter = { assignee: MEMBER, unreadOnly: true };
  /**
   * Unread leads of others above those of the member: the server looks through so many unread
   * leads for a page (25 here) and answers it empty, with a cursor, when none met the filter.
   */
  function withOthers(n: number, mine: number) {
    const s = createStandIn({ unreadScan: 25 });
    const add = (name: string, k: number, assignee: string) => {
      const lead = s.addLead(name, { assignee });
      s.addMessage(s.addConversation(lead, 'email'), { at: Date.now() - (k + 1) * 60_000 });
      return lead;
    };
    for (let k = 0; k < n; k += 1) add(`other${k}`, k, COLLEAGUE);
    const ids = Array.from({ length: mine }, (_, k) => add(`l${k}`, n + k, MEMBER));
    return { s, ids };
  }

  it('an empty page with a cursor goes on by itself until there is a row', async () => {
    const { s, ids } = withOthers(60, 10);
    const { m, shown } = await open(s);
    s.forget();
    await run(() => m.now().setFilter(MINE));
    // Two empty pages, and a short one with 10 rows.
    expect(s.count()).toBe(3);
    expect(m.now()).toMatchObject({ status: 'success', hasMore: false });
    expect(shown()).toEqual(ids);
    // The poll reads the first page only, and its emptiness takes nothing away.
    s.forget();
    await poll();
    expect(s.count()).toBe(1);
    expect(shown()).toEqual(ids);
  });

  it('it stops after three empty pages; a press reads on', async () => {
    const { s, ids } = withOthers(160, 3);
    const { m, shown } = await open(s);
    s.forget();
    await run(() => m.now().setFilter(MINE));
    expect(s.count()).toBe(3);
    expect(m.now()).toMatchObject({ status: 'success', items: [], hasMore: true });
    s.forget();
    await run(() => m.now().loadMore());
    expect(s.count()).toBe(3);
    expect(m.now()).toMatchObject({ items: [], hasMore: true, loadingMore: false });
    await run(() => m.now().loadMore());
    expect(shown()).toEqual(ids);
    expect(m.now().hasMore).toBe(false);
  });

  it('is pending, not empty, while it looks for a row', async () => {
    const { s } = withOthers(60, 10);
    const { m } = await open(s);
    s.holdNext('inbox.leads.list')();
    const release = s.holdNext('inbox.leads.list');
    await run(() => m.now().setFilter(MINE));
    expect(m.now()).toMatchObject({ status: 'pending', items: [] });
    await run(release);
    expect(m.now()).toMatchObject({ status: 'success' });
  });
});

describe('mergeNewest', () => {
  type Item = { row: RecordRow; at: string };
  const item = (id: string, at: string): Item => ({ row: { id } as RecordRow, at });
  const order: Order<Item> = { at: (i) => i.at, ties: 'asc' };
  const pages = (items: Item[], cursor: string | null = 'old'): Pages<Item> => ({
    items,
    cursor,
    count: 2,
  });
  const page = (items: Item[], nextCursor: string | null = 'new'): Page<Item> => ({
    items,
    nextCursor,
  });
  const ids = (p: Pages<Item>) => p.items.map((i) => i.row.id).join('');

  it('keeps by time, then by id in the server’s order', () => {
    const old = pages([item('a', '3'), item('b', '2'), item('c', '2'), item('d', '1')]);
    expect(ids(mergeNewest(old, page([item('a', '3'), item('b', '2')]), order))).toBe('abcd');
    // `b` stood before `c` and is gone.
    expect(ids(mergeNewest(old, page([item('a', '3'), item('c', '2')]), order))).toBe('acd');
    const down = { ...order, ties: 'desc' } as const;
    const other = pages([item('a', '3'), item('c', '2'), item('b', '2'), item('d', '1')]);
    expect(ids(mergeNewest(other, page([item('a', '3'), item('c', '2')]), down))).toBe('acbd');
  });

  it('goes on from the old end while rows of it are kept, else from the page’s', () => {
    const old = pages([item('a', '3'), item('b', '2')]);
    const kept = mergeNewest(old, page([item('z', '4'), item('a', '3')]), order);
    expect([ids(kept), kept.cursor]).toEqual(['zab', 'old']);
    const all = mergeNewest(old, page([item('a', '3'), item('b', '2')]), order);
    expect([ids(all), all.cursor]).toEqual(['ab', 'new']);
  });

  it('takes a page without a cursor for everything there is', () => {
    const old = pages([item('a', '3'), item('b', '2')]);
    expect(mergeNewest(old, page([item('a', '3')], null), order)).toEqual({
      items: [item('a', '3')],
      cursor: null,
      count: 1,
    });
    expect(mergeNewest(old, page([], null), order).items).toEqual([]);
  });

  it('starts again when no row stands where it stood', () => {
    const old = pages([item('a', '3'), item('b', '2')]);
    const next = mergeNewest(old, page([item('z', '9'), item('b', '8')]), order);
    expect(next).toEqual({ items: [item('z', '9'), item('b', '8')], cursor: 'new', count: 1 });
  });

  it('an empty page with a cursor changes nothing', () => {
    const old = pages([item('a', '3')]);
    expect(mergeNewest(old, page([]), order)).toBe(old);
  });

  it('one row goes to its place, and one below all of them is left to its page', () => {
    const old = [item('a', '3'), item('c', '2'), item('d', '1')];
    const put = (i: Item, o = order) => ids(pages(withItem(old, i, o)));
    expect(put(item('z', '4'))).toBe('zacd');
    expect(put(item('b', '2'))).toBe('abcd');
    expect(put(item('b', '2'), { ...order, ties: 'desc' })).toBe('acbd');
    // It moved: it does not stand there twice.
    expect(put(item('d', '4'))).toBe('dac');
    expect(put(item('e', '0'))).toBe('acd');
    expect(withItem([], item('e', '0'), order)).toEqual([item('e', '0')]);
  });
});

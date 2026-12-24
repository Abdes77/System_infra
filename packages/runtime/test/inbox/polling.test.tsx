// What the inbox reads in a quiet minute (KU17.1), and when it reads more: a message on its way, a
// change without and with the feed, a hidden tab.
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { type MountedInbox, mountInbox, setVisible } from './mount-inbox.tsx';
import {
  ALL_FEATURES,
  CONVERSATION_TYPE,
  changed,
  createStandIn,
  LEAD_TYPE,
  MESSAGE_TYPE,
  type StandIn,
} from './stand-in.ts';

const WITH_FEED = [...ALL_FEATURES, 'changes.feed'];
const MINUTE = 60_000;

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

/** A lead with `messages` incoming ones, a second apart. */
function withLead(features: readonly string[], messages = 3) {
  const s = createStandIn({ features });
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, 'email');
  for (let k = 0; k < messages; k += 1) {
    s.addMessage(conversation, { body: `m${k}`, at: Date.now() - (messages - k) * 1_000 });
  }
  return { s, lead, conversation };
}

const list = async (s: StandIn) => keep(await mountInbox(s, (i) => i.useLeads()));
/** Everything the page of one lead reads. */
const page = async (s: StandIn, lead: string, conversation: string) =>
  keep(
    await mountInbox(s, (i) => ({
      timeline: i.useTimeline(lead),
      lead: i.useLead(lead),
      conversations: i.useConversations(lead),
      reply: i.useReplyOptions(conversation),
    })),
  );

describe('a quiet minute (KU17.1)', () => {
  it('the list: 2 reads without the feed, 1 with it', async () => {
    for (const [features, reads] of [
      [ALL_FEATURES, 2],
      [WITH_FEED, 1],
    ] as const) {
      const { s } = withLead(features);
      const m = await list(s);
      expect(m.now().items).toHaveLength(1);
      expect(s.counts()).toEqual({ 'inbox.leads.list': 1 });
      s.forget();
      await tick(MINUTE);
      expect(s.counts()).toEqual({ 'inbox.leads.list': reads });
      await m.unmount();
    }
  });

  it('a lead: 2 reads of its messages without the feed, 1 with it, and nothing else', async () => {
    for (const [features, reads] of [
      [ALL_FEATURES, 2],
      [WITH_FEED, 1],
    ] as const) {
      const { s, lead, conversation } = withLead(features);
      const m = await page(s, lead, conversation);
      expect(s.counts()).toEqual({
        'inbox.leads.timeline': 1,
        'records.get': 1,
        'inbox.conversations.list': 1,
        'inbox.conversations.replyOptions': 1,
      });
      expect(m.now()).toMatchObject({
        timeline: { status: 'success', error: null, hasOlder: false },
        lead: { status: 'success', row: { id: lead } },
        conversations: { status: 'success', items: [{ row: { id: conversation } }] },
        reply: { status: 'success', options: { maySend: true } },
      });
      s.forget();
      await tick(MINUTE);
      expect(s.counts()).toEqual({ 'inbox.leads.timeline': reads });
      await m.unmount();
    }
  });

  it('the same with 500 messages loaded', async () => {
    for (const [features, reads] of [
      [ALL_FEATURES, 2],
      [WITH_FEED, 1],
    ] as const) {
      const { s, lead, conversation } = withLead(features, 500);
      const m = await page(s, lead, conversation);
      while (m.now().timeline.hasOlder) {
        await act(async () => m.now().timeline.loadOlder());
        await flush();
      }
      expect(m.now().timeline.messages).toHaveLength(500);
      s.forget();
      const before = m.now().timeline.messages;
      await tick(MINUTE);
      expect(s.counts()).toEqual({ 'inbox.leads.timeline': reads });
      expect(s.calls.every((c) => !(c.input as { cursor?: string }).cursor)).toBe(true);
      // Nothing changed, so nothing is given anew.
      expect(m.now().timeline.messages).toBe(before);
      await m.unmount();
    }
  }, 30_000);

  it('nothing in a hidden tab, and one read of the newest page when it is back', async () => {
    for (const features of [ALL_FEATURES, WITH_FEED]) {
      const { s, lead, conversation } = withLead(features);
      const m = await page(s, lead, conversation);
      await setVisible(false);
      s.forget();
      await tick(5 * MINUTE);
      expect(s.count()).toBe(0);
      await setVisible(true);
      await flush();
      expect(s.counts()).toEqual({ 'inbox.leads.timeline': 1 });
      await m.unmount();
    }
  });

  it('nothing on a page that shows no inbox', async () => {
    const { s, lead, conversation } = withLead(ALL_FEATURES);
    const m = await page(s, lead, conversation);
    await m.unmount();
    mounted = undefined;
    s.forget();
    await mountInbox(s, (i) => i.ai).then(keep);
    await tick(5 * MINUTE);
    expect(s.count()).toBe(0);
  });
});

describe('a message on its way', () => {
  it('is asked for every 3 s, for at most 60 s', async () => {
    for (const [features, slow] of [
      [ALL_FEATURES, 30_000],
      [WITH_FEED, 60_000],
    ] as const) {
      for (const state of ['staged', 'queued', 'sending']) {
        const { s, lead, conversation } = withLead(features);
        s.addMessage(conversation, { direction: 'out', author: 'member', state });
        const m = keep(await mountInbox(s, (i) => i.useTimeline(lead)));
        s.forget();
        await tick(30_000);
        expect(s.count('inbox.leads.timeline'), state).toBe(10);
        await tick(30_000);
        expect(s.count('inbox.leads.timeline'), state).toBe(20);
        s.forget();
        await tick(slow - 1_000);
        expect(s.count('inbox.leads.timeline'), state).toBe(0);
        await tick(1_100);
        expect(s.count('inbox.leads.timeline'), state).toBe(1);
        await m.unmount();
      }
    }
  });

  it('ends when it has arrived; another one has a minute of its own', async () => {
    const { s, lead, conversation } = withLead(ALL_FEATURES);
    const out = { direction: 'out', author: 'member', state: 'queued' } as const;
    const first = s.addMessage(conversation, out);
    const m = keep(await mountInbox(s, (i) => i.useTimeline(lead)));
    await tick(50_000);
    s.addMessage(conversation, out);
    await tick(3_100);
    s.forget();
    await tick(30_000);
    expect(s.count()).toBe(10);
    for (const x of m.now().messages) s.setDelivery(x.row.id, 'delivered');
    expect(m.now().messages.find((x) => x.row.id === first)?.deliveryState?.state).toBe('queued');
    await tick(3_100);
    expect(m.now().messages.find((x) => x.row.id === first)?.deliveryState?.state).toBe(
      'delivered',
    );
    s.forget();
    await tick(25_000);
    expect(s.count()).toBe(0);
  });

  it('an incoming or a failed one, or a draft, is none', async () => {
    const { s, lead, conversation } = withLead(ALL_FEATURES);
    s.addMessage(conversation, { direction: 'out', author: 'member', state: 'failed' });
    s.addDraft(conversation, 'A draft');
    s.addMessage(conversation, { state: 'queued' });
    keep(await mountInbox(s, (i) => i.useTimeline(lead)));
    s.forget();
    await tick(29_000);
    expect(s.count()).toBe(0);
  });
});

describe('what is read beside the messages', () => {
  it('without the feed: again when the newest page shows a change', async () => {
    const { s, lead, conversation } = withLead(ALL_FEATURES);
    const m = await page(s, lead, conversation);
    const second = s.addConversation(lead, 'whatsapp');
    s.customerWrites(second, 'On another channel');
    s.forget();
    await tick(30_100);
    expect(s.counts()).toEqual({
      'inbox.leads.timeline': 1,
      'records.get': 1,
      'inbox.conversations.list': 1,
      'inbox.conversations.replyOptions': 1,
    });
    expect(m.now().conversations.items.map((c) => c.row.id)).toEqual([second, conversation]);
    expect(m.now().timeline.newestInbound?.conversationId).toBe(second);
  });

  it('with the feed: when it names the lead or one of its conversations, once each', async () => {
    const { s, lead, conversation } = withLead(WITH_FEED);
    const m = await page(s, lead, conversation);
    const message = s.customerWrites(conversation);
    s.forget();
    await act(async () =>
      s.feed(m.client, {
        types: [
          changed(LEAD_TYPE, lead),
          changed(CONVERSATION_TYPE, conversation),
          changed(MESSAGE_TYPE, message),
        ],
      }),
    );
    await tick(1_000);
    expect(s.counts()).toEqual({
      'inbox.leads.timeline': 1,
      'records.get': 1,
      'inbox.conversations.list': 1,
      'inbox.conversations.replyOptions': 1,
    });
    await tick(5_000);
    expect(s.count('inbox.leads.timeline')).toBe(2);
    expect(s.count()).toBe(5);

    // Rows of another lead: the newest page only, which cannot know.
    s.forget();
    await act(async () =>
      s.feed(m.client, {
        types: [
          changed(LEAD_TYPE, 'other'),
          changed(CONVERSATION_TYPE, 'other'),
          changed(MESSAGE_TYPE, 'other'),
        ],
      }),
    );
    await tick(1_000);
    expect(s.counts()).toEqual({ 'inbox.leads.timeline': 1 });
  });

  it('a change the feed names to a hidden tab is read once, on its return', async () => {
    const { s, lead, conversation } = withLead(WITH_FEED);
    const m = await page(s, lead, conversation);
    await setVisible(false);
    s.forget();
    s.colleagueHolds(lead);
    for (let k = 0; k < 3; k += 1) {
      await act(async () =>
        s.feed(m.client, { types: [changed(CONVERSATION_TYPE, conversation)] }),
      );
      await tick(10_000);
    }
    expect(s.count()).toBe(0);
    await setVisible(true);
    await flush();
    expect(s.counts()).toEqual({
      'inbox.leads.timeline': 1,
      'inbox.conversations.list': 1,
      'inbox.conversations.replyOptions': 1,
    });
    expect(m.now().reply.options?.ai).toEqual({ state: 'paused', pausedUntil: null });
  });

  it('all pages of the conversations are read', async () => {
    const s = createStandIn({ conversationsPage: 2 });
    const lead = s.addLead('Ada');
    const ids = Array.from({ length: 5 }, () => s.addConversation(lead, 'email'));
    const m = keep(await mountInbox(s, (i) => i.useConversations(lead)));
    expect(s.count()).toBe(3);
    expect(m.now().items.map((c) => c.row.id)).toEqual(ids);
  });

  it('a read refused as gone empties what it showed; one that only failed does not', async () => {
    const { s, lead } = withLead(ALL_FEATURES);
    const m = keep(
      await mountInbox(s, (i) => ({ timeline: i.useTimeline(lead), lead: i.useLead(lead) })),
    );
    s.failNext('inbox.leads.timeline');
    await tick(30_100);
    expect(m.now().timeline).toMatchObject({
      status: 'success',
      error: { refusal: 'INTERNAL_SERVER_ERROR', noAnswer: true },
    });
    expect(m.now().timeline.messages).toHaveLength(3);
    s.hideLead(lead);
    await tick(30_100);
    expect(m.now().timeline).toMatchObject({
      status: 'error',
      messages: [],
      newestInbound: null,
      error: { refusal: 'NOT_FOUND', noAnswer: false },
    });
  });

  it('what a refusal took away does not come back when the next read only fails', async () => {
    const { s, lead, conversation } = withLead(WITH_FEED);
    const m = await page(s, lead, conversation);
    const names = {
      types: [changed(LEAD_TYPE, lead), changed(CONVERSATION_TYPE, conversation)],
    };
    s.hideLead(lead);
    await act(async () => s.feed(m.client, names));
    await flush();
    expect(m.now()).toMatchObject({
      timeline: { status: 'error', messages: [], error: { code: 'NOT_FOUND' } },
      reply: { status: 'error', options: null, error: { code: 'NOT_FOUND' } },
    });
    s.refuseNext('inbox.conversations.replyOptions', 'INTERNAL_SERVER_ERROR');
    s.refuseNext('inbox.leads.timeline', 'INTERNAL_SERVER_ERROR');
    await act(async () => {
      m.now().timeline.refetch();
      m.now().reply.refetch();
    });
    await flush();
    expect(m.now()).toMatchObject({
      timeline: {
        status: 'error',
        messages: [],
        newestInbound: null,
        error: { code: 'INTERNAL_SERVER_ERROR' },
      },
      reply: { status: 'error', options: null, error: { code: 'INTERNAL_SERVER_ERROR' } },
    });
  });

  it('nothing is read for no conversation, and a hidden type is absent, not an error', async () => {
    const { s, lead } = withLead(ALL_FEATURES);
    const m = keep(
      await mountInbox(
        s,
        (i) => ({
          reply: i.useReplyOptions(null),
          lead: i.useLead(lead),
          conversations: i.useConversations(lead),
        }),
        { access: { lead: false, inbox_conversation: { hide: ['lead'] } } },
      ),
    );
    expect(m.now()).toMatchObject({
      reply: { status: 'success', options: null, error: null },
      lead: { status: 'success', row: null, error: null },
      conversations: { status: 'success', items: [], error: null },
    });
    expect(s.count()).toBe(0);
  });

  it('`unread` follows the cached list, and is unknown without one', async () => {
    const { s, lead } = withLead(ALL_FEATURES);
    const alone = await mountInbox(s, (i) => i.useTimeline(lead).unread);
    expect(alone.now()).toBeNull();
    await alone.unmount();
    const m = keep(
      await mountInbox(s, (i) => ({ unread: i.useTimeline(lead).unread, list: i.useLeads() })),
    );
    expect(m.now().unread).toBe(true);
    const entry = s.lead(lead);
    if (entry) entry.unread = 0;
    await tick(30_100);
    expect(m.now().unread).toBe(false);
  });

  it('`unread` is unknown when the list was read before the customer wrote', async () => {
    const { s, lead, conversation } = withLead(ALL_FEATURES);
    const entry = s.lead(lead);
    if (entry) entry.unread = 0;
    const list = await mountInbox(s, (i) => i.useLeads().items.length);
    const { client } = list;
    await list.unmount();
    const before = await mountInbox(s, (i) => i.useTimeline(lead).unread, { client });
    expect(before.now()).toBe(false);
    s.customerWrites(conversation);
    await tick(30_100);
    expect(before.now()).toBeNull();
    await before.unmount();
  });

  it('of two messages of one second the one that came last is the newest', async () => {
    const { s, lead, conversation } = withLead(ALL_FEATURES);
    const other = s.addConversation(lead, 'whatsapp');
    const at = Date.now();
    const one = s.addMessage(conversation, { body: 'one', at });
    const two = s.addMessage(other, { body: 'two', at });
    const m = keep(await mountInbox(s, (i) => i.useTimeline(lead)));
    expect(
      m
        .now()
        .messages.map((x) => x.row.id)
        .slice(-2),
    ).toEqual([one, two]);
    expect(m.now().newestInbound).toEqual({ conversationId: other, messageId: two });
  });
});

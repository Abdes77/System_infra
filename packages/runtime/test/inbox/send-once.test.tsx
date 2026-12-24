// One press, one message (spec QU17.9, fact 13; KU17.2): lost answers, repeats, double presses,
// refusals, and a refusal of a repeat that says nothing about the call before.
import type { InboxInput, InboxSendResult } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache } from '../../src/index.ts';
import { flush, tick } from '../data/helpers.tsx';
import { fieldIdOf } from '../mount-block.tsx';
import { bodyOf, type OpenLead, openLead, REPEATS_MS } from './open-lead.tsx';
import { COLLEAGUE, createStandIn } from './stand-in.ts';

const SEND = 'inbox.messages.send';
const TEMPLATE = {
  name: 'greeting',
  language: 'en',
  body: 'Hello {{first_name}}',
  positional: false,
  params: [{ key: 'first_name' }],
};

let open: OpenLead | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T09:00:00.000Z') });
});
afterEach(async () => {
  await open?.unmount();
  open = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

async function setUp() {
  const s = createStandIn();
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, 'whatsapp', { templates: [TEMPLATE] });
  s.addMessage(conversation, { body: 'Hi', at: Date.now() - 60_000 });
  const o = await openLead(s, lead);
  open = o;
  const text = (words: string): InboxInput => ({ conversationId: conversation, text: words });
  const ids = () =>
    s.calls
      .filter((c) => c.procedure === SEND)
      .map((c) => (c.input as { commandId: string }).commandId);
  const sent = () => s.messagesOf(lead).filter((m) => m.delivery.direction === 'out');
  /** Presses "Send" with what is typed, and lets the repeats pass. */
  const press = (words: string) => o.after((i) => i.send(lead, text(words)), REPEATS_MS);
  /** An attempt that got no answer; `effect` whether its first call was taken. */
  const unknown = async (words: string, effect: boolean) => {
    if (effect) s.loseNext(SEND);
    for (let n = effect ? 1 : 0; n < 3; n += 1) s.refuseNext(SEND, 'TENANT_BUSY');
    expect(await press(words)).toEqual({ result: 'unknown' });
    return o.timeline().attempts[0]?.commandId as string;
  };
  return { s, lead, conversation, o, text, ids, sent, press, unknown };
}

describe('KU17.2: a lost answer doubles nothing', () => {
  it.each([
    ['200 sends whose answer is lost', 'loseNext'],
    ['200 sends answered 500 after the effect', 'failNext'],
  ] as const)(
    '%s',
    async (_name, lever) => {
      const { s, lead, o, text, ids, sent } = await setUp();
      // One, two or all three calls of a press get no answer; the last kind is repeated by hand.
      for (let k = 0; k < 200; k += 1) {
        for (let n = 0; n <= k % 3; n += 1) s[lever](SEND);
        const result = await o.after((i) => i.send(lead, text(`text ${k}`)), REPEATS_MS);
        if (k % 3 < 2) expect(result).toEqual({ result: 'sent' });
        else {
          expect(result).toEqual({ result: 'unknown' });
          const id = o.timeline().attempts[0]?.commandId as string;
          expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'sent' });
        }
      }
      expect(sent()).toHaveLength(200);
      expect(new Set(sent().map((m) => bodyOf(m as never))).size).toBe(200);
      expect(new Set(ids()).size).toBe(200);
      expect(o.timeline().attempts).toEqual([]);
    },
    60_000,
  );
});

describe('a press', () => {
  it('stands as an attempt at once, and the server’s message takes its place', async () => {
    const { s, lead, o, text } = await setUp();
    const answer = s.holdNext(SEND);
    await o.type({ text: 'Good morning' });
    let result: InboxSendResult | undefined;
    await act(async () => {
      void o
        .inbox()
        .send(lead, text('Good morning'))
        .then((r) => {
          result = r;
        });
    });
    expect(o.timeline().attempts).toEqual([
      {
        commandId: expect.any(String),
        input: text('Good morning'),
        at: '2026-12-23T09:00:00.002Z',
        state: 'sending',
      },
    ]);
    // It left the draft with the press.
    expect(o.draft().text).toBe('');
    s.forget();
    await act(async () => {
      answer();
      await Promise.resolve();
    });
    await flush();
    expect(result).toEqual({ result: 'sent' });
    expect(o.timeline().attempts).toEqual([]);
    expect(o.bodies()).toEqual(['Hi', 'Good morning']);
    // Shown from the answer, not from another read of the timeline.
    expect(s.count('inbox.leads.timeline')).toBe(0);
    // It is on its way, so the timeline is read every 3 seconds now.
    await tick(3_100);
    expect(s.count('inbox.leads.timeline')).toBe(1);
    expect(o.bodies()).toEqual(['Hi', 'Good morning']);
  });

  it('is not undone by a read of the timeline that began before it', async () => {
    const { s, lead, o, text } = await setUp();
    let late: () => void = () => {};
    const real = s.api.inbox?.leads.timeline as (input: unknown) => Promise<unknown>;
    const spy = vi
      .spyOn(s.api.inbox?.leads as { timeline: typeof real }, 'timeline')
      .mockImplementationOnce(async (input) => {
        // Answered with what was there when it was asked.
        const old = await real(input);
        await new Promise<void>((resolve) => {
          late = resolve;
        });
        return old;
      });
    await tick(30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    await o.after((i) => i.send(lead, text('Hello')));
    expect(o.bodies()).toEqual(['Hi', 'Hello']);
    await act(async () => late());
    await flush();
    expect(o.bodies()).toEqual(['Hi', 'Hello']);
  });

  it('is shown when the first read of the timeline was under way', async () => {
    const { s, lead, text, o: first } = await setUp();
    await first.unmount();
    const real = s.api.inbox?.leads.timeline as (input: unknown) => Promise<unknown>;
    let late: () => void = () => {};
    vi.spyOn(s.api.inbox?.leads as { timeline: typeof real }, 'timeline').mockImplementationOnce(
      async (input) => {
        const old = await real(input);
        await new Promise<void>((resolve) => {
          late = resolve;
        });
        return old;
      },
    );
    open = await openLead(s, lead);
    expect(open.timeline().status).toBe('pending');
    await open.after((i) => i.send(lead, text('Hello')));
    await act(async () => late());
    await flush();
    expect(open.bodies()).toEqual(['Hi', 'Hello']);
  });

  it('twice is one message, while it is sent and while nobody knows', async () => {
    const { lead, o, text, ids, sent, unknown } = await setUp();
    const both = await o.after((i) =>
      Promise.all([i.send(lead, text('Hello')), i.send(lead, text('Hello'))]),
    );
    expect(both).toEqual([{ result: 'sent' }, { result: 'sent' }]);
    expect(ids()).toHaveLength(1);

    const id = await unknown('Again', true);
    // The same text pressed anew is the same message; another text is another one.
    await o.type({ text: 'Again' });
    expect(await o.after((i) => i.send(lead, text('Again')))).toEqual({ result: 'sent' });
    expect(ids().at(-1)).toBe(id);
    expect(o.draft().text).toBe('');
    expect(sent()).toHaveLength(2);
    await o.after((i) => i.send(lead, text('Hello')));
    expect(sent()).toHaveLength(3);
  });

  it('with only blanks more is the same message: the server trims a text', async () => {
    const { s, lead, o, text, sent, unknown } = await setUp();
    const id = await unknown('Hello\n', true);
    s.forget();
    await o.type({ text: 'Hello' });
    expect(await o.after((i) => i.send(lead, text('Hello')))).toEqual({ result: 'sent' });
    // As it was pressed first.
    expect(s.calls[0]?.input).toMatchObject({ commandId: id, text: 'Hello\n' });
    expect(sent()).toHaveLength(1);
    expect([o.draft().text, o.timeline().attempts]).toEqual(['', []]);
  });

  it('sends the fields of the contract and nothing else', async () => {
    const { s, lead, conversation, o, text } = await setUp();
    await o.after((i) => i.send(lead, text('Hello')));
    const params = { first_name: 'Ada' };
    await o.after((i) =>
      i.send(lead, {
        conversationId: conversation,
        template: { name: 'greeting', language: 'en', params, preview: 'Hello Ada' },
      }),
    );
    const commandId = expect.any(String);
    const to = { leadId: lead, conversationId: conversation, commandId };
    expect(s.calls.filter((c) => c.procedure === SEND).map((c) => c.input)).toEqual([
      { ...to, text: 'Hello' },
      { ...to, template: { name: 'greeting', language: 'en', params } },
    ]);
  });

  it('stops the repeats at sign-out, and gives nothing to who comes next', async () => {
    const { s, lead, o, text, ids } = await setUp();
    s.refuseNext(SEND, 'TENANT_BUSY');
    await act(async () => void o.inbox().send(lead, text('Hello')));
    await act(async () => clearRuntimeCache());
    await tick(5_000);
    expect(ids()).toHaveLength(1);
    expect(o.timeline().attempts).toEqual([]);
    expect(o.draft().text).toBe('');
  });
});

describe('no answer', () => {
  it('is repeated twice with the same id and input, then stays, frozen', async () => {
    const { s, lead, o, ids, sent, press } = await setUp();
    for (let n = 0; n < 3; n += 1) s.refuseNext(SEND, 'TENANT_BUSY');
    expect(await press('Hello')).toEqual({ result: 'unknown' });
    expect(ids()).toHaveLength(3);
    expect(new Set(ids()).size).toBe(1);
    const [attempt] = o.timeline().attempts;
    expect(attempt).toMatchObject({ state: 'unknown', input: { text: 'Hello' } });
    // Nothing repeats it later, and what is typed now is another message.
    await tick(120_000);
    expect(ids()).toHaveLength(3);
    await press('Something else');
    expect(o.timeline().attempts).toEqual([attempt]);
    expect(sent()).toHaveLength(1);
    expect(await o.after((i) => i.repeat(lead, attempt?.commandId as string))).toEqual({
      result: 'sent',
    });
    expect(ids().at(-1)).toBe(ids()[0]);
    expect(o.bodies()).toEqual(['Hi', 'Something else', 'Hello']);
  });

  it('is not what `RATE_LIMITED` is: that refuses, and nothing repeats it', async () => {
    const { s, o, ids, press } = await setUp();
    s.refuseNext(SEND, 'RATE_LIMITED');
    expect(await press('Hello')).toMatchObject({
      result: 'refused',
      error: { refusal: 'RATE_LIMITED', noAnswer: false },
    });
    expect(ids()).toHaveLength(1);
    expect(o.draft().text).toBe('Hello');
  });

  it('a repeat of an attempt that has ended sends nothing', async () => {
    const { lead, o, ids } = await setUp();
    expect(await o.after((i) => i.repeat(lead, 'gone'))).toMatchObject({
      result: 'refused',
      error: { refusal: 'NOT_FOUND' },
    });
    expect(ids()).toEqual([]);
  });
});

describe('a refusal', () => {
  it('gives the text back, before what was typed since, and the next press has a new id', async () => {
    const { s, lead, o, text, ids, sent, press } = await setUp();
    s.invalidNext(SEND, 'channel', 'inbox_send_limit');
    await o.type({ text: 'Hello' });
    expect(await press('Hello')).toMatchObject({ result: 'refused' });
    expect(o.timeline().attempts).toEqual([]);
    expect(o.draft().text).toBe('Hello');
    await o.type({ text: 'Hello Ada' });
    expect(await press('Hello Ada')).toEqual({ result: 'sent' });
    expect(new Set(ids()).size).toBe(2);
    expect(sent().map((m) => bodyOf(m as never))).toEqual(['Hello Ada']);

    s.refuseNext(SEND, 'TENANT_BUSY');
    s.invalidNext(SEND, 'channel', 'inbox_send_limit');
    await o.type({ text: 'First' });
    let result: InboxSendResult | undefined;
    await act(async () => {
      void o
        .inbox()
        .send(lead, text('First'))
        .then((r) => {
          result = r;
        });
    });
    await o.type({ text: 'Second' });
    await tick(REPEATS_MS);
    expect(result).toMatchObject({ result: 'refused', error: { refusal: 'inbox_send_limit' } });
    expect(o.draft().text).toBe('First\n\nSecond');
  });

  it('gives a template’s name and values back, and leaves the text alone', async () => {
    const { s, lead, conversation, o } = await setUp();
    const template = { name: 'greeting', language: 'en', values: { first_name: 'Ada' } };
    await o.type({ text: 'For later', template });
    s.invalidNext(SEND, 'template', 'inbox_template_not_approved');
    const input: InboxInput = {
      conversationId: conversation,
      template: {
        name: 'greeting',
        language: 'en',
        params: { first_name: 'Ada' },
        preview: 'Hello Ada',
      },
    };
    expect(await o.after((i) => i.send(lead, input))).toMatchObject({ result: 'refused' });
    expect(o.draft()).toMatchObject({ text: 'For later', template });
    expect(await o.after((i) => i.send(lead, input))).toEqual({ result: 'sent' });
    expect(o.draft()).toMatchObject({ text: 'For later', template: null });

    // Without a draft of it the values come from what was sent, a list by its numbers.
    s.invalidNext(SEND, 'template', 'inbox_template_params');
    await o.after((i) =>
      i.send(lead, {
        conversationId: conversation,
        template: { name: 'greeting', language: 'en', params: ['x', 'y'], preview: null },
      }),
    );
    expect(o.draft().template?.values).toEqual({ '1': 'x', '2': 'y' });
  });
});

describe('a repeat that is refused', () => {
  const CLOSED = ['text', 'inbox_window_closed'] as const;

  it('was sent when the message is there', async () => {
    const { s, lead, o, unknown } = await setUp();
    const id = await unknown('Hello', true);
    s.invalidNext(SEND, ...CLOSED);
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'sent' });
    expect(o.timeline().attempts).toEqual([]);
    expect(o.draft().text).toBe('');
    expect(o.bodies()).toEqual(['Hi', 'Hello']);
  });

  it('was sent also when the repeat came by itself, and for another refusal', async () => {
    const { s, o, sent, press } = await setUp();
    for (const [path, code] of [CLOSED, ['conversationId', 'inbox_no_channel'] as const]) {
      s.loseNext(SEND);
      s.invalidNext(SEND, path, code);
      expect(await press(code)).toEqual({ result: 'sent' });
    }
    expect(sent()).toHaveLength(2);
    expect(o.draft().text).toBe('');
  });

  it('was not sent when only others have that text', async () => {
    const { s, lead, conversation, o, press, unknown } = await setUp();
    const values = { [fieldIdOf('inbox_message', 'author_user')]: COLLEAGUE };
    const other = s.addConversation(lead, 'email');
    // The member's own, from before; the customer's, a colleague's and another conversation's since.
    expect(await press('Hello')).toEqual({ result: 'sent' });
    await tick(5_000);
    const id = await unknown('Hello', false);
    s.customerWrites(conversation, 'Hello');
    const member = { direction: 'out', author: 'member', body: 'Hello', state: 'sent' } as const;
    s.colleagueChanges(s.addMessage(conversation, member), values);
    s.addMessage(other, member);
    s.invalidNext(SEND, ...CLOSED);
    expect(await o.after((i) => i.repeat(lead, id))).toMatchObject({
      result: 'refused',
      error: { refusal: 'inbox_window_closed' },
    });
    expect(o.timeline().attempts).toEqual([]);
    expect(o.draft().text).toBe('Hello');
  });

  it('the customer’s own words are not the member’s, also when no author is shown', async () => {
    const { s, lead, conversation, text, o: first } = await setUp();
    await first.unmount();
    open = await openLead(s, lead, { access: { inbox_message: { hide: ['author_user'] } } });
    const call = (lever: () => void) => {
      lever();
      s.invalidNext(SEND, ...CLOSED);
      return (open as OpenLead).after((i) => i.send(lead, text('Hello')), REPEATS_MS);
    };
    expect(
      await call(() => {
        s.refuseNext(SEND, 'TENANT_BUSY');
        s.customerWrites(conversation, 'Hello');
      }),
    ).toMatchObject({ result: 'refused' });
    expect(await call(() => s.loseNext(SEND))).toEqual({ result: 'sent' });
  });

  it('is found by its time when no timeline was loaded, and on a later page', async () => {
    const { s, lead, conversation, o, text } = await setUp();
    const second = s.addLead('Bob');
    const at = s.addConversation(second, 'email');
    const member = { direction: 'out', author: 'member', body: 'Hello', state: 'sent' } as const;
    s.addMessage(at, { ...member, at: Date.now() - 660_000 });
    const send = () =>
      o.after((i) => i.send(second, { conversationId: at, text: 'Hello' }), REPEATS_MS);
    // The one of eleven minutes ago is another message.
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.invalidNext(SEND, ...CLOSED);
    expect(await send()).toMatchObject({ result: 'refused' });
    s.loseNext(SEND);
    s.invalidNext(SEND, ...CLOSED);
    expect(await send()).toEqual({ result: 'sent' });

    for (let n = 0; n < 3; n += 1) s.loseNext(SEND);
    await o.after((i) => i.send(lead, text('Hello')), REPEATS_MS);
    const id = o.timeline().attempts[0]?.commandId as string;
    for (let k = 0; k < 60; k += 1) s.addMessage(conversation, { body: `m${k}` });
    s.invalidNext(SEND, ...CLOSED);
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'sent' });
  });

  it('is not known when one stands shortly before the press and no timeline was loaded', async () => {
    const { s, o } = await setUp();
    const second = s.addLead('Bob');
    const at = s.addConversation(second, 'email');
    const member = { direction: 'out', author: 'member', body: 'Hello', state: 'sent' } as const;
    // Of a minute ago, or this one by the clock of the server.
    s.addMessage(at, { ...member, at: Date.now() - 60_000 });
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.invalidNext(SEND, ...CLOSED);
    const input = { conversationId: at, text: 'Hello' };
    expect(await o.after((i) => i.send(second, input), REPEATS_MS)).toEqual({ result: 'unknown' });
  });

  it('is found when the device’s clock is an hour fast', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    const conversation = s.addConversation(lead, 'whatsapp');
    const HOUR = 3_600_000;
    s.addMessage(conversation, { body: 'Hi', at: Date.now() - 2 * HOUR });
    const o = await openLead(s, lead);
    open = o;
    s.loseNext(SEND);
    s.invalidNext(SEND, ...CLOSED);
    let result: InboxSendResult | undefined;
    await act(async () => {
      void o
        .inbox()
        .send(lead, { conversationId: conversation, text: 'Hello' })
        .then((r) => {
          result = r;
        });
    });
    const message = s.messagesOf(lead).at(-1)?.row.id as string;
    const sentAt = new Date(Date.now() - HOUR).toISOString();
    s.colleagueChanges(message, { [fieldIdOf('inbox_message', 'sent_at')]: sentAt });
    await tick(REPEATS_MS);
    expect(result).toEqual({ result: 'sent' });
    expect(o.draft().text).toBe('');
  });

  it('with `NOT_FOUND` stays unknown: the first call may still be storing the message', async () => {
    const { s, lead, o, sent, ids, press } = await setUp();
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.refuseNext(SEND, 'NOT_FOUND');
    expect(await press('Hello')).toEqual({ result: 'unknown' });
    const [attempt] = o.timeline().attempts;
    expect(attempt).toMatchObject({ state: 'unknown' });
    // Not in the box again: another press would be another message.
    expect(o.draft().text).toBe('');
    expect(await o.after((i) => i.repeat(lead, attempt?.commandId as string))).toEqual({
      result: 'sent',
    });
    expect(sent()).toHaveLength(1);
    expect(new Set(ids()).size).toBe(1);
  });

  it('stays unknown when the member may not read the lead any more', async () => {
    const { s, lead, o, unknown } = await setUp();
    const id = await unknown('Hello', true);
    s.hideLead(lead);
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'unknown' });
    s.invalidNext(SEND, ...CLOSED);
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'unknown' });
    expect(o.timeline().attempts).toMatchObject([{ commandId: id, state: 'unknown' }]);
    expect(o.draft().text).toBe('');
  });

  it('stays unknown when the time of the messages is hidden', async () => {
    const { s, lead, text, o: first } = await setUp();
    await first.unmount();
    open = await openLead(s, lead, { access: { inbox_message: { hide: ['sent_at'] } } });
    s.loseNext(SEND);
    s.invalidNext(SEND, ...CLOSED);
    expect(await open.after((i) => i.send(lead, text('Hello')), REPEATS_MS)).toEqual({
      result: 'unknown',
    });
  });

  it('stays unknown while the timeline cannot be read', async () => {
    const { s, lead, o, unknown } = await setUp();
    const id = await unknown('Hello', true);
    s.invalidNext(SEND, ...CLOSED);
    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'unknown' });
    expect(o.timeline().attempts).toMatchObject([{ commandId: id, state: 'unknown' }]);
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'sent' });
  });
});

describe('after a send', () => {
  it('the reply options and the conversations are read again and the lead is read', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    const conversation = s.addConversation(lead, 'email');
    s.addMessage(conversation, { at: Date.now() - 60_000 });
    let ai: string | undefined;
    const o = await openLead(s, lead, {
      also(inbox) {
        inbox.useLeads();
        inbox.useConversations(lead);
        ai = inbox.useReplyOptions(conversation).options?.ai?.state;
      },
    });
    open = o;
    expect([ai, o.timeline().unread]).toEqual(['on', true]);
    s.forget();
    await o.after((i) => i.send(lead, { conversationId: conversation, text: 'Hello' }));
    expect(s.counts()).toEqual({
      [SEND]: 1,
      'inbox.conversations.list': 1,
      'inbox.conversations.replyOptions': 1,
    });
    expect([ai, o.timeline().unread]).toEqual(['paused', false]);
  });
});

describe('retry', () => {
  async function failed() {
    const all = await setUp();
    const { s, conversation, o } = all;
    const id = s.addMessage(conversation, {
      direction: 'out',
      author: 'member',
      body: 'Not gone',
      state: 'failed',
    });
    await tick(30_100);
    const state = () => o.timeline().messages.find((m) => m.row.id === id)?.deliveryState?.state;
    expect(state()).toBe('failed');
    s.forget();
    const retry = () => o.after((i) => i.retry(all.lead, id), REPEATS_MS);
    return { ...all, id, state, retry, count: () => s.count('inbox.messages.retry') };
  }

  it('queues the message, once for a double press', async () => {
    const { lead, id, o, state, count } = await failed();
    await o.after((i) => Promise.all([i.retry(lead, id), i.retry(lead, id)]));
    expect(state()).toBe('queued');
    expect(count()).toBe(1);
  });

  it('refused with `inbox_not_failed` after no answer was taken the first time', async () => {
    const { s, state, retry, count } = await failed();
    s.loseNext('inbox.messages.retry');
    await expect(retry()).resolves.toBeUndefined();
    expect(count()).toBe(2);
    expect(state()).toBe('queued');
  });

  it('the same when the member presses again', async () => {
    const { s, retry } = await failed();
    s.loseNext('inbox.messages.retry');
    for (let n = 0; n < 2; n += 1) s.refuseNext('inbox.messages.retry', 'TENANT_BUSY');
    await expect(retry()).rejects.toMatchObject({ noAnswer: true });
    await expect(retry()).resolves.toBeUndefined();
    // The next one has no call without an answer before it.
    await expect(retry()).rejects.toMatchObject({ refusal: 'inbox_not_failed' });
  });

  it('refused with it at the first call is a refusal, and the state is read again', async () => {
    const { s, id, state, retry } = await failed();
    s.setDelivery(id, 'delivered');
    await expect(retry()).rejects.toMatchObject({ refusal: 'inbox_not_failed', noAnswer: false });
    expect(state()).toBe('delivered');
  });

  it('the state is read again also below the newest page', async () => {
    const { s, conversation, id, o, state, retry } = await failed();
    for (let k = 0; k < 10; k += 1) s.addMessage(conversation, { body: `a${k}` });
    await tick(30_100);
    for (let k = 0; k < 45; k += 1) s.addMessage(conversation, { body: `b${k}` });
    await tick(30_100);
    expect(o.timeline().messages.length).toBeGreaterThan(50);
    s.setDelivery(id, 'delivered');
    // Only the newest page is polled.
    await tick(60_000);
    expect(state()).toBe('failed');
    await expect(retry()).rejects.toMatchObject({ refusal: 'inbox_not_failed' });
    expect(state()).toBe('delivered');
  });
});

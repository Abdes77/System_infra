// What is kept while the app is open (spec QU17.4b), and the question before the page is left.
import type { InboxDraft } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache, createRuntimeQueryClient } from '../../src/index.ts';
import { type meOf, tick } from '../data/helpers.tsx';
import { type OpenLead, openLead, REPEATS_MS } from './open-lead.tsx';
import { createStandIn } from './stand-in.ts';

let open: OpenLead | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T09:00:00.000Z') });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(async () => {
  await open?.unmount();
  open = undefined;
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

/** Whether the browser would ask before the page is closed. */
const asks = (): boolean => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

async function setUp() {
  const s = createStandIn();
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, 'whatsapp');
  s.addMessage(conversation, { body: 'Hi', at: Date.now() - 60_000 });
  const mount = async (options: Parameters<typeof openLead>[2] = {}) => {
    open = await openLead(s, lead, options);
    return open;
  };
  const o = await mount();
  /** A send nobody answers. */
  const unknown = async (text: string) => {
    for (let n = 0; n < 3; n += 1) s.refuseNext('inbox.messages.send', 'TENANT_BUSY');
    const input = { conversationId: conversation, text };
    await (open as OpenLead).after((i) => i.send(lead, input), REPEATS_MS);
  };
  return { s, lead, conversation, o, mount, unknown };
}

const TEMPLATE = { name: 'greeting', language: 'en', values: { '1': 'Ada' } };

describe('what was typed and not sent', () => {
  it('stands there again after leaving and coming back, for its own lead', async () => {
    const { s, conversation, o, mount, unknown } = await setUp();
    await unknown('Lost');
    const draft = {
      text: 'Half a sentence',
      conversationId: conversation,
      template: TEMPLATE,
      edits: { m1: 'Better words' },
    };
    await o.type({ text: draft.text, conversationId: draft.conversationId });
    await o.type({ template: draft.template });
    await o.type({ edits: draft.edits });
    expect(o.draft()).toEqual(draft);
    const attempts = o.timeline().attempts;
    expect(attempts).toMatchObject([{ state: 'unknown', input: { text: 'Lost' } }]);
    await o.unmount();

    const other = await openLead(s, s.addLead('Bob'), { client: o.client });
    expect(other.draft()).toEqual({ text: '', conversationId: null, template: null, edits: {} });
    expect(other.timeline().attempts).toEqual([]);
    await other.unmount();

    const again = await mount({ client: o.client });
    expect(again.draft()).toEqual(draft);
    expect(again.timeline().attempts).toEqual(attempts);
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });

  it('survives new rights and a refresh of the data', async () => {
    const { s, lead, o, unknown } = await setUp();
    await unknown('Lost');
    await o.type({ text: 'Half a sentence', edits: { m1: 'Better words' } });
    const before = [o.draft(), o.timeline().attempts];
    const reads = s.count('inbox.leads.timeline');
    s.newRights();
    await tick(30_100);
    s.feed(o.client, { all: true });
    await tick(5_100);
    expect(s.count('inbox.leads.timeline')).toBeGreaterThan(reads + 1);
    expect(o.bodies()).toEqual(['Hi']);
    expect([o.draft(), o.timeline().attempts]).toEqual(before);
    const id = o.timeline().attempts[0]?.commandId as string;
    expect(await o.after((i) => i.repeat(lead, id))).toEqual({ result: 'sent' });
  });

  it('a refusal that comes while another lead is open gives the text back to its own lead', async () => {
    const { s, lead, conversation, o, mount } = await setUp();
    s.refuseNext('inbox.messages.send', 'TENANT_BUSY');
    s.invalidNext('inbox.messages.send', 'channel', 'inbox_send_limit');
    await act(async () => {
      void o.inbox().send(lead, { conversationId: conversation, text: 'For Ada' });
    });
    await o.unmount();
    const other = await openLead(s, s.addLead('Bob'), { client: o.client });
    await other.type({ text: 'For Bob' });
    await tick(REPEATS_MS);
    expect(other.draft().text).toBe('For Bob');
    expect(other.timeline().attempts).toEqual([]);
    await other.unmount();
    const again = await mount({ client: o.client });
    expect(again.draft().text).toBe('For Ada');
    expect(again.timeline().attempts).toEqual([]);
  });

  it('is not another member’s, also when they sign in while the lead is open', async () => {
    const { s, o } = await setUp();
    await o.type({ text: 'Of Ada’s colleague' });
    expect(asks()).toBe(true);
    const me = s.api.me as unknown as { get(): Promise<ReturnType<typeof meOf>> };
    const get = me.get;
    me.get = async () => {
      const answer = await get();
      return { ...answer, user: { ...answer.user, id: 'u2' } };
    };
    await tick(30_100);
    expect(o.draft().text).toBe('');
    // What they do not see, they are not asked about.
    expect(asks()).toBe(false);
    await o.type({ text: 'Of the next member' });
    expect(o.draft().text).toBe('Of the next member');
    expect(asks()).toBe(true);
    await o.type({ text: '' });
    expect(asks()).toBe(false);
    me.get = get;
    await tick(30_100);
    // Nor is it held for them: what the member before typed is gone (repairs 4, `followOwner`).
    expect(o.draft().text).toBe('');
    expect(asks()).toBe(false);
  });

  it('a send that ends after the member left is shown when they come back', async () => {
    const { s, lead, conversation, o, mount } = await setUp();
    const answer = s.holdNext('inbox.messages.send');
    await act(async () => {
      void o.inbox().send(lead, { conversationId: conversation, text: 'Under way' });
    });
    await o.unmount();
    const again = await mount({ client: o.client });
    expect(again.timeline().attempts).toMatchObject([{ state: 'sending' }]);
    await act(async () => answer());
    await tick(1);
    expect(again.timeline().attempts).toEqual([]);
    expect(again.bodies()).toEqual(['Hi', 'Under way']);
  });

  it('is gone with a new client and at sign-out', async () => {
    const { o, mount, unknown } = await setUp();
    await unknown('Lost');
    await o.type({ text: 'Half a sentence' });
    await o.unmount();
    expect(asks()).toBe(false);
    const other = await mount({ client: createRuntimeQueryClient() });
    expect(other.draft().text).toBe('');
    expect(other.timeline().attempts).toEqual([]);
    expect(asks()).toBe(false);
    await other.type({ text: 'More' });
    expect(asks()).toBe(true);
    await act(async () => clearRuntimeCache());
    expect(other.draft().text).toBe('');
    expect(asks()).toBe(false);
  });
});

it('typing draws the timeline not once', async () => {
  const { o } = await setUp();
  const before = o.renders();
  for (let n = 1; n <= 20; n += 1) await o.type({ text: 'x'.repeat(n) });
  expect(o.draft().text).toHaveLength(20);
  expect(o.renders()).toBe(before);
});

describe('the question before the page is left', () => {
  it('is there only while something would be lost', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const { s, lead, conversation, o, unknown } = await setUp();
    // What is chosen is not typed, and blanks are nothing.
    await o.type({ conversationId: conversation, text: '  \n' });
    expect(add.mock.calls.filter(([name]) => name === 'beforeunload')).toEqual([]);
    add.mockRestore();
    const states: boolean[] = [];
    const patches: Partial<InboxDraft>[] = [
      { text: 'Hello' },
      { text: '' },
      { edits: { m1: 'Better' } },
      { edits: {} },
      { template: TEMPLATE },
      { template: null },
    ];
    for (const patch of patches) {
      await o.type(patch);
      states.push(asks());
    }
    expect(states).toEqual([true, false, true, false, true, false]);

    // Under way: the text is out of the box, and nobody knows yet whether it arrives.
    const answer = s.holdNext('inbox.messages.send');
    await act(async () => {
      void o.inbox().send(lead, { conversationId: conversation, text: 'Under way' });
    });
    expect(asks()).toBe(true);
    await act(async () => answer());
    await tick(1);
    expect(asks()).toBe(false);

    await unknown('Lost');
    expect(asks()).toBe(true);
    s.invalidNext('inbox.messages.send', 'text', 'too_long');
    const id = o.timeline().attempts[0]?.commandId as string;
    await o.after((i) => i.repeat(lead, id));
    // The refusal gave the text back.
    expect(asks()).toBe(true);
    await o.after((i) => i.send(lead, { conversationId: conversation, text: 'Lost' }));
    expect(asks()).toBe(false);
  });

  it('goes with the provider and comes back with it', async () => {
    const { o, mount } = await setUp();
    await o.type({ text: 'Hello' });
    expect(asks()).toBe(true);
    const remove = vi.spyOn(window, 'removeEventListener');
    await o.unmount();
    expect(remove.mock.calls.some(([name]) => name === 'beforeunload')).toBe(true);
    remove.mockRestore();
    expect(asks()).toBe(false);
    await mount({ client: o.client });
    expect(asks()).toBe(true);
  });

  it('stays while the member is on a page without the inbox', async () => {
    const { s, o } = await setUp();
    await o.type({ text: 'Hello' });
    // Another lead's page: the provider is the same client’s, the draft is on no screen.
    const other = await openLead(s, s.addLead('Bob'), { client: o.client });
    await o.unmount();
    expect(asks()).toBe(true);
    await other.unmount();
    expect(asks()).toBe(false);
  });
});

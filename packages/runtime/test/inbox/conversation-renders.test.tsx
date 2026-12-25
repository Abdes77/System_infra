// Typing in the reply box draws no message of the timeline (KU17.3): with hundreds of them loaded
// every key would otherwise be felt.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// The layer and the block are chunks of their own: loaded here, so that the test does not wait for
// the transform.
import '../../../blocks/src/blocks/inboxConversation/Component.tsx';
import '../../src/data/inbox/access.ts';
import { flush } from '../data/helpers.tsx';
import { type MountedBlock, mountBlock } from '../mount-block.tsx';
import { createStandIn } from './stand-in.ts';

/** `MessageItem` asks for the view of its message once each time it is drawn. */
const drawn = vi.hoisted(() => ({ messages: 0 }));
vi.mock(
  '../../../blocks/src/blocks/inboxConversation/timeline-model.ts',
  async (original: () => Promise<Record<string, unknown>>) => {
    const model = await original();
    const messageView = model.messageView as (...args: unknown[]) => unknown;
    return {
      ...model,
      messageView: (...args: unknown[]) => {
        drawn.messages += 1;
        return messageView(...args);
      },
    };
  },
);

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
let mounted: MountedBlock | undefined;
beforeEach(() => void vi.useFakeTimers({ now: NOW }));
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

it('draws no message while 20 characters are typed below 500 of them', async () => {
  // They come in one answer: paging has its own tests, and drawing the list for each of ten
  // pages took a part of this test's time.
  const s = createStandIn({ timelinePage: 500 });
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, 'email');
  for (let k = 0; k < 500; k += 1) {
    const isOurs = k % 2 === 0;
    const id = s.addMessage(conversation, {
      body: `m${k}`,
      at: NOW - (500 - k) * 1_000,
      // A member's name comes later and draws their message again: a few of them are enough.
      ...(isOurs
        ? { direction: 'out', author: k % 100 === 0 ? 'member' : 'ai', state: 'sent' }
        : {}),
    });
    // Those with a button in them read what the reply box shares.
    if (k % 100 === 0) s.setDelivery(id, 'failed', 'send_failed');
    // And a draft of the AI, whose buttons read what is typed.
    if (k === 498) s.setDelivery(id, 'draft');
  }
  mounted = await mountBlock({
    type: 'inboxConversation',
    settings: { leadId: { value: lead } },
    api: s.api,
    features: s.features,
  });
  const { host } = mounted;
  const buttons = () => [...host.querySelectorAll('button')];
  await flush();
  expect(host.querySelectorAll('li[data-message-id]')).toHaveLength(500);
  expect(buttons().filter((b) => b.textContent === 'Send again')).toHaveLength(5);
  expect(buttons().filter((b) => b.textContent === 'Discard')).toHaveLength(1);
  // The count counts: each was drawn, and by the count.
  expect(drawn.messages).toBeGreaterThanOrEqual(500);

  drawn.messages = 0;
  const box = host.querySelector('[data-slot="inbox-reply"] textarea') as HTMLTextAreaElement;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  const text = 'Twenty characters ok';
  expect(text).toHaveLength(20);
  for (let k = 1; k <= text.length; k += 1) {
    await act(async () => {
      set?.call(box, text.slice(0, k));
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(box.value).toBe(text.slice(0, k));
    // At the first key, so that a fault is told as one and not as a test that ran out of time.
    expect(drawn.messages).toBe(0);
  }
  await flush();
  expect(drawn.messages).toBe(0);
});

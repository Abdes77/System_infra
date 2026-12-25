// The AI's drafts and its hold (spec QU17.15, facts 8 and 14): each result a draft can have, a lost
// answer in both outcomes, what becomes of an edited text, and a hold a colleague keeps.
import type { InboxDraftResult } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from '../data/helpers.tsx';
import { fieldIdOf } from '../mount-block.tsx';
import { type OpenLead, openLead } from './open-lead.tsx';
import { COLLEAGUE, createStandIn } from './stand-in.ts';

const APPROVE = 'inbox.messages.approveDraft';
const DISCARD = 'inbox.messages.discardDraft';
const AUTHOR = fieldIdOf('inbox_message', 'author_user');
const BODY = fieldIdOf('inbox_message', 'body');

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
  const conversation = s.addConversation(lead, 'email');
  s.addMessage(conversation, { body: 'Hi', at: Date.now() - 60_000 });
  const draft = s.addDraft(conversation, 'We open at nine');
  let ai: { state: string; pausedUntil?: string | null } | null | undefined;
  const o = await openLead(s, lead, {
    also(inbox) {
      ai = inbox.useReplyOptions(conversation).options?.ai;
    },
  });
  open = o;
  s.forget();
  const approve = (text?: string) =>
    o.after((i) => i.approveDraft?.(lead, draft, text) as Promise<InboxDraftResult>);
  const discard = () => o.after((i) => i.discardDraft?.(lead, draft) as Promise<InboxDraftResult>);
  const shown = () => o.timeline().messages.find((m) => m.row.id === draft);
  /** A colleague pressed "Send" of the draft, with `body` when they edited it. */
  const colleagueSends = (state = 'queued', body?: string) => {
    s.setDelivery(draft, state);
    s.colleagueChanges(draft, { [AUTHOR]: COLLEAGUE, ...(body ? { [BODY]: body } : {}) });
  };
  return { s, lead, conversation, draft, o, approve, discard, shown, colleagueSends, ai: () => ai };
}

describe('a draft', () => {
  it('goes out as it is, once for a double press', async () => {
    const { s, lead, draft, o, shown } = await setUp();
    const both = await o.after((i) =>
      Promise.all([i.approveDraft?.(lead, draft), i.approveDraft?.(lead, draft)]),
    );
    expect(both).toEqual([{ result: 'sent' }, { result: 'sent' }]);
    expect(s.calls[0]?.input).toEqual({ messageId: draft });
    expect(s.count(APPROVE)).toBe(1);
    expect(shown()?.deliveryState?.state).toBe('queued');
  });

  it('goes out in the member’s words, and the edited text is not kept', async () => {
    const { s, o, draft, approve, shown } = await setUp();
    await o.type({ edits: { [draft]: 'We open at ten', other: 'x' } });
    expect(await approve('We open at ten')).toEqual({ result: 'sent' });
    expect(s.calls[0]?.input).toEqual({ messageId: draft, text: 'We open at ten' });
    expect(shown()?.row.values[BODY]).toBe('We open at ten');
    expect(o.draft().edits).toEqual({ other: 'x' });
  });

  it('shows the member’s words at once, not the AI’s, whatever the next read does', async () => {
    const { s, o, draft, approve, shown } = await setUp();
    await o.type({ edits: { [draft]: 'We open at ten ' } });
    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    expect(await approve('We open at ten ')).toEqual({ result: 'sent' });
    expect(shown()?.row.values[BODY]).toBe('We open at ten');
  });

  it('is discarded', async () => {
    const { discard, shown } = await setUp();
    expect(await discard()).toEqual({ result: 'discarded' });
    expect(shown()).toBeUndefined();
  });

  it.each([
    ['too_long', 'x'.repeat(20_001)],
    ['required', ' '],
  ])('is refused with `%s`, and the edited text stays', async (code, text) => {
    const { s, o, draft, approve, shown } = await setUp();
    await o.type({ edits: { [draft]: text } });
    expect(await approve(text)).toMatchObject({ result: 'refused', error: { refusal: code } });
    expect(o.draft().edits).toEqual({ [draft]: text });
    expect(shown()?.deliveryState?.state).toBe('draft');
    expect(s.count('inbox.leads.timeline')).toBe(0);
  });

  it('is refused without the right to change the conversation', async () => {
    const { s, approve, discard } = await setUp();
    s.rights.update = false;
    const refused = { result: 'refused', error: { refusal: 'FORBIDDEN', noAnswer: false } };
    expect(await approve()).toMatchObject(refused);
    expect(await discard()).toMatchObject(refused);
  });
});

describe('a draft somebody was faster with', () => {
  const press = ['approve', 'discard'] as const;

  it.each(press)('was sent by a colleague (%s)', async (button) => {
    const all = await setUp();
    all.colleagueSends('sent', 'We are closed');
    await all.o.type({ edits: { [all.draft]: 'We open at ten' } });
    expect(await all[button]('We open at ten')).toEqual({ result: 'sent' });
    expect(all.shown()?.row.values[BODY]).toBe('We are closed');
    // It did not go out: the screen moves it to the reply box.
    expect(all.o.draft().edits).toEqual({ [all.draft]: 'We open at ten' });
  });

  it.each(press)('was discarded (%s)', async (button) => {
    const all = await setUp();
    all.s.colleagueDiscards(all.draft);
    await all.o.type({ edits: { [all.draft]: 'We open at ten' } });
    expect(await all[button]('We open at ten')).toEqual({ result: 'discarded' });
    expect(all.shown()).toBeUndefined();
    expect(all.o.draft().edits).toEqual({ [all.draft]: 'We open at ten' });
  });

  it.each(press)('was replaced by the AI (%s)', async (button) => {
    const all = await setUp();
    all.s.colleagueDiscards(all.draft);
    const next = all.s.addDraft(all.conversation, 'We open at eight');
    expect(await all[button]()).toEqual({ result: 'replaced' });
    expect(all.shown()).toBeUndefined();
    expect(all.o.timeline().messages.at(-1)?.row.id).toBe(next);
  });

  it('was replaced also when a read took it off the screen during the call', async () => {
    const { s, lead, conversation, draft, o, shown } = await setUp();
    const answer = s.holdNext(APPROVE);
    let result: InboxDraftResult | undefined;
    await act(async () => {
      void o
        .inbox()
        .approveDraft?.(lead, draft)
        .then((r) => {
          result = r;
        });
    });
    s.colleagueDiscards(draft);
    s.addDraft(conversation, 'We open at eight');
    await tick(30_100);
    expect(shown()).toBeUndefined();
    await act(async () => answer());
    await tick(1);
    expect(result).toEqual({ result: 'replaced' });
  });

  it('is not said to be discarded when its conversation cannot be read any more', async () => {
    const { s, lead, conversation, approve } = await setUp();
    s.addMessage(s.addConversation(lead, 'whatsapp'), { body: 'Elsewhere' });
    // The timeline shows none of its messages from now on.
    s.colleagueChanges(conversation, {
      [fieldIdOf('inbox_conversation', 'lead')]: s.addLead('Bob'),
    });
    s.refuseNext(APPROVE, 'NOT_FOUND');
    expect(await approve()).toMatchObject({ result: 'refused', error: { refusal: 'NOT_FOUND' } });
  });

  it('a draft in another conversation of the lead replaces nothing', async () => {
    const { s, lead, draft, approve } = await setUp();
    s.colleagueDiscards(draft);
    s.addDraft(s.addConversation(lead, 'whatsapp'), 'Something else');
    expect(await approve()).toEqual({ result: 'discarded' });
  });

  it('is gone when its record is still there, and was sent when a later rule skipped it', async () => {
    const first = await setUp();
    first.s.setDelivery(first.draft, 'skipped');
    expect(await first.approve()).toEqual({ result: 'discarded' });
    await first.o.unmount();
    const second = await setUp();
    second.colleagueSends('skipped');
    expect(await second.approve()).toEqual({ result: 'sent' });
    expect(second.shown()?.deliveryState?.state).toBe('skipped');
  });

  it('`CONFLICT` with the reason `draft`: the state decides', async () => {
    const { s, o, draft, approve, colleagueSends } = await setUp();
    s.refuseNext(APPROVE, 'CONFLICT', { reason: 'draft' });
    expect(await approve()).toEqual({ result: 'draft' });
    s.refuseNext(APPROVE, 'CONFLICT', { reason: 'draft' });
    colleagueSends();
    await o.type({ edits: { [draft]: 'x' } });
    expect(await approve('x')).toEqual({ result: 'sent' });
    expect(o.draft().edits).toEqual({ [draft]: 'x' });
  });

  it('below the newest page is found there', async () => {
    const { s, conversation, draft, approve, shown, o } = await setUp();
    for (let k = 0; k < 60; k += 1) {
      s.addMessage(conversation, { body: `m${k}`, at: Date.now() + k });
    }
    s.refuseNext(APPROVE, 'CONFLICT', { reason: 'draft' });
    expect(await approve()).toEqual({ result: 'draft' });
    s.colleagueDiscards(draft);
    expect(await approve()).toEqual({ result: 'discarded' });
    expect(shown()).toBeUndefined();
    expect(o.timeline().messages.length).toBeGreaterThanOrEqual(50);
  });
});

describe('a lost answer', () => {
  it('to "Send" that was taken: sent, once, and the edited text is not kept', async () => {
    const { s, o, draft, approve, shown } = await setUp();
    await o.type({ edits: { [draft]: 'We open at ten' } });
    s.loseNext(APPROVE);
    expect(await approve('We open at ten')).toEqual({ result: 'sent' });
    expect(s.counts()).toEqual({ [APPROVE]: 1, 'inbox.leads.timeline': 1 });
    expect(shown()?.deliveryState?.state).toBe('queued');
    expect(o.draft().edits).toEqual({});
  });

  it('to "Send" that never arrived: the draft is still there', async () => {
    const { s, o, draft, approve, shown } = await setUp();
    await o.type({ edits: { [draft]: 'We open at ten' } });
    s.refuseNext(APPROVE, 'SERVICE_UNAVAILABLE');
    expect(await approve('We open at ten')).toEqual({ result: 'draft' });
    expect(shown()?.deliveryState?.state).toBe('draft');
    expect(o.draft().edits).toEqual({ [draft]: 'We open at ten' });
    expect(await approve('We open at ten')).toEqual({ result: 'sent' });
  });

  it('to "Discard", in both outcomes', async () => {
    const { s, conversation, discard } = await setUp();
    s.refuseNext(DISCARD, 'TENANT_BUSY');
    expect(await discard()).toEqual({ result: 'draft' });
    s.loseNext(DISCARD);
    s.addDraft(conversation, 'Another one');
    expect(await discard()).toEqual({ result: 'discarded' });
  });

  it('with a timeline that cannot be read says that nobody knows', async () => {
    const { s, approve } = await setUp();
    s.loseNext(APPROVE);
    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    expect(await approve()).toMatchObject({ result: 'refused', error: { noAnswer: true } });
  });
});

describe('the hold of the AI', () => {
  it('is taken for a day or until it is given back, and the options are read again', async () => {
    const { s, lead, conversation, o, ai } = await setUp();
    expect(ai()).toEqual({ state: 'on', pausedUntil: null });
    const held = await o.after(async (i) => i.takeOver?.(lead, conversation));
    expect(held).toEqual({ aiState: 'paused', pausedUntil: ai()?.pausedUntil });
    expect(held?.pausedUntil).toMatch(/^2026-12-24T09:00/);
    expect(s.counts()).toEqual({
      'inbox.conversations.takeOver': 1,
      'inbox.conversations.replyOptions': 1,
    });
    expect(await o.after(async (i) => i.takeOver?.(lead, conversation, 'released'))).toEqual({
      aiState: 'paused',
      pausedUntil: null,
    });
    expect(s.calls.filter((c) => c.procedure === 'inbox.conversations.takeOver')[1]?.input).toEqual(
      { id: conversation, until: 'released' },
    );
    expect(await o.after(async (i) => i.release?.(lead, conversation))).toEqual({
      aiState: 'on',
      pausedUntil: null,
    });
    expect(ai()).toEqual({ state: 'on', pausedUntil: null });
  });

  it('is shown as answered when the options cannot be read after it', async () => {
    const { s, lead, conversation, o, ai } = await setUp();
    const end = new Date(Date.now() + 3_600_000).toISOString();
    s.colleagueHolds(lead, end, true);
    // The end of a hold that is left is not in the answer: nothing is made up.
    await o.after(async (i) => i.release?.(lead, conversation));
    expect(ai()).toEqual({ state: 'paused', pausedUntil: end });
    s.refuseNext('inbox.conversations.replyOptions', 'SERVICE_UNAVAILABLE');
    await o.after(async (i) => i.release?.(lead, conversation));
    expect(ai()).toEqual({ state: 'paused', pausedUntil: end });

    s.colleagueHolds(lead);
    s.refuseNext('inbox.conversations.replyOptions', 'SERVICE_UNAVAILABLE');
    await o.after(async (i) => i.release?.(lead, conversation));
    expect(ai()).toEqual({ state: 'on', pausedUntil: null });
    s.refuseNext('inbox.conversations.replyOptions', 'SERVICE_UNAVAILABLE');
    await o.after(async (i) => i.takeOver?.(lead, conversation, 'released'));
    expect(ai()).toEqual({ state: 'paused', pausedUntil: null });
  });

  it('stays paused where a colleague holds another conversation', async () => {
    const { s, lead, conversation, o, ai } = await setUp();
    s.colleagueHolds(lead, null, true);
    expect(await o.after(async (i) => i.release?.(lead, conversation))).toEqual({
      aiState: 'paused',
      pausedUntil: null,
    });
    expect(ai()?.state).toBe('paused');
  });

  it('a refusal rejects, and a lost answer shows what stands', async () => {
    const { s, lead, conversation, o, ai } = await setUp();
    s.loseNext('inbox.conversations.takeOver');
    await expect(
      o.after(async (i) => i.takeOver?.(lead, conversation, 'released')),
    ).rejects.toMatchObject({ noAnswer: true });
    expect(ai()?.state).toBe('paused');
    s.rights.update = false;
    await expect(o.after(async (i) => i.release?.(lead, conversation))).rejects.toMatchObject({
      refusal: 'FORBIDDEN',
    });
  });
});

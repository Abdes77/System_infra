// The rules of the AI in a conversation: what its state says, what became of a draft by the loaded
// messages, and how an edited text joins what stands in the reply box.
import { describe, expect, it } from 'vitest';
import {
  aiView,
  type DraftPlace,
  draftFate,
  withEdit,
} from '../../src/blocks/inboxConversation/ai-model.ts';
import type { InboxMessageItem, InboxReplyOptions } from '../../src/inbox.ts';

type Ai = InboxReplyOptions['ai'];

describe('aiView', () => {
  it('shows nothing without an AI, and for a state this version does not know', () => {
    expect(aiView(undefined)).toBe(null);
    expect(aiView(null)).toBe(null);
    expect(aiView({ state: 'resting', pausedUntil: null } as unknown as Ai)).toBe(null);
  });

  it('offers to take over an AI that answers, and nothing for one that is off', () => {
    expect(aiView({ state: 'on', pausedUntil: null })).toEqual({
      text: 'ai.on',
      until: null,
      actions: ['takeOver', 'takeOverUntilReleased'],
    });
    expect(aiView({ state: 'off', pausedUntil: null })).toEqual({
      text: 'ai.off',
      until: null,
      actions: [],
    });
  });

  it('gives back a paused one; one with an end can be held longer', () => {
    const end = '2026-12-24T12:00:00.000Z';
    expect(aiView({ state: 'paused', pausedUntil: null })).toEqual({
      text: 'ai.pausedUntilReleased',
      until: null,
      actions: ['giveBack'],
    });
    expect(aiView({ state: 'paused', pausedUntil: end })).toEqual({
      text: 'ai.pausedUntil',
      until: Date.parse(end),
      actions: ['giveBack', 'takeOverUntilReleased'],
    });
    // An end that is no time is not shown as one.
    expect(aiView({ state: 'paused', pausedUntil: 'soon' })).toMatchObject({
      text: 'ai.paused',
      until: null,
    });
  });
});

describe('draftFate', () => {
  const item = (id: string, state: string | null, conversationId = 'c', at = 1, by?: string) =>
    ({
      row: { id, values: { at, ...(by ? { by } : {}) } },
      conversationId,
      deliveryState: state === null ? null : { direction: 'out', state },
    }) as unknown as InboxMessageItem;
  const read = {
    at: (i: InboxMessageItem) => Number(i.row.values.at),
    hasApprover: (i: InboxMessageItem) => i.row.values.by !== undefined,
  };
  const place: DraftPlace = { conversationId: 'c', at: 5, body: '' };
  const fate = (messages: InboxMessageItem[], from: DraftPlace | undefined, hasOlder = false) =>
    draftFate('d', from, { messages, hasOlder }, read);

  it('is none while the draft stands, or while nothing tells', () => {
    expect(fate([item('d', 'draft')], place)).toBe(null);
    expect(fate([item('d', null)], place)).toBe(null);
  });

  it('is sent in every state after the draft, and by whoever approved a skipped one', () => {
    for (const state of ['queued', 'sending', 'sent', 'failed']) {
      expect(fate([item('d', state)], place)).toBe('sent');
    }
    expect(fate([item('d', 'skipped', 'c', 5, 'u2')], place)).toBe('sent');
    expect(fate([item('d', 'skipped')], place)).toBe('discarded');
  });

  it('is replaced only by a draft of its own conversation', () => {
    expect(fate([item('n', 'draft')], place)).toBe('replaced');
    expect(fate([item('n', 'draft', 'other')], place)).toBe('discarded');
    expect(fate([item('n', 'sent')], place)).toBe('discarded');
    // Not seen: its conversation is not known, and that it is gone is true either way.
    expect(fate([item('n', 'draft')], undefined)).toBe('discarded');
  });

  it('says nothing of a draft that may stand among older messages', () => {
    const newer = [item('m', 'stored', 'c', 9)];
    expect(fate(newer, place, true)).toBe(null);
    expect(fate(newer, undefined, true)).toBe(null);
    expect(fate([], place, true)).toBe(null);
    // Newer than the oldest that is loaded: it would be among them.
    expect(fate([item('m', 'stored', 'c', 1), ...newer], place, true)).toBe('discarded');
    expect(fate(newer, place, false)).toBe('discarded');
  });
});

describe('withEdit', () => {
  it('stands before what is there, with an empty line between', () => {
    expect(withEdit('edited', 'typed')).toBe('edited\n\ntyped');
    expect(withEdit('edited', '')).toBe('edited');
    expect(withEdit('edited', ' \n')).toBe('edited');
  });
});

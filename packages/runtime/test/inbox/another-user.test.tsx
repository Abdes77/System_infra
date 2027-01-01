// Somebody else signs in, in another tab, while a write of the member before is under way: its answer
// lands nowhere in the client, and nothing of it is sent again, which would be in the next one's name.
import type { InboxAccess } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY, typeKey } from '../../src/data/keys.ts';
import { type meOf, tick } from '../data/helpers.tsx';
import { type OpenLead, openLead, REPEATS_MS } from './open-lead.tsx';
import { createStandIn } from './stand-in.ts';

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
  const conversation = s.addConversation(lead, 'whatsapp');
  const failed = s.addMessage(conversation, { direction: 'out', state: 'failed', body: 'Hi' });
  const draft = s.addDraft(conversation, 'Of the AI');
  let conversations: ReturnType<InboxAccess['useConversations']> | undefined;
  const o = await openLead(s, lead, {
    also(inbox) {
      conversations = inbox.useConversations(lead);
    },
  });
  open = o;
  const item = conversations?.items[0];
  if (!item) throw new Error('the conversation is not there');
  const row = s.lead(lead)?.row;
  if (!row) throw new Error('the lead is not there');
  const signIn = async () => {
    const me = s.api.me as unknown as { get(): Promise<ReturnType<typeof meOf>> };
    const get = me.get;
    me.get = async () => {
      const answer = await get();
      return { ...answer, user: { ...answer.user, id: 'u2' } };
    };
    await act(async () => void (await o.client.refetchQueries({ queryKey: ME_KEY })));
    await tick(1);
  };
  /** The row of the record under the keys that name no user. */
  const held = (id: string, typeId: string) =>
    JSON.stringify(
      o.client.getQueriesData({ queryKey: typeKey('t1', typeId) }).map(([, data]) => data),
    ).includes(id);
  /** What is cached under the keys of the member before. */
  const ofTheFirst = () =>
    o.client
      .getQueryCache()
      .getAll()
      .filter(({ queryKey, state }) => queryKey[2] === 'u1' && state.data !== undefined).length;
  return { s, o, lead, row, item, failed, draft, signIn, held, ofTheFirst };
}
type SetUp = Awaited<ReturnType<typeof setUp>>;

const press = (t: SetUp, call: (inbox: InboxAccess) => Promise<unknown>) =>
  act(async () => void call(t.o.inbox()).catch(() => {}));

const CALLS = {
  assignLead: ['records.update', (t: SetUp) => (i: InboxAccess) => i.assignLead(t.row, 'u1')],
  setStatus: [
    'inbox.conversations.setStatus',
    (t: SetUp) => (i: InboxAccess) => i.setStatus(t.item, 'closed'),
  ],
  retry: ['inbox.messages.retry', (t: SetUp) => (i: InboxAccess) => i.retry(t.lead, t.failed)],
  markRead: ['inbox.leads.markRead', (t: SetUp) => (i: InboxAccess) => i.markRead(t.lead)],
} as const;

describe('a write of the member before', () => {
  it.each(['assignLead', 'setStatus'] as const)(
    '%s: a late answer, also a conflict, lands nowhere',
    async (name) => {
      const [procedure, call] = CALLS[name];
      for (const conflict of [false, true]) {
        const t = await setUp();
        if (conflict) t.s.colleagueChanges(name === 'assignLead' ? t.lead : t.item.row.id);
        const { id, typeId } = name === 'assignLead' ? t.row : t.item.row;
        const answer = t.s.holdNext(procedure);
        await press(t, call(t));
        await t.signIn();
        expect(t.held(id, typeId)).toBe(false);
        answer();
        await tick(10);
        expect(t.s.count(procedure)).toBe(1);
        expect(t.held(id, typeId)).toBe(false);
        expect(t.ofTheFirst()).toBe(0);
        await t.o.unmount();
      }
    },
  );

  it.each(['assignLead', 'retry', 'markRead'] as const)(
    '%s: without an answer it is not sent again',
    async (name) => {
      const [procedure, call] = CALLS[name];
      const t = await setUp();
      const before = t.s.count(procedure);
      t.s.refuseNext(procedure, 'TENANT_BUSY');
      await press(t, call(t));
      expect(t.s.count(procedure)).toBe(before + 1);
      await t.signIn();
      await tick(REPEATS_MS);
      expect(t.s.count(procedure)).toBe(before + 1);
    },
  );

  it('its discard of a draft is not the answer to the approval of the next one', async () => {
    const t = await setUp();
    const answer = t.s.holdNext('inbox.messages.discardDraft');
    await press(t, (i) => i.discardDraft?.(t.lead, t.draft) as Promise<unknown>);
    await t.signIn();
    await press(t, (i) => i.approveDraft?.(t.lead, t.draft, 'Mine') as Promise<unknown>);
    expect(t.s.count('inbox.messages.approveDraft')).toBe(1);
    answer();
    await tick(10);
  });
});

it.each(['answered', 'refused'])(
  'the link of a file %s late is not given to the next one',
  async (how) => {
    const t = await setUp();
    const file = { id: 'a', name: 'a.png', size: 1, contentType: 'image/png', createdAt: '' };
    // One that is not checked yet is refused, and only when the answer is let go.
    const status = how === 'answered' ? 'clean' : 'scanning';
    const message = t.s.addMessage(t.item.row.id, { files: [{ ...file, status }] });
    const answer = t.s.holdNext('files.download');
    const link = t.o
      .inbox()
      .fileLink?.(message, 'a')
      .catch((error: unknown) => error);
    await tick(1);
    expect(t.s.count('files.download')).toBe(1);
    await t.signIn();
    answer();
    await tick(1);
    expect(await link).toMatchObject({ code: 'UNAUTHENTICATED', refusal: 'UNAUTHENTICATED' });
  },
);

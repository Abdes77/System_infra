// The writes of state and assignee at their version, and mark as read (spec QU17.11, QU17.12): what a
// refusal says, and that the new value is on screen after a conflict.
import type { InboxConversationsState, InboxLeadState, InboxLeadsState } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFresh } from '../../src/data/cache.ts';
import { listKey, recordKey } from '../../src/data/keys.ts';
import { tick } from '../data/helpers.tsx';
import { fieldIdOf } from '../mount-block.tsx';
import { type OpenLead, openLead, REPEATS_MS } from './open-lead.tsx';
import { COLLEAGUE, CONVERSATION_TYPE, createStandIn, LEAD_TYPE, MEMBER } from './stand-in.ts';

const STATUS = fieldIdOf('inbox_conversation', 'status');
const ASSIGNEE = fieldIdOf('inbox_conversation', 'assignee');
const LEAD_ASSIGNEE = fieldIdOf('lead', 'assignee');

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
  let leads: InboxLeadsState | undefined;
  let one: InboxLeadState | undefined;
  let conversations: InboxConversationsState | undefined;
  const o = await openLead(s, lead, {
    also(inbox) {
      leads = inbox.useLeads();
      one = inbox.useLead(lead);
      conversations = inbox.useConversations(lead);
    },
  });
  open = o;
  s.forget();
  const item = () => conversations?.items[0] as NonNullable<InboxConversationsState['items'][0]>;
  const row = () => one?.row as NonNullable<InboxLeadState['row']>;
  const inList = () => leads?.items.find((i) => i.row.id === lead);
  return { s, lead, conversation, o, item, row, inList };
}

describe('state and assignee of a conversation', () => {
  it('are written at the version shown, and the new value is on screen', async () => {
    const { s, conversation, o, item } = await setUp();
    const { version } = item().row;
    const next = await o.after((i) => i.setStatus(item(), 'closed'));
    expect(next.row.values[STATUS]).toBe('closed');
    expect(item()).toEqual(next);
    expect(s.calls[0]?.input).toEqual({
      id: conversation,
      expectedVersion: version,
      status: 'closed',
    });
    await o.after((i) => i.assign(item(), COLLEAGUE));
    expect(item().row.values[ASSIGNEE]).toBe(COLLEAGUE);
    await o.after((i) => i.assign(item(), null));
    expect(item().row.values[ASSIGNEE]).toBeUndefined();
    expect(s.count('inbox.conversations.list')).toBe(3);
  });

  it('a conflict rejects with the conversation as it is, which is on screen before a read', async () => {
    const { s, conversation, o, item } = await setUp();
    s.colleagueChanges(conversation, { [STATUS]: 'pending' });
    // The read that follows never comes back: what is shown is the answer's.
    s.holdNext('inbox.conversations.list');
    const stale = item();
    await expect(o.after((i) => i.setStatus(stale, 'closed'))).rejects.toMatchObject({
      code: 'CONFLICT',
      noAnswer: false,
      current: { id: conversation, values: { [STATUS]: 'pending' } },
    });
    expect(item().row.values[STATUS]).toBe('pending');
    expect(item().channelKind).toBe('email');
    expect(s.conversation(conversation)?.row.values[STATUS]).toBe('pending');
    // At the new version it goes.
    await o.after((i) => i.setStatus(item(), 'closed'));
    expect(item().row.values[STATUS]).toBe('closed');
  });

  it('`FORBIDDEN` leaves the old value', async () => {
    const { s, o, item } = await setUp();
    s.rights.update = false;
    const before = item();
    for (const call of [
      () => o.after((i) => i.setStatus(item(), 'closed')),
      () => o.after((i) => i.assign(item(), MEMBER)),
    ]) {
      await expect(call()).rejects.toMatchObject({ refusal: 'FORBIDDEN', noAnswer: false });
    }
    expect(item()).toEqual(before);
  });

  it('without an answer it is not sent twice, and the conversation is read again', async () => {
    const { s, o, item } = await setUp();
    s.loseNext('inbox.conversations.setStatus');
    await expect(o.after((i) => i.setStatus(item(), 'closed'), 5_000)).rejects.toMatchObject({
      noAnswer: true,
    });
    expect(s.count('inbox.conversations.setStatus')).toBe(1);
    expect(item().row.values[STATUS]).toBe('closed');
  });

  it('the copies under `records` follow, and are asked anew', async () => {
    const { s, conversation, o, item } = await setUp();
    const copy = recordKey('t1', CONVERSATION_TYPE, conversation);
    const list = listKey('t1', { typeId: CONVERSATION_TYPE });
    o.client.setQueryData(copy, item().row);
    o.client.setQueryData(list, { pages: [{ rows: [item().row], nextCursor: null }] });
    const next = await o.after((i) => i.setStatus(item(), 'closed'));
    expect(o.client.getQueryData(copy)).toEqual(next.row);
    expect(o.client.getQueryData(list)).toMatchObject({ pages: [{ rows: [next.row] }] });
    expect(o.client.getQueryState(copy)?.isInvalidated).toBe(true);
    expect(isFresh(o.client, 't1', CONVERSATION_TYPE)).toBe(true);
    s.colleagueChanges(conversation, { [STATUS]: 'pending' });
    await expect(o.after((i) => i.setStatus(next, 'open'))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(o.client.getQueryData(copy)).toMatchObject({ values: { [STATUS]: 'pending' } });
  });
});

describe('the assignee of a lead', () => {
  it('is written through its record, and the lead and the list show it', async () => {
    const { s, lead, o, row, inList } = await setUp();
    const { version } = row();
    const next = await o.after((i) => i.assignLead(row(), COLLEAGUE));
    expect(s.calls[0]).toMatchObject({
      procedure: 'records.update',
      input: {
        typeId: LEAD_TYPE,
        id: lead,
        expectedVersion: version,
        values: { [LEAD_ASSIGNEE]: COLLEAGUE },
        commandId: expect.any(String),
      },
    });
    expect(row()).toEqual(next);
    expect(inList()?.row).toEqual(next);
    expect(s.count('records.get')).toBe(1);
    await o.after((i) => i.assignLead(row(), null));
    expect(row().values[LEAD_ASSIGNEE]).toBeUndefined();
  });

  it('a conflict rejects with the lead as it is, and shows it', async () => {
    const { s, lead, o, row, inList } = await setUp();
    s.colleagueChanges(lead, { [LEAD_ASSIGNEE]: COLLEAGUE });
    s.holdNext('records.get');
    const stale = row();
    await expect(o.after((i) => i.assignLead(stale, MEMBER))).rejects.toMatchObject({
      code: 'CONFLICT',
      current: { id: lead, values: { [LEAD_ASSIGNEE]: COLLEAGUE } },
    });
    expect(row().values[LEAD_ASSIGNEE]).toBe(COLLEAGUE);
    expect(inList()?.row.values[LEAD_ASSIGNEE]).toBe(COLLEAGUE);
  });

  it('without an answer it is repeated under the same id', async () => {
    const { s, o, row } = await setUp();
    s.refuseNext('records.update', 'TENANT_BUSY');
    await o.after((i) => i.assignLead(row(), MEMBER), REPEATS_MS);
    const ids = s.calls
      .filter((c) => c.procedure === 'records.update')
      .map((c) => (c.input as { commandId: string }).commandId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
    expect(row().values[LEAD_ASSIGNEE]).toBe(MEMBER);
  });
});

it('the assignee of a lead whose answer is lost is no conflict with itself', async () => {
  const { s, o, row } = await setUp();
  s.loseNext('records.update');
  const next = await o.after((i) => i.assignLead(row(), MEMBER), REPEATS_MS);
  expect(next.values[LEAD_ASSIGNEE]).toBe(MEMBER);
  expect(s.count('records.update')).toBe(2);
});

describe('mark as read', () => {
  it('sets the count of the list to 0 at once', async () => {
    const { s, lead, o, inList } = await setUp();
    expect([inList()?.unreadCount, o.timeline().unread]).toEqual([1, true]);
    await o.after((i) => i.markRead(lead));
    expect([inList()?.unreadCount, o.timeline().unread]).toEqual([0, false]);
    expect(s.counts()).toEqual({ 'inbox.leads.markRead': 1 });
  });

  it('leaves the list that was read last the one that decides for other leads', async () => {
    const s = createStandIn();
    const add = (name: string) => {
      const id = s.addLead(name);
      s.addMessage(s.addConversation(id, 'email'), { at: Date.now() - 60_000 });
      return id;
    };
    const [ada, bob] = [add('Ada'), add('Bob')];
    let leads: InboxLeadsState | undefined;
    const o = await openLead(s, ada, {
      also(inbox) {
        leads = inbox.useLeads();
      },
    });
    open = o;
    await act(async () => leads?.setFilter({ channel: 'email' }));
    await tick(1_000);
    // Read by a colleague: the first list, opened again, knows; the one of the channel does not.
    const lead = s.lead(ada);
    if (lead) lead.unread = 0;
    await act(async () => leads?.setFilter({}));
    await tick(1_000);
    expect(o.timeline().unread).toBe(false);
    await o.after((i) => i.markRead(bob));
    expect(o.timeline().unread).toBe(false);
  });

  it('a refusal leaves the count', async () => {
    const { s, lead, o, inList } = await setUp();
    s.refuseNext('inbox.leads.markRead', 'NOT_FOUND');
    await expect(o.after((i) => i.markRead(lead))).rejects.toMatchObject({ refusal: 'NOT_FOUND' });
    expect(inList()?.unreadCount).toBe(1);
  });
});

it('a send refused for its cause names the first issue, not the message', async () => {
  const { s, lead, conversation, o } = await setUp();
  const send = (text: string) =>
    o.after((i) => i.send(lead, { conversationId: conversation, text }));
  expect(await send(' ')).toMatchObject({ result: 'refused', error: { refusal: 'required' } });
  expect(await send('x'.repeat(20_001))).toMatchObject({ error: { refusal: 'too_long' } });
  s.rights.send = false;
  expect(await send('Hello')).toMatchObject({ error: { refusal: 'FORBIDDEN', noAnswer: false } });
});

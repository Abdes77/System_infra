// The AI in the block `inboxConversation`, over the real data layer and the stand-in: whether it
// answers the lead, taking over and giving back, and its drafts: sent, edited, discarded, and what
// is said and kept when somebody was faster, the answer is lost or the right is missing.
import { readFileSync } from 'node:fs';
import type { InboxReplyOptions } from '@erp/blocks';
import type { ResolvedAccess } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The layer is a chunk of its own: loaded here, so that no test waits for the transform.
import '../../src/data/inbox/access.ts';
import { flush, tick } from '../data/helpers.tsx';
import {
  type Access,
  fieldIdOf,
  i18n,
  type MountedBlock,
  mountBlock,
  typeIdOf,
} from '../mount-block.tsx';
import {
  ALL_FEATURES,
  COLLEAGUE,
  CONVERSATION_TYPE,
  createStandIn,
  type StandIn,
  type StandInOptions,
} from './stand-in.ts';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TAKE = 'inbox.conversations.takeOver';
const RELEASE = 'inbox.conversations.release';
const APPROVE = 'inbox.messages.approveDraft';
const DISCARD = 'inbox.messages.discardDraft';
const OPTIONS = 'inbox.conversations.replyOptions';
const BODY = fieldIdOf('inbox_message', 'body');
const APPROVER = fieldIdOf('inbox_message', 'author_user');
const AUTHOR = fieldIdOf('inbox_message', 'author');

const NO_RIGHT =
  'You can see this but not change it. The person it belongs to, a manager or an administrator can.';
const WHOLE = 'This applies to the whole lead, on every channel.';
// The server says `on` for a channel where the AI only writes drafts too.
const ON = 'The AI is on for this lead. It answers, or writes drafts for a member to send.';
const UNREAD = 'It could not be checked just now whether the AI is on for this lead.';
const HELD = 'The AI is paused for this lead until someone gives it back.';
const until = (at: number) =>
  `The AI is paused for this lead until ${new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(at)}.`;
const SENT = 'This draft was already sent.';
const REPLACED = 'The AI wrote a new draft instead.';
const DISCARDED = 'This draft was discarded.';
const KEPT = 'Your edited text is now in the answer box.';

let mounted: MountedBlock | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  await act(async () => void (await i18n.changeLanguage('en')));
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function show(s: StandIn, lead: string, access?: Access) {
  mounted = await mountBlock({
    type: 'inboxConversation',
    // The variable lets a test leave the lead and come back while the app stays open.
    settings: { leadId: { var: 'vars.lead' } },
    vars: { lead },
    api: s.api,
    features: s.features,
    ...(access ? { access } : {}),
  });
  await flush();
}
const goTo = async (lead: string | null) => {
  await mounted?.setVars({ lead });
  await flush();
};

type Kind = Parameters<StandIn['addConversation']>[1];
/** A lead with a conversation per kind; the customer wrote in each, in the last one last. */
function withLead(kinds: Kind[] = ['email'], options: StandInOptions = {}) {
  const s = createStandIn(options);
  const lead = s.addLead('Ada');
  const ids = kinds.map((kind, k) => {
    const id = s.addConversation(lead, kind);
    s.addMessage(id, { body: `on ${kind}`, at: NOW - (kinds.length - k) * MINUTE });
    return id;
  });
  return { s, lead, ids, first: ids[0] as string, last: ids.at(-1) as string };
}
/** A lead with one conversation in which the AI has a draft ready, opened. */
async function withDraft(kind: Kind = 'email', access?: Access) {
  const all = withLead([kind]);
  const draft = all.s.addDraft(all.first, 'We open at nine');
  await show(all.s, all.lead, access);
  all.s.forget();
  return { ...all, draft };
}

const host = () => (mounted as MountedBlock).host;
const wordsOf = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const buttonsOf = (within: Element | null | undefined) => [
  ...(within?.querySelectorAll('button') ?? []),
];
const names = (within: Element | null | undefined) => buttonsOf(within).map(wordsOf);
const button = (name: string, within: Element | null | undefined) =>
  buttonsOf(within).find((b) => wordsOf(b) === name);
const header = () => host().querySelector('[data-slot="inbox-header"]') as HTMLElement;
const ai = () => host().querySelector('[data-slot="inbox-ai"]') as HTMLElement;
const state = () => wordsOf(ai()?.querySelector('[role="status"]'));
const alertsOf = (within: Element) =>
  [...within.querySelectorAll('[role="alert"]')].map((el) => wordsOf(el));
const notes = (within: Element | null) =>
  [...(within?.querySelectorAll<HTMLElement>('p[tabindex="0"]') ?? [])].filter(
    (p) => wordsOf(p) === NO_RIGHT,
  );
const log = () => host().querySelector('[role="log"]') as HTMLElement;
const itemOf = (id: string) => host().querySelector(`li[data-message-id="${id}"]`) as HTMLElement;
const editor = (id: string) => itemOf(id)?.querySelector('textarea') as HTMLTextAreaElement;
const box = () => host().querySelector('[data-slot="inbox-reply"] textarea') as HTMLTextAreaElement;
const outcome = () => wordsOf(host().querySelector('[data-slot="inbox-draft-outcome"]'));
const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement;
const inputs = (s: StandIn, procedure: string) =>
  s.calls.filter((c) => c.procedure === procedure).map((c) => c.input);

const press = async (b: HTMLElement | undefined, ms = 1) => {
  if (!b) throw new Error('there is no such button');
  await act(async () => {
    b.focus();
    b.click();
  });
  await tick(ms);
  await flush();
};
const type = (field: HTMLTextAreaElement, text: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    set?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
/** A click of a mouse or a finger; `detail` counts the clicks at one place, where a browser does. */
const click = async (b: HTMLElement | undefined, detail: number) => {
  if (!b) throw new Error('there is no such button');
  await act(async () => {
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  });
  await flush();
};
/** Whether a key held down on the element is kept from pressing it again. */
const isHeldBack = async (el: HTMLElement | undefined) => {
  const event = { key: 'Enter', repeat: true, bubbles: true, cancelable: true };
  const held = new KeyboardEvent('keydown', event);
  await act(async () => void el?.dispatchEvent(held));
  return held.defaultPrevented;
};
/** Past the 30-second poll. */
const poll = () => tick(30_100);
/** Opens the text field of the draft and types into it. */
async function edit(id: string, text: string) {
  await press(button('Edit', itemOf(id)));
  await type(editor(id), text);
}
/** A colleague pressed "Send" of the draft, with `body` when they edited it. */
function colleagueSends(s: StandIn, id: string, body?: string) {
  s.setDelivery(id, 'queued');
  s.colleagueChanges(id, { [APPROVER]: COLLEAGUE, ...(body ? { [BODY]: body } : {}) });
}
const setOwner = (s: StandIn, conversation: string, ownerId: string) => {
  const found = s.conversation(conversation) as { row: { ownerId: string | null } };
  found.row = { ...found.row, ownerId };
};
/** Makes the reply options say this of the AI. */
function answerAi(s: StandIn, ai: InboxReplyOptions['ai'] | (() => InboxReplyOptions['ai'])) {
  const { conversations } = s.api.inbox as unknown as {
    conversations: { replyOptions(input: { id: string }): Promise<InboxReplyOptions> };
  };
  const { replyOptions } = conversations;
  conversations.replyOptions = async (input) => ({
    ...(await replyOptions(input)),
    ai: typeof ai === 'function' ? ai() : ai,
  });
}
/** The rules of the role Sales as the template has them: it changes only what it owns. */
function salesAccess(): Access {
  const roles = JSON.parse(readFileSync('templates/crm/objects/roles.json', 'utf8')) as {
    objects: { key: string; body: { rules: Record<string, never> } }[];
  };
  const rules = roles.objects.find((o) => o.key === 'sales')?.body.rules as Record<string, never>;
  return {
    lead: rules[typeIdOf('lead')],
    inbox_conversation: rules[CONVERSATION_TYPE],
    inbox_message: rules[typeIdOf('inbox_message')],
  } as unknown as Access;
}
/** The rights of a member who may change conversations of their own only. */
const OWN_ONLY: Access = {
  inbox_conversation: {
    update: (salesAccess().inbox_conversation as { update: ResolvedAccess }).update,
  },
};

describe('the state of the AI', () => {
  it('is not there without the feature, and a draft then has no buttons', async () => {
    const { s, lead, first } = withLead(['email'], {
      features: ALL_FEATURES.filter((f) => f !== 'inbox.ai.reply'),
    });
    const draft = s.addDraft(first, 'We open at nine');
    await show(s, lead);
    expect(ai()).toBe(null);
    expect(wordsOf(itemOf(draft))).toContain('We open at nine');
    expect(names(itemOf(draft))).toEqual([]);
  });

  it('is not there when the options have none', async () => {
    const { s, lead } = withLead();
    answerAi(s, null);
    await show(s, lead);
    expect(s.count(OPTIONS)).toBe(1);
    expect(ai()).toBe(null);
  });

  it('is that of a website chat in which the customer waits, by its name, while none is chosen', async () => {
    // Beside another channel a website chat is not chosen by itself; the AI may answer there.
    const { s, lead, first, last } = withLead(['email', 'widget']);
    await show(s, lead);
    expect(state()).toBe(`Website chat: ${ON}`);
    expect(inputs(s, OPTIONS)).toEqual([{ id: last }]);
    // The chat is still not chosen: nobody answers there by accident.
    expect(box()?.value ?? '').toBe('');
    expect(s.count('inbox.messages.send')).toBe(0);
    await press(button('Take over', ai()));
    expect(inputs(s, TAKE)).toEqual([{ id: last }]);
    expect(state().startsWith('Website chat: ')).toBe(true);
    // The customer writes by e-mail: that one is chosen, and needs no name here.
    s.customerWrites(first, 'by e-mail now');
    await poll();
    expect(state()).not.toContain('Website chat');
  });

  it('is not there while none is chosen, for a member who may not answer', async () => {
    const { s, lead } = withLead(['email', 'widget']);
    await show(s, lead, { inbox_message: { create: { allow: false } } });
    expect(ai()).toBe(null);
    expect(s.count(OPTIONS)).toBe(0);
  });

  it.each([
    ['auto', 'The AI is on for this lead. It can answer the customer by itself.'],
    ['draft', 'The AI is on for this lead. It writes drafts for a member to send.'],
  ] as const)('says what the AI does on the channel (%s)', async (mode, text) => {
    const { s, lead } = withLead();
    s.setAiMode(mode);
    await show(s, lead);
    expect(state()).toBe(text);
  });

  it('says that it answers, under the lead, from the options and not from the record', async () => {
    const { s, lead, first } = withLead();
    s.colleagueChanges(first, { [fieldIdOf('inbox_conversation', 'ai_state')]: 'off' });
    await show(s, lead);
    expect(state()).toBe(ON);
    expect(header().contains(ai())).toBe(true);
    expect(names(ai())).toEqual(['Take over', 'Take over until I give it back']);
    expect(wordsOf(ai())).toContain(WHOLE);
    for (const b of buttonsOf(ai())) {
      expect(wordsOf(document.getElementById(b.getAttribute('aria-describedby') ?? ''))).toBe(
        WHOLE,
      );
      // The colour of the AI is on its items only.
      expect(b.dataset.variant).toBe('outline');
    }
    expect(ai().querySelector('[data-variant="signal"]')).toBe(null);
  });

  it('says until when it is paused, and reads again when that has passed', async () => {
    const { s, lead } = withLead();
    s.colleagueHolds(lead, new Date(NOW + HOUR).toISOString());
    await show(s, lead);
    expect(state()).toBe(until(NOW + HOUR));
    expect(names(ai())).toEqual(['Give back', 'Take over until I give it back']);
    await tick(HOUR + 2_000);
    await flush();
    expect(state()).toBe(ON);
  });

  it('asks again where this device is fast and the server still holds the AI', async () => {
    const { s, lead } = withLead();
    const end = new Date(NOW + HOUR).toISOString();
    let held: InboxReplyOptions['ai'] = { state: 'paused', pausedUntil: end };
    answerAi(s, () => held);
    await show(s, lead);
    await tick(HOUR + 2_000);
    await flush();
    expect(state()).toBe(until(NOW + HOUR));
    s.forget();
    held = { state: 'on', pausedUntil: null };
    await tick(61_000);
    await flush();
    expect(state()).toBe(ON);
    expect(s.count(OPTIONS)).toBe(1);
    await tick(HOUR);
    expect(s.count(OPTIONS)).toBe(1);
  });

  it('asks nothing at the end of a hold in a hidden tab, and once on its return', async () => {
    const { s, lead } = withLead();
    s.colleagueHolds(lead, new Date(NOW + HOUR).toISOString());
    await show(s, lead);
    s.forget();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await tick(2 * HOUR);
    expect(s.count(OPTIONS)).toBe(0);
    visibility.mockReturnValue('visible');
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await flush();
    expect(s.count(OPTIONS)).toBe(1);
    expect(state()).toBe(ON);
  });

  it('says that it could not be read, and is there after another try', async () => {
    const { s, lead } = withLead();
    s.refuseNext(OPTIONS, 'SERVICE_UNAVAILABLE');
    await show(s, lead);
    expect(ai()).toBe(null);
    expect(alertsOf(header())).toHaveLength(1);
    expect(alertsOf(header())[0]).toContain(UNREAD);
    await press(button('Try again', header()));
    expect(state()).toBe(ON);
    expect(alertsOf(header())).toEqual([]);
    expect(document.activeElement).toBe(button('Take over', ai()));
  });

  it('says that it is paused until it is given back, and that it is off', async () => {
    const { s, lead } = withLead();
    s.colleagueHolds(lead);
    await show(s, lead);
    expect(state()).toBe(HELD);
    expect(names(ai())).toEqual(['Give back']);
    await mounted?.unmount();

    const off = withLead();
    answerAi(off.s, { state: 'off', pausedUntil: null });
    await show(off.s, off.lead);
    expect(state()).toBe('The AI is off here.');
    expect(names(ai())).toEqual([]);
    expect(notes(ai())).toEqual([]);
  });
});

describe('"Take over" and "Give back"', () => {
  it('holds the AI for a time, and then until it is given back', async () => {
    const { s, lead, first } = withLead();
    await show(s, lead);
    s.forget();
    await press(button('Take over', ai()));
    expect(inputs(s, TAKE)).toEqual([{ id: first }]);
    expect(s.count(OPTIONS)).toBe(1);
    expect(state()).toBe(until(NOW + 24 * HOUR));
    // The button went; the keyboard is at the next one.
    expect(document.activeElement).toBe(button('Give back', ai()));

    await press(button('Take over until I give it back', ai()));
    expect(inputs(s, TAKE)).toEqual([{ id: first }, { id: first, until: 'released' }]);
    expect(state()).toBe(HELD);
    expect(document.activeElement).toBe(button('Give back', ai()));
  });

  it('holds it until it is given back at once', async () => {
    const { s, lead, first } = withLead();
    await show(s, lead);
    await press(button('Take over until I give it back', ai()));
    expect(inputs(s, TAKE)).toEqual([{ id: first, until: 'released' }]);
    expect(state()).toBe(HELD);
  });

  it('gives it back', async () => {
    const { s, lead, first } = withLead();
    s.colleagueHolds(lead);
    await show(s, lead);
    await press(button('Give back', ai()));
    expect(inputs(s, RELEASE)).toEqual([{ id: first }]);
    expect(state()).toBe(ON);
    expect(alertsOf(header())).toEqual([]);
    expect(document.activeElement).toBe(button('Take over', ai()));
  });

  it('says that a colleague holds another conversation when it stays paused', async () => {
    const { s, lead, first } = withLead();
    s.colleagueHolds(lead, null, true);
    await show(s, lead);
    await press(button('Give back', ai()));
    const stays = 'A colleague holds another conversation with this lead. The AI stays paused.';
    expect(alertsOf(ai())).toEqual([stays]);
    expect(state()).toBe(HELD);
    // The colleague gives it back: the sentence would be false, and goes.
    delete s.lead(lead)?.hold;
    s.customerWrites(first);
    await poll();
    expect(alertsOf(ai())).toEqual([]);
    expect(state()).toBe(ON);
  });

  it('is one call for a double press', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    const answer = s.holdNext(TAKE);
    await press(button('Take over', ai()));
    expect(button('Take over', ai())?.getAttribute('aria-disabled')).toBe('true');
    await press(button('Take over', ai()));
    await press(button('Take over until I give it back', ai()));
    await act(async () => answer());
    await flush();
    expect(s.count(TAKE)).toBe(1);
  });

  it('is not undone by a double click, a held key or a second press', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await click(button('Take over', ai()), 1);
    // "Give back" stands there now.
    await click(button('Give back', ai()), 2);
    expect(await isHeldBack(button('Give back', ai()))).toBe(true);
    await press(button('Give back', ai()));
    expect(s.count(RELEASE)).toBe(0);
    expect(state()).toBe(until(NOW + 24 * HOUR));
    await tick(1_000);
    await press(button('Give back', ai()));
    expect(s.count(RELEASE)).toBe(1);
    // Nor is the AI held again by the press after that.
    await press(button('Take over', ai()));
    expect(s.count(TAKE)).toBe(1);
    expect(state()).toBe(ON);
  });

  it('is for the lead it was pressed for, also when another one is open at the answer', async () => {
    const { s, lead, first } = withLead();
    const other = s.addLead('Bo');
    s.addMessage(s.addConversation(other, 'email'), { body: 'from Bo', at: NOW });
    await show(s, lead);
    const answer = s.holdNext(TAKE);
    await press(button('Take over until I give it back', ai()));
    await goTo(other);
    await act(async () => answer());
    await flush();
    expect(inputs(s, TAKE)).toEqual([{ id: first, until: 'released' }]);
    expect(state()).toBe(ON);
    expect(button('Take over', ai())?.getAttribute('aria-disabled')).not.toBe('true');
    await goTo(lead);
    expect(state()).toBe(HELD);
  });

  it('is shown by its answer, also when the state cannot be read after it', async () => {
    const { s, lead } = withLead();
    s.colleagueHolds(lead);
    await show(s, lead);
    s.refuseNext(OPTIONS, 'SERVICE_UNAVAILABLE');
    await press(button('Give back', ai()));
    expect(state()).toBe(ON);
    // What is shown may be old from now on: that is said as well.
    expect(alertsOf(ai())[0]).toContain(UNREAD);
    await press(button('Try again', ai()));
    expect(alertsOf(ai())).toEqual([]);
    expect(document.activeElement).toBe(button('Take over', ai()));
  });

  it('is for the whole lead: every conversation says so', async () => {
    const { s, lead, last } = withLead(['email', 'whatsapp']);
    await show(s, lead);
    await press(button('Take over until I give it back', ai()));
    expect(inputs(s, TAKE)).toEqual([{ id: last, until: 'released' }]);
    // "Answer on" the other one: its state is read, and it is paused as well.
    const select = host().querySelector('[data-slot="inbox-reply"] [role="combobox"]') as Element;
    const key = (el: Element, name: string) =>
      act(async () => {
        (el as HTMLElement).focus();
        el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      });
    await key(select, 'ArrowDown');
    await flush();
    const mail = [...document.querySelectorAll('[role="option"]')].find(
      (o) => wordsOf(o) === 'Email',
    );
    await key(mail as Element, 'Enter');
    await flush();
    expect(state()).toBe(HELD);
  });

  it('follows the member’s own answer, which pauses the AI', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    expect(state()).toBe(ON);
    await type(box(), 'Hello');
    await press(button('Send', host().querySelector('[data-slot="inbox-reply"]')));
    expect(state()).toBe(until(NOW + 24 * HOUR));
  });

  it('says that nobody knows after a lost answer, until the state tells', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    // Not taken: the state is the same.
    s.refuseNext(TAKE, 'SERVICE_UNAVAILABLE');
    await press(button('Take over', ai()));
    expect(state()).toBe(ON);
    expect(alertsOf(ai())).toEqual([
      'The service did not answer, so it is not known whether this was done. Check before you try again.',
    ]);
    // Taken: the state says it, and nothing is unknown any more.
    s.loseNext(TAKE);
    await press(button('Take over', ai()));
    expect(state()).toBe(until(NOW + 24 * HOUR));
    expect(alertsOf(ai())).toEqual([]);
  });

  it('has the sentence of a support session', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    s.invalidNext(TAKE, 'id', 'member_required');
    await press(button('Take over', ai()));
    expect(alertsOf(ai())).toEqual([
      'A support session cannot answer. Ask a member of the workspace.',
    ]);
  });
});

describe('a missing right to change the conversation', () => {
  it('offers the role Sales nothing that would fail, and says so', async () => {
    const { s, lead, first } = withLead();
    const draft = s.addDraft(first, 'We open at nine');
    await show(s, lead, salesAccess());
    expect(state()).toBe(ON);
    expect(names(header())).toEqual([]);
    // One sentence for the conversation's state and its AI, and one at the draft.
    expect(notes(header())).toHaveLength(1);
    expect(wordsOf(itemOf(draft))).toContain('We open at nine');
    expect(names(itemOf(draft))).toEqual([]);
    expect(notes(itemOf(draft))).toHaveLength(1);
    // Reached with the keyboard.
    expect(notes(itemOf(draft))[0]?.tabIndex).toBe(0);
    expect(s.count(TAKE) + s.count(RELEASE) + s.count(APPROVE) + s.count(DISCARD)).toBe(0);
    // Answering stays.
    expect(box()).not.toBe(null);
  });

  it('is decided for the one conversation: an own one has every button', async () => {
    const { s, lead, first } = withLead();
    const draft = s.addDraft(first, 'We open at nine');
    // An id as a condition takes it.
    const me = '0190a2c4-0000-7000-8000-000000000a1e';
    const get = s.api.me.get;
    s.api.me.get = async () => {
      const answer = await get();
      return { ...answer, user: { ...answer.user, id: me } };
    };
    setOwner(s, first, me);
    await show(s, lead, OWN_ONLY);
    expect(names(ai())).toEqual(['Take over', 'Take over until I give it back']);
    expect(names(itemOf(draft))).toEqual(['Send', 'Edit', 'Discard']);
    expect(notes(host())).toHaveLength(0);
  });

  it('offers nothing before the conversation is read', async () => {
    const { s, lead, first } = withLead();
    const draft = s.addDraft(first, 'We open at nine');
    const answer = s.holdNext('inbox.conversations.list');
    await show(s, lead, OWN_ONLY);
    expect(names(itemOf(draft))).toEqual([]);
    await act(async () => answer());
    await flush();
    expect(names(itemOf(draft))).toEqual([]);
    expect(notes(itemOf(draft))).toHaveLength(1);
  });

  it('is said once for the lead and all its conversations', async () => {
    const { s, lead, last } = withLead(['email', 'whatsapp']);
    await show(s, lead, salesAccess());
    expect(names(ai())).toEqual([]);
    expect(notes(ai())).toHaveLength(0);
    expect(notes(header().querySelector(`[data-conversation-id="${last}"]`))).toHaveLength(0);
    // Below them all, and reached with the keyboard.
    expect(notes(header())).toHaveLength(1);
    expect(notes(header())[0]?.tabIndex).toBe(0);
  });

  it('is learned from a refused "Take over", which shuts the draft as well', async () => {
    const { s, lead, first } = withLead();
    const draft = s.addDraft(first, 'We open at nine');
    await show(s, lead);
    s.rights.update = false;
    await press(button('Take over', ai()));
    expect(state()).toBe(ON);
    expect(names(ai())).toEqual([]);
    expect(notes(header())).toHaveLength(1);
    // Read out, and the keyboard is on it.
    expect(notes(header())[0]?.closest('[role="alert"]')).not.toBe(null);
    expect(document.activeElement).toBe(notes(header())[0]);
    expect(names(itemOf(draft))).toEqual([]);
    expect(s.count(TAKE)).toBe(1);
  });

  it('is learned the same with several conversations', async () => {
    const { s, lead } = withLead(['email', 'whatsapp']);
    await show(s, lead);
    s.rights.update = false;
    await press(button('Take over', ai()));
    expect(names(ai())).toEqual([]);
    expect(document.activeElement).toBe(notes(ai())[0]);
    expect(notes(ai())[0]?.closest('[role="alert"]')).not.toBe(null);
  });

  it('is learned from a refused draft, whose edited text goes to the reply box', async () => {
    const { s, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    s.rights.update = false;
    await press(button('Send', itemOf(draft)));
    expect(names(itemOf(draft))).toEqual([]);
    expect(wordsOf(itemOf(draft))).toContain('We open at nine');
    expect(document.activeElement).toBe(notes(itemOf(draft))[0]);
    expect(box().value).toBe('We open at ten');
    expect(outcome()).toBe(KEPT);
    expect(s.count(APPROVE)).toBe(1);
    expect(names(ai())).toEqual([]);
  });
});

describe('a draft', () => {
  it('stands as a draft with its buttons, in the colour of the AI', async () => {
    const { draft } = await withDraft();
    const badge = itemOf(draft).querySelector('[data-variant="signal"]');
    expect(wordsOf(badge)).toBe('AI draft');
    expect(badge?.className).toContain('font-semibold');
    expect(host().querySelectorAll('[data-variant="signal"]')).toHaveLength(1);
    expect(buttonsOf(itemOf(draft)).map((b) => [wordsOf(b), b.dataset.variant])).toEqual([
      ['Send', 'default'],
      ['Edit', 'outline'],
      ['Discard', 'ghost'],
    ]);
    // They say whose they are: the reply box has a "Send" too.
    expect(itemOf(draft).querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'AI draft',
    );
  });

  it('goes out as it is, once for a double press, and stays the AI’s', async () => {
    const { s, draft } = await withDraft();
    const answer = s.holdNext(APPROVE);
    await press(button('Send', itemOf(draft)));
    expect(button('Send', itemOf(draft))?.getAttribute('aria-disabled')).toBe('true');
    await press(button('Send', itemOf(draft)));
    // Nor is it discarded meanwhile.
    await press(button('Discard', itemOf(draft)));
    expect(dialog()).toBe(null);
    await press(button('Send', itemOf(draft)));
    const read = s.holdNext('inbox.leads.timeline');
    await act(async () => answer());
    await flush();
    // Also before the timeline tells who sent it.
    expect(names(itemOf(draft))).toEqual([]);
    expect(outcome()).toBe('');
    await act(async () => read());
    await flush();
    expect(inputs(s, APPROVE)).toEqual([{ messageId: draft, text: 'We open at nine' }]);
    expect(s.message(draft)?.row.values[AUTHOR]).toBe('ai');
    expect(wordsOf(itemOf(draft))).toContain('Waiting to be sent');
    expect(wordsOf(itemOf(draft))).toMatch(/^AI Email /);
    expect(names(itemOf(draft))).toEqual([]);
    // The keyboard stays in the timeline, and the own press is no news.
    expect(document.activeElement).toBe(log());
    expect(outcome()).toBe('');
    await poll();
    expect(outcome()).toBe('');
  });

  it('goes out as it is after "Edit" with nothing typed, and stays the AI’s', async () => {
    const { s, draft } = await withDraft();
    await press(button('Edit', itemOf(draft)));
    await tick(1_000);
    await press(button('Send', itemOf(draft)));
    expect(inputs(s, APPROVE)).toStrictEqual([{ messageId: draft, text: 'We open at nine' }]);
    expect(s.message(draft)?.row.values[AUTHOR]).toBe('ai');
  });

  it('goes out in the member’s words, as the member’s', async () => {
    const { s, draft } = await withDraft();
    await press(button('Edit', itemOf(draft)));
    const field = editor(draft);
    expect(field.value).toBe('We open at nine');
    expect(field.getAttribute('aria-label')).toBe('Edit the draft');
    expect(document.activeElement).toBe(field);
    // Arabic typed in an English page runs its own way.
    expect(field.dir).toBe('auto');
    expect(field.selectionStart).toBe(field.value.length);
    expect(names(itemOf(draft))).toEqual(['Send', 'Cancel']);
    await type(field, 'We open at ten');
    await press(button('Send', itemOf(draft)));
    expect(inputs(s, APPROVE)).toEqual([{ messageId: draft, text: 'We open at ten' }]);
    expect(s.message(draft)?.row.values[AUTHOR]).toBe('member');
    expect(wordsOf(itemOf(draft))).toContain('We open at ten');
    expect(wordsOf(itemOf(draft))).not.toContain('AI');
    expect(box().value).toBe('');
    expect(outcome()).toBe('');
  });

  it('the browser asks before the page is left only once the opened text was changed', async () => {
    const { draft } = await withDraft();
    const asks = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await press(button('Edit', itemOf(draft)));
    expect(asks()).toBe(false);
    await type(editor(draft), 'We open at ten');
    expect(asks()).toBe(true);
    await type(editor(draft), 'We open at nine');
    expect(asks()).toBe(false);
    await type(editor(draft), 'We open at ten');
    await press(button('Cancel', itemOf(draft)));
    expect(asks()).toBe(false);
  });

  it('goes out as it is on screen, whatever its record holds by now', async () => {
    const { s, draft } = await withDraft();
    // As after a colleague's "Send" that got no further than the text.
    s.colleagueChanges(draft, { [BODY]: 'We never open' });
    await press(button('Send', itemOf(draft)));
    expect(s.message(draft)?.row.values[BODY]).toBe('We open at nine');
  });

  it('is not sent by a double click on "Edit", nor by a held key', async () => {
    const { s, draft } = await withDraft();
    expect(await isHeldBack(button('Send', itemOf(draft)))).toBe(true);
    await click(button('Edit', itemOf(draft)), 1);
    // For a text of some lines "Send" stands where "Edit" stood.
    await click(button('Send', itemOf(draft)), 2);
    // Not every phone counts.
    await click(button('Send', itemOf(draft)), 1);
    expect(s.count(APPROVE)).toBe(0);
    expect(editor(draft).value).toBe('We open at nine');
    await tick(600);
    await click(button('Send', itemOf(draft)), 1);
    expect(s.count(APPROVE)).toBe(1);
  });

  it('goes to the text field also where a press does not focus the button', async () => {
    const { draft } = await withDraft();
    await act(async () => button('Edit', itemOf(draft))?.click());
    expect(document.activeElement).toBe(editor(draft));
  });

  it('goes out with Ctrl and Enter; Enter alone is a new line', async () => {
    const { s, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    const enter = (init: KeyboardEventInit & { keyCode?: number }) =>
      act(async () => {
        const event = { key: 'Enter', bubbles: true, cancelable: true, ...init };
        const pressed = new KeyboardEvent('keydown', event);
        if (init.keyCode) Object.defineProperty(pressed, 'keyCode', { value: init.keyCode });
        editor(draft).dispatchEvent(pressed);
      });
    await enter({});
    expect(s.count(APPROVE)).toBe(0);
    // The key that ended an input method's word: Safari has ended the word before it.
    await enter({ metaKey: true, keyCode: 229 });
    await enter({ metaKey: true, isComposing: true });
    expect(s.count(APPROVE)).toBe(0);
    await enter({ ctrlKey: true });
    await flush();
    expect(s.count(APPROVE)).toBe(1);
  });

  it('is the AI’s again after "Cancel"', async () => {
    const { s, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    await press(button('Cancel', itemOf(draft)));
    expect(editor(draft)).toBe(null);
    expect(wordsOf(itemOf(draft))).toContain('We open at nine');
    // Back to "Edit", never to "Send".
    expect(document.activeElement).toBe(button('Edit', itemOf(draft)));
    await press(button('Send', itemOf(draft)));
    expect(inputs(s, APPROVE)).toEqual([{ messageId: draft, text: 'We open at nine' }]);
    expect(s.message(draft)?.row.values[AUTHOR]).toBe('ai');
    expect(box().value).toBe('');
  });

  it('is kept as it was edited while the member is on another page', async () => {
    const { lead, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    await goTo(null);
    expect(itemOf(draft)).toBe(null);
    await goTo(lead);
    expect(editor(draft).value).toBe('We open at ten');
    // It takes no focus by itself.
    expect(document.activeElement).not.toBe(editor(draft));
  });

  it('is discarded only when the dialog is confirmed', async () => {
    const { s, draft } = await withDraft();
    await press(button('Discard', itemOf(draft)));
    expect(wordsOf(dialog())).toContain('Discard this draft?');
    // Its box is centred for left to right only; else half of it is off the screen.
    expect(dialog()?.className).toContain('rtl:translate-x-[50%]');
    expect(wordsOf(dialog())).toContain('It will not be sent and cannot be brought back.');
    expect(document.activeElement).toBe(button('Keep it', dialog()));
    await press(button('Keep it', dialog()));
    expect(dialog()).toBe(null);
    expect(s.count(DISCARD)).toBe(0);
    expect(document.activeElement).toBe(button('Discard', itemOf(draft)));

    await press(button('Discard', itemOf(draft)));
    await press(button('Discard', dialog()));
    expect(inputs(s, DISCARD)).toEqual([{ messageId: draft }]);
    expect(itemOf(draft)).toBe(null);
    expect(dialog()).toBe(null);
    expect(outcome()).toBe(DISCARDED);
    expect(document.activeElement).toBe(log());
  });

  it('leaves the keyboard in the timeline when it goes while the dialog asks', async () => {
    const { s, draft } = await withDraft();
    await press(button('Discard', itemOf(draft)));
    s.colleagueDiscards(draft);
    await poll();
    await flush();
    expect(dialog()).toBe(null);
    expect(document.activeElement).toBe(log());
  });

  it.each([
    ['inbox_send_limit', 'This channel reached its limit for today. Try again tomorrow.'],
    ['too_long', 'The text is too long. Make it shorter.'],
    ['required', 'Write something first.'],
    ['member_required', 'A support session cannot answer. Ask a member of the workspace.'],
  ])('says why it was refused with `%s`, and keeps the text', async (code, sentence) => {
    const { s, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    s.invalidNext(APPROVE, 'text', code);
    await press(button('Send', itemOf(draft)));
    expect(alertsOf(itemOf(draft))).toEqual([sentence]);
    expect(editor(draft).value).toBe('We open at ten');
    expect(outcome()).toBe('');
    await press(button('Send', itemOf(draft)));
    expect(alertsOf(itemOf(draft))).toEqual([]);
    expect(s.count(APPROVE)).toBe(2);
  });

  it('sends neither an empty text nor one over the limit', async () => {
    const { s, draft } = await withDraft();
    await edit(draft, ' ');
    expect(button('Send', itemOf(draft))?.disabled).toBe(true);
    await type(editor(draft), 'x'.repeat(20_001));
    await press(button('Send', itemOf(draft)));
    expect(alertsOf(itemOf(draft))).toEqual(['The text is too long. Make it shorter.']);
    expect(s.count(APPROVE)).toBe(0);
    // Counted as the server counts: without the blanks around it.
    await type(editor(draft), `${'x'.repeat(20_000)}\n`);
    await press(button('Send', itemOf(draft)));
    expect(s.count(APPROVE)).toBe(1);
  });

  it('is not offered for editing to a member who may not answer', async () => {
    const { draft } = await withDraft('email', { inbox_message: { create: { allow: false } } });
    expect(names(itemOf(draft))).toEqual(['Send', 'Discard']);
  });
});

describe('a draft somebody was faster with', () => {
  /** What a colleague or the AI did, what is said, and whether the message is still there. */
  const CASES: [string, (s: StandIn, draft: string, conversation: string) => void, string][] = [
    ['sent', (s, draft) => colleagueSends(s, draft, 'We are closed'), SENT],
    ['discarded', (s, draft) => s.colleagueDiscards(draft), DISCARDED],
    [
      'replaced',
      (s, draft, conversation) => {
        s.colleagueDiscards(draft);
        s.addDraft(conversation, 'We open at eight');
      },
      REPLACED,
    ],
  ];

  it.each(CASES)('says that it was %s, for each button', async (_, happens, sentence) => {
    for (const name of ['Send', 'Discard']) {
      const { s, draft, first } = await withDraft();
      happens(s, draft, first);
      await press(button(name, itemOf(draft)));
      if (name === 'Discard') await press(button('Discard', dialog()));
      expect(outcome()).toBe(sentence);
      // Read out, and in the reply: on a phone the reply covers what is above it.
      const said = host().querySelector(
        '[data-slot="inbox-reply"] [data-slot="inbox-draft-outcome"]',
      );
      expect(said?.getAttribute('role')).toBe('alert');
      expect(box().value).toBe('');
      await mounted?.unmount();
      mounted = undefined;
    }
  });

  it.each(CASES)('%s: an edited text moves to the reply box', async (_, happens, sentence) => {
    const { s, lead, draft, first } = await withDraft();
    await type(box(), 'Typed before');
    await edit(draft, 'We open at ten');
    happens(s, draft, first);
    await press(button('Send', itemOf(draft)));
    expect(box().value).toBe('We open at ten\n\nTyped before');
    expect(outcome()).toBe(`${sentence}${KEPT}`);
    expect(s.count(APPROVE)).toBe(1);
    expect(document.activeElement).toBe(log());
    // Once: it is not moved again.
    await poll();
    await goTo(null);
    await goTo(lead);
    expect(box().value).toBe('We open at ten\n\nTyped before');
  });

  it('keeps an edited text back until the press has its answer', async () => {
    const { s, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    const answer = s.holdNext(APPROVE);
    await press(button('Send', itemOf(draft)));
    colleagueSends(s, draft);
    await poll();
    // It may be this press that sent it.
    expect(names(itemOf(draft))).toEqual([]);
    expect(box().value).toBe('');
    await act(async () => answer());
    await flush();
    expect(box().value).toBe('We open at ten');
    expect(outcome()).toBe(`${SENT}${KEPT}`);
  });

  it.each(CASES)('%s while the member is typing, without a press', async (_, happens, sentence) => {
    const { s, draft, first } = await withDraft();
    await edit(draft, 'We open at ten');
    happens(s, draft, first);
    await poll();
    await flush();
    expect(editor(draft) ?? null).toBe(null);
    expect(box().value).toBe('We open at ten');
    expect(outcome()).toBe(`${sentence}${KEPT}`);
    expect(document.activeElement).toBe(log());
    expect(s.count(APPROVE)).toBe(0);
    // Once the text went out from the box there is nothing left to say about it.
    await press(button('Send', host().querySelector('[data-slot="inbox-reply"]')));
    expect(outcome()).toBe('');
  });

  it('while the member was away', async () => {
    const { s, lead, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    await goTo(null);
    colleagueSends(s, draft);
    await goTo(lead);
    await poll();
    expect(box().value).toBe('We open at ten');
    expect(outcome()).toBe(`${SENT}${KEPT}`);
  });

  it('moves neither the AI’s own words nor a text that went out', async () => {
    const { s, draft } = await withDraft();
    await press(button('Edit', itemOf(draft)));
    s.colleagueDiscards(draft);
    await poll();
    expect(box().value).toBe('');
    expect(outcome()).toBe(DISCARDED);
    await mounted?.unmount();

    const other = await withDraft();
    await edit(other.draft, 'We open at ten');
    colleagueSends(other.s, other.draft, 'We open at ten');
    await poll();
    expect(box().value).toBe('');
    expect(outcome()).toBe(SENT);
  });

  it('`CONFLICT` with the draft still there: its buttons are back, and the text', async () => {
    const { s, draft } = await withDraft();
    await edit(draft, 'We open at ten');
    s.refuseNext(APPROVE, 'CONFLICT', { reason: 'draft' });
    await press(button('Send', itemOf(draft)));
    expect(alertsOf(itemOf(draft))).toEqual(['That did not work. Try again.']);
    expect(editor(draft).value).toBe('We open at ten');
    expect(outcome()).toBe('');
    await press(button('Send', itemOf(draft)));
    expect(wordsOf(itemOf(draft))).toContain('We open at ten');
    expect(names(itemOf(draft))).toEqual([]);
  });
});

describe('a lost answer', () => {
  it.each([undefined, 'We open at ten'])('to a "Send" that was taken (%s)', async (text) => {
    const { s, draft } = await withDraft();
    if (text) await edit(draft, text);
    s.loseNext(APPROVE);
    await press(button('Send', itemOf(draft)));
    expect(s.count(APPROVE)).toBe(1);
    expect(names(itemOf(draft))).toEqual([]);
    expect(wordsOf(itemOf(draft))).toContain('Waiting to be sent');
    expect(outcome()).toBe('');
    expect(box().value).toBe('');
    // One message beside the customer's.
    expect(host().querySelectorAll('li[data-message-id]')).toHaveLength(2);
  });

  it('to a "Send" that never arrived: the draft is there with its buttons', async () => {
    const { s, draft } = await withDraft();
    s.refuseNext(APPROVE, 'SERVICE_UNAVAILABLE');
    await press(button('Send', itemOf(draft)));
    expect(names(itemOf(draft))).toEqual(['Send', 'Edit', 'Discard']);
    expect(alertsOf(itemOf(draft))).toEqual(['That did not work. Try again.']);
    await press(button('Send', itemOf(draft)));
    expect(s.message(draft)?.delivery.state).toBe('queued');
    expect(host().querySelectorAll('li[data-message-id]')).toHaveLength(2);
  });

  it('with a timeline that cannot be read says that nobody knows', async () => {
    const { s, draft } = await withDraft();
    s.refuseNext(APPROVE, 'SERVICE_UNAVAILABLE');
    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    await press(button('Send', itemOf(draft)));
    expect(alertsOf(itemOf(draft))[0]).toContain('it is not known whether this was done');
  });
});

describe('a closed window', () => {
  it.each([
    ['whatsapp', 'The customer wrote more than 24 hours ago. Send an approved message.'],
    ['messenger', 'The customer has to write first. Then you can answer.'],
  ] as const)('offers no "Send" on %s, and says why', async (kind, sentence) => {
    const all = withLead([kind]);
    const draft = all.s.addDraft(all.first, 'We open at nine');
    all.s.closeWindow(all.first);
    await show(all.s, all.lead);
    expect(names(itemOf(draft))).toEqual(['Discard']);
    expect(wordsOf(itemOf(draft))).toContain(sentence);
  });

  it('keeps a text that was being edited, and lets it be cancelled', async () => {
    const { s, lead, first, draft } = await withDraft('whatsapp');
    await edit(draft, 'We open at ten');
    await goTo(null);
    s.closeWindow(first);
    await goTo(lead);
    expect(editor(draft).value).toBe('We open at ten');
    expect(names(itemOf(draft))).toEqual(['Cancel']);
    await act(async () => {
      const init = { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true };
      editor(draft).dispatchEvent(new KeyboardEvent('keydown', init));
    });
    expect(s.count(APPROVE)).toBe(0);
  });

  it('that closes after the press is a failed message with its reason', async () => {
    const { s, draft } = await withDraft('messenger');
    await press(button('Send', itemOf(draft)));
    s.setDelivery(draft, 'failed', 'inbox_window_closed');
    await poll();
    expect(wordsOf(itemOf(draft))).toContain(
      'Not sent The customer has to write first. Then you can answer.',
    );
  });
});

it('says all of it in the test language, with nothing left in English', async () => {
  await act(async () => void (await i18n.changeLanguage('ar-XB')));
  const { draft } = await withDraft();
  for (const b of [...buttonsOf(ai()), ...buttonsOf(itemOf(draft))]) {
    expect(wordsOf(b)).toMatch(/[^\u0020-\u007e]/);
  }
  expect(state()).toMatch(/[^\u0020-\u007e]/);
});

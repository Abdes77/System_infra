// The reply of the block `inboxConversation`, over the real data layer and the stand-in: where the
// answer goes, that it goes out once, what is said when it does not, and that the lead is read.
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { type Access, fieldIdOf, i18n, type MountedBlock, mountBlock } from '../mount-block.tsx';
import { REPEATS_MS } from './open-lead.tsx';
import { createStandIn, type StandIn } from './stand-in.ts';

// A kind of channel with a sentence above the box, as a later version has one.
vi.mock('../../../blocks/src/blocks/inboxConversation/reply-notice.ts', () => ({
  replyNoticeKey: (kind: string | null) => (kind === 'instagram' ? 'list.unreadHint' : null),
}));

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SEND = 'inbox.messages.send';
const READ = 'inbox.leads.markRead';
const OPTIONS = 'inbox.conversations.replyOptions';
const READER: Access = { inbox_message: { create: { allow: false } } };

let mounted: MountedBlock | undefined;
let hidden = false;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  hidden = false;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
    hidden ? 'hidden' : 'visible',
  );
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function show(s: StandIn, leadId: string, access?: Access) {
  mounted = await mountBlock({
    type: 'inboxConversation',
    // The variable lets a test leave the lead and come back while the app stays open.
    settings: { leadId: { var: 'vars.lead' } },
    vars: { lead: leadId, conversation: null },
    api: s.api,
    features: s.features,
    ...(access ? { access } : {}),
  });
  await flush();
  return mounted;
}
/** Opens another lead, or none. */
const goTo = async (leadId: string | null) => {
  await mounted?.setVars({ lead: leadId });
  await flush();
};

const host = () => (mounted as MountedBlock).host;
const reply = () => host().querySelector('[data-slot="inbox-reply"]') as HTMLElement;
const log = () => host().querySelector('[role="log"]') as HTMLElement;
const wordsOf = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const box = () => host().querySelector('textarea') as HTMLTextAreaElement;
const button = (name: string, within: Element = host()) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const sendButton = () => button('Send') as HTMLButtonElement;
const alertOf = (within: Element = reply()) => wordsOf(within.querySelector('[role="alert"]'));
// Of the reply: the header above it has a choice of its own, the state.
const select = () => reply().querySelector('[role="combobox"]') as HTMLButtonElement;
const chosen = () => wordsOf(select());
const CHOOSE = 'Choose where to answer.';
const itemOf = (id: string) => host().querySelector(`li[data-message-id="${id}"]`) as HTMLElement;
const attempts = () => [...host().querySelectorAll<HTMLElement>('li[data-attempt]')];
const bodies = () =>
  [...host().querySelectorAll('li[data-message-id] [data-slot="inbox-bubble"]')].map(
    (el) => el.textContent,
  );
const sent = (s: StandIn) =>
  s.calls
    .filter((c) => c.procedure === SEND)
    .map((c) => c.input as { conversationId: string; text: string; commandId: string });
/** The sentences a screen reader hears with the text field. */
const described = () =>
  (box().getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => wordsOf(document.getElementById(id)));

const type = (text: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    set?.call(box(), text);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = async (b: HTMLElement | undefined, ms = 1) => {
  if (!b) throw new Error('there is no such button');
  await act(async () => b.click());
  await tick(ms);
  await flush();
};
const key = (el: Element, name: string, init: KeyboardEventInit = {}) =>
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }),
  );
const ctrlEnter = async () => {
  await act(async () => void key(box(), 'Enter', { ctrlKey: true }));
  await flush();
};
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
/** Opens "Answer on" and gives its choices; `pick` takes one of them. */
async function openChoices() {
  await act(async () => {
    select().focus();
    key(select(), 'ArrowDown');
  });
  await flush();
  return options().map(wordsOf);
}
async function choose(name: string) {
  await openChoices();
  const option = options().find((o) => wordsOf(o) === name);
  if (!option) throw new Error(`"${name}" is not offered`);
  await act(async () => {
    option.focus();
    key(option, 'Enter');
  });
  await flush();
}
/** Past the 30-second poll. */
const poll = () => tick(30_100);
const setTab = async (visible: boolean) => {
  hidden = !visible;
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await flush();
};
/** The next press and its two repeats get no answer, and none takes effect. */
const loseAll = (s: StandIn) => {
  for (let n = 0; n < 3; n += 1) s.refuseNext(SEND, 'TENANT_BUSY');
};

type Kind = Parameters<StandIn['addConversation']>[1];
/** A lead with a conversation per kind; the customer wrote in each, in the last one last. */
function withLead(...kinds: Kind[]) {
  const s = createStandIn();
  const lead = s.addLead('Ada');
  const ids = kinds.map((kind, k) => {
    const id = s.addConversation(lead, kind);
    s.addMessage(id, { body: `on ${kind}`, at: NOW - (kinds.length - k) * MINUTE });
    return id;
  });
  return { s, lead, ids, first: ids[0] as string, last: ids.at(-1) as string };
}

describe('"Answer on"', () => {
  it('starts with the conversation the customer wrote in last, and tells the page', async () => {
    const { s, lead, last } = withLead('email', 'whatsapp');
    s.addMessage(last, { direction: 'out', author: 'member', state: 'sent', at: NOW });
    await show(s, lead);
    expect(chosen()).toBe('WhatsApp');
    expect(select().labels?.[0]?.textContent ?? '').toBe('Answer on');
    expect(mounted?.events).toEqual([
      { event: 'conversation', payload: { id: last, channelKind: 'whatsapp' } },
    ]);
    // The page draws itself again, as it does when the event sets a variable: told once.
    await mounted?.setVars({ conversation: last });
    expect(mounted?.events).toHaveLength(1);
    await type('Hello');
    await press(sendButton());
    expect(sent(s)).toMatchObject([{ conversationId: last, text: 'Hello' }]);
  });

  it('chooses nothing when the customer has not written, and "Send" asks for it', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    const mail = s.addConversation(lead, 'email');
    s.addMessage(mail, { direction: 'out', author: 'member', state: 'sent', at: NOW - MINUTE });
    await show(s, lead);
    expect(chosen()).toBe(CHOOSE);
    expect(mounted?.events).toEqual([]);
    expect(s.count(OPTIONS)).toBe(0);
    await type('Hello');
    await press(sendButton());
    expect(s.count(SEND)).toBe(0);
    expect(alertOf()).toBe(CHOOSE);
    expect(box().value).toBe('Hello');
    // To the control that is asked for, which says why.
    expect(document.activeElement).toBe(select());
    expect(select().getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(select().getAttribute('aria-describedby') ?? '')).toBe(
      reply().querySelector('[role="alert"] [data-slot="alert-description"]'),
    );
    // Asked again, it is read again: another element.
    const before = reply().querySelector('[role="alert"]');
    await press(sendButton());
    expect(alertOf()).toBe(CHOOSE);
    expect(reply().querySelector('[role="alert"]')).not.toBe(before);
    await choose('Email');
    expect(alertOf()).toBe('');
    expect(select().getAttribute('aria-invalid')).toBe('false');
    expect(mounted?.events.map((e) => e.payload)).toEqual([{ id: mail, channelKind: 'email' }]);
    await press(sendButton());
    expect(sent(s)).toMatchObject([{ conversationId: mail, text: 'Hello' }]);
  });

  it('starts with a website chat only when the lead has nothing else', async () => {
    const alone = withLead('widget');
    await show(alone.s, alone.lead);
    expect(chosen()).toBe('Website chat');
    await mounted?.unmount();
    const beside = withLead('email', 'widget');
    await show(beside.s, beside.lead);
    expect(chosen()).toBe(CHOOSE);
  });

  it('never moves by itself, also when the customer writes elsewhere', async () => {
    const { s, lead, first, last } = withLead('email', 'whatsapp');
    await show(s, lead);
    s.customerWrites(first, 'by mail now');
    await poll();
    expect(bodies().at(-1)).toBe('by mail now');
    expect(chosen()).toBe('WhatsApp');
    expect(mounted?.events).toHaveLength(1);
    await choose('Email');
    expect(chosen()).toBe('Email');
    s.customerWrites(last, 'and here');
    await poll();
    expect(chosen()).toBe('Email');
    expect(mounted?.events.map((e) => e.payload)).toEqual([
      { id: last, channelKind: 'whatsapp' },
      { id: first, channelKind: 'email' },
    ]);
  });

  it('does not choose later what it could not choose on opening', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    const mail = s.addConversation(lead, 'email');
    await show(s, lead);
    s.customerWrites(mail);
    await poll();
    expect(bodies()).toHaveLength(1);
    expect(chosen()).toBe(CHOOSE);
  });

  it('tells two conversations of one channel apart', async () => {
    const { s, lead, ids } = withLead('email', 'email', 'whatsapp');
    const set = (n: number, address: string) =>
      s.colleagueChanges(ids[n] as string, {
        [fieldIdOf('inbox_conversation', 'customer_email')]: address,
      });
    set(0, 'ada@home.example');
    set(1, 'ada@work.example');
    await show(s, lead);
    expect(await openChoices()).toEqual([
      'WhatsApp',
      'Email: ada@work.example',
      'Email: ada@home.example',
    ]);
    await act(async () => void key(options()[0] as HTMLElement, 'Escape'));
    await choose('Email: ada@home.example');
    await type('Hello');
    await press(sendButton());
    expect(sent(s)).toMatchObject([{ conversationId: ids[0] }]);
  });

  it('gives the customer’s address and subject a direction of their own', async () => {
    const { s, lead, ids } = withLead('whatsapp', 'whatsapp');
    ids.forEach((id, n) => {
      const phone = fieldIdOf('inbox_conversation', 'customer_phone');
      s.colleagueChanges(id, { [phone]: `+31 6 ${n}` });
    });
    await show(s, lead);
    expect(chosen()).toBe('WhatsApp: +31 6 1');
    // Else "+31 6 1" reads "1 6 31+" beside Arabic or Hebrew words.
    expect(select().querySelector('bdi')?.textContent).toBe('+31 6 1');
    expect(await openChoices()).toEqual(['WhatsApp: +31 6 1', 'WhatsApp: +31 6 0']);
    expect(options().map((o) => o.querySelector('bdi')?.textContent)).toEqual([
      '+31 6 1',
      '+31 6 0',
    ]);
  });

  it('says that a conversation cannot be answered and lets another be chosen', async () => {
    const { s, lead, first } = withLead('email', 'whatsapp');
    const gone = s.addConversation(lead, 'messenger', { thread: false });
    s.addMessage(gone, { body: 'from before', at: NOW });
    await show(s, lead);
    expect(chosen()).toBe('Messenger');
    expect(wordsOf(reply())).toContain(
      'This conversation can no longer be answered. Choose another.',
    );
    expect(box()).toBe(null);
    expect(sendButton()).toBe(undefined);
    // It only opened: nothing took the focus.
    expect(document.activeElement).toBe(document.body);
    await choose('Email');
    await type('Hello');
    await press(sendButton());
    expect(sent(s)).toMatchObject([{ conversationId: first }]);
  });

  it('says that there is nothing to answer, and when the conversations did not load', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    await show(s, lead);
    expect(wordsOf(reply())).toBe('There is no conversation to answer yet.');
    await mounted?.unmount();
    const other = withLead('email');
    other.s.refuseNext('inbox.conversations.list', 'SERVICE_UNAVAILABLE');
    await show(other.s, other.lead);
    expect(alertOf()).toContain('This could not be loaded.');
    await press(button('Try again'));
    expect(chosen()).toBe('Email');
  });
});

describe('sending', () => {
  it('shows the message at once and then the server’s in its place', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    await type('Good\nmorning');
    const answer = s.holdNext(SEND);
    await press(sendButton());
    expect(box().value).toBe('');
    expect(document.activeElement).toBe(box());
    expect(attempts().map((a) => a.dataset.attempt)).toEqual(['sending']);
    expect(button('Try again')).toBe(undefined);
    await act(async () => answer());
    await flush();
    expect(attempts()).toEqual([]);
    expect(s.calls.filter((c) => c.procedure === SEND).map((c) => c.input)).toStrictEqual([
      {
        leadId: lead,
        conversationId: expect.any(String),
        commandId: expect.any(String),
        text: 'Good\nmorning',
      },
    ]);
    expect(bodies()).toEqual(['on email', 'Good\nmorning']);
    expect(alertOf()).toBe('');
    expect(document.activeElement).toBe(box());
  });

  it('sends on Ctrl or Cmd with Enter; Enter alone makes a new line', async () => {
    const { s, lead } = withLead('whatsapp');
    await show(s, lead);
    await type('one');
    let wasTaken = true;
    await act(async () => {
      wasTaken = !key(box(), 'Enter');
      key(box(), 'Enter', { shiftKey: true });
      // The end of a word in an input method, and a key that is held down.
      key(box(), 'Enter', { ctrlKey: true, isComposing: true });
      key(box(), 'Enter', { ctrlKey: true, repeat: true });
    });
    expect(wasTaken).toBe(false);
    expect(s.count(SEND)).toBe(0);
    await ctrlEnter();
    await type('two');
    await act(async () => void key(box(), 'Enter', { metaKey: true }));
    await flush();
    expect(sent(s).map((c) => c.text)).toEqual(['one', 'two']);
  });

  it('leaves the end of a word to the input method, also where Safari tells of it late', async () => {
    const { s, lead } = withLead('whatsapp');
    await show(s, lead);
    await type('かんじ');
    await act(async () => {
      const last = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true });
      Object.defineProperty(last, 'keyCode', { value: 229 });
      box().dispatchEvent(last);
    });
    await flush();
    expect(s.count(SEND)).toBe(0);
    expect(box().value).toBe('かんじ');
  });

  it('lets what is typed have its own direction, and buttons a finger can hit', async () => {
    const { s, lead, first } = withLead('email');
    const failed = s.addMessage(first, { direction: 'out', author: 'member', at: NOW });
    s.setDelivery(failed, 'failed', 'send_failed');
    await show(s, lead);
    expect(box().getAttribute('dir')).toBe('auto');
    await type('Lost');
    loseAll(s);
    await press(sendButton(), REPEATS_MS);
    // 44 px on a phone.
    for (const name of ['Send', 'Send again', 'Try again']) {
      expect(button(name)?.classList.contains('max-md:h-11')).toBe(true);
    }
  });

  it('stays at the bottom of a phone, but not of a screen it would fill (200 % zoom)', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    const place = document.querySelector('[data-slot="inbox-reply"]')?.className.split(' ') ?? [];
    expect(place).toContain('max-md:[@media(min-height:35rem)]:sticky');
    expect(place).not.toContain('max-md:sticky');
  });

  it('sends nothing without a text', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    expect(sendButton().disabled).toBe(true);
    await type(' \n ');
    expect(sendButton().disabled).toBe(true);
    await ctrlEnter();
    expect(s.count(SEND)).toBe(0);
    expect(alertOf()).toBe('');
  });

  it.each(['a double click', 'Ctrl and Enter twice'])('sends once for %s', async (how) => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    const twice = () => {
      if (how === 'a double click') sendButton().click();
      else key(box(), 'Enter', { ctrlKey: true });
    };
    await type('in one moment');
    await act(async () => {
      twice();
      twice();
    });
    await flush();
    expect(s.count(SEND)).toBe(1);
    // The second press after the first was drawn, and after it was answered.
    await type('one after the other');
    const answer = s.holdNext(SEND);
    await act(async () => twice());
    await act(async () => twice());
    await act(async () => answer());
    await flush();
    await act(async () => twice());
    await flush();
    expect(s.count(SEND)).toBe(2);
    expect(bodies()).toEqual(['on email', 'in one moment', 'one after the other']);
    expect(alertOf()).toBe('');
  });

  it('keeps a press without an answer, and "Try again" is the same message', async () => {
    const { s, lead, first, last } = withLead('email', 'whatsapp');
    await show(s, lead);
    await type('Lost');
    // The first call takes effect; nobody hears of it.
    s.loseNext(SEND);
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.refuseNext(SEND, 'TENANT_BUSY');
    await press(sendButton(), REPEATS_MS);
    const [attempt] = attempts();
    expect(wordsOf(attempt)).toContain('Not known whether this was sent');
    expect(box().value).toBe('');
    expect(alertOf()).toBe('');

    // Another choice and another text are another message; the attempt stays as it was.
    await choose('Email');
    await type('Another');
    await press(sendButton());
    expect(attempts()).toHaveLength(1);
    button('Try again')?.focus();
    const answer = s.holdNext(SEND);
    await press(button('Try again'));
    // The button is gone for now, the keyboard is still in the timeline.
    expect(button('Try again')).toBe(undefined);
    expect(document.activeElement).toBe(log());
    await act(async () => answer());
    await flush();
    expect(attempts()).toEqual([]);
    const calls = sent(s);
    const lost = calls.filter((c) => c.text === 'Lost');
    expect(new Set(lost.map((c) => c.commandId)).size).toBe(1);
    expect(new Set(lost.map((c) => c.conversationId))).toEqual(new Set([last]));
    expect(calls.find((c) => c.text === 'Another')).toMatchObject({ conversationId: first });
    expect(s.messagesOf(lead)).toHaveLength(4);
  });

  it('keeps the draft and the choice after leaving and coming back, and tells the page', async () => {
    const { s, lead, first } = withLead('email', 'whatsapp');
    const other = s.addLead('Bo');
    s.addMessage(s.addConversation(other, 'email'));
    await show(s, lead);
    await choose('Email');
    await type('Half a sentence');
    await goTo(other);
    expect(box().value).toBe('');
    mounted?.events.splice(0);
    await goTo(lead);
    expect(box().value).toBe('Half a sentence');
    expect(chosen()).toBe('Email');
    expect(mounted?.events.map((e) => e.payload)).toEqual([{ id: first, channelKind: 'email' }]);
  });
});

describe('a refusal', () => {
  it('gives the text back with its sentence, and the next press is a new message', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    await type('Hello');
    s.invalidNext(SEND, 'text', 'inbox_send_limit');
    const answer = s.holdNext(OPTIONS);
    await press(sendButton());
    expect(alertOf()).toBe('This channel reached its limit for today. Try again tomorrow.');
    expect(box().value).toBe('Hello');
    expect(attempts()).toEqual([]);
    expect(document.activeElement).toBe(box());
    expect(described()).toContain('This channel reached its limit for today. Try again tomorrow.');
    s.invalidNext(SEND, 'text', 'inbox_send_limit');
    await press(sendButton());
    expect(alertOf()).toBe('This channel reached its limit for today. Try again tomorrow.');
    await press(sendButton());
    expect(alertOf()).toBe('');
    expect(new Set(sent(s).map((c) => c.commandId)).size).toBe(3);
    expect(bodies()).toEqual(['on email', 'Hello']);
    await act(async () => answer());
  });

  it.each([
    [
      'member_required',
      'author',
      'A support session cannot answer. Ask a member of the workspace.',
    ],
    ['key_reused', 'commandId', 'This message was not sent. Press Send again.'],
  ])('%s has its sentence', async (code, path, text) => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    await type('Hello');
    s.invalidNext(SEND, path, code);
    await press(sendButton());
    expect(alertOf()).toBe(text);
    expect(box().value).toBe('Hello');
  });

  it('for a text that is too long comes before the call, and nothing is cut off', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    await type('x'.repeat(20_001));
    expect(box().value).toHaveLength(20_001);
    await press(sendButton());
    expect(alertOf()).toBe('The text is too long. Make it shorter.');
    expect(s.count(SEND)).toBe(0);
    await type('x'.repeat(20_000));
    await press(sendButton());
    expect(s.count(SEND)).toBe(1);
    expect(alertOf()).toBe('');
    // The server counts without the blanks around it, and takes this one.
    await type(`${'y'.repeat(20_000)}\n\n`);
    await press(sendButton());
    expect(s.count(SEND)).toBe(2);
    expect(alertOf()).toBe('');
    expect(bodies().at(-1)).toBe('y'.repeat(20_000));
  });

  it('that comes when another lead is open is said on coming back, and only there', async () => {
    const { s, lead } = withLead('email');
    const other = s.addLead('Bo');
    s.addMessage(s.addConversation(other, 'email'));
    const LIMIT = 'This channel reached its limit for today. Try again tomorrow.';
    await show(s, lead);
    await type('Hello');
    // No answer at first: the refusal comes with the repeat, after the member went on.
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.invalidNext(SEND, 'text', 'inbox_send_limit');
    await act(async () => sendButton().click());
    await goTo(other);
    await tick(REPEATS_MS);
    await flush();
    expect([alertOf(), box().value]).toEqual(['', '']);
    await goTo(lead);
    expect([alertOf(), box().value]).toEqual([LIMIT, 'Hello']);
    await press(sendButton());
    expect(alertOf()).toBe('');
    await goTo(other);
    await goTo(lead);
    expect(alertOf()).toBe('');
  });

  it('for the window closes nothing on coming back, where the options say that it is open', async () => {
    const { s, lead } = withLead('whatsapp');
    await show(s, lead);
    await type('Hello');
    s.invalidNext(SEND, 'text', 'inbox_window_closed');
    await press(sendButton());
    expect(alertOf()).toContain('The customer wrote too long ago');
    // The approved messages stand there now.
    expect(box()).toBe(null);
    await goTo(null);
    await goTo(lead);
    expect(box().value).toBe('Hello');
    expect(box().readOnly).toBe(false);
  });

  it('for a channel that is gone meanwhile leads to "Answer on", with the text kept', async () => {
    const { s, lead, last, first } = withLead('email', 'whatsapp');
    await show(s, lead);
    await type('Hello');
    const conversation = s.conversation(last);
    if (conversation) conversation.thread = null;
    await press(sendButton());
    expect(alertOf()).toBe('This lead cannot be reached on that channel. Choose another.');
    expect(wordsOf(reply())).toContain('This conversation can no longer be answered.');
    expect(box()).toBe(null);
    // The box had the focus and is gone.
    expect(document.activeElement).toBe(select());
    await choose('Email');
    expect(alertOf()).toBe('');
    expect(box().value).toBe('Hello');
    await press(sendButton());
    expect(sent(s).at(-1)).toMatchObject({ conversationId: first, text: 'Hello' });
  });

  it('of "Try again" with the window closed: sent after all', async () => {
    const { s, lead, first } = withLead('whatsapp');
    await show(s, lead);
    await type('Lost');
    s.loseNext(SEND);
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.refuseNext(SEND, 'TENANT_BUSY');
    await press(sendButton(), REPEATS_MS);
    s.closeWindow(first);
    s.invalidNext(SEND, 'text', 'inbox_window_closed');
    await press(button('Try again'));
    expect(attempts()).toEqual([]);
    expect(bodies()).toEqual(['on whatsapp', 'Lost']);
    expect(alertOf()).toBe('');
    // The window is closed: the approved messages stand there, and no text is kept for later.
    expect(box()).toBe(null);
    expect(wordsOf(reply())).not.toContain('The text you typed is kept for later.');
  });

  it('of "Try again" with the window closed: not sent, and it names the conversation', async () => {
    const { s, lead, last } = withLead('email', 'instagram');
    await show(s, lead);
    await type('Lost');
    loseAll(s);
    await press(sendButton(), REPEATS_MS);
    await choose('Email');
    s.closeWindow(last);
    button('Try again')?.focus();
    await press(button('Try again'));
    expect(attempts()).toEqual([]);
    expect(bodies()).not.toContain('Lost');
    expect(box().value).toBe('Lost');
    // The text stands in the box of another channel now.
    expect(chosen()).toBe('Email');
    expect(alertOf()).toBe(
      'InstagramThe customer wrote too long ago. You can answer when they write again.',
    );
    expect(document.activeElement).toBe(box());
  });

  it('of "Try again" leaves the focus where the member went meanwhile', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    await type('Lost');
    loseAll(s);
    await press(sendButton(), REPEATS_MS);
    button('Try again')?.focus();
    s.invalidNext(SEND, 'text', 'inbox_send_limit');
    await act(async () => {
      button('Try again')?.click();
      select().focus();
    });
    await flush();
    expect(alertOf()).toBe('This channel reached its limit for today. Try again tomorrow.');
    expect(document.activeElement).toBe(select());
  });
});

describe('without the right to answer', () => {
  it('is one sentence instead of the box, and nothing that would be refused', async () => {
    const { s, lead, first } = withLead('email');
    const failed = s.addMessage(first, { direction: 'out', author: 'member', at: NOW });
    s.setDelivery(failed, 'failed', 'send_failed');
    await show(s, lead, READER);
    expect(wordsOf(reply())).toBe('You can read this but not answer. Ask an administrator.');
    // In the reply and the timeline; the header's controls follow another right.
    expect(reply().querySelector('button')).toBe(null);
    expect(log().querySelector('button')).toBe(null);
    expect(host().querySelector('textarea')).toBe(null);
    expect(wordsOf(itemOf(failed))).toContain('The channel did not confirm this message');
    expect(mounted?.events).toEqual([]);
  });

  it('is not assumed for a right with a condition', async () => {
    const { s, lead } = withLead('email');
    const when = { op: 'eq', left: { value: 1 }, right: { value: 2 } } as never;
    await show(s, lead, { inbox_message: { create: { allow: true, when } } });
    expect(box()).not.toBe(null);
  });

  it('leaves an attempt without its button', async () => {
    const { s, lead } = withLead('email');
    await show(s, lead);
    await type('Lost');
    loseAll(s);
    await press(sendButton(), REPEATS_MS);
    expect(button('Try again')).toBeDefined();
    const create = mounted?.recordTypes.find((t) => t.key === 'inbox_message')?.access as {
      create: { allow: boolean };
    };
    create.create = { allow: false };
    await goTo(null);
    await goTo(lead);
    expect(attempts()).toHaveLength(1);
    expect(button('Try again')).toBe(undefined);
    expect(wordsOf(reply())).toBe('You can read this but not answer. Ask an administrator.');
  });
});

describe('"Send again"', () => {
  const RETRY = 'inbox.messages.retry';
  /** A message of the member that ended in `state`. */
  function ended(s: StandIn, conversation: string, code: string, state = 'failed') {
    const id = s.addMessage(conversation, { direction: 'out', author: 'member', at: NOW });
    s.setDelivery(id, state, code);
    return id;
  }

  it('stands beside the reason of a failed message and queues it again', async () => {
    const { s, lead, first } = withLead('email');
    const failed = ended(s, first, 'send_failed');
    const skipped = ended(s, first, 'takeover', 'skipped');
    await show(s, lead);
    expect(button('Send again', itemOf(skipped))).toBe(undefined);
    expect(wordsOf(itemOf(failed))).toContain('The channel did not confirm this message');
    button('Send again', itemOf(failed))?.focus();
    const answer = s.holdNext(RETRY);
    await press(button('Send again', itemOf(failed)));
    await press(button('Send again', itemOf(failed)));
    expect(s.count(RETRY)).toBe(1);
    await act(async () => answer());
    await flush();
    expect(wordsOf(itemOf(failed))).toContain('Waiting to be sent');
    expect(button('Send again')).toBe(undefined);
    expect(document.activeElement).toBe(log());
  });

  it('says why it was refused and stays', async () => {
    const { s, lead, first } = withLead('email');
    const failed = ended(s, first, 'send_failed');
    await show(s, lead);
    s.refuseNext(RETRY, 'RATE_LIMITED');
    await press(button('Send again'));
    expect(alertOf(itemOf(failed))).toBe('Too many requests. Try again in a moment.');
    // It belongs to the message, not to the box.
    expect(alertOf()).toBe('');
    const answer = s.holdNext(RETRY);
    await press(button('Send again'));
    expect(alertOf(itemOf(failed))).toBe('');
    await act(async () => answer());
    await flush();
    expect(wordsOf(itemOf(failed))).toContain('Waiting to be sent');
  });

  it('is not there when only the customer can open the conversation again', async () => {
    const { s, lead, ids } = withLead('messenger', 'instagram', 'whatsapp');
    const [messenger, instagram, whatsapp] = ids.map((id) => ended(s, id, 'inbox_window_closed'));
    await show(s, lead);
    for (const id of [messenger, instagram]) {
      expect(wordsOf(itemOf(id as string))).toContain(
        'Not sent The customer has to write first. Then you can answer.',
      );
      expect(button('Send again', itemOf(id as string))).toBe(undefined);
    }
    // On WhatsApp it leads to the approved messages (conversation-templates.test.tsx).
    expect(wordsOf(itemOf(whatsapp as string))).toContain(
      'Not sent The customer wrote too long ago for a free message.',
    );
    expect(button('Send again', itemOf(whatsapp as string))).toBeDefined();
  });

  it('follows the conversation of the message, not the chosen one', async () => {
    const { s, lead, first } = withLead('email');
    const gone = s.addConversation(lead, 'messenger', { thread: false });
    s.addMessage(gone, { at: NOW - 1_000 });
    const there = ended(s, first, 'send_failed');
    const lost = ended(s, gone, 'channel_gone');
    await show(s, lead);
    expect(chosen()).toBe('Messenger');
    expect(button('Send again', itemOf(lost))).toBe(undefined);
    expect(button('Send again', itemOf(there))).toBeDefined();
    // Nothing was read for it, and what is known stays known with another choice.
    expect(s.calls.flatMap((c) => (c.procedure === OPTIONS ? [c.input] : []))).toEqual([
      { id: gone },
    ]);
    await choose('Email');
    expect(button('Send again', itemOf(lost))).toBe(undefined);
    expect(button('Send again', itemOf(there))).toBeDefined();
  });
});

it('"Send again" is not offered while only the customer can open the window', async () => {
  const { s, lead, last } = withLead('email', 'messenger');
  const failed = s.addMessage(last, { direction: 'out', author: 'member', at: NOW });
  s.setDelivery(failed, 'failed', 'send_failed');
  s.closeWindow(last);
  await show(s, lead);
  expect(chosen()).toBe('Messenger');
  expect(button('Send again')).toBe(undefined);
  // The window is not looked at any more: it may be open again.
  await choose('Email');
  expect(button('Send again', itemOf(failed))).toBeDefined();
  await choose('Messenger');
  expect(button('Send again')).toBe(undefined);
  s.customerWrites(last);
  await poll();
  expect(button('Send again', itemOf(failed))).toBeDefined();
});

describe('the messaging window', () => {
  const FIRST = 'The customer has to write first. Then you can answer.';

  // On WhatsApp the approved messages take the box's place (conversation-templates.test.tsx).
  it.each([
    ['messenger', FIRST],
    ['instagram', FIRST],
  ] as const)('that is closed on %s closes the box and keeps the text', async (kind, text) => {
    const { s, lead, first } = withLead(kind);
    await show(s, lead);
    await type('Half a sentence');
    await act(async () => box().focus());
    s.closeWindow(first);
    await press(sendButton());
    expect(wordsOf(reply())).toContain(text);
    expect(described()).toContain(text);
    expect(box().value).toBe('Half a sentence');
    expect([box().readOnly, box().getAttribute('aria-disabled')]).toEqual([true, 'true']);
    expect(sendButton().disabled).toBe(true);
    // A refusal, so the focus is still there.
    expect(document.activeElement).toBe(box());
    const calls = s.count(SEND);
    await ctrlEnter();
    expect(s.count(SEND)).toBe(calls);
    // The customer writes again.
    s.customerWrites(first);
    await poll();
    expect(box().readOnly).toBe(false);
    expect(sendButton().disabled).toBe(false);
  });

  it('that closes within the hour is said, with the time', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    const chat = s.addConversation(lead, 'instagram');
    s.addMessage(chat, { at: NOW - 22 * HOUR - 50 * MINUTE });
    await show(s, lead);
    expect(wordsOf(reply())).not.toContain('until');
    await tick(10 * MINUTE + 1_000);
    const time = new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(NOW + 70 * MINUTE);
    const text = `You can answer freely until ${time}.`.replace(/\s+/g, ' ');
    expect(described()).toContain(text);
    expect(sendButton()).toBeDefined();
    await tick(HOUR + 1_000);
    await flush();
    expect(wordsOf(reply())).not.toContain('until');
    expect(wordsOf(reply())).toContain(FIRST);
  });
});

describe('the sentence of a channel above the box', () => {
  it('belongs to the box and changes with "Answer on"', async () => {
    const { s, lead } = withLead('email', 'instagram');
    const TEXT = 'Unread for the whole team';
    await show(s, lead);
    expect(described()).toContain(TEXT);
    const notice = [...reply().querySelectorAll('p')].find((p) => wordsOf(p) === TEXT);
    const order = notice?.compareDocumentPosition(box()) ?? 0;
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await choose('Email');
    expect(wordsOf(reply())).not.toContain(TEXT);
    expect(described()).toEqual(['Ctrl or Cmd with Enter sends.']);
  });
});

describe('marking the lead read', () => {
  /** What the list of leads last said, which is there when the lead is opened from it. */
  async function open(s: StandIn, lead: string, unread: boolean | null, access?: Access) {
    await show(s, s.addLead('Bo'), access);
    if (unread !== null) {
      const item = {
        ...{ row: s.lead(lead)?.row, unreadCount: unread ? 2 : 0 },
        ...{ channels: [], lastMessageAt: null },
      };
      mounted?.client.setQueryData(['inbox-list-probe'], null);
      const { inboxLeadsKey } = await import('../../src/data/keys.ts');
      mounted?.client.setQueryData([...inboxLeadsKey('t1', 'u1', {}), 'pages'], {
        items: [item],
        nextCursor: null,
      });
    }
    s.forget();
    await goTo(lead);
  }

  it.each([
    [false, 0],
    [true, 1],
    [null, 1],
  ])('on opening, when unread is %s: %i calls', async (unread, calls) => {
    const { s, lead, first } = withLead('email');
    await open(s, lead, unread);
    expect(bodies()).toHaveLength(1);
    expect(s.count(READ)).toBe(calls);
    // The same message read again is nothing new; another one is.
    await poll();
    expect(s.count(READ)).toBe(calls);
    s.customerWrites(first);
    await poll();
    expect(s.count(READ)).toBe(calls + 1);
    // An answer is no message of the customer.
    s.addMessage(first, { direction: 'out', author: 'member', state: 'sent' });
    await poll();
    expect(s.count(READ)).toBe(calls + 1);
  });

  it('for the second of two messages of one second', async () => {
    const { s, lead, first } = withLead('whatsapp');
    // The only message there is, and the next one with the same time.
    const at = NOW - MINUTE;
    await show(s, lead);
    expect(s.count(READ)).toBe(1);
    s.addMessage(first, { body: 'and a question', at });
    await poll();
    expect(bodies()).toEqual(['on whatsapp', 'and a question']);
    expect(s.count(READ)).toBe(2);
    expect(s.lead(lead)?.unread).toBe(0);
    s.addMessage(first, { body: 'and one more', at });
    await poll();
    expect(s.count(READ)).toBe(3);
    await poll();
    expect(s.count(READ)).toBe(3);
  });

  it('for an e-mail that is read from the mailbox after a later message is there', async () => {
    const { s, lead, first } = withLead('email', 'whatsapp');
    await show(s, lead);
    expect(s.count(READ)).toBe(1);
    // Between the two, then before both.
    for (const [n, at] of [NOW - 90_000, NOW - HOUR].entries()) {
      s.addMessage(first, { body: 'late', at });
      await poll();
      expect(s.count(READ)).toBe(n + 2);
      expect(s.lead(lead)?.unread).toBe(0);
    }
    await poll();
    expect(s.count(READ)).toBe(3);
  });

  it('waits for the messages to be shown', async () => {
    const { s, lead } = withLead('email');
    const answer = s.holdNext('inbox.leads.timeline');
    await show(s, lead);
    expect(s.count(READ)).toBe(0);
    await act(async () => answer());
    await flush();
    expect(s.count(READ)).toBe(1);
  });

  it('makes no call while the tab is hidden, and one on coming back', async () => {
    const { s, lead, first } = withLead('email');
    await show(s, lead);
    expect(s.count(READ)).toBe(1);
    // One was asked for and comes in while the tab is hidden already.
    s.customerWrites(first, 'a');
    const answer = s.holdNext('inbox.leads.timeline');
    await poll();
    await setTab(false);
    await act(async () => answer());
    await flush();
    expect(bodies()).toEqual(['on email', 'a']);
    await tick(MINUTE);
    expect(s.count(READ)).toBe(1);
    await setTab(true);
    expect(s.count(READ)).toBe(2);
    // Nothing new came meanwhile.
    await setTab(false);
    await setTab(true);
    expect(s.count(READ)).toBe(2);
  });

  it('counts an opening in a hidden tab from when it is seen', async () => {
    const { s, lead } = withLead('email');
    hidden = true;
    await show(s, lead);
    expect(s.count(READ)).toBe(0);
    await setTab(true);
    expect(s.count(READ)).toBe(1);
  });

  it('has never two under way', async () => {
    const { s, lead, first } = withLead('email');
    const answer = s.holdNext(READ);
    await show(s, lead);
    s.customerWrites(first, 'a');
    await poll();
    s.customerWrites(first, 'b');
    await poll();
    expect(s.count(READ)).toBe(1);
    await act(async () => answer());
    await flush();
    expect(s.count(READ)).toBe(2);
  });

  it('is not for one who only reads', async () => {
    const { s, lead, first } = withLead('email');
    await open(s, lead, true, READER);
    s.customerWrites(first);
    await poll();
    expect(s.count(READ)).toBe(0);
    expect(s.lead(lead)?.unread).toBe(2);
  });

  it('stops after a refusal until the lead is opened again', async () => {
    const { s, lead, first } = withLead('email');
    s.refuseNext(READ, 'FORBIDDEN');
    await show(s, lead);
    s.customerWrites(first);
    await poll();
    expect(s.count(READ)).toBe(1);
    // The member did not ask for it: nothing is said.
    expect(host().querySelector('[role="alert"]')).toBe(null);
    await goTo(null);
    await goTo(lead);
    expect(s.count(READ)).toBe(2);
  });

  it('takes a message of an older page for nothing new', async () => {
    const s = createStandIn();
    const lead = s.addLead('Ada');
    const mail = s.addConversation(lead, 'email');
    for (let k = 0; k < 60; k += 1) {
      const isOurs = k >= 5;
      s.addMessage(mail, {
        ...(isOurs ? { direction: 'out', author: 'member', state: 'sent' } : {}),
        at: NOW - (100 - k) * 1_000,
      });
    }
    await show(s, lead);
    expect(s.count(READ)).toBe(1);
    if (bodies().length < 60) await press(button('Earlier messages'));
    expect(bodies()).toHaveLength(60);
    expect(s.count(READ)).toBe(1);
  });
});

it('stands the same in a language of the other direction', async () => {
  const { s, lead } = withLead('email');
  await act(async () => void (await i18n.changeLanguage('ar-XB')));
  try {
    await show(s, lead);
    const t = i18n.getFixedT('ar-XB', 'inbox');
    expect(t('reply.send')).not.toBe('Send');
    expect(button(t('reply.send'))).toBeDefined();
    expect(box().getAttribute('aria-label')).toBe(t('reply.label'));
    expect(chosen()).toBe(t('channel.email'));
  } finally {
    await act(async () => void (await i18n.changeLanguage('en')));
  }
});

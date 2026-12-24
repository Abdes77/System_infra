// The block `inboxConversation` as a page draws it, over the real data layer and the stand-in: the
// frame, the timeline over all channels, its states, the place that is kept, what is announced.
import { type InboxAccess, useInbox } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { type Access, fieldIdOf, i18n, type MountedBlock, mountBlock } from '../mount-block.tsx';
import { REPEATS_MS } from './open-lead.tsx';
import { ALL_FEATURES, COLLEAGUE, createStandIn, type StandIn } from './stand-in.ts';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOT_THERE = '0190a2c4-0000-7000-8000-0000000000ff';

let mounted: MountedBlock | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  await act(async () => void (await i18n.changeLanguage('en')));
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

interface Options {
  access?: Access;
  features?: readonly string[];
  slot?: ReactNode;
  settings?: Record<string, unknown>;
  vars?: Record<string, string | null>;
}

async function show(s: StandIn, leadId: string, options: Options = {}) {
  mounted = await mountBlock({
    type: 'inboxConversation',
    settings: options.settings ?? { leadId: { value: leadId } },
    api: s.api,
    features: options.features ?? s.features,
    ...(options.access ? { access: options.access } : {}),
    ...(options.vars ? { vars: options.vars } : {}),
    ...(options.slot !== undefined ? { slots: { subject: options.slot } } : {}),
  });
  await flush();
  return mounted;
}

const host = () => (mounted as MountedBlock).host;
const block = () => host().querySelector('[data-slot="inbox-conversation-block"]') as HTMLElement;
const state = () => block().dataset.state;
const log = () => host().querySelector('[role="log"]') as HTMLElement;
const items = () => [...host().querySelectorAll<HTMLElement>('li[data-message-id]')];
const itemOf = (id: string) =>
  host().querySelector(`li[data-message-id="${id}"]`) as HTMLElement | null;
const bubbleOf = (el: Element | null | undefined) =>
  el?.querySelector('[data-slot="inbox-bubble"]') as HTMLElement;
const bodies = () => items().map((el) => bubbleOf(el).textContent);
const wordsOf = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const deliveryOf = (id: string) => wordsOf(itemOf(id)?.querySelector('[data-delivery]'));
const button = (name: string) =>
  [...host().querySelectorAll('button')].find((b) => b.textContent === name);
const press = async (b: HTMLElement | undefined) => {
  if (!b) throw new Error('there is no such button');
  await act(async () => b.click());
  await flush();
};
/** Past the 30-second poll. */
const poll = () => tick(30_100);
/** A colleague's message or change as the server stores it. */
const value = (key: string) => fieldIdOf('inbox_message', key);

/** A lead with one conversation. */
function withLead(
  kind: 'email' | 'whatsapp' = 'email',
  features: readonly string[] = ALL_FEATURES,
) {
  const s = createStandIn({ features });
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, kind);
  return { s, lead, conversation };
}
/** The same with `m0` to `m<n-1>`, a second apart, the last one an hour ago. */
function withMessages(n: number) {
  const made = withLead();
  for (let k = 0; k < n; k += 1) {
    made.s.addMessage(made.conversation, {
      body: `m${k}`,
      at: NOW - 60 * MINUTE - (n - 1 - k) * 1_000,
    });
  }
  return made;
}

describe('the timeline', () => {
  it('shows every channel in one order, the oldest first, with the days between', async () => {
    const { s, lead, conversation: mail } = withLead();
    const chat = s.addConversation(lead, 'whatsapp');
    s.addMessage(mail, { body: 'one', at: NOW - 3 * DAY });
    s.addMessage(chat, { body: 'two', at: NOW - DAY });
    s.addMessage(mail, { body: 'three', at: NOW - DAY + MINUTE });
    s.addMessage(chat, { body: 'four', at: NOW - MINUTE });
    await show(s, lead);
    expect(state()).toBe('ready');
    const rows = [...log().querySelectorAll('li')].map((li) =>
      li.dataset.day === undefined ? bubbleOf(li).textContent : wordsOf(li),
    );
    expect(rows).toEqual([
      'Sunday, December 20',
      'one',
      'Yesterday',
      'two',
      'three',
      'Today',
      'four',
    ]);
    expect(items().map((el) => wordsOf(el.querySelector('[data-channel]')))).toEqual([
      'Email',
      'WhatsApp',
      'Email',
      'WhatsApp',
    ]);
    // The days are no headings: the only one is the lead's name in the header.
    const headings = [...host().querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')];
    expect(headings.map((h) => `${h.tagName} ${wordsOf(h)}`)).toEqual(['H2 Ada']);
  });

  it('calls yesterday what was today when the day changes', async () => {
    const { s, lead, conversation } = withLead();
    s.addMessage(conversation, { at: NOW - MINUTE });
    await show(s, lead);
    const day = () => wordsOf(host().querySelector('li[data-day]'));
    expect(day()).toBe('Today');
    await tick(DAY);
    expect(day()).toBe('Yesterday');
  });

  it('says who wrote and on which channel, and puts each on its side', async () => {
    const { s, lead, conversation } = withLead('whatsapp');
    const at = (k: number) => ({ at: NOW - (10 - k) * MINUTE });
    const out = { direction: 'out', state: 'sent' } as const;
    const customer = s.addMessage(conversation, at(0));
    const mine = s.addMessage(conversation, { ...out, author: 'member', ...at(1) });
    const hers = s.addMessage(conversation, { ...out, author: 'member', ...at(2) });
    s.colleagueChanges(hers, { [value('author_user')]: COLLEAGUE });
    const gone = s.addMessage(conversation, { ...out, author: 'member', ...at(3) });
    s.colleagueChanges(gone, { [value('author_user')]: 'u9' });
    const ai = s.addMessage(conversation, { ...out, author: 'ai', ...at(4) });
    const system = s.addMessage(conversation, { ...out, author: 'system', ...at(5) });
    await show(s, lead);
    const time = (k: number) =>
      new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(at(k).at);
    const starts = (id: string) => wordsOf(itemOf(id));
    expect(starts(customer)).toBe(`Customer WhatsApp ${time(0)}Hello`.replace(/\s+/g, ' '));
    expect(starts(mine)).toMatch(/^A WhatsApp /);
    expect(starts(hers)).toMatch(/^Bea WhatsApp /);
    expect(starts(gone)).toMatch(/^A member WhatsApp /);
    expect(starts(ai)).toMatch(/^AI WhatsApp /);
    expect(starts(system)).toMatch(/^System WhatsApp /);
    // The colour of the AI is on the AI's badge only.
    const signals = [...host().querySelectorAll('[data-variant="signal"]')];
    expect(signals.map((b) => b.closest('li')?.dataset.messageId)).toEqual([ai]);
    expect(items().map((el) => el.dataset.side)).toEqual(['in', 'out', 'out', 'out', 'out', 'out']);
    expect(itemOf(customer)?.className).toContain('items-start');
    expect(bubbleOf(itemOf(customer)).className).toContain('bg-muted');
    expect(itemOf(mine)?.className).toContain('items-end');
    expect(bubbleOf(itemOf(mine)).className).toContain('bg-primary');
  });

  it('says how far an outgoing message got, in words, and why one was not sent', async () => {
    const { s, lead, conversation } = withLead();
    const words = {
      staged: 'Being sent',
      queued: 'Waiting to be sent',
      sending: 'Being sent',
      sent: 'Sent',
      delivered: 'Delivered',
      read: 'Read',
      paused_by_a_later_version: '',
    };
    let k = 60;
    const out = (stateOf: string, code: string | null = null) => {
      k -= 1;
      const id = s.addMessage(conversation, {
        direction: 'out',
        author: 'member',
        at: NOW - k * 1_000,
      });
      s.setDelivery(id, stateOf, code);
      return id;
    };
    const known = Object.entries(words).map(([st, word]) => [out(st), word] as const);
    const failed = out('failed', 'no_recipient');
    const strange = out('failed', '131047');
    const skipped = out('skipped', 'takeover');
    const incoming = s.addMessage(conversation, { at: NOW });
    await show(s, lead);
    for (const [id, word] of known) expect(deliveryOf(id)).toBe(word);
    expect(deliveryOf(failed)).toBe(
      'Not sent There is no address to send to. Add one to the lead.',
    );
    expect(deliveryOf(strange)).toBe('Not sent The message could not be sent. Try again later.');
    expect(host().textContent).not.toContain('131047');
    expect(deliveryOf(skipped)).toBe('Not sent A colleague took over, so this was not sent.');
    expect(deliveryOf(incoming)).toBe('');
  });

  it.each(['send_failed', 'timeout', 'meta_http_502'])(
    'does not say "Not sent" of a message that may have arrived (%s)',
    async (code) => {
      const { s, lead, conversation } = withLead();
      const id = s.addMessage(conversation, { direction: 'out', author: 'member' });
      s.setDelivery(id, 'failed', code);
      await show(s, lead);
      expect(deliveryOf(id)).toBe(
        'Not known whether this was sent The channel did not confirm this message, so it may have arrived. Check before you send it again.',
      );
      expect(host().textContent).not.toContain('Not sent');
    },
  );

  it('says "Not delivered" of a message that was sent and came back', async () => {
    const { s, lead, conversation } = withLead();
    const out = { direction: 'out', author: 'member' } as const;
    const back = s.addMessage(conversation, { ...out, at: NOW - 2_000 });
    s.setDelivery(back, 'sent');
    s.setDelivery(back, 'failed', 'smtp_550');
    // Sent again after that, and held back by a reason of our own: that one is known.
    const held = s.addMessage(conversation, { ...out, at: NOW - 1_000 });
    s.setDelivery(held, 'sent');
    s.setDelivery(held, 'failed', 'suppressed');
    const refused = s.addMessage(conversation, { ...out, at: NOW });
    s.setDelivery(refused, 'failed', 'smtp_550');
    await show(s, lead);
    expect(deliveryOf(back)).toBe(
      'Not delivered The message was sent, but it could not be delivered.',
    );
    expect(deliveryOf(held)).toBe(
      'Not sent This address is on the do-not-contact list. Nothing was sent.',
    );
    expect(deliveryOf(refused)).toBe('Not sent The message could not be sent. Try again later.');
  });

  it('says of a draft that was given up, and whose record is still there, that it was discarded', async () => {
    const { s, lead, conversation } = withLead();
    const draft = s.addDraft(conversation, 'Shall we say Tuesday?');
    await show(s, lead);
    s.setDelivery(draft, 'skipped');
    await poll();
    expect(deliveryOf(draft)).toBe('This draft was discarded.');
    expect(host().textContent).not.toContain('could not be sent');
    expect(host().textContent).not.toContain('Not sent');
  });

  it('shows a change of the delivery state without a new message', async () => {
    const { s, lead, conversation } = withLead();
    const id = s.addMessage(conversation, { direction: 'out', author: 'member', state: 'queued' });
    await show(s, lead);
    expect(deliveryOf(id)).toBe('Waiting to be sent');
    s.setDelivery(id, 'sent');
    await tick(3_100);
    expect(deliveryOf(id)).toBe('Sent');
  });

  it('draws only what is new when a message comes', async () => {
    const { s, lead, conversation } = withMessages(50);
    await show(s, lead);
    // A message that is drawn reads its time, with three decimals; the store's have six.
    const parse = vi.spyOn(Date, 'parse');
    const id = s.customerWrites(conversation, 'newest');
    await poll();
    expect(bodies().at(-1)).toBe('newest');
    const drawn = parse.mock.calls.flatMap(([iso]) => (/\.\d{3}Z$/.test(iso) ? [iso] : []));
    expect([...new Set(drawn)]).toEqual([itemOf(id)?.querySelector('time')?.dateTime]);
  });

  it('draws a draft of the AI as a draft', async () => {
    const { s, lead, conversation } = withLead();
    const draft = s.addDraft(conversation, 'Shall we say Tuesday?');
    await show(s, lead);
    const el = itemOf(draft);
    expect(wordsOf(el)).toMatch(/^AI draft Email /);
    expect(bubbleOf(el).className).toContain('border-dashed');
    expect(bubbleOf(el).className).not.toContain('bg-primary');
    expect(deliveryOf(draft)).toBe('');
    // Its buttons are those of the draft (`conversation-ai.test.tsx`).
    expect([...log().querySelectorAll('button')].map(wordsOf)).toEqual(['Send', 'Edit', 'Discard']);
  });

  it('shows what a customer wrote as it was typed: no markup, no link', async () => {
    const { s, lead, conversation } = withLead();
    const texts = [
      '<img src=x onerror="alert(1)"><b>bold</b>',
      '[your bank](https://evil.example) and https://bank.example/?a=1&b=2',
      'two\nlines  and   spaces\n\n**not bold** {{count}} $t(loading)',
    ];
    texts.forEach((body, k) => void s.addMessage(conversation, { body, at: NOW - 9_000 + k }));
    const mail = s.addMessage(conversation, { body: 'x', at: NOW });
    s.colleagueChanges(mail, { [value('email_subject')]: '<i>Offer</i> {{subject}} $t(loading)' });
    await show(s, lead);
    expect(bodies().slice(0, 3)).toEqual(texts);
    expect(bubbleOf(itemOf(mail)).querySelector('p')?.textContent).toBe(
      'Subject: <i>Offer</i> {{subject}} $t(loading)',
    );
    expect(log().querySelector('a, img, b, i, strong, em, script')).toBe(null);
    for (const el of items()) {
      const text = bubbleOf(el).querySelector('p:last-child') as HTMLElement;
      expect(text.className).toContain('whitespace-pre-wrap');
      // Not `break-words`: a word without an end would still make the page as wide as itself.
      expect(text.className).toContain('wrap-anywhere');
      // Its own direction, not the page's.
      expect(text.getAttribute('dir')).toBe('auto');
    }
  });

  it('keeps the direction marks of a subject and a text away from the rest', async () => {
    const { s, lead, conversation } = withLead();
    const mail = s.addMessage(conversation, { body: '\u202etxt.exe' });
    const subject = '\u202eעסקה Offer!';
    s.colleagueChanges(mail, { [value('email_subject')]: subject });
    await show(s, lead);
    const [first, second] = bubbleOf(itemOf(mail)).querySelectorAll('p');
    // The label has the page's direction, the subject and the text have their own.
    expect(first?.hasAttribute('dir')).toBe(false);
    expect(first?.textContent).toBe(`Subject: ${subject}`);
    expect(first?.querySelector('bdi')?.textContent).toBe(subject);
    expect(second?.textContent).toBe('\u202etxt.exe');
    expect(second?.getAttribute('dir')).toBe('auto');
  });

  it('shows no empty bubble for a text of blanks, and no empty subject', async () => {
    const { s, lead, conversation } = withLead();
    const mail = s.addMessage(conversation, { body: ' \n\u200b\n ' });
    s.colleagueChanges(mail, { [value('email_subject')]: ' ' });
    await show(s, lead);
    expect(bodies()).toEqual(['This message has no text.']);
  });

  it('shows two messages of the same second in the order they came', async () => {
    const { s, lead } = withLead();
    const chat = s.addConversation(lead, 'whatsapp');
    for (const body of ['Hi', 'I have a question', 'about Tuesday']) {
      s.addMessage(chat, { body, at: NOW - 5_000 });
    }
    await show(s, lead);
    expect(bodies()).toEqual(['Hi', 'I have a question', 'about Tuesday']);
  });

  it('says that a message has no text, or that it is a file', async () => {
    const { s, lead, conversation } = withLead();
    s.addMessage(conversation, { body: '', at: NOW - 1_000 });
    const file = {
      id: 'f1',
      name: 'a.pdf',
      size: 1,
      contentType: 'application/pdf',
      status: 'clean' as const,
      createdAt: '2026-12-23T09:00:00.000Z',
    };
    s.addMessage(conversation, { body: '', files: [file], at: NOW });
    await show(s, lead);
    // A file is named where its bytes may be read (TUI17S10; without the feature: "File").
    expect(bodies()).toEqual(['This message has no text.', 'a.pdf1 byteDownload']);
  });

  it('gives an unknown channel its key as the name, also from the conversation’s record', async () => {
    const { s, lead } = withLead();
    const strange = s.addConversation(lead, 'fax' as 'email');
    const closed = s.addConversation(lead, 'whatsapp', { thread: false });
    s.addMessage(strange, { body: 'a', at: NOW - 2_000 });
    s.addMessage(closed, { body: 'b', at: NOW - 1_000 });
    await show(s, lead);
    const channels = items().map((el) => el.querySelector<HTMLElement>('[data-channel]'));
    expect(channels.map(wordsOf)).toEqual(['fax', 'WhatsApp']);
    for (const c of channels) {
      expect(c?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });
});

describe('a press without an answer', () => {
  it('brings the end into view, where it stands', async () => {
    const sizes = layout();
    const { s, lead, conversation } = withMessages(30);
    const { found, slot } = reach();
    await show(s, lead, { slot });
    await sizes.scrollTo(400);
    s.holdNext('inbox.messages.send');
    await act(async () => {
      void found.inbox?.send(lead, { conversationId: conversation, text: 'Good morning' });
    });
    await flush();
    expect(host().querySelector('li[data-attempt]')).not.toBe(null);
    expect(sizes.fromEnd()).toBe(0);
  });

  /** Draws nothing: it stands in the slot to reach the calls of the inbox. */
  function reach() {
    const found: { inbox?: InboxAccess } = {};
    const Reach = () => {
      found.inbox = useInbox() ?? undefined;
      return null;
    };
    return { found, slot: <Reach /> };
  }

  it('stands under its own day, which stays when the message takes its place', async () => {
    const { s, lead, conversation } = withLead();
    s.addMessage(conversation, { body: 'Hi', at: NOW - DAY });
    const { found, slot } = reach();
    await show(s, lead, { slot });
    const answer = s.holdNext('inbox.messages.send');
    await act(async () => {
      void found.inbox?.send(lead, { conversationId: conversation, text: 'Good morning' });
    });
    await flush();
    const rows = () =>
      [...log().querySelectorAll('li')].map((li) =>
        li.dataset.day === undefined ? bubbleOf(li).textContent : wordsOf(li),
      );
    expect(host().querySelector('li[data-attempt]')).not.toBe(null);
    expect(rows()).toEqual(['Yesterday', 'Hi', 'Today', 'Good morning']);
    const today = [...log().querySelectorAll('li[data-day]')].at(-1);
    await act(async () => answer());
    await flush();
    expect(host().querySelector('li[data-attempt]')).toBe(null);
    expect(rows()).toEqual(['Yesterday', 'Hi', 'Today', 'Good morning']);
    expect([...log().querySelectorAll('li[data-day]')].at(-1)).toBe(today);
  });

  it('stands at the end with its text, on its channel, and says what is known', async () => {
    const { s, lead, conversation } = withLead('whatsapp');
    s.addMessage(conversation, { body: 'Hi', at: NOW - MINUTE });
    const { found, slot } = reach();
    await show(s, lead, { slot });
    const answer = s.holdNext('inbox.messages.send');
    const attempt = () => host().querySelector<HTMLElement>('li[data-attempt]');
    const known = () => [...(attempt()?.querySelectorAll('p') ?? [])].at(-1)?.textContent;
    const send = (text: string) =>
      act(async () => void found.inbox?.send(lead, { conversationId: conversation, text }));
    await send('Good\nmorning');
    await flush();
    expect(attempt()).toBe(log().querySelector('ol')?.lastElementChild);
    expect(attempt()?.dataset.attempt).toBe('sending');
    expect(wordsOf(attempt())).toMatch(/^A WhatsApp /);
    expect(bubbleOf(attempt()).textContent).toBe('Good\nmorning');
    expect(known()).toBe('Being sent');
    expect(attempt()?.getAttribute('aria-live')).toBe('off');
    await act(async () => answer());
    await flush();
    expect(attempt()).toBe(null);
    expect(bodies()).toEqual(['Hi', 'Good\nmorning']);

    for (let n = 0; n < 3; n += 1) s.refuseNext('inbox.messages.send', 'TENANT_BUSY');
    await send('Again');
    await tick(REPEATS_MS);
    expect(attempt()?.dataset.attempt).toBe('unknown');
    expect(bubbleOf(attempt()).textContent).toBe('Again');
    expect(known()).toBe('Not known whether this was sent');
    expect(attempt()?.hasAttribute('aria-live')).toBe(false);
  });
});

describe('the mark "Sender not confirmed"', () => {
  const HINT = "The sender's address could not be confirmed.";
  const marks = () => [
    ...host().querySelectorAll<HTMLElement>('[data-slot="sender-not-confirmed"]'),
  ];
  function mails() {
    const { s, lead, conversation: mail } = withLead();
    const chat = s.addConversation(lead, 'whatsapp');
    const at = (k: number) => ({ at: NOW - (9 - k) * 1_000 });
    const no = s.addMessage(mail, { body: 'no', senderProven: false, ...at(0) });
    s.addMessage(mail, { body: 'null', senderProven: null, ...at(1) });
    s.addMessage(mail, { body: 'yes', senderProven: true, ...at(2) });
    s.addMessage(mail, { body: 'absent', ...at(3) });
    s.addMessage(chat, { body: 'chat', senderProven: false, ...at(4) });
    s.addMessage(mail, {
      ...{ body: 'ours', direction: 'out', author: 'member', state: 'sent' },
      ...{ senderProven: false, ...at(5) },
    } as Parameters<StandIn['addMessage']>[1]);
    return { s, lead, no };
  }

  it('is on an e-mail of the customer whose sender was not confirmed, and nowhere else', async () => {
    const { s, lead, no } = mails();
    await show(s, lead);
    expect(bodies()).toEqual(['no', 'null', 'yes', 'absent', 'chat', 'ours']);
    expect(marks().map((m) => m.closest('li')?.dataset.messageId)).toEqual([no]);
    const [mark] = marks();
    const control = mark?.querySelector('button') as HTMLButtonElement;
    // An icon and words, never colour alone.
    expect(control.textContent).toBe('Sender not confirmed');
    expect(control.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('explains itself to a screen reader at once and to everybody on a press', async () => {
    const { s, lead } = mails();
    await show(s, lead);
    const control = marks()[0]?.querySelector('button') as HTMLButtonElement;
    const hint = document.getElementById(control.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe(HINT);
    expect(hint?.hidden).toBe(true);
    expect(control.tabIndex).toBe(0);
    expect(control.getAttribute('aria-expanded')).toBe('false');
    await press(control);
    expect(hint?.hidden).toBe(false);
    expect(control.getAttribute('aria-expanded')).toBe('true');
    await press(control);
    expect(hint?.hidden).toBe(true);
  });

  it('stands the same in a language of the other direction', async () => {
    const { s, lead, no } = mails();
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    await show(s, lead);
    expect(marks().map((m) => m.closest('li')?.dataset.messageId)).toEqual([no]);
    const t = i18n.getFixedT('ar-XB', 'inbox');
    const words = t('conversation.senderNotConfirmed');
    expect(words).not.toBe('Sender not confirmed');
    expect(marks()[0]?.querySelector('button')?.textContent).toBe(words);
    expect(marks()[0]?.querySelector('p')?.textContent).toBe(
      t('conversation.senderNotConfirmedHint'),
    );
    // The customer's side is where the line starts; `logical-css` of `pnpm check` holds the rest.
    expect(itemOf(no)?.className).toContain('items-start');
    expect(bubbleOf(itemOf(no)).className).toContain('rounded-es-[4px]');
  });
});

/**
 * Sizes as a browser would answer them, which happy-dom does not: every row 50 px high, the button
 * above them 40, the view 300, and the scroll position kept inside its range.
 */
function layout() {
  const TOP = 40;
  const rowsOf = (el: Element) => [...(el.querySelector('ol')?.children ?? [])];
  const above = (el: Element) => (el.firstElementChild?.tagName === 'OL' ? 0 : TOP);
  const isLog = (el: Element) => el.getAttribute('role') === 'log';
  const at = new WeakMap<Element, number>();
  /** `row`: the height of a row, which grows when its files arrive. */
  const size = { view: 300, row: 50 };
  const heightOf = (el: Element) => above(el) + rowsOf(el).length * size.row;
  const topOf = (el: Element) => Math.max(0, Math.min(at.get(el) ?? 0, heightOf(el) - size.view));
  const answer = (
    name: string,
    of: (el: HTMLElement) => number,
    set?: (el: Element, v: number) => void,
  ) =>
    vi.spyOn(HTMLElement.prototype, name as 'scrollTop', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return of(this);
    }) &&
    (set
      ? vi.spyOn(HTMLElement.prototype, name as 'scrollTop', 'set').mockImplementation(function (
          this: HTMLElement,
          v: number,
        ) {
          set(this, v);
        })
      : undefined);
  answer('clientHeight', (el) => (isLog(el) ? size.view : 0));
  answer('scrollHeight', (el) => (isLog(el) ? heightOf(el) : 0));
  answer('offsetHeight', () => size.row);
  answer('offsetTop', (el) => {
    const view = el.closest('[role="log"]');
    return view ? above(view) + rowsOf(view).indexOf(el) * size.row : 0;
  });
  answer(
    'scrollTop',
    (el) => (isLog(el) ? topOf(el) : 0),
    (el, v) => void at.set(el, v),
  );
  return {
    size,
    top: () => topOf(log()),
    fromEnd: () => heightOf(log()) - topOf(log()) - size.view,
    /** The first message that begins in view, and how far below the upper edge. */
    reading() {
      const el = items().find((li) => li.offsetTop >= topOf(log())) as HTMLElement;
      return [bubbleOf(el).textContent, el.offsetTop - topOf(log())];
    },
    async scrollTo(y: number) {
      await act(async () => {
        at.set(log(), y);
        log().dispatchEvent(new Event('scroll'));
      });
      await flush();
    },
  };
}

describe('the place in the timeline', () => {
  it('is at the newest message on opening, and follows there', async () => {
    const sizes = layout();
    const { s, lead, conversation } = withMessages(20);
    await show(s, lead);
    expect(items()).toHaveLength(20);
    expect(sizes.fromEnd()).toBe(0);
    s.customerWrites(conversation, 'newest');
    await poll();
    expect(bodies().at(-1)).toBe('newest');
    expect(sizes.fromEnd()).toBe(0);
    expect(button('New messages')).toBe(undefined);
  });

  it('follows when files made the messages higher before the browser told of the scroll', async () => {
    const sizes = layout();
    const { s, lead } = withMessages(20);
    await show(s, lead);
    sizes.size.row = 90;
    // The event of the scroll to the end that was made before they grew.
    await sizes.scrollTo(sizes.top());
    expect(sizes.fromEnd()).toBe(0);
    // Who scrolled up meanwhile is not taken back.
    sizes.size.row = 120;
    await sizes.scrollTo(200);
    expect(sizes.top()).toBe(200);
    // Further up what is read keeps its place, with what the member scrolled.
    await sizes.scrollTo(480);
    const before = sizes.reading();
    sizes.size.row = 150;
    await sizes.scrollTo(480);
    expect(sizes.reading()).toEqual(before);
  });

  it('stays when an older page comes in above, by the button and by the scroll', async () => {
    const sizes = layout();
    const { s, lead } = withMessages(120);
    await show(s, lead);
    expect(items()).toHaveLength(50);
    expect(s.count('inbox.leads.timeline')).toBe(1);

    await sizes.scrollTo(1_000);
    expect(s.count('inbox.leads.timeline')).toBe(1);
    const before = sizes.reading();
    await press(button('Earlier messages'));
    expect(items()).toHaveLength(100);
    expect(sizes.reading()).toEqual(before);

    // The top comes into view, with the day in it, which moves up: the next page by itself, once.
    const answer = s.holdNext('inbox.leads.timeline');
    await sizes.scrollTo(40);
    expect(sizes.reading()).toEqual(['m20', 50]);
    expect(button('Loading…')?.getAttribute('aria-disabled')).toBe('true');
    await sizes.scrollTo(40);
    await act(async () => answer());
    await flush();
    expect(s.count('inbox.leads.timeline')).toBe(3);
    expect(items()).toHaveLength(120);
    // The day went up to the first of its messages, and one of these stands in its place.
    expect(sizes.reading()).toEqual(['m19', 0]);
    expect(button('Earlier messages')).toBe(undefined);
    expect(button('New messages')).toBe(undefined);
  });

  it('leaves the focus in the timeline when the button for older messages goes', async () => {
    layout();
    const { s, lead } = withMessages(80);
    await show(s, lead);
    button('Earlier messages')?.focus();
    expect(document.activeElement).toBe(button('Earlier messages'));
    const answer = s.holdNext('inbox.leads.timeline');
    await press(button('Earlier messages'));
    await act(async () => answer());
    await flush();
    expect(button('Earlier messages')).toBe(undefined);
    expect(document.activeElement).toBe(log());
  });

  it('stays when older messages and a new one come at the same time', async () => {
    const sizes = layout();
    const { s, lead, conversation } = withMessages(80);
    await show(s, lead);
    await sizes.scrollTo(1_000);
    const before = sizes.reading();
    const answer = s.holdNext('inbox.leads.timeline');
    await press(button('Earlier messages'));
    s.customerWrites(conversation, 'newest');
    await poll();
    await act(async () => answer());
    await flush();
    expect(items()).toHaveLength(81);
    expect(sizes.reading()).toEqual(before);
    expect(button('New messages')).toBeDefined();
  });

  it('stays when a new message comes further down: a button goes there', async () => {
    const sizes = layout();
    const { s, lead, conversation } = withMessages(30);
    await show(s, lead);
    await sizes.scrollTo(400);
    const before = sizes.reading();
    await poll();
    expect(button('New messages')).toBe(undefined);
    s.customerWrites(conversation, 'newest');
    await poll();
    expect(bodies().at(-1)).toBe('newest');
    expect(sizes.reading()).toEqual(before);
    await press(button('New messages'));
    expect(sizes.fromEnd()).toBe(0);
    expect(button('New messages')).toBe(undefined);
    // The pressed button is gone; the keyboard goes on in the timeline.
    expect(document.activeElement).toBe(log());

    // Scrolling down by hand takes it away as well.
    await sizes.scrollTo(400);
    s.customerWrites(conversation, 'newer still');
    await poll();
    expect(button('New messages')).toBeDefined();
    await sizes.scrollTo(100_000);
    expect(button('New messages')).toBe(undefined);
  });

  it('stays when the message at the top is taken away', async () => {
    const sizes = layout();
    const { s, lead } = withMessages(30);
    await show(s, lead);
    await sizes.scrollTo(400);
    const offset = () =>
      (items().find((li) => bubbleOf(li).textContent === 'm9')?.offsetTop ?? 0) - sizes.top();
    const before = offset();
    const [first] = sizes.reading();
    const top = items().find((li) => bubbleOf(li).textContent === first) as HTMLElement;
    s.colleagueDiscards(top.dataset.messageId as string);
    await poll();
    expect(bodies()).not.toContain(first);
    expect(offset()).toBe(before);
  });

  it('reads the whole again when a new conversation makes the cursor invalid', async () => {
    const sizes = layout();
    const { s, lead } = withMessages(80);
    await show(s, lead);
    await sizes.scrollTo(1_000);
    const before = sizes.reading();
    const chat = s.addConversation(lead, 'whatsapp');
    s.addMessage(chat, { body: 'from another channel', at: NOW - 30 * MINUTE });
    await press(button('Earlier messages'));
    await flush();
    expect(items()).toHaveLength(81);
    expect(bodies().at(-1)).toBe('from another channel');
    expect(sizes.reading()).toEqual(before);
    expect(button('New messages')).toBeDefined();
    expect(host().querySelector('[role="alert"]')).toBe(null);
  });

  it('asks once when an older page fails, and again by "Try again"', async () => {
    const sizes = layout();
    const { s, lead } = withMessages(80);
    await show(s, lead);
    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    s.forget();
    await sizes.scrollTo(100);
    await sizes.scrollTo(90);
    expect(s.count('inbox.leads.timeline')).toBe(1);
    expect(items()).toHaveLength(50);
    expect(wordsOf(host().querySelector('[role="alert"] p'))).toBe(
      'This could not be loaded. Try again.',
    );
    await press(button('Try again'));
    await flush();
    expect(items()).toHaveLength(80);
    expect(host().querySelector('[role="alert"]')).toBe(null);
  });

  it('is found when the block is shown only later', async () => {
    const sizes = layout();
    sizes.size.view = 0;
    const { s, lead, conversation } = withMessages(80);
    await show(s, lead);
    // Nothing is in view, so nothing older is asked for.
    expect(s.count('inbox.leads.timeline')).toBe(1);
    sizes.size.view = 300;
    s.customerWrites(conversation);
    await poll();
    expect(sizes.fromEnd()).toBe(0);
  });
});

describe('what a screen reader is told', () => {
  it('is a log that says new messages and is silent while it is filled', async () => {
    const sizes = layout();
    const { s, lead, conversation } = withMessages(80);
    await show(s, lead);
    const live = () => [log().getAttribute('aria-live'), log().getAttribute('aria-busy')];
    expect(log().getAttribute('aria-label')).toBe('Messages');
    expect(log().getAttribute('aria-relevant')).toBe('additions');
    // The keyboard reaches it to scroll.
    expect(log().tabIndex).toBe(0);
    expect(live()).toEqual(['off', 'true']);
    await tick(1_000);
    expect(live()).toEqual(['polite', 'false']);

    /** What the log said of itself whenever rows were put in. */
    const added: [number, ...(string | null)[]][] = [];
    const observer = new MutationObserver((records) => {
      const rows = records.flatMap((r) => [...r.addedNodes]).filter((n) => n.nodeName === 'LI');
      if (rows.length > 0) added.push([rows.length, ...live()]);
    });
    observer.observe(log(), { childList: true, subtree: true });
    s.customerWrites(conversation, 'newest');
    await poll();
    expect(added).toEqual([[1, 'polite', 'false']]);
    added.splice(0);
    await sizes.scrollTo(1_000);
    await press(button('Earlier messages'));
    expect(added).toEqual([[30, 'off', 'true']]);
    await tick(1_000);
    expect(live()).toEqual(['polite', 'false']);
    observer.disconnect();
  });
});

describe('the states', () => {
  const says = () => wordsOf(block());

  it('loading, then the messages', async () => {
    const { s, lead } = withMessages(1);
    const answer = s.holdNext('inbox.leads.timeline');
    await show(s, lead);
    expect(state()).toBe('loading');
    expect(wordsOf(host().querySelector('[role="status"]'))).toBe('Loading…');
    expect(log()).toBe(null);
    await act(async () => answer());
    await flush();
    expect(state()).toBe('ready');
    expect(bodies()).toEqual(['m0']);
    // What stays is no loading: the state of the AI, in the header.
    expect([...host().querySelectorAll('[role="status"]')].map(wordsOf)).toEqual([
      'The AI is on for this lead. It answers, or writes drafts for a member to send.',
    ]);
  });

  it('a lead without a message, and its first one', async () => {
    const { s, lead, conversation } = withLead();
    await show(s, lead);
    expect(state()).toBe('ready');
    expect(wordsOf(host().querySelector('[data-slot="inbox-timeline"]'))).toBe('No messages yet.');
    // The log is there before the first message, or that one would not be said.
    expect(log().querySelectorAll('li')).toHaveLength(0);
    await tick(1_000);
    let heard: string | null = null;
    const observer = new MutationObserver(() => {
      heard ??= log().getAttribute('aria-live');
    });
    observer.observe(log(), { childList: true, subtree: true });
    s.customerWrites(conversation, 'first');
    await poll();
    observer.disconnect();
    expect(heard).toBe('polite');
    expect(bodies()).toEqual(['first']);
    expect(says()).not.toContain('No messages yet.');
  });

  it('a lead that is not there, or that the member may not see', async () => {
    const { s, lead } = withMessages(1);
    await show(s, NOT_THERE);
    expect(state()).toBe('notFound');
    expect(says()).toBe('This lead is not there or you may not see it.');
    await mounted?.unmount();
    // Shown at first: what was said goes away with the right.
    await show(s, lead);
    expect(bodies()).toEqual(['m0']);
    s.hideLead(lead);
    await poll();
    expect(state()).toBe('notFound');
    expect(items()).toEqual([]);
  });

  it('no usable lead on the page', async () => {
    const { s, lead } = withMessages(1);
    await show(s, lead, { settings: { leadId: { var: 'vars.lead' } }, vars: { lead: null } });
    expect(state()).toBe('notFound');
    expect(s.count()).toBe(0);
    await mounted?.setVars({ lead });
    await flush();
    expect(bodies()).toEqual(['m0']);
  });

  it('no right, not set up, not here', async () => {
    const { s, lead } = withMessages(1);
    s.refuseNext('inbox.leads.timeline', 'FORBIDDEN');
    await show(s, lead);
    expect(state()).toBe('noRight');
    expect(says()).toBe('You may not see the inbox. Ask an administrator.');
    await mounted?.unmount();
    for (const code of ['inbox_not_bound', 'inbox_binding_stale']) {
      s.invalidNext('inbox.leads.timeline', '', code);
      await show(s, lead);
      expect(state()).toBe('notSetUp');
      expect(says()).toBe('The inbox is not set up yet. Ask an administrator.');
      await mounted?.unmount();
    }
    const { inbox: _none, ...without } = s.api;
    await show({ ...s, api: without as StandIn['api'] }, lead);
    expect(state()).toBe('unavailable');
    expect(says()).toBe('The inbox is not available here.');
  });

  it('not set up, for a member who may set it up', async () => {
    const s = createStandIn({ grants: { customize: true } });
    const lead = s.addLead('Ada');
    s.invalidNext('inbox.leads.timeline', '', 'inbox_not_bound');
    await show(s, lead);
    expect(says()).toBe('The inbox is not set up yet. Connect it in the settings.');
  });

  it('an error with "Try again"; what was shown stays', async () => {
    const { s, lead, conversation } = withMessages(1);
    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    await show(s, lead);
    expect(state()).toBe('error');
    expect(host().querySelector('[role="alert"]')).not.toBe(null);
    await press(button('Try again'));
    expect(bodies()).toEqual(['m0']);

    s.refuseNext('inbox.leads.timeline', 'SERVICE_UNAVAILABLE');
    await poll();
    expect(state()).toBe('ready');
    expect(bodies()).toEqual(['m0']);
    expect(host().querySelector('[role="alert"]')).not.toBe(null);
    s.customerWrites(conversation, 'm1');
    await press(button('Try again'));
    expect(bodies()).toEqual(['m0', 'm1']);
    expect(host().querySelector('[role="alert"]')).toBe(null);
  });

  it.each([
    ['body', { inbox_message: { hide: ['body'] } }],
    ['the channel', { inbox_conversation: { hide: ['channel'] } }],
    ['the messages', { inbox_message: false }],
  ] as [string, Access][])('a member who may not see %s', async (_name, access) => {
    const { s, lead } = withMessages(1);
    await show(s, lead, { access });
    expect(state()).toBe('missingFields');
    expect(says()).toBe(
      'Something this view needs is not there. You may not see it, or it was changed: ask an administrator.',
    );
    expect(s.count()).toBe(0);
  });

  it('leaves out what is hidden and not needed', async () => {
    const { s, lead, conversation } = withLead('whatsapp');
    const id = s.addMessage(conversation, { direction: 'out', author: 'ai', state: 'sent' });
    // The server sends no hidden field.
    s.colleagueChanges(id, { [value('author')]: null });
    await show(s, lead, {
      access: { inbox_message: { hide: ['author', 'author_user', 'email_subject', 'kind'] } },
    });
    expect(state()).toBe('ready');
    expect(wordsOf(itemOf(id))).toMatch(/^WhatsApp /);
  });
});

describe('the frame', () => {
  const subject = () => host().querySelector('[data-slot="inbox-subject"]') as HTMLElement;

  it('has the slot above the messages, and no room for an empty one', async () => {
    const { s, lead } = withMessages(1);
    await show(s, lead, { slot: <p>About the lead</p> });
    expect(subject().textContent).toBe('About the lead');
    const order = subject().compareDocumentPosition(log());
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await mounted?.unmount();

    // Without the slot, with an empty one, and with a block in it that draws nothing.
    const Nothing = () => null;
    for (const slot of [undefined, [], <Nothing key="n" />]) {
      await show(s, lead, slot === undefined ? {} : { slot });
      expect(subject().childNodes).toHaveLength(0);
      expect(subject().className).toContain('empty:hidden');
      await mounted?.unmount();
    }
  });

  it('starts anew for another lead', async () => {
    const { s, lead } = withMessages(1);
    const other = s.addLead('Bo');
    s.addMessage(s.addConversation(other, 'email'), { body: 'from Bo' });
    await show(s, lead, { settings: { leadId: { var: 'vars.lead' } }, vars: { lead: null } });
    await mounted?.setVars({ lead });
    await flush();
    expect(bodies()).toEqual(['m0']);
    await mounted?.setVars({ lead: other });
    await flush();
    expect(bodies()).toEqual(['from Bo']);
    // Back to one that is loaded already: at once, and still not in the other one's place.
    const second = log();
    await mounted?.setVars({ lead });
    expect(bodies()).toEqual(['m0']);
    expect(log()).not.toBe(second);
  });

  it('reads the messages and the conversations, each once, and no record twice', async () => {
    const { s, lead } = withMessages(3);
    // The messages, the conversations, and the lead for the header.
    const reads = {
      'inbox.leads.timeline': 1,
      'inbox.conversations.list': 1,
      'records.get': 1,
    };
    // For the answer: what the chosen conversation takes, and that the lead was read.
    const reply = { 'inbox.conversations.replyOptions': 1, 'inbox.leads.markRead': 1 };
    await show(s, lead);
    expect(s.counts()).toEqual({ ...reads, ...reply });
    await mounted?.unmount();
    s.forget();
    await show(s, lead, { access: { inbox_message: { create: { allow: false } } } });
    expect(s.counts()).toEqual(reads);
  });
});

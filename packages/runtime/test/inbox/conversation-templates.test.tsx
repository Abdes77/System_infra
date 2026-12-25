// The approved messages of the block `inboxConversation`, over the real data layer and the
// stand-in: that they stand where the text box stands while the window of WhatsApp is closed, what
// is sent for them, and that nothing typed is lost.
import type { InboxReplyOptions } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { type Access, i18n, type MountedBlock, mountBlock } from '../mount-block.tsx';
import { REPEATS_MS } from './open-lead.tsx';
import { createStandIn, type StandIn } from './stand-in.ts';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const HOUR = 3_600_000;
const SEND = 'inbox.messages.send';
const RETRY = 'inbox.messages.retry';
const OPTIONS = 'inbox.conversations.replyOptions';
const CLOSED = 'The customer wrote more than 24 hours ago. Send an approved message.';
const KEPT = 'The text you typed is kept for later.';
const CHOOSE = 'Choose a message.';

type Template = InboxReplyOptions['templates'][number];
const template = (name: string, over: Partial<Template> = {}): Template => ({
  name,
  language: 'en_US',
  body: `This is ${name}.`,
  positional: false,
  params: [],
  ...over,
});
/** Positions, the second of which stands first in the text. */
const LATE = template('order_late', {
  body: 'Order {{2}} is late.\nWe are sorry, {{1}}.',
  positional: true,
  params: [{ key: '1' }, { key: '2' }],
});
const HELLO = template('hello', {
  language: 'fr',
  body: 'Bonjour {{first_name}}',
  params: [{ key: 'first_name' }],
});
const PHOTO = template('photo', { body: null });

let mounted: MountedBlock | undefined;
beforeEach(() => vi.useFakeTimers({ now: NOW }));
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
    settings: { leadId: { var: 'vars.lead' } },
    vars: { lead: leadId },
    api: s.api,
    features: s.features,
    ...(access ? { access } : {}),
  });
  await flush();
  return mounted;
}
const goTo = async (leadId: string | null) => {
  await mounted?.setVars({ lead: leadId });
  await flush();
};

/** A lead whose customer wrote on WhatsApp `ago` milliseconds back. */
function withLead(templates: Template[] = [LATE, HELLO, PHOTO], ago = 25 * HOUR) {
  const s = createStandIn();
  const lead = s.addLead('Ada');
  const chat = s.addConversation(lead, 'whatsapp', { templates });
  s.addMessage(chat, { body: 'on WhatsApp', at: NOW - ago });
  return { s, lead, chat };
}
/** The options answer more than the stand-in knows of. */
function answering(s: StandIn, over: Partial<InboxReplyOptions>): void {
  const conversations = s.api.inbox?.conversations as {
    replyOptions(input: { id: string }): Promise<InboxReplyOptions>;
  };
  const real = conversations.replyOptions;
  conversations.replyOptions = async (input) => ({ ...(await real(input)), ...over });
}

const host = () => (mounted as MountedBlock).host;
const reply = () => host().querySelector('[data-slot="inbox-reply"]') as HTMLElement;
const log = () => host().querySelector('[role="log"]') as HTMLElement;
const wordsOf = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const picker = () => host().querySelector('[data-slot="inbox-templates"]') as HTMLElement | null;
const box = () => reply().querySelector('textarea:not([id*="value-"])') as HTMLTextAreaElement;
const textBox = () => reply().querySelector('textarea[aria-label="Your answer"]');
const search = () => picker()?.querySelector('input') as HTMLInputElement;
const offered = () => [...(picker()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
const fields = () => [...(picker()?.querySelectorAll('textarea') ?? [])] as HTMLTextAreaElement[];
const labels = () => fields().map((f) => wordsOf(f.labels?.[0]));
const preview = () =>
  picker()?.querySelector('[data-slot="inbox-template-preview"]')?.textContent ?? null;
const button = (name: string, within: Element = host()) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const alertOf = (within: Element = reply()) =>
  wordsOf(within.querySelector('[data-slot="alert-description"], [role="alert"]'));
/** What is said at a field; null: nothing. */
const problemOf = (field: HTMLTextAreaElement) =>
  field.getAttribute('aria-invalid') === 'true'
    ? wordsOf(document.getElementById(field.getAttribute('aria-describedby') ?? ''))
    : null;
const describedOf = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => wordsOf(document.getElementById(id)));
const chosen = () => wordsOf(reply().querySelector('[role="combobox"]:not(input)'));
const attempts = () => [...host().querySelectorAll<HTMLElement>('li[data-attempt]')];
const bodies = () =>
  [...host().querySelectorAll('li[data-message-id] [data-slot="inbox-bubble"]')].map(
    (el) => el.textContent,
  );
const sent = (s: StandIn) =>
  s.calls
    .filter((c) => c.procedure === SEND)
    .map((c) => c.input as Record<string, unknown> & { commandId: string });

const write = (element: HTMLTextAreaElement | HTMLInputElement, text: string) =>
  act(async () => {
    const proto = Object.getPrototypeOf(element) as object;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, text);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
/** Writes the values into the fields, in their order. */
async function fill(...values: string[]) {
  for (const [k, value] of values.entries()) {
    await write(fields()[k] as HTMLTextAreaElement, value);
  }
}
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
const hit = async (el: Element, name: string, init: KeyboardEventInit = {}) => {
  await act(async () => void key(el, name, init));
  await tick(1);
  await flush();
};
const nameOf = (option: HTMLElement) => wordsOf(option.querySelector('span'));
/** Chooses a template with the pointer. */
async function choose(name: string) {
  await press(offered().find((o) => nameOf(o) === name));
}
const send = async (ms = 1) => press(button('Send', picker() as HTMLElement), ms);
const poll = () => tick(30_100);
/** The next press and its two repeats get no answer, and none takes effect. */
const loseAll = (s: StandIn) => {
  for (let n = 0; n < 3; n += 1) s.refuseNext(SEND, 'TENANT_BUSY');
};
function ended(s: StandIn, conversation: string, code: string) {
  const id = s.addMessage(conversation, { direction: 'out', author: 'member', at: NOW });
  s.setDelivery(id, 'failed', code);
  return id;
}
const itemOf = (id: string) => host().querySelector(`li[data-message-id="${id}"]`) as HTMLElement;

describe('where the text box stands', () => {
  it('is while the window is open, without a picker', async () => {
    const { s, lead } = withLead(undefined, HOUR);
    await show(s, lead);
    expect(textBox()).not.toBe(null);
    expect(picker()).toBe(null);
  });

  it('are the approved messages when the options say closed', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    expect(textBox()).toBe(null);
    expect(wordsOf(reply())).toContain(CLOSED);
    expect(wordsOf(picker())).toContain('Approved messages');
    expect(offered().map((o) => wordsOf(o))).toEqual([
      'order_late American English',
      'hello French',
      'photo American English',
    ]);
    expect(describedOf(search())).toEqual([CLOSED]);
    expect(wordsOf(picker())).toContain(CHOOSE);
    // Nothing was typed before, so nothing is said to be kept.
    expect(wordsOf(reply())).not.toContain(KEPT);
    // It only opened: nothing took the focus.
    expect(document.activeElement).toBe(document.body);
    expect(fields()).toEqual([]);
  });

  it('are they also when the send is refused for it, before the options are read', async () => {
    const { s, lead } = withLead(undefined, HOUR);
    await show(s, lead);
    await write(box(), 'Half a sentence');
    await act(async () => box().focus());
    s.invalidNext(SEND, 'text', 'inbox_window_closed');
    const answer = s.holdNext(OPTIONS);
    const reads = s.count(OPTIONS);
    await press(button('Send'));
    expect(s.count(OPTIONS)).toBe(reads + 1);
    expect(textBox()).toBe(null);
    expect(alertOf()).toBe(
      'The customer wrote too long ago for a free message. Send an approved message.',
    );
    expect(wordsOf(reply())).toContain(CLOSED);
    expect(wordsOf(reply())).toContain(KEPT);
    expect(describedOf(search())).toEqual([CLOSED, alertOf()]);
    // The box had the focus and gave its place to the search.
    expect(document.activeElement).toBe(search());
    await act(async () => answer());
    await flush();
  });

  it('comes back with the typed text when the customer writes again', async () => {
    const { s, lead, chat } = withLead(undefined, HOUR);
    await show(s, lead);
    await write(box(), 'Half a sentence');
    s.closeWindow(chat);
    await press(button('Send'));
    expect(textBox()).toBe(null);
    await choose('order_late');
    await fill('Ada');
    await act(async () => search().focus());
    s.customerWrites(chat);
    await poll();
    expect(picker()).toBe(null);
    expect(box().value).toBe('Half a sentence');
    expect(document.activeElement).toBe(box());
    // And the template is there again when it closes again.
    s.closeWindow(chat);
    await press(button('Send'));
    expect(fields().map((f) => f.value)).toEqual(['Ada', '']);
  });

  it('keeps the chosen template and its values over leaving the lead', async () => {
    const { s, lead } = withLead();
    const other = s.addLead('Bo');
    await show(s, lead);
    await choose('order_late');
    await fill('Ada', 'A-7');
    await goTo(other);
    expect(picker()).toBe(null);
    await goTo(lead);
    expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
    expect(offered().map((o) => o.getAttribute('aria-current'))).toEqual(['true', null, null]);
    // Chosen once more, nothing of it is lost; another one starts empty.
    await choose('order_late');
    expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
    await choose('hello');
    expect(fields().map((f) => f.value)).toEqual(['']);
    // A slip in the list takes nothing away.
    await fill('Bo');
    await choose('order_late');
    expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
    // What was sent is not filled in again.
    await send();
    await choose('hello');
    expect(fields().map((f) => f.value)).toEqual(['Bo']);
    await choose('order_late');
    expect(fields().map((f) => f.value)).toEqual(['', '']);
  });

  it('is nothing of the kind for one who may not answer', async () => {
    const { s, lead } = withLead();
    await show(s, lead, { inbox_message: { create: { allow: false } } });
    expect(picker()).toBe(null);
    expect(wordsOf(reply())).toBe('You can read this but not answer. Ask an administrator.');
  });

  it('is one sentence where the options say that the member may not send', async () => {
    const { s, lead } = withLead();
    s.rights.send = false;
    await show(s, lead);
    expect(picker()).toBe(null);
    expect(wordsOf(reply())).toContain('This conversation can no longer be answered.');
  });
});

describe('the list', () => {
  it('has a search a finger can hit', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    expect(search().className).toContain('max-md:h-11');
  });

  it('is searched by name and says when nothing matches', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await write(search(), 'Order la');
    expect(offered().map(nameOf)).toEqual(['order_late']);
    expect(wordsOf(picker())).not.toContain('No message matches.');
    await write(search(), 'zzz');
    expect(offered()).toEqual([]);
    expect(wordsOf(picker()?.querySelector('[role="status"]'))).toBe('No message matches.');
    await write(search(), '');
    expect(offered()).toHaveLength(3);
  });

  it.each([
    [{}, [], 'There is no approved message that can be sent from here. Ask an administrator.'],
    [{ templatesUnbound: true }, [], 'Approved messages are not set up yet. Ask an administrator.'],
  ])('has a sentence of its own without any (%j)', async (over, templates, text) => {
    const { s, lead } = withLead(templates);
    answering(s, over);
    await show(s, lead);
    expect(wordsOf(picker())).toContain(text);
    expect(search()).toBe(null);
    expect(button('Send')).toBe(undefined);
  });

  it('says that only the first 200 are shown', async () => {
    const { s, lead } = withLead();
    answering(s, { templatesCut: true });
    await show(s, lead);
    expect(wordsOf(picker())).toContain('Only the first 200 messages are shown.');
  });

  it('says of a message without a body that only WhatsApp shows it', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('photo');
    expect(preview()).toBe('Only WhatsApp shows what this message says.');
    const answer = s.holdNext(SEND);
    await send();
    expect(sent(s)).toMatchObject([{ template: { name: 'photo', params: {} } }]);
    // Under way it is named.
    expect(wordsOf(attempts()[0])).toContain('photo');
    await act(async () => answer());
    await flush();
    expect(attempts()).toEqual([]);
  });
});

describe('sending', () => {
  it('shows the header, the footer and the buttons the customer gets around the text', async () => {
    const framed = template('framed', {
      header: 'Your shop',
      footer: 'Write STOP to end this',
      buttons: ['Yes', 'Call us'],
    });
    const { s, lead } = withLead([framed, HELLO]);
    await show(s, lead);
    await choose('framed');
    const frame = () => picker()?.querySelector('[data-slot="inbox-template-frame"]');
    // A word without an end does not make the page as wide as itself.
    expect(frame()?.className).toContain('wrap-anywhere');
    expect([...(frame()?.children ?? [])].map((p) => p.textContent)).toEqual([
      'Your shop',
      'This is framed.',
      'Write STOP to end this',
      'Buttons: Yes, Call us',
    ]);
    // Each text of the business has its own direction.
    expect([...(frame()?.children ?? [])].map((p) => p.getAttribute('dir'))).toEqual([
      'auto',
      'auto',
      'auto',
      null,
    ]);
    // They are words to read, nothing to press.
    expect(frame()?.querySelector('button, a')).toBe(null);
    // One without them shows its text alone.
    await choose('hello');
    expect(frame()?.children).toHaveLength(1);
  });

  it('sends positions as a list in number order, with the filled text as preview', async () => {
    const { s, lead, chat } = withLead();
    await show(s, lead);
    await choose('order_late');
    expect(labels()).toEqual(['Value for 1', 'Value for 2']);
    expect(preview()).toBe('Order {{2}} is late.\nWe are sorry, {{1}}.');
    // The text has its own direction, whatever the page's.
    expect(picker()?.querySelector('[data-slot="inbox-template-preview"]')).toHaveProperty(
      'dir',
      'auto',
    );
    await fill('Ada');
    expect(preview()).toBe('Order {{2}} is late.\nWe are sorry, Ada.');
    await fill(' Ada ', 'A-7');
    expect(preview()).toBe('Order A-7 is late.\nWe are sorry, Ada.');
    const answer = s.holdNext(SEND);
    await send();
    expect(sent(s)).toEqual([
      {
        leadId: lead,
        conversationId: chat,
        commandId: expect.any(String),
        template: { name: 'order_late', language: 'en_US', params: ['Ada', 'A-7'] },
      },
    ]);
    // The attempt shows the text, the form is gone and the search has the focus.
    expect(attempts()[0]?.querySelector('[data-slot="inbox-bubble"]')?.textContent).toBe(
      'Order A-7 is late.\nWe are sorry, Ada.',
    );
    expect(fields()).toEqual([]);
    expect(document.activeElement).toBe(search());
    await act(async () => answer());
    await flush();
    expect(attempts()).toEqual([]);
    expect(bodies()).toHaveLength(2);
    // The window is as closed as before.
    expect(picker()).not.toBe(null);
  });

  it('sends names as an object', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('hello');
    expect(labels()).toEqual(['Value for first_name']);
    await fill('Ada');
    await send();
    expect(sent(s)).toStrictEqual([
      {
        leadId: lead,
        conversationId: expect.any(String),
        commandId: expect.any(String),
        template: { name: 'hello', language: 'fr', params: { first_name: 'Ada' } },
      },
    ]);
  });

  it('sends nothing with a value that does not fit, and says why at the field', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('order_late');
    // Nothing is held against a field before "Send" asks for it.
    expect(fields().map(problemOf)).toEqual([null, null]);
    await send();
    expect(fields().map(problemOf)).toEqual(['Fill this in.', 'Fill this in.']);
    expect(document.activeElement).toBe(fields()[0]);
    await fill('Ada', 'two\nlines');
    expect(fields().map(problemOf)).toEqual([null, 'Use one line, without long runs of spaces.']);
    await send();
    expect(document.activeElement).toBe(fields()[1]);
    await fill('far     apart', 'x'.repeat(1025));
    expect(fields().map(problemOf)).toEqual([
      'Use one line, without long runs of spaces.',
      'Use at most 1,024 characters.',
    ]);
    // Nothing is cut off.
    expect(fields()[1]?.value).toHaveLength(1025);
    await send();
    await hit(fields()[0] as HTMLElement, 'Enter', { ctrlKey: true });
    expect(s.count(SEND)).toBe(0);
    await fill('Ada', 'x'.repeat(1024));
    await send();
    expect(s.count(SEND)).toBe(1);
  });

  it('goes to the conversation that is shown, with the messages of its own number', async () => {
    const { s, lead, chat } = withLead();
    const newer = s.addConversation(lead, 'whatsapp', { templates: [PHOTO] });
    s.addMessage(newer, { body: 'on another number', at: NOW - 24.5 * HOUR });
    const failed = ended(s, chat, 'inbox_window_closed');
    await show(s, lead);
    expect(offered().map(nameOf)).toEqual(['photo']);
    await press(button('Send again', itemOf(failed)));
    expect(offered().map(nameOf)).toEqual(['order_late', 'hello', 'photo']);
    await choose('hello');
    await fill('Ada');
    await send();
    expect(sent(s)).toMatchObject([{ conversationId: chat, template: { name: 'hello' } }]);
  });

  it('refused after the member went to another lead gives the values back to its own', async () => {
    const { s, lead } = withLead();
    const other = s.addLead('Bo');
    const theirs = s.addConversation(other, 'whatsapp', { templates: [LATE, HELLO] });
    s.addMessage(theirs, { at: NOW - 25 * HOUR });
    await show(s, lead);
    await choose('order_late');
    await fill('Ada', 'A-7');
    // No answer at first: the refusal comes with the repeat.
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.invalidNext(SEND, 'template', 'inbox_template_params');
    await send();
    await goTo(other);
    await tick(REPEATS_MS);
    await flush();
    expect(offered()).toHaveLength(2);
    expect([alertOf(), fields()]).toEqual(['', []]);
    await goTo(lead);
    expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
    expect(alertOf()).toBe('Some values are missing or do not fit. Check them and send again.');
    expect(sent(s).map((c) => c.leadId)).toEqual([lead, lead]);
  });

  it('sends once for a double press', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('hello');
    await fill('Ada');
    const answer = s.holdNext(SEND);
    const b = button('Send') as HTMLButtonElement;
    await act(async () => {
      b.click();
      b.click();
    });
    await act(async () => answer());
    await flush();
    expect(s.count(SEND)).toBe(1);
  });

  it('keeps a press without an answer, and "Try again" is the same message', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('order_late');
    await fill('Ada', 'A-7');
    s.loseNext(SEND);
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.refuseNext(SEND, 'TENANT_BUSY');
    await send(REPEATS_MS);
    expect(wordsOf(attempts()[0])).toContain('Not known whether this was sent');
    await press(button('Try again'));
    expect(attempts()).toEqual([]);
    expect(new Set(sent(s).map((c) => c.commandId)).size).toBe(1);
    expect(s.messagesOf(lead)).toHaveLength(2);
  });

  it('gives the values back when "Try again" is refused, with the search focused', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('order_late');
    await fill('Ada', 'A-7');
    loseAll(s);
    await send(REPEATS_MS);
    button('Try again')?.focus();
    s.invalidNext(SEND, 'template', 'inbox_template_params');
    await press(button('Try again'));
    expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
    expect(document.activeElement).toBe(search());
  });

  it.each([
    ['inbox_template_not_approved', 'This message is not approved. Choose another.'],
    ['inbox_template_params', 'Some values are missing or do not fit. Check them and send again.'],
    ['inbox_template_channel', 'Approved messages can be sent on WhatsApp only.'],
    ['inbox_template_unbound', 'Approved messages are not set up yet. Ask an administrator.'],
  ])(
    'refused with %s says so, reads the options again and keeps the values',
    async (code, text) => {
      const { s, lead } = withLead();
      await show(s, lead);
      await choose('order_late');
      await fill('Ada', 'A-7');
      s.invalidNext(SEND, 'template', code);
      const reads = s.count(OPTIONS);
      await send();
      expect(alertOf()).toBe(text);
      expect(s.count(OPTIONS)).toBe(reads + 1);
      expect(attempts()).toEqual([]);
      expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
      await send();
      expect(alertOf()).toBe('');
      expect(new Set(sent(s).map((c) => c.commandId)).size).toBe(2);
    },
  );

  it('refused after another one was chosen, its values are there when it is chosen again', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('order_late');
    await fill('Ada', 'A-7');
    // No answer at first: the refusal comes with the repeat.
    s.refuseNext(SEND, 'TENANT_BUSY');
    s.invalidNext(SEND, 'template', 'inbox_template_params');
    await send();
    await choose('hello');
    await fill('Grace');
    await tick(REPEATS_MS);
    await flush();
    // The choice made meanwhile stays.
    expect(attempts()).toEqual([]);
    expect(fields().map((f) => f.value)).toEqual(['Grace']);
    await choose('order_late');
    expect(fields().map((f) => f.value)).toEqual(['Ada', 'A-7']);
    await send();
    expect(sent(s).at(-1)).toMatchObject({
      template: { name: 'order_late', params: ['Ada', 'A-7'] },
    });
    // Once it went out nothing of it is left.
    await choose('order_late');
    expect(fields().map((f) => f.value)).toEqual(['', '']);
    await choose('hello');
    expect(fields().map((f) => f.value)).toEqual(['Grace']);
  });

  it('refused because the template is gone leaves the others to choose', async () => {
    const { s, lead, chat } = withLead();
    await show(s, lead);
    await choose('order_late');
    await fill('Ada', 'A-7');
    await act(async () => fields()[0]?.focus());
    const thread = s.conversation(chat)?.thread;
    if (thread) thread.templates = [HELLO];
    s.invalidNext(SEND, 'template', 'inbox_template_not_approved');
    await send();
    expect(offered().map(nameOf)).toEqual(['hello']);
    expect(fields()).toEqual([]);
    expect(wordsOf(picker())).toContain(CHOOSE);
    expect(document.activeElement).toBe(search());
  });
});

describe('the keyboard', () => {
  it('goes from the search to "Send" alone', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await act(async () => search().focus());
    await write(search(), 'o');
    await hit(search(), 'ArrowDown');
    await hit(search(), 'ArrowDown');
    await hit(search(), 'ArrowUp');
    expect(offered().map((o) => o.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(search().getAttribute('aria-activedescendant')).toBe(offered()[1]?.id);
    await hit(search(), 'Enter');
    expect(document.activeElement).toBe(fields()[0]);
    // A value is one line: Enter adds none and sends nothing.
    let wasTaken = false;
    await act(async () => {
      wasTaken = !key(fields()[0] as HTMLElement, 'Enter');
    });
    expect(wasTaken).toBe(true);
    await fill('Ada');
    expect(s.count(SEND)).toBe(0);
    // "Send" comes after the fields and is a button the keyboard reaches and presses.
    const b = button('Send') as HTMLButtonElement;
    expect((fields()[0] as Node).compareDocumentPosition(b) & 4).toBe(4);
    expect([b.type, b.tabIndex, b.disabled]).toEqual(['button', 0, false]);
    await hit(fields()[0] as HTMLElement, 'Enter', { metaKey: true });
    expect(sent(s)).toMatchObject([{ template: { name: 'hello' } }]);
    expect(document.activeElement).toBe(search());
  });

  it('scrolls the list to the highlighted one, and never the page', async () => {
    const page = vi.spyOn(Element.prototype, 'scrollIntoView');
    // A list of 100 px with rows of 40 px, as far as it is scrolled.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const list = this.closest('[role="listbox"]');
      const rows = [...(list?.querySelectorAll('[role="option"]') ?? [])];
      const at = rows.indexOf(this);
      const top = at < 0 ? 0 : at * 40 - (list?.scrollTop ?? 0);
      return new DOMRect(0, top, 300, at < 0 ? 100 : 40);
    });
    const { s, lead } = withLead();
    await show(s, lead);
    const list = picker()?.querySelector('[role="listbox"]') as HTMLElement;
    await act(async () => search().focus());
    await hit(search(), 'ArrowDown');
    expect(list.scrollTop).toBe(0);
    await hit(search(), 'ArrowDown');
    expect(list.scrollTop).toBe(20);
    await hit(search(), 'ArrowUp');
    await hit(search(), 'ArrowUp');
    expect(list.scrollTop).toBe(0);
    expect(page).not.toHaveBeenCalled();
  });

  it('is on "Send" after a template without values', async () => {
    const { s, lead } = withLead([PHOTO]);
    await show(s, lead);
    await act(async () => search().focus());
    await hit(search(), 'Enter');
    expect(document.activeElement).toBe(button('Send'));
    await send();
    expect(sent(s)).toStrictEqual([
      {
        leadId: lead,
        conversationId: expect.any(String),
        commandId: expect.any(String),
        template: { name: PHOTO.name, language: PHOTO.language, params: {} },
      },
    ]);
  });

  it.each([
    ['held down', { repeat: true }, 1000],
    ['pressed twice', {}, 100],
  ])('chooses and sends once when Enter is %s', async (_, init, ms) => {
    const { s, lead } = withLead([PHOTO]);
    await show(s, lead);
    // As a browser: Enter on a button presses it, also each time a held key repeats.
    const enter = async (over: KeyboardEventInit = {}) => {
      const at = document.activeElement as HTMLElement;
      await act(async () => {
        if (key(at, 'Enter', over) && at.tagName === 'BUTTON') at.click();
      });
      await tick(1);
      await flush();
    };
    await act(async () => search().focus());
    await enter();
    await tick(ms);
    await enter(init);
    expect(document.activeElement).toBe(button('Send'));
    expect(s.count(SEND)).toBe(0);
    await tick(1000);
    await enter();
    expect(s.count(SEND)).toBe(1);
    expect(document.activeElement).toBe(search());
    for (let n = 0; n < 4; n += 1) {
      await tick(ms);
      await enter(init);
    }
    expect(s.count(SEND)).toBe(1);
    expect(picker()?.querySelector('[aria-current]')).toBe(null);
    // A press of its own chooses again.
    await tick(1000);
    await enter();
    expect(document.activeElement).toBe(button('Send'));
  });

  it('leaves the end of a word to the input method', async () => {
    const { s, lead } = withLead();
    await show(s, lead);
    await choose('hello');
    await fill('Ada');
    const field = fields()[0] as HTMLElement;
    await hit(field, 'Enter', { metaKey: true, isComposing: true });
    // Safari: the word has ended, and the key that ended it follows.
    await hit(field, 'Enter', { metaKey: true, keyCode: 229 });
    expect(s.count(SEND)).toBe(0);
    await hit(field, 'Enter', { metaKey: true });
    expect(s.count(SEND)).toBe(1);
  });
});

describe('"Send again"', () => {
  it('of a message the window closed on leads to the approved messages of its conversation', async () => {
    const { s, lead, chat } = withLead();
    const mail = s.addConversation(lead, 'email');
    s.addMessage(mail, { body: 'on email', at: NOW - HOUR });
    const failed = ended(s, chat, 'inbox_window_closed');
    await show(s, lead);
    expect(chosen()).toBe('Email');
    expect(textBox()).not.toBe(null);
    await write(box(), 'Half a sentence');
    await press(button('Send again', itemOf(failed)));
    expect(chosen()).toBe('WhatsApp');
    expect(textBox()).toBe(null);
    expect(document.activeElement).toBe(search());
    expect(wordsOf(reply())).toContain(KEPT);
    expect(s.count(RETRY)).toBe(0);
    expect(mounted?.events.map((e) => e.payload)).toEqual([
      { id: mail, channelKind: 'email' },
      { id: chat, channelKind: 'whatsapp' },
    ]);
    // Pressed again, when the conversation is chosen already.
    await act(async () => log().focus());
    await press(button('Send again', itemOf(failed)));
    expect(document.activeElement).toBe(search());
  });

  it('stands in the text box when the window of that conversation is open again', async () => {
    const { s, lead, chat } = withLead(undefined, HOUR);
    const failed = ended(s, chat, 'inbox_window_closed');
    await show(s, lead);
    await press(button('Send again', itemOf(failed)));
    expect(s.count(RETRY)).toBe(0);
    expect(document.activeElement).toBe(box());
  });

  it('leads there too once a retry was refused for the window', async () => {
    const { s, lead, chat } = withLead();
    const failed = ended(s, chat, 'send_failed');
    // With another conversation chosen, nothing tells before that the window is closed.
    s.addMessage(s.addConversation(lead, 'email'), { body: 'on email', at: NOW - HOUR });
    await show(s, lead);
    s.invalidNext(RETRY, 'messageId', 'inbox_window_closed');
    await press(button('Send again', itemOf(failed)));
    expect(s.count(RETRY)).toBe(1);
    await press(button('Send again', itemOf(failed)));
    expect(s.count(RETRY)).toBe(1);
    expect(document.activeElement).toBe(search());
  });

  it('leads there at once where the window is known to be closed, but for an approved message', async () => {
    const { s, lead, chat } = withLead();
    const failed = ended(s, chat, 'send_failed');
    const approved = s.addMessage(chat, {
      ...{ direction: 'out', author: 'member', at: NOW, template: HELLO },
    });
    s.setDelivery(approved, 'failed', 'send_failed');
    await show(s, lead);
    await press(button('Send again', itemOf(failed)));
    expect(s.count(RETRY)).toBe(0);
    expect(document.activeElement).toBe(search());
    await press(button('Send again', itemOf(approved)));
    expect(s.count(RETRY)).toBe(1);
  });
});

it('stands the same in a language of the other direction', async () => {
  const { s, lead } = withLead();
  await act(async () => void (await i18n.changeLanguage('ar-XB')));
  try {
    await show(s, lead);
    const t = i18n.getFixedT('ar-XB', 'inbox');
    await choose('order_late');
    expect(wordsOf(picker())).toContain(wordsOf({ textContent: t('templates.title') } as Element));
    expect(search().getAttribute('placeholder')).toBe(t('templates.search'));
    expect(button(t('templates.send'))).toBeDefined();
    await tick(1);
  } finally {
    await act(async () => void (await i18n.changeLanguage('en')));
  }
});

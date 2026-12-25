// The rules of the reply without React (TUI17, QU17.9 to QU17.11).
import { describe, expect, it } from 'vitest';
import {
  answerChoices,
  customerWritesFirst,
  firstChoice,
  isNewSince,
  windowView,
} from '../../src/blocks/inboxConversation/reply-model.ts';
import type { KeyedType } from '../../src/inbox/keyed-type.ts';
import type { InboxConversationItem } from '../../src/inbox.ts';

/** A type whose field ids are the keys, but for those that are hidden. */
const typeOf = (...hidden: string[]) =>
  ({ field: (key: string) => (hidden.includes(key) ? undefined : key) }) as KeyedType;
const conversation = (id: string, values: Record<string, string> = {}) =>
  ({ row: { id, values }, channelKind: null, state: null }) as unknown as InboxConversationItem;
const kindsOf = (kinds: Record<string, string>) => new Map(Object.entries(kinds));

describe('firstChoice', () => {
  const inbound = (conversationId: string) => ({ conversationId, messageId: 'm' });
  const two = [conversation('a'), conversation('b')];

  it('is the conversation of the newest incoming message', () => {
    expect(firstChoice(inbound('b'), two, kindsOf({ a: 'email', b: 'whatsapp' }))).toBe('b');
  });
  it('is none without such a message, or when its conversation is not there', () => {
    expect(firstChoice(null, two, kindsOf({ a: 'email' }))).toBe(null);
    expect(firstChoice(inbound('c'), two, kindsOf({ a: 'email' }))).toBe(null);
  });
  it('is a website chat only when there is no other, and never another in its place', () => {
    const kinds = kindsOf({ a: 'email', b: 'widget' });
    expect(firstChoice(inbound('b'), two, kinds)).toBe(null);
    expect(firstChoice(inbound('b'), [conversation('b')], kinds)).toBe('b');
  });
});

describe('answerChoices', () => {
  const mail = (id: string, email: string, subject: string, at = '') =>
    conversation(id, { customer_email: email, subject, last_message_at: at });
  const details = (items: InboxConversationItem[], type = typeOf()) =>
    answerChoices(items, new Map(items.map((c) => [c.row.id, 'email'])), type).map((c) =>
      [c.detail, c.at].filter(Boolean).join(' @ '),
    );

  it('names the channel alone where it has one conversation', () => {
    const items = [mail('a', 'ada@x.example', 'Offer'), conversation('b', { subject: 'Chat' })];
    expect(answerChoices(items, kindsOf({ a: 'email', b: 'whatsapp' }), typeOf())).toEqual([
      { id: 'a', kind: 'email', detail: '', at: '' },
      { id: 'b', kind: 'whatsapp', detail: '', at: '' },
    ]);
  });
  it('tells several apart by the address, else by the subject, else by both', () => {
    expect(details([mail('a', 'a@x.example', 'Offer'), mail('b', 'b@x.example', 'Offer')])).toEqual(
      ['a@x.example', 'b@x.example'],
    );
    expect(details([mail('a', 'a@x.example', 'Offer'), mail('b', 'a@x.example', 'Bill')])).toEqual([
      'Offer',
      'Bill',
    ]);
    expect(
      details([
        mail('a', 'a@x.example', 'Offer'),
        mail('b', 'a@x.example', 'Bill'),
        mail('c', 'b@x.example', 'Bill'),
      ]),
    ).toEqual(['a@x.example, Offer', 'a@x.example, Bill', 'b@x.example, Bill']);
  });
  it('takes the phone number where there is no e-mail address', () => {
    const items = ['+31 6 1', '+31 6 2'].map((phone, k) =>
      conversation(String(k), { customer_phone: phone, subject: 'Chat' }),
    );
    expect(details(items)).toEqual(['+31 6 1', '+31 6 2']);
  });
  it('adds the time of the last message to those that are the same in all of these', () => {
    const items = [
      mail('a', 'a@x.example', 'Offer', '2026-12-23T09:00:00.000000Z'),
      mail('b', 'a@x.example', 'Offer', '2026-12-22T09:00:00.000000Z'),
    ];
    expect(details(items)).toEqual([
      'a@x.example, Offer @ 2026-12-23T09:00:00.000Z',
      'a@x.example, Offer @ 2026-12-22T09:00:00.000Z',
    ]);
    // A member who may see none of it still has the time.
    expect(details(items, typeOf('customer_email', 'customer_phone', 'subject'))).toEqual([
      '2026-12-23T09:00:00.000Z',
      '2026-12-22T09:00:00.000Z',
    ]);
  });
  it('gives the details of one whose channel nothing tells', () => {
    expect(answerChoices([mail('a', '', 'Offer')], new Map(), typeOf())).toEqual([
      { id: 'a', kind: null, detail: 'Offer', at: '' },
    ]);
  });
});

describe('windowView', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  const open = (minutes: number) => ({
    state: 'open' as const,
    closesAt: new Date(now + minutes * 60_000).toISOString(),
  });

  it('says when an open one closes within the hour, and when to look again', () => {
    const at = (minutes: number) => now + minutes * 60_000;
    expect(windowView(open(90), now)).toEqual({ closed: false, closesSoon: null, lookAt: at(30) });
    expect(windowView(open(60), now)).toEqual({
      closed: false,
      closesSoon: at(60),
      lookAt: at(60),
    });
    expect(windowView(open(5), now)).toEqual({ closed: false, closesSoon: at(5), lookAt: at(5) });
  });
  it('leaves it to the server when it is closed', () => {
    const quiet = { closesSoon: null, lookAt: null };
    expect(windowView(open(0), now)).toEqual({ closed: false, ...quiet });
    expect(windowView({ state: 'closed', closesAt: null }, now)).toEqual({
      closed: true,
      ...quiet,
    });
    expect(windowView({ state: 'none', closesAt: null }, now)).toEqual({ closed: false, ...quiet });
    expect(windowView(undefined, now)).toEqual({ closed: false, ...quiet });
  });
  it('knows the channels where only the customer opens it', () => {
    const kinds = ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test', 'fax', null];
    expect(kinds.filter(customerWritesFirst)).toEqual(['messenger', 'instagram', 'widget']);
  });
});

describe('isNewSince', () => {
  it('is a message below those of before', () => {
    expect(isNewSince(['a', 'b'], ['a', 'b', 'c'], 'c')).toBe(true);
    expect(isNewSince(['a', 'b'], ['a', 'b', 'c'], 'b')).toBe(false);
  });
  it('is none that an older page brought', () => {
    expect(isNewSince(['c'], ['a', 'b', 'c'], 'a')).toBe(false);
  });
  it('is every message where there was none, or where none of before is left', () => {
    expect(isNewSince([], ['a'], 'a')).toBe(true);
    expect(isNewSince(['a'], ['x', 'y'], 'x')).toBe(true);
  });
  it('is true when one of several is new', () => {
    expect(isNewSince(['b'], ['a', 'b', 'c'], 'a', 'c')).toBe(true);
    expect(isNewSince(['b'], ['a', 'b', 'c'], 'a', 'b')).toBe(false);
    expect(isNewSince(['b'], ['a', 'b', 'c'])).toBe(false);
  });
});

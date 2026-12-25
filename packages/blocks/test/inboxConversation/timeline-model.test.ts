// What the timeline reads of a message, the days between messages, and what counts as new.
import type { ResolvedRecordType } from '@erp/config';
import type { Values } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import type {
  InboxAttempt,
  InboxConversationItem,
  InboxDeliveryState,
  InboxMessageItem,
  InboxRefusal,
} from '../../src';
import { firstBelow } from '../../src/blocks/inboxConversation/scroll.ts';
import {
  attemptRows,
  type ConversationFields,
  channelsOf,
  conversationFields,
  hasNew,
  instantOf,
  messageView,
  refusedState,
  sameMessage,
  timelineRows,
  type WithSender,
} from '../../src/blocks/inboxConversation/timeline-model.ts';

const MESSAGE = [
  ...['body', 'conversation', 'direction', 'sent_at'],
  ...['author', 'author_user', 'email_subject', 'attachments', 'kind'],
];
const CONVERSATION = ['lead', 'channel', 'status'];

const typeOf = (key: string, fields: readonly string[]) =>
  ({ id: `t:${key}`, key, fields: fields.map((f) => ({ id: `f:${f}`, key: f })) }) as unknown;
const typesOf = (message = MESSAGE, conversation = CONVERSATION) =>
  [
    typeOf('inbox_message', message),
    typeOf('inbox_conversation', conversation),
    typeOf('lead', []),
  ] as ResolvedRecordType[];
const fields = conversationFields(typesOf()) as ConversationFields;

const state = (over: Partial<InboxDeliveryState> = {}): InboxDeliveryState => ({
  direction: 'in',
  state: 'stored',
  errorCode: null,
  sentAt: null,
  deliveredAt: null,
  readAt: null,
  failedAt: null,
  ...over,
});
const row = (id: string, values: Record<string, unknown>) =>
  ({
    id,
    version: 1,
    values: Object.fromEntries(Object.entries(values).map(([k, v]) => [`f:${k}`, v])) as Values,
  }) as InboxMessageItem['row'];
const item = (
  values: Record<string, unknown> = {},
  over: Partial<WithSender> = {},
): InboxMessageItem => ({
  row: row('m1', { direction: 'in', sent_at: '2026-12-23T09:00:00.000000Z', ...values }),
  conversationId: 'c1',
  channel: 'email',
  deliveryState: state(),
  ...over,
});
const view = (i: InboxMessageItem, channel: string | null = i.channel) =>
  messageView(i, fields.message, channel);

describe('the fields', () => {
  it('are there with every needed one, whatever else is hidden', () => {
    expect(conversationFields(typesOf(['body', 'conversation', 'direction', 'sent_at']))).not.toBe(
      null,
    );
  });

  it.each(['body', 'conversation', 'direction', 'sent_at'])('need %s of a message', (key) => {
    expect(conversationFields(typesOf(MESSAGE.filter((f) => f !== key)))).toBe(null);
  });

  it.each(CONVERSATION)('need %s of a conversation', (key) => {
    expect(
      conversationFields(
        typesOf(
          MESSAGE,
          CONVERSATION.filter((f) => f !== key),
        ),
      ),
    ).toBe(null);
  });

  it.each([0, 1, 2])('need all three types (without type %i)', (gone) => {
    expect(conversationFields(typesOf().filter((_, k) => k !== gone))).toBe(null);
  });
});

describe('a message', () => {
  it('that came in is the customer’s, also when the author is hidden', () => {
    expect(view(item({ body: 'Hi', email_subject: 'Offer' }))).toMatchObject({
      side: 'in',
      author: 'customer',
      body: 'Hi',
      subject: 'Offer',
      delivery: null,
      draft: false,
    });
  });

  it('that went out has its author, or none it does not know', () => {
    const out = { deliveryState: state({ direction: 'out', state: 'sent' }) };
    for (const author of ['member', 'ai', 'system']) {
      expect(view(item({ author }, out))).toMatchObject({ side: 'out', author, delivery: 'sent' });
    }
    expect(view(item({ author: 'robot' }, out)).author).toBe(null);
    expect(view(item({}, out)).author).toBe(null);
  });

  it('without a delivery state takes its side from the record', () => {
    expect(view(item({ direction: 'out' }, { deliveryState: null }))).toMatchObject({
      side: 'out',
      delivery: null,
    });
  });

  it('is a draft only while it waits', () => {
    const draft = (s: string) =>
      view(item({ author: 'ai' }, { deliveryState: state({ direction: 'out', state: s }) })).draft;
    expect(draft('draft')).toBe(true);
    expect(draft('queued')).toBe(false);
  });

  it('has files when the field is not empty', () => {
    expect(view(item({ attachments: ['a'] })).fileIds).toEqual(['a']);
    expect(view(item({ attachments: [] })).fileIds).toEqual([]);
    expect(view(item()).fileIds).toEqual([]);
  });

  it('has no text when nothing of it can be seen', () => {
    for (const body of ['', '  \n\t ', '\u200b\u202e\ufeff', '\u00a0\u2800\u3164']) {
      expect(view(item({ body, email_subject: body })), JSON.stringify(body)).toMatchObject({
        body: '',
        subject: '',
      });
    }
    // What can be seen stays as it was typed.
    for (const body of ['  .', '\u202eabc\n', '👍🏽', '❤️', 'שלום', '0']) {
      expect(view(item({ body })).body).toBe(body);
    }
  });

  it('is marked only when an e-mail of the customer says exactly false', () => {
    const marked = (over: Partial<WithSender>) => view(item({}, over)).senderNotConfirmed;
    expect(marked({ senderProven: false })).toBe(true);
    expect(marked({ senderProven: null })).toBe(false);
    expect(marked({ senderProven: true })).toBe(false);
    expect(marked({})).toBe(false);
    expect(marked({ senderProven: false, channel: 'whatsapp' })).toBe(false);
    const out = state({ direction: 'out', state: 'sent' });
    expect(marked({ senderProven: false, deliveryState: out })).toBe(false);
  });
});

it('timelineRows: of the same time, the one that came first stands first', () => {
  const sent = (id: string, second: number) =>
    item({}, { row: row(id, { sent_at: `2026-12-23T09:00:0${second}.000000Z` }) });
  // As the server's pages have them, turned round: equal times by the larger id.
  const messages = [sent('a', 1), sent('d', 2), sent('c', 2), sent('b', 2), sent('0', 3)];
  const rows = timelineRows(messages, fields.message, 'UTC');
  expect(rows.map((r) => r.day ?? r.item.row.id)).toEqual(['2026-12-23', 'a', 'b', 'c', 'd', '0']);
});

it('attemptRows: a press on a later day than the last message has a day of its own', () => {
  const press = (commandId: string, at: string) => ({ commandId, at }) as InboxAttempt;
  const at = (hour: string) => `2026-12-${hour}:00:00.000Z`;
  const shown = (attempts: InboxAttempt[], messages: InboxMessageItem[], zone = 'UTC') =>
    attemptRows(attempts, timelineRows(messages, fields.message, zone), zone).map(
      (r) => r.day ?? r.attempt.commandId,
    );
  // The message is of 23 December, 09:00 UTC.
  expect(shown([press('p', at('23T10'))], [item()])).toEqual(['p']);
  expect(shown([press('p', at('24T10')), press('q', at('24T11'))], [item()])).toEqual([
    ...['2026-12-24', 'p', 'q'],
  ]);
  // It is the day of the zone that counts, and an older press gets no day below a newer one.
  expect(shown([press('p', at('23T23'))], [item()], 'Asia/Tokyo')).toEqual(['2026-12-24', 'p']);
  expect(shown([press('p', at('22T10'))], [item()])).toEqual(['p']);
  expect(shown([press('p', at('23T10'))], [])).toEqual(['2026-12-23', 'p']);
});

describe('sameMessage', () => {
  it('is true for a copy and false when anything drawn differs', () => {
    const one = item({ body: 'Hi' });
    expect(sameMessage(one, structuredClone(one))).toBe(true);
    const out = { ...one, deliveryState: state({ direction: 'out', state: 'sent' }) };
    expect(sameMessage(one, { ...one, row: { ...one.row, version: 2 } })).toBe(false);
    expect(sameMessage(one, { ...one, channel: null })).toBe(false);
    expect(sameMessage(one, { ...one, senderProven: false } as WithSender)).toBe(false);
    expect(sameMessage(one, out)).toBe(false);
    for (const change of [{ state: 'read' }, { errorCode: 'empty' }]) {
      const next = { ...out, deliveryState: { ...out.deliveryState, ...change } };
      expect(sameMessage(out, next)).toBe(false);
    }
  });
});

it('a value that is no instant gives an empty time and no day', () => {
  for (const sent_at of ['soon', '', undefined, null, 5]) {
    const bad = item({ sent_at });
    expect(view(bad).sentAt, String(sent_at)).toBe('');
    expect(timelineRows([bad], fields.message, 'UTC')).toEqual([{ item: bad }]);
  }
  expect(view(item({ sent_at: '2026-12-21T12:00:00.123456Z' })).sentAt).toBe(
    '2026-12-21T12:00:00.123Z',
  );
});

it('instantOf: the store’s six decimals become three; what is no instant is empty', () => {
  expect(instantOf('2026-12-21T12:00:00.123456Z')).toBe('2026-12-21T12:00:00.123Z');
  expect(instantOf('2026-12-21T12:00:00Z')).toBe('2026-12-21T12:00:00.000Z');
  expect([instantOf('soon'), instantOf(undefined), instantOf(null)]).toEqual(['', '', '']);
});

describe('the days', () => {
  it('stand before the first message of each, in the zone', () => {
    const at = (id: string, sent_at: string): InboxMessageItem => ({
      ...item(),
      row: row(id, { sent_at }),
    });
    const messages = [
      at('a', '2026-12-21T12:00:00.000000Z'),
      at('b', '2026-12-21T22:30:00.000000Z'),
      at('c', '2026-12-21T23:30:00.000000Z'),
    ];
    const rows = (zone: string) =>
      timelineRows(messages, fields.message, zone).map((r) => r.day ?? r.item.row.id);
    expect(rows('UTC')).toEqual(['2026-12-21', 'a', 'b', 'c']);
    expect(rows('Europe/Berlin')).toEqual(['2026-12-21', 'a', 'b', '2026-12-22', 'c']);
    expect(timelineRows([], fields.message)).toEqual([]);
  });
});

describe('hasNew', () => {
  it.each([
    [['a', 'b'], ['a', 'b', 'c'], true],
    [['a', 'c'], ['a', 'b', 'c'], true],
    [['a', 'b'], ['a', 'b'], false],
    [['b', 'c'], ['a', 'b', 'c'], false],
    [['b', 'c'], ['a', 'b', 'c', 'd'], true],
    [['a', 'b'], ['b'], false],
    // The list started again below everything that was shown.
    [['a', 'b'], ['x', 'y'], true],
    [[], ['a'], false],
    [['a'], [], false],
  ])('from %j to %j: %s', (before, now, expected) => {
    expect(hasNew(before, now)).toBe(expected);
  });
});

it('channelsOf: the thread’s channel, else the one the record names', () => {
  const conversation = (id: string, channelKind: 'email' | null, channel?: string) =>
    ({ row: row(id, { channel }), channelKind, state: null }) as InboxConversationItem;
  const kinds = channelsOf(
    [conversation('a', 'email', 'x'), conversation('b', null, 'fax'), conversation('c', null)],
    fields.conversation,
  );
  expect([...kinds]).toEqual([
    ['a', 'email'],
    ['b', 'fax'],
  ]);
});

it('refusedState: by the code, then by the refusal', () => {
  const error = (code: string, refusal = code) => ({ code, refusal }) as InboxRefusal;
  expect(refusedState(error('NOT_FOUND'))).toBe('notFound');
  expect(refusedState(error('FORBIDDEN'))).toBe('noRight');
  expect(refusedState(error('VALIDATION', 'inbox_not_bound'))).toBe('notSetUp');
  expect(refusedState(error('VALIDATION', 'inbox_binding_stale'))).toBe('notSetUp');
  expect(refusedState(error('INTERNAL_SERVER_ERROR'))).toBe('error');
  expect(refusedState(null)).toBe('error');
});

it('firstBelow: the first row that ends below the line', () => {
  const ends = [10, 20, 30, 40];
  const at = (y: number, count = 4) => firstBelow(count, (i) => ends[i] as number, y);
  expect([0, 9, 10, 25, 39, 40].map((y) => at(y))).toEqual([0, 0, 1, 2, 3, -1]);
  expect(at(0, 0)).toBe(-1);
});

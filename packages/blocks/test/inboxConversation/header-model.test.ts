// What the header shows of a lead and a conversation: hidden fields are absent, never an error.
import type { ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  conversationView,
  fieldOf,
  headerTypes,
  initials,
  leadView,
} from '../../src/blocks/inboxConversation/header-model.ts';
import type { InboxConversationItem } from '../../src/inbox.ts';

/** A type whose field ids are `<type>.<key>`. */
const type = (key: string, fields: string[]) =>
  ({
    id: key,
    key,
    fields: fields.map((f) => ({ id: `${key}.${f}`, key: f, readonly: f === 'assignee' })),
  }) as unknown as ResolvedRecordType;

const row = (typeKey: string, values: Record<string, unknown>) =>
  ({
    values: Object.fromEntries(Object.entries(values).map(([k, v]) => [`${typeKey}.${k}`, v])),
  }) as unknown as RecordRow;

const ALL = headerTypes([
  type('lead', ['name', 'email', 'phone', 'assignee']),
  type('inbox_conversation', ['status', 'assignee', 'subject', 'customer_email', 'customer_phone']),
]);

describe('leadView', () => {
  it('reads name, e-mail, phone and the assignee by their keys', () => {
    const lead = row('lead', {
      name: ' Ada Lovelace ',
      email: 'ada@example.test',
      phone: '+31 6 1234 5678',
      assignee: 'u2',
    });
    expect(leadView(lead, ALL.lead)).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.test',
      phone: '+31 6 1234 5678',
      assignee: 'u2',
    });
  });

  it('gives empty texts and nobody for a lead that has none of them', () => {
    expect(leadView(row('lead', {}), ALL.lead)).toEqual({
      name: '',
      email: '',
      phone: '',
      assignee: null,
    });
  });

  it('leaves out what the member may not see, also when the row still has it', () => {
    const lead = row('lead', { name: 'Ada', email: 'a@b.test', phone: '1' });
    const types = headerTypes([type('lead', ['email'])]);
    expect(leadView(lead, types.lead)).toEqual({
      name: null,
      email: 'a@b.test',
      phone: '',
      assignee: null,
    });
    expect(fieldOf(types.lead, 'assignee')).toBeUndefined();
    expect(fieldOf(types.conversation, 'status')).toBeUndefined();
    expect(fieldOf(ALL.lead, 'assignee')?.readonly).toBe(true);
  });
});

describe('initials', () => {
  it('takes the first letters of the first and the last word', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  grace   brewster  hopper ')).toBe('GH');
    expect(initials('ada')).toBe('A');
    expect(initials('')).toBe('');
  });

  it('takes letters, not the marks around a word', () => {
    expect(initials('Ada (Sales)')).toBe('AS');
    expect(initials('"Bob" Smith -')).toBe('BS');
    expect(initials('مريم (المبيعات)!')).toBe('ما');
    expect(initials('+31 6 1234')).toBe('31');
    // Nothing but a picture: that.
    expect(initials('🌸')).toBe('🌸');
  });

  it('keeps a character outside the basic plane whole', () => {
    expect(initials('𝔸da')).toBe('𝔸');
  });
});

describe('conversationView', () => {
  const item = (values: Record<string, unknown>) =>
    ({ row: row('inbox_conversation', values) }) as InboxConversationItem;

  it('knows the three states and nothing else', () => {
    for (const status of ['open', 'pending', 'closed']) {
      expect(conversationView(item({ status }), ALL.conversation).status).toBe(status);
    }
    expect(conversationView(item({ status: 'snoozed' }), ALL.conversation).status).toBe(null);
  });

  it("names the customer's address, else the number, else the subject", () => {
    const detail = (values: Record<string, unknown>) =>
      conversationView(item(values), ALL.conversation).detail;
    const all = { customer_email: 'a@b.test', customer_phone: '+31', subject: 'Order' };
    expect(detail(all)).toBe('a@b.test');
    expect(detail({ customer_phone: '+31', subject: 'Order' })).toBe('+31');
    expect(detail({ subject: 'Order' })).toBe('Order');
    expect(detail({})).toBe('');
  });

  it('has an assignee of its own only when it has one', () => {
    expect(conversationView(item({}), ALL.conversation).assignee).toBe(null);
    expect(conversationView(item({ assignee: 'u1' }), ALL.conversation).assignee).toBe('u1');
  });
});

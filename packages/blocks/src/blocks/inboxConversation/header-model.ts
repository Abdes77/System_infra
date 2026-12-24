// What the header of `inboxConversation` shows of the lead and of its conversations, without React.
// A field the member may not see is not in the record types, so it is absent here, never an error.
import type { ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { type KeyedType, keyedType } from '../../inbox/keyed-type.ts';
import type { InboxConversationItem, InboxConversationStatus } from '../../inbox.ts';

export interface HeaderTypes {
  lead: KeyedType | null;
  conversation: KeyedType | null;
}

export function headerTypes(recordTypes: readonly ResolvedRecordType[]): HeaderTypes {
  return {
    lead: keyedType(recordTypes, 'lead', [], ['name', 'email', 'phone', 'assignee']),
    conversation: keyedType(
      recordTypes,
      'inbox_conversation',
      [],
      ['status', 'assignee', 'subject', 'customer_email', 'customer_phone'],
    ),
  };
}

/** A field of a type as this member gets it; undefined when it is hidden. */
export function fieldOf(type: KeyedType | null, key: string) {
  const id = type?.field(key);
  return id === undefined ? undefined : type?.type.fields.find((f) => f.id === id);
}

function textOf(row: RecordRow, type: KeyedType | null, key: string): string {
  const value = row.values[type?.field(key) ?? ''];
  return typeof value === 'string' ? value.trim() : '';
}

export interface LeadView {
  /** Null: the member may not see names. Empty: the lead has none. */
  name: string | null;
  email: string;
  phone: string;
  assignee: string | null;
}

export function leadView(row: RecordRow, lead: KeyedType | null): LeadView {
  return {
    name: lead?.field('name') === undefined ? null : textOf(row, lead, 'name'),
    email: textOf(row, lead, 'email'),
    phone: textOf(row, lead, 'phone'),
    assignee: textOf(row, lead, 'assignee') || null,
  };
}

/** The first letter of the first and of the last word, in capitals: "Ada (Sales)" is "AS". */
export function initials(name: string): string {
  // The first letter or digit of each word; a word of marks alone has none.
  const letters = name.split(/\s+/u).flatMap((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? []);
  const last = letters.length > 1 ? letters.at(-1) : undefined;
  return `${letters[0] ?? Array.from(name.trim())[0] ?? ''}${last ?? ''}`.toLocaleUpperCase();
}

const STATES: readonly InboxConversationStatus[] = ['open', 'pending', 'closed'];
export const CONVERSATION_STATES = STATES;

export interface ConversationView {
  /** Null: none, or one this version does not know. */
  status: InboxConversationStatus | null;
  /** The conversation's own assignee, which is not the lead's. */
  assignee: string | null;
  /** The customer's address, else the subject. */
  detail: string;
}

export function conversationView(
  { row }: InboxConversationItem,
  conversation: KeyedType | null,
): ConversationView {
  const text = (key: string) => textOf(row, conversation, key);
  const status = text('status');
  return {
    status: STATES.find((s) => s === status) ?? null,
    assignee: text('assignee') || null,
    detail: text('customer_email') || text('customer_phone') || text('subject'),
  };
}

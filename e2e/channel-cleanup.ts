// What the browser tests of the channels and the website chat (TUI18S21) write into acme's inbox is
// taken out again through the API: the lead, the conversation and the messages of each customer,
// found by the words the customer wrote (`unique()`), never by a count or a place in a list.
// Every call here goes out from Node: a test that ran out of time has lost its page.
import { expect } from '@playwright/test';
import { api, tenantHost } from './helpers';

// biome-ignore lint/suspicious/noExplicitAny: the shape of an answer depends on the procedure
type Any = any;
/** Calls a procedure as acme's administrator; anything but 200 is an error. */
export type Ask = (procedure: string, input?: unknown) => Promise<Any>;

type Row = { id: string; version: number; values: Record<string, unknown> };
type Type = { id: string; key: string; fields: { id: string; key: string }[] };

/** The calls of the administrator whose session `state` holds (`adminState` of inbox-session.ts). */
export function askWith(state: { cookies: { name: string; value: string }[] }): Ask {
  const cookie = state.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
  return async (procedure, input = {}) => {
    const res = await api(tenantHost('acme'), `/api/rpc/${procedure.replaceAll('.', '/')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ json: input }),
    });
    if (res.status !== 200) throw new Error(`${procedure} answered ${res.status}`);
    return ((await res.json()) as { json?: unknown }).json;
  };
}

/** The worker brings a message into the inbox; just started, it has older work first. */
export const WORKER_MS = 60_000;

/** The inbox is bound by the seed; where it is not, it is bound here. */
export async function boundInbox(ask: Ask): Promise<void> {
  if (!(await ask('inbox.settings.get')).bound) await ask('inbox.settings.bind');
}

/** Runs each of `removals`, also when another could not be done, and then says which could not. */
export async function removeAll(removals: readonly (() => Promise<unknown>)[]): Promise<void> {
  const failed: unknown[] = [];
  for (const removal of removals) {
    await removal().catch((error: unknown) => failed.push(error));
  }
  if (failed.length > 0) throw new AggregateError(failed, `not everything was removed: ${failed}`);
}

/** Removes the channels with one of these names; one that is still listed is an error. */
export async function removeChannels(ask: Ask, names: readonly string[]): Promise<void> {
  const { items } = await ask('inbox.channels.list');
  for (const { id, name, version } of items as { id: string; name: string; version: number }[]) {
    if (names.includes(name)) await ask('inbox.channels.remove', { id, expectedVersion: version });
  }
  const left = (await ask('inbox.channels.list')).items as { name: string }[];
  expect(left.filter(({ name }) => names.includes(name))).toEqual([]);
}

/** Archives the facts with one of these titles: the API removes none. No list and no search has them. */
export async function archiveFacts(ask: Ask, titles: readonly string[]): Promise<void> {
  const { items } = await ask('knowledge.items.list');
  for (const { id, title, version } of items as { id: string; title: string; version: number }[]) {
    if (!titles.includes(title)) continue;
    await ask('knowledge.items.archive', { id, expectedVersion: version, archived: true });
  }
  const left = (await ask('knowledge.items.list')).items as { title: string }[];
  expect(left.filter(({ title }) => titles.includes(title))).toEqual([]);
}

/**
 * Removes everything of the customers who wrote one of `texts`. Each text was sent to the server, so
 * it is waited for: a message that arrives after its lead was removed would stay.
 */
export async function removeCustomers(ask: Ask, texts: readonly string[]): Promise<void> {
  const types = (await ask('config.resolved')).config.recordTypes as Type[];
  const type = (key: string): Type => {
    const found = types.find((t) => t.key === key);
    if (!found) throw new Error(`acme has no type "${key}"`);
    return found;
  };
  const field = (key: string, name: string): string => {
    const found = type(key).fields.find((f) => f.key === name);
    if (!found) throw new Error(`acme has no field "${key}.${name}"`);
    return found.id;
  };
  const rows = async (key: string, name: string, op: 'eq' | 'contains', value: string) => {
    const root = { op, left: { field: field(key, name) }, right: { value } };
    const filter = { v: 1, root };
    const { rows } = await ask('records.list', { typeId: type(key).id, filter, limit: 200 });
    return rows as Row[];
  };
  const remove = (key: string, { id, version }: Row) =>
    ask('records.remove', { typeId: type(key).id, id, expectedVersion: version });

  /** The conversation that holds `text`. */
  const conversationWith = async (text: string): Promise<string> => {
    let conversation = '';
    await expect
      .poll(
        async () => {
          const [message] = await rows('inbox_message', 'body', 'contains', text);
          conversation = String(message?.values[field('inbox_message', 'conversation')] ?? '');
          return conversation;
        },
        { message: `"${text}" is not in the inbox`, timeout: WORKER_MS, intervals: [100] },
      )
      .not.toBe('');
    return conversation;
  };

  // All are looked up before the first goes: a customer may have written more than one of them.
  const conversations = new Set<string>();
  const lookups = [...new Set(texts)].map(
    (text) => async () => conversations.add(await conversationWith(text)),
  );
  try {
    await removeAll(lookups);
  } finally {
    await removeAll([...conversations].map((id) => () => removeConversation(id)));
  }

  async function removeConversation(id: string): Promise<void> {
    const { row } = await ask('inbox.conversations.get', { id });
    const lead = row.values[field('inbox_conversation', 'lead')] as string;
    // The worker may change a record at the same moment: then it is read and removed once more.
    await expect(async () => {
      for (const message of await rows('inbox_message', 'conversation', 'eq', id)) {
        await remove('inbox_message', message);
      }
      for (const own of await rows('inbox_conversation', 'lead', 'eq', lead)) {
        await remove('inbox_conversation', own);
      }
      await remove('lead', await ask('records.get', { typeId: type('lead').id, id: lead }));
    }).toPass({ timeout: 10_000 });
    expect(await rows('inbox_message', 'conversation', 'eq', id)).toEqual([]);
    expect(await rows('inbox_conversation', 'lead', 'eq', lead)).toEqual([]);
    const leads = (await ask('inbox.leads.list')).items as { row: Row }[];
    expect(leads.filter(({ row }) => row.id === lead)).toEqual([]);
  }
}

// Scripted answers of the AI: the server of the suite has no key, so the stand-in of the model
// answers, and it reads this file anew at each turn (AI_STAND_IN_FILE of .env.e2e). The rules are
// in e2e/README.md.
import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { MockFixture } from '../packages/server/src/adapters/model';
import { type ApiSession, tenantHost } from './helpers';

/** The path the server reads: relative to the root of the repository, its working directory. */
function scriptFile(): string {
  const file = process.env.AI_STAND_IN_FILE;
  if (!file) throw new Error('e2e/ai: AI_STAND_IN_FILE is not set (.env.e2e)');
  return resolve(import.meta.dirname, '..', file);
}

/**
 * Makes the AI answer a question that contains a fixture's `match` with its `steps`, instead of what
 * was scripted before. The file is replaced whole, so the server never reads half of one.
 */
export function scriptAnswers(fixtures: readonly MockFixture[]): void {
  const file = scriptFile();
  mkdirSync(dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, JSON.stringify(fixtures));
  renameSync(next, file);
}

/** Removes the script: the stand-in answers as without one. */
export function clearAnswers(): void {
  rmSync(scriptFile(), { force: true });
}

// ---------- the workspace of the chat, and the chat on the page ----------

export const FJORD = tenantHost('fjord');

/** An id of no record. */
export const NO_RECORD = '0190f2ff-0000-7000-8000-00000000dead';

export type Row = { id: string; version: number; values: Record<string, unknown> };
export interface TypeOf {
  id: string;
  field(key: string): string;
  /** The English label of option `option` of field `key`. */
  option(key: string, option: unknown): string;
}

/** The record type `key` of the CRM on fjord, as `user` has it. */
export async function typeOf(user: ApiSession, key: string): Promise<TypeOf> {
  const { data } = await user.call('config.resolved');
  type Field = { id: string; key: string; options?: { id: string; label: { en: string } }[] };
  const types = data.config.recordTypes as { id: string; key: string; fields: Field[] }[];
  const type = types.find((t) => t.key === key);
  const fieldOf = (name: string): Field => {
    const field = type?.fields.find((f) => f.key === name);
    if (!field) throw new Error(`e2e/ai: ${key}.${name} is missing on fjord`);
    return field;
  };
  if (!type) throw new Error(`e2e/ai: the type ${key} is missing on fjord`);
  return {
    id: type.id,
    field: (name) => fieldOf(name).id,
    option: (name, option) => fieldOf(name).options?.find((o) => o.id === option)?.label.en ?? '',
  };
}

/** `values` by the keys of the fields of `type`, as the API takes them: by field id. */
export const byField = (type: TypeOf, values: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(values).map(([key, v]) => [type.field(key), v]));

/** Makes a record; `values` by the keys of its fields. */
export async function makeRecord(
  user: ApiSession,
  type: TypeOf,
  values: Record<string, unknown>,
): Promise<Row> {
  const made = await user.call('records.create', {
    typeId: type.id,
    values: byField(type, values),
  });
  if (made.status !== 200) throw new Error(`e2e/ai: making a record answered ${made.status}`);
  return made.data as Row;
}

/** Makes a deal; `values` by the keys of its fields. */
export const makeDeal = makeRecord;

/** The record as `user` reads it now. */
export async function readRecord(user: ApiSession, typeId: string, id: string): Promise<Row> {
  const { status, data } = await user.call('records.get', { typeId, id });
  if (status !== 200 || !data) throw new Error(`e2e/ai: reading a record answered ${status}`);
  return data as Row;
}

/** Deletes a record as it is now; nothing when it is gone already. */
export async function removeRecord(user: ApiSession, typeId: string, id: string): Promise<void> {
  const { status, data } = await user.call('records.get', { typeId, id });
  if (status !== 200 || !data) return;
  await user.call('records.remove', { typeId, id, expectedVersion: data.version });
}

/** Deletes what a test left: its conversations and its deals. */
export async function tidy(
  user: ApiSession,
  conversations: readonly string[],
  deals: { typeId: string; rows: readonly Row[] },
): Promise<void> {
  await Promise.all([
    ...conversations.map((id) => user.call('ai.conversationRemove', { id })),
    ...deals.rows.map((row) => removeRecord(user, deals.typeId, row.id)),
  ]);
}

/** The turn in which the model reads these records: the answer then rests on them. */
export const readsRecords = (typeId: string, ids: readonly string[]) => ({
  toolCalls: [
    {
      name: 'list_records',
      input: {
        typeId,
        filter: {
          v: 1,
          root: { op: 'in', left: { field: 'id' }, right: ids.map((value) => ({ value })) },
        },
      },
    },
  ],
});

/** Asks without the page; the conversation that holds the answer, a new one without `into`. */
export async function converse(
  user: ApiSession,
  text: string,
  into: string | null = null,
): Promise<{ conversationId: string; message: { stopped: string; parts: unknown[] } }> {
  const said = await user.call('ai.converse', {
    conversationId: into,
    messageId: randomUUID(),
    text,
  });
  if (said.status !== 200) throw new Error(`e2e/ai: ai.converse answered ${said.status}`);
  return said.data;
}

// ---------- proposals ----------

/** The button workflow of the seed: it sets `done` of the task it runs on. */
export const CLOSE_TASK = 'Close the task';

/** The id of the published workflow `name`. */
export async function workflowNamed(user: ApiSession, name: string): Promise<string> {
  const { data } = await user.call('workflows.list');
  const found = (data.items as { id: string; name: string }[]).find((w) => w.name === name);
  if (!found) throw new Error(`e2e/ai: fjord has no workflow "${name}"`);
  return found.id;
}

/** The call with which the model proposes `values` (by the keys of the fields) for `row`. */
export const proposesUpdate = (type: TypeOf, row: Row, values: Record<string, unknown>) => ({
  name: 'propose_update',
  input: {
    typeId: type.id,
    id: row.id,
    expectedVersion: row.version,
    values: byField(type, values),
  },
});
export const proposesCreate = (type: TypeOf, values: Record<string, unknown>) => ({
  name: 'propose_create',
  input: { typeId: type.id, values: byField(type, values) },
});
export const proposesWorkflow = (workflowId: string, recordId: string) => ({
  name: 'propose_workflow',
  input: { workflowId, recordId },
});

/** A proposal as the API gives it to the person of the conversation. */
export interface Proposal {
  proposalId: string;
  action: 'create' | 'update' | 'workflow';
  state: string;
  recordId?: string;
  begun?: boolean;
  code?: string;
}

/** The proposals of a kept conversation as they stand now, in the order of its answers. */
export async function proposalsOf(user: ApiSession, conversationId: string): Promise<Proposal[]> {
  const { status, data } = await user.call('ai.conversationGet', { id: conversationId });
  if (status !== 200) throw new Error(`e2e/ai: ai.conversationGet answered ${status}`);
  const messages = data.messages as { parts: (Proposal & { kind: string })[] }[];
  return messages.flatMap((m) => m.parts.filter((p) => p.kind === 'proposal'));
}

/** The id of the person's kept conversation with this title. */
export async function conversationTitled(user: ApiSession, title: string): Promise<string> {
  const { data } = await user.call('ai.conversationList');
  const found = (data.items as { id: string; title: string }[]).find((c) => c.title === title);
  if (!found) throw new Error(`e2e/ai: there is no conversation "${title}"`);
  return found.id;
}

/** The card inside `within` with the heading `heading` that names `name`, and what it is made of. */
export function cardIn(within: Locator, heading: string, name: string) {
  const card = within.getByRole('article', { name: heading, exact: true }).filter({
    hasText: name,
  });
  return {
    card,
    /** The fields as the wide card shows them: name and values, row after row. */
    cells: card.locator('tbody').locator('th, td'),
    state: card.locator('[data-slot="proposal-state"] p'),
    chip: card.locator('a[data-slot="record-chip"]'),
    button: (label: string): Locator => card.getByRole('button', { name: label, exact: true }),
    buttons: card.getByRole('button'),
  };
}

/** The chat block, its messages, its answers, its list of conversations and its input. */
export function chatOn(page: Page) {
  const block = page.locator('[data-slot="chat-block"]');
  const list = block.locator('[data-slot="conversation-list"]');
  return {
    block,
    log: block.locator('[role="log"]'),
    answers: block.locator('li[data-role="assistant"]'),
    list,
    entry: (title: string): Locator => list.getByRole('button', { name: title, exact: true }),
    input: block.locator('form input'),
  };
}

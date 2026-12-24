// The AI chat on the workspace `fjord`, with answers the tests script (e2e/ai.ts).
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { clearAnswers, scriptAnswers } from './ai';
import { type ApiSession, apiSignIn, tenantHost, unique } from './helpers';

const FJORD = tenantHost('fjord');

type RecordType = { id: string; key: string; fields: { id: string; key: string }[] };
type Row = { id: string; version: number; values: Record<string, unknown> };

let admin: ApiSession | undefined;
let conversationId: string | undefined;

test.afterEach(async () => {
  clearAnswers();
  if (admin && conversationId) await admin.call('ai.conversationRemove', { id: conversationId });
  conversationId = undefined;
});

test('a scripted answer comes from the running server', async () => {
  admin = await apiSignIn('admin@fjord.test', FJORD);
  const { data: resolved } = await admin.call('config.resolved');
  const task = (resolved.config.recordTypes as RecordType[]).find((t) => t.key === 'task');
  const title = task?.fields.find((f) => f.key === 'title')?.id;
  const done = task?.fields.find((f) => f.key === 'done')?.id;
  if (!task || !title || !done) throw new Error('the CRM type task is missing on fjord');
  const listed = await admin.call('records.list', { typeId: task.id, limit: 3 });
  const rows = listed.data.rows as Row[];
  expect(rows).toHaveLength(3);
  const row = rows[0] as Row;
  const ids = rows.map((r) => r.id);

  const question = unique('Rename the first task');
  const answer = unique('Three tasks');
  const values = { [title]: unique('Renamed') };
  scriptAnswers([
    {
      match: question,
      steps: [
        {
          toolCalls: [
            { name: 'show_table', input: { typeId: task.id, ids, fieldIds: [title, done] } },
            {
              name: 'propose_update',
              input: { typeId: task.id, id: row.id, expectedVersion: row.version, values },
            },
          ],
        },
        { text: answer },
      ],
    },
  ]);
  const said = await admin.call('ai.converse', {
    conversationId: null,
    messageId: randomUUID(),
    text: `${question}, please.`,
  });
  expect(said.status).toBe(200);
  conversationId = said.data.conversationId;
  expect(said.data.message.stopped).toBe('done');
  expect(said.data.message.parts).toEqual([
    { kind: 'text', text: answer },
    { kind: 'table', typeId: task.id, ids, fieldIds: [title, done] },
    expect.objectContaining({
      kind: 'proposal',
      action: 'update',
      state: 'proposed',
      typeId: task.id,
      recordId: row.id,
      values,
    }),
  ]);

  // A proposal writes nothing.
  const after = await admin.call('records.get', { typeId: task.id, id: row.id });
  expect(after.data).toMatchObject({ version: row.version, values: row.values });
});

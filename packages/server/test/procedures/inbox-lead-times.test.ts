// To whom `inbox.leads.list` says when a customer last wrote (TINB4S09, F-TINB4-S08j-1). The time is
// kept beside the lead's record, so no field rule covers it: it goes with the record's own time of the
// last message and with the messages, and is null, "not told", for a member from whom the messages are
// hidden; one from whom the time of the last message is hidden gets no list sorted by it.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, expect, it } from 'vitest';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import { addChannel, grantFeatures, jobContext, testMessage } from '../inbox/support.ts';
import { answer, crmWorkspace, objectOf, type Workspace } from './support.ts';

const LEAD = objectOf('record_type', 'lead').id;
const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const LAST_MESSAGE_AT = objectOf('field', 'last_message_at', LEAD).id;
const BODY = objectOf('field', 'body', MESSAGE).id;
const read = { read: { allow: true } };
const hidden = (fieldId: string) => ({ ...read, fields: { [fieldId]: 'hidden' } });
const role = (key: string, rules: Record<string, unknown>) =>
  ({
    id: newId(),
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as unknown as ConfigObject;
const inbox = { [LEAD]: read, [CONVERSATION]: read, [MESSAGE]: read };
const READS_ALL = role('x_times_all', inbox);
const NO_TIME = role('x_times_no_time', { ...inbox, [LEAD]: hidden(LAST_MESSAGE_AT) });
const NO_MESSAGE = role('x_times_no_message', { [LEAD]: read, [CONVERSATION]: read });
const NO_TEXT = role('x_times_no_text', { ...inbox, [MESSAGE]: hidden(BODY) });

const actor = { userId: null, staffId: null, requestId: 'inbox-lead-times-test' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [READS_ALL, NO_TIME, NO_MESSAGE, NO_TEXT]);
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, ['inbox.core']);
  const schema = await publishedSchema(tenantId);
  const t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  const { messageId } = await stageInbound(db, await addChannel(t, 'test'), testMessage());
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => schema });
}, 60_000);

interface Item {
  lastMessageAt: string | null;
  lastInboundAt: string | null;
}
/** The leads with a message, as a member with only `held` gets them. */
async function listed(held: ConfigObject, input: object = {}): Promise<Item[]> {
  await setUserRoles(ws.db, actor, ws.mover.userId, [held.id]);
  const as = app.as(ws.mover.session, ws.host);
  const res = await answer<{ items: Item[] }>(as.call('inbox.leads.list', input));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.items;
}

it('tells when the customer last wrote to who reads the time of the last message and the messages', async () => {
  expect(await listed(READS_ALL)).toEqual([
    expect.objectContaining({
      lastInboundAt: expect.any(String),
      lastMessageAt: expect.any(String),
    }),
  ]);
});

it.each([
  ['every message', NO_MESSAGE],
  ['the text of messages', NO_TEXT],
])('does not tell it to a member from whom %s is hidden', async (_what, held) => {
  for (const input of [{}, { filter: { unreadOnly: true } }]) {
    const items = await listed(held, input);
    expect(items).toHaveLength(1);
    expect(items[0]?.lastInboundAt).toBeNull();
  }
});

it('gives a member from whom the time of the last message is hidden no list sorted by it', async () => {
  await setUserRoles(ws.db, actor, ws.mover.userId, [NO_TIME.id]);
  const as = app.as(ws.mover.session, ws.host);
  for (const input of [{}, { filter: { unreadOnly: true } }]) {
    expect((await answer(as.call('inbox.leads.list', input))).status).toBe(422);
  }
});

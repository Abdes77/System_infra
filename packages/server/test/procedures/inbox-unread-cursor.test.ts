// The unread leads (TINB4S09, F-TINB4-12) are sorted by the time of a lead's last message, as the list of
// every lead is, and their cursor names it. Both follow one rule: who may not see that field gets neither.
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
const LAST_MESSAGE_AT = objectOf('field', 'last_message_at', LEAD).id;
const role = (key: string, lead: Record<string, unknown>) =>
  ({
    id: newId(),
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: { [LEAD]: { read: { allow: true }, ...lead } },
    },
  }) as unknown as ConfigObject;
const READS = role('x_cursor_reads', {});
const NO_TIME = role('x_cursor_no_time', { fields: { [LAST_MESSAGE_AT]: 'hidden' } });

const actor = { userId: null, staffId: null, requestId: 'inbox-unread-cursor-test' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [READS, NO_TIME]);
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, ['inbox.core']);
  const schema = await publishedSchema(tenantId);
  const t = { tenantId, db, schema, bindings: await bindInbox(db, actor, schema) };
  const channel = await addChannel(t, 'test');
  for (let n = 0; n < 3; n += 1) {
    const { messageId } = await stageInbound(db, channel, testMessage());
    await ingestStaged(jobContext(t, messageId), { schemaOf: async () => schema });
  }
}, 60_000);

interface Page {
  items: { row: { id: string } }[];
  nextCursor: string | null;
}
const list = (input: object) =>
  answer<Page>(app.as(ws.mover.session, ws.host).call('inbox.leads.list', input));
const page = (cursor?: string) => list({ filter: { unreadOnly: true }, limit: 1, cursor });
const as = (held: ConfigObject) => setUserRoles(ws.db, actor, ws.mover.userId, [held.id]);
const named = (cursor: string | null) =>
  JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8')) as Record<string, unknown>;

/** The ids of every page, and what each cursor named. */
async function walk(): Promise<{ ids: string[]; cursors: Record<string, unknown>[] }> {
  const ids: string[] = [];
  const cursors: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  do {
    const { status, data } = await page(cursor);
    expect(status, JSON.stringify(data)).toBe(200);
    ids.push(...data.items.map((item) => item.row.id));
    if (data.nextCursor) cursors.push(named(data.nextCursor));
    cursor = data.nextCursor ?? undefined;
  } while (cursor && ids.length < 10);
  return { ids, cursors };
}

it('pages the unread leads to who may sort by the time of the last message', async () => {
  await as(READS);
  const { ids, cursors } = await walk();
  expect(new Set(ids).size).toBe(3);
  for (const cursor of cursors) expect(Object.keys(cursor).sort()).toEqual(['at', 'id', 'u', 'v']);
});

it('F-TINB4-12: a member from whom that time is hidden is refused the unread leads as every lead', async () => {
  await as(READS);
  const { nextCursor } = (await page()).data;
  await as(NO_TIME);
  const plain = await list({ limit: 1 });
  expect(plain.status).toBe(422);
  const none = Buffer.from(JSON.stringify({ v: 1, u: 1, id: newId() })).toString('base64url');
  for (const cursor of [undefined, String(nextCursor), none]) {
    const refused = await page(cursor);
    expect(refused.status).toBe(plain.status);
    expect(refused.data).toEqual(plain.data);
  }
});

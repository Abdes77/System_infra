// TS10BS02: a write of a record type that is being moved, on the member API: `503
// RECORD_TYPE_MOVING` with `Retry-After: 5`, nothing written and nothing reported, from
// `records.*` and from any other procedure that writes records; every other 503 is still reported.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type RecordStore, RecordTypeMovingError } from '@erp/records';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboxBindings } from '../../src/inbox/binding.ts';
import { publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  jobContext,
  messageRow,
  rows,
  testMessage,
} from '../inbox/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { jsonOf, movingAnswer, rpcRequest } from './support.ts';

const moving = vi.hoisted(() => new Set<string>());
vi.mock('@erp/records', async (importOriginal) =>
  (await import('./support.ts')).movingRecords(await importOriginal(), moving),
);

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const report = vi.fn();
let ws: Workspace;

beforeAll(async () => {
  ws = await crmWorkspace('standard');
  // The test plan `standard` has `records.csv` only after the platform seed ran on this database.
  await grantFeatures(ws.tenantId, ['records.csv', 'api.keys']);
}, 60_000);
beforeEach(() => {
  moving.clear();
  report.mockClear();
});

type App = ReturnType<typeof testApp>;
const send = (app: App, path: string, input?: unknown) =>
  app.fetch(rpcRequest(ws.host, path, ws.members.admin.session.cookie, input));
const saved = async (app: App, path: string, input: unknown) => {
  const res = await send(app, path, input);
  const body = await jsonOf(res);
  expect(res.status, JSON.stringify(body)).toBe(200);
  return body as { id: string; version: number };
};
async function expectMoving(res: Response, typeId: string) {
  expect(await jsonOf(res)).toEqual(movingAnswer(typeId));
  expect(res.status).toBe(503);
  expect(res.headers.get('Retry-After')).toBe('5');
  expect(res.headers.get('x-request-id')).not.toBeNull();
  expect(report).not.toHaveBeenCalled();
}
const newDeal = (name: string) => ({ typeId: DEAL, values: { [NAME]: name, [STAGE]: 'lead' } });
const dealNames = async (app: App) => {
  const page = await send(app, 'records/list', { typeId: DEAL, limit: 100 });
  expect(page.status).toBe(200);
  const { rows } = (await jsonOf(page)) as { rows: { values: Record<string, unknown> }[] };
  return rows.map((r) => r.values[NAME]);
};

/** Runs `sql` as the migrator with the workspace's tenant set, and commits. */
const asMigrator = (sql: string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(sql, params);
    await c.query('commit');
  });

describe('RECORD_TYPE_MOVING on the member API', () => {
  it('a save of a moving type answers 503 with Retry-After 5 and is not reported', async () => {
    const app = testApp({ reportError: report });
    const row = await saved(app, 'records/create', newDeal('Before'));
    moving.add(DEAL);
    const target = { typeId: DEAL, id: row.id, expectedVersion: row.version };
    await expectMoving(await send(app, 'records/create', newDeal('Meanwhile')), DEAL);
    await expectMoving(
      await send(app, 'records/update', { ...target, values: { [NAME]: 'Changed' } }),
      DEAL,
    );
    await expectMoving(await send(app, 'records/remove', target), DEAL);
    // Reads go on, nothing was written, and another type of the tenant is not touched.
    expect(await dealNames(app)).toEqual(['Before']);
    await saved(app, 'records/create', { typeId: COMPANY, values: { [COMPANY_NAME]: 'Other' } });
    // The same call again once the type is back.
    moving.clear();
    await saved(app, 'records/update', { ...target, values: { [NAME]: 'Changed' } });
    expect(await dealNames(app)).toEqual(['Changed']);
  });

  it('any procedure that writes a record answers it, not only records.*', async () => {
    const app = testApp({ reportError: report });
    // The import inside the request.
    moving.add(DEAL);
    const csv = 'name,stage\r\nRow 1,lead\r\nRow 2,lead\r\n';
    await expectMoving(
      await send(app, 'records/importCsv', { typeId: DEAL, mode: 'create', csv, dryRun: false }),
      DEAL,
    );
    moving.clear();
    expect(await dealNames(app)).not.toContain('Row 1');

    // The inbox: a conversation's status, then a member's message.
    await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test']);
    const fresh = testApp({ reportError: report });
    expect((await send(fresh, 'inbox/settings/bind')).status).toBe(200);
    const schema = await publishedSchema(ws.tenantId);
    const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
    const t: InboxTenant = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
    const channel = await addChannel(t, 'test');
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text: 'Hello?' }));
    await ingestStaged(jobContext(t, messageId));
    const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
    const conversation = bindings.inbox_conversation.typeId;
    const at = await send(fresh, 'records/get', { typeId: conversation, id: conversationId });
    const { version } = (await jsonOf(at)) as { version: number };
    const [lead] = await rows<{ lead_id: string }>(
      t,
      'select lead_id from tenant.inbox_identities where tenant_id = $1::uuid',
    );
    moving.add(conversation).add(bindings.inbox_message.typeId);
    await expectMoving(
      await send(fresh, 'inbox/conversations/setStatus', {
        id: conversationId,
        expectedVersion: version,
        status: 'closed',
      }),
      conversation,
    );
    await expectMoving(
      await send(fresh, 'inbox/messages/send', {
        leadId: lead?.lead_id,
        conversationId,
        text: 'On our way',
        commandId: newId(),
      }),
      bindings.inbox_message.typeId,
    );
    // The refused message left no row behind that a job would send.
    const out = await t.db.read((tx) =>
      tx.query(
        `select 1 from tenant.inbox_messages where tenant_id = $1::uuid and direction = 'out'`,
        [tx.tenantId],
      ),
    );
    expect(out).toEqual([]);

    // A handler of its own that maps no error at all.
    moving.add(DEAL);
    const bare = testApp({
      reportError: report,
      router: {
        ...procedures,
        me: {
          ...procedures.me,
          get: impl.me.get.handler(async ({ context }) => {
            await (context.store as RecordStore).create(DEAL, { values: {} });
            throw new Error('not reached');
          }),
        },
      } as never,
    });
    await expectMoving(await send(bare, 'me/get'), DEAL);
  }, 30_000);

  it('a save with an API key on /api/v1 answers the same 503 in its plain shape', async () => {
    const app = testApp({ reportError: report });
    const { key } = await keyFor(ws, ROLE_IDS.admin as string);
    moving.add(DEAL);
    const refused = await v1(app, ws.host, key, 'records/create', newDeal('By key'));
    expect(refused.body).toEqual(movingAnswer(DEAL));
    expect(refused.status).toBe(503);
    expect(refused.headers.get('Retry-After')).toBe('5');
    expect(report).not.toHaveBeenCalled();
    moving.clear();
    const made = await v1(app, ws.host, key, 'records/create', newDeal('By key'));
    expect(made.status, JSON.stringify(made.body)).toBe(200);
  });

  it('another 503 is still reported', async () => {
    const throwing = (error: () => unknown) =>
      testApp({
        reportError: report,
        router: {
          ...procedures,
          me: {
            ...procedures.me,
            get: impl.me.get.handler(async ({ errors }) => {
              throw error() ?? errors.AI_UNAVAILABLE({ data: { reason: 'provider' } });
            }),
          },
        } as never,
      });
    const other = await send(
      throwing(() => null),
      'me/get',
    );
    expect(other.status).toBe(503);
    expect(other.headers.get('Retry-After')).toBeNull();
    expect(await jsonOf(other)).toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(report).toHaveBeenCalledTimes(1);
    // An error with the code alone is no refusal of the store: a reported 500.
    const lookalike = await send(
      throwing(() => Object.assign(new Error('x'), { code: 'RECORD_TYPE_MOVING' })),
      'me/get',
    );
    expect(lookalike.status).toBe(500);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('a route outside RPC answers it in both apps, not reported (the member API)', async () => {
    const app = testApp({
      reportError: report,
      routes: [
        {
          name: 'moving',
          stage: 'open',
          mount: (a) =>
            a.get('/api/moving', () => {
              throw new RecordTypeMovingError(DEAL);
            }),
        },
      ],
    });
    await expectMoving(await app.fetch(new Request('https://x.erp.test/api/moving')), DEAL);
  });

  // The store itself, not the stand-in above (`moving` is empty): the placement refuses.
  it('through the API it is 503 and the save works a moment later', async () => {
    const app = testApp({ reportError: report });
    const row = await saved(app, 'records/create', newDeal('Before the window'));
    const target = { typeId: DEAL, id: row.id, expectedVersion: row.version };
    const change = { ...target, values: { [NAME]: 'After the window' } };
    await asMigrator(
      `insert into tenant.record_type_placements (tenant_id, type_id, state)
       values ($1::uuid, $2::uuid, 'switching')`,
      [ws.tenantId, DEAL],
    );
    try {
      await expectMoving(await send(app, 'records/create', newDeal('Meanwhile')), DEAL);
      await expectMoving(await send(app, 'records/update', change), DEAL);
      await expectMoving(await send(app, 'records/remove', target), DEAL);
      expect(await dealNames(app)).toContain('Before the window');
    } finally {
      await asMigrator(
        'delete from tenant.record_type_placements where tenant_id = $1::uuid and type_id = $2::uuid',
        [ws.tenantId, DEAL],
      );
    }
    await saved(app, 'records/update', change);
    const names = await dealNames(app);
    expect(names).toContain('After the window');
    expect(names).not.toContain('Meanwhile');
  });
});

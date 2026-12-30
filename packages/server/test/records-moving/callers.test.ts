// TS10BS16b: the two callers a move that starts must not cost anything. `records.importCsv`, which
// writes row by row without command ids, names the rows it did not write, so nothing is written
// twice; an AI reply to a conversation whose type is moving waits without calling the model.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { REPLY_MOVING_WAIT_SECONDS, runReply } from '../../src/inbox/ai/reply/job.ts';
import type { InboxTypeKey } from '../../src/inbox/binding.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { sendHooks } from '../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import {
  addChannel,
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
} from '../inbox/support.ts';
import { crmWorkspace, DEAL, NAME, type Workspace } from '../procedures/support.ts';
import { jsonOf, movingAnswer, rpcRequest } from './support.ts';

/** The writes of `typeId` are refused once `after` more of them went through. */
const move = vi.hoisted(() => {
  const state = { typeId: null as string | null, after: 0 };
  const has = (typeId: unknown): boolean => {
    if (typeId !== state.typeId) return false;
    if (state.after === 0) return true;
    state.after -= 1;
    return false;
  };
  return { state, has };
});
vi.mock('@erp/records', async (importOriginal) =>
  (await import('./support.ts')).movingRecords(await importOriginal(), move),
);

/** Run after each row the import wrote, so a test can publish in the middle of one. */
const hooks = vi.hoisted(() => ({ afterWrite: null as null | (() => Promise<void>) }));
vi.mock('../../src/procedures/csv-import.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/procedures/csv-import.ts')>();
  const writeRow: typeof real.writeRow = async (...args) => {
    const done = await real.writeRow(...args);
    await hooks.afterWrite?.();
    return done;
  };
  return { ...real, writeRow };
});

beforeEach(() => {
  move.state.typeId = null;
  move.state.after = 0;
  hooks.afterWrite = null;
});

/** The type starts to move when `written` rows of the next call are in. */
const movingAfter = (written: number) => {
  move.state.typeId = DEAL;
  move.state.after = written;
};

interface Report {
  rows: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}

describe('a CSV import and a type that starts to move', () => {
  let ws: Workspace;
  const app = testApp({ usage: async () => {} });

  beforeAll(async () => {
    ws = await crmWorkspace('standard');
    await grantFeatures(ws.tenantId, ['records.csv']);
  }, 60_000);
  afterAll(async () => {
    if (ws) await purgeTenant(ws.tenantId);
  }, 30_000);

  const send = (path: string, input: unknown) =>
    app.fetch(rpcRequest(ws.host, path, ws.members.admin.session.cookie, input));
  const HEADER = 'name,stage';
  const importLines = (lines: string[], mode: 'create' | 'upsert' = 'create', dryRun = false) =>
    send('records/importCsv', {
      typeId: DEAL,
      mode,
      dryRun,
      csv: `${[mode === 'upsert' ? `id,${HEADER}` : HEADER, ...lines].join('\r\n')}\r\n`,
    });
  const report = async (res: Response) => {
    const body = await jsonOf(res);
    expect(res.status, JSON.stringify(body)).toBe(200);
    return body as Report;
  };
  const names = async (prefix: string) => {
    const res = await send('records/list', { typeId: DEAL, limit: 100 });
    const { rows } = (await jsonOf(res)) as { rows: { values: Record<string, unknown> }[] };
    return rows
      .map((r) => String(r.values[NAME]))
      .filter((n) => n.startsWith(prefix))
      .sort();
  };
  /** Rows 2 to 9 of a file: blank rows 3 and 7, rows 4 and 8 that no import takes. */
  const file = (p: string) => [
    `${p}1,lead`,
    '',
    `${p} extra,lead,more`,
    `${p}2,lead`,
    `${p}3,lead`,
    '',
    `${p} long,lead,more`,
    `${p}4,lead`,
  ];
  const INVALID = [4, 8];

  it('an import stopped half way names the rows it did not write, and sending those again makes no duplicate', async () => {
    // Refused at the second, the third and the last row that is written.
    const cases = [
      { written: 1, unwritten: [5, 6, 8, 9] },
      { written: 2, unwritten: [6, 8, 9] },
      { written: 3, unwritten: [9] },
    ];
    for (const { written, unwritten } of cases) {
      const p = `Stop${written}-`;
      const lines = file(p);
      movingAfter(written);
      const first = await report(await importLines(lines));
      // Every row that is not blank is counted once: written or failed.
      const before = INVALID.filter((row) => row < (unwritten[0] as number));
      expect(first).toMatchObject({
        rows: 8,
        created: written,
        updated: 0,
        failed: before.length + unwritten.length,
      });
      expect(first.created + first.failed).toBe(6);
      const stopped = first.errors.filter((e) => e.message === 'record_type_moving');
      expect(stopped).toEqual(
        unwritten.map((row) => ({ row, field: null, message: 'record_type_moving' })),
      );
      expect([...new Set(first.errors.map((e) => e.row))].sort()).toEqual(
        [...before, ...unwritten].sort(),
      );
      expect(await names(p)).toHaveLength(written);

      move.state.typeId = null;
      const again = await report(await importLines(stopped.map((e) => lines[e.row - 2] as string)));
      expect(again.created).toBe(4 - written);
      expect(await names(p)).toEqual([`${p}1`, `${p}2`, `${p}3`, `${p}4`]);
    }
  }, 60_000);

  it('a row that was updated counts as written, and only the first 100 errors are listed', async () => {
    await report(await importLines(['Upd-1,lead']));
    const list = await send('records/list', { typeId: DEAL, limit: 100 });
    const { rows } = (await jsonOf(list)) as {
      rows: { id: string; values: Record<string, unknown> }[];
    };
    const id = rows.find((r) => r.values[NAME] === 'Upd-1')?.id as string;
    movingAfter(1);
    const many = Array.from({ length: 149 }, (_, i) => `,Upd-new${i},lead`);
    const out = await report(await importLines([`${id},Upd-changed,lead`, ...many], 'upsert'));
    expect(out).toMatchObject({ rows: 150, created: 0, updated: 1, failed: 149 });
    expect(out.errors).toHaveLength(100);
    expect(out.errors[0]).toEqual({ row: 3, field: null, message: 'record_type_moving' });
    expect(await names('Upd-')).toEqual(['Upd-changed']);
  }, 60_000);

  it('a move met while a row is written again after a publish names the rows left the same way', async () => {
    const actor = { userId: null, staffId: null, requestId: 'callers-test' };
    const publishField = async () => {
      hooks.afterWrite = null;
      const draft = await getDraft(ws.db);
      const view = await applyDraftOps(ws.db, actor, {
        expectedRev: draft?.rev ?? 0,
        ops: [
          {
            op: 'add',
            object: {
              id: newId(),
              kind: 'field',
              key: 'x_published',
              body: { typeId: DEAL, name: { en: 'x' }, order: 900, type: 'text' },
            },
          },
        ] as unknown as Parameters<typeof applyDraftOps>[2]['ops'],
      });
      await publish(ws.db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    };
    hooks.afterWrite = publishField;
    // The write of row 2 is the second that goes through, and finds the publish; written again by
    // the new form it is the third, which the move refuses.
    movingAfter(2);
    const out = await report(await importLines(['Pub-1,lead', 'Pub-2,lead', '', 'Pub-3,lead']));
    expect(out).toMatchObject({ rows: 4, created: 1, updated: 0, failed: 2 });
    expect(out.errors).toEqual(
      [3, 5].map((row) => ({ row, field: null, message: 'record_type_moving' })),
    );
    expect(await names('Pub-')).toEqual(['Pub-1']);
  }, 60_000);

  it('the reason is named also when the rows before the stop filled the list of errors', async () => {
    const invalid = Array.from({ length: 100 }, (_, i) => `Full-bad${i},lead,more`);
    movingAfter(1);
    const out = await report(
      await importLines([...invalid, 'Full-1,lead', 'Full-2,lead', 'Full-3,lead']),
    );
    expect(out).toMatchObject({ rows: 103, created: 1, failed: 102 });
    expect(out.errors).toHaveLength(100);
    expect(out.errors[99]).toEqual({ row: 103, field: null, message: 'record_type_moving' });
  }, 60_000);

  it('an import refused at its first row answers 503 and wrote nothing', async () => {
    const lines = ['', 'First,lead,more', 'First-1,lead', 'First-2,lead'];
    movingAfter(0);
    const res = await importLines(lines);
    expect(await jsonOf(res)).toEqual(movingAnswer(DEAL));
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('5');
    expect(await names('First')).toEqual([]);
    // A dry run writes nothing and never meets the refusal.
    const dry = await report(await importLines(lines, 'create', true));
    expect(dry).toMatchObject({ created: 2, failed: 1 });
    move.state.typeId = null;
    expect(await report(await importLines(lines))).toMatchObject({ created: 2, failed: 1 });
    expect(await names('First')).toEqual(['First-1', 'First-2']);
  });
});

describe('an AI reply and a type that is moving', () => {
  const REPLY = 'We can come by on Monday to take a look at the roof.';
  let t: InboxTenant;
  let channel: StageChannel;
  let transport: MemoryTestTransport;
  let model: MockLanguageModelV4;

  beforeAll(async () => {
    t = await inboxTenant('inmovecall');
    await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
    channel = await addChannel(t, 'test');
    const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
    await inChange(t.db, async (tx) => {
      await tx.query(
        `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
         on conflict (tenant_id) do update set ai = excluded.ai`,
        [tx.tenantId, JSON.stringify(ai)],
      );
      await tx.query(
        `update tenant.inbox_channels set ai_mode = 'auto'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, channel.id],
      );
    });
  }, 60_000);
  beforeEach(() => {
    transport = new MemoryTestTransport();
    sendHooks.testTransport = transport;
    inboxModelHooks.writeUsage = async () => {};
    inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
    replyHooks.now = () => new Date(Date.now() + 6_000);
    model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: REPLY }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    });
    modelHooks.languageModel = model;
  });
  afterEach(() => {
    modelHooks.languageModel = null;
    sendHooks.testTransport = null;
    replyHooks.now = () => new Date();
  });
  afterAll(async () => {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
    );
    await purgeTenant(t.tenantId);
  });

  /** A placement row in `switching`, as the migrator, with no platform row; or takes it away. */
  const placement = (key: InboxTypeKey, moving: boolean) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        moving
          ? `insert into tenant.record_type_placements (tenant_id, type_id, state)
             values ($1::uuid, $2::uuid, 'switching')`
          : `delete from tenant.record_type_placements
             where tenant_id = $1::uuid and type_id = $2::uuid`,
        [t.tenantId, t.bindings[key].typeId],
      );
      await c.query('commit');
    });
  const conversation = async (text: string) => {
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text }));
    await ingestStaged(jobContext(t, messageId));
    return (await messageRow(t, messageId))?.conversation_id as string;
  };
  const reply = (conversationId: string) => {
    const ctx = jobContext(t, newId());
    return runReply({
      ...ctx,
      attempt: 5,
      lastAttempt: true,
      event: {
        id: newId(),
        topic: 'job.inbox.reply',
        payload: { conversationId },
        createdAt: new Date(),
      },
    });
  };
  const outOf = (conversationId: string) =>
    rows<{ message_id: string }>(
      t,
      `select message_id from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
      [conversationId],
    );
  const threadOf = async (conversationId: string) =>
    (
      await rows(
        t,
        `select handled_through_seq as handled, reply_lease_until as lease,
                ai_paused_until::text as paused
           from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [conversationId],
      )
    )[0];
  const written = async () =>
    (
      await rows(
        t,
        `select (select count(*) from tenant.audit_log_v2 where tenant_id = $1::uuid)::int as audit,
                (select count(*) from tenant.outbox where tenant_id = $1::uuid)::int as events,
                (select count(*) from tenant.inbox_ai_turns where tenant_id = $1::uuid)::int as turns`,
      )
    )[0];

  it('a reply to a moving type costs no model call', async () => {
    const conversationId = await conversation('Do you fix roofs?');
    for (const key of ['inbox_message', 'inbox_conversation'] as const) {
      await placement(key, true);
      try {
        const before = await written();
        for (let run = 1; run <= 2; run++) {
          expect(await reply(conversationId)).toEqual({
            again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS },
          });
        }
        // No model call, no presence, no message, no lease and nothing written at all.
        expect(model.doGenerateCalls).toHaveLength(0);
        expect(transport.signals).toEqual([]);
        expect(await outOf(conversationId)).toEqual([]);
        expect(await threadOf(conversationId)).toEqual({ handled: 0, lease: null, paused: null });
        expect(await written()).toEqual(before);
      } finally {
        await placement(key, false);
      }
    }
  });

  it('the same reply is given once when the type is back', async () => {
    const conversationId = await conversation('Can you come on Monday?');
    await placement('inbox_message', true);
    expect(await reply(conversationId)).toEqual({
      again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS },
    });
    await placement('inbox_message', false);
    await reply(conversationId);
    await reply(conversationId);
    expect(model.doGenerateCalls).toHaveLength(1);
    const out = await outOf(conversationId);
    expect(out).toHaveLength(1);
    const message = (await recordsOf(t, 'inbox_message')).find((r) => r.id === out[0]?.message_id);
    expect(await fieldValue(t, 'inbox_message', message, 'body')).toContain(REPLY);
    expect(await threadOf(conversationId)).toEqual({ handled: 1, lease: null, paused: null });
  });

  it('a workspace without a binding still ends as a failed turn: no model call, no lease left', async () => {
    const conversationId = await conversation('Is anyone there?');
    const bindings = (value: unknown) =>
      inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid`,
          [tx.tenantId, JSON.stringify(value)],
        ),
      );
    await bindings({});
    try {
      await expect(reply(conversationId)).rejects.toMatchObject({ code: 'inbox_not_bound' });
    } finally {
      await bindings(t.bindings);
    }
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await outOf(conversationId)).toEqual([]);
    // The last attempt is recorded and handed to a person, as before the look at the move.
    expect(await threadOf(conversationId)).toMatchObject({ lease: null, paused: 'infinity' });
    const turns = await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [conversationId],
    );
    expect(turns.map((r) => r.outcome)).toEqual(['failed']);
  });
});

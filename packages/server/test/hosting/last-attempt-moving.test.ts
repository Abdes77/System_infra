// A refusal is not the job's own failure (TS6DS14a, point 3; docs/design/part-30.md 2.21, Q30.56).
// Each job here gives its work up on its last attempt: it marks an output, a mail, a payment or a
// run as failed for good. When the database of the workspace refuses it because of a move, and the
// window is over before that closing write, the closing write goes through: work that only had to
// wait is lost. So here the refusal comes once, at every database step of a run in turn, and all
// that follows is let in. Whatever the step: nothing is ever marked as failed, the run comes again
// without an attempt or ends well by itself, and in the end the work is done, once.
import type { ConfigObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { closeConnections, withConn } from '@erp/db/testing';
import { configureJobs, enqueueJob, type RunOutcome, runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { modelHooks } from '../../src/adapters/model.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB } from '../../src/inbox/ai/reply/job.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { INBOX_LEADS_ASSESS_JOB, INBOX_LEADS_MERGE_JOB } from '../../src/inbox/leads/match.ts';
import { INBOX_MEDIA_FETCH_JOB } from '../../src/inbox/media.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { CLAIM_SECONDS, INBOX_SEND_JOB, sendHooks } from '../../src/inbox/send/job.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { registerServerJobs } from '../../src/index.ts';
import { COLLECT_JOB } from '../../src/intake/store.ts';
import { addSource as addFile } from '../../src/intake/uploads.ts';
import { FORMULA_RECALC_JOB, registerFormulaRecalcJob } from '../../src/jobs/formula-recalc.ts';
import { reconcileFormulas } from '../../src/jobs/formula-reconcile.ts';
import { PRINT_RENDER_JOB } from '../../src/jobs/print-render.ts';
import { extractHooks, KNOWLEDGE_EXTRACT_JOB } from '../../src/knowledge/extract.ts';
import { addSource, KNOWLEDGE_CRAWL_JOB, requestCrawl } from '../../src/knowledge/sources.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { createOutput, readOutput } from '../../src/print/index.ts';
import { defineScreensShareSend } from '../../src/share/send.ts';
import { SCREENS_SHARE_SEND_JOB } from '../../src/share/store.ts';
import { PaymentProviderError } from '../../src/tenant-payments/errors.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import { startRun } from '../../src/workflows/runs.ts';
import {
  contextOf,
  corePlan,
  dropTenants,
  statesOf as formulaStates,
  insertRecords,
  newCase,
  schemaWith,
} from '../background/records-formula-support.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import { fireWorld, replyOf, rowsOf, at as setNow } from '../import-schedules/fire-support.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import * as inbox from '../inbox/support.ts';
import { addRun, call, intakeWorkspace } from '../intake/support.ts';
import { SITE_URL, startSite } from '../knowledge/site.ts';
import { rows as knowledgeRows, knowledgeTenant } from '../knowledge/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { accessOf, pageWithRoot, printBlock } from '../print/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE } from '../procedures/support.ts';
import { exportWorkspace, inChange, reportEnv, requestReport } from '../reports/support.ts';
import { asMigrator } from '../schedule/support.ts';
import * as shares from '../share/send-support.ts';
import {
  type AppRig,
  plannedTenant,
  startPaymentsRig,
  storedPayment,
} from '../tenant-payments/payments-rig.ts';
import { leadsWorld, mediaWorld } from './inbox-refused-worlds.ts';

/**
 * Where the database refuses: the `at`-th transaction the watched workspace opens while a run is on
 * its way. A write is refused as inside the window, a read as just after the switch, when the route
 * of the process is still the old one.
 */
const gate = vi.hoisted(() => ({ tenantId: '', at: 0, seen: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const step = (tenantId: string, refusal: () => Error) => {
    if (tenantId !== gate.tenantId) return;
    gate.seen += 1;
    if (gate.seen === gate.at) throw refusal();
  };
  real.registerPreCommitCheck((_change, tx) =>
    step(tx.tenantId, () => new real.TenantMovingError(tx.tenantId, 'main')),
  );
  const getTenantDb: typeof real.getTenantDb = (tenantId, ...rest) => {
    const db = real.getTenantDb(tenantId, ...rest);
    const read = db.read.bind(db);
    // The same object: `commitChange` knows it.
    db.read = async (fn) => {
      step(tenantId, () => new real.TenantMovedError(tenantId, 'main', 'elsewhere'));
      return read(fn);
    };
    return db;
  };
  return { ...real, getTenantDb };
});

const SYSTEM = { userId: null, staffId: null, requestId: 'last-attempt-test' };

/** One piece of work a job does: the event names it by its id. */
interface Work {
  id: string;
  /** `done` at its good end, `failed` when it was given up; anything else on the way. */
  state(): Promise<string>;
  /** What time does before the next run: a lease of the run before is over. */
  later?(): Promise<unknown>;
  /** What must hold in the end, beside `done`. */
  once?(): Promise<void>;
}
interface World {
  tenantId: string;
  make(): Promise<Work>;
  /** Stubs of one case. */
  each?(): void;
  close?(): Promise<unknown>;
}
interface Kind {
  job: string;
  /** What the event is, when it is no `job.<name>`. */
  topic?: string;
  what: string;
  open(): Promise<World>;
}

const queue = {
  databaseId: 'main',
  send: async () => newId(),
  complete: async () => true,
  fail: async () => true,
} as unknown as Queue;

/** The last attempt of `job` for the newest event that names `id`, by the real runner. */
async function lastAttempt(world: World, kind: Kind, id: string): Promise<RunOutcome> {
  const [event] = await asMigrator<{ id: string }>(
    world.tenantId,
    `select id::text as id from (
       select id, topic, payload, created_at from tenant.outbox where tenant_id = $1::uuid
       union all
       select id, topic, payload, created_at from tenant.outbox_v2 where tenant_id = $1::uuid) o
      where topic = $2 and position($3 in payload::text) > 0
      order by created_at desc, id desc limit 1`,
    [world.tenantId, kind.topic ?? `job.${kind.job}`, id],
  );
  if (!event) throw new Error(`no event of ${kind.job}`);
  return runJob(
    {
      id: newId(),
      queue: 'automation',
      data: { v: 1, job: kind.job, tenantId: world.tenantId, ref: event.id, n: 0 },
      attempt: 5,
      lastAttempt: true,
      createdOn: new Date(),
    },
    { queue },
  );
}

/** How many steps one case tries, and where each begins; no run of these has as many as all of them. */
const STEPS = 2;
const FIRST_STEPS = Array.from({ length: 20 }, (_, i) => 1 + i * STEPS);

async function shareWorld(kind: 'link' | 'copy'): Promise<World> {
  const each = reportEnv();
  each();
  shares.mailEnv();
  const provider = new shares.Provider();
  await provider.open();
  const ws = await shares.sendWorkspace();
  resetJobs();
  defineScreensShareSend({ cut: shares.wholeScreen });
  registerServerJobs();
  await shares.deal(ws, 'mark');
  return {
    tenantId: ws.tenantId,
    each: () => {
      each();
      shares.mailEnv();
      provider.use();
    },
    async make() {
      const to = [shares.outsider('one'), shares.outsider('two')];
      const id = await (kind === 'link'
        ? shares.shareLink(ws, to)
        : shares.shareCopy(ws, 'mark', to));
      return {
        id,
        state: async () => (await shares.rowOf(ws, id)).state,
        later: () => shares.endLeases(ws, id),
        async once() {
          expect(await shares.statesOf(ws, id)).toEqual(['sent', 'sent']);
          // A mail is known by its key: a second call with it is the same mail.
          const mails = [...provider.out.values()].filter((mail) => to.includes(mail.to));
          expect(mails.map((mail) => mail.to).sort()).toEqual([...to].sort());
        },
      };
    },
    async close() {
      await provider.close();
      await shares.closeSend(ws);
    },
  };
}

const SHEET = newId();
const sheet = pageWithRoot(
  SHEET,
  'x_refused_sheet',
  printBlock(
    'print.document',
    { typeId: DEAL },
    { header: [], body: [printBlock('print.field', { fieldId: NAME })], footer: [] },
  ),
  'Refused sheet',
);

async function outputWorld(make: 'print' | 'report'): Promise<World> {
  const each = reportEnv();
  each();
  const ws = await exportWorkspace([sheet]);
  resetJobs();
  registerServerJobs();
  const userId = ws.members.admin.userId;
  const { store } = await accessOf(ws, userId);
  const deal = await store.create(DEAL, { values: { [NAME]: 'Refused deal', [STAGE]: 'lead' } });
  const printed = () =>
    inChange(ws, async (tx) => {
      const row = await createOutput(tx, {
        userId,
        pageId: SHEET,
        typeId: DEAL,
        recordId: deal.id,
        lang: 'en',
        permVersion: 1,
      });
      await enqueueJob(tx, PRINT_RENDER_JOB, { outputId: row.id });
      return row;
    });
  return {
    tenantId: ws.tenantId,
    each,
    async make() {
      const { id } = await (make === 'print'
        ? printed()
        : requestReport(ws, userId, { queue: true }));
      return { id, state: async () => (await readOutput(ws.db, id))?.state ?? 'gone' };
    },
  };
}

async function collectWorld(): Promise<World> {
  useLocalStore();
  const ws = await intakeWorkspace(['records.csv']);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  resetJobs();
  registerServerJobs();
  return {
    tenantId: ws.tenantId,
    each: useLocalStore,
    async make() {
      const made = await call(ws, ws.members.admin.session, 'intake.projects.create', {
        name: 'Move',
      });
      const { projectId } = made.data as { projectId: string };
      const db = getTenantDb(ws.tenantId);
      await addFile(db, SYSTEM, {
        projectId,
        name: 'a.csv',
        bytes: bytesOf('Id\n1\n'),
        limits: {},
      });
      const runId = await addRun(ws, { projectId, kind: 'collect' });
      await inbox.inChange(db, (tx) => enqueueJob(tx, COLLECT_JOB, { runId }));
      const read = async () => {
        const [run] = await asMigrator<{ state: string }>(
          ws.tenantId,
          `select state from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
          [ws.tenantId, runId],
        );
        return run?.state ?? 'gone';
      };
      return { id: runId, state: read };
    },
  };
}

async function fireWorldOf(): Promise<World> {
  const x = await fireWorld();
  let n = 0;
  return {
    tenantId: x.tenantId,
    async make() {
      n += 1;
      const prefix = `R${n}-`;
      const { id } = await x.schedule(replyOf(rowsOf(prefix, 1)));
      const { nextAt } = await x.row(id);
      if (nextAt === null) throw new Error('nothing is armed');
      setNow(nextAt.toISOString());
      return {
        id,
        async state() {
          const row = await x.row(id);
          if (row.lastFiredAt === null) return 'waits';
          return (await x.imports(id)).length > 0 ? 'done' : 'failed';
        },
        once: async () => expect(await x.imports(id)).toHaveLength(1),
      };
    },
    close: () => x.close(),
  };
}

async function payWorld(work: 'look' | 'refund'): Promise<World> {
  const rig: AppRig = await startPaymentsRig();
  rig.use();
  resetJobs();
  registerServerJobs();
  const shop = await plannedTenant(rig);
  const boss = { userId: newId(), staffId: null, requestId: 'last-attempt-test' };
  const refunds = (paymentId: string) =>
    asMigrator<{ id: string; state: string }>(
      shop.tenantId,
      `select id::text as id, state from tenant.payment_refunds
        where tenant_id = $1::uuid and payment_id = $2::uuid`,
      [shop.tenantId, paymentId],
    );
  return {
    tenantId: shop.tenantId,
    each: () => rig.use(),
    async make() {
      if (work === 'look') {
        const p = await rig.opened(shop);
        // Paid, and Stripe's own message of it is lost.
        await rig.during(() => rig.connect.paySession(p.sessionId));
        const read = async () => {
          const { state, alarm_code: alarm } = await storedPayment(p);
          return alarm ? 'failed' : state === 'paid' ? 'done' : state;
        };
        return { id: p.paymentId, state: read };
      }
      const p = await rig.paid(shop);
      const amountMinor = Number((await storedPayment(p)).received_minor);
      const real = paymentProvider({ budgetMs: 60_000 }) as PaymentProvider;
      const createRefund = async () => {
        throw new PaymentProviderError('unavailable', 'bad_answer', 'createRefund');
      };
      setPaymentProviderForTests({ ...real, createRefund });
      await refundPayment(shop.db, boss, {
        ...{ paymentId: p.paymentId, commandId: newId() },
        amountMinor,
      });
      setPaymentProviderForTests(undefined);
      const [refund] = await refunds(p.paymentId);
      if (!refund) throw new Error('no refund');
      return {
        id: refund.id,
        state: async () => (await refunds(p.paymentId))[0]?.state ?? 'gone',
        async once() {
          expect(rig.refundsAt(p.intentId)).toHaveLength(1);
          expect(rig.totalAt(p.intentId)).toBe(amountMinor);
        },
      };
    },
    close: () => rig.close(),
  };
}

async function stepWorld(): Promise<World> {
  const [ROLE, FLOW, STEP] = [newId(), newId(), newId()];
  const rules = { [DEAL]: { read: { allow: true } } };
  const objects = [
    {
      id: ROLE,
      kind: 'role',
      key: 'x_refused_bot',
      rev: 1,
      body: { name: { en: 'R' }, grants: {}, rules },
    },
    {
      id: FLOW,
      kind: 'workflow',
      key: 'x_refused_flow',
      rev: 1,
      body: {
        name: { en: 'Refused' },
        enabled: true,
        start: STEP,
        trigger: { kind: 'button' },
        runAs: { kind: 'role', roleId: ROLE },
        steps: [{ id: STEP, type: 'condition', when: { formula: '1 = 1' } }],
      },
    },
  ] as unknown as ConfigObject[];
  const ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  resetJobs();
  registerServerJobs();
  return {
    tenantId: ws.tenantId,
    async make() {
      const trigger = { kind: 'button', commandId: newId() };
      const asked = { workflowId: FLOW, trigger, startedBy: null, depth: 1 } as never;
      const run = await startRun(ws.db, null, asked, { runtime: runtimeReader() });
      if (!('runId' in run)) throw new Error(JSON.stringify(run));
      const read = async () => {
        const [row] = await asMigrator<{ status: string }>(
          ws.tenantId,
          'select status from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid',
          [ws.tenantId, run.runId],
        );
        return row?.status ?? 'gone';
      };
      return { id: run.runId, state: read };
    },
  };
}

async function recalcWorld(): Promise<World> {
  const k = await newCase(await corePlan(), 'json');
  const schemaOf = async () => k.current;
  resetJobs();
  registerFormulaRecalcJob({ schemaOf });
  registerServerJobs();
  await insertRecords(k, 3);
  let n = 1;
  return {
    tenantId: k.tenant.tenantId,
    async make() {
      n += 1;
      k.current = schemaWith('json', k.ids, { a: `number * ${n}` });
      const published = { version: n, source: 'publish' };
      await reconcileFormulas(contextOf(k, 'formula.reconcile', 'config.published', published), {
        schemaOf,
      });
      const read = async () => {
        const state = (await formulaStates(k)).get(k.ids.a)?.state ?? 'gone';
        return state === 'ready' ? 'done' : state;
      };
      return { id: k.type.id, state: read };
    },
    close: () => dropTenants([k.tenant.tenantId]),
  };
}

const OPEN = { hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS, enabled: true };

async function inboxWorld(work: 'send' | 'reply'): Promise<World> {
  const t = await inbox.inboxTenant('refused');
  await inbox.grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
  resetJobs();
  registerServerJobs();
  const channel = await inbox.addChannel(t, 'test');
  await inbox.inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(OPEN)],
    );
    await tx.query(
      `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    );
  });
  const transport = new MemoryTestTransport();
  const one = async <R extends Record<string, unknown>>(sql: string, params: unknown[]) =>
    (await inbox.rows<R>(t, sql, params))[0];
  return {
    tenantId: t.tenantId,
    each() {
      sendHooks.testTransport = transport;
      // `later` waits by itself for what is kept.
      sendHooks.takeOver = async () => {};
      replyHooks.now = () => new Date(Date.now() + 6_000);
      inboxModelHooks.writeUsage = async () => {};
      inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
      modelHooks.languageModel = new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text', text: 'We can come by on Monday to look at the roof.' }],
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage: {
            inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 5, text: 5, reasoning: 0 },
          },
          warnings: [],
        }),
      });
    },
    async make() {
      const { messageId } = await stageInbound(t.db, channel, inbox.testMessage({ text: 'Hi?' }));
      await ingestStaged(inbox.jobContext(t, messageId));
      const conversationId = (await inbox.messageRow(t, messageId))?.conversation_id as string;
      if (work === 'reply') {
        const read = async () => {
          const thread = await one<{ handed: boolean }>(
            `select ai_paused_until is not null as handed from tenant.inbox_threads
              where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [conversationId],
          );
          // A turn whose message was not queued is closed too, but nobody is told and it is run anew.
          const answered = await one(
            `select 1 as one from tenant.inbox_ai_turns
              where tenant_id = $1::uuid and conversation_id = $2::uuid and outcome <> 'failed'`,
            [conversationId],
          );
          return thread?.handed ? 'failed' : answered ? 'done' : 'waits';
        };
        return {
          id: conversationId,
          state: read,
          async once() {
            const sent = await inbox.rows<{ n: number }>(
              t,
              `select count(*)::int as n from tenant.inbox_messages
                where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
              [conversationId],
            );
            expect(sent).toEqual([{ n: 1 }]);
          },
        };
      }
      const { store } = await inboxRecords(t.tenantId);
      const text = [1, 2].map((p) => `part ${p}: ${'word '.repeat(300).trim()}`).join('\n\n');
      const said = { conversationId, author: 'ai' as const, text };
      const { messageId: id } = await queueOutbound(t.db, SYSTEM, said, store);
      return {
        id,
        async state() {
          const row = await one<{ state: string }>(
            `select state from tenant.inbox_messages
              where tenant_id = $1::uuid and message_id = $2::uuid`,
            [id],
          );
          return row?.state === 'sent' ? 'done' : (row?.state ?? 'gone');
        },
        later: async () => {
          // What the provider answered is written by itself once the database takes it.
          await vi.waitFor(async () => {
            const parts = await inbox.rows(
              t,
              `select part from tenant.inbox_message_parts
                where tenant_id = $1::uuid and message_id = $2::uuid`,
              [id],
            );
            const out = transport.deliveries.filter((d) => d.conversationId === conversationId);
            expect(parts.length).toBeGreaterThanOrEqual(Math.min(out.length, 1));
          }, 4_000);
          await inbox.inChange(t.db, (tx) =>
            tx.query(
              `update tenant.inbox_messages set updated_at = now() - make_interval(secs => $3)
                where tenant_id = $1::uuid and message_id = $2::uuid and state = 'sending'`,
              [tx.tenantId, id, CLAIM_SECONDS + 1],
            ),
          );
        },
        async once() {
          const out = transport.deliveries.filter((d) => d.conversationId === conversationId);
          expect(out.map((d) => d.idempotencyKey)).toEqual(
            [0, 1].map((p) => `inbox.send:${id}:${p}`),
          );
        },
      };
    },
    async close() {
      sendHooks.testTransport = null;
      sendHooks.takeOver = null;
      replyHooks.now = () => new Date();
      inboxModelHooks.runtime = null;
      inboxModelHooks.writeUsage = async () => {};
      modelHooks.languageModel = null;
    },
  };
}

const PAGE = `<html><head><title>Roofs</title></head><body><main><p>${'We repair and replace roofs in the whole county. '.repeat(20)}</p></main></body></html>`;

async function knowledgeWorld(work: 'crawl' | 'extract'): Promise<World> {
  const t = await knowledgeTenant('refused');
  resetJobs();
  registerServerJobs();
  let n = 0;
  const site = await startSite({
    handler: (_host, path) =>
      path === '/'
        ? {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
            // Another text each time, or the crawl finds nothing new for the extraction.
            body: PAGE.replace('Roofs', `Roofs ${n}`).replace('county', `county ${n}`),
          }
        : { status: 404, body: 'none' },
  });
  setEgressForTests(site.gate);
  const { id } = await addSource(t.db, SYSTEM, { url: SITE_URL });
  const crawl: Kind = { job: KNOWLEDGE_CRAWL_JOB, what: '', open: async () => world };
  const sourceState = async () => {
    const [row] = await knowledgeRows<{ status: string }>(
      t,
      'select status from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid',
      [id],
    );
    return row?.status === 'ready' ? 'done' : (row?.status ?? 'gone');
  };
  const world: World = {
    tenantId: t.tenantId,
    each() {
      setEgressForTests(site.gate);
      extractHooks.usage = async () => {};
      extractHooks.ask = async () => ({
        text: '',
        toolCalls: [{ id: 'c1', name: 'record_facts', input: { facts: [] } }],
        tokens: 10,
      });
    },
    async make() {
      n += 1;
      if (n > 1) await requestCrawl(t.db, SYSTEM, { id });
      if (work === 'crawl') return { id, state: sourceState };
      for (let run = 0; run < 5 && (await sourceState()) !== 'done'; run += 1) {
        await lastAttempt(world, crawl, id);
      }
      return {
        id,
        async state() {
          const [page] = await knowledgeRows<{ code: string | null; done: boolean }>(
            t,
            `select p.error_code as code,
                    exists (select 1 from tenant.outbox o
                             where o.tenant_id = p.tenant_id and o.topic = 'knowledge.page.extracted'
                               and o.created_at > (select max(c.created_at) from tenant.outbox c
                                 where c.tenant_id = p.tenant_id
                                   and c.topic = 'knowledge.page.changed')) as done
               from tenant.knowledge_crawl_pages p
              where p.tenant_id = $1::uuid and p.source_id = $2::uuid`,
            [id],
          );
          return page?.code ? 'failed' : page?.done ? 'done' : 'waits';
        },
      };
    },
    async close() {
      setEgressForTests(null);
      extractHooks.ask = null;
      extractHooks.usage = null;
      await site.close();
    },
  };
  return world;
}

const KINDS: Kind[] = [
  { job: SCREENS_SHARE_SEND_JOB, what: 'the mails of a link', open: () => shareWorld('link') },
  { job: SCREENS_SHARE_SEND_JOB, what: 'the mails of a copy', open: () => shareWorld('copy') },
  { job: PRINT_RENDER_JOB, what: 'a printed document', open: () => outputWorld('print') },
  { job: 'reports.export.pdf', what: 'a report', open: () => outputWorld('report') },
  { job: COLLECT_JOB, what: 'the reading of files', open: collectWorld },
  { job: IMPORT_SCHEDULES_FIRE_JOB, what: 'a scheduled import', open: fireWorldOf },
  { job: 'payments.look', what: 'a look at a payment', open: () => payWorld('look') },
  { job: 'payments.refund.send', what: 'a refund', open: () => payWorld('refund') },
  { job: 'workflows.step', what: 'a step of a workflow', open: stepWorld },
  { job: FORMULA_RECALC_JOB, what: 'the values of a formula', open: recalcWorld },
  { job: INBOX_SEND_JOB, what: 'a message in two parts', open: () => inboxWorld('send') },
  {
    job: INBOX_REPLY_JOB,
    topic: INBOX_MESSAGE_STORED,
    what: 'an answer of the AI',
    open: () => inboxWorld('reply'),
  },
  { job: INBOX_LEADS_ASSESS_JOB, what: 'what a lead said', open: () => leadsWorld('assess') },
  { job: INBOX_LEADS_MERGE_JOB, what: 'two leads of a person', open: () => leadsWorld('merge') },
  { job: INBOX_MEDIA_FETCH_JOB, what: 'a picture of a customer', open: mediaWorld },
  {
    job: KNOWLEDGE_CRAWL_JOB,
    what: 'the reading of a website',
    open: () => knowledgeWorld('crawl'),
  },
  {
    job: KNOWLEDGE_EXTRACT_JOB,
    topic: 'knowledge.page.changed',
    what: 'the facts of a page',
    open: () => knowledgeWorld('extract'),
  },
];

afterAll(closeConnections);

describe.each(KINDS)('$job, $what', (kind) => {
  let world: World;
  const reported = vi.fn();
  beforeAll(async () => {
    world = await kind.open();
  }, 120_000);
  beforeEach(() => {
    world.each?.();
    configureJobs({ report: reported });
    for (const name of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, name).mockImplementation(() => {});
    }
  });
  afterEach(() => {
    Object.assign(gate, { tenantId: '', at: 0, seen: 0 });
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await world?.close?.();
    configureJobs({});
    if (world) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [world.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [world.tenantId]);
      });
    }
    resetJobs();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }, 60_000);

  /** Whether a run was not refused any more: its last transaction was before that step. */
  let over = false;
  let waited = 0;
  /** What was wrong when the refusal came at step `at`; null when all was well. */
  async function wrongAt(at: number): Promise<string | null> {
    const work = await world.make();
    Object.assign(gate, { tenantId: world.tenantId, at, seen: 0 });
    const outcome = await lastAttempt(world, kind, work.id);
    over = gate.seen < at;
    gate.tenantId = '';
    if (!over && outcome === 'again') waited += 1;
    const state = await work.state();
    if (outcome === 'failed' || state === 'failed') return `step ${at}: ${outcome}, ${state}`;
    for (let run = 0; run < 6 && (await work.state()) !== 'done'; run += 1) {
      await work.later?.();
      await lastAttempt(world, kind, work.id);
    }
    if ((await work.state()) !== 'done') return `step ${at}: ${await work.state()} at the end`;
    await work.once?.();
    return null;
  }

  it.each(FIRST_STEPS)(
    'waits and is done once, refused at step %i or the next',
    async (first) => {
      const wrong: (string | null)[] = [];
      for (let at = first; at < first + STEPS && !over; at += 1) wrong.push(await wrongAt(at));
      expect(wrong.filter((text) => text !== null)).toEqual([]);
      expect(reported).not.toHaveBeenCalled();
    },
  );
  it('was refused at every step it has', () => {
    expect(over).toBe(true);
    expect(waited).toBeGreaterThan(1);
  });
});

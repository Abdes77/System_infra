// The `email` step and an address that a lead has from a sender nobody confirmed (TINB4-S08d-3): with
// the setting off, as on every new step, nothing is sent to it and the run says why; on, or on a step
// made before the setting, the mail goes as it always did. The marks are the inbox's own
// (`commitMark`, a member's edit), the runs go through the real jobs.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { recordConversationKeys } from '../../src/inbox/leads/match.ts';
import { commitMark } from '../../src/inbox/leads/unconfirmed.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { runnerOf, type StepRunner } from '../../src/workflows/steps/index.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import {
  addChannel,
  type InboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  testMessage,
} from '../inbox/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  objectOf,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-wf-unconfirmed-'));

const LEAD = objectOf('record_type', 'lead').id;
const TALK = objectOf('record_type', 'inbox_conversation').id;
const L = (key: string) => objectOf('field', key, LEAD).id;
const T = (key: string) => objectOf('field', key, TALK).id;
const C = (key: string) => objectOf('field', key, COMPANY).id;
const actor = { userId: null, staffId: null, requestId: 'wf-email-unconfirmed-test' };
const all = { allow: true };

const BOT = '0190f300-0000-7000-8000-00000000e701';
/** Reads conversations and what a step made, and no lead. */
const TALKS_ONLY = '0190f300-0000-7000-8000-00000000e703';
/** Reads deals and no lead. */
const DEALS_ONLY = '0190f300-0000-7000-8000-00000000e702';
const role = (id: string, key: string, rules: object) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const f = (formula: string) => ({ formula });
const TEAM = 'team@example.test';

type Setting = boolean | undefined;
const mail = (to: string[], setting: Setting, over: object = {}) => ({
  id: newId(),
  type: 'email',
  to: to.map(f),
  ...(setting === undefined ? {} : { sendToUnconfirmed: setting }),
  subject: { en: 'Hello' },
  body: { en: 'We called you.' },
  ...over,
});
const flow = (key: string, steps: { id: string }[], over: object = {}) => ({
  id: newId(),
  kind: 'workflow' as const,
  key: `x_wf_unc_${key}`,
  rev: 1,
  body: {
    name: { en: key },
    enabled: true,
    start: steps[0]?.id,
    trigger: { kind: 'button', typeId: LEAD },
    runAs: { kind: 'role', roleId: BOT },
    steps,
    ...over,
  },
});
const copied = (from = 'email') => {
  const send = mail(['made.email'], false);
  const values = { [C('name')]: f('name'), [C('email')]: f(from) };
  return [
    { id: newId(), type: 'createRecord', typeId: COMPANY, values, saveAs: 'made', next: send.id },
    send,
  ];
};
const FLOWS = {
  off: flow('off', [mail(['email'], false)]),
  on: flow('on', [mail(['email'], true)]),
  before: flow('before', [mail(['email'], undefined)]),
  both: flow('both', [mail(['email', `"${TEAM}"`], false)]),
  upper: flow('upper', [mail(['UPPER(email)'], false)]),
  copied: flow('copied', copied()),
  talk: flow('talk', [mail(['lead.email'], false)], { trigger: { kind: 'button', typeId: TALK } }),
  writer: flow('writer', [mail(['customer_email'], false)], {
    trigger: { kind: 'button', typeId: TALK },
  }),
  blindTalk: flow('blind_talk', [mail(['customer_email'], false)], {
    trigger: { kind: 'button', typeId: TALK },
    runAs: { kind: 'role', roleId: TALKS_ONLY },
  }),
  company: flow('company', [mail(['email'], false)], {
    trigger: { kind: 'button', typeId: COMPANY },
  }),
  named: flow('named', [mail(['address'], false)]),
  near: flow('near', [mail([`"near-${TEAM}"`, `IF(name = "", "", "${TEAM}")`], false)]),
  oldCopy: flow('old_copy', copied('old.email'), {
    trigger: { kind: 'record', typeId: LEAD, on: ['updated'], fields: [L('email')] },
  }),
  old: flow('old', [mail(['old.email'], false)], {
    trigger: { kind: 'record', typeId: LEAD, on: ['updated'], fields: [L('email')] },
  }),
  blind: flow('blind', [mail(['"someone@example.test"'], false)], {
    runAs: { kind: 'role', roleId: DEALS_ONLY },
  }),
};

let ws: Workspace;
let inbox: RecordStore;
let sales: RecordStore;
const app = testApp();

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    role(BOT, 'x_wf_unc_bot', {
      [LEAD]: { read: all },
      [TALK]: { read: all },
      [COMPANY]: { read: all, create: all },
    }),
    role(TALKS_ONLY, 'x_wf_unc_talks', { [TALK]: { read: all } }),
    role(DEALS_ONLY, 'x_wf_unc_deals', { [DEAL]: { read: all } }),
    ...(Object.values(FLOWS) as unknown as ConfigObject[]),
  ]);
  await overrideFeatures(ws.tenantId, {
    'workflows.core': true,
    'inbox.core': true,
    builder: true,
  });
  const schema = await publishedSchema(ws.tenantId);
  await bindInbox(ws.db, actor, schema);
  const map = readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8');
  await bindLeads(ws.db, actor, schema, JSON.parse(map) as LeadMap);
  inbox = (await inboxRecords(ws.tenantId)).store;
  const user = { kind: 'user' as const, userId: ws.members.admin.userId, roleId: null };
  sales = (await principalOf(ws.db, user, 'wf-email-unconfirmed-test')).store;
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

type Values = Parameters<RecordStore['create']>[1]['values'];
const address = () => `lead-${newId()}@example.test`;
/** A lead whose email the inbox wrote, marked as from a sender nobody confirmed when `marked`. */
async function leadWith(email: string, marked = true) {
  const values = { [L('name')]: 'Vera', [L('status')]: 'new' } as Values;
  const made = await inbox.create(LEAD, { values });
  if (marked) await commitMark(ws.db, actor, { id: made.id, typeId: LEAD }, L('email'));
  return inbox.update(LEAD, made.id, {
    expectedVersion: made.version,
    values: { [L('email')]: email } as Values,
  });
}
/** A visitor of the website chat, as the inbox takes them in: `email` is what they typed into its form. */
const visitor = (email: string | null, phone: string | null = null) =>
  arrives('widget', { name: 'Vera', email, phone });
async function arrives(kind: 'widget' | 'whatsapp', input: MessageInput) {
  const tenant = { tenantId: ws.tenantId, db: ws.db } as InboxTenant;
  const channel = await addChannel(tenant, kind);
  const message = { ...testMessage(input), channel: kind };
  const { messageId } = await stageInbound(ws.db, channel, message);
  await ingestStaged(jobContext(tenant, messageId));
  const [row] = await asOwner((tx) =>
    tx.query<{ talk: string; identity: string; lead: string }>(
      `select m.conversation_id as talk, i.id as identity, i.lead_id as lead
         from tenant.inbox_messages m
         join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
         join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = t.identity_id
        where m.tenant_id = $1 and m.message_id = $2`,
      [ws.tenantId, messageId],
    ),
  );
  if (!row) throw new Error('the message is not stored');
  return row;
}
/** One person of the lead writes in the conversation from `email`: `proven`, the state of a mail that proves them. */
async function writes(
  email: string,
  conversationId: string,
  leadId: string,
  proven: 'stored' | 'staged' | null,
): Promise<string> {
  const [identity, channel, messageId] = [newId(), newId(), newId()];
  await asOwner(async (tx) => {
    await tx.query(
      `insert into tenant.inbox_identities (tenant_id, id, channel_id, external_id, channel_kind, lead_id)
       values ($1, $2, $3, $4, 'email', $5)`,
      [ws.tenantId, identity, channel, email, leadId],
    );
    await tx.query(
      `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id)
       values ($1, 'email', $2, $3, $4)`,
      [ws.tenantId, email, identity, leadId],
    );
    await tx.query(
      `insert into tenant.inbox_threads (tenant_id, conversation_id, type_id, channel_id, identity_id)
       values ($1, $2, $3, $4, $5)`,
      [ws.tenantId, conversationId, TALK, channel, identity],
    );
    await tx.query(
      `insert into tenant.inbox_messages (tenant_id, message_id, type_id, conversation_id, channel_id,
              direction, state, command_id, received_at, sender_proven, seq)
       values ($1, $2, $3, $4, $5, 'in', $6, gen_random_uuid(), now(), $7, $8)`,
      [
        ...[ws.tenantId, messageId, objectOf('record_type', 'inbox_message').id, conversationId],
        ...[channel, proven ?? 'stored', proven !== null, proven === 'staged' ? null : 1],
      ],
    );
  });
  return messageId;
}
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

function asOwner<R>(fn: (tx: SqlRunner) => Promise<R>): Promise<R> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ query: (sql, params) => c.query(sql, params) } as SqlRunner);
    await c.query('commit');
    return out;
  });
}
const emailsToday = async () => {
  const [row] = await asOwner((tx) =>
    tx.query<{ n: number }>(
      `select coalesce(sum(emails), 0)::int as n from tenant.workflow_usage where tenant_id = $1`,
      [ws.tenantId],
    ),
  );
  return Number(row?.n);
};
/** The run of `flow` for the record, to its end: as the run history shows it to an administrator. */
async function runOf(key: keyof typeof FLOWS, recordId: string) {
  const result = await startRun(
    ws.db,
    null,
    {
      workflowId: FLOWS[key].id,
      trigger: { kind: 'button', recordId, commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
  await runJobs();
  return shown(result.runId);
}
async function shown(runId: string) {
  const res = await answer<{
    run: { status: string; errorCode: string | null };
    steps: { type: string; status: string; output: Record<string, unknown> }[];
  }>(app.as(ws.members.admin.session, ws.host).call('workflows.runGet', { runId }));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const { run, steps } = res.data;
  return { status: run.status, email: steps.find((s) => s.type === 'email')?.output.email };
}
const got = async (to: string) => (await readFakeInbox(to)).length;

describe('an address of a lead that nobody confirmed', () => {
  it('off: gets nothing, the run goes on and says why, and nothing is counted', async () => {
    const to = address();
    const lead = await leadWith(to);
    const before = await emailsToday();
    expect(await runOf('off', lead.id)).toEqual({ status: 'done', email: 'unconfirmed' });
    expect(await got(to)).toBe(0);
    expect(await emailsToday()).toBe(before);
  }, 30_000);

  it('on, and on a step made before the setting: is sent as before', async () => {
    for (const key of ['on', 'before'] as const) {
      const to = address();
      const lead = await leadWith(to);
      expect(await runOf(key, lead.id), key).toEqual({ status: 'done', email: 'sent' });
      expect(await got(to), key).toBe(1);
    }
  }, 30_000);

  it('off: a confirmed address is sent to, and one a member wrote', async () => {
    const to = address();
    expect((await runOf('off', (await leadWith(to, false)).id)).email).toBe('sent');
    expect(await got(to)).toBe(1);

    const lead = await leadWith(address());
    const own = address();
    await sales.update(LEAD, lead.id, {
      expectedVersion: lead.version,
      values: { [L('email')]: own } as Values,
    });
    expect((await runOf('off', lead.id)).email).toBe('sent');
    expect(await got(own)).toBe(1);
  }, 30_000);

  it('off: the other addresses of the step get the mail, and the run names the one left out', async () => {
    const to = address();
    const before = await got(TEAM);
    expect(await runOf('both', (await leadWith(to)).id)).toEqual({
      status: 'done',
      email: 'unconfirmed',
    });
    expect(await got(to)).toBe(0);
    expect(await got(TEAM)).toBe(before + 1);
  }, 30_000);

  it('off: is found however the step comes to it', async () => {
    // In another letter case, and in a record a step before it copied it to.
    for (const key of ['upper', 'copied'] as const) {
      const to = address();
      expect((await runOf(key, (await leadWith(to)).id)).email, key).toBe('unconfirmed');
      expect((await got(to)) + (await got(to.toUpperCase())), key).toBe(0);
    }
    // Through the conversation of the lead, by its reference and by the writer's own address.
    for (const key of ['talk', 'writer'] as const) {
      const to = address();
      const lead = await leadWith(to);
      const talk = await inbox.create(TALK, {
        values: {
          [T('subject')]: 'Roof',
          [T('status')]: 'open',
          [T('lead')]: lead.id,
          [T('customer_email')]: to,
        } as Values,
      });
      expect((await runOf(key, talk.id)).email, key).toBe('unconfirmed');
      expect(await got(to), key).toBe(0);
    }
  }, 60_000);

  /** The email of the step of the newest run of a flow a change of the lead started. */
  const newest = async (key: keyof typeof FLOWS, leadId: string) => {
    const [run] = await asOwner((tx) =>
      tx.query<{ id: string }>(
        `select id from tenant.workflow_runs where tenant_id = $1 and workflow_id = $2
            and record_id = $3 order by started_at desc limit 1`,
        [ws.tenantId, FLOWS[key].id, leadId],
      ),
    );
    return (await shown(run?.id as string)).email;
  };
  const changeEmail = async (lead: { id: string }, to: string) => {
    const now = await sales.get(LEAD, lead.id);
    await sales.update(LEAD, lead.id, {
      expectedVersion: now?.version as number,
      values: { [L('email')]: to } as Values,
    });
  };

  it('off: the address the lead had before a change is judged as it was, also a copy of it', async () => {
    for (const marked of [true, false]) {
      const to = address();
      const lead = await leadWith(to, marked);
      await runJobs();
      await changeEmail(lead, address());
      await runJobs();
      const said = marked ? 'unconfirmed' : 'sent';
      expect(await newest('old', lead.id), String(marked)).toBe(said);
      expect(await newest('oldCopy', lead.id), String(marked)).toBe(said);
      expect(await got(to), String(marked)).toBe(marked ? 0 : 2);
    }
  }, 60_000);

  it('off: the writer of a conversation nobody confirmed, whatever the lead says by now', async () => {
    const [to, proven] = [address(), address()];
    const lead = await leadWith(address(), false);
    const talkOf = (email: string) =>
      inbox.create(TALK, {
        values: {
          [T('subject')]: 'Roof',
          [T('status')]: 'open',
          [T('lead')]: lead.id,
          [T('customer_email')]: email,
        } as Values,
      });
    const [forged, real, coming] = [await talkOf(to), await talkOf(proven), address()];
    await writes(to, forged.id, lead.id, null);
    await writes(proven, real.id, lead.id, 'stored');
    // Also as a role that reads no lead.
    for (const key of ['writer', 'blindTalk'] as const) {
      expect((await runOf(key, forged.id)).email, key).toBe('unconfirmed');
      expect((await runOf(key, real.id)).email, key).toBe('sent');
    }
    expect(await got(to)).toBe(0);
    expect(await got(proven)).toBe(2);

    // The mail that proves the writer is being taken in: the step is run again once it is.
    const talk = await talkOf(coming);
    const messageId = await writes(coming, talk.id, lead.id, 'staged');
    const runner = runnerOf('email') as StepRunner;
    const failures: string[] = [];
    setTestStepRunner('email', async (ctx) => {
      try {
        return await runner(ctx);
      } catch (error) {
        failures.push((error as Error).name);
        await asOwner((tx) =>
          tx.query(
            `update tenant.inbox_messages set state = 'stored', seq = 1
              where tenant_id = $1 and message_id = $2`,
            [ws.tenantId, messageId],
          ),
        );
        throw error;
      }
    });
    try {
      expect((await runOf('writer', talk.id)).email).toBe('sent');
    } finally {
      clearTestStepRunners();
    }
    expect(failures).toEqual(['SenderPendingError']);
    expect(await got(coming)).toBe(1);

    // Never taken in: the last attempt leaves the address out.
    const never = address();
    const stuck = await talkOf(never);
    await writes(never, stuck.id, lead.id, 'staged');
    expect(await runOf('writer', stuck.id)).toEqual({ status: 'done', email: 'unconfirmed' });
  }, 60_000);

  it('off: an address somebody only wrote in a text is neither theirs nor taken from others', async () => {
    const wrote = (email: string, leadId: string, by: string) =>
      asOwner((tx) =>
        tx.query(
          `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id, source)
           select tenant_id, 'email', $2, id, lead_id, 'conversation' from tenant.inbox_identities
            where tenant_id = $1 and lead_id = $3 and external_id = $4`,
          [ws.tenantId, email, leadId, by],
        ),
      );
    // A proven person names the marked address of the lead: it stays unconfirmed.
    const [to, proven] = [address(), address()];
    const lead = await leadWith(to);
    await writes(proven, newId(), lead.id, 'stored');
    await wrote(to, lead.id, proven);
    expect((await runOf('off', lead.id)).email).toBe('unconfirmed');
    expect(await got(to)).toBe(0);

    // Somebody nobody proved names the address a member put on the lead, and takes it for a name.
    const [boss, outsider] = [address(), address()];
    const other = await leadWith(outsider);
    await commitMark(ws.db, actor, { id: other.id, typeId: LEAD }, L('name'));
    await inbox.update(LEAD, other.id, {
      expectedVersion: other.version,
      values: { [L('name')]: boss, [L('address')]: boss } as Values,
    });
    await writes(outsider, newId(), other.id, null);
    await wrote(boss, other.id, outsider);
    expect((await runOf('named', other.id)).email).toBe('sent');
    expect(await got(boss)).toBe(1);
  }, 30_000);

  it('off: what a website visitor typed is no confirmed address; on, and on an older step, it is sent to', async () => {
    const to = address();
    const { lead, talk } = await visitor(to);
    expect((await inbox.get(LEAD, lead))?.values[L('email')]).toBe(to);
    for (const [key, id] of [
      ['off', lead],
      ['copied', lead],
      ['talk', talk],
      ['writer', talk],
    ] as const) {
      expect(await runOf(key, id), key).toEqual({ status: 'done', email: 'unconfirmed' });
    }
    expect(await got(to)).toBe(0);
    for (const key of ['on', 'before'] as const) {
      expect(await runOf(key, lead), key).toEqual({ status: 'done', email: 'sent' });
    }
    expect(await got(to)).toBe(2);
  }, 60_000);

  it('off: so is one they wrote in the chat and the inbox put on the lead', async () => {
    const to = address();
    const { lead, identity } = await visitor(null);
    await inChange(ws.db, (tx) =>
      recordConversationKeys(tx, {
        leadId: lead,
        identityId: identity,
        keys: [{ kind: 'email', value: to }],
      }),
    );
    const row = await inbox.get(LEAD, lead);
    await inbox.update(LEAD, lead, {
      expectedVersion: row?.version as number,
      values: { [L('email')]: to } as Values,
    });
    expect((await runOf('off', lead)).email).toBe('unconfirmed');
    expect((await runOf('on', lead)).email).toBe('sent');
    expect(await got(to)).toBe(1);
    // Also once a member has put another one in its place.
    await runJobs();
    await changeEmail({ id: lead }, address());
    await runJobs();
    expect(await newest('old', lead)).toBe('unconfirmed');
    expect(await got(to)).toBe(1);
  }, 30_000);

  it('off: a visitor who types what a known person gave takes nothing from that person', async () => {
    const [to, phone] = [address(), '+15125550147'];
    const person = await arrives('whatsapp', { name: 'Walt', phone });
    await inChange(ws.db, (tx) =>
      recordConversationKeys(tx, {
        leadId: person.lead,
        identityId: person.identity,
        keys: [{ kind: 'email', value: to }],
      }),
    );
    const row = await inbox.get(LEAD, person.lead);
    await inbox.update(LEAD, person.lead, {
      expectedVersion: row?.version as number,
      values: { [L('email')]: to } as Values,
    });
    expect((await runOf('off', person.lead)).email).toBe('sent');
    expect((await visitor(to, phone)).lead).toBe(person.lead);
    expect.soft((await runOf('off', person.lead)).email).toBe('sent');
    // Nor the address the lead had before, which two flows send to.
    await runJobs();
    await changeEmail({ id: person.lead }, address());
    await runJobs();
    expect.soft(await newest('old', person.lead)).toBe('sent');
    expect(await newest('oldCopy', person.lead)).toBe('sent');
    expect(await got(to)).toBe(4);
  }, 60_000);

  it('off: it is confirmed as any other: by a mail that proves it, a merge, or a member', async () => {
    // The same address proved itself on the lead.
    const proven = address();
    const one = await visitor(proven);
    await writes(proven, newId(), one.lead, 'stored');
    // A member's merge said who the visitor is.
    const merged = address();
    const two = await visitor(merged);
    await asOwner((tx) =>
      tx.query(
        `insert into tenant.inbox_identity_confirmations
           (tenant_id, suggestion_id, identity_id, from_lead_id, confirmed_by)
         values ($1, gen_random_uuid(), $2, $3, $4)`,
        [ws.tenantId, two.identity, two.lead, ws.members.admin.userId],
      ),
    );
    // A member wrote it on the lead themselves, over another one.
    const typed = address();
    const three = await visitor(address());
    await changeEmail({ id: three.lead }, typed);
    for (const [to, { lead }] of [
      [proven, one],
      [merged, two],
      [typed, three],
    ] as const) {
      expect((await runOf('off', lead)).email).toBe('sent');
      expect(await got(to)).toBe(1);
    }
  }, 60_000);

  it('off: a deleted lead confirms nothing, and a lead type of before fails no run', async () => {
    const to = address();
    const lead = await leadWith(to);
    await writes(to, newId(), lead.id, null);
    // The lead goes once the step before has copied its address.
    const runner = runnerOf('email') as StepRunner;
    setTestStepRunner('email', async (ctx) => {
      const now = await sales.get(LEAD, lead.id);
      if (now) await sales.remove(LEAD, lead.id, { expectedVersion: now.version });
      return runner(ctx);
    });
    try {
      expect((await runOf('copied', lead.id)).email).toBe('unconfirmed');
    } finally {
      clearTestStepRunners();
    }
    expect(await got(to)).toBe(0);

    const bound = (typeId: string) =>
      asOwner((tx) =>
        tx.query(
          `update tenant.inbox_settings
              set lead_binding = jsonb_set(lead_binding, '{typeId}', to_jsonb($2::text))
            where tenant_id = $1`,
          [ws.tenantId, typeId],
        ),
      );
    const own = address();
    const firm = await sales.create(COMPANY, {
      values: { [C('name')]: 'Firm', [C('email')]: own } as Values,
    });
    const theirs = address();
    const real = await leadWith(theirs, false);
    await writes(theirs, newId(), real.id, null);
    await bound(COMPANY);
    try {
      expect(await runOf('company', firm.id)).toEqual({ status: 'done', email: 'sent' });
      // The inbox's own leads are judged all the same, by who wrote.
      expect(await runOf('off', real.id)).toEqual({ status: 'done', email: 'unconfirmed' });
    } finally {
      await bound(LEAD);
    }
  }, 60_000);

  it('off: a lead cannot silence an address that is not its own', async () => {
    // One that only begins or ends alike, and the team's own, which the writer took for a name.
    const lead = await leadWith(TEAM);
    const before = [await got(TEAM), await got(`near-${TEAM}`)];
    expect(await runOf('near', lead.id)).toEqual({ status: 'done', email: 'sent' });
    expect([await got(TEAM), await got(`near-${TEAM}`)]).toEqual(before.map((n) => n + 1));
    // The confirmed address of a lead whose marked name is the same text.
    const to = address();
    const named = await leadWith(to, false);
    await commitMark(ws.db, actor, { id: named.id, typeId: LEAD }, L('name'));
    await inbox.update(LEAD, named.id, {
      expectedVersion: named.version,
      values: { [L('name')]: to } as Values,
    });
    expect((await runOf('off', named.id)).email).toBe('sent');
  }, 30_000);

  it('off: an address the step holds itself needs no record the run can read', async () => {
    const lead = await leadWith(address());
    expect((await runOf('blind', lead.id)).email).toBe('sent');
  }, 30_000);
});

describe('builder.draftApply', () => {
  type Draft = { rev: number; doc: { objects: { id: string; body?: { steps: object[] } }[] } };
  const call = async (path: string, input?: unknown) => {
    const res = await answer<Draft & { draft: Draft }>(
      app.as(ws.members.admin.session, ws.host).call(path, input),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  const apply = async (ops: object[]) => {
    const { draft } = await call('builder.draftGet');
    await call('builder.draftApply', { expectedRev: draft.rev, ops });
    const after = (await call('builder.draftGet')).draft.doc.objects;
    return (id: string) =>
      after
        .find((o) => o.id === id)
        ?.body?.steps.map((s) => (s as { sendToUnconfirmed?: boolean }).sendToUnconfirmed);
  };

  it('a new workflow and a new step are off, a step from before stays as it is', async () => {
    const { rev: _rev, ...added } = flow('added', [mail(['email'], undefined)]);
    const { id, body } = FLOWS.before;
    const [first] = body.steps;
    const next = mail(['email'], undefined);
    const stepsOf = await apply([
      { op: 'add', object: added },
      { op: 'update', id, body: { ...body, steps: [{ ...first, next: next.id }, next] } },
    ]);
    expect(stepsOf(added.id)).toEqual([false]);
    expect(stepsOf(id)).toEqual([undefined, false]);
    // A client that does not know the setting writes the workflow again.
    const again = await apply([{ op: 'update', id: added.id, body: added.body }]);
    expect(again(added.id)).toEqual([false]);
  }, 30_000);
});

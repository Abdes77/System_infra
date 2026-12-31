// To whom `inbox.leads.assessment.get` says which facts of a lead nobody confirmed (TINB4S08j;
// docs/ARCHITECTURE.md, "What an email's sender proves"). It says something about who wrote to the
// company, so it goes with the messages: null, "not told", for a member who may read no message or from
// whom their text is hidden, and never an empty list, which would say that every fact is confirmed.
//
// Three leads with the same values: one with marked facts, one a proven sender wrote, and one without a
// message. The mover holds one role of the workspace's own at a time.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { ForbiddenError, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { leadAssessment } from '../../src/inbox/leads/api.ts';
import { bindLeads, type LeadBinding, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { commitMark } from '../../src/inbox/leads/unconfirmed.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  jobContext,
  rows,
  unique,
} from '../inbox/support.ts';
import { answer, crmWorkspace, objectOf, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const LEAD = objectOf('record_type', 'lead').id;
const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const BODY = objectOf('field', 'body', MESSAGE).id;
const BUDGET = objectOf('field', 'budget', LEAD).id;
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const read = { read: { allow: true } };
const role = (key: string, rules: Record<string, unknown>) =>
  ({
    id: newId(),
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as unknown as ConfigObject;
/** Reads the leads and their conversations, and no message. */
const NO_MESSAGE = role('x_unconfirmed_no_message', { [LEAD]: read, [CONVERSATION]: read });
/** Reads the leads and nothing else of the inbox. */
const LEAD_ONLY = role('x_unconfirmed_lead_only', { [LEAD]: read });
/** Reads every message without its text. */
const NO_TEXT = role('x_unconfirmed_no_text', {
  [LEAD]: read,
  [CONVERSATION]: read,
  [MESSAGE]: { ...read, fields: { [BODY]: 'hidden' } },
});
/** Reads the messages that are their own, which none of the customers' is. */
const OWN_MESSAGES = role('x_unconfirmed_own', {
  [LEAD]: read,
  [CONVERSATION]: read,
  [MESSAGE]: {
    read: {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
    },
  },
});
/** Reads the leads and the messages, and no conversation. */
const NO_CONVERSATION = role('x_unconfirmed_no_conversation', { [LEAD]: read, [MESSAGE]: read });
/** Reads the messages, and a lead without its budget. */
const NO_BUDGET = role('x_unconfirmed_no_budget', {
  [LEAD]: { ...read, fields: { [BUDGET]: 'hidden' } },
  [CONVERSATION]: read,
  [MESSAGE]: read,
});

const system = { userId: null, staffId: null, requestId: 'inbox-unconfirmed-rights' };
// The mover's roles are read again at every call.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let t: InboxTenant;
let lead: LeadBinding;
let mail: StageChannel;

const LEADS = ['marked', 'unmarked', 'without a message'] as const;
const leadIds = {} as Record<(typeof LEADS)[number], string>;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    ...[NO_MESSAGE, LEAD_ONLY, NO_TEXT, OWN_MESSAGES, NO_CONVERSATION, NO_BUDGET],
  ]);
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, ['inbox.core', 'inbox.ai.leads']);
  const schema = await publishedSchema(tenantId);
  t = { tenantId, db, schema, bindings: await bindInbox(db, system, schema) };
  lead = await bindLeads(db, system, schema, leadMap);
  mail = await addChannel(t, 'email');

  leadIds.marked = await byEmail(false);
  leadIds.unmarked = await byEmail(true);
  const { store } = await inboxRecords(tenantId);
  leadIds['without a message'] = (
    await store.create(LEAD, {
      values: { [fieldOf('name')]: 'Pat', [lead.statusFieldId]: 'new' },
    })
  ).id;
  // As an assessment writes them: the marks, then the values.
  for (const key of ['name', 'budget'] as const) {
    await commitMark(db, system, { id: leadIds.marked, typeId: LEAD }, fieldOf(key));
  }
  // The same facts on the three, so an answer can differ only by what is said beside them.
  for (const id of Object.values(leadIds)) {
    const row = await store.get(LEAD, id);
    await store.update(LEAD, id, {
      expectedVersion: row?.version as number,
      values: {
        [fieldOf('name')]: 'Pat',
        [fieldOf('email')]: null,
        [fieldOf('service')]: 'roof repair',
        [fieldOf('budget')]: { amount: 500_000, currency: 'USD' },
      },
    });
  }
}, 60_000);

const fieldOf = (key: keyof LeadBinding['fields']) => lead.fields[key] as string;

/** An email of somebody new comes in; their lead. */
async function byEmail(senderProven: boolean): Promise<string> {
  const from = `${unique('pat-')}@example.test`;
  const { messageId } = await stageInbound(t.db, mail, {
    ...emailMessage({ from, name: 'Pat', thread: null }),
    metadata: senderProven ? { senderProven } : {},
  });
  await ingestStaged(jobContext(t, messageId));
  const [row] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  return row?.lead_id as string;
}

interface Assessment {
  leadId: string;
  values: Record<string, unknown>;
  unconfirmed: string[] | null;
}
/** What the mover, holding `held` alone, is answered of each of the three leads. */
async function asked(held: ConfigObject | null) {
  if (held) await setUserRoles(ws.db, system, ws.mover.userId, [held.id]);
  const { session } = held ? ws.mover : ws.members.admin;
  const told = {} as Record<(typeof LEADS)[number], string[] | null>;
  const answers: unknown[] = [];
  for (const which of LEADS) {
    const res = await answer<Assessment>(
      app.as(session, ws.host).call('inbox.leads.assessment.get', { leadId: leadIds[which] }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { leadId, ...said } = res.data;
    expect(leadId).toBe(leadIds[which]);
    expect(said).toHaveProperty('unconfirmed');
    told[which] = said.unconfirmed && [...said.unconfirmed].sort();
    answers.push(said);
  }
  return { told, answers };
}

describe('unconfirmed of an assessment', () => {
  it('names the marked facts to who sees the lead and the messages, and none of another lead', async () => {
    const { told, answers } = await asked(null);
    expect(told).toEqual({ marked: ['budget', 'name'], unmarked: [], 'without a message': [] });
    // The three leads differ in nothing else.
    const [marked, ...others] = answers as Assessment[];
    for (const other of others) expect(other).toEqual({ ...marked, unconfirmed: [] });
  });

  it.each([
    ['no message', NO_MESSAGE],
    ['nothing of the inbox but the lead', LEAD_ONLY],
    ['the messages without their text', NO_TEXT],
  ])('is null, the same on every lead, for who reads %s', async (_, held) => {
    const { told, answers } = await asked(held);
    expect(told).toEqual({ marked: null, unmarked: null, 'without a message': null });
    // The facts are theirs to see; that somebody did not confirm them they are not told, nor that they
    // are not told something: the three answers are one.
    expect((answers[0] as Assessment).values).toMatchObject({
      name: 'Pat',
      service: 'roof repair',
    });
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('is the list for who reads some messages only, also where the lead has none of them', async () => {
    const { told } = await asked(OWN_MESSAGES);
    expect(told).toEqual({ marked: ['budget', 'name'], unmarked: [], 'without a message': [] });
    // No message of the lead is theirs. A null for that would tell them that there is one.
    const timeline = await answer<{ items: unknown[] }>(
      app.as(ws.mover.session, ws.host).call('inbox.leads.timeline', { leadId: leadIds.marked }),
    );
    expect(timeline).toMatchObject({ status: 200, data: { items: [] } });
  });

  it('is the list for who reads the messages and no conversation: the text is theirs to read', async () => {
    const { told } = await asked(NO_CONVERSATION);
    expect(told).toEqual({ marked: ['budget', 'name'], unmarked: [], 'without a message': [] });
    const { status, data } = await answer<{ rows: { values: Record<string, unknown> }[] }>(
      app.as(ws.mover.session, ws.host).call('records.list', { typeId: MESSAGE }),
    );
    expect(status).toBe(200);
    expect(data.rows.length).toBeGreaterThan(0);
    for (const row of data.rows) expect(row.values[BODY]).toEqual(expect.any(String));
  });

  it('does not name a fact whose field is hidden', async () => {
    const { told, answers } = await asked(NO_BUDGET);
    expect(told).toEqual({ marked: ['name'], unmarked: [], 'without a message': [] });
    expect(JSON.stringify(answers)).not.toContain('budget');
  });
});

describe('what the question costs', () => {
  /** The calls of the record store and the reads of the inbox's own rows, for each of the leads. */
  async function costs(refuses: boolean) {
    const { store, bindings } = await inboxRecords(t.tenantId);
    const out: { calls: string[]; reads: number; told: boolean }[] = [];
    for (const which of LEADS) {
      const calls: string[] = [];
      let reads = 0;
      // Over an object of its own: the store is frozen, and a proxy may not change what a frozen one has.
      const counted = new Proxy({} as typeof store, {
        get: (_, name) => {
          const method = Reflect.get(store, name) as (...args: unknown[]) => unknown;
          return (...args: unknown[]) => {
            calls.push(String(name));
            if (refuses && name === 'list') return Promise.reject(new ForbiddenError());
            return method.apply(store, args);
          };
        },
      });
      const db: TenantDb = {
        tenantId: t.tenantId,
        read: (fn) => {
          reads += 1;
          return t.db.read(fn);
        },
      };
      const caller = { db, store: counted, actor: system } as Parameters<typeof leadAssessment>[0];
      const { unconfirmed } = await leadAssessment(caller, bindings, leadIds[which]);
      out.push({ calls, reads, told: unconfirmed !== null });
    }
    return out;
  }

  it('is one read of the store, on a lead without a mark too', async () => {
    for (const { calls, told } of await costs(false)) {
      expect(told).toBe(true);
      expect(calls.filter((name) => name === 'list')).toHaveLength(1);
    }
  });

  it('is the same on every lead for who is not told, whose marks are not read', async () => {
    const [marked, unmarked, without] = await costs(true);
    expect(marked).toMatchObject({ calls: ['get', 'list'], told: false });
    expect(unmarked).toEqual(marked);
    expect(without).toEqual(marked);
  });
});

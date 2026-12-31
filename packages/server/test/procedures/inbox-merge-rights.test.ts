// What a member's merge asks of their rights (F-TINB4-14, the review before the merge of the track):
// `inbox.leads.merge` and `inbox.leads.suggestions.accept` write the lead's status, the reference to the
// kept lead and the lead of every conversation that moves, through the inbox's system store, so who may
// not write one of those themselves is refused, and nothing is written. The rule stands in
// `../../src/inbox/leads/merge-rights.ts`. A value of the merged lead that the member may not write on
// the kept one stays where it is, on the merged lead.
//
// The mover holds one role after the other; `sales` is the CRM template's own, which updates what it owns
// and works in conversations the ingest made, which nobody owns.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ForbiddenError } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type RecordRow,
} from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { type LeadBinding, readLeadBinding } from '../../src/inbox/leads/binding.ts';
import { suggestMerge } from '../../src/inbox/leads/match.ts';
import { mergeLeads } from '../../src/inbox/leads/merge.ts';
import { assertMayMerge } from '../../src/inbox/leads/merge-rights.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  rows,
  testMessage,
  unique,
} from '../inbox/support.ts';
import { answer, crmWorkspace, type Member, objectOf, type Workspace } from './support.ts';

const LEAD = objectOf('record_type', 'lead').id;
const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const leadField = (key: string) => objectOf('field', key, LEAD).id;
const conversationField = (key: string) => objectOf('field', key, CONVERSATION).id;
const yes = { allow: true };
const onlyWhen = (left: string, right: object) => ({
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: left }, right } },
});
const lead = (fields: object) => ({ lead: { fields } });
const conversation = (rule: object) => ({ conversation: rule });
const message = (rule: object) => ({ message: rule });

/**
 * What each role adds to, or takes from, the read and update rights on leads and conversations and the
 * read right on messages.
 */
const RIGHTS = {
  all: {},
  statusReadonly: lead({ [leadField('status')]: 'readonly' }),
  statusHidden: lead({ [leadField('status')]: 'hidden' }),
  mergedIntoReadonly: lead({ [leadField('merged_into')]: 'readonly' }),
  mergedIntoHidden: lead({ [leadField('merged_into')]: 'hidden' }),
  noConversations: conversation({ read: { allow: false }, update: { allow: false } }),
  updatesUnread: conversation({ read: { allow: false }, update: { allow: true } }),
  noMessages: message({ read: { allow: false } }),
  textHidden: message({ fields: { [objectOf('field', 'body', MESSAGE).id]: 'hidden' } }),
  readsConversations: conversation({ update: { allow: false } }),
  conversationLeadReadonly: conversation({ fields: { [conversationField('lead')]: 'readonly' } }),
  conversationLeadHidden: conversation({ fields: { [conversationField('lead')]: 'hidden' } }),
  updatesTestOnly: conversation({
    update: onlyWhen(conversationField('channel'), { value: 'test' }),
  }),
  seesTestOnly: conversation({ read: onlyWhen(conversationField('channel'), { value: 'test' }) }),
  updatesOwn: conversation({ update: onlyWhen('ownerId', { var: 'user.id' }) }),
  // Sets no budget and no phone, and does not see the address.
  fewFields: lead({
    [leadField('budget')]: 'readonly',
    [leadField('phone')]: 'readonly',
    [leadField('address')]: 'hidden',
    [leadField('last_message_preview')]: 'readonly',
  }),
  serviceReadonly: lead({ [leadField('service')]: 'readonly' }),
  messagesOwn: message({ read: onlyWhen('ownerId', { var: 'user.id' }) }),
  messagesInbound: message({
    read: onlyWhen(objectOf('field', 'direction', MESSAGE).id, { value: 'in' }),
  }),
  messagesByConversation: message({
    read: { allow: true, via: [{ field: objectOf('field', 'conversation', MESSAGE).id }] },
  }),
} satisfies Record<string, { lead?: object; conversation?: object; message?: object }>;
type Role = keyof typeof RIGHTS;
const ROLES = Object.keys(RIGHTS) as Role[];
const roleId = (role: Role) =>
  `0190f300-0000-7000-8000-0000000376${String(ROLES.indexOf(role)).padStart(2, '0')}`;
const roleObjects = ROLES.map((role) => {
  const rights: { lead?: object; conversation?: object; message?: object } = RIGHTS[role];
  return {
    id: roleId(role),
    kind: 'role',
    key: `x_merge_${role.toLowerCase()}`,
    rev: 1,
    body: {
      name: { en: role },
      grants: {},
      rules: {
        [LEAD]: { read: yes, update: yes, ...rights.lead },
        [CONVERSATION]: { read: yes, update: yes, ...rights.conversation },
        [MESSAGE]: { read: yes, ...rights.message },
      },
    },
  } as never;
});

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as { fields: Record<string, string> };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const actor = { userId: null, staffId: null, requestId: 'inbox-merge-rights' };
let ws: Workspace;
let t: InboxTenant;
let test: StageChannel;
let email: StageChannel;

interface Person {
  leadId: string;
  conversationId: string;
}
async function receive(channel: StageChannel, message: NormalizedInbound): Promise<Person> {
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  const [found] = await rows<{ lead_id: string; conversation_id: string }>(
    t,
    `select i.lead_id, th.conversation_id
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!found) throw new Error('the message was not stored');
  return { leadId: found.lead_id, conversationId: found.conversation_id };
}
const onTest = (input: MessageInput = {}) => receive(test, testMessage(input));
const byEmail = () =>
  receive(
    email,
    emailMessage({ from: `${unique('mail')}@rights.test`, name: 'Mail', thread: null }),
  );

/** Another conversation of the lead, without a thread; its id. */
async function converse(leadId: string, channel: string, ownerId: string | null = null) {
  const { store } = await inboxRecords(t.tenantId);
  const { id } = await store.create(CONVERSATION, {
    values: {
      [conversationField('subject')]: 'More',
      [conversationField('channel')]: channel,
      [conversationField('status')]: 'open',
      [conversationField('lead')]: leadId,
    },
  });
  if (ownerId) await setOwner(ownerId, id);
  return id;
}
/** A lead a member made, which nobody wrote on. */
async function noConversation(): Promise<Person> {
  const { store } = await inboxRecords(t.tenantId);
  const { id } = await store.create(LEAD, {
    values: { [leadField('name')]: unique('Alone '), [leadField('status')]: 'new' } as never,
  });
  return { leadId: id, conversationId: '' };
}

const call = <T = Record<string, unknown>>(path: string, input: unknown, as: Member) =>
  answer<T>(app.as(as.session, ws.host).call(path, input));
const hold = (role: Role) => setUserRoles(ws.db, actor, ws.mover.userId, [roleId(role)]);

const footprint = async () =>
  (
    await rows(
      t,
      `select (select jsonb_agg(to_jsonb(m) order by m.id) from tenant.inbox_merge_suggestions m
                where m.tenant_id = $1::uuid) as suggestions,
              (select count(*)::int from tenant.inbox_identity_confirmations
                where tenant_id = $1::uuid) as confirmed,
              (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
              (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as events`,
      [],
    )
  )[0];

const suggest = (x: string, y: string) =>
  inChange(t.db, (tx) =>
    suggestMerge(tx, { leadId: x, otherLeadId: y, reason: 'conversation_key', keyKind: 'email' }),
  ) as Promise<string>;

/** The two calls that merge `mergeId` into `keepId`, each with a confirmation of the pair as it is. */
async function mergesOf(keepId: string, mergeId: string, id: string) {
  const { data } = await call<{ items: { id: string; peopleKey: string }[] }>(
    'inbox.leads.suggestions.list',
    {},
    ws.members.admin,
  );
  const peopleKey = data.items.find((s) => s.id === id)?.peopleKey;
  expect(peopleKey).toEqual(expect.any(String));
  const said = { strangersConfirmed: true, peopleKey };
  return [
    ['inbox.leads.merge', { keepId, mergeId, ...said }],
    ['inbox.leads.suggestions.accept', { id, keepId, ...said }],
  ] as const;
}
/** Both calls are refused, in the same words whatever the reason, and write nothing. */
async function forbidden(keep: Person, merge: Person, as: Member, why: string) {
  const pair = { keepId: keep.leadId, mergeId: merge.leadId };
  // Nobody wrote on a lead without a conversation, so no suggestion names it.
  const calls = merge.conversationId
    ? await mergesOf(keep.leadId, merge.leadId, await suggest(keep.leadId, merge.leadId))
    : ([['inbox.leads.merge', pair]] as const);
  for (const [path, input] of calls) {
    const before = await footprint();
    const res = await call(path, input, as);
    expect(res.status, `${why}, ${path}: ${JSON.stringify(res.data)}`).toBe(403);
    expect(await footprint(), `${why}, ${path}: wrote`).toEqual(before);
    expect(res.data, why).toEqual(plain);
  }
}
/** What a refusal of rights always says, taken from the viewer's in `beforeAll`. */
let plain: Record<string, unknown>;

/** The member's merge, to its end (`decided` runs before its job); the merge's audit rows. */
async function merged(
  keep: Person,
  merge: Person,
  as: Member,
  why: string,
  decided?: () => Promise<unknown>,
) {
  const id = await suggest(keep.leadId, merge.leadId);
  const [first] = await mergesOf(keep.leadId, merge.leadId, id);
  const res = await call(first[0], first[1], as);
  expect(res.status, `${why}: ${JSON.stringify(res.data)}`).toBe(200);
  await decided?.();
  expect(await mergeLeads(t.db, actor, keep.leadId, merge.leadId)).toEqual({ state: 'merged' });
  const { store } = await inboxRecords(t.tenantId);
  expect((await store.get(CONVERSATION, merge.conversationId))?.values).toMatchObject({
    [conversationField('lead')]: keep.leadId,
  });
  return rows<{ detail: Record<string, unknown> }>(
    t,
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'inbox.leads.merge' and object_id = $2`,
    [id],
  );
}

async function setOwner(userId: string | null, ...ids: string[]) {
  const { records } = await recordTablesOf(t.db);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(`update ${records} set owner_id = $2::uuid where id = any($1::uuid[])`, [
      ids,
      userId,
    ]);
    await c.query('commit');
  });
}
async function setLead(id: string, values: Record<string, unknown>) {
  const { store } = await inboxRecords(t.tenantId);
  const row = await store.get(LEAD, id);
  await store.update(LEAD, id, {
    expectedVersion: Number(row?.version),
    values: values as never,
  });
}
const valuesOf = async (id: string) => {
  const { store } = await inboxRecords(t.tenantId);
  return (await store.get(LEAD, id))?.values ?? {};
};

beforeAll(async () => {
  ws = await crmWorkspace('standard', roleObjects);
  const { admin, viewer } = ws.members;
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test', 'inbox.email', 'inbox.ai.leads']);
  for (const [path, input] of [
    ['inbox.settings.bind', undefined],
    ['inbox.settings.bindLeads', { map: leadMap }],
  ] as const) {
    const res = await call(path, input, admin);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  [test, email] = [await addChannel(t, 'test'), await addChannel(t, 'email')];
  const [x, y] = [await onTest(), await onTest()];
  const pair = { keepId: x.leadId, mergeId: y.leadId };
  const res = await call('inbox.leads.merge', pair, viewer);
  expect(res.status).toBe(403);
  plain = res.data;
}, 120_000);

describe('a merge by who may update both leads (F-TINB4-14)', () => {
  it.each([
    'statusReadonly',
    'statusHidden',
    'mergedIntoReadonly',
    'mergedIntoHidden',
    'noConversations',
    'updatesUnread',
    'noMessages',
    'textHidden',
    'readsConversations',
    'conversationLeadReadonly',
    'conversationLeadHidden',
  ] as const)('is refused to a role that may not write what it writes: %s', async (role) => {
    const [x, y] = [await onTest(), await onTest()];
    await hold(role);
    await forbidden(x, y, ws.mover, role);
    // Also when neither lead has a conversation: the answer does not tell which it is.
    const [z, w] = [await noConversation(), await noConversation()];
    await forbidden(z, w, ws.mover, `${role}, no conversation`);
  });

  // The AI answers in the conversations of one lead from every message of the other, so a member who
  // reads only some messages is refused in either direction, also on two leads without a conversation.
  it.each(['messagesOwn', 'messagesInbound', 'messagesByConversation'] as const)(
    'is refused to a role that may read only some messages: %s',
    async (role) => {
      const [own, mail] = [await onTest(), await byEmail()];
      await hold(role);
      await forbidden(own, mail, ws.mover, role);
      const [mail2, own2] = [await byEmail(), await onTest()];
      await forbidden(mail2, own2, ws.mover, `${role}, the other way round`);
      const [z, w] = [await noConversation(), await noConversation()];
      await forbidden(z, w, ws.mover, `${role}, no conversation`);
    },
  );

  it('is refused while one conversation that would move is not theirs to update, or to see', async () => {
    for (const role of ['updatesTestOnly', 'seesTestOnly'] as const) {
      const [own, mail] = [await onTest(), await byEmail()];
      await hold(role);
      await forbidden(own, mail, ws.mover, role);
      // The other way round only their own moves: they need not update the kept lead's, but they must
      // see it, because the AI answers in the one that moves from what was written in the other.
      const [mail2, own2] = [await byEmail(), await onTest()];
      if (role === 'updatesTestOnly') await merged(mail2, own2, ws.mover, role);
      else await forbidden(mail2, own2, ws.mover, `${role}, the kept lead's`);
    }
  });

  it('asks a fixed number of statements, however many conversations the leads have', async () => {
    const userId = ws.mover.userId;
    const own = onlyWhen('ownerId', { var: 'user.id' }) as AccessRule;
    const rule = { read: yes, create: yes, update: own, delete: yes, hidden: [], readonly: [] };
    const policy: AccessPolicy = {
      types: {
        [LEAD]: { ...rule, update: yes },
        [CONVERSATION]: { ...rule, read: onlyWhen('ownerId', { var: 'user.id' }) as AccessRule },
        [MESSAGE]: rule,
      },
    };
    let asked = 0;
    const db = {
      tenantId: t.tenantId,
      read: (run: Parameters<typeof t.db.read>[0]) =>
        t.db.read((tx) =>
          run({
            ...tx,
            tenantId: tx.tenantId,
            query: (...args: Parameters<typeof tx.query>) => {
              asked += 1;
              return tx.query(...args);
            },
          } as typeof tx),
        ),
    } as typeof t.db;
    const caller = { db, schema: t.schema, policy, actor: { ...actor, userId } };
    const binding = (await readLeadBinding(t.db)).binding as LeadBinding;
    const { store } = await inboxRecords(t.tenantId);
    const ask = async (keep: Person, merge: Person) => {
      const [k, m] = [await store.get(LEAD, keep.leadId), await store.get(LEAD, merge.leadId)];
      const full = { ...caller, store: createRecordStore(caller) };
      asked = 0;
      await assertMayMerge(full, t.bindings, binding, k as RecordRow, m as RecordRow);
      return asked;
    };
    const pairs: [Person, Person][] = [];
    const statements: number[] = [];
    for (const many of [1, 30]) {
      const pair: [Person, Person] = [await noConversation(), await noConversation()];
      for (const { leadId } of pair) {
        for (let n = 0; n < many; n += 1) await converse(leadId, 'test', userId);
      }
      pairs.push(pair);
      statements.push(await ask(...pair));
    }
    expect(statements[0]).toBeGreaterThan(0);
    expect(statements[1]).toBe(statements[0]);
    // It did look: one that is somebody else's refuses, on either lead.
    for (const [x, y] of pairs) {
      for (const { leadId } of [x, y]) {
        const other = await converse(leadId, 'test', ws.members.admin.userId);
        await expect(ask(x, y)).rejects.toThrow(ForbiddenError);
        await setOwner(userId, other);
      }
      await ask(x, y);
    }
  }, 60_000);

  it('looks at every conversation of the merged lead, however many there are', async () => {
    const [x, y] = [await onTest(), await onTest()];
    await converse(y.leadId, 'email');
    for (let n = 0; n < 201; n += 1) await converse(y.leadId, 'test');
    await hold('updatesTestOnly');
    await forbidden(x, y, ws.mover, 'one of 203');
  }, 60_000);

  it('takes a conversation nobody owns for one of the owner of its lead, and of nobody else', async () => {
    const { userId } = ws.mover;
    await hold('updatesOwn');
    for (const owner of [null, ws.members.admin.userId]) {
      const [x, y] = [await onTest(), await onTest()];
      await setOwner(owner, y.leadId);
      await setOwner(userId, x.leadId);
      await forbidden(x, y, ws.mover, `the lead of ${owner}`);
    }
    const [z, w] = [await onTest(), await onTest()];
    await setOwner(userId, w.leadId);
    await converse(w.leadId, 'email', userId);
    await merged(z, w, ws.mover, 'their own lead');
    // One of its conversations that somebody else owns is not theirs for that.
    const [u, v] = [await onTest(), await onTest()];
    await setOwner(userId, v.leadId);
    await converse(v.leadId, 'email', ws.members.admin.userId);
    await forbidden(u, v, ws.mover, "one is a colleague's");
  });

  it('is let through with the rights, and moves everything', async () => {
    const [x, y] = [await onTest(), await onTest()];
    await hold('all');
    await merged(x, y, ws.mover, 'all');
    expect(await valuesOf(y.leadId)).toMatchObject({
      [leadField('status')]: 'merged',
      [leadField('merged_into')]: x.leadId,
    });
  });

  it('leaves on the merged lead what the member may not write on the kept one, and says which', async () => {
    const [x, y] = [await onTest({ name: 'Keep' }), await onTest({ text: 'The latest' })];
    const budget = { amount: 90_000, currency: 'EUR' };
    const phone = '+15125550163';
    const given = {
      [leadField('budget')]: budget,
      [leadField('phone')]: phone,
      [leadField('address')]: '7 Hidden Rd',
      [leadField('service')]: 'roof repair',
    };
    await setLead(y.leadId, given);
    await hold('fewFields');
    const audit = await merged(x, y, ws.mover, 'fewFields');
    const kept = await valuesOf(x.leadId);
    for (const key of ['budget', 'phone', 'address']) {
      expect(kept, key).not.toHaveProperty(leadField(key));
    }
    // What they may write is carried, and what the inbox keeps of the messages goes with these.
    expect(kept).toMatchObject({
      [leadField('service')]: 'roof repair',
      [leadField('last_message_preview')]: 'The latest',
    });
    expect(await valuesOf(y.leadId)).toMatchObject(given);
    const [step6] = audit.filter((row) => row.detail.step === 6);
    expect([...((step6?.detail.notCarried as string[]) ?? [])].sort()).toEqual(
      ['budget', 'phone', 'address'].map(leadField).sort(),
    );
    expect(JSON.stringify(audit)).not.toContain('Hidden Rd');
  });

  it('does so for a field an administrator binds after the decision', async () => {
    const [x, y] = [await onTest(), await onTest()];
    await setLead(y.leadId, { [leadField('service')]: 'roof repair', [leadField('address')]: 'A' });
    const { service: _unbound, ...fields } = leadMap.fields;
    const bind = async (map: object) =>
      expect((await call('inbox.settings.bindLeads', { map }, ws.members.admin)).status).toBe(200);
    await hold('serviceReadonly');
    await bind({ ...leadMap, fields });
    try {
      const audit = await merged(x, y, ws.mover, 'serviceReadonly', () => bind(leadMap));
      const kept = await valuesOf(x.leadId);
      expect(kept).not.toHaveProperty(leadField('service'));
      expect(kept).toMatchObject({ [leadField('address')]: 'A' });
      const [step6] = audit.filter((row) => row.detail.step === 6);
      expect(step6?.detail.notCarried).toEqual([leadField('service')]);
    } finally {
      await bind(leadMap);
    }
  });

  it("carries a kept lead's empty fields as before for who may write them", async () => {
    const [x, y] = [await onTest(), await onTest()];
    await setLead(y.leadId, { [leadField('address')]: '7 Open Rd' });
    await hold('all');
    const audit = await merged(x, y, ws.mover, 'all');
    expect(await valuesOf(x.leadId)).toMatchObject({ [leadField('address')]: '7 Open Rd' });
    expect(JSON.stringify(audit)).not.toContain('notCarried');
  });
});

describe('the role `sales` of the CRM template', () => {
  it('merges the leads it owns, whose conversations nobody owns, as before', async () => {
    const { sales } = ws.members;
    const [x, y] = [await onTest(), await onTest()];
    await setOwner(sales.userId, x.leadId, y.leadId);
    await merged(x, y, sales, 'sales');
  });

  it('is refused while a conversation that would move is a colleague’s, and not while it is its own', async () => {
    const { sales, admin } = ws.members;
    const [x, y] = [await onTest(), await onTest()];
    await setOwner(sales.userId, x.leadId, y.leadId);
    await setOwner(admin.userId, y.conversationId);
    await forbidden(x, y, sales, "a colleague's");
    // The kept lead's stay where they are: a colleague's that `sales` may read is no reason.
    const [z, w] = [await onTest(), await onTest()];
    await setOwner(sales.userId, z.leadId, w.leadId, w.conversationId);
    await setOwner(admin.userId, z.conversationId);
    await merged(z, w, sales, 'its own');
  });

  it('is refused as before while one of the leads is not its own', async () => {
    const { sales } = ws.members;
    for (const mine of [0, 1] as const) {
      const pair = [await onTest(), await onTest()] as const;
      await setOwner(sales.userId, pair[mine].leadId, pair[1].conversationId);
      await forbidden(pair[0], pair[1], sales, `only lead ${mine} is theirs`);
    }
  });
});

// A merge confirmation counts only for the people the member saw (TINB4S08b): `peopleKey` of
// `inbox.leads.suggestions.list` names who is on the two leads, `accept` and `merge` compare it, and
// what the list says of a pair (`betweenStrangers`) is what a merge without a confirmation gets. Through
// the procedures; messages arrive as the product receives them (staged, then the ingest).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { type InboxBindings, publishedSchema, readBinding } from '../../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { type MergeReason, suggestMerge } from '../../../src/inbox/leads/match.ts';
import { mergeLeads, startMemberMerge } from '../../../src/inbox/leads/merge.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import { testApp } from '../../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../../procedures/support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  rows,
  shareKey,
  testMessage,
  unique,
} from '../support.ts';

const LIST = 'inbox.leads.suggestions.list';
const ACCEPT = 'inbox.leads.suggestions.accept';
const MERGE = 'inbox.leads.merge';

interface Suggestion {
  id: string;
  reason: string;
  betweenStrangers: boolean;
  peopleKey: string;
  leads: [{ id: string }, { id: string }];
}
interface Issue {
  path: string;
  code: string;
  message?: string;
  peopleKey?: string;
}
/** A message as it was stored: who wrote it, and the lead they are on. */
interface Written {
  leadId: string;
  identityId: string;
  from: string;
}

const app = testApp();
let ws: Workspace;
let t: InboxTenant;
let test: StageChannel;
let widget: StageChannel;
let admin: Member;

const call = <T>(path: string, input: unknown, as: Member = admin) =>
  answer<T>(app.as(as.session, ws.host).call(path, input));
const ok = async <T>(path: string, input: unknown): Promise<T> => {
  const res = await call<T>(path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};

/** Every row a decision on two leads could write, and how many audit rows and events there are. */
const footprint = () =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query(
      `select (select jsonb_agg(to_jsonb(m) order by m.id) from tenant.inbox_merge_suggestions m
                where m.tenant_id = $1::uuid) as suggestions,
              (select jsonb_agg(to_jsonb(c) order by c.suggestion_id, c.identity_id)
                 from tenant.inbox_identity_confirmations c where c.tenant_id = $1::uuid) as confirmed,
              (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
              (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as events`,
      [t.tenantId],
    );
    await c.query('commit');
    return found[0];
  });
/** The call is refused with this one code and writes nothing; its issue. */
async function refused(path: string, input: unknown, code: string): Promise<Issue> {
  const before = await footprint();
  const { status, data } = await call<{ data?: { issues?: Issue[] } }>(path, input);
  const issues = data.data?.issues ?? [];
  expect([status, issues.map((i) => i.code)], JSON.stringify(data)).toEqual([422, [code]]);
  expect(await footprint()).toEqual(before);
  return issues[0] as Issue;
}

async function write(input: MessageInput, channel = test): Promise<Written> {
  const message = { ...testMessage(input), channel: channel.kind } as NormalizedInbound;
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  const [found] = await rows<{ lead_id: string; id: string }>(
    t,
    `select i.lead_id, i.id from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!found) throw new Error('the message was not stored');
  return { leadId: found.lead_id, identityId: found.id, from: message.sender.externalId };
}
const visit = (input: MessageInput) => write(input, widget);
const address = () => `${unique('p')}@people.test`;

const suggest = (x: string, y: string, reason: MergeReason = 'conversation_key') =>
  inChange(t.db, (tx) =>
    suggestMerge(tx, { leadId: x, otherLeadId: y, reason, keyKind: 'email' }),
  ) as Promise<string>;
/** The listed suggestions of a pair, by reason. */
async function listed(x: string, y: string): Promise<Record<string, Suggestion>> {
  const { items } = await ok<{ items: Suggestion[] }>(LIST, {});
  const pair = items.filter((s) => s.leads.every((lead) => [x, y].includes(lead.id)));
  return Object.fromEntries(pair.map((s) => [s.reason, s]));
}
const keyOf = async (x: string, y: string) =>
  Object.values(await listed(x, y))[0]?.peopleKey as string;

/** Two known people with an open suggestion only a text gives: strangers. */
async function strangers() {
  const [email, mail2] = [address(), address()];
  const [p, q] = [await write({ email }), await write({ email: mail2 })];
  return { p, q, email, mail2, id: await suggest(p.leadId, q.leadId) };
}
/** Two people nothing links, whom a member says are one. */
const mergeNow = async (keepId: string, mergeId: string) => {
  const { peopleKey } = await refused(MERGE, { keepId, mergeId }, 'inbox_leads_strangers');
  await ok(MERGE, { keepId, mergeId, strangersConfirmed: true, peopleKey });
  const system = { userId: null, staffId: null, requestId: 'people-key-test' };
  expect(await mergeLeads(t.db, system, keepId, mergeId)).toEqual({ state: 'merged' });
};
const confirmed = async (suggestionId: string) =>
  (
    await rows<{ identity_id: string }>(
      t,
      `select identity_id from tenant.inbox_identity_confirmations
        where tenant_id = $1::uuid and suggestion_id = $2::uuid order by identity_id`,
      [suggestionId],
    )
  ).map((row) => row.identity_id);

beforeAll(async () => {
  ws = await crmWorkspace('standard');
  admin = ws.members.admin;
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test', 'inbox.ai.leads']);
  await ok('inbox.settings.bind', undefined);
  const map = JSON.parse(readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'));
  await ok('inbox.settings.bindLeads', { map });
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  [test, widget] = [await addChannel(t, 'test'), await addChannel(t, 'widget')];
}, 120_000);

describe('peopleKey', () => {
  it('names the people of one pair and nothing readable; a new message of them changes nothing', async () => {
    const { p, q, id } = await strangers();
    const key = await keyOf(p.leadId, q.leadId);
    expect(key).toMatch(/^[\w-]{43}$/);
    await write({ from: p.from, text: 'Any news?' });
    await write({ from: q.from, text: 'Hello again' });
    expect(await keyOf(p.leadId, q.leadId)).toBe(key);
    // Of another pair with one lead the same it is another one.
    const other = await write({});
    await suggest(p.leadId, other.leadId);
    expect(await keyOf(p.leadId, other.leadId)).not.toBe(key);

    const input = { id, keepId: q.leadId, strangersConfirmed: true, peopleKey: key };
    expect(await ok(ACCEPT, input)).toEqual({ id, state: 'merging' });
    expect(await confirmed(id)).toEqual([p.identityId, q.identityId].sort());
  });

  it('changes with who is on either lead; the old one confirms nobody, for accept and for merge', async () => {
    const { p, q, email, mail2, id } = await strangers();
    let key = await keyOf(p.leadId, q.leadId);
    /** What the member saw is old now: refused, with the key as it is. */
    const changed = async (why: string) => {
      const old = { strangersConfirmed: true, peopleKey: key };
      const now = await keyOf(p.leadId, q.leadId);
      expect(now, why).not.toBe(key);
      const pair = { keepId: p.leadId, mergeId: q.leadId };
      for (const [path, input] of [
        [ACCEPT, { id, keepId: p.leadId, ...old }],
        [MERGE, { ...pair, ...old }],
      ] as const) {
        expect(await refused(path, input, 'inbox_leads_changed'), why).toEqual({
          path: 'peopleKey',
          code: 'inbox_leads_changed',
          message: inboxText('error.inbox_leads_changed'),
          peopleKey: now,
        });
      }
      key = now;
    };
    expect((await visit({ email })).leadId).toBe(p.leadId);
    await changed('a new identity on the one lead');
    expect((await visit({ email: mail2 })).leadId).toBe(q.leadId);
    await changed('a new identity on the other lead');
    const [y, z] = [await write({}), await write({})];
    await mergeNow(p.leadId, y.leadId);
    await changed('a merge into the one lead');
    await mergeNow(q.leadId, z.leadId);
    await changed('a merge into the other lead');
    const elsewhere = await write({});
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_identities set lead_id = $3::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, z.identityId, elsewhere.leadId],
      ),
    );
    await changed('one that left');
    await ok(MERGE, {
      keepId: p.leadId,
      mergeId: q.leadId,
      strangersConfirmed: true,
      peopleKey: key,
    });
    expect(await confirmed(id)).toEqual([p, q, y].map((w) => w.identityId).sort());
  });

  it('a wrong or a missing key confirms nobody', async () => {
    const { p, q, id } = await strangers();
    const yes = { strangersConfirmed: true };
    for (const key of [{}, { peopleKey: '' }, { peopleKey: 'x'.repeat(43) }]) {
      await refused(ACCEPT, { id, keepId: p.leadId, ...yes, ...key }, 'inbox_leads_changed');
      const pair = { keepId: q.leadId, mergeId: p.leadId };
      await refused(MERGE, { ...pair, ...yes, ...key }, 'inbox_leads_changed');
    }
  });

  it('a pair nobody suggests is refused with its key, which only who may update both leads gets', async () => {
    const { p, q, id } = await strangers();
    const key = await keyOf(p.leadId, q.leadId);
    await ok('inbox.leads.suggestions.dismiss', { id });
    expect(await listed(p.leadId, q.leadId)).toEqual({});
    const pair = { keepId: p.leadId, mergeId: q.leadId };
    const issue = await refused(MERGE, pair, 'inbox_leads_strangers');
    expect(issue).toMatchObject({ path: 'strangersConfirmed', peopleKey: key });
    for (const [member, status] of [
      [ws.members.viewer, 403],
      [ws.members.limited, 404],
    ] as const) {
      for (const over of [{}, { strangersConfirmed: true, peopleKey: 'old' }]) {
        const res = await call(MERGE, { ...pair, ...over }, member);
        expect(res.status).toBe(status);
        expect(JSON.stringify(res.data)).not.toContain(key);
      }
    }
    const { peopleKey } = issue;
    await ok(MERGE, { ...pair, strangersConfirmed: true, peopleKey });
  });

  it('a direct merge of two people no suggestion names asks for both, and who joined since is not confirmed (F5)', async () => {
    const [email, mail2] = [address(), address()];
    const [p, q] = [await write({ email }), await write({ email: mail2 })];
    const pair = { keepId: p.leadId, mergeId: q.leadId };
    const yes = { ...pair, strangersConfirmed: true };
    const { peopleKey } = await refused(MERGE, pair, 'inbox_leads_strangers');
    expect(peopleKey).toMatch(/^[\w-]{43}$/);
    await refused(MERGE, yes, 'inbox_leads_changed');
    // Another person of the same proven address.
    const late = await write({ email });
    expect(late.leadId).toBe(p.leadId);
    const now = await refused(MERGE, { ...yes, peopleKey }, 'inbox_leads_changed');
    expect(now.peopleKey).not.toBe(peopleKey);
    const done = await ok<{ suggestionId: string }>(MERGE, { ...yes, peopleKey: now.peopleKey });
    expect(await confirmed(done.suggestionId)).toEqual(
      [p, q, late].map((w) => w.identityId).sort(),
    );
  });

  it('who joins a lead while the merge is decided is not confirmed', async () => {
    const { p, q, id } = await strangers();
    const peopleKey = await keyOf(p.leadId, q.leadId);
    const late = newId();
    let joined = false;
    /** The transaction, with a proven identity stored on p's lead just before the confirmations. */
    const meanwhile = (tx: TenantWriteTx): TenantWriteTx => ({
      ...tx,
      tenantId: tx.tenantId,
      query: async (sql, params) => {
        if (!joined && sql.includes('insert into tenant.inbox_identity_confirmations')) {
          joined = true;
          await inChange(t.db, (other) =>
            other.query(
              `insert into tenant.inbox_identities
                 (tenant_id, id, channel_id, external_id, channel_kind, lead_id, lead_type_id)
               select tenant_id, $3::uuid, channel_id, $4, channel_kind, lead_id, lead_type_id
                 from tenant.inbox_identities where tenant_id = $1::uuid and id = $2::uuid`,
              [other.tenantId, p.identityId, late, unique('late-')],
            ),
          );
        }
        return tx.query(sql, params);
      },
    });
    await inChange(t.db, (tx) =>
      startMemberMerge(meanwhile(tx), {
        keepId: p.leadId,
        mergeId: q.leadId,
        decidedBy: admin.userId,
        strangersConfirmed: true,
        peopleKey,
      }),
    );
    expect(joined).toBe(true);
    expect(await confirmed(id)).toEqual([p.identityId, q.identityId].sort());
  });
});

describe('a confirmation that is compared with nothing', () => {
  it('is out of reach of a procedure: only the job of the merges calls `startMerge`', () => {
    const src = join(import.meta.dirname, '../../../src');
    const callers = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && file !== join('inbox', 'leads', 'merge.ts'))
      .filter((file) =>
        readFileSync(join(src, file), 'utf8')
          .split('\n')
          .some((line) => /\bstartMerge\b/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)),
      );
    expect(callers).toEqual([join('inbox', 'leads', 'jobs.ts')]);
  });
});

describe('what the list says of a pair is what a merge gets', () => {
  it('every suggestion of a pair says the same, one a member asked for too', async () => {
    const { p, q } = await strangers();
    const asked = await suggest(p.leadId, q.leadId, 'member');
    const both = await listed(p.leadId, q.leadId);
    expect(Object.keys(both).sort()).toEqual(['conversation_key', 'member']);
    expect(Object.values(both).map((s) => s.betweenStrangers)).toEqual([true, true]);
    await refused(ACCEPT, { id: asked, keepId: p.leadId }, 'inbox_leads_strangers');

    // The suggestion of a shared key says nothing by itself; a key proven on both sides says that they
    // are one.
    await suggest(p.leadId, q.leadId, 'shared_channel_key');
    const said = Object.values(await listed(p.leadId, q.leadId));
    expect(said.map((s) => s.betweenStrangers)).toEqual([true, true, true]);
    await shareKey(t, p.leadId, q.leadId);
    const known = Object.values(await listed(p.leadId, q.leadId));
    expect(known.map((s) => s.betweenStrangers)).toEqual([false, false, false]);
    await ok(ACCEPT, { id: asked, keepId: p.leadId });
  });

  it('a pair not between strangers needs neither a confirmation nor a key, but an old key is refused', async () => {
    const [x, y] = [await write({}), await write({})];
    await shareKey(t, x.leadId, y.leadId);
    const id = await suggest(x.leadId, y.leadId, 'member');
    const { member } = await listed(x.leadId, y.leadId);
    expect(member?.betweenStrangers).toBe(false);
    await mergeNow(y.leadId, (await write({})).leadId);
    const old = { id, keepId: x.leadId, peopleKey: member?.peopleKey };
    await refused(ACCEPT, old, 'inbox_leads_changed');
    await ok(ACCEPT, { id, keepId: x.leadId, strangersConfirmed: true });
  });
});

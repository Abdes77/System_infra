// Matching of leads (step TINB4S03; docs/design/part-36.md 13 L2 and L5; QINB.65): two leads that
// may be one person get one merge suggestion per pair and reason. Through the ingest on test
// channels: a person on two leads who writes with both keys, and an identity that later proves
// another lead's key (`shared_channel_key`), also when the message is ingested again. A key a
// widget visitor typed is never verified: who proves it on email, WhatsApp or the test channel gets
// a lead of their own and an `unverified_channel_key` suggestion for a member; a key found in a conversation never attaches an
// identity, never reaches a lead's fields and never replaces a channel key; nothing crosses
// tenants, and no key's value is in a suggestion, an audit row or an event.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  CHANNEL_KINDS,
  type ChannelKind,
  type NormalizedInbound,
} from '../../../src/inbox/channels/contract.ts';
import { ingestHooks, ingestStaged } from '../../../src/inbox/ingest.ts';
import { leadPeople } from '../../../src/inbox/lead-scope.ts';
import {
  recordConversationKeys,
  suggestMerge,
  VERIFIED_KEY_KINDS,
} from '../../../src/inbox/leads/match.ts';
import {
  type LeadKey,
  OTHER_LEADS_MAX,
  PROVEN_KEY_KINDS,
  resolveLead,
  UNPROVEN_KEY_CHANNELS,
} from '../../../src/inbox/leads-resolve.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import {
  addChannel,
  emailMessage,
  fieldValue,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  messageRow,
  rows,
  testMessage,
  unique,
} from '../support.ts';

let a: InboxTenant;
let b: InboxTenant;
let test: StageChannel;
let widget: StageChannel;

beforeAll(async () => {
  a = await inboxTenant('inlma');
  b = await inboxTenant('inlmb');
  test = await addChannel(a, 'test');
  widget = await addChannel(a, 'widget');
}, 120_000);

afterEach(() => {
  ingestHooks.afterStep = null;
});

const address = () => `${unique('p')}@match.test`;
let line = 0;
/** A valid number no other test uses. */
const number = () => `+1512555${String(1000 + ++line)}`;

/** The identity a sender has on a channel. */
async function identityOf(t: InboxTenant, channel: StageChannel, from: string) {
  const [row] = await rows<{ id: string; lead_id: string }>(
    t,
    `select id, lead_id from tenant.inbox_identities
      where tenant_id = $1::uuid and channel_id = $2::uuid and external_id = $3`,
    [channel.id, from],
  );
  if (!row) throw new Error(`no identity of ${from}`);
  return { identityId: row.id, leadId: row.lead_id };
}

/** One message of a sender, staged and ingested; answers the sender's identity and lead. */
const write = (t: InboxTenant, channel: StageChannel, input: MessageInput = {}) =>
  writeAs(t, channel, { ...testMessage(input), channel: channel.kind });

/** One message as its channel's adapter gives it, staged and ingested. */
async function writeAs(t: InboxTenant, channel: StageChannel, message: NormalizedInbound) {
  const from = message.sender.externalId;
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId));
  expect((await messageRow(t, messageId))?.state).toBe('stored');
  return { from, messageId, ...(await identityOf(t, channel, from)) };
}

/** Resolves the lead of a new identity, or of `identity` again, on a channel with `keys`. */
async function resolve(
  t: InboxTenant,
  channel: StageChannel,
  keys: LeadKey[],
  identity?: { identityId: string; leadId: string },
) {
  const identityId = identity?.identityId ?? newId();
  const resolved = await inChange(t.db, async (tx) => {
    if (!identity) {
      await tx.query(
        `insert into tenant.inbox_identities (tenant_id, id, channel_id, external_id, channel_kind)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5)`,
        [tx.tenantId, identityId, channel.id, `ext-${identityId}`, channel.kind],
      );
    }
    return resolveLead(tx, channel, { id: identityId, leadId: identity?.leadId ?? null }, keys);
  });
  return { identityId, ...resolved };
}

interface Suggestion extends Record<string, unknown> {
  id: string;
  type_id: string;
  lead_id: string;
  other_lead_id: string;
  reason: string;
  key_kind: string | null;
  state: string;
}

/** The suggestions that name a lead. */
const suggestionsOf = (t: InboxTenant, leadId: string) =>
  rows<Suggestion>(
    t,
    `select id, type_id, lead_id, other_lead_id, reason, key_kind, state
       from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and (lead_id = $2::uuid or other_lead_id = $2::uuid)
      order by reason, id`,
    [leadId],
  );

const pairOf = (x: string, y: string) =>
  x < y ? { lead_id: x, other_lead_id: y } : { lead_id: y, other_lead_id: x };

const keysOf = (t: InboxTenant, identityId: string) =>
  rows<{ kind: string; value: string; source: string; lead_id: string }>(
    t,
    `select kind, value, source, lead_id from tenant.inbox_identity_keys
      where tenant_id = $1::uuid and identity_id = $2::uuid order by kind, value`,
    [identityId],
  );

/** The details of the audit rows of an action on a message (the tenant's own role reads none). */
const auditOf = (t: InboxTenant, action: string, messageId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ detail: Record<string, unknown> }>(
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 and object_id = $3 order by at, id`,
      [t.tenantId, action, messageId],
    );
    await c.query('commit');
    return found.map((r) => r.detail);
  });

const record = (t: InboxTenant, leadId: string, identityId: string, keys: LeadKey[]) =>
  inChange(t.db, (tx) => recordConversationKeys(tx, { leadId, identityId, keys }));

describe('VERIFIED_KEY_KINDS', () => {
  it('every channel kind verifies only kinds it proves; what a widget visitor types is not verified', () => {
    expect(Object.keys(VERIFIED_KEY_KINDS).sort()).toEqual([...CHANNEL_KINDS].sort());
    for (const kind of CHANNEL_KINDS) {
      expect(PROVEN_KEY_KINDS[kind], kind).toEqual(
        expect.arrayContaining([...VERIFIED_KEY_KINDS[kind]]),
      );
    }
    expect(VERIFIED_KEY_KINDS).toEqual({
      email: ['email'],
      whatsapp: ['phone'],
      test: ['email', 'phone'],
      widget: [],
      messenger: [],
      instagram: [],
    });
    // One list says whose keys are only typed; nothing of such a channel is verified, and every
    // other channel verifies all it proves.
    for (const kind of CHANNEL_KINDS) {
      expect(VERIFIED_KEY_KINDS[kind], kind).toEqual(
        UNPROVEN_KEY_CHANNELS.includes(kind) ? [] : PROVEN_KEY_KINDS[kind],
      );
    }
  });
});

describe('the ingest suggests', () => {
  it('a person on two leads, one by phone and one by email, who writes with both keys: one shared_channel_key suggestion, also when messages repeat and a run is cut off', async () => {
    const [email, phone] = [address(), number()];
    const byPhone = await write(a, test, { phone });
    const byEmail = await write(a, test, { email });
    expect(byEmail.leadId).not.toBe(byPhone.leadId);
    expect(await suggestionsOf(a, byPhone.leadId)).toEqual([]);

    // The run is cut off after step 2, then the same event runs again, twice.
    const from = unique('visitor-');
    const { messageId } = await stageInbound(a.db, test, testMessage({ from, email, phone }));
    const ctx = jobContext(a, messageId);
    ingestHooks.afterStep = (step) => {
      if (step === 2) throw new Error('cut off');
    };
    await expect(ingestStaged(ctx)).rejects.toThrow('cut off');
    ingestHooks.afterStep = null;
    await ingestStaged(ctx);
    await ingestStaged(ctx);
    const both = await identityOf(a, test, from);
    // The most recently active lead was taken, as before.
    expect(both.leadId).toBe(byEmail.leadId);
    await write(a, test, { from, email, phone });
    await write(a, test, { email, phone });

    const written = await suggestionsOf(a, byPhone.leadId);
    expect(written).toEqual([
      {
        id: expect.any(String),
        type_id: a.bindings.lead.typeId,
        ...pairOf(byPhone.leadId, byEmail.leadId),
        reason: 'shared_channel_key',
        key_kind: 'phone',
        state: 'open',
      },
    ]);
    expect(await suggestionsOf(a, byEmail.leadId)).toEqual(written);
    expect(await auditOf(a, 'inbox.message.assign', messageId)).toEqual([
      expect.objectContaining({ leadCandidates: 2, mergeSuggestions: 1 }),
      // The retry found the message assigned and suggested nothing again.
      expect.objectContaining({ mergeSuggestions: 0 }),
    ]);
  });

  it('an identity that has a lead and later proves the key of another: one shared_channel_key suggestion, its id carried to the last commit, no key value written', async () => {
    const email = address();
    const known = await write(a, test, { email });
    const first = await write(a, test);
    expect(first.leadId).not.toBe(known.leadId);
    const second = await write(a, test, { from: first.from, email });
    expect(second.leadId).toBe(first.leadId);
    const third = await write(a, test, { from: first.from, email });

    const written = await suggestionsOf(a, first.leadId);
    expect(written).toEqual([
      expect.objectContaining({
        ...pairOf(first.leadId, known.leadId),
        reason: 'shared_channel_key',
        key_kind: 'email',
      }),
    ]);
    const [stored] = await auditOf(a, 'inbox.message.store', second.messageId);
    expect(stored?.mergeSuggestionIds).toEqual([written[0]?.id]);
    const [storedAgain] = await auditOf(a, 'inbox.message.store', third.messageId);
    expect(storedAgain).not.toHaveProperty('mergeSuggestionIds');
    const [assigned] = await auditOf(a, 'inbox.message.assign', second.messageId);
    expect(assigned?.mergeSuggestions).toBe(1);
    expect(JSON.stringify([stored, assigned, written])).not.toContain(email);
  });

  it('one other lead that shares both keys is one suggestion, of the email', async () => {
    const [email, phone] = [address(), number()];
    const known = await write(a, test, { email, phone });
    const first = await write(a, test);
    await write(a, test, { from: first.from, email, phone });
    expect(await suggestionsOf(a, known.leadId)).toEqual([
      expect.objectContaining({ reason: 'shared_channel_key', key_kind: 'email' }),
    ]);
  });

  it("the same key on tenant B's lead is never matched", async () => {
    const [email, phone] = [address(), number()];
    const inB = await write(b, await addChannel(b, 'test'), { email, phone });
    const first = await write(a, test);
    const second = await write(a, test, { from: first.from, email, phone });
    const fresh = await resolve(a, test, [{ kind: 'phone', value: phone }]);
    expect(second.leadId).toBe(first.leadId);
    expect(fresh.leadId).toBe(first.leadId);
    expect(fresh.others).toEqual([]);
    expect(await suggestionsOf(a, first.leadId)).toEqual([]);
    const conversation = await write(a, test);
    const recorded = await record(a, conversation.leadId, conversation.identityId, [
      { kind: 'email', value: email },
    ]);
    expect(recorded.suggestionIds).toHaveLength(1);
    expect(await suggestionsOf(a, conversation.leadId)).toEqual([
      expect.objectContaining(pairOf(conversation.leadId, first.leadId)),
    ]);
    expect(await suggestionsOf(b, inB.leadId)).toEqual([]);
    expect(await suggestionsOf(a, inB.leadId)).toEqual([]);
  });
});

describe('a key a widget visitor typed', () => {
  it('is another lead of the visitor, not verified, whichever side typed it', async () => {
    const [email, phone] = [address(), number()];
    const known = await write(a, test, { email });
    const visitor = await resolve(a, widget, [{ kind: 'phone', value: phone }]);
    expect(visitor).toMatchObject({ created: true, others: [] });
    // The visitor later types the address of the lead the test channel verified.
    const typed = await resolve(a, widget, [{ kind: 'email', value: email }], visitor);
    expect(typed).toMatchObject({ leadId: visitor.leadId, created: false });
    expect(typed.others).toEqual([
      { leadId: known.leadId, keyKind: 'email', source: 'channel', verified: false },
    ]);
    // The other way round: the test channel proves the number only the visitor typed.
    const proven = await resolve(a, test, [{ kind: 'phone', value: phone }], known);
    expect(proven.others).toEqual([
      { leadId: visitor.leadId, keyKind: 'phone', source: 'channel', verified: false },
    ]);
  });

  it('gives unverified_channel_key through the ingest, never shared_channel_key', async () => {
    const [email, phone] = [address(), number()];
    const visitor = await resolve(a, widget, [{ kind: 'phone', value: phone }]);
    const known = await write(a, test, { email });
    await write(a, test, { from: known.from, email, phone });
    expect(await suggestionsOf(a, visitor.leadId)).toEqual([
      expect.objectContaining({
        ...pairOf(visitor.leadId, known.leadId),
        reason: 'unverified_channel_key',
        key_kind: 'phone',
      }),
    ]);
  });

  it('never names the lead of who proves it later: a new lead and an unverified suggestion', async () => {
    const [email, phone] = [address(), number()];
    // The visitor sits on the lead of a person, and typed the number of another one.
    const known = await write(a, test, { email });
    const visitor = await resolve(a, widget, [
      { kind: 'email', value: email },
      { kind: 'phone', value: phone },
    ]);
    expect(visitor.leadId).toBe(known.leadId);
    const owner = await write(a, test, { phone });
    expect(owner.leadId).not.toBe(known.leadId);
    expect(await auditOf(a, 'inbox.message.assign', owner.messageId)).toEqual([
      expect.objectContaining({ newLead: true, leadCandidates: 0, mergeSuggestions: 1 }),
    ]);
    expect(await suggestionsOf(a, owner.leadId)).toEqual([
      expect.objectContaining({
        ...pairOf(owner.leadId, known.leadId),
        reason: 'unverified_channel_key',
        key_kind: 'phone',
      }),
    ]);
    // Who proves both keys joins the lead that proved one, not the older one where it was typed.
    const both: LeadKey[] = [
      { kind: 'email', value: address() },
      { kind: 'phone', value: number() },
    ];
    const typed = await resolve(a, widget, both.slice(1));
    const proved = await resolve(a, test, both.slice(0, 1));
    const joined = await resolve(a, test, both);
    expect(joined).toMatchObject({ leadId: proved.leadId, candidates: 1 });
    expect(joined.others).toEqual([
      { leadId: typed.leadId, keyKind: 'phone', source: 'channel', verified: false },
    ]);
  });

  it('pairs two proven people on the word of a visitor beside one of them, before or after the other wrote: never verified, and told apart from a pair with a visitor alone', async () => {
    const provenOf = async (...leadIds: string[]) =>
      Promise.all(leadIds.map(async (id) => (await leadPeople(a.db, id)).proven));
    for (const order of ['the visitor last', 'the visitor before B']) {
      const [aEmail, bPhone] = [address(), number()];
      const ann = await write(a, test, { email: aEmail });
      // Ann's address first, so the visitor is on her lead; then Bob's number in the same form.
      const from = unique('visitor-');
      const visit = () => write(a, widget, { from, email: aEmail, phone: bPhone });
      let bob: Awaited<ReturnType<typeof write>>;
      let visitor: Awaited<ReturnType<typeof write>>;
      if (order === 'the visitor last') {
        await write(a, widget, { from, email: aEmail });
        bob = await write(a, test, { phone: bPhone });
        visitor = await visit();
      } else {
        visitor = await visit();
        bob = await write(a, test, { phone: bPhone });
      }
      expect(visitor.leadId, order).toBe(ann.leadId);
      expect(bob.leadId, order).not.toBe(ann.leadId);
      expect(await suggestionsOf(a, bob.leadId), order).toEqual([
        expect.objectContaining({
          ...pairOf(ann.leadId, bob.leadId),
          reason: 'unverified_channel_key',
          state: 'open',
        }),
      ]);
      for (const { messageId } of [visitor, bob]) {
        const [stored] = await auditOf(a, 'inbox.message.store', messageId);
        expect(stored, order).not.toHaveProperty('mergeSuggestionIds');
      }
      // What the member is told rests on this (TINB4S04, TINB4S08).
      expect(await provenOf(ann.leadId, bob.leadId), order).toEqual([true, true]);
      // The next visitor with Bob's number is on the lead that proved it, not on the one where it
      // was typed, though Ann wrote last.
      await write(a, test, { from: ann.from, email: aEmail });
      expect((await write(a, widget, { phone: bPhone })).leadId, order).toBe(bob.leadId);
    }
    const phone = number();
    const alone = await write(a, widget, { phone });
    const owner = await write(a, test, { phone });
    expect(await suggestionsOf(a, owner.leadId)).toEqual([
      expect.objectContaining({ reason: 'unverified_channel_key' }),
    ]);
    expect(await provenOf(alone.leadId, owner.leadId)).toEqual([false, true]);
  });

  it('through the ingest: who writes by email, on WhatsApp or on the test channel with a key only a website visitor typed gets a lead of their own and one unverified suggestion', async () => {
    const people: [ChannelKind, (email: string, phone: string) => NormalizedInbound][] = [
      ['email', (email) => emailMessage({ from: email, thread: null })],
      ['whatsapp', (_, phone) => ({ ...testMessage({ phone }), channel: 'whatsapp' })],
      ['test', (email, phone) => testMessage({ email, phone })],
    ];
    for (const [kind, message] of people) {
      const [email, phone] = [address(), number()];
      const visitor = await write(a, widget, { email, phone });
      const channel = kind === 'test' ? test : await addChannel(a, kind);
      const person = await writeAs(a, channel, message(email, phone));
      expect(person.leadId, kind).not.toBe(visitor.leadId);
      expect(await auditOf(a, 'inbox.message.assign', person.messageId), kind).toEqual([
        expect.objectContaining({ newLead: true, leadCandidates: 0, mergeSuggestions: 1 }),
      ]);
      // Nothing merges by itself: the last commit names no verified suggestion.
      const [stored] = await auditOf(a, 'inbox.message.store', person.messageId);
      expect(stored, kind).not.toHaveProperty('mergeSuggestionIds');
      expect(await suggestionsOf(a, person.leadId), kind).toEqual([
        expect.objectContaining({
          ...pairOf(visitor.leadId, person.leadId),
          reason: 'unverified_channel_key',
          key_kind: kind === 'whatsapp' ? 'phone' : 'email',
          state: 'open',
        }),
      ]);
      // The visitor's next session with that key is on the person's lead: proven before typed.
      const again = await write(a, widget, { email, phone });
      expect(again.leadId, kind).toBe(person.leadId);
    }
  });

  it('keeps what it is after its channel was removed: a proven key still names its lead and is verified, a typed one names it for visitors only', async () => {
    const remove = (channel: StageChannel) =>
      inChange(a.db, (tx) =>
        tx.query('delete from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid', [
          tx.tenantId,
          channel.id,
        ]),
      );
    const proven: LeadKey[] = [{ kind: 'email', value: address() }];
    const typed: LeadKey[] = [{ kind: 'email', value: address() }];
    const [goneTest, goneWidget] = [await addChannel(a, 'test'), await addChannel(a, 'widget')];
    const before = await resolve(a, goneTest, proven);
    const visitor = await resolve(a, goneWidget, typed);
    const other = await resolve(a, test, []);
    await remove(goneTest);
    await remove(goneWidget);

    expect((await resolve(a, test, [...proven, ...typed], other)).others).toEqual([
      { leadId: before.leadId, keyKind: 'email', source: 'channel', verified: true },
      { leadId: visitor.leadId, keyKind: 'email', source: 'channel', verified: false },
    ]);
    await inChange(a.db, (tx) =>
      tx.query(
        'delete from tenant.inbox_identity_keys where tenant_id = $1::uuid and identity_id = $2::uuid',
        [tx.tenantId, other.identityId],
      ),
    );
    expect(await resolve(a, test, proven)).toMatchObject({ leadId: before.leadId, others: [] });
    expect(await resolve(a, widget, typed)).toMatchObject({ leadId: visitor.leadId });
    const owner = await resolve(a, test, typed);
    expect(owner).toMatchObject({ created: true });
    expect(owner.leadId).not.toBe(visitor.leadId);
    // A row from before migration 3616 has no kind of its own: nothing was typed then.
    await inChange(a.db, (tx) =>
      tx.query(
        'update tenant.inbox_identities set channel_kind = null where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, before.identityId],
      ),
    );
    expect(await resolve(a, test, proven)).toMatchObject({ leadId: before.leadId, others: [] });
  });

  it('a new visitor joins the lead that proved a typed key before one where it was only typed, however active that one is', async () => {
    const [email, phone] = [address(), number()];
    const person = await write(a, test, { email, sentAt: '2026-01-01T00:00:00Z' });
    const visitor = await write(a, widget, { phone, sentAt: '2026-03-01T00:00:00Z' });
    const next = await resolve(a, widget, [
      { kind: 'email', value: email },
      { kind: 'phone', value: phone },
    ]);
    expect(next).toMatchObject({ leadId: person.leadId, created: false, candidates: 2 });
    expect(next.others).toEqual([
      { leadId: visitor.leadId, keyKind: 'phone', source: 'channel', verified: false },
    ]);
  });

  it('a new visitor joins the most recently active lead of the typed keys, as before, and the other one is unverified', async () => {
    const [email, phone] = [address(), number()];
    const older = await write(a, test, { email, sentAt: '2026-01-01T00:00:00Z' });
    const newer = await write(a, test, { phone, sentAt: '2026-02-01T00:00:00Z' });
    const visitor = await resolve(a, widget, [
      { kind: 'email', value: email },
      { kind: 'phone', value: phone },
    ]);
    expect(visitor).toMatchObject({ leadId: newer.leadId, created: false, candidates: 2 });
    expect(visitor.others).toEqual([
      { leadId: older.leadId, keyKind: 'email', source: 'channel', verified: false },
    ]);
  });

  it(`typed by many visitors, answers at most ${OTHER_LEADS_MAX} other leads, a verified one first`, async () => {
    const email = address();
    const visitors = [];
    for (let i = 0; i < OTHER_LEADS_MAX + 2; i++) visitors.push(await resolve(a, widget, []));
    const known = await resolve(a, test, []);
    for (const v of [...visitors, known]) {
      await resolve(a, v === known ? test : widget, [{ kind: 'email', value: email }], v);
    }
    const late = await resolve(a, test, []);
    const { others } = await resolve(a, test, [{ kind: 'email', value: email }], late);
    expect(others).toHaveLength(OTHER_LEADS_MAX);
    expect(others.map((o) => o.leadId)).toEqual(
      [known, ...visitors].slice(0, OTHER_LEADS_MAX).map((o) => o.leadId),
    );
    expect(others.map((o) => o.verified)).toEqual(others.map((_, i) => i === 0));
  }, 20_000);
});

describe('a key found in a conversation', () => {
  it('never attaches a new identity that proves it: a new lead and one conversation_key suggestion', async () => {
    const [email, phone] = [address(), number()];
    const talker = await write(a, test);
    expect(
      await record(a, talker.leadId, talker.identityId, [
        { kind: 'email', value: ` ${email.toUpperCase()} ` },
        { kind: 'phone', value: `00${phone.slice(1)}` },
        { kind: 'phone', value: '555 0100' },
        { kind: 'email', value: 'not an address' },
      ]),
    ).toEqual({ stored: 2, suggestionIds: [] });
    expect(await keysOf(a, talker.identityId)).toEqual([
      { kind: 'email', value: email, source: 'conversation', lead_id: talker.leadId },
      { kind: 'phone', value: phone, source: 'conversation', lead_id: talker.leadId },
    ]);

    const owner = await write(a, test, { email, phone });
    expect(owner.leadId).not.toBe(talker.leadId);
    expect(await auditOf(a, 'inbox.message.assign', owner.messageId)).toEqual([
      expect.objectContaining({ newLead: true, leadCandidates: 0, mergeSuggestions: 1 }),
    ]);
    const [stored] = await auditOf(a, 'inbox.message.store', owner.messageId);
    expect(stored).not.toHaveProperty('mergeSuggestionIds');
    expect(await suggestionsOf(a, talker.leadId)).toEqual([
      expect.objectContaining({
        ...pairOf(talker.leadId, owner.leadId),
        reason: 'conversation_key',
        key_kind: 'email',
      }),
    ]);
    // The next identity finds the lead whose channel proved the key, and that one alone.
    const next = await resolve(a, test, [{ kind: 'email', value: email }]);
    expect(next).toMatchObject({ leadId: owner.leadId, candidates: 1 });
  });

  it('gives one conversation_key suggestion for the lead that holds it, however often it is found', async () => {
    const email = address();
    const owner = await write(a, test, { email });
    const talker = await write(a, test);
    const keys: LeadKey[] = [{ kind: 'email', value: email }];
    const first = await record(a, talker.leadId, talker.identityId, keys);
    const again = await record(a, talker.leadId, talker.identityId, keys);
    expect(first).toEqual({ stored: 1, suggestionIds: [expect.any(String)] });
    expect(again).toEqual({ stored: 0, suggestionIds: [] });
    expect(await suggestionsOf(a, owner.leadId)).toEqual([
      expect.objectContaining({
        id: first.suggestionIds[0],
        ...pairOf(owner.leadId, talker.leadId),
        reason: 'conversation_key',
        key_kind: 'email',
      }),
    ]);
  });

  it('suggests the leads in the order of their ids, whatever key each holds, so two changes never wait for each other in a circle', async () => {
    const [email, phone] = [address(), number()];
    const keys: LeadKey[] = [
      { kind: 'email', value: email },
      { kind: 'phone', value: phone },
    ];
    // The older lead only wrote its key, the newer one proved it: the stronger key is the newer's.
    const older = await write(a, test);
    await record(a, older.leadId, older.identityId, keys.slice(0, 1));
    const newer = await write(a, test, { phone });
    expect(older.leadId < newer.leadId).toBe(true);
    const talker = await write(a, test);
    const { suggestionIds } = await record(a, talker.leadId, talker.identityId, keys);
    const written = await suggestionsOf(a, talker.leadId);
    const byId = new Map(written.map((s) => [s.id, s.lead_id]));
    expect(suggestionIds.map((id) => byId.get(id))).toEqual([older.leadId, newer.leadId]);
  });

  it("is never copied into a new lead's email or phone", async () => {
    const [email, phone] = [address(), number()];
    const from = unique('visitor-');
    const { messageId } = await stageInbound(a.db, test, testMessage({ from }));
    const ctx = jobContext(a, messageId);
    // Cut off before the lead record exists, so the retry makes it from the identity's keys.
    ingestHooks.afterStep = (step) => {
      if (step === 2) throw new Error('cut off');
    };
    await expect(ingestStaged(ctx)).rejects.toThrow('cut off');
    ingestHooks.afterStep = null;
    const who = await identityOf(a, test, from);
    await record(a, who.leadId, who.identityId, [
      { kind: 'email', value: email },
      { kind: 'phone', value: phone },
    ]);
    await ingestStaged(ctx);
    const { store } = await inboxRecords(a.tenantId);
    const lead = await store.get(a.bindings.lead.typeId, who.leadId);
    expect(lead.id).toBe(who.leadId);
    expect(fieldValue(a, 'lead', lead, 'email') ?? null).toBeNull();
    expect(fieldValue(a, 'lead', lead, 'phone') ?? null).toBeNull();
    expect(JSON.stringify(lead.values)).not.toContain(email);
  });

  it('leaves a channel key as it is, and becomes one when the channel proves it', async () => {
    const [email, phone] = [address(), number()];
    const who = await write(a, test, { email });
    const recorded = await record(a, who.leadId, who.identityId, [
      { kind: 'email', value: email },
      { kind: 'phone', value: phone },
    ]);
    expect(recorded).toEqual({ stored: 1, suggestionIds: [] });
    expect((await keysOf(a, who.identityId)).map((k) => [k.kind, k.source])).toEqual([
      ['email', 'channel'],
      ['phone', 'conversation'],
    ]);
    await write(a, test, { from: who.from, phone });
    expect((await keysOf(a, who.identityId)).map((k) => [k.kind, k.source])).toEqual([
      ['email', 'channel'],
      ['phone', 'channel'],
    ]);
    expect(await resolve(a, test, [{ kind: 'phone', value: phone }])).toMatchObject({
      leadId: who.leadId,
      created: false,
    });
  });

  it('gets the new lead of its identity when it is found again after the lead was deleted', async () => {
    const email = address();
    const keys: LeadKey[] = [{ kind: 'email', value: email }];
    const talker = await write(a, test);
    await record(a, talker.leadId, talker.identityId, keys);
    const { store } = await inboxRecords(a.tenantId);
    // The conversation first: its reference blocks the delete of the lead.
    const conversationId = (await messageRow(a, talker.messageId))?.conversation_id as string;
    for (const [typeId, id] of [
      [a.bindings.inbox_conversation.typeId, conversationId],
      [a.bindings.lead.typeId, talker.leadId],
    ] as const) {
      await store.remove(typeId, id, { expectedVersion: (await store.get(typeId, id)).version });
    }
    const again = await write(a, test, { from: talker.from });
    expect(again.identityId).toBe(talker.identityId);
    expect(again.leadId).not.toBe(talker.leadId);
    expect(await record(a, again.leadId, again.identityId, keys)).toEqual({
      stored: 1,
      suggestionIds: [],
    });
    expect(await keysOf(a, again.identityId)).toEqual([
      { kind: 'email', value: email, source: 'conversation', lead_id: again.leadId },
    ]);
    const owner = await write(a, test, { email });
    expect(await suggestionsOf(a, owner.leadId)).toEqual([
      expect.objectContaining({
        ...pairOf(owner.leadId, again.leadId),
        reason: 'conversation_key',
      }),
    ]);
  });

  it('writes nothing for an identity of another lead or another tenant', async () => {
    const [one, two] = [await write(a, test), await write(a, test)];
    const inB = await write(b, await addChannel(b, 'test'));
    const keys: LeadKey[] = [{ kind: 'email', value: address() }];
    for (const [leadId, identityId] of [
      [one.leadId, two.identityId],
      [inB.leadId, inB.identityId],
      [one.leadId, newId()],
    ] as const) {
      expect(await record(a, leadId, identityId, keys)).toEqual({ stored: 0, suggestionIds: [] });
    }
    for (const who of [one, two]) expect(await keysOf(a, who.identityId)).toEqual([]);
    expect(await keysOf(b, inB.identityId)).toEqual([]);
  });

  it('found while the message that proves it is ingested, is never missed', async () => {
    const email = address();
    const talker = await write(a, test);
    const from = unique('visitor-');
    const { messageId } = await stageInbound(a.db, test, testMessage({ from, email }));
    await Promise.all([
      ingestStaged(jobContext(a, messageId)),
      record(a, talker.leadId, talker.identityId, [{ kind: 'email', value: email }]),
    ]);
    expect(await suggestionsOf(a, talker.leadId)).toEqual([
      expect.objectContaining({
        ...pairOf(talker.leadId, (await identityOf(a, test, from)).leadId),
        reason: 'conversation_key',
      }),
    ]);
  });
});

describe('suggestMerge', () => {
  const suggest = (t: InboxTenant, leadId: string, otherLeadId: string) =>
    inChange(t.db, (tx) =>
      suggestMerge(tx, { leadId, otherLeadId, reason: 'conversation_key', keyKind: 'email' }),
    );

  it('one row per pair and reason, in either order; another reason is another row', async () => {
    const [one, two] = [await resolve(a, test, []), await resolve(a, test, [])];
    const id = await suggest(a, two.leadId, one.leadId);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await suggest(a, one.leadId, two.leadId)).toBeNull();
    const byMember = await inChange(a.db, (tx) =>
      suggestMerge(tx, {
        leadId: one.leadId,
        otherLeadId: two.leadId,
        reason: 'member',
        keyKind: null,
      }),
    );
    expect((await suggestionsOf(a, one.leadId)).map((s) => [s.id, s.reason, s.key_kind])).toEqual([
      [id, 'conversation_key', 'email'],
      [byMember, 'member', null],
    ]);
  });

  it('a pair of one lead, an unknown lead and a lead of tenant B write nothing', async () => {
    const one = await resolve(a, test, []);
    const inB = await resolve(b, await addChannel(b, 'test'), []);
    for (const other of [one.leadId, one.leadId.toUpperCase(), newId(), inB.leadId]) {
      expect(await suggest(a, one.leadId, other), other).toBeNull();
      expect(await suggest(a, other, one.leadId), other).toBeNull();
    }
    expect(await suggestionsOf(a, one.leadId)).toEqual([]);
    expect(await suggestionsOf(b, inB.leadId)).toEqual([]);
  });

  it('a lead only its state knows counts; a merged pair gets no new suggestion, a dismissed reason does not come back', async () => {
    const one = await resolve(a, test, []);
    const stateOnly = newId();
    await inChange(a.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_lead_state (tenant_id, lead_id, type_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tx.tenantId, stateOnly, a.bindings.lead.typeId],
      ),
    );
    const id = await suggest(a, one.leadId, stateOnly);
    expect(id).not.toBeNull();
    const setState = (state: string, keep: string | null) =>
      inChange(a.db, (tx) =>
        tx.query(
          `update tenant.inbox_merge_suggestions set state = $3, keep_lead_id = $4::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, state, keep],
        ),
      );
    const byMember = () =>
      inChange(a.db, (tx) =>
        suggestMerge(tx, {
          leadId: one.leadId,
          otherLeadId: stateOnly,
          reason: 'member',
          keyKind: null,
        }),
      );
    await setState('merged', one.leadId);
    expect(await byMember()).toBeNull();
    await setState('dismissed', null);
    expect(await suggest(a, one.leadId, stateOnly)).toBeNull();
    expect((await suggestionsOf(a, one.leadId)).map((s) => s.state)).toEqual(['dismissed']);
    expect(await byMember()).not.toBeNull();
  });
});

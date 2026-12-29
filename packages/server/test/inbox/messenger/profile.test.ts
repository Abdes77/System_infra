// A new Messenger identity is named from Meta's User Profile API (TINB2S05; QINB.35; design 13
// L2): the ingest asks the adapter's `profileName` once, through the channel's `meta_messaging`
// connection, with no transaction open, for a new identity whose message has no name. The
// Graph's name becomes the identity's and the new lead's name; a second message of the same
// person makes no call; a failing call leaves the name empty and the message is stored all the
// same. The channel is made as the channel procedures (TINB2S10) will make it (`metaChannel`).
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { parseMetaMessagingWebhook } from '../../../src/inbox/messenger/webhook.ts';
import { stageInbound } from '../../../src/inbox/stage.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import {
  fieldValue,
  type InboxTenant,
  inboxTenant,
  jobContext,
  type MetaChannel,
  messageRow,
  metaChannel,
  recordsOf,
  releaseFixtureRoutes,
  rows,
  uniqueGraphId,
} from '../support.ts';
import { type FakeMetaGraphServer, startFakeMetaGraph } from './fake-graph.ts';
import { INBOUND_FIXTURES, mid } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let fake: FakeMetaGraphServer;
let t: InboxTenant;
let channel: MetaChannel;

beforeAll(async () => {
  fake = await startFakeMetaGraph();
  setEgressForTests(fake.gate);
  t = await inboxTenant('inmsprof');
  channel = await metaChannel(t, 'messenger', { externalId: uniqueGraphId() });
}, 60_000);

beforeEach(() => {
  fake.reset();
});

afterAll(async () => {
  setEgressForTests(null);
  await fake.close();
  await releaseFixtureRoutes();
}, 30_000);

/** A Messenger text from `psid` to the channel's Page: parsed, staged and ingested. */
async function receive(psid: string, text: string): Promise<string> {
  const body = INBOUND_FIXTURES.text(text, { from: psid, accountId: channel.externalId });
  const [message] = parseMetaMessagingWebhook(JSON.stringify(body), {
    channel: 'messenger',
    appId: null,
    now: new Date(),
  }).messages;
  if (message === undefined) throw new Error('the fixture gave no message');
  expect(message.sender.displayName).toBeNull();
  const { messageId } = await stageInbound(t.db, channel, { ...message, externalMessageId: mid() });
  await ingestStaged(jobContext(t, messageId));
  return messageId;
}

/** The lead of the identity `psid` on the channel. */
async function leadOf(psid: string) {
  const [identity] = await rows<{ lead_id: string; display_name: string | null }>(
    t,
    `select lead_id, display_name from tenant.inbox_identities
      where tenant_id = $1::uuid and channel_id = $2::uuid and external_id = $3`,
    [channel.id, psid],
  );
  const lead = (await recordsOf(t, 'lead')).find((row) => row.id === identity?.lead_id);
  return { identity, lead };
}

/** The connector calls of the channel's connection to the profile path of `psid`. */
const profileRecords = (psid: string) =>
  rows<{ source: string; method: string; path: string }>(
    t,
    `select source, method, path from tenant.connector_calls
      where tenant_id = $1::uuid and connection_id = $2::uuid and path like $3`,
    [channel.connectionId, `%/${psid}`],
  );

describe('the profile name of a new Messenger identity', () => {
  it("a new Messenger identity's lead gets the Graph's name, asked once", async () => {
    const psid = uniqueGraphId();
    fake.graph.profiles.set(psid, { name: 'Ada Lovelace' });
    const firstId = await receive(psid, 'Hi, my roof is leaking over the kitchen');
    expect((await messageRow(t, firstId))?.state).toBe('stored');

    const { identity, lead } = await leadOf(psid);
    expect(identity?.display_name).toBe('Ada Lovelace');
    expect(fieldValue(t, 'lead', lead, 'name')).toBe('Ada Lovelace');
    const conversation = (await recordsOf(t, 'inbox_conversation')).find(
      (row) => fieldValue(t, 'inbox_conversation', row, 'lead') === lead?.id,
    );
    expect(fieldValue(t, 'inbox_conversation', conversation, 'customer_name')).toBe('Ada Lovelace');

    // One call, through the connection, recorded with the source `inbox`.
    expect(fake.graph.profileCalls().map((call) => call.path)).toEqual([`/${psid}`]);
    expect(await profileRecords(psid)).toEqual([
      expect.objectContaining({ source: 'inbox', method: 'GET' }),
    ]);

    // The same person again: the identity is known, nothing is asked.
    const secondId = await receive(psid, 'Are you there?');
    expect((await messageRow(t, secondId))?.state).toBe('stored');
    expect(fake.graph.profileCalls()).toHaveLength(1);
  });

  it('a failing profile call still stores the message, with no name and no retry', async () => {
    const psid = uniqueGraphId();
    fake.graph.profiles.set(psid, { name: 'Never Asked Twice' });
    fake.graph.failNext(/^\/\d+$/, { code: 1, status: 500 });
    const messageId = await receive(psid, 'Do you do gutters?');
    expect((await messageRow(t, messageId))?.state).toBe('stored');

    const { identity, lead } = await leadOf(psid);
    expect(identity?.display_name).toBeNull();
    expect(fieldValue(t, 'lead', lead, 'name')).toBe(inboxText('lead.unknown'));
    // One failed call and nothing more.
    expect(fake.graph.profileCalls().map((call) => call.failed)).toEqual([true]);

    // A person the Graph does not know (a refusal) is stored nameless too.
    const unknown = uniqueGraphId();
    const otherId = await receive(unknown, 'Hello?');
    expect((await messageRow(t, otherId))?.state).toBe('stored');
    expect((await leadOf(unknown)).identity?.display_name).toBeNull();
  });
});

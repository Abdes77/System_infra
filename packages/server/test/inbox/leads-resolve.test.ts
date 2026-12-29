// Lead resolution (step TINBS07; docs/design/part-36.md 13 L2; QINB.92): keys normalized (an
// address in lower case, a phone number in E.164 by libphonenumber-js), only of the kinds the
// channel proves and never from the text; an identity with a lead keeps it; one lead named by the
// keys is taken, none makes a new lead id with its command id, several take the most recently
// active; a key held by a lead of tenant B is never found from tenant A.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type LeadKey,
  normalizeEmailKey,
  normalizeLeadKeys,
  normalizePhoneKey,
  provenKeys,
  resolveLead,
} from '../../src/inbox/leads-resolve.ts';
import {
  addChannel,
  emailMessage,
  type InboxTenant,
  inboxTenant,
  inChange,
  rows,
  testMessage,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let a: InboxTenant;
let b: InboxTenant;

beforeAll(async () => {
  a = await inboxTenant('inlra');
  b = await inboxTenant('inlrb');
}, 120_000);

/** Writes an identity of `channel` and resolves its lead with `keys`, in one change. */
async function resolveNew(
  t: InboxTenant,
  channel: { id: string; kind: 'test' | 'email' | 'messenger' },
  keys: LeadKey[],
) {
  const identityId = newId();
  const resolved = await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_identities (tenant_id, id, channel_id, external_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4)`,
      [tx.tenantId, identityId, channel.id, `ext-${identityId}`],
    );
    return resolveLead(tx, channel, { id: identityId, leadId: null }, keys);
  });
  return { identityId, ...resolved };
}

describe('normalized keys', () => {
  it('an address is lower case; a phone number is E.164 in any spelling, and a number without a country code is no key', () => {
    expect(normalizeEmailKey('  Ada@Example.TEST ')).toBe('ada@example.test');
    expect(normalizeEmailKey('not an address')).toBeNull();
    expect(normalizePhoneKey('+1 (512) 555-0100')).toBe('+15125550100');
    expect(normalizePhoneKey('+15125550100')).toBe('+15125550100');
    expect(normalizePhoneKey('0044 20 7946 0958')).toBe('+442079460958');
    expect(normalizePhoneKey('512 555 0100')).toBeNull();
    expect(normalizePhoneKey('+1 555')).toBeNull();
  });

  it('keeps only the kinds the channel proves, each once and in a fixed order', () => {
    const keys: LeadKey[] = [
      { kind: 'phone', value: '+1 512 555 0100' },
      { kind: 'email', value: 'B@x.test' },
      { kind: 'phone', value: '+15125550100' },
      { kind: 'email', value: 'b@x.test' },
    ];
    expect(normalizeLeadKeys('test', keys)).toEqual([
      { kind: 'email', value: 'b@x.test' },
      { kind: 'phone', value: '+15125550100' },
    ]);
    expect(normalizeLeadKeys('email', keys)).toEqual([{ kind: 'email', value: 'b@x.test' }]);
    expect(normalizeLeadKeys('messenger', keys)).toEqual([]);
  });

  it('takes keys from the sender the channel proves, never from the text', () => {
    const message = testMessage({
      email: 'pat@example.test',
      phone: '+15125550100',
      text: 'write to other@example.test or call +442079460958',
    });
    expect(provenKeys('test', message)).toEqual([
      { kind: 'email', value: 'pat@example.test' },
      { kind: 'phone', value: '+15125550100' },
    ]);
    const mail = emailMessage({ from: 'sender@example.test', thread: null, text: 'x@y.test' });
    expect(provenKeys('email', mail)).toEqual([{ kind: 'email', value: 'sender@example.test' }]);
    expect(provenKeys('messenger', { ...message, channel: 'messenger' })).toEqual([]);
  });
});

describe('resolveLead', () => {
  it('no key: a new lead id and its command id, written on the identity', async () => {
    const channel = await addChannel(a, 'test');
    const first = await resolveNew(a, channel, []);
    const second = await resolveNew(a, channel, []);
    expect(first.created).toBe(true);
    expect(first.leadCommandId).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.leadTypeId).toBe(a.bindings.lead.typeId);
    expect(second.leadId).not.toBe(first.leadId);
    const [identity] = await rows<{
      lead_id: string;
      lead_type_id: string;
      lead_command_id: string;
    }>(
      a,
      `select lead_id, lead_type_id, lead_command_id from tenant.inbox_identities
        where tenant_id = $1::uuid and id = $2::uuid`,
      [first.identityId],
    );
    expect(identity).toEqual({
      lead_id: first.leadId,
      lead_type_id: a.bindings.lead.typeId,
      lead_command_id: first.leadCommandId,
    });
  });

  it('one lead named by a key is taken, also for a phone number in another spelling', async () => {
    const test = await addChannel(a, 'test');
    const email = await addChannel(a, 'email');
    const first = await resolveNew(a, test, [
      { kind: 'email', value: 'Lou@Example.test' },
      { kind: 'phone', value: '+1 (512) 555-0123' },
    ]);
    const byPhone = await resolveNew(a, test, [{ kind: 'phone', value: '+15125550123' }]);
    const byEmail = await resolveNew(a, email, [{ kind: 'email', value: 'lou@example.test' }]);
    expect(byPhone).toMatchObject({ leadId: first.leadId, created: false, leadCommandId: null });
    expect(byEmail).toMatchObject({ leadId: first.leadId, created: false, candidates: 1 });
    const keys = await rows<{ kind: string; value: string; lead_id: string }>(
      a,
      `select kind, value, lead_id from tenant.inbox_identity_keys
        where tenant_id = $1::uuid and identity_id = $2::uuid order by kind`,
      [first.identityId],
    );
    expect(keys).toEqual([
      { kind: 'email', value: 'lou@example.test', lead_id: first.leadId },
      { kind: 'phone', value: '+15125550123', lead_id: first.leadId },
    ]);
  });

  it('an identity that has a lead keeps it', async () => {
    const test = await addChannel(a, 'test');
    const first = await resolveNew(a, test, []);
    const again = await inChange(a.db, (tx) =>
      resolveLead(tx, test, { id: first.identityId, leadId: first.leadId }, [
        { kind: 'email', value: 'keeps@example.test' },
      ]),
    );
    expect(again).toMatchObject({ leadId: first.leadId, created: false });
  });

  it('several leads named by the keys: the most recently active is taken (multiple_leads)', async () => {
    const test = await addChannel(a, 'test');
    const older = await resolveNew(a, test, [{ kind: 'email', value: 'old@example.test' }]);
    const newer = await resolveNew(a, test, [{ kind: 'phone', value: '+15125550177' }]);
    await inChange(a.db, async (tx) => {
      for (const [lead, at] of [
        [older.leadId, '2030-01-01T00:00:00Z'],
        [newer.leadId, '2030-06-01T00:00:00Z'],
      ] as const) {
        await tx.query(
          `insert into tenant.inbox_lead_state (tenant_id, lead_id, type_id, last_message_at)
           values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz)`,
          [tx.tenantId, lead, a.bindings.lead.typeId, at],
        );
      }
    });
    const both = await resolveNew(a, test, [
      { kind: 'email', value: 'old@example.test' },
      { kind: 'phone', value: '+15125550177' },
    ]);
    expect(both).toMatchObject({ leadId: newer.leadId, created: false, candidates: 2 });
  });

  it('a key held by a lead of tenant B is never found from tenant A', async () => {
    const inB = await resolveNew(b, await addChannel(b, 'test'), [
      { kind: 'email', value: 'shared@example.test' },
    ]);
    const inA = await resolveNew(a, await addChannel(a, 'test'), [
      { kind: 'email', value: 'shared@example.test' },
    ]);
    expect(inA.created).toBe(true);
    expect(inA.leadId).not.toBe(inB.leadId);
    const seenFromA = await rows(
      a,
      'select 1 from tenant.inbox_identity_keys where tenant_id = $1::uuid and lead_id = $2::uuid',
      [inB.leadId],
    );
    expect(seenFromA).toEqual([]);
  });
});

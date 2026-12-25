// A merge of two leads and the bookings the system made for them (autobuild/designs/modules-cs.md,
// "Merge rules"; `moveCallerHolds` of `schedule/holds.ts`): the merged lead's bookings are the kept
// one's, cancelled or lost by nothing, and a person still books no second one. The leads come from the
// real ingest, the bookings from the AI's own tools; the two orders of a booking beside a merge are held
// at the lock one of them waits for, never by a pause.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { AUDIT_LOG_SOURCE, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { ToolSet } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { liveMeeting, meetingForCustomer } from '../../../src/inbox/ai/reply/meeting.ts';
import { providedTools } from '../../../src/inbox/ai/tools/providers.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { leadIsTheirs } from '../../../src/inbox/lead-scope.ts';
import { bindLeads, type LeadMap } from '../../../src/inbox/leads/binding.ts';
import { mergeHooks, mergeLeads, startMerge } from '../../../src/inbox/leads/merge.ts';
import { leadMergedAway } from '../../../src/inbox/leads/merged.ts';
import { leadLockKeys, lockAll } from '../../../src/inbox/leads-resolve.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { bindSchedule } from '../../../src/schedule/binding.ts';
import { bookOffered, cancelBookings, offerTimes } from '../../../src/schedule/booking-callers.ts';
import { writeHold } from '../../../src/schedule/holds.ts';
import { asMigrator, BOOKING, holdsOf, setRules, testRules } from '../../schedule/support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
  unique,
} from '../support.ts';

const FEATURES = ['inbox.core', 'inbox.ai.reply', 'schedule.core'];
const system = { userId: null, staffId: null, requestId: 'merge-bookings-test' };
const member = '0190f200-0000-7000-8000-0000000000aa';
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;

type Tenant = InboxTenant & { channel: StageChannel };
interface Person {
  leadId: string;
  conversationId: string;
  email: string;
}
let t: Tenant;
let other: Tenant;

async function tenant(): Promise<Tenant> {
  const made = await inboxTenant('inmbook');
  await grantFeatures(made.tenantId, FEATURES);
  await bindLeads(made.db, system, made.schema, leadMap);
  const bindings = await bindSchedule(made.db, system, made.schema);
  await setRules(
    { ...made, bindings },
    testRules({ timeZone: 'UTC', maxDaysAhead: 14 }, { open: '08:00', close: '20:00' }),
  );
  return { ...made, channel: await addChannel(made, 'test') };
}

beforeAll(async () => {
  [t, other] = await Promise.all([tenant(), tenant()]);
}, 60_000);
afterAll(async () => {
  mergeHooks.afterStep = null;
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [t.tenantId, other.tenantId];
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
});

/** Somebody who wrote once, on a lead of their own. */
async function person(): Promise<Person> {
  const email = `${unique('p')}@merge-bookings.test`;
  const { messageId } = await stageInbound(t.db, t.channel, testMessage({ from: email, email }));
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  const [row] = await rows<{ conversation_id: string; lead_id: string }>(
    t,
    `select m.conversation_id, i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return { leadId: row.lead_id, conversationId: row.conversation_id, email };
}

/**
 * The tools of an AI turn in the conversation of `who`, for the lead `leadId`. `onReplyRefused` gets
 * what the turn does when the guard refuses its reply.
 */
async function toolsFor(
  who: Person,
  leadId = who.leadId,
  onReplyRefused: (() => Promise<string | null>)[] = [],
): Promise<ToolSet> {
  const failures: unknown[] = [];
  const stillTheirs = () => leadIsTheirs(t.db, who.conversationId, leadId);
  const tools = await providedTools({
    tenantId: t.tenantId,
    db: t.db,
    features: FEATURES,
    conversationId: who.conversationId,
    lead: { id: leadId, name: 'Vic', email: who.email, phone: null, stillTheirs },
    mode: 'auto',
    now: new Date(),
    onReplyRefused,
    failures,
  });
  expect(Object.keys(tools).sort()).toEqual(['book_meeting', 'cancel_meeting', 'offer_times']);
  return tools;
}
async function use(tools: ToolSet, name: string, input: object): Promise<string> {
  const execute = tools[name]?.execute;
  if (!execute) throw new Error(`no tool ${name}`);
  return String(await execute(input, { toolCallId: name, messages: [], context: undefined }));
}
const slotIn = (answer: string): string => {
  const data = /^data: (.*)$/m.exec(answer)?.[1];
  const slot = data && (JSON.parse(data) as { slots: { id: string }[] }).slots[0]?.id;
  if (!slot) throw new Error(`no time offered: ${answer}`);
  return slot;
};
async function books(who: Person): Promise<void> {
  const tools = await toolsFor(who);
  const slot_id = slotIn(await use(tools, 'offer_times', { preference: null, count: 1 }));
  expect(await use(tools, 'book_meeting', { slot_id })).toMatch(/^status: applied\nBooked: /);
}

/** A member decides that the two are one person; the merge is still to run. */
const decide = (keep: Person, merge: Person) =>
  inChange(t.db, (tx) =>
    startMerge(tx, {
      keepId: keep.leadId,
      mergeId: merge.leadId,
      decidedBy: member,
      strangersConfirmed: true,
    }),
  );
const runMerge = (keep: Person, merge: Person) =>
  mergeLeads(t.db, system, keep.leadId, merge.leadId, { schemaOf: async () => t.schema });

/** The holds of the leads of `people`: booking id, state and whose it is, by start. */
const bookingsOf = async (...people: Person[]) => {
  const leads = people.map((p) => p.leadId);
  return (await holdsOf(t.tenantId))
    .filter((h) => h.caller_key !== null && leads.includes(h.caller_key))
    .map((h) => ({ id: h.booking_id, state: h.state, lead: h.caller_key }));
};

/** Resolves once a backend waits for a lock the backend `pid` holds, and answers its pid. */
async function blockedBy(pid: number): Promise<number> {
  for (;;) {
    const waiting = await withConn('admin', 'tenant', (c) =>
      c.query('select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [pid]),
    );
    const [first] = waiting as { pid: number }[];
    if (first) return Number(first.pid);
    await setTimeout(5);
  }
}
const pidOf = async (tx: TenantReadTx | TenantWriteTx): Promise<number> => {
  const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid', []);
  return Number(row?.pid);
};

describe('the bookings of a merged lead', () => {
  it('are the kept lead’s, whose AI turn names and cancels them', async () => {
    const [keep, merge, bystander] = await Promise.all([person(), person(), person()]);
    await books(merge);
    await books(bystander);
    const before = await bookingsOf(merge);
    const others = await bookingsOf(bystander);
    expect(before).toEqual([{ id: expect.any(String), state: 'confirmed', lead: merge.leadId }]);
    // Another tenant has a hold of a lead with the same id.
    const startsAt = new Date(Date.now() + 86_400_000);
    await inChange(other.db, (tx) =>
      writeHold(
        tx,
        {
          bookingId: before[0]?.id as string,
          typeId: BOOKING,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 1_800_000),
          state: 'confirmed',
          source: 'ai',
          caller: { kind: 'inbox_lead', key: merge.leadId },
        },
        {
          rules: {
            timeZone: 'UTC',
            bufferBeforeMinutes: 0,
            bufferAfterMinutes: 0,
            maxPerDay: null,
          },
          refuseOverlap: false,
          dayLimit: false,
        },
      ),
    );
    const foreign = await holdsOf(other.tenantId);

    await decide(keep, merge);
    expect(await runMerge(keep, merge)).toEqual({ state: 'merged' });
    expect(await bookingsOf(keep, merge)).toEqual([{ ...before[0], lead: keep.leadId }]);
    expect(await bookingsOf(bystander)).toEqual(others);
    expect(await holdsOf(other.tenantId)).toEqual(foreign);
    // The step that moved it says which booking, in its audit row.
    const audit = await asMigrator<{ bookings: string[] }>(
      t.tenantId,
      `select x.detail->'bookings' as bookings from ${AUDIT_LOG_SOURCE} x
        where x.action = 'inbox.leads.merge' and x.detail->>'mergeId' = $1
          and x.detail ? 'bookings'`,
      [merge.leadId],
    );
    expect(audit.map((row) => row.bookings)).toEqual([[before[0]?.id]]);

    // Whoever writes in either conversation is this lead now: no second meeting, and this one goes.
    const tools = await toolsFor(merge, keep.leadId);
    expect(await use(tools, 'offer_times', { preference: null, count: 1 })).toMatch(
      /^status: rejected\nThe customer already has a meeting on /,
    );
    expect(await use(tools, 'cancel_meeting', { reason: 'Changed plans.' })).toMatch(
      /^status: applied\nCancelled: the meeting on /,
    );
    expect(await bookingsOf(keep, merge)).toEqual([
      { id: before[0]?.id, state: 'cancelled', lead: keep.leadId },
    ]);
  });

  it('when both leads have one: both stand, no other is made while one is ahead, and a cancelled one moves too', async () => {
    const [keep, merge] = await Promise.all([person(), person()]);
    await books(merge);
    await use(await toolsFor(merge), 'cancel_meeting', { reason: 'Another day.' });
    await books(merge);
    await books(keep);
    const before = await bookingsOf(keep, merge);
    expect(before.map((b) => b.state).sort()).toEqual(['cancelled', 'confirmed', 'confirmed']);
    await decide(keep, merge);
    expect(await runMerge(keep, merge)).toEqual({ state: 'merged' });
    expect(await bookingsOf(keep, merge)).toEqual(before.map((b) => ({ ...b, lead: keep.leadId })));

    const [one, two] = (await bookingsOf(keep)).filter((b) => b.state === 'confirmed');
    const refused = async () =>
      expect(
        await use(await toolsFor(keep), 'offer_times', { preference: null, count: 1 }),
      ).toMatch(/^status: rejected\nThe customer already has a meeting on /);
    await refused();
    const release = (id = '') =>
      inChange(t.db, (tx) =>
        tx.query(
          `update tenant.schedule_holds set state = 'cancelled'
            where tenant_id = $1::uuid and booking_id = $2::uuid`,
          [tx.tenantId, id],
        ),
      );
    await release(one?.id);
    await refused();
    await release(two?.id);
    await books(keep);
  });

  it('when both leads have one: a cancel that cannot say which is meant takes away neither', async () => {
    const [keep, merge, bystander] = await Promise.all([person(), person(), person()]);
    await books(merge);
    await books(keep);
    await books(bystander);
    await decide(keep, merge);
    expect(await runMerge(keep, merge)).toEqual({ state: 'merged' });
    const both = await bookingsOf(keep);
    expect(both.map((b) => b.state)).toEqual(['confirmed', 'confirmed']);

    // "Another time instead" is a cancel, then new times: neither meeting may go for the other's sake.
    const tools = await toolsFor(merge, keep.leadId);
    const refused = await use(tools, 'cancel_meeting', { reason: 'Another time.' });
    expect(refused).toMatch(/^status: rejected\n/);
    expect(refused).toContain('nothing was cancelled');
    expect(refused).toContain('handoff_to_human');
    const times = await use(tools, 'offer_times', { preference: null, count: 1 });
    expect(times).toMatch(/^status: rejected\n/);
    expect(times).not.toContain('cancel_meeting');
    // Each names both, so the model does not speak of the first as the only one.
    const label = /[A-Z][a-z]+, [A-Z][a-z]+ \d+ at \d+:\d\d (?:AM|PM)/g;
    const named = refused.match(label);
    expect(new Set(named).size).toBe(2);
    expect(times.match(label)).toEqual(named);
    expect(await bookingsOf(keep)).toEqual(both);
    // So does the handover the model is told to make.
    const records = await inboxRecords(t.tenantId, { schemaOf: async () => t.schema });
    const meeting = await liveMeeting(records, {
      db: t.db,
      features: FEATURES,
      conversationId: merge.conversationId,
      now: new Date(),
    });
    expect(meeting?.forCustomer).toBe(true);
    expect(meeting && meetingForCustomer(meeting).match(label)).toEqual(named);

    // The team cancels one: the other is the one meant from then on.
    const caller = {
      kind: 'inbox_lead' as const,
      db: t.db,
      features: FEATURES,
      leadId: keep.leadId,
      conversationId: keep.conversationId,
      gone: (tx: TenantWriteTx) => leadMergedAway(tx, keep.leadId),
    };
    const [one, two] = both;
    expect(
      await cancelBookings(caller, { bookingId: one?.id as string }, new Date()),
    ).toMatchObject({
      status: 'cancelled',
      bookings: [{ bookingId: one?.id }],
    });
    expect(await use(tools, 'cancel_meeting', { reason: 'Changed plans.' })).toMatch(
      /^status: applied\nCancelled: the meeting on /,
    );
    expect(await bookingsOf(keep)).toEqual([one, two].map((b) => ({ ...b, state: 'cancelled' })));
    expect((await bookingsOf(bystander)).map((b) => b.state)).toEqual(['confirmed']);
  });

  it('a reply refused after its turn booked and the merge moved the meeting: that meeting is still taken back', async () => {
    const [keep, merge] = await Promise.all([person(), person()]);
    await books(keep);
    const [earlier] = await bookingsOf(keep);
    const takeBack: (() => Promise<string | null>)[] = [];
    const tools = await toolsFor(merge, merge.leadId, takeBack);
    const slot_id = slotIn(await use(tools, 'offer_times', { preference: null, count: 1 }));
    expect(await use(tools, 'book_meeting', { slot_id })).toMatch(/^status: applied\nBooked: /);
    await decide(keep, merge);
    expect(await runMerge(keep, merge)).toEqual({ state: 'merged' });

    const said = await Promise.all(takeBack.map((back) => back()));
    expect(said).toEqual([expect.stringMatching(/ at \d+:\d\d (AM|PM)/)]);
    const after = await bookingsOf(keep);
    expect(after).toHaveLength(2);
    expect(after.find((b) => b.id === earlier?.id)?.state).toBe('confirmed');
    expect(after.find((b) => b.id !== earlier?.id)?.state).toBe('cancelled');
  });

  it('a merge cut off after the bookings moved, and run again, moves each once', async () => {
    const [keep, merge] = await Promise.all([person(), person()]);
    await books(merge);
    const [booking] = await bookingsOf(merge);
    const { suggestionId } = await decide(keep, merge);
    const steps: number[] = [];
    mergeHooks.afterStep = (step, id) => {
      if (id !== suggestionId) return;
      steps.push(step);
      if (step === 2 && steps.length === 2) throw new Error('cut off');
    };
    const moved = [{ ...booking, lead: keep.leadId }];
    await expect(runMerge(keep, merge)).rejects.toThrow('cut off');
    expect(await bookingsOf(keep, merge)).toEqual(moved);
    expect(await runMerge(keep, merge)).toEqual({ state: 'merged' });
    expect(await runMerge(keep, merge)).toEqual({ state: 'none' });
    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await bookingsOf(keep, merge)).toEqual(moved);
  });
});

describe('a booking at the same moment as the merge', () => {
  it('that has the booking lock first is written, then moves with the merge that waited for it', async () => {
    const [keep, merge] = await Promise.all([person(), person()]);
    await decide(keep, merge);
    let merging: ReturnType<typeof runMerge> | undefined;
    const caller = {
      kind: 'inbox_lead' as const,
      db: t.db,
      features: FEATURES,
      leadId: merge.leadId,
      conversationId: merge.conversationId,
      // Asked under the lock: the merge begins now and waits for this change.
      gone: async (tx: TenantWriteTx) => {
        merging ??= runMerge(keep, merge);
        await blockedBy(await pidOf(tx));
        return leadMergedAway(tx, merge.leadId);
      },
    };
    const now = new Date();
    const offered = await offerTimes(caller, { count: 1 }, now);
    if (offered.status !== 'offered') throw new Error(offered.code);
    const booked = await bookOffered(
      caller,
      { slotId: offered.slots[0]?.id as string, customer: { name: 'Vic' }, title: 'Meeting' },
      now,
    );
    expect(booked).toMatchObject({ status: 'booked', repeated: false });
    expect(await merging).toEqual({ state: 'merged' });
    expect(await bookingsOf(keep, merge)).toEqual([
      {
        id: booked.status === 'booked' ? booked.booking.bookingId : null,
        state: 'confirmed',
        lead: keep.leadId,
      },
    ]);
  });

  it('that waits for the merge finds the lead merged and books nothing; the kept lead books', async () => {
    const [keep, merge] = await Promise.all([person(), person()]);
    const tools = await toolsFor(merge);
    const slot_id = slotIn(await use(tools, 'offer_times', { preference: null, count: 1 }));
    await decide(keep, merge);
    // This change holds a key of the merged lead, as an ingest does, so the merge stops inside its
    // step 2: it has the booking lock and has moved nothing yet.
    let merging: ReturnType<typeof runMerge> | undefined;
    let booking: Promise<string> | undefined;
    await inChange(t.db, async (tx) => {
      await lockAll(tx, leadLockKeys(tx.tenantId, [{ kind: 'email', value: merge.email }]));
      merging = runMerge(keep, merge);
      const merger = await blockedBy(await pidOf(tx));
      booking = use(tools, 'book_meeting', { slot_id });
      await blockedBy(merger);
    });
    expect(await merging).toEqual({ state: 'merged' });
    expect(await booking).toMatch(/^status: rejected\nOnline booking is not available\./);
    expect(await bookingsOf(keep, merge)).toEqual([]);
    await books(keep);
    expect(await bookingsOf(keep, merge)).toHaveLength(1);
  });
});

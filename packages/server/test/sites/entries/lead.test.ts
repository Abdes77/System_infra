// The job `sites.entry` (track TWS8, step S03; autobuild/SPEC.md Q45.805): whose lead an entry is, also
// however the e-mail and the number are written, by the sender and by a member; what it does when
// nothing is bound, when the bound type changed or wants more than a form gives; what becomes of the
// outcome; and that no lead that was there is changed. Always through the queue's own runner.
// Tenants of this file only.
import { join } from 'node:path';
import type { ConfigDoc, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, writeEvent } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../../tools/seed/templates.mjs';
import { publishedSchema } from '../../../src/binding/by-keys.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { readEntryBinding } from '../../../src/sites/entries/binding.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { personLock } from '../../../src/sites/entries/match.ts';
import { entryRecords, FIND_MS } from '../../../src/sites/entries/records.ts';
import { recordSiteOutcome, releaseEntry } from '../../../src/sites/index.ts';
import { onKinds, putOn } from '../../offers/support.ts';
import { crmVersion } from '../../procedures/support.ts';
import { inChange, outcome, outcomesOf, tracesOf } from '../seams-support.ts';
import { makeSite, setOverdue } from '../support.ts';
import {
  actor,
  auditOf,
  bind,
  changed,
  coreTenant,
  type Entry,
  entryOf,
  fieldObject,
  holding,
  homeZero,
  type LeadSide,
  leadIds,
  leadObjects,
  leadSide,
  leadStore,
  leadsOf,
  leadsWith,
  plantLeads,
  republish,
  send,
  sendAs,
  someone,
  spaced,
  staffLead,
  withZeros,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const made: string[] = [];
/** A workspace of one case. */
const own = async (opts: { bound?: boolean } = {}): Promise<LeadSide> => {
  const side = await leadSide(opts);
  made.push(side.t.tenantId);
  return side;
};
/** The one most cases share: each with people of its own. */
let a: LeadSide;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  a = await own();
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
  vi.restoreAllMocks();
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const tenantId of made) await purgeTenant(tenantId);
});

const DONE = { state: 'done', error_code: null };
/** The entry is done with this lead. */
async function expectLead(side: LeadSide, entryId: string, leadId: string): Promise<void> {
  expect(await entryOf(side, entryId)).toMatchObject({ ...DONE, record_id: leadId });
}
const leadOf = async (side: LeadSide, entryId: string): Promise<string> => {
  const entry = await entryOf(side, entryId);
  expect(entry).toMatchObject(DONE);
  return entry.record_id as string;
};

/** Queues the job once more, with whatever payload. */
async function queue(side: LeadSide, entryId: unknown): Promise<void> {
  await inChange(side.t, async (tx) => {
    await writeEvent(tx, { topic: 'job.sites.entry', payload: { entryId: entryId as string } });
  });
}
/** The daily walk over what waits. */
async function resume(side: LeadSide): Promise<void> {
  await inChange(side.t, (tx) =>
    writeEvent(tx, { topic: 'job.sites.entries.resume', payload: {} }),
  );
  await work(side);
}
/** Ends the run right after part b, once, when `then` is done: the next try begins at a. */
function stopAfterB(then: () => Promise<void>): { stopped: boolean } {
  const state = { stopped: false };
  entryHooks.at = async (seam) => {
    if (seam !== 'b' || state.stopped) return;
    state.stopped = true;
    await then();
    throw new Error('test: this run ends here');
  };
  return state;
}

describe('whose lead it is', { timeout: 30_000 }, () => {
  it('makes one for somebody new, with one outcome, one run and no word of the sender beside it', async () => {
    const who = someone();
    const entryId = await send(a, { person: who });
    expect(await work(a)).toEqual([{ ref: expect.any(String), outcome: 'done' }]);
    const entry = await entryOf(a, entryId);
    expect(entry).toMatchObject({
      ...DONE,
      type_id: a.ids.typeId,
      record_id: expect.any(String),
      outcome_id: null,
    });
    const leads = await leadsWith(a, who.email);
    expect(leads).toEqual([
      {
        id: entry.record_id,
        version: 1,
        updatedAt: expect.any(String),
        values: { [a.ids.name]: who.name, [a.ids.email]: who.email, [a.ids.phone]: who.phone },
      },
    ]);
    const outcomes = (await outcomesOf(a.t)).filter((o) => o.source_id === entryId);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({
      via: 'form',
      kind: 'lead',
      type_id: a.ids.typeId,
      record_id: entry.record_id,
      lead_type_id: a.ids.typeId,
      lead_record_id: entry.record_id,
      amount_minor: null,
    });
    // The record's own events name ids; the record's own history holds its values, as any record's.
    const traces = JSON.parse(await tracesOf(a.t)) as [
      { topic: string }[],
      { action: string; object_kind: string }[],
    ];
    const ours = JSON.stringify([
      traces[0].filter((e) => e.topic.startsWith('site.') || e.topic.startsWith('job.sites.')),
      traces[1].filter((e) => e.action.startsWith('site.')),
    ]);
    for (const word of [who.name, who.email, who.phone, 'roof']) expect(ours).not.toContain(word);
  });

  it('takes the one with the e-mail before the one with the number, and changes neither', async () => {
    const who = someone();
    const byPhone = await staffLead(a, { name: 'The Number', phone: who.phone });
    const byEmail = await staffLead(a, { name: 'The Address', email: who.email });
    const before = await leadsOf(a);
    const audit = [await auditOf(a, byPhone.id), await auditOf(a, byEmail.id)];
    const entryId = await send(a, { person: who });
    await work(a);
    await expectLead(a, entryId, byEmail.id);
    expect(await leadsOf(a)).toEqual(before);
    expect([await auditOf(a, byPhone.id), await auditOf(a, byEmail.id)]).toEqual(audit);
  });

  it('does not ask for capitals', async () => {
    const who = someone();
    const lead = await staffLead(a, { email: who.email.replace('anna', 'Anna') });
    const first = await sendAs(a, { email: who.email.toUpperCase() });
    const second = await sendAs(a, { email: ` ${who.email} ` });
    await work(a);
    await expectLead(a, first, lead.id);
    await expectLead(a, second, lead.id);
  });

  it('takes of two with one e-mail the one that was changed last', async () => {
    const { email } = someone();
    const older = await staffLead(a, { name: 'Older', email });
    const newer = await staffLead(a, { name: 'Newer', email });
    const first = await sendAs(a, { email });
    await work(a);
    await expectLead(a, first, newer.id);
    await (await leadStore(a)).update(a.ids.typeId, older.id, {
      expectedVersion: older.version,
      values: { [a.ids.note]: 'Called back' },
    });
    const second = await sendAs(a, { email });
    await work(a);
    await expectLead(a, second, older.id);
  });

  it('knows a number in every way of writing it, by the sender and by a member', async () => {
    const ways = [
      (p: string) => p,
      withZeros,
      spaced,
      (p: string) => spaced(p).replace('+', '00'),
      homeZero,
      (p: string) => homeZero(p).replace('+', '00'),
    ];
    for (const byMember of ways) {
      const { phone } = someone();
      const lead = await staffLead(a, { phone: byMember(phone) });
      const entries: string[] = [];
      for (const bySender of ways) entries.push(await sendAs(a, { phone: bySender(phone) }));
      await work(a);
      for (const entryId of entries) await expectLead(a, entryId, lead.id);
    }
    // Nobody had it: one lead, whoever writes it how.
    const { phone } = someone();
    const entries: string[] = [];
    for (const bySender of ways) entries.push(await sendAs(a, { phone: bySender(phone) }));
    await work(a);
    const found = new Set<string>();
    for (const entryId of entries) found.add(await leadOf(a, entryId));
    expect(found.size).toBe(1);
  });

  it('writes the number of a new lead in E.164, whichever way it was typed', async () => {
    for (const typed of [withZeros, spaced, homeZero]) {
      const { phone } = someone();
      const entryId = await sendAs(a, { phone: typed(phone) });
      await work(a);
      const id = await leadOf(a, entryId);
      const lead = (await leadsOf(a)).find((one) => one.id === id);
      expect(lead?.values[a.ids.phone], typed(phone)).toBe(phone);
    }
  });

  it('knows a number without its country again, and guesses no country', async () => {
    const { phone } = someone();
    const local = `0${phone.slice(3)}`;
    const first = await sendAs(a, { phone: local });
    await work(a);
    const parted = `${local.slice(0, 3)}-${local.slice(3, 6)} ${local.slice(6)}`;
    const second = await sendAs(a, { phone: parted });
    const abroad = await sendAs(a, { phone });
    await work(a);
    await expectLead(a, second, await leadOf(a, first));
    expect(await leadOf(a, abroad)).not.toBe(await leadOf(a, first));
  });

  it('takes no address for another that it is a part of', async () => {
    const tag = someone().email.split('@')[0]?.slice(-8);
    const long = await sendAs(a, { email: `anna.berg@${tag}.example.test` });
    await work(a);
    const short = await sendAs(a, { email: `berg@${tag}.example.test` });
    const longer = await sendAs(a, { email: `berg@www.${tag}.example.test` });
    await work(a);
    const leads = new Set([await leadOf(a, long), await leadOf(a, short), await leadOf(a, longer)]);
    expect(leads.size).toBe(3);
  });

  it('takes a lead that another connection made right before it looked', async () => {
    const who = someone();
    let lead: { id: string } | undefined;
    entryHooks.at = async (seam) => {
      if (seam === 'a') lead ??= await staffLead(a, { email: who.email });
    };
    const entryId = await send(a, { person: who });
    await work(a);
    expect(lead).toBeDefined();
    await expectLead(a, entryId, lead?.id as string);
    expect(await leadsWith(a, who.email)).toHaveLength(1);
  });

  it('finds the one that has it among many leads that only mention the address or the number', async () => {
    const side = await own();
    const [known, nobody] = [someone(), someone()];
    const byEmail = await staffLead(side, { email: known.email });
    const byPhone = await staffLead(side, { phone: known.phone });
    const mention = ({ email, phone }: typeof known) =>
      Array.from({ length: 2_300 }, () => ({ name: `Ask for ${email} or ${phone}` }));
    await plantLeads(side, [...mention(known), ...mention(nobody)]);
    const first = await sendAs(side, { email: known.email });
    const second = await sendAs(side, { phone: spaced(known.phone) });
    await work(side);
    await expectLead(side, first, byEmail.id);
    await expectLead(side, second, byPhone.id);
    // Nobody has this one: it is made once.
    const third = await sendAs(side, { email: nobody.email });
    const fourth = await sendAs(side, { email: nobody.email });
    await work(side);
    await expectLead(side, fourth, await leadOf(side, third));
    expect((await entryOf(side, third)).lead_command_id).not.toBeNull();
  });

  it('makes a new one for somebody whose lead a member deleted', async () => {
    const who = someone();
    const gone = await staffLead(a, who);
    await (await leadStore(a)).remove(a.ids.typeId, gone.id, { expectedVersion: gone.version });
    const entryId = await send(a, { person: who });
    await work(a);
    expect(await leadOf(a, entryId)).not.toBe(gone.id);
  });
});

describe('what it leaves alone', { timeout: 30_000 }, () => {
  it('a suspect form: stored, no job, no lead', async () => {
    const who = someone();
    const entryId = await send(a, { person: who, suspect: true });
    expect(await work(a)).toEqual([]);
    expect(await entryOf(a, entryId)).toMatchObject({ state: 'received', record_id: null });
    expect(await leadsWith(a, who.email)).toEqual([]);
  });

  it('a booking and an order until they stand; then their outcome gets the lead', async () => {
    for (const [kind, via, of] of [
      ['booking', 'booking', 'booking'],
      ['order', 'shop', 'sale'],
    ] as const) {
      const who = someone();
      const entryId = await send(a, { person: who, kind, hold: true, reference: `${kind}:1` });
      expect(await work(a)).toEqual([]);
      expect(await entryOf(a, entryId)).toMatchObject({ state: 'held', record_id: null });
      const before = (await outcomesOf(a.t)).length;
      const { id } = await inChange(a.t, async (tx) => {
        const recorded = await recordSiteOutcome(
          tx,
          outcome(a.site, { via, kind: of, ...(of === 'sale' ? { typeId: null } : {}) }),
        );
        await releaseEntry(tx, entryId, recorded.id);
        return recorded;
      });
      const was = (await outcomesOf(a.t)).find((o) => o.id === id);
      expect((await work(a)).map((run) => run.outcome)).toEqual(['done']);
      const leadId = await leadOf(a, entryId);
      const after = await outcomesOf(a.t);
      expect(after).toHaveLength(before + 1);
      expect(after.find((o) => o.id === id)).toEqual({
        ...was,
        lead_type_id: a.ids.typeId,
        lead_record_id: leadId,
      });
      expect((await leadsWith(a, who.email)).map((l) => l.id)).toEqual([leadId]);
    }
  });

  it('every lead that was there: no value, no version, no new audit row', async () => {
    const people = [someone(), someone(), someone()];
    const leads = [];
    for (const who of people) leads.push(await staffLead(a, { ...who, name: 'By Hand' }));
    const before = await leadsOf(a);
    const audit = await Promise.all(leads.map((lead) => auditOf(a, lead.id)));
    for (const who of people) {
      await send(a, { person: { ...who, name: 'Somebody Else' } });
      await sendAs(a, { name: 'Somebody Else', phone: spaced(who.phone) });
    }
    await work(a);
    expect(await leadsOf(a)).toEqual(before);
    expect(await Promise.all(leads.map((lead) => auditOf(a, lead.id)))).toEqual(audit);
  });

  it('an entry id that is none, and one that is done', async () => {
    const entryId = await send(a);
    await work(a);
    const before = [await entryOf(a, entryId), await leadsOf(a), await outcomesOf(a.t)];
    for (const given of [entryId, entryId.toUpperCase(), 'x', null, 7, a.t.tenantId]) {
      await queue(a, given);
    }
    expect((await work(a)).every((run) => run.outcome === 'done')).toBe(true);
    expect([await entryOf(a, entryId), await leadsOf(a), await outcomesOf(a.t)]).toEqual(before);
  });
});

describe('an account that does not pay (Q45.810)', { timeout: 30_000 }, () => {
  it('a restricted workspace: what is sent is stored, and its lead is made', async () => {
    const side = await own();
    await setOverdue(side.t.tenantId, 15);
    const who = someone();
    const entryId = await send(side, { person: who });
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    expect((await leadsWith(side, who.email)).map((l) => l.id)).toEqual([
      await leadOf(side, entryId),
    ]);
  });
});

describe('which type is a lead', { timeout: 30_000 }, () => {
  const WAITS = { state: 'received', type_id: null, record_id: null, lead_command_id: null };
  const waits = async (side: LeadSide, entryId: string, code: string): Promise<Entry> => {
    const entry = await entryOf(side, entryId);
    expect(entry).toMatchObject({ ...WAITS, error_code: code });
    return entry;
  };

  it('is found by its keys when nothing is set', async () => {
    const t = await coreTenant();
    made.push(t.tenantId);
    const db = getTenantDb(t.tenantId);
    const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
    const pin: Pin = { templateId: crm.id, version: await crmVersion() };
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [pin],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
    });
    const lead = crm.doc.objects.find((o) => o.kind === 'record_type' && o.key === 'lead');
    const fieldOf = (key: string): string =>
      crm.doc.objects.find(
        (o) =>
          o.kind === 'field' &&
          o.key === key &&
          (o.body as { typeId?: string } | undefined)?.typeId === lead?.id,
      )?.id as string;
    const ids = {
      typeId: lead?.id as string,
      name: fieldOf('name'),
      email: fieldOf('email'),
      phone: fieldOf('phone'),
      note: '',
    };
    const side: LeadSide = { t, db, site: await makeSite(t), ids };
    await work(side);
    const who = someone();
    const entryId = await send(side, { person: who });
    await work(side);
    const [leadNow, ...more] = await leadsWith(side, who.email);
    expect(more).toEqual([]);
    expect(leadNow?.values).toMatchObject({
      [ids.name]: who.name,
      [ids.email]: who.email,
      [ids.phone]: who.phone,
    });
    await expectLead(side, entryId, leadNow?.id as string);
  });

  it('bound later: what waited is worked off', async () => {
    const side = await own({ bound: false });
    const who = someone();
    const entryId = await send(side, { person: who });
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    await waits(side, entryId, 'no_binding');
    expect(await outcomesOf(side.t)).toEqual([]);
    await bind(side, side.ids);
    await work(side);
    expect((await leadsWith(side, who.email)).map((l) => l.id)).toEqual([
      await leadOf(side, entryId),
    ]);
    expect(await outcomesOf(side.t)).toHaveLength(1);
  });

  it('a field with another name is the same field', async () => {
    const side = await own();
    const who = someone();
    const lead = await staffLead(side, { email: who.email });
    await republish(side, (objects) =>
      changed(objects, side.ids.email, { body: { name: { en: 'Electronic post' } } }),
    );
    const entryId = await send(side, { person: who });
    await work(side);
    await expectLead(side, entryId, lead.id);
  });

  it('a field that is gone: it waits, and makes no lead elsewhere, until one is bound again', async () => {
    const side = await own();
    await republish(side, (objects) => objects.filter((o) => o.id !== side.ids.email));
    const who = someone();
    const entryId = await send(side, { person: who });
    await work(side);
    await waits(side, entryId, 'no_binding');
    expect(await leadsOf(side)).toEqual([]);
    // A text field is no place for an e-mail.
    await bind(side, { ...side.ids, email: side.ids.note });
    await work(side);
    await waits(side, entryId, 'no_binding');
    // The publication itself works off what waits.
    const back = fieldObject(side.ids.typeId, side.ids.email, 'x_email', { type: 'email' });
    await bind(side, side.ids);
    await work(side);
    await waits(side, entryId, 'no_binding');
    await republish(side, (objects) => [...objects, back]);
    await work(side);
    expect((await leadsWith(side, who.email)).map((l) => l.id)).toEqual([
      await leadOf(side, entryId),
    ]);
  });

  it('a type that wants more than a form gives: it waits, and goes on when that is taken back', async () => {
    const side = await own();
    const want = (required: boolean) =>
      republish(side, (objects) => changed(objects, side.ids.note, { body: { required } }));
    await want(true);
    const who = someone();
    const entryId = await send(side, { person: who });
    expect((await work(side)).map((run) => run.outcome)).toContain('done');
    await waits(side, entryId, 'lead_refused');
    expect(await leadsOf(side)).toEqual([]);
    // A lead that is there is taken all the same.
    await want(false);
    const known = someone();
    const lead = await staffLead(side, { email: known.email });
    await want(true);
    const second = await send(side, { person: known });
    await work(side);
    await expectLead(side, second, lead.id);
    await want(false);
    await work(side);
    expect((await leadsWith(side, who.email)).map((l) => l.id)).toEqual([
      await leadOf(side, entryId),
    ]);
  });

  it('an offer without this kind of record: a new lead waits for it, one that is there is taken', async () => {
    const side = await own();
    const known = someone();
    const lead = await staffLead(side, known);
    await onKinds(side.t.tenantId, ['x_project']);
    const who = someone();
    // Two of one person: neither is lost, neither fails for good.
    const first = await send(side, { person: who });
    const again = await send(side, { person: who });
    const ofKnown = await send(side, { person: known });
    expect(new Set((await work(side)).map((run) => run.outcome))).toEqual(new Set(['done']));
    await waits(side, first, 'lead_refused');
    await waits(side, again, 'lead_refused');
    await expectLead(side, ofKnown, lead.id);
    expect(await leadsOf(side)).toEqual([
      expect.objectContaining({ id: lead.id, version: lead.version, values: lead.values }),
    ]);
    // Queued again while nothing changed: it waits as before.
    await resume(side);
    await waits(side, first, 'lead_refused');
    // The offer has the kind, and the daily walk finds both.
    await onKinds(side.t.tenantId, ['x_customer']);
    await resume(side);
    const made = await leadOf(side, first);
    expect(await leadOf(side, again)).toBe(made);
    expect((await leadsWith(side, who.email)).map((l) => l.id)).toEqual([made]);
    // So it is without any offer.
    await putOn(side.t.tenantId, null);
    const last = await send(side);
    await work(side);
    await leadOf(side, last);
  });

  it('bound to another type between b and c: one lead either way', async () => {
    const side = await own();
    const second = leadIds();
    await republish(side, (objects) => [
      ...objects,
      ...leadObjects(second).map((object) =>
        object.id === second.typeId ? ({ ...object, key: 'x_partner' } as typeof object) : object,
      ),
    ]);
    await work(side);

    // The same run goes on with what it read in part a.
    let moved = false;
    entryHooks.at = async (seam) => {
      if (seam !== 'b' || moved) return;
      moved = true;
      await bind(side, second);
    };
    const first = await send(side);
    await work(side);
    expect(moved).toBe(true);
    expect(await entryOf(side, first)).toMatchObject({ ...DONE, type_id: side.ids.typeId });
    expect(await leadsOf(side)).toHaveLength(1);
    expect(await leadsOf(side, second.typeId)).toEqual([]);

    // A run that ended there: what was fixed for a lead that is not there is let go.
    const gone = stopAfterB(() => bind(side, side.ids));
    const next = await send(side);
    expect((await work(side)).map((run) => run.outcome)).toEqual(['failed', 'done']);
    expect(gone.stopped).toBe(true);
    expect(await entryOf(side, next)).toMatchObject({ ...DONE, type_id: side.ids.typeId });
    expect(await leadsOf(side)).toHaveLength(2);
    expect(await leadsOf(side, second.typeId)).toEqual([]);

    // The same with a lead that is there: it stands, whatever is bound now, also nothing that fits.
    for (const now of [second, { ...second, email: second.note }]) {
      await bind(side, side.ids);
      const who = someone();
      const lead = await staffLead(side, { email: who.email });
      const before = await leadsOf(side);
      const stays = stopAfterB(() => bind(side, now));
      const entryId = await send(side, { person: who });
      await work(side);
      expect(stays.stopped).toBe(true);
      await expectLead(side, entryId, lead.id);
      expect(await leadsOf(side)).toEqual(before);
    }
    expect(await leadsOf(side, second.typeId)).toEqual([]);
    expect(await outcomesOf(side.t)).toHaveLength(4);
  });
});

describe('a search that takes too long', () => {
  it('ends with its own error, never with the answer that there is none', async () => {
    const side = await own();
    const { email } = someone();
    await staffLead(side, { email });
    await plantLeads(
      side,
      Array.from({ length: 300 }, () => ({ name: `Ask for ${email}` })),
    );
    const schema = await publishedSchema(side.t.tenantId);
    const binding = await readEntryBinding(side.db, schema);
    const records = entryRecords({ db: side.db, actor, schema, binding, entryTypeId: null });
    const real = performance.now.bind(performance);
    let late = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => real() + late);
    const search = side.db.read((tx) =>
      records.findLeads(
        {
          ...tx,
          // Its time is over when the first page is there.
          query: async (text, params) => {
            const rows = await tx.query(text, params);
            late = FIND_MS;
            return rows as never;
          },
        },
        { email, phone: null },
      ),
    );
    await expect(search).rejects.toMatchObject({ code: 'lead_search' });
  });

  it('is written down, and the next try finds the lead', async () => {
    const who = someone();
    const lead = await staffLead(a, { email: who.email });
    const [key] = personKeys(a.t.tenantId, who) as [string];
    // Somebody else has the person's lock for longer than a transaction of the app may last.
    const held = await holding(a, (c) =>
      c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        personLock(a.t.tenantId, key),
      ]),
    );
    const codes: (string | null)[] = [];
    entryHooks.at = async (seam, entryId) => {
      if (seam !== 'a') return;
      codes.push((await entryOf(a, entryId)).error_code);
      if (codes.length === 2) await held.release();
    };
    const entryId = await send(a, { person: who });
    const runs = await work(a);
    expect(runs.map((run) => run.outcome)).toEqual(['failed', 'done']);
    expect(codes).toEqual([null, 'lead_search']);
    await expectLead(a, entryId, lead.id);
  }, 60_000);
});

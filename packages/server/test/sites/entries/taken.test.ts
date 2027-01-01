// What may happen to an entry and its lead while the job works on them (track TWS8, step S03): the
// entry is ended, deleted or begun anew before its lead is made, also while the record store waits for
// the entry's lock; the lead is deleted between two parts. No lead for an entry that is gone, and no
// outcome of a lead that is gone. Tenants of this file only.
import type { TenantWriteTx } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { endWithoutLead } from '../../../src/sites/entries/store.ts';
import { inChange, outcomesOf } from '../seams-support.ts';
import {
  auditOf,
  behind,
  changed,
  changing,
  entriesOf,
  entryOf,
  type LeadSide,
  leadSide,
  leadStore,
  leadsWith,
  republish,
  send,
  someone,
  staffLead,
  until,
  waitingBehind,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let side: LeadSide;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  side = await leadSide();
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
});

type Take = (tx: TenantWriteTx, entryId: string) => Promise<unknown>;
/** Every way an entry may be lost to the one who makes its lead. */
const ways: Record<'ended' | 'deleted' | 'begun anew', Take> = {
  ended: (tx, id) => endWithoutLead(tx, { id }, 'person_erased', { all: true }),
  deleted: (tx, id) =>
    tx.query('delete from tenant.site_entries where tenant_id = $1::uuid and id = $2::uuid', [
      tx.tenantId,
      id,
    ]),
  'begun anew': (tx, id) =>
    tx.query(
      `update tenant.site_entries set type_id = null, record_id = null, lead_command_id = null
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
};

/** Once, at the seam: `then` runs with the entry's id. */
function onceAt(seam: 'a' | 'b' | 'c', then: (entryId: string) => Promise<void>) {
  const state = { ran: false };
  entryHooks.at = async (now, entryId) => {
    if (now !== seam || state.ran) return;
    state.ran = true;
    await then(entryId);
  };
  return state;
}

describe('an entry that is taken away while its lead is made', { timeout: 30_000 }, () => {
  for (const [name, take] of Object.entries(ways)) {
    for (const when of ['between b and c', 'while the store waits for its lock'] as const) {
      it(`${name} ${when}`, async () => {
        const who = someone();
        let fixed: string | null = null;
        let open: Promise<void> = Promise.resolve();
        const state = onceAt('b', async (entryId) => {
          fixed = (await entryOf(side, entryId)).record_id;
          if (when === 'between b and c') {
            await inChange(side.t, (tx) => take(tx, entryId));
            return;
          }
          const held = await changing(side, (tx) => take(tx, entryId));
          open = until(
            'the store at the lock of the entry',
            async () => (await waitingBehind(side, held.pid)) === 1,
          ).finally(held.release);
          open.catch(() => {});
        });
        const entryId = await send(side, { person: who });
        const runs = await work(side);
        await open;
        expect(state.ran).toBe(true);
        expect(fixed).not.toBeNull();
        expect(runs.map((run) => run.outcome)).toEqual(['done']);
        const leads = await leadsWith(side, who.email);
        const outcomes = (await outcomesOf(side.t)).filter((o) => o.source_id === entryId);
        // Nothing was ever written of the record that was fixed.
        expect(await auditOf(side, fixed as unknown as string)).toEqual([]);
        if (name === 'begun anew') {
          expect(leads).toHaveLength(1);
          expect(leads[0]?.id).not.toBe(fixed);
          expect(await entryOf(side, entryId)).toMatchObject({
            state: 'done',
            record_id: leads[0]?.id,
          });
          expect(outcomes).toHaveLength(1);
          return;
        }
        expect(leads).toEqual([]);
        expect(outcomes).toEqual([]);
        const left = (await entriesOf(side)).find((e) => e.id === entryId);
        if (name === 'deleted') expect(left).toBeUndefined();
        else {
          expect(left).toMatchObject({
            state: 'failed',
            error_code: 'person_erased',
            answers: null,
            record_id: null,
          });
        }
      });
    }
  }
});

describe('a lead that is deleted while its entry is worked on', { timeout: 30_000 }, () => {
  const remove = async (id: string): Promise<void> => {
    const lead = await (await leadStore(side)).get(side.ids.typeId, id);
    await (await leadStore(side)).remove(side.ids.typeId, id, {
      expectedVersion: lead?.version as number,
    });
  };

  for (const seam of ['a', 'b', 'c'] as const) {
    it(`one that was there, after ${seam}: the next one of this person, or a new one`, async () => {
      const who = someone();
      const lead = await staffLead(side, { email: who.email });
      const state = onceAt(seam, () => remove(lead.id));
      const entryId = await send(side, { person: who });
      expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
      expect(state.ran).toBe(true);
      const leads = await leadsWith(side, who.email);
      expect(leads).toHaveLength(1);
      expect(leads[0]?.id).not.toBe(lead.id);
      expect(await entryOf(side, entryId)).toMatchObject({
        state: 'done',
        record_id: leads[0]?.id,
      });
      const outcomes = (await outcomesOf(side.t)).filter((o) => o.source_id === entryId);
      expect(outcomes.map((o) => o.record_id)).toEqual([leads[0]?.id]);
    });
  }

  it('the one the entry made, after c: it is not made again, and the entry ends without one', async () => {
    const who = someone();
    const state = onceAt('c', async (entryId) =>
      remove((await entryOf(side, entryId)).record_id as string),
    );
    const entryId = await send(side, { person: who });
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    expect(state.ran).toBe(true);
    expect(await leadsWith(side, who.email)).toEqual([]);
    expect(await entryOf(side, entryId)).toMatchObject({
      state: 'failed',
      error_code: 'lead_gone',
      answers: null,
      record_id: null,
      consent: 'denied',
    });
    expect((await outcomesOf(side.t)).filter((o) => o.source_id === entryId)).toEqual([]);
  });
});

describe('an erasure while the store makes the lead', { timeout: 30_000 }, () => {
  // `makeLead` holds the entry before its record; an erasure holds its record before the entries. They
  // never wait for each other: the record being made is new, so nobody can hold it, and what the store
  // waits for beside it (here the lock of the type's unique fields) no erasure holds while it waits.
  for (const same of [false, true]) {
    it(`of ${same ? 'a lead with the same unique e-mail' : 'another lead'}: both end, and the entry has none`, async () => {
      const own = await leadSide();
      try {
        await republish(own, (objects) =>
          changed(objects, own.ids.email, { body: { unique: true } }),
        );
        await work(own);
        const states = await own.db.read((tx) =>
          tx.query<{ state: string }>(
            'select state from tenant.record_unique_fields where tenant_id = $1::uuid',
            [tx.tenantId],
          ),
        );
        expect(states.map((row) => row.state)).toEqual(['active']);

        const who = someone();
        let erasedLead = '';
        let stop: Awaited<ReturnType<typeof changing>> | undefined;
        onceAt('b', async () => {
          erasedLead = (await staffLead(own, same ? { email: who.email } : someone())).id;
          stop = await changing(own, (tx) =>
            tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
              `records.unique.type:${own.ids.typeId}:${tx.tenantId}`,
            ]),
          );
        });
        const entryId = await send(own, { person: who });
        const running = work(own);
        let maker: number | undefined;
        await until('the store at the unique fields', async () => {
          if (stop) [maker] = await behind(own, stop.pid);
          return maker !== undefined;
        });
        const { records } = await recordTablesOf(own.db);
        const erasing = inChange(own.t, async (tx) => {
          await tx.query(
            `select 1 from ${records} where tenant_id = $1::uuid and id = $2::uuid for update`,
            [tx.tenantId, erasedLead],
          );
          const rows = await tx.query<{ id: string }>(
            `select id::text as id from tenant.site_entries
              where tenant_id = $1::uuid and person_keys && $2::text[] order by id for update`,
            [tx.tenantId, personKeys(tx.tenantId, who)],
          );
          for (const row of rows) await endWithoutLead(tx, row, 'person_erased', { all: true });
        });
        await until(
          'the erasure at the entry',
          async () => (await waitingBehind(own, maker as number)) === 1,
        );
        await stop?.release();
        await erasing;
        expect((await running).map((run) => run.outcome)).toEqual(['done']);
        expect(await entryOf(own, entryId)).toMatchObject({
          state: 'failed',
          error_code: 'person_erased',
          answers: null,
          record_id: null,
        });
        expect(await outcomesOf(own.t)).toEqual([]);
        // With the same e-mail the store refused it; else it was made before the erasure came.
        expect(await leadsWith(own, who.email)).toHaveLength(1);
      } finally {
        await purgeTenant(own.t.tenantId);
      }
    });
  }
});

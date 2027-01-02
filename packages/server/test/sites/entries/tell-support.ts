// What the tests of the one waiting run of `sites.entries.tell` (track TWS8, step S07t) share: which
// runs wait, a clock that is turned in the database instead of waited for, and an hour of leads in
// which every run is counted with what it asks and reads.
import { type Json, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { tellEntries } from '../../../src/sites/entries/tell.ts';
import { rowsOf } from '../store-support.ts';
import { tenantSql } from '../support.ts';
import { jobContext, plant } from './erase-support.ts';
import type { LeadSide } from './lead-support.ts';

const TOPIC = 'job.sites.entries.tell';

export interface OpenRun extends Record<string, unknown> {
  id: string;
  at: Date;
  payload: { entryId?: string; waits?: string[]; over?: string; again?: boolean };
}
/** The runs not done yet, the earliest first. */
export const openRuns = ({ t }: Pick<LeadSide, 't'>): Promise<OpenRun[]> =>
  rowsOf<OpenRun>(
    t,
    `select o.id::text as id, o.available_at as at, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = $2 and o.processed_at is null
      order by o.available_at, o.id`,
    [t.tenantId, TOPIC],
  );
/** Those of them whose time has not come at `now`. */
export const waitingRuns = async (
  side: Pick<LeadSide, 't'>,
  now = new Date(),
): Promise<OpenRun[]> => (await openRuns(side)).filter(({ at }) => at > now);

/** Lets `ms` pass for the notices a person had and for the runs that wait. */
export async function pass({ t }: Pick<LeadSide, 't'>, ms: number): Promise<void> {
  const back = `$2::int * interval '1 millisecond'`;
  const of = [t.tenantId, ms];
  await tenantSql(t, 'migrator', [
    [
      `update tenant.notifications set created_at = created_at - ${back} where tenant_id = $1::uuid`,
      of,
    ],
    ...['tenant.outbox', 'tenant.outbox_v2'].map((table): [string, unknown[]] => [
      `update ${table} set available_at = available_at - ${back}
        where tenant_id = $1::uuid and topic = '${TOPIC}' and processed_at is null`,
      of,
    ]),
  ]);
  // The pointers are the dispatcher's alone.
  await withConn('dispatch', t.target, (c) =>
    c.query(
      `update jobs.due set run_at = run_at - ${back}
        where tenant_id = $1::uuid and topic = '${TOPIC}'`,
      of,
    ),
  );
}

/** What one run asked the database and got, and whether it read everything. */
export interface RunCost {
  ownLead: boolean;
  statements: number;
  rows: number;
  readAll: boolean;
}
/** The statement that reads every entry still to be told. */
const READS_ALL = /e\.told_at is null[\s\S]*order by e\.created_at, e\.id limit/;
export interface Hour {
  runs: RunCost[];
  notices: number;
  /** The most runs that waited at one moment. */
  waited: number;
  ms: number;
}

/**
 * `leads` enquiries in the hour from `from`, one after the other, each with the run its end queues,
 * and every run that waits at its own time, until none is left. The time is the one given to the runs;
 * a notice is moved to the moment of its run. Notices there are of before must be older than an hour.
 */
export async function hourOfLeads(
  side: LeadSide,
  { leads, from, recordIds }: { leads: number; from: number; recordIds?: readonly string[] },
  tell: (ctx: JobContext, options: { now: Date }) => Promise<unknown> = tellEntries,
): Promise<Hour> {
  const { t, db } = side;
  const read = db.read;
  let cost: RunCost = { ownLead: false, statements: 0, rows: 0, readAll: false };
  // The same object, for a change knows the handle it was given; its own statements are not counted.
  db.read = (fn) =>
    read.call(db, (tx) =>
      fn(
        Object.assign(Object.create(tx), {
          tenantId: tx.tenantId,
          query: async (text: string, params: readonly unknown[]) => {
            const rows = await tx.query(text, params as never);
            cost.statements += 1;
            cost.rows += rows.length;
            if (READS_ALL.test(text)) cost.readAll = true;
            return rows;
          },
        }),
      ),
    ) as never;
  const runs: RunCost[] = [];
  const known = new Set((await openRuns(side)).map(({ id }) => id));
  type Due = { at: number; payload: Json; ownLead: boolean; id?: string };
  let due: Due[] = Array.from({ length: leads }, (_, i) => ({
    at: from + Math.floor((i * 3_600_000) / leads),
    payload: {},
    ownLead: true,
  }));
  let notices = 0;
  let waited = 0;
  let ms = 0;
  let lead = 0;
  try {
    for (;;) {
      due.sort((a, b) => a.at - b.at);
      const next = due.shift();
      if (!next) break;
      const now = new Date(next.at);
      let { payload } = next;
      if (next.ownLead) {
        const recordId = recordIds?.[lead] ?? newId();
        lead += 1;
        const [entryId] = await plant(side, [{ state: 'done', recordId, at: now.toISOString() }]);
        payload = { entryId: entryId as string };
      }
      const moment = new Date();
      cost = { ownLead: next.ownLead, statements: 0, rows: 0, readAll: false };
      const since = performance.now();
      const result = await tell(jobContext(side, 'sites.entries.tell', payload), { now });
      ms += performance.now() - since;
      runs.push(cost);
      // What it wrote is of its own moment, which is another day than today.
      const written = [t.tenantId, new Date(moment.getTime() - 50).toISOString()];
      const fresh = `tenant_id = $1::uuid and kind = 'sites.entry_new'
        and created_at between $2::timestamptz and $2::timestamptz + interval '5 minutes'`;
      const [told] = await rowsOf<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.notifications where ${fresh}`,
        written,
      );
      if (told && told.n > 0) {
        notices += told.n;
        await tenantSql(t, 'migrator', [
          [
            `update tenant.notifications set created_at = $3::timestamptz where ${fresh}`,
            [...written, now.toISOString()],
          ],
        ]);
      }
      // As it was before this step: a run that comes again by itself.
      const again = (result as { again?: { afterSeconds: number } } | undefined)?.again;
      if (again) due.push({ at: next.at + again.afterSeconds * 1_000, payload, ownLead: false });
      const open = new Map((await openRuns(side)).map((run) => [run.id, run]));
      for (const [id, run] of open) {
        if (known.has(id)) continue;
        known.add(id);
        due.push({ at: run.at.getTime(), payload: run.payload, ownLead: false, id });
      }
      // One whose place another took ends without a run.
      due = due.filter(({ id }) => id === undefined || open.has(id));
      waited = Math.max(waited, due.filter(({ ownLead, at }) => !ownLead && at > next.at).length);
    }
  } finally {
    db.read = read;
  }
  return { runs, notices, waited, ms };
}

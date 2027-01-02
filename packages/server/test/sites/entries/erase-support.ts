// What the tests of erasing (track TWS8, step S05) share: the change in which track T12I will erase the
// person of a record, entries in any number and age, and what may be left of an emptied one.
import { type Change, commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { recordTablesOf } from '@erp/records/testing';
import { expect } from 'vitest';
import type { EntryPerson } from '../../../src/sites/entries/answers.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { eraseSitePerson } from '../../../src/sites/index.ts';
import { inChange } from '../seams-support.ts';
import { tenantSql } from '../support.ts';
import { entriesOf, entryOf, type LeadSide } from './lead-support.ts';

/**
 * An erasure as its caller does it: the record is held for update, the websites' list runs, and
 * `after` does what the caller does with the record itself. `first`: that comes before the list, the
 * wrong way round.
 */
export async function erase(
  side: LeadSide,
  recordId: string,
  over: { after?: (tx: TenantWriteTx) => Promise<unknown>; first?: boolean; typeId?: string } = {},
): Promise<void> {
  const { records } = await recordTablesOf(side.db);
  const { after = async () => {}, first = false, typeId = side.ids.typeId } = over;
  await inChange(side.t, async (tx) => {
    await tx.query(
      `select 1 from ${records} where tenant_id = $1::uuid and id = $2::uuid for update`,
      [tx.tenantId, recordId],
    );
    if (first) await after(tx);
    await eraseSitePerson(tx, typeId, recordId);
    if (!first) await after(tx);
  });
}
/** Takes every value off the record, as an erasure will. */
export const emptyRecord =
  (side: LeadSide, recordId: string) =>
  async (tx: TenantWriteTx): Promise<void> => {
    const { records } = await recordTablesOf(side.db);
    await tx.query(
      `update ${records} set data = '{}'::jsonb where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, recordId],
    );
  };

/** What an emptied entry still says: nothing of anybody. */
export const EMPTY = {
  answers: null,
  person_keys: [],
  visitor_id: null,
  landing: null,
  consent: 'denied',
  type_id: null,
  record_id: null,
  lead_command_id: null,
};
export const expectErased = async (
  side: LeadSide,
  entryId: string,
  state: 'failed' | 'done' = 'failed',
): Promise<void> => {
  expect(await entryOf(side, entryId)).toMatchObject({
    ...EMPTY,
    state,
    error_code: state === 'failed' ? 'person_erased' : null,
  });
};
/** The ids of the entries that are there, sorted. */
export const idsOf = async (side: LeadSide): Promise<string[]> =>
  (await entriesOf(side)).map((entry) => entry.id);

export interface Planted {
  id?: string;
  person?: Partial<EntryPerson>;
  kind?: 'form' | 'booking' | 'order';
  state?: 'held' | 'received' | 'done' | 'failed';
  suspect?: boolean;
  /** When it came; default now. */
  at?: string;
  visitorId?: string | null;
  recordId?: string | null;
  /** Its lead is being made by this entry. */
  makes?: boolean;
}
/** Entries as rows, without an event, of any state and age; their ids in the order given. */
export async function plant(side: LeadSide, given: readonly Planted[]): Promise<string[]> {
  const { tenantId } = side.t;
  const rows = given.map((entry) => {
    const person = { name: 'Anna Example', email: null, phone: null, ...entry.person };
    const { state = 'received', visitorId = null, recordId = null } = entry;
    return {
      id: entry.id ?? newId(),
      command: newId(),
      kind: entry.kind ?? 'form',
      state,
      suspect: entry.suspect ?? false,
      answers: { person, items: [] },
      keys: personKeys(tenantId, person),
      visitor: visitorId,
      consent: state === 'failed' ? 'denied' : visitorId === null ? 'unknown' : 'granted',
      type: recordId === null ? null : side.ids.typeId,
      record: recordId,
      make: entry.makes ? newId() : null,
      at: entry.at ?? new Date().toISOString(),
    };
  });
  await tenantSql(side.t, 'migrator', [
    [
      `insert into tenant.site_entries
         (tenant_id, id, site_id, version_id, page_key, section_id, kind, command_id, answers, state,
          suspect, person_keys, visitor_id, consent, type_id, record_id, lead_command_id, created_at)
       select $1::uuid, r.id, $2::uuid, $3::uuid, 'home', 'contact', r.kind, r.command, r.answers,
              r.state, r.suspect, array(select jsonb_array_elements_text(r.keys)), r.visitor,
              r.consent, r.type, r.record, r.make, r.at
         from jsonb_to_recordset($4::jsonb)
           as r(id uuid, command uuid, kind text, answers jsonb, state text, suspect boolean,
                keys jsonb, visitor uuid, consent text, type uuid, record uuid, make uuid,
                at timestamptz)`,
      [tenantId, side.site.siteId, side.site.versionId, JSON.stringify(rows)],
    ],
  ]);
  return rows.map((row) => row.id);
}

/** The context of one run of a job, as the runner gives it; without its "done". */
export function jobContext(
  side: Pick<LeadSide, 't' | 'db'>,
  job: string,
  payload?: NonNullable<JobContext['event']>['payload'],
): JobContext {
  return {
    job,
    tenantId: side.t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: side.db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    ...(payload === undefined
      ? {}
      : { event: { id: newId(), topic: 'test', payload, createdAt: new Date() } }),
    idempotencyKey: `${job}:${side.t.tenantId}:test`,
    commit: ((change: Change<unknown>) => commitChange(side.db, change)) as JobContext['commit'],
  };
}

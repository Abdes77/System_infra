// The isolation entries of the jobs of what strangers send to a website
// (packages/server/test/isolation-jobs/README.md; track TWS8, step S03).
//
// `sites.entry` takes the id of an entry. A, B and C each hold a waiting entry of the very same id and
// the same person, and B and C one more of their own. The type `lead` of the template is found by its
// keys, so A's event makes A's lead and ends A's entry (the control, read in `produced`); those that
// name B's and C's own entries, or their tenants, find nothing in A, and B's and C's go on waiting.
// More of what a run does beside another workspace: packages/server/test/isolation/site-entry-leads.test.ts.
//
// `sites.entries.resume` queues again what waits, also with a payload that names another tenant or a
// place behind C's entry: A's entry is queued and done, none of B or C.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { personKeys } from '../../src/sites/entries/keys.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

async function inTenant(tenantId: string, text: string, params: unknown[]) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows;
  });
}

const person = { name: 'Anna Example', email: 'anna@entries.example.test', phone: null };

/** A website with waiting entries of these ids, an hour old. */
async function seed(tenantId: string, ids: string[]): Promise<void> {
  const siteId = newId();
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [tenantId, siteId],
  );
  for (const id of ids) {
    await inTenant(
      tenantId,
      `insert into tenant.site_entries
         (tenant_id, id, site_id, version_id, page_key, section_id, kind, command_id, answers,
          state, suspect, person_keys, consent, created_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'home', 'contact', 'form', $5::uuid,
          $6::jsonb, 'received', false, $7::text[], 'unknown', now() - interval '1 hour')`,
      [
        tenantId,
        id,
        siteId,
        newId(),
        newId(),
        JSON.stringify({ person, items: [] }),
        personKeys(tenantId, person),
      ],
    );
  }
}
/** How far each of these entries is, and whether it names a lead. */
async function statesOf(tenantId: string, ids: string[]): Promise<string[]> {
  const rows = (await inTenant(
    tenantId,
    `select id::text as id, state || case when error_code is null then '' else ':' || error_code end
              || case when record_id is null then '' else ' with a lead' end as state
       from tenant.site_entries where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [tenantId, ids],
  )) as { id: string; state: string }[];
  return ids.map((id) => rows.find((row) => row.id === id)?.state ?? 'gone');
}
/** Takes the outcome of this entry of A out again: the case of `sites.forget` counts all of A's. */
async function withoutOutcome(tenantId: string, entryId: string): Promise<void> {
  const gone = await inTenant(
    tenantId,
    'delete from tenant.site_outcomes where tenant_id = $1::uuid and source_id = $2::uuid returning 1',
    [tenantId, entryId],
  );
  mustBe('outcomes of an entry of A', gone.length, 1);
}
function mustBe(what: string, got: unknown, wanted: unknown): void {
  if (JSON.stringify(got) !== JSON.stringify(wanted)) {
    throw new Error(`${what}: ${JSON.stringify(got)}`);
  }
}

const DONE = ['done with a lead'];
const WAIT = ['received', 'received'];
const ENTRY = 'job.sites.entry';
const one = { shared: newId(), ofB: newId(), ofC: newId() };
const RESUME = 'job.sites.entries.resume';
const many = { shared: newId(), ofB: newId(), ofC: newId() };

/** The pages the walks of this tenant queued. */
const walksOf = async (tenantId: string): Promise<number> => {
  const [row] = (await inTenant(
    tenantId,
    `select count(*)::int as n from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = 'site.entries.resume'`,
    [tenantId],
  )) as { n: number }[];
  return row?.n ?? 0;
};
let walksBefore = 0;

export const jobs: JobInputs = {
  'sites.entry': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seed(b.tenantId, [one.shared, one.ofB]);
      await seed(c.tenantId, [one.shared, one.ofC]);
    },
    prepare: ({ a }) => seed(a.tenantId, [one.shared]),
    events: ({ b, c }) => [
      { topic: ENTRY, payload: { entryId: one.shared } },
      { topic: ENTRY, payload: { entryId: one.ofB } },
      { topic: ENTRY, payload: { entryId: one.ofB, tenantId: b.tenantId } },
      { topic: ENTRY, payload: { entryId: one.ofC, tenantId: c.tenantId } },
    ],
    produced: async ({ a, b, c }) => {
      const mine = await statesOf(a.tenantId, [one.shared]);
      mustBe('sites.entry: A', mine, DONE);
      mustBe('sites.entry: B', await statesOf(b.tenantId, [one.shared, one.ofB]), WAIT);
      mustBe('sites.entry: C', await statesOf(c.tenantId, [one.shared, one.ofC]), WAIT);
      await withoutOutcome(a.tenantId, one.shared);
      return mine;
    },
  },
  'sites.entries.resume': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seed(b.tenantId, [many.shared, many.ofB]);
      await seed(c.tenantId, [many.shared, many.ofC]);
    },
    prepare: async ({ a }) => {
      walksBefore = await walksOf(a.tenantId);
      await seed(a.tenantId, [many.shared]);
    },
    events: ({ b, c }) => [
      { topic: RESUME, payload: {} },
      { topic: RESUME, payload: { tenantId: b.tenantId } },
      {
        topic: RESUME,
        payload: { tenantId: c.tenantId, after: { at: '2026-01-01 00:00:00+00', id: many.ofC } },
      },
    ],
    produced: async ({ a, b, c }) => {
      const mine = await statesOf(a.tenantId, [many.shared]);
      mustBe('sites.entries.resume: A', mine, DONE);
      const walks = (await walksOf(a.tenantId)) - walksBefore;
      if (walks < 1) throw new Error('sites.entries.resume: no walk of A queued anything');
      mustBe('resume: B', await statesOf(b.tenantId, [many.shared, many.ofB]), WAIT);
      mustBe('resume: C', await statesOf(c.tenantId, [many.shared, many.ofC]), WAIT);
      await withoutOutcome(a.tenantId, many.shared);
      return mine;
    },
  },
};

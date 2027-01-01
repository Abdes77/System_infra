// How long part b of the job `sites.entry` takes (track TWS8, step S03): looking for the lead of an
// entry as the app's own role, in a workspace with 100,000 leads and 20,000 entries, beside another
// one of the same size. Under half a second each; only an address that the text of every lead holds
// takes longer, for every one of them is read.
//   ERP_SLOW_TESTS=1 pnpm test packages/server/test/sites/entries/look.slow.test.ts
// Tenants of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { searchWords } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { candidates, FIND_MS, LAST_ID } from '../../../src/sites/entries/records.ts';
import {
  entryOf,
  type LeadSide,
  leadSide,
  plantLeads,
  sendAs,
  someone,
  spaced,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const LEADS = 100_000;
const ENTRIES = 20_000;
const SLICE = 10_000;
const LIMIT_MS = 500;

const emailOf = (n: number): string => `guest-${n}@many.example.test`;
const phoneOf = (n: number): string => `+4673${String(1_000_000 + n)}`;

/** The leads, with the text the record store indexes, and entries that are done. */
async function fill(side: LeadSide): Promise<void> {
  const { t, site } = side;
  const { records } = await recordTablesOf(side.db);
  const batch = (from: number) => Array.from({ length: SLICE }, (_, i) => from + i);
  for (let from = 0; from < LEADS; from += SLICE) {
    await plantLeads(
      side,
      batch(from).map((n) => ({ name: `Guest ${n}`, email: emailOf(n), phone: phoneOf(n) })),
    );
  }
  await withConn('migrator', t.target, async (c) => {
    for (let from = 0; from < ENTRIES; from += SLICE) {
      const rows = batch(from).map((n) => {
        const person = { name: `Guest ${n}`, email: emailOf(n), phone: phoneOf(n) };
        return {
          id: newId(),
          command: newId(),
          answers: { person, items: [] },
          keys: personKeys(t.tenantId, person),
        };
      });
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into tenant.site_entries
           (tenant_id, id, site_id, version_id, page_key, section_id, kind, command_id, answers,
            state, suspect, person_keys, consent)
         select $1::uuid, r.id, $2::uuid, $3::uuid, 'home', 'contact', 'form', r.command, r.answers,
                'done', false, array(select jsonb_array_elements_text(r.keys)), 'unknown'
           from jsonb_to_recordset($4::jsonb) as r(id uuid, command uuid, answers jsonb, keys jsonb)`,
        [t.tenantId, site.siteId, site.versionId, JSON.stringify(rows)],
      );
      await c.query('commit');
    }
    for (const table of [records, 'tenant.search_index', 'tenant.site_entries']) {
      await c.query(`analyze ${table}`);
    }
  });
}

let side: LeadSide;
let beside: LeadSide;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  side = await leadSide();
  beside = await leadSide();
  await fill(beside);
  await fill(side);
}, 900_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const one of [side, beside]) if (one) await purgeTenant(one.t.tenantId);
}, 300_000);

const RUNS = 20;
/** Part b of `RUNS` entries of this person: the longest but one, which is p95 of twenty. */
async function timed(name: string, person: Parameters<typeof sendAs>[1], known: boolean) {
  const times: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    let from = 0;
    entryHooks.at = (seam) => {
      if (seam === 'a') from = performance.now();
      if (seam === 'b') times.push(performance.now() - from);
    };
    const entryId = await sendAs(side, person);
    await work(side);
    const entry = await entryOf(side, entryId);
    expect(entry.state, name).toBe('done');
    // The first of those nobody knows is made, the next ones find it.
    expect(entry.lead_command_id !== null, name).toBe(!known && run === 0);
  }
  times.sort((a, b) => a - b);
  const [median, p95] = [times[RUNS / 2] as number, times[RUNS - 2] as number];
  console.log(`part b, ${name}: median ${Math.round(median)} ms, p95 ${Math.round(p95)} ms`);
  return p95;
}

it('how the app looks into the index', async () => {
  const rows = await side.db.read(async (tx) => {
    const [role] = await tx.query<{ role: string }>('select current_user as role');
    expect(role?.role).toBe('erp_client');
    return tx.query<{ 'QUERY PLAN': string }>(`explain (analyze, buffers) ${candidates(1)}`, [
      tx.tenantId,
      side.ids.typeId,
      LAST_ID,
      200,
      searchWords(emailOf(0)).join(' '),
    ]);
  });
  console.log(rows.map((row) => row['QUERY PLAN']).join('\n'));
});

it('finds the oldest and the newest of 100,000 leads, and that there is none, in time', async () => {
  const cases: [string, Parameters<typeof sendAs>[1], boolean][] = [
    ['the oldest, by e-mail', { email: emailOf(0) }, true],
    ['the newest, by e-mail', { email: emailOf(LEADS - 1) }, true],
    ['the oldest, by number', { phone: spaced(phoneOf(0)) }, true],
    ['one in the middle, by both', { email: emailOf(50_000), phone: phoneOf(7) }, true],
    ['nobody', someone(), false],
    // Each of its words is in every lead.
    ['nobody, in the most common words', { email: 'guest@example.test' }, false],
  ];
  for (const given of cases) expect(await timed(...given), given[0]).toBeLessThan(LIMIT_MS);
}, 300_000);

it('reads all 100,000 when the text of every one holds the address, within the time of a search', async () => {
  // `guest-1@many.example.test` ends with it: each lead has to be read to know that it is another.
  const p95 = await timed('nobody, in every text', { email: 'many@example.test' }, false);
  expect(p95).toBeLessThan(FIND_MS);
}, 300_000);

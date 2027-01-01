// What an erasure of a person leaves of what they sent to a website (track TWS8, step S05;
// autobuild/SPEC.md Q45.809). Every field carries a word of its own, and every table of the
// workspace and of the platform, and every file of an export, is searched for them. What was
// written, and the landing address, are nowhere; name, e-mail and phone are in the lead and in
// what the record store keeps of it, which is track T12I's to empty. The hashes of the e-mail and the
// phone, by which the entries are found, are only ever in the entries. The places are named one by one: a
// new one turns this red, and whoever adds it says what empties it. A tenant of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createExportRunner } from '../../../../server-admin/src/lifecycle/export.ts';
import { createOperation } from '../../../../server-admin/src/lifecycle/operations.ts';
import { opsStore } from '../../../../server-admin/src/lifecycle/ops-store.ts';
import { stubStores } from '../../../../server-admin/test/lifecycle/delete-support.ts';
import {
  exportedFile,
  readArchive,
  runExport,
} from '../../../../server-admin/test/lifecycle/export-support.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import type { EntryInput } from '../../../src/sites/index.ts';
import { closeEntry, recordSiteOutcome, releaseEntry } from '../../../src/sites/index.ts';
import { fakeVisitors } from '../../../src/sites/testing.ts';
import { inChange, outcome } from '../seams-support.ts';
import { erase } from './erase-support.ts';
import { entriesOf, entryOf, type LeadSide, leadSide, send, work } from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** One word for each field, as it can be found in a row, an index of words, or a file. */
const MARKS = {
  name: 'zqvname',
  email: 'zqvmail',
  phone: '46709988776',
  label: 'zqvlabel',
  message: 'zqvmessage',
  text: 'zqvtext',
  landing: 'zqvlanding',
  campaign: 'zqvcampaign',
  click: 'zqvclick',
} as const;
/** What the entries are found by, of this workspace: set when it is there. */
const HASHES = { emailHash: '', phoneHash: '' };
type Mark = keyof typeof MARKS | keyof typeof HASHES;
const marks = (): [Mark, string][] => Object.entries({ ...MARKS, ...HASHES }) as [Mark, string][];
/**
 * Where the record store keeps the lead: its audit row, its history, itself and its words. An export
 * holds the same.
 */
const OF_THE_STORE = [
  'tenant.audit_log',
  'tenant.record_versions',
  'tenant.records',
  'tenant.search_index',
];
const OF_THE_LEAD: readonly Mark[] = ['name', 'email', 'phone'];

const PERSON = {
  name: 'Zqvname Example',
  email: 'zqvmail@customer.example.test',
  phone: '+46 70 998 87 76',
};

let side: LeadSide;
let visitors: ReturnType<typeof fakeVisitors>;
beforeAll(async () => {
  stubStores();
  resetJobs();
  registerServerJobs();
  visitors = fakeVisitors();
  side = await leadSide();
  const [email, phone] = personKeys(side.t.tenantId, PERSON) as [string, string];
  Object.assign(HASHES, { emailHash: email, phoneHash: phone });
}, 60_000);
afterAll(async () => {
  visitors?.restore();
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
});

type Places = Partial<Record<Mark, string[]>>;
/** A table that was moved to a new one (`records_v2`) is the same place. */
const found = (into: Places, name: string, text: string): void => {
  const place = name.replace(/_v2$/, '');
  const plain = text.toLowerCase();
  for (const [mark, word] of marks()) {
    if (!plain.includes(word)) continue;
    const places = into[mark] ?? [];
    into[mark] = places.includes(place) ? places : [...places, place];
  }
};

/** The tables in which a mark stands, of the workspace's database and of the platform's. */
async function inTables(): Promise<Places> {
  const places: Places = {};
  let searched = 0;
  for (const target of ['tenant', 'platform'] as const) {
    await withConn('migrator', target === 'tenant' ? side.t.target : 'platform', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [side.t.tenantId]);
      const tables = await c.query<{ name: string }>(
        `select format('%I.%I', n.nspname, r.relname) as name
           from pg_class r join pg_namespace n on n.oid = r.relnamespace
          where r.relkind in ('r', 'p') and not r.relispartition and n.nspname = $1
            and has_table_privilege(r.oid, 'select')
          order by 1`,
        [target],
      );
      for (const { name } of tables) {
        const rows = await c.query<{ row: string }>(
          `select t::text as row from ${name} t where t::text ~* $1`,
          [
            marks()
              .map(([, word]) => word)
              .join('|'),
          ],
        );
        for (const { row } of rows) found(places, name, row);
      }
      searched += tables.length;
      await c.query('commit');
    });
  }
  // The walk really saw the tables.
  expect(searched).toBeGreaterThan(200);
  return places;
}
/** The files of an export in which a mark stands, without the number of their page. */
async function inExport(): Promise<Places> {
  const start = new Date();
  const { id } = await createOperation(side.t.tenantId, 'export', { notBefore: start });
  expect((await runExport(id, { runner: createExportRunner({}), start })).state).toBe('done');
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  const archive = readArchive(await exportedFile(id, store));
  const places: Places = {};
  for (const [name, bytes] of archive.entries) {
    found(places, name.split('/').slice(0, 2).join('.'), bytes.toString('utf8'));
  }
  expect(archive.names.some((name) => name.startsWith('tenant/site_entries/'))).toBe(true);
  return places;
}
const sorted = (places: string[] = []): string[] => places.toSorted();

it('leaves nothing of what was written, and the person only in the lead', async () => {
  const visitorId = newId();
  await visitors.add(side.site.siteId, visitorId);
  const given = (over: Partial<EntryInput> = {}): Partial<EntryInput> => ({
    person: PERSON,
    answers: [
      { label: 'zqvlabel one', kind: 'message', value: 'zqvmessage' },
      { label: 'zqvlabel two', kind: 'text', value: 'zqvtext' },
    ],
    visitorId,
    landingUrl: 'https://www.example.test/zqvlanding?utm_campaign=zqvcampaign&gclid=zqvclick',
    consent: 'granted',
    ...over,
  });
  const done = await send(side, given());
  await work(side);
  const leadId = (await entryOf(side, done)).record_id as string;
  // One in every other state beside it: suspect, held, ended, released and waiting for its lead.
  await send(side, given({ suspect: true }));
  await send(side, given({ kind: 'booking', hold: true }));
  const ended = await send(side, given({ kind: 'booking', hold: true }));
  await inChange(side.t, (tx) => closeEntry(tx, ended, 'not_booked'));
  const ordered = await send(side, given({ kind: 'order', hold: true }));
  await inChange(side.t, async (tx) => {
    const { landingUrl, consent } = given() as EntryInput;
    const { id } = await recordSiteOutcome(
      tx,
      outcome(side.site, { via: 'booking', kind: 'booking', visitorId, landingUrl, consent }),
    );
    await releaseEntry(tx, ordered, id);
  });

  const before = await inTables();
  for (const mark of ['label', 'message', 'text', 'emailHash', 'phoneHash'] as const) {
    expect(sorted(before[mark]), mark).toEqual(['tenant.site_entries']);
  }
  for (const mark of ['landing', 'campaign', 'click'] as const) {
    expect(sorted(before[mark]), mark).toEqual(['tenant.site_entries', 'tenant.site_outcomes']);
  }

  await erase(side, leadId);
  await work(side);
  expect(await entriesOf(side)).toHaveLength(4);

  const [tables, files] = [await inTables(), await inExport()];
  for (const [mark] of marks()) {
    const left = OF_THE_LEAD.includes(mark);
    expect(sorted(tables[mark]), mark).toEqual(left ? OF_THE_STORE : []);
    expect(sorted(files[mark]), mark).toEqual(left ? OF_THE_STORE : []);
  }
}, 120_000);

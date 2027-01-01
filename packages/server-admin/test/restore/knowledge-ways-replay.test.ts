// The replay hook `knowledge.ways` (TWS11S09c): a tenant restore never confirms again what the tenant
// withdrew (also finding TWS11-S07-3: a declined page came back as confirmed). Of what was in force
// before the restore and what the snapshot holds, the stricter stays. What a declined page gave the
// business profile, and the choices of the open questions, goes with it (finding TWS11-S09c-1).
// - Two whole runs over one capture (tag `admin-restore-knowledge-ways`): A, whose public pages and
//   pictures were changed through the product since the point, and C, whose sources and pages are
//   staged without the columns of migration 4545, as from an older snapshot. B is never run and holds
//   rows with A's ids: none of them changes.
// - The repair alone, in a change of the admin role, for what one capture cannot hold at once: a
//   website removed or no longer confirmed, bytes that have another id by now, a picture that was
//   cleared away, a second restore to another point. Each is run twice in its transaction, and the second run changes nothing.
// Rows of the restore point are written by SQL, without an audit entry: the capture is dated back, so
// an entry written now would lie after the point. That a process has the hook once is told by the
// lists in knowledge-replay.test.ts (the staff jobs) and tools/tenant-restore/test/cli.test.ts.
import { createHash } from 'node:crypto';
import { type Actor, AUDIT_LOG_SOURCE, commitChange, getTenantDb, restoreStagePut } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { keepWithdrawnAfterRestore, waysInForce } from '@erp/server/knowledge/public-pages-restore';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  clearPicture,
  hidePicture,
  RESTORE_APPLIED,
  removePicture,
} from '../../../server/src/knowledge/pictures.ts';
import {
  addPublicPage,
  confirmPublicPage,
  listPublicPages,
  removePublicPage,
} from '../../../server/src/knowledge/public-pages.ts';
import { removeSource } from '../../../server/src/knowledge/sources.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { APPLIED_ACTION } from '../../src/restore/swap.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, onTenant, type Query, tenantState } from './swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const kit = restoreKit('admin-restore-knowledge-ways');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
/** The version of every row at the point. */
const VERSION = 3;

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let c: RestoreTestTenant;
let at: Date;

/** A's public pages, named for what happened to them since the point; all confirmed at it but one. */
const P = {
  declined: newId(),
  listedAgain: newId(),
  confirmedAgain: newId(),
  gone: newId(),
  untouched: newId(),
  reading: newId(),
  /** Declined at the point, confirmed since. */
  declinedThen: newId(),
};
const WEBSITE = newId();
const F = { declined: newId(), edited: newId(), untouched: newId(), website: newId() };
/** A's pictures; `shownAgain` is hidden at the point, the others are shown. */
const I = { hidden: newId(), removed: newId(), shownAgain: newId(), untouched: newId() };
const Q = { phone: newId(), email: newId() };
const C = { page: newId(), website: newId(), fact: newId() };

const actorOf = (t: RestoreTestTenant): Actor => ({
  userId: t.ownerId,
  staffId: null,
  requestId: newId(),
});

// ---- rows of the point ----

const urlOf = (id: string) => `https://places.example.org/${id}`;

interface SourceSeed {
  kind?: 'website' | 'public_page';
  state?: 'confirmed' | 'declined' | 'proposed';
  status?: string;
}
const putSource = (
  q: Query,
  t: RestoreTestTenant,
  id: string,
  { kind = 'public_page', state = 'confirmed', status = 'ready' }: SourceSeed = {},
) =>
  q(
    `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, found_by,
       confirmed_at, confirmed_by, declined_at, pages_found, last_crawl_at, version)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6, 'tenant',
       case when $7 = 'confirmed' then '2026-01-05T08:00:00Z'::timestamptz end,
       case when $7 = 'confirmed' then $8::uuid end,
       case when $7 = 'declined' then '2026-01-05T08:00:00Z'::timestamptz end, 1,
       '2026-01-05T09:00:00Z', $9)`,
    [
      t.tenantId,
      id,
      kind,
      kind === 'website' ? `https://${id}.example.com/` : urlOf(id),
      kind === 'website' ? `${id}.example.com` : 'places.example.org',
      status,
      state,
      t.ownerId,
      VERSION,
    ],
  );

/** The numbers and names of the pages in the profile. */
const PHONE = { declined: '+46 8 465 00 41', untouched: '+46 8 465 00 43' };
const NAME = { declined: 'Exempel Tak Nord', untouched: 'Exempel Tak' };

type Field = { value: unknown; from: string; url: string | null; at: string };
const field = (value: unknown, from: string, url: string | null = null): Field => ({
  value,
  from,
  url,
  at: '2026-01-05T09:00:00.000Z',
});
const putProfile = (q: Query, t: RestoreTestTenant, fields: Record<string, Field>) =>
  q(
    `insert into tenant.knowledge_profile (tenant_id, fields, version) values ($1::uuid, $2::jsonb, $3)`,
    [t.tenantId, JSON.stringify(fields), VERSION],
  );
const putQuestion = (
  q: Query,
  t: RestoreTestTenant,
  id: string,
  key: string,
  { choices = null, answer = null }: { choices?: string[] | null; answer?: string | null },
) =>
  q(
    `insert into tenant.knowledge_questions (tenant_id, id, key, asked_for, state, choices, answer,
       answered_at, answered_by, version)
     values ($1::uuid, $2::uuid, $3, 'site', case when $5::text is null then 'open' else 'answered' end,
       $4::text::jsonb, $5::text::jsonb, case when $5::text is not null then now() end,
       case when $5::text is not null then $6::uuid end, $7)`,
    [
      t.tenantId,
      id,
      key,
      choices === null ? null : JSON.stringify(choices),
      answer === null ? null : JSON.stringify(answer),
      t.ownerId,
      VERSION,
    ],
  );

/** What a page gave: `{ phone, names }`. */
const foundOf = (id: string, fields: Record<string, string[]>) => ({
  url: urlOf(id),
  from: 'public',
  fields: Object.fromEntries(
    Object.entries(fields).map(([name, values]) => [
      name,
      values.map((value) => ({ value, url: urlOf(id), sure: 3 })),
    ]),
  ),
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** A page row that was read, and names these pictures as stored. */
const putPage = (
  q: Query,
  t: RestoreTestTenant,
  sourceId: string,
  pictures: readonly string[] = [],
  found: Record<string, string[]> | null = null,
) =>
  q(
    `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth,
       fetched_at, content_hash, pictures, says, found)
     values ($1::uuid, $2::uuid, $3, $4, 'read', 0, '2026-01-05T09:00:00Z', $5, $6::jsonb, '{}',
       $7::text::jsonb)`,
    [
      t.tenantId,
      sourceId,
      sha(sourceId),
      urlOf(sourceId),
      sha('a text'),
      JSON.stringify(
        pictures.map((image) => ({
          src: `https://example.com/${image}.png`,
          alt: null,
          role: 'photo',
          state: 'stored',
          code: null,
          tries: 1,
          image,
        })),
      ),
      found === null ? null : JSON.stringify(foundOf(sourceId, found)),
    ],
  );

const putFact = (
  q: Query,
  t: RestoreTestTenant,
  id: string,
  sourceId: string,
  { origin = 'public', edited = false } = {},
) =>
  q(
    `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title, content,
       quote, key, edited_by, version)
     values ($1::uuid, $2::uuid, $3::uuid, $4, 'services', $5, $5, $5, $5,
       case when $6::boolean then $7::uuid end, $8)`,
    [t.tenantId, id, sourceId, origin, `Fact ${id}`, edited, t.ownerId, VERSION],
  );

const putPicture = (
  q: Query,
  t: RestoreTestTenant,
  id: string,
  { hidden = false, bytes = id } = {},
) =>
  q(
    `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256, width,
       height, role, alt, hidden, version)
     values ($1::uuid, $2::uuid, 'website', 'https://example.com/', $3, $4, 40, 30, 'photo', 'A roof',
       $5, $6)`,
    [t.tenantId, id, `t/${t.tenantId}/${id}`, sha(`bytes ${bytes}`), hidden, VERSION],
  );

// ---- what is there ----

type Row = Record<string, unknown> & { id: string; version: number };
async function rowsOf(t: RestoreTestTenant, table: string): Promise<Record<string, Row>> {
  const rows = await onTenant(t.tenantId, (q) =>
    q(`select to_jsonb(r) - 'search' as row from tenant.${table} r where r.tenant_id = $1::uuid`, [
      t.tenantId,
    ]),
  );
  return Object.fromEntries(rows.map((r) => [(r.row as Row).id, r.row as Row]));
}
const sourcesOf = (t: RestoreTestTenant) => rowsOf(t, 'knowledge_sources');
const factsOf = (t: RestoreTestTenant) => rowsOf(t, 'knowledge_items');
const picturesOf = (t: RestoreTestTenant) => rowsOf(t, 'knowledge_images');

/** A source in three words: `confirmed`, `declined` or `proposed`, and its status. */
const stateOf = (row: Row | undefined): string => {
  if (row === undefined) return 'gone';
  expect(row.confirmed_at === null, 'who and when go together').toBe(row.confirmed_by === null);
  if (row.declined_at !== null)
    return `declined${row.confirmed_at === null ? '' : '!'} ${row.status}`;
  return `${row.confirmed_at === null ? 'proposed' : 'confirmed'} ${row.status}`;
};
const pictureState = (row: Row | undefined): string => {
  if (row === undefined) return 'gone';
  const key = String(row.object_key);
  if (key === 'removed' || key === 'cleared') {
    expect([row.hidden, row.alt, row.page_url]).toEqual([true, null, null]);
    return key;
  }
  return row.hidden === true ? 'hidden' : 'shown';
};
const named = <T>(ids: Record<string, string>, tell: (id: string) => T): Record<string, T> =>
  Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, tell(id)]));

/** The fields of the profile as they are stored, and its version. */
async function profileOf(t: RestoreTestTenant) {
  const [row] = await onTenant(t.tenantId, (q) =>
    q('select fields, version from tenant.knowledge_profile where tenant_id = $1::uuid', [
      t.tenantId,
    ]),
  );
  return row as { fields: Record<string, Field>; version: number };
}
const questionsOf = (t: RestoreTestTenant) => rowsOf(t, 'knowledge_questions');

/** The text hash of a source's page, and the pictures it names: their state and id. */
async function pageOf(t: RestoreTestTenant, sourceId: string) {
  const [row] = await onTenant(t.tenantId, (q) =>
    q(
      `select content_hash, pictures from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid`,
      [t.tenantId, sourceId],
    ),
  );
  return row as { content_hash: string | null; pictures: Record<string, unknown>[] } | undefined;
}

// ---- the engine and the repair ----

let ahead = 0;
/** Each call is a new worker, after the lease of the last one. */
const engine = (budgetMs: number): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs,
  };
};

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine(20_000));
    if (res.done || res.state === 'needs_command') break;
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}

/** A finished dry run of the tenant, then its real run (not advanced). */
async function realRun(t: RestoreTestTenant): Promise<string> {
  const dry = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: 'knowledge ways test' },
    staff.actor(),
    { source: kit.source },
  );
  await runToEnd(dry.runId);
  const { runId } = await requestRun(
    { previewRunId: dry.runId, confirmSubdomain: t.subdomain, confirmAccessChanges: true },
    staff.actor(),
    { source: kit.source },
  );
  return runId;
}

/** The repair as the swap runs it, twice; `rewind` puts the rows back. Answers what each run changed. */
async function repair(
  t: RestoreTestTenant,
  rewind: (q: Query) => Promise<unknown>,
): Promise<[number, number]> {
  const actor = { userId: null, staffId: staff.staffId, requestId: newId() };
  return commitChange(getTenantDb(t.tenantId, 'admin'), {
    actor,
    action: 'test.restore.repair',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx): Promise<[number, number]> => {
      const before = await waysInForce(tx);
      await rewind((text, params) => tx.query(text, params ? [...params] : []));
      return [
        await keepWithdrawnAfterRestore(tx, before, actor),
        await keepWithdrawnAfterRestore(tx, before, actor),
      ];
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.restore.repair', payload: {} }],
  });
}
/** Takes every knowledge row of the tenant away, as the swap does before it puts the snapshot's in. */
async function empty(q: Query, t: RestoreTestTenant): Promise<void> {
  for (const table of ['crawl_pages', 'items', 'images', 'sources', 'profile', 'questions']) {
    await q(`delete from tenant.knowledge_${table} where tenant_id = $1::uuid`, [t.tenantId]);
  }
}

// ---- the product's changes ----

const listed = async (t: RestoreTestTenant, id: string) => {
  const page = (await listPublicPages(getTenantDb(t.tenantId))).find((one) => one.id === id);
  if (page === undefined) throw new Error('not listed');
  return { id, expectedVersion: page.version };
};
const decline = async (t: RestoreTestTenant, id: string) =>
  removePublicPage(getTenantDb(t.tenantId), actorOf(t), await listed(t, id));
const list = (t: RestoreTestTenant, id: string) =>
  addPublicPage(getTenantDb(t.tenantId), actorOf(t), { url: urlOf(id), max: 20 });
const confirm = async (t: RestoreTestTenant, id: string) =>
  confirmPublicPage(getTenantDb(t.tenantId), actorOf(t), await listed(t, id));
const deleteSource = (t: RestoreTestTenant, id: string) =>
  onTenant(t.tenantId, (q) =>
    q('delete from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid', [
      t.tenantId,
      id,
    ]),
  );
const hide = (t: RestoreTestTenant, id: string, hidden: boolean) =>
  hidePicture(getTenantDb(t.tenantId), actorOf(t), { id, expectedVersion: VERSION, hidden });

/** A's profile at the point: a value of each origin, and of each kind of public page. */
const PROFILE: Record<string, Field> = {
  phone: field(PHONE.declined, 'public', urlOf(P.declined)),
  names: field([NAME.untouched, NAME.declined], 'public', urlOf(P.untouched)),
  languages: field(['sv', 'en'], 'public', urlOf(P.gone)),
  email: field('info@example.com', 'website', 'https://example.com/'),
  legalName: field('Exempel Tak AB', 'person', urlOf(P.declined)),
  registerNumber: field('556000-0001', 'answer'),
  vatNumber: field(null, 'person'),
};

let bBefore: Awaited<ReturnType<typeof tenantState>>;
let aAtPoint: { sources: Record<string, Row>; pictures: Record<string, Row> };

beforeAll(async () => {
  await kit.cleanUp();
  [staff, a, b, c] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('kwa'),
    seedRestoreTenant('kwb'),
    seedRestoreTenant('kwc'),
  ]);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);

  // At the point; B holds the same ids.
  for (const t of [a, b]) {
    await onTenant(t.tenantId, async (q) => {
      for (const [name, id] of Object.entries(P)) {
        await putSource(q, t, id, {
          state: name === 'declinedThen' ? 'declined' : 'confirmed',
          status: name === 'reading' ? 'queued' : 'ready',
        });
      }
      await putSource(q, t, WEBSITE, { kind: 'website', status: 'crawling' });
      await putPage(q, t, WEBSITE, Object.values(I));
      await putPage(q, t, P.declined, [], {
        phone: [PHONE.declined],
        names: [NAME.declined],
        languages: ['sv'],
      });
      await putPage(q, t, P.untouched, [], { phone: [PHONE.untouched], names: [NAME.untouched] });
      await putPage(q, t, P.gone, [], { languages: ['sv', 'en'] });
      await putProfile(q, t, PROFILE);
      await putQuestion(q, t, Q.phone, 'profile.phone', {
        choices: [PHONE.declined, PHONE.untouched],
      });
      await putQuestion(q, t, Q.email, 'profile.email', { answer: 'info@example.net' });
      await putFact(q, t, F.declined, P.declined);
      await putFact(q, t, F.edited, P.declined, { edited: true });
      await putFact(q, t, F.untouched, P.untouched);
      await putFact(q, t, F.website, WEBSITE, { origin: 'website' });
      for (const id of Object.values(I)) {
        await putPicture(q, t, id, { hidden: id === I.shownAgain });
      }
    });
  }
  await onTenant(c.tenantId, async (q) => {
    await putSource(q, c, C.page);
    await putSource(q, c, C.website, { kind: 'website' });
    await putPage(q, c, C.website);
    await putFact(q, c, C.fact, C.page);
    await putPage(q, c, C.page, [], { phone: [PHONE.declined] });
    await putProfile(q, c, {
      phone: field(PHONE.declined, 'public', urlOf(C.page)),
      legalName: field('Exempel Tak AB', 'person'),
    });
  });
  aAtPoint = { sources: await sourcesOf(a), pictures: await picturesOf(a) };
  await kit.capture(takenAt);

  // Since the point.
  await decline(a, P.declined);
  await decline(a, P.listedAgain);
  await list(a, P.listedAgain);
  await decline(a, P.confirmedAgain);
  await list(a, P.confirmedAgain);
  await confirm(a, P.confirmedAgain);
  await deleteSource(a, P.gone);
  await list(a, P.declinedThen);
  await confirm(a, P.declinedThen);
  await hide(a, I.hidden, true);
  await removePicture(getTenantDb(a.tenantId), actorOf(a), {
    id: I.removed,
    expectedVersion: VERSION,
  });
  await hide(a, I.shownAgain, false);
  // B declined the page and hid the picture that A left alone.
  await decline(b, P.untouched);
  await hide(b, I.untouched, true);
  await decline(c, C.page);
  bBefore = await tenantState(b.tenantId);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a whole restore', () => {
  it(
    'TWS11-S07-3: confirms and shows nothing that was withdrawn; the rest is as in the snapshot, B is untouched',
    async () => {
      const runId = await realRun(a);
      await runToEnd(runId);
      const [entry] = (await appliedEntries(a.tenantId, runId)) as { replays?: string[] }[];
      expect(entry?.replays).toContain('knowledge.ways');

      const sources = await sourcesOf(a);
      expect(named({ ...P, WEBSITE }, (id) => stateOf(sources[id]))).toEqual({
        declined: 'declined idle',
        listedAgain: 'proposed ready',
        confirmedAgain: 'confirmed ready',
        gone: 'proposed ready',
        untouched: 'confirmed ready',
        reading: 'confirmed idle',
        declinedThen: 'declined ready',
        WEBSITE: 'confirmed idle',
      });
      for (const id of [P.confirmedAgain, P.untouched]) {
        expect(sources[id]).toEqual({ ...aAtPoint.sources[id], version: sources[id]?.version });
      }

      const facts = await factsOf(a);
      expect(named(F, (id) => facts[id]?.archived_at !== null)).toEqual({
        declined: true,
        edited: false,
        untouched: false,
        website: false,
      });
      // TWS11-S09c-1: the declined page's number goes, and that of a page still confirmed takes its
      // place; of the list its name goes. What a person, an answer or the website gave stays, and so
      // does the value of the page that asks for a confirmation again, as its facts do; only the
      // entry the declined page gave too goes from its list, for no confirmed page gives it.
      const { fields } = await profileOf(a);
      expect(fields).toEqual({
        ...PROFILE,
        phone: { ...field(PHONE.untouched, 'public', urlOf(P.untouched)), at: fields.phone?.at },
        names: { ...PROFILE.names, value: [NAME.untouched], at: fields.names?.at },
        languages: { ...PROFILE.languages, value: ['en'], at: fields.languages?.at },
      });
      const questions = await questionsOf(a);
      expect(questions[Q.phone]).toMatchObject({ state: 'skipped', choices: [PHONE.untouched] });
      expect(questions[Q.email]).toMatchObject({ state: 'answered', answer: 'info@example.net' });
      const audit = await onTenant(a.tenantId, (q) =>
        q(
          `select action, actor_user_id, actor_staff_id, detail from ${AUDIT_LOG_SOURCE} a
            where tenant_id = $1::uuid and request_id = $2 and action like 'knowledge.%'
            order by action`,
          [a.tenantId, runId],
        ),
      );
      const none = { actor_user_id: null, actor_staff_id: null };
      expect(audit).toEqual([
        {
          ...none,
          action: 'knowledge.profile.update',
          detail: {
            changed: ['names', 'phone', 'languages'],
            kept: [],
            from: { names: 'public', phone: 'public', languages: 'public' },
            cleared: [],
          },
        },
        {
          ...none,
          action: 'knowledge.questions.take_back',
          detail: { questions: [{ id: Q.phone, key: 'profile.phone', state: 'skipped' }] },
        },
      ]);

      // The declined pages have no page rows, as after the removal itself; the others keep theirs.
      expect(await pageOf(a, P.declined)).toBeUndefined();
      expect(await pageOf(a, P.untouched)).toBeDefined();
      // What the website says too was not stored beside the declined page's fact.
      expect((await pageOf(a, WEBSITE))?.content_hash).toBeNull();

      const pictures = await picturesOf(a);
      expect(named(I, (id) => pictureState(pictures[id]))).toEqual({
        hidden: 'hidden',
        removed: 'removed',
        shownAgain: 'hidden',
        untouched: 'shown',
      });
      // A removed one keeps the hash of its bytes, so that no reading stores them again.
      expect(pictures[I.removed]?.sha256).toBe(aAtPoint.pictures[I.removed]?.sha256);
      expect(pictures[I.untouched]).toEqual({
        ...aAtPoint.pictures[I.untouched],
        version: pictures[I.untouched]?.version,
      });
      expect(await tenantState(b.tenantId)).toEqual(bBefore);
      // The job that looks for lost files listens to the swap's own event.
      expect(RESTORE_APPLIED).toBe(APPLIED_ACTION);
    },
    RUN_CASE_MS,
  );

  it(
    'a snapshot without the columns of 4545: the page is declined all the same, the website asks again',
    async () => {
      const runId = await realRun(c);
      for (let i = 0; i < 400; i++) {
        if ((await loadRestoreRun(runId))?.state === 'swapping') break;
        await advanceRun(runId, engine(0));
      }
      expect((await loadRestoreRun(runId))?.state).toBe('swapping');
      const newer: Record<string, string[]> = {
        knowledge_sources: ['confirmed_at', 'confirmed_by', 'found_by', 'declined_at'],
        knowledge_items: ['file_id', 'file_page'],
        knowledge_crawl_pages: ['found', 'pictures', 'says'],
      };
      for (const [table, names] of Object.entries(newer)) {
        const [page] = await onTenant(c.tenantId, (q) =>
          q(
            `select columns, (select jsonb_agg(r - $4::text[]) from jsonb_array_elements(rows) r)::text
                      as rows, jsonb_array_length(rows) as n
               from tenant.restore_stage
              where tenant_id = $1::uuid and run_id = $2::uuid and table_name = $3 and seq = 0`,
            [c.tenantId, runId, table, names],
          ),
        );
        const columns = page?.columns as string[];
        expect(columns).toEqual(expect.arrayContaining(names));
        const old = columns.filter((name) => !names.includes(name));
        const rows = String(page?.rows);
        expect(await restoreStagePut(c.tenantId, runId, table, 0, old, rows)).toBe(Number(page?.n));
      }
      await runToEnd(runId);
      const sources = await sourcesOf(c);
      expect([stateOf(sources[C.page]), stateOf(sources[C.website])]).toEqual([
        'declined idle',
        'proposed ready',
      ]);
      expect((await factsOf(c))[C.fact]?.archived_at).not.toBeNull();
      expect((await profileOf(c)).fields).toEqual({
        legalName: field('Exempel Tak AB', 'person'),
      });
    },
    RUN_CASE_MS,
  );
});

describe('the repair alone', () => {
  it.each([
    ['removed', 'crawling', 'proposed idle'],
    ['removed', 'ready', 'proposed ready'],
    ['no longer confirmed', 'ready', 'proposed ready'],
    ['confirmed as before', 'ready', 'confirmed ready'],
  ] as const)(
    'a website %s, %s in the snapshot, comes back %s',
    async (since, status, expected) => {
      const t = await seedRestoreTenant('kww');
      const [site, fact] = [newId(), newId()];
      const point = async (q: Query) => {
        await putSource(q, t, site, { kind: 'website', status });
        await putPage(q, t, site);
        await putFact(q, t, fact, site, { origin: 'website' });
      };
      await onTenant(t.tenantId, point);
      if (since === 'removed') {
        const db = getTenantDb(t.tenantId);
        await removeSource(db, actorOf(t), { id: site, expectedVersion: VERSION });
        expect(await sourcesOf(t)).toEqual({});
      } else if (since === 'no longer confirmed') {
        await onTenant(t.tenantId, (q) =>
          q(
            `update tenant.knowledge_sources set confirmed_at = null, confirmed_by = null
            where tenant_id = $1::uuid`,
            [t.tenantId],
          ),
        );
      }
      const [first, second] = await repair(t, async (q) => {
        await empty(q, t);
        await point(q);
      });
      expect([first, second]).toEqual([since === 'confirmed as before' ? 0 : 1, 0]);
      expect(stateOf((await sourcesOf(t))[site])).toBe(expected);
      // Its facts stay, and its pages are not looked at anew.
      expect((await factsOf(t))[fact]).toMatchObject({ archived_at: null, version: VERSION });
      expect((await pageOf(t, site))?.content_hash).not.toBeNull();
    },
  );

  it('bytes a person hid or removed under another id stay away', async () => {
    const t = await seedRestoreTenant('kwh');
    const [hidden, removed, other] = [newId(), newId(), newId()];
    const [hiddenNow, removedNow] = [newId(), newId()];
    const point = async (q: Query) => {
      for (const id of [hidden, removed, other]) await putPicture(q, t, id);
    };
    // Cleared away since, stored anew by a reading, and then a person decided.
    await onTenant(t.tenantId, async (q) => {
      await putPicture(q, t, hiddenNow, { bytes: hidden });
      await putPicture(q, t, removedNow, { bytes: removed });
      await putPicture(q, t, other);
    });
    await hide(t, hiddenNow, true);
    await removePicture(getTenantDb(t.tenantId), actorOf(t), {
      id: removedNow,
      expectedVersion: VERSION,
    });
    const changed = await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    expect(changed).toEqual([2, 0]);
    const pictures = await picturesOf(t);
    expect([hidden, removed, other].map((id) => pictureState(pictures[id]))).toEqual([
      'removed',
      'removed',
      'shown',
    ]);
    // They keep the hash of the bytes: a reading that meets them stores nothing.
    expect(pictures[hidden]?.sha256).toBe(sha(`bytes ${hidden}`));
  });

  it('a picture whose file was about to go is cleared away, and its page asks for it anew', async () => {
    const t = await seedRestoreTenant('kwc');
    const [site, away, stays] = [newId(), newId(), newId()];
    const point = async (q: Query) => {
      await putSource(q, t, site, { kind: 'website' });
      await putPage(q, t, site, [away, stays]);
      await putPicture(q, t, away);
      await putPicture(q, t, stays);
    };
    await onTenant(t.tenantId, point);
    await commitChange(getTenantDb(t.tenantId), {
      actor: actorOf(t),
      action: 'test.clear',
      object: { kind: 'test', id: away },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => clearPicture(tx, away),
      audit: () => ({}),
      events: () => [{ topic: 'test.clear', payload: {} }],
    });
    const changed = await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    expect(changed).toEqual([1, 0]);
    const pictures = await picturesOf(t);
    expect([away, stays].map((id) => pictureState(pictures[id]))).toEqual(['cleared', 'shown']);
    expect(pictures[away]?.sha256).toBe(sha(away));
    const src = (id: string) => `https://example.com/${id}.png`;
    expect((await pageOf(t, site))?.pictures).toEqual([
      { src: src(away), alt: null, role: 'photo', state: 'new', code: null },
      {
        src: src(stays),
        alt: null,
        role: 'photo',
        state: 'stored',
        code: null,
        tries: 1,
        image: stays,
      },
    ]);
  });

  it('the number of a declined page goes from the profile and the choices, once', async () => {
    const t = await seedRestoreTenant('kwp');
    const [page, second, standing, question] = [newId(), newId(), newId(), newId()];
    const point = async (q: Query) => {
      for (const id of [page, second]) {
        await putSource(q, t, id);
        await putPage(q, t, id, [], {
          phone: [PHONE.declined],
          legalName: ['Exempel Tak AB'],
          ...(id === second && { names: [NAME.declined] }),
        });
      }
      await putSource(q, t, standing);
      await putPage(q, t, standing, [], { names: [NAME.untouched] });
      await putProfile(q, t, {
        phone: field(PHONE.declined, 'public', urlOf(page)),
        legalName: field('Exempel Tak AB', 'public', urlOf(second)),
        names: field([NAME.untouched, NAME.declined], 'public', urlOf(standing)),
        email: field('info@example.com', 'website', 'https://example.com/'),
      });
      await putQuestion(q, t, question, 'profile.phone', {
        choices: [PHONE.declined, PHONE.untouched],
      });
    };
    await onTenant(t.tenantId, point);
    // Both are declined: neither holds up what the other one said.
    for (const id of [page, second]) await decline(t, id);
    const [first, again] = await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    // Two pages and their page rows, the profile for each of them, the question.
    expect([first, again]).toEqual([7, 0]);
    const { fields, version } = await profileOf(t);
    expect({ fields, version }).toEqual({
      fields: {
        email: field('info@example.com', 'website', 'https://example.com/'),
        names: { ...field([NAME.untouched], 'public', urlOf(standing)), at: fields.names?.at },
      },
      version: VERSION + 2,
    });
    expect((await questionsOf(t))[question]).toMatchObject({
      state: 'skipped',
      choices: null,
      version: VERSION + 1,
    });
  });

  it.each([
    ['a person wrote', 'person', null],
    ['a person cleared', 'person', null],
    ['a person answered', 'answer', null],
    ['the website gave', 'website', 'https://example.com/contact'],
    ['another confirmed page gave', 'public', 'other'],
  ])('a number %s stays, also when the declined page gave the same', async (what, from, at) => {
    const t = await seedRestoreTenant('kwn');
    const [page, other] = [newId(), newId()];
    const value = what === 'a person cleared' ? null : PHONE.declined;
    const phone = field(value, from, at === 'other' ? urlOf(other) : at);
    const point = async (q: Query) => {
      for (const id of [page, other]) {
        await putSource(q, t, id);
        await putPage(q, t, id, [], { phone: [PHONE.declined] });
      }
      await putProfile(q, t, { phone });
    };
    await onTenant(t.tenantId, point);
    await decline(t, page);
    const changed = await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    // The page and its page row.
    expect(changed).toEqual([2, 0]);
    expect(await profileOf(t)).toEqual({ fields: { phone }, version: VERSION });
  });

  it('a page declined in the snapshot too takes nothing more from the profile', async () => {
    const t = await seedRestoreTenant('kwq');
    const [page, other] = [newId(), newId()];
    // A value of the same site whose page was read under another address by now.
    const value = field(PHONE.untouched, 'public', 'https://places.example.org/moved');
    const point = async (q: Query) => {
      await putSource(q, t, page, { state: 'declined', status: 'idle' });
      // Rows of a declined page, as no change of today leaves them: they go, and give nothing.
      await putPage(q, t, page, [], { phone: [PHONE.declined] });
      await putSource(q, t, other);
      await putPage(q, t, other);
      await putProfile(q, t, { phone: value });
    };
    await onTenant(t.tenantId, point);
    const changed = await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    expect(changed).toEqual([1, 0]);
    expect(await pageOf(t, page)).toBeUndefined();
    expect(await profileOf(t)).toEqual({ fields: { phone: value }, version: VERSION });
  });

  it('a value that names a page declined before the point is taken with the page of the same site', async () => {
    const t = await seedRestoreTenant('kwo');
    const [page, older] = [newId(), newId()];
    const point = async (q: Query) => {
      await putSource(q, t, page);
      await putPage(q, t, page, [], { names: [NAME.declined] });
      await putSource(q, t, older, { state: 'declined', status: 'idle' });
      await putPage(q, t, older, [], { phone: [PHONE.declined] });
      await putProfile(q, t, { phone: field(PHONE.declined, 'public', urlOf(older)) });
    };
    await onTenant(t.tenantId, point);
    await decline(t, page);
    await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    expect((await profileOf(t)).fields).toEqual({});
  });

  it('what an earlier restore took away stays withdrawn when a later one to another point brings it back', async () => {
    const t = await seedRestoreTenant('kwg');
    const [page, kept, fact] = [newId(), newId(), newId()];
    const [hidden, shown, removed] = [newId(), newId(), newId()];
    const point = async (q: Query) => {
      for (const id of [page, kept]) await putSource(q, t, id);
      await putPage(q, t, page, [], { phone: [PHONE.declined] });
      await putFact(q, t, fact, page);
      await putProfile(q, t, { phone: field(PHONE.declined, 'public', urlOf(page)) });
      for (const id of [hidden, shown, removed]) await putPicture(q, t, id);
    };
    await onTenant(t.tenantId, point);
    await decline(t, page);
    await hide(t, hidden, true);
    // Only ever shown: an entry of the same action says nothing against it.
    await hide(t, shown, false);
    await removePicture(getTenantDb(t.tenantId), actorOf(t), {
      id: removed,
      expectedVersion: VERSION,
    });
    // The audit log takes any text as an id: this one must not end the restore.
    await commitChange(getTenantDb(t.tenantId), {
      actor: actorOf(t),
      action: 'knowledge.picture.remove',
      object: { kind: 'knowledge_image', id: 'no id' },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [{ topic: 'test.remove', payload: {} }],
    });
    // The earlier restore, to a point before any of them was there.
    await repair(t, (q) => empty(q, t));
    expect([await sourcesOf(t), await picturesOf(t)]).toEqual([{}, {}]);

    const [first, again] = await repair(t, point);
    expect(first).toBeGreaterThan(0);
    expect(again).toBe(0);
    const [sources, pictures] = [await sourcesOf(t), await picturesOf(t)];
    // One nobody declined is only not confirmed: its row was not there.
    expect([page, kept].map((id) => stateOf(sources[id]))).toEqual([
      'declined idle',
      'proposed ready',
    ]);
    expect((await factsOf(t))[fact]?.archived_at).not.toBeNull();
    expect((await profileOf(t)).fields).toEqual({});
    expect([hidden, shown, removed].map((id) => pictureState(pictures[id]))).toEqual([
      'hidden',
      'shown',
      'removed',
    ]);
  });

  it('rows that do not come back are left out, and another tenant decides nothing', async () => {
    const t = await seedRestoreTenant('kwn');
    // B declined this page and hid this picture; here they are as at the point.
    const point = async (q: Query) => {
      await putSource(q, t, P.untouched);
      await putFact(q, t, F.untouched, P.untouched);
      await putPicture(q, t, I.untouched);
    };
    const [page, picture] = [newId(), newId()];
    await onTenant(t.tenantId, async (q) => {
      await point(q);
      await putSource(q, t, page, { state: 'declined' });
      await putPicture(q, t, picture, { hidden: true });
    });
    const changed = await repair(t, async (q) => {
      await empty(q, t);
      await point(q);
    });
    expect(changed).toEqual([0, 0]);
    expect(Object.values(await sourcesOf(t)).map(stateOf)).toEqual(['confirmed ready']);
    expect(Object.values(await picturesOf(t)).map(pictureState)).toEqual(['shown']);
    expect((await factsOf(t))[F.untouched]).toMatchObject({ archived_at: null });
    expect(await tenantState(b.tenantId)).toEqual(bBefore);
  });
});

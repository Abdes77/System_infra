// What a person does with the pictures of the own website, and the job that removes their files
// (TWS11S06b; docs/design/part-45.md section 6): what is listed, hidden, shown again and removed,
// the limit of 60, and `knowledge.pictures.clear`: cut off between object and row, twice at once, with
// a store that fails, without the event, with the knowledge features off, and with ids of
// another tenant. After a tenant restore (TWS11S09c) the same job asks the store for each picture that
// came back: whose file is gone is cleared away and stored anew by the next reading. The restore itself
// is packages/server-admin/test/restore/knowledge-ways-replay.test.ts; here its rows are put back by
// SQL. The job that brings pictures in is brand-pictures.test.ts.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OBJECT_FILE_KINDS, readFile } from '../../src/adapters/files.ts';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import type { PictureCandidate } from '../../src/knowledge/brand.ts';
import { runKnowledgePictures } from '../../src/knowledge/brand-pictures.ts';
import {
  CHECK_PAGE,
  CLEAR_PAGE,
  clearEvents,
  clearPicture,
  clearPictures,
  dropWebsitePictures,
  hidePicture,
  listPictures,
  MAX_LISTED,
  MAX_WEBSITE_PICTURES,
  PICTURE_FILE_KIND,
  RESTORE_APPLIED,
  removePicture,
} from '../../src/knowledge/pictures.ts';
import { saveProfile } from '../../src/knowledge/profile.ts';
import { readKnowledge } from '../../src/knowledge/read.ts';
import { websiteReader } from '../../src/knowledge/readers.ts';
import { pngOfRaster, quarters } from '../images/files.ts';
import {
  at,
  closeSites,
  jobContext,
  page,
  read,
  readAgain,
  readingTenant,
  serve,
  website,
} from './reading-support.ts';
import {
  asMigrator,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  putBackLater,
  rows,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.setConfig({ testTimeout: 60_000 });

let objects = '';
beforeEach(() => {
  objects = mkdtempSync(join(tmpdir(), 'knowledge-clear-'));
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FILES_S3_BUCKET', '');
});
afterEach(async () => {
  await closeSites();
  resetJobs();
  vi.unstubAllEnvs();
  rmSync(objects, { recursive: true, force: true });
});
afterAll(closeJobsHarness);

const store = () => objectStore() as ObjectStore;
const has = async (t: KnowledgeTenant, fileId: string) =>
  (await store().stat({ tenantId: t.tenantId, fileId })) !== null;

/** Pictures as the loading job leaves them: the object, its file row and its picture row. */
async function pictures(
  t: KnowledgeTenant,
  count: number,
  { source = 'website', hidden = false } = {},
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId());
  for (const id of ids) {
    await store().write({
      tenantId: t.tenantId,
      fileId: id,
      contentType: 'image/webp',
      bytes: new Uint8Array(Buffer.from(`picture ${id}`)),
    });
  }
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, sha256, status)
       select $1::uuid, id, 'knowledge_image', 'picture.webp', 'image/webp', 44, null, 'clean'
         from unnest($2::uuid[]) as id`,
      [tx.tenantId, ids],
    );
    await tx.query(
      `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256,
         width, height, role, alt, hidden)
       select $1::uuid, id, $4, 'https://example.test/om', 't/' || $1 || '/' || id, sha, 40, 30,
              'photo', 'Ett tak', $5::boolean
         from unnest($2::uuid[], $3::text[]) as p(id, sha)`,
      [
        tx.tenantId,
        ids,
        ids.map((id) => createHash('sha256').update(`bytes ${id}`).digest('hex')),
        source,
        hidden,
      ],
    );
  });
  return ids;
}

const imagesOf = (t: KnowledgeTenant) =>
  rows<{ id: string; object_key: string; hidden: boolean; version: number }>(
    t,
    `select id::text, object_key, hidden, version from tenant.knowledge_images
      where tenant_id = $1::uuid order by created_at, id`,
  );
/** The files that are not marked gone. */
const liveFiles = async (t: KnowledgeTenant) =>
  (
    await rows<{ id: string }>(
      t,
      `select id::text from tenant.file_objects
        where tenant_id = $1::uuid and deleted_at is null order by id`,
    )
  ).map(({ id }) => id);
const auditOf = (t: KnowledgeTenant) =>
  asMigrator<{ action: string; object_id: string; actor_user_id: string | null; detail: Json }>(
    t,
    `select action, object_id::text, actor_user_id::text, detail from tenant.audit_log
      where tenant_id = $1::uuid and action like 'knowledge.picture%' order by at, id`,
  );
const eventsOf = (t: KnowledgeTenant) =>
  asMigrator<{ topic: string; payload: Json }>(
    t,
    `select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and topic like '%knowledge.picture%' order by id`,
  );

/** The job's context: for an event with this payload, or without one as its schedule starts it. */
function context(
  t: KnowledgeTenant,
  payload?: Json,
  signal?: AbortSignal,
  topic = 'job.knowledge.pictures.clear',
): JobContext {
  const id = newId();
  return {
    job: 'knowledge.pictures.clear',
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: signal ?? new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:clear-test-${id}` },
    ...(payload === undefined ? {} : { event: { id, topic, payload, createdAt: new Date() } }),
    idempotencyKey: `knowledge.pictures.clear:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
}
const remove = (t: KnowledgeTenant, id: string) =>
  removePicture(t.db, t.actor(), { id, expectedVersion: 1 });
/** Clears pictures away as another one's change does. */
const clearAway = (t: KnowledgeTenant, ids: readonly string[]) =>
  inChange(t.db, async (tx) => {
    for (const id of ids) await clearPicture(tx, id);
  });

describe('what a person sees and does', () => {
  it('lists the shown ones, then the hidden ones, with a link that ends soon, none that is gone', async () => {
    const t = await knowledgeTenant('kpl');
    const [first, second, third, away] = (await pictures(t, 4)) as [string, string, string, string];
    await hidePicture(t.db, t.actor(), { id: first, expectedVersion: 1, hidden: true });
    await remove(t, third);
    await clearAway(t, [away]);
    const list = await listPictures(t.db);
    expect(list.map(({ id, hidden, version }) => [id, hidden, version])).toEqual([
      [second, false, 1],
      [first, true, 2],
    ]);
    expect(list[0]).toEqual({
      id: second,
      source: 'website',
      role: 'photo',
      alt: 'Ett tak',
      width: 40,
      height: 30,
      pageUrl: 'https://example.test/om',
      hidden: false,
      version: 1,
      url: expect.stringContaining('/api/files/local/download/'),
    });
    // The link is of this picture, shown in the page, and ends within the minute.
    const token = list[0]?.url?.split('/').at(-1)?.split('.')[0] ?? '';
    const link = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    expect(link).toMatchObject({ t: t.tenantId, f: second, c: 'image/webp' });
    expect(link.d).toMatch(/^inline/);
    expect(link.e * 1000 - Date.now()).toBeLessThanOrEqual(61_000);
    // Production without a bucket: no store.
    vi.stubEnv('NODE_ENV', 'production');
    expect((await listPictures(t.db)).map(({ url }) => url)).toEqual([null, null]);
  });

  it('links to its own file, whatever key its row names', async () => {
    const [t, other] = [await knowledgeTenant('kpk'), await knowledgeTenant('kpx')];
    const [mine] = (await pictures(t, 1)) as [string];
    const [theirs] = (await pictures(other, 1)) as [string];
    await inChange(t.db, (tx) =>
      tx.query(`update tenant.knowledge_images set object_key = $2 where tenant_id = $1::uuid`, [
        tx.tenantId,
        `t/${other.tenantId}/${theirs}`,
      ]),
    );
    const [listed] = await listPictures(t.db);
    const token = listed?.url?.split('/').at(-1)?.split('.')[0] ?? '';
    expect(JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))).toMatchObject({
      t: t.tenantId,
      f: mine,
    });
  });

  it('lists at most 200: of the uploaded ones too, and the hidden ones last', async () => {
    const t = await knowledgeTenant('kpv');
    await pictures(t, 1, { hidden: true });
    const shown = await pictures(t, MAX_LISTED - 1, { source: 'file' });
    const last = (await listPictures(t.db)).at(-1);
    expect([(await listPictures(t.db)).length, last?.hidden]).toEqual([MAX_LISTED, true]);
    const [late] = await pictures(t, 1, { source: 'file' });
    const ids = (await listPictures(t.db)).map(({ id }) => id);
    expect(ids).toHaveLength(MAX_LISTED);
    expect(ids.slice(0, -1).sort()).toEqual(shown.sort());
    expect(ids.at(-1)).toBe(late);
  });

  it('is given out by no reader of files that is asked for its id', async () => {
    const t = await knowledgeTenant('kpr');
    const [id] = (await pictures(t, 1)) as [string];
    expect(await readFile(t.db, id)).toBeNull();
    expect(OBJECT_FILE_KINDS).not.toContain(PICTURE_FILE_KIND);
    // The same row as a logo is given out: the kind alone decides.
    await inChange(t.db, (tx) =>
      tx.query(`update tenant.file_objects set kind = 'logo' where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]),
    );
    expect((await readFile(t.db, id))?.id).toBe(id);
  });

  it('writes one audit row and one event a change, with ids and states only', async () => {
    const t = await knowledgeTenant('kpa');
    const [id] = (await pictures(t, 1)) as [string];
    expect(await hidePicture(t.db, t.actor(), { id, expectedVersion: 1, hidden: true })).toEqual({
      id,
      hidden: true,
      version: 2,
    });
    await hidePicture(t.db, t.actor(), { id: id.toUpperCase(), expectedVersion: 2, hidden: false });
    expect(await removePicture(t.db, t.actor(), { id, expectedVersion: 3 })).toEqual({ id });
    const row = { object_id: id, actor_user_id: t.userId };
    expect(await auditOf(t)).toEqual([
      { ...row, action: 'knowledge.picture.hide', detail: { hidden: true } },
      { ...row, action: 'knowledge.picture.hide', detail: { hidden: false } },
      { ...row, action: 'knowledge.picture.remove', detail: { state: 'removed' } },
    ]);
    const changed = { topic: 'knowledge.picture.changed', payload: { id } };
    expect(await eventsOf(t)).toEqual([
      changed,
      changed,
      changed,
      { topic: 'job.knowledge.pictures.clear', payload: { fileIds: [id] } },
    ]);
  });

  it('knows no picture that is gone, of another tenant or that never was, and refuses an old version', async () => {
    const [t, other] = [await knowledgeTenant('kpn'), await knowledgeTenant('kpo')];
    const [mine, gone, away] = (await pictures(t, 3)) as [string, string, string];
    const [theirs] = (await pictures(other, 1)) as [string];
    await remove(t, gone);
    await clearAway(t, [away]);
    const before = [await imagesOf(t), await imagesOf(other), await auditOf(t)];
    const both = (id: string, expectedVersion: number) => [
      () => hidePicture(t.db, t.actor(), { id, expectedVersion, hidden: true }),
      () => removePicture(t.db, t.actor(), { id, expectedVersion }),
    ];
    for (const id of [gone, away, theirs, newId(), 'no-id', '']) {
      for (const version of [1, 2]) {
        for (const call of both(id, version)) {
          await expect(call(), id).rejects.toMatchObject({ name: 'KnowledgeNotFoundError' });
        }
      }
    }
    for (const call of both(mine, 7)) {
      await expect(call()).rejects.toMatchObject({ name: 'KnowledgeConflictError' });
    }
    expect([await imagesOf(t), await imagesOf(other), await auditOf(t)]).toEqual(before);
  });

  it('shows no 61st of the website and clears nothing away for it; an uploaded one has its own place', async () => {
    const t = await knowledgeTenant('kpm');
    const shown = await pictures(t, MAX_WEBSITE_PICTURES);
    const [hidden] = (await pictures(t, 1, { hidden: true })) as [string];
    const [uploaded] = (await pictures(t, 1, { source: 'file', hidden: true })) as [string];
    const show = (id: string) =>
      hidePicture(t.db, t.actor(), { id, expectedVersion: 1, hidden: false });
    await expect(show(hidden)).rejects.toMatchObject({
      issues: [{ path: 'hidden', code: 'knowledge_picture_limit' }],
    });
    expect((await imagesOf(t)).filter((row) => !row.hidden)).toHaveLength(MAX_WEBSITE_PICTURES);
    expect(await show(uploaded)).toMatchObject({ hidden: false });
    // "Show" of one that is shown is no 61st.
    expect(await show(shown[0] as string)).toMatchObject({ hidden: false, version: 2 });
    await hidePicture(t.db, t.actor(), {
      id: shown[1] as string,
      expectedVersion: 1,
      hidden: true,
    });
    expect(await show(hidden)).toMatchObject({ hidden: false });
  });

  it('two people who show two hidden ones at once get one place', async () => {
    const t = await knowledgeTenant('kpt');
    await pictures(t, MAX_WEBSITE_PICTURES - 1);
    const hidden = await pictures(t, 2, { hidden: true });
    const done = await Promise.allSettled(
      hidden.map((id) => hidePicture(t.db, t.actor(), { id, expectedVersion: 1, hidden: false })),
    );
    expect(done.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await imagesOf(t)).filter((row) => !row.hidden)).toHaveLength(MAX_WEBSITE_PICTURES);
  });
});

describe('the job that removes the files', () => {
  it('removes what is gone, keeps the hash of a removed one and says once that they are gone', async () => {
    const t = await knowledgeTenant('kjc');
    const [stay, hidden, gone, away] = (await pictures(t, 4)) as [string, string, string, string];
    await hidePicture(t.db, t.actor(), { id: hidden, expectedVersion: 1, hidden: true });
    await remove(t, gone);
    await clearAway(t, [away]);
    // An event that names those that stay too takes only the others.
    const fileIds = [stay, hidden, gone, away];
    await clearPictures(context(t, { fileIds }));
    expect(await Promise.all(fileIds.map((id) => has(t, id)))).toEqual([true, true, false, false]);
    expect(await liveFiles(t)).toEqual([stay, hidden].sort());
    expect((await imagesOf(t)).map(({ id }) => id).sort()).toEqual([stay, hidden, gone].sort());
    const ids = [gone, away].sort();
    const written = async () => ({
      audit: (await auditOf(t)).filter((row) => row.action === 'knowledge.pictures.clear'),
      events: (await eventsOf(t)).filter((row) => row.topic === 'knowledge.pictures.cleared'),
    });
    const once = await written();
    expect(once).toEqual({
      audit: [
        {
          action: 'knowledge.pictures.clear',
          object_id: t.tenantId,
          actor_user_id: null,
          detail: { fileIds: ids, version: 2 },
        },
      ],
      events: [{ topic: 'knowledge.pictures.cleared', payload: { fileIds: ids } }],
    });
    await clearPictures(context(t, { fileIds }));
    await clearPictures(context(t));
    expect(await written()).toEqual(once);
  });

  it('cut off after the object and before the row, the next run ends it', async () => {
    const t = await knowledgeTenant('kjo');
    const [gone, away] = (await pictures(t, 2)) as [string, string];
    await remove(t, gone);
    await clearAway(t, [away]);
    const cut = new AbortController();
    const cutting: ObjectStore = {
      ...store(),
      remove: async (ref) => {
        await store().remove(ref);
        cut.abort();
      },
    };
    const event = { fileIds: [gone, away] };
    await expect(
      clearPictures(context(t, event, cut.signal), { store: () => cutting }),
    ).rejects.toThrow('run cut off');
    // The bytes are gone and no row says so yet: never the other way round.
    expect([await has(t, gone), await has(t, away)]).toEqual([false, false]);
    expect(await liveFiles(t)).toEqual([gone, away].sort());
    await clearPictures(context(t, event));
    expect(await liveFiles(t)).toEqual([]);
    expect((await imagesOf(t)).map(({ id }) => id)).toEqual([gone]);
  });

  it('two runs at once end as one', async () => {
    const t = await knowledgeTenant('kj2');
    const ids = await pictures(t, 12);
    for (const id of ids.slice(0, 6)) await remove(t, id);
    await clearAway(t, ids.slice(6));
    await Promise.all([1, 2, 3].map(() => clearPictures(context(t, { fileIds: ids }))));
    expect(await liveFiles(t)).toEqual([]);
    expect((await imagesOf(t)).map(({ id }) => id).sort()).toEqual(ids.slice(0, 6).sort());
    expect(await Promise.all(ids.map((id) => has(t, id)))).toEqual(ids.map(() => false));
  });

  it('a store that fails at one keeps its rows, does the others and fails, so it is tried again', async () => {
    const t = await knowledgeTenant('kjf');
    const ids = await pictures(t, 5);
    await clearAway(t, ids);
    const bad = ids[2] as string;
    const failing: ObjectStore = {
      ...store(),
      remove: (ref) =>
        ref.fileId === bad ? Promise.reject(new Error('the store is away')) : store().remove(ref),
    };
    const run = () => clearPictures(context(t, { fileIds: ids }), { store: () => failing });
    await expect(run()).rejects.toThrow('the store is away');
    expect(await liveFiles(t)).toEqual([bad]);
    expect((await imagesOf(t)).map(({ id }) => id)).toEqual([bad]);
    expect(await has(t, bad)).toBe(true);
    await expect(run()).rejects.toThrow('the store is away');
    await clearPictures(context(t, { fileIds: ids }));
    expect([await liveFiles(t), await imagesOf(t), await has(t, bad)]).toEqual([[], [], false]);
  });

  it('a store that is slow and fails ends the run as failed, not as one that goes on at once', async () => {
    const t = await knowledgeTenant('kjs');
    const ids = await pictures(t, 2);
    await clearAway(t, ids);
    // The clock runs past the time of a run while the store answers.
    let ahead = 0;
    const now = performance.now.bind(performance);
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
    const slow = (fails: boolean): ObjectStore => ({
      ...store(),
      remove: async (ref) => {
        ahead += 11_000;
        if (fails) throw new Error('the store is away');
        await store().remove(ref);
      },
    });
    try {
      for (const payload of [{ fileIds: ids }, undefined]) {
        await expect(
          clearPictures(context(t, payload), { store: () => slow(true) }),
        ).rejects.toThrow('the store is away');
      }
      expect(await liveFiles(t)).toEqual([...ids].sort());
      // One that is only slow goes on in a next run.
      const run = clearPictures(context(t), { store: () => slow(false) });
      expect(await run).toEqual({ again: {} });
      expect(await liveFiles(t)).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });

  it('without a store it touches no row; without its event the daily run finds all, page by page', async () => {
    const t = await knowledgeTenant('kjd');
    const [stay, ...gone] = await pictures(t, 4);
    await clearAway(t, gone);
    // Many files that no picture names any more, more than one page of them.
    const lost = await inChange(t.db, (tx) =>
      tx.query<{ id: string }>(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
         select $1::uuid, gen_random_uuid(), 'knowledge_image', 'picture.webp', 'image/webp', 1, 'clean'
           from generate_series(1, $2::int) returning id::text`,
        [tx.tenantId, CLEAR_PAGE + 5],
      ),
    );
    // A file of another kind is none of its business.
    const [logo] = await inChange(t.db, (tx) =>
      tx.query<{ id: string }>(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
         values ($1::uuid, gen_random_uuid(), 'logo', 'logo', 'image/png', 1, 'clean')
         returning id::text`,
        [tx.tenantId],
      ),
    );
    await clearPictures(context(t), { store: () => null });
    expect(await liveFiles(t)).toHaveLength(4 + lost.length + 1);
    await clearPictures(context(t));
    expect(await liveFiles(t)).toEqual([stay, logo?.id].sort());
    expect((await imagesOf(t)).map(({ id }) => id)).toEqual([stay]);
    registerServerJobs();
    expect(
      registeredSchedules().find((one) => one.name === 'knowledge.pictures.clear'),
    ).toMatchObject({ everySeconds: 86_400, job: { queue: 'bulk', feature: 'core' } });
  });

  it('takes nothing of another tenant, whatever its event names', async () => {
    const [t, other] = [await knowledgeTenant('kja'), await knowledgeTenant('kjb')];
    const [mine] = (await pictures(t, 1)) as [string];
    const theirs = await pictures(other, 2);
    await remove(other, theirs[0] as string);
    await clearAway(other, [theirs[1] as string]);
    // A row of this tenant whose key names the other one's object: its own object goes, not that.
    await inChange(t.db, (tx) =>
      tx.query(`update tenant.knowledge_images set object_key = $2 where tenant_id = $1::uuid`, [
        tx.tenantId,
        `t/${other.tenantId}/${theirs[0]}`,
      ]),
    );
    await remove(t, mine);
    const before = [await imagesOf(other), await liveFiles(other)];
    for (const payload of [
      { fileIds: theirs },
      { fileIds: theirs, tenantId: other.tenantId },
      { fileIds: [other.tenantId, 'x', 7, null] },
      { fileIds: 'x' },
      {},
      null,
    ] as Json[]) {
      await clearPictures(context(t, payload));
    }
    expect(await liveFiles(t)).toEqual([mine]);
    await clearPictures(context(t, { fileIds: [mine, ...theirs] }));
    await clearPictures(context(t));
    expect(await liveFiles(t)).toEqual([]);
    expect([await imagesOf(other), await liveFiles(other)]).toEqual(before);
    expect(await Promise.all(theirs.map((id) => has(other, id)))).toEqual([true, true]);
  });

  it('runs also when the plan has no knowledge feature any more', async () => {
    const t = await knowledgeTenant('kjk');
    const [gone, away] = (await pictures(t, 2)) as [string, string];
    await remove(t, gone);
    await clearAway(t, [away]);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides
            set features = (select jsonb_object_agg(key, false) from platform.features
                             where key like 'knowledge.%')
          where tenant_id = $1::uuid`,
        [t.tenantId],
      ),
    );
    registerServerJobs();
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter(({ job }) => job === 'knowledge.pictures.clear')).toMatchObject([
      { outcome: 'done' },
    ]);
    expect([await has(t, gone), await has(t, away)]).toEqual([false, true]);
    await clearPictures(context(t));
    expect([await liveFiles(t), await has(t, away)]).toEqual([[], false]);
  });

  it('removing a website of many pictures asks for all of them, a page an event', async () => {
    const t = await knowledgeTenant('kjm');
    const ids = await pictures(t, 3);
    const hidden = await pictures(t, 2, { hidden: true });
    const { cleared, removed } = await inChange(t.db, (tx) => dropWebsitePictures(tx));
    expect([cleared.sort(), removed.sort()]).toEqual([ids.sort(), hidden.sort()]);
    // Once more there is nothing left to do.
    expect(await inChange(t.db, (tx) => dropWebsitePictures(tx))).toEqual({
      cleared: [],
      removed: [],
    });
    const many = Array.from({ length: 2 * CLEAR_PAGE + 1 }, () => newId());
    const events = clearEvents(many).map(
      ({ payload }) => (payload as { fileIds: string[] }).fileIds,
    );
    expect(events.map((page) => page.length)).toEqual([CLEAR_PAGE, CLEAR_PAGE, 1]);
    expect(events.flat()).toEqual(many);
    expect(clearEvents([])).toEqual([]);
  });
});

describe('after a tenant restore', () => {
  type Stat = ObjectStore['stat'];
  const NO_STAT: Stat = () => Promise.reject(new Error('store_failed'));
  /** The job for the event of the swap; `stat`: how the store answers instead. */
  const afterRestore = (t: KnowledgeTenant, stat?: Stat) =>
    clearPictures(context(t, { runId: newId() }, undefined, RESTORE_APPLIED), {
      store: () => ({ ...store(), ...(stat === undefined ? {} : { stat }) }),
    });
  /** The jobs its changes queued, from the `from`th event on. */
  const queued = async (t: KnowledgeTenant, from = 0) =>
    (await eventsOf(t))
      .slice(from)
      .filter(({ topic }) => topic === 'job.knowledge.pictures.clear')
      .map(({ payload }) => payload);
  const lostRows = async (t: KnowledgeTenant) =>
    (await auditOf(t)).filter(({ action }) => action === 'knowledge.pictures.lost');
  const keyOf = (t: KnowledgeTenant, id: string) =>
    imagesOf(t).then((all) => all.find((row) => row.id === id)?.object_key);

  /** The pictures and pages as they are; the answer puts them back, as a restore does, and no file. */
  async function snapshot(t: KnowledgeTenant): Promise<() => Promise<void>> {
    const putBack = await putBackLater(t, ['knowledge_images', 'knowledge_crawl_pages']);
    return () =>
      putBack((tx) =>
        tx.query('update tenant.file_objects set deleted_at = null where tenant_id = $1::uuid', [
          tx.tenantId,
        ]),
      );
  }

  it('a picture whose file is gone is cleared away and no logo, and the next reading stores it again', async () => {
    const t = await readingTenant();
    const text = 'We lay and mend roofs in and around Example Town for homes and shops. '.repeat(4);
    await serve({
      '/': page([text, '<img src="/roof.png">']),
      '/roof.png': {
        status: 200,
        headers: { 'content-type': 'image/png' },
        body: pngOfRaster(quarters(420, 400)),
      },
    });
    const sourceId = await website(t);
    const loadPictures = async () => {
      const ctx = jobContext(t, 'knowledge.pictures', { sourceId });
      while ((await runKnowledgePictures(ctx)) !== undefined);
    };
    await read(t, sourceId);
    await loadPictures();
    const [first] = await listPictures(t.db);
    const id = first?.id as string;
    await saveProfile(t.db, t.actor(), { logoId: { value: id, from: 'person' } });
    const logo = async () => {
      const { profile } = await readKnowledge(t.db, websiteReader, { profile: true });
      return profile?.logoId?.value;
    };
    expect([first?.hidden, await has(t, id), await logo()]).toEqual([false, true, id]);

    const putBack = await snapshot(t);
    await remove(t, id);
    await clearPictures(context(t, { fileIds: [id] }));
    await putBack();
    // Shown again, without its bytes.
    expect([(await listPictures(t.db)).length, await has(t, id), await logo()]).toEqual([
      1,
      false,
      id,
    ]);

    const events = (await eventsOf(t)).length;
    await afterRestore(t);
    expect([await listPictures(t.db), await logo(), await keyOf(t, id)]).toEqual([
      [],
      undefined,
      'cleared',
    ]);
    expect(await lostRows(t)).toEqual([
      {
        action: 'knowledge.pictures.lost',
        object_id: t.tenantId,
        actor_user_id: null,
        detail: { fileIds: [id], state: 'cleared' },
      },
    ]);
    const jobs = await queued(t, events);
    expect(jobs).toEqual([{ fileIds: [id] }]);
    await clearPictures(context(t, jobs[0]));
    expect([await imagesOf(t), await liveFiles(t)]).toEqual([[], []]);

    await readAgain(t, sourceId);
    await loadPictures();
    const [again] = await listPictures(t.db);
    expect([again?.hidden, again?.pageUrl]).toEqual([false, at('/')]);
    expect(again?.id).not.toBe(id);
    expect(await has(t, again?.id as string)).toBe(true);
  });

  it('clears of the shown and the hidden ones those without a file, once, and leaves every other row', async () => {
    const [t, other] = [await knowledgeTenant('kra'), await knowledgeTenant('krb')];
    const [there, gone] = (await pictures(t, 2)) as [string, string];
    const [hidden, hiddenGone] = (await pictures(t, 2, { hidden: true })) as [string, string];
    const [removed] = (await pictures(t, 1)) as [string];
    await remove(t, removed);
    // The other tenant has a row of the same id, its file is gone too, and it was not restored.
    await inChange(other.db, (tx) =>
      tx.query(
        `insert into tenant.knowledge_images (tenant_id, id, source, object_key, sha256, width, height,
           role)
         values ($1::uuid, $2::uuid, 'website', 'x', $3, 1, 1, 'photo')`,
        [tx.tenantId, gone, createHash('sha256').update('x').digest('hex')],
      ),
    );
    for (const fileId of [gone, hiddenGone, removed]) {
      await store().remove({ tenantId: t.tenantId, fileId });
    }
    const before = await imagesOf(t);
    const theirs = await imagesOf(other);
    const row = (id: string) => before.find((one) => one.id === id);
    const askedFor: string[] = [];
    await afterRestore(t, (ref) => {
      expect(ref.tenantId).toBe(t.tenantId);
      askedFor.push(ref.fileId);
      return store().stat(ref);
    });
    expect(askedFor.sort()).toEqual([there, gone, hidden, hiddenGone].sort());
    const after = await imagesOf(t);
    const lost = { object_key: 'cleared', hidden: true, version: 2 };
    expect(after).toEqual(
      before.map((one) => ([gone, hiddenGone].includes(one.id) ? { ...one, ...lost } : one)),
    );
    expect(row(there)).toMatchObject({ hidden: false, version: 1 });
    expect(await imagesOf(other)).toEqual(theirs);

    // A second run, and one of a restore in which nothing is missing, write nothing.
    const [audit, events] = [await auditOf(t), await eventsOf(t)];
    await afterRestore(t);
    expect([await imagesOf(t), await auditOf(t), await eventsOf(t)]).toEqual([
      after,
      audit,
      events,
    ]);
  });

  it('a store that fails marks nothing, and the job fails until its attempts end', async () => {
    const t = await knowledgeTenant('krf');
    const ids = await pictures(t, 3);
    for (const fileId of ids) await store().remove({ tenantId: t.tenantId, fileId });
    const before = [await imagesOf(t), await auditOf(t), await eventsOf(t)];
    // One error is enough: what the store said of the others does not count either.
    const once: Stat = (ref) => (ref.fileId === ids[1] ? NO_STAT(ref) : store().stat(ref));
    for (const stat of [NO_STAT, once]) {
      await expect(afterRestore(t, stat)).rejects.toThrow('store_failed');
    }
    // No bucket: `stat` says of every object that it is not there, and only the bytes tell it apart.
    const noBucket = {
      stat: async () => null,
      readRange: () => Promise.reject(new Error('store_failed')),
    };
    await expect(
      clearPictures(context(t, { runId: newId() }, undefined, RESTORE_APPLIED), {
        store: () => ({ ...store(), ...noBucket }),
      }),
    ).rejects.toThrow('store_failed');
    // Slow and away: a failure too, never a run that goes on at once.
    let ahead = 0;
    const now = performance.now.bind(performance);
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
    try {
      const slow: Stat = (ref) => {
        ahead += 11_000;
        return NO_STAT(ref);
      };
      await expect(afterRestore(t, slow)).rejects.toThrow('store_failed');
    } finally {
      clock.mockRestore();
    }
    expect([await imagesOf(t), await auditOf(t), await eventsOf(t)]).toEqual(before);
    // Without a store nothing is known of a file.
    await clearPictures(context(t, {}, undefined, RESTORE_APPLIED), { store: () => null });
    expect(await imagesOf(t)).toEqual(before[0]);
    await afterRestore(t);
    expect((await imagesOf(t)).map(({ object_key }) => object_key)).toEqual(
      ids.map(() => 'cleared'),
    );
  });

  it('goes on in another event when its time is up, and asks for no picture twice', async () => {
    const t = await knowledgeTenant('krs');
    const ids = (await pictures(t, 2 * CHECK_PAGE + 5, { source: 'file' })).sort();
    const missing = [ids[3], ids[CHECK_PAGE + 1], ids[2 * CHECK_PAGE + 4]] as string[];
    for (const fileId of missing) await store().remove({ tenantId: t.tenantId, fileId });
    const askedFor: string[] = [];
    let ahead = 0;
    const now = performance.now.bind(performance);
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
    const slow: Stat = (ref) => {
      ahead += 1_000;
      askedFor.push(ref.fileId);
      return store().stat(ref);
    };
    try {
      let events = 0;
      await afterRestore(t, slow);
      for (let run = 1; run < 3; run += 1) {
        const last = ids[run * CHECK_PAGE - 1] as string;
        expect(askedFor.slice().sort()).toEqual(ids.slice(0, run * CHECK_PAGE));
        const next = await queued(t, events);
        expect(next).toEqual([{ fileIds: [missing[run - 1]] }, { restoredAfter: last }]);
        events = (await eventsOf(t)).length;
        await clearPictures(context(t, next[1]), { store: () => ({ ...store(), stat: slow }) });
      }
      expect(await queued(t, events)).toEqual([{ fileIds: [missing[2]] }]);
    } finally {
      clock.mockRestore();
    }
    expect(askedFor.slice().sort()).toEqual(ids);
    expect((await lostRows(t)).map(({ detail }) => detail)).toEqual(
      missing.map((id) => ({ fileIds: [id], state: 'cleared' })),
    );
  });

  it('is started by the event of the swap, and ends with the rows gone', async () => {
    const t = await knowledgeTenant('kre');
    const [there, gone] = (await pictures(t, 2)) as [string, string];
    await store().remove({ tenantId: t.tenantId, fileId: gone });
    await commitChange(t.db, {
      actor: t.actor(),
      action: 'test.restore',
      object: { kind: 'test', id: t.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [{ topic: RESTORE_APPLIED, payload: { runId: newId() } }],
    });
    registerServerJobs();
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(
      ran.filter(({ job }) => job === 'knowledge.pictures.clear').map(({ outcome }) => outcome),
    ).toEqual(['done', 'done']);
    expect((await imagesOf(t)).map(({ id }) => id)).toEqual([there]);
    expect(await liveFiles(t)).toEqual([there]);
  });

  it('a page keeps what became of its other pictures', async () => {
    const t = await knowledgeTenant('krp');
    const [there, gone] = (await pictures(t, 2)) as [string, string];
    const sourceId = newId();
    const stored = (image: string): PictureCandidate => ({
      src: at(`/${image}.png`),
      alt: 'A roof',
      role: 'photo',
      state: 'stored',
      code: null,
      tries: 1,
      image,
    });
    const refused = { ...stored('x'), state: 'refused', code: 'too_small', image: undefined };
    await inChange(t.db, async (tx) => {
      await tx.query(
        `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, confirmed_at)
         values ($1::uuid, $2::uuid, 'website', $3, 'example.com', 'ready', now())`,
        [tx.tenantId, sourceId, at('/')],
      );
      for (const [hash, all] of [
        ['a', [stored(gone), refused, stored(there)]],
        ['b', [stored(there)]],
        ['c', null],
      ] as const) {
        await tx.query(
          `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth,
             pictures)
           values ($1::uuid, $2::uuid, $3, $4, 'read', 0, $5::jsonb)`,
          [tx.tenantId, sourceId, hash.repeat(64), at(`/${hash}`), all && JSON.stringify(all)],
        );
      }
    });
    await store().remove({ tenantId: t.tenantId, fileId: gone });
    await afterRestore(t);
    const pages = await rows<{ pictures: unknown }>(
      t,
      `select pictures from tenant.knowledge_crawl_pages where tenant_id = $1::uuid order by url_hash`,
    );
    const { tries: _tries, image: _image, ...asNew } = stored(gone);
    expect(pages.map((one) => one.pictures)).toEqual([
      [{ ...asNew, state: 'new' }, JSON.parse(JSON.stringify(refused)), stored(there)],
      [stored(there)],
      null,
    ]);
  });
});

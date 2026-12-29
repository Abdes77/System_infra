// The pictures of the tenant's own website (docs/design/part-45.md section 6; Q45.1105): the job
// `knowledge.pictures` for the event `job.knowledge.pictures { sourceId }`, which the end of a
// website's reading writes. It takes what the pages name (`knowledge_crawl_pages.pictures`), asks
// for one picture at a time through the gate, has `safePicture` make a new WebP file of it and
// keeps that file in the tenant's object store with a row of `tenant.knowledge_images`. The original
// is never stored, logged or served, and a source that is no confirmed website is not asked for one.
//
// An address may stand on many pages: it is one candidate, and what becomes of it is written on all
// of them. Before the first request it is marked as tried, in a change of its own, so a run that is
// cut off at a picture moves on: untried ones come first, and one with two tries is refused.
//
// A run ends within the 20 s a job has: a picture takes at most 5 s to ask for, 1 to wait for the
// picture maker, 10 to make and 2 to write, so a further one is started only while 18 s are left.
// The first step of a run is always taken: a slow database must not make a run end with nothing done
// again and again. When it is cut off there, the tries bound it.
//
// Locks are taken in the order of the extraction (./extract.ts): the source, the pages, then the
// tenant's knowledge lock.
//
// Its file has a row of `tenant.file_objects` of its own (./pictures.ts), written in the same change,
// so it counts as stored bytes. A picture a person hid or removed stays so whatever a reading finds.
// When every place is taken, one that the site dropped goes for the new one, and only then.
import { createHash } from 'node:crypto';
import type { Change, Json, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { EgressError, type EgressPolicy } from '@erp/egress';
import type { JobContext, JobResult } from '@erp/jobs';
import { ALLOW_ALL, sameSite } from '@erp/knowledge';
import { egress } from '../adapters/egress.ts';
import { type ObjectStore, objectKey, objectStore } from '../adapters/object-store.ts';
import { MAX_PICTURE_BYTES } from '../images/header.ts';
import { safePicture } from '../images/safe.ts';
import { storageLeft } from '../kept-files/storage.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import type { PictureCandidate } from './brand.ts';
import { askRobots, MAX_REDIRECT_HOPS, nextHop, REDIRECTS, type RobotsVerdict } from './crawl.ts';
import { commitOf, crawlUserAgent, holdSource, readSourceRow, sourceIdOf } from './crawl-job.ts';
import { KnowledgeNotFoundError } from './errors.ts';
import { lockActiveItems } from './items.ts';
import {
  clearEvents,
  clearPicture,
  droppedPicture,
  MAX_WEBSITE_PICTURES,
  PICTURE_FILE_KIND,
  PICTURE_FILE_NAME,
  shownPictures,
} from './pictures.ts';
import { readProfile, saveProfile } from './profile.ts';
import { type Site, siteOf, sitePolicy } from './site.ts';

/** One event per change of a website's pictures: `{ sourceId }`. */
export const KNOWLEDGE_PICTURES_UPDATED = 'knowledge.pictures.updated';

/**
 * How many may be shown before one more is taken: the last place is kept for a logo, so a website
 * with many photos can still get the new one it has later.
 */
const PLACES = { photo: MAX_WEBSITE_PICTURES - 1, logo: MAX_WEBSITE_PICTURES } as const;
/** One reading asks for at most this many candidates. */
export const MAX_CANDIDATES = 120;
/** The smaller side of an original, in pixels. */
const MIN_SIDE = { photo: 400, logo: 32 } as const;
/** The width of the file that is kept; a narrower original keeps its own. */
const WIDTH = { photo: 1600, logo: 512 } as const;
/** robots.txt and every hop of one picture together. */
const ASK_MS = 5000;
/** How long a picture waits for its turn at the picture maker. */
const TURN_MS = 1000;
/** After this much of its 20 s a run starts no further picture. */
const START_WITHIN_MS = 2000;
/** A candidate that was started this often without an end is refused. */
const MAX_TRIES = 2;
/** So often, and after so many seconds, a picture is tried that found the picture maker busy. */
const MAX_BUSY = 3;
const BUSY_AGAIN_S = 60;

// ---------- the candidates ----------

/** One address, joined from all pages that name it. */
interface Candidate {
  src: string;
  alt: string | null;
  role: PictureCandidate['role'];
  /** The address of the page it was found on. */
  page: string;
  state: PictureCandidate['state'];
  tries: number;
  busy: number;
  image: string | null;
}

/** What the tenant shows of its website, and whether one of those can go for a new one. */
interface Places {
  shown: number;
  /** One that the site dropped, once a reading is whole. */
  canClear: boolean;
}

type PageRow = { address: string; pictures: PictureCandidate[] };

/** The pages of the last reading that name pictures, the nearest to the start page first. */
function pagesOf(tx: TenantReadTx | TenantWriteTx, sourceId: string): Promise<PageRow[]> {
  return tx.query<PageRow>(
    `select coalesce(found->>'url', url) as address, pictures from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and state in ('read', 'unchanged')
        and pictures is not null
      order by depth, fetched_at, url_hash`,
    [tx.tenantId, sourceId],
  );
}

/**
 * The candidates of all pages, each address once: the logos first, best first (their place on the
 * page is their rank), then the photos in the order of the pages. Stored on one page is stored; new
 * on one page is new, although another page that did not change still says that it was refused.
 */
function candidatesOf(pages: readonly PageRow[]): Candidate[] {
  const entries = pages.flatMap(({ address, pictures }, page) =>
    pictures.map((picture, place) => ({ picture, address, page, place })),
  );
  const logos = entries.filter(({ picture }) => picture.role === 'logo');
  logos.sort((a, b) => a.place - b.place || a.page - b.page);
  const photos = entries.filter(({ picture }) => picture.role !== 'logo');
  const out = new Map<string, Candidate>();
  for (const { picture, address } of [...logos, ...photos]) {
    const { src, alt, role, state, tries = 0, busy = 0, image = null } = picture;
    const one = out.get(src);
    if (one === undefined) {
      out.set(src, { src, alt, role, page: address, state, tries, busy, image });
      continue;
    }
    one.alt ??= alt;
    one.image ??= image;
    if (one.state !== 'stored' && state !== 'refused') one.state = state;
    one.tries = Math.max(one.tries, tries);
    one.busy = Math.max(one.busy, busy);
  }
  return [...out.values()];
}

/** A logo that is stored and shown: one that a person hid or removed is none. */
const isShownLogo =
  (visible: ReadonlySet<string>) =>
  ({ role, image }: Candidate): boolean =>
    role === 'logo' && image !== null && visible.has(image);

/**
 * The candidate that is next: untried ones first, while the reading may ask for more of them. While
 * `shown` leaves the last place only, that is a logo better than the one that is stored; without a
 * place there is none, unless one of the pictures can go for it.
 */
function nextOf(
  candidates: readonly Candidate[],
  visible: ReadonlySet<string>,
  { shown, canClear }: Places,
): Candidate | undefined {
  const isTried = ({ tries, busy }: Candidate) => tries > 0 || busy > 0;
  const logoAt = candidates.findIndex(isShownLogo(visible));
  const isRoomy = shown < PLACES.photo || canClear;
  const wanted = isRoomy || logoAt === -1 ? candidates : candidates.slice(0, logoAt);
  const open = wanted.filter(
    ({ role, state, busy }) =>
      state === 'new' && busy < MAX_BUSY && (canClear || shown < PLACES[role]),
  );
  const mayStart = candidates.filter(isTried).length < MAX_CANDIDATES;
  return (mayStart ? open.find((one) => !isTried(one)) : undefined) ?? open.find(isTried);
}

/** Whether the last reading is over and went well: its pages are all there. */
async function isReadWhole(tx: TenantReadTx | TenantWriteTx, sourceId: string): Promise<boolean> {
  const rows = await tx.query(
    `select id from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = $2::uuid and status = 'ready'`,
    [tx.tenantId, sourceId],
  );
  return rows.length > 0;
}

/** Of the pictures the candidates name, those a reader gets. */
async function visibleOf(
  tx: TenantReadTx,
  candidates: readonly Candidate[],
): Promise<ReadonlySet<string>> {
  const images = candidates.flatMap(({ image }) => (image === null ? [] : [image]));
  const rows = await tx.query<{ id: string }>(
    `select id::text from tenant.knowledge_images
      where tenant_id = $1::uuid and id::text = any($2::text[]) and not hidden`,
    [tx.tenantId, images],
  );
  return new Set(rows.map(({ id }) => id));
}

// ---------- the changes ----------

/** Another run took the candidate on, or a new reading: nothing is written. */
class Moved extends Error {
  constructor() {
    super('knowledge.pictures: the candidate moved on');
    this.name = 'Moved';
  }
}

/** The tenant shows as many pictures of its website as it may: nothing is written. */
class Full extends Error {
  constructor() {
    super('knowledge.pictures: the tenant has its pictures');
    this.name = 'Full';
  }
}

/** What an audit row calls a candidate: never its address. */
const nameOf = (src: string): string => createHash('sha256').update(src, 'utf8').digest('hex');

const holding = (src: string): string => JSON.stringify([{ src }]);

/**
 * Holds the source and every page that names the address, for the rest of the change; not found once
 * the source was removed or is no confirmed website any more.
 */
async function holdCandidate(tx: TenantWriteTx, sourceId: string, src: string): Promise<void> {
  const [source] = await tx.query(
    `select id from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = $2::uuid and kind = 'website'
        and confirmed_at is not null for share`,
    [tx.tenantId, sourceId],
  );
  if (source === undefined) throw new KnowledgeNotFoundError();
  await tx.query(
    `select url_hash from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and pictures @> $3::jsonb
      order by url_hash for update`,
    [tx.tenantId, sourceId, holding(src)],
  );
}

type Outcome = Pick<PictureCandidate, 'tries' | 'busy' | 'image'> &
  Partial<Pick<PictureCandidate, 'state' | 'code'>>;

/** Writes `outcome` on every page that names the address in one of the states `from`. */
async function writeOutcome(
  tx: TenantWriteTx,
  sourceId: string,
  src: string,
  from: readonly PictureCandidate['state'][],
  outcome: Outcome,
): Promise<void> {
  await tx.query(
    `update tenant.knowledge_crawl_pages
        set pictures = (
          select jsonb_agg(
                   case when e->>'src' = $4 and e->>'state' = any($5::text[])
                        then case when $6::jsonb ? 'state' then e - 'busy' else e end || $6::jsonb
                        else e end order by n)
            from jsonb_array_elements(pictures) with ordinality as a(e, n))
      where tenant_id = $1::uuid and source_id = $2::uuid and pictures @> $3::jsonb`,
    [tx.tenantId, sourceId, holding(src), src, [...from], JSON.stringify(outcome)],
  );
}

/** A change of one candidate. With `seen` it must still be as the run saw it, else `Moved`. */
function candidateChange(
  ctx: JobContext,
  sourceId: string,
  { src }: Candidate,
  action: string,
  outcome: Outcome,
  detail: Record<string, Json>,
  seen?: Candidate,
): Change<void> {
  return {
    actor: ctx.actor,
    action,
    object: { kind: 'knowledge_source', id: sourceId },
    authorize: async () => {},
    validate: async (tx) => {
      await holdCandidate(tx, sourceId, src);
      if (seen === undefined) return;
      const now = candidatesOf(await pagesOf(tx, sourceId)).find((one) => one.src === src);
      if (now?.state !== seen.state || now.tries !== seen.tries || now.busy !== seen.busy) {
        throw new Moved();
      }
    },
    apply: (tx) => writeOutcome(tx, sourceId, src, ['new'], outcome),
    audit: () => ({ picture: nameOf(src), ...detail }),
    events: () => [{ topic: KNOWLEDGE_PICTURES_UPDATED, payload: { sourceId } }],
  };
}

/** The audit row of a job that ends for a reason that is no picture's. */
function stopped(ctx: JobContext, sourceId: string, code: string): Change<void> {
  return {
    actor: ctx.actor,
    action: 'knowledge.pictures.stop',
    object: { kind: 'knowledge_source', id: sourceId },
    authorize: async () => {},
    validate: (tx) => holdSource(tx, sourceId),
    apply: async () => {},
    audit: () => ({ code }),
    events: () => [{ topic: KNOWLEDGE_PICTURES_UPDATED, payload: { sourceId } }],
  };
}

interface StoredFile {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/** The tenant's picture with these bytes, also one that a person hid or removed. */
async function knownId(tx: TenantWriteTx, sha256: string): Promise<string | undefined> {
  const [row] = await tx.query<{ id: string }>(
    `select id::text from tenant.knowledge_images
      where tenant_id = $1::uuid and sha256 = $2 for update`,
    [tx.tenantId, sha256],
  );
  return row?.id;
}

/**
 * The change that gives the written object `fileId` its two rows and marks the candidate as stored;
 * `Full` when every place is taken and the site shows all it had. Else the one it dropped first goes
 * for it. Bytes the tenant has already get no second row and need no place: resolves to the id of
 * the row that holds them, and what a person hid or removed stays so.
 */
function storedChange(
  ctx: JobContext,
  sourceId: string,
  candidate: Candidate,
  file: StoredFile,
  fileId: string,
): Change<string> {
  const { src, alt, role, page } = candidate;
  const sha256 = createHash('sha256').update(file.bytes).digest('hex');
  let known: string | undefined;
  let cleared: string | null = null;
  return {
    actor: ctx.actor,
    action: 'knowledge.pictures.store',
    object: { kind: 'knowledge_source', id: sourceId },
    authorize: async () => {},
    validate: async (tx) => {
      await holdCandidate(tx, sourceId, src);
      await lockActiveItems(tx);
      known = await knownId(tx, sha256);
      if (known !== undefined || (await shownPictures(tx)) < PLACES[role]) return;
      // `holdCandidate` holds the source, so no new reading begins before the end of this change.
      cleared = (await isReadWhole(tx, sourceId)) ? await droppedPicture(tx, sourceId) : null;
      if (cleared === null) throw new Full();
    },
    apply: async (tx) => {
      if (known === undefined) {
        const added = await tx.query(
          `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256,
             width, height, role, alt)
           values ($1::uuid, $2::uuid, 'website', $3, $4, $5, $6, $7, $8, $9)
           on conflict (tenant_id, sha256) do nothing
           returning id`,
          [
            tx.tenantId,
            fileId,
            page,
            objectKey({ tenantId: tx.tenantId, fileId }),
            sha256,
            file.width,
            file.height,
            role,
            alt,
          ],
        );
        // Nothing added: a writer without the lock (an uploaded file) came first.
        if (added.length === 0) known = await knownId(tx, sha256);
        else {
          await tx.query(
            `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, sha256,
               status, uploaded_by)
             values ($1::uuid, $2::uuid, $3, $4, 'image/webp', $5::bigint, $6, 'clean', null)`,
            [
              tx.tenantId,
              fileId,
              PICTURE_FILE_KIND,
              PICTURE_FILE_NAME,
              file.bytes.byteLength,
              sha256,
            ],
          );
        }
      }
      if (known !== undefined) cleared = null;
      if (cleared !== null) await clearPicture(tx, cleared);
      const image = known ?? fileId;
      // A refusal another run wrote meanwhile is out of date: the picture is there.
      await writeOutcome(tx, sourceId, src, ['new', 'refused'], {
        state: 'stored',
        code: null,
        image,
      });
      return image;
    },
    audit: (image) => ({
      picture: nameOf(src),
      image,
      sha256,
      role,
      added: image === fileId,
      ...(cleared === null ? {} : { cleared }),
    }),
    events: () => [
      { topic: KNOWLEDGE_PICTURES_UPDATED, payload: { sourceId } },
      ...(cleared === null ? [] : clearEvents([cleared])),
    ],
  };
}

/**
 * Whether the picture has its row. Asked under the lock `storedChange` holds to its end: a change
 * whose answer was lost may still be under way, and its row would come after this look.
 */
async function hasRow(db: TenantDb, id: string): Promise<boolean> {
  const rows = await db.read(async (tx) => {
    await lockActiveItems(tx);
    return tx.query(
      'select id from tenant.knowledge_images where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, id],
    );
  });
  return rows.length > 0;
}

/** Writes the file and then its rows. The object goes again when no row names it. */
async function storePicture(
  ctx: JobContext,
  store: ObjectStore,
  sourceId: string,
  candidate: Candidate,
  file: StoredFile,
): Promise<void> {
  if (ctx.signal.aborted) throw new Error(`${ctx.job}: run cut off`);
  const fileId = newId();
  const ref = { tenantId: ctx.tenantId, fileId };
  let isNamed = true;
  try {
    await store.write({ ...ref, contentType: 'image/webp', bytes: file.bytes });
    const change = storedChange(ctx, sourceId, candidate, file, fileId);
    isNamed = (await commitOf(ctx)(change)) === fileId;
  } catch (error) {
    // The answer to a commit can be lost: a row without its file would be worse than the reverse.
    isNamed = await hasRow(ctx.db, fileId).catch(() => true);
    throw error;
  } finally {
    if (!isNamed) await store.remove(ref).catch(() => {});
  }
}

// ---------- one picture ----------

/** Asks for pictures of one site; what robots.txt said is kept for the run. */
function askerOf(site: Site): (src: string) => Promise<Uint8Array | { code: string }> {
  const gate = egress();
  const policy = sitePolicy(site);
  const userAgent = crawlUserAgent();
  const robots = new Map<string, RobotsVerdict>();

  /** The site's policy with what is left of the time of one picture. */
  function within(until: number, maxResponseBytes = policy.maxResponseBytes): EgressPolicy {
    const timeoutMs = Math.floor(until - performance.now());
    if (timeoutMs < 1) throw new EgressError('timeout');
    return {
      ...policy,
      timeoutMs,
      ...(maxResponseBytes === undefined ? {} : { maxResponseBytes }),
    };
  }

  async function rulesOf(host: string, until: number, follow = true): Promise<RobotsVerdict> {
    const known = robots.get(host);
    if (known !== undefined) return known;
    const said = await askRobots(gate, host, within(until), userAgent);
    let verdict: RobotsVerdict;
    if ('failed' in said) verdict = said;
    else if ('rules' in said) verdict = said.rules;
    else verdict = follow ? await rulesOf(said.twin, until, false) : ALLOW_ALL;
    // Only the time of this one picture was too short.
    if (!('failed' in verdict && verdict.failed === 'timeout')) robots.set(host, verdict);
    return verdict;
  }

  async function ask(src: string): Promise<Uint8Array | { code: string }> {
    const until = performance.now() + ASK_MS;
    let current = src;
    for (let hop = 0; ; hop += 1) {
      const checked = gate.check(current, policy);
      if (!checked.ok) return { code: checked.code };
      if (!sameSite(current, site.url)) return { code: 'off_site' };
      const rules = await rulesOf(checked.host, until);
      if ('failed' in rules) return { code: rules.failed };
      const { pathname, search } = new URL(current);
      if (!rules.allows(`${pathname}${search}`)) return { code: 'disallowed' };
      const res = await gate.request(
        {
          method: 'GET',
          url: current,
          headers: { 'user-agent': userAgent, accept: 'image/webp,image/png,image/jpeg' },
        },
        within(until, MAX_PICTURE_BYTES),
      );
      if (res.status >= 200 && res.status < 300) return res.body;
      const location = res.headers.location?.trim() ?? '';
      if (!REDIRECTS.has(res.status) || location === '') return { code: `http_${res.status}` };
      if (hop >= MAX_REDIRECT_HOPS) return { code: 'too_many_redirects' };
      const next = nextHop(location, current);
      if (next === null) return { code: 'off_site' };
      current = next;
    }
  }

  return async (src) => {
    try {
      return await ask(src);
    } catch (error) {
      if (error instanceof EgressError) return { code: error.code };
      throw error;
    }
  };
}

/** The one file that is kept of a picture, or why there is none. */
async function fileOf(
  bytes: Uint8Array,
  role: Candidate['role'],
): Promise<StoredFile | { code: string }> {
  const made = await safePicture(bytes, { widths: [WIDTH[role]], waitMs: TURN_MS });
  if ('error' in made) return { code: made.error };
  if (Math.min(made.width, made.height) < MIN_SIDE[role]) return { code: 'too_small' };
  const [file] = made.files;
  if (file === undefined) return { code: 'picture_broken' };
  const height = Math.max(1, Math.round((made.height * file.width) / made.width));
  return { bytes: file.bytes, width: file.width, height };
}

/**
 * The best shown logo becomes the profile's, unless a person or an answer gave one; so another takes
 * the place of one that a person hid or removed. A stored
 * address is not asked for again, so another picture here is one of another address. While the
 * website is read again (`isRead` false) not all of its pages are among the candidates: then one
 * that is there stays, since no job comes after a reading that finds nothing new.
 */
async function chooseLogo(
  ctx: JobContext,
  candidates: readonly Candidate[],
  visible: ReadonlySet<string>,
  isRead: boolean,
): Promise<void> {
  const best = candidates.find(isShownLogo(visible));
  if (best === undefined || ctx.signal.aborted) return;
  const { profile } = await readProfile(ctx.db);
  if (profile.logoId?.value === best.image) return;
  if (profile.logoId !== undefined && !isRead) return;
  await saveProfile(ctx.db, ctx.actor, {
    logoId: { value: best.image, from: 'website', url: best.page },
  });
}

/** The code of a run that ended because the tenant may store no more. */
const STORAGE_FULL = 'storage_full';

/** Whether `bytes` more would pass the tenant's limit of stored bytes, by the sum of this moment. */
async function isStorageFull(ctx: JobContext, bytes: number): Promise<boolean> {
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (!runtime) return false;
  const { limits } = await tenantAllowance(ctx.tenantId, runtime);
  return (await storageLeft({ tenantId: ctx.tenantId, limits }, ctx.db, bytes)) !== null;
}

// ---------- the job ----------

async function loadPictures(
  ctx: JobContext,
  sourceId: string,
  site: Site,
  started: number,
): Promise<JobResult> {
  const commit = commitOf(ctx);
  const ask = askerOf(site);
  let isLogoChosen = false;
  for (let step = 0; ; step += 1) {
    const { candidates, visible, places, isRead } = await ctx.db.read(async (tx) => {
      const found = candidatesOf(await pagesOf(tx, sourceId));
      // After the pages: a new reading that begins between the two is seen here.
      const isWhole = await isReadWhole(tx, sourceId);
      const shown = await shownPictures(tx);
      const isTight = isWhole && shown >= PLACES.photo;
      return {
        candidates: found,
        isRead: isWhole,
        visible: await visibleOf(tx, found),
        places: { shown, canClear: isTight && (await droppedPicture(tx, sourceId)) !== null },
      };
    });
    const next = nextOf(candidates, visible, places);
    const isOver = next === undefined;
    // Once the untried logos are through, and again at the end: one tried twice may have come last.
    if (isOver || (next.role === 'photo' && !isLogoChosen)) {
      await chooseLogo(ctx, candidates, visible, isRead);
      isLogoChosen = true;
    }
    if (isOver) return;
    if (step > 0 && performance.now() - started > START_WITHIN_MS) return { again: {} };

    const refuse = (code: string, seen?: Candidate) =>
      commit(
        candidateChange(
          ctx,
          sourceId,
          next,
          'knowledge.pictures.refuse',
          { state: 'refused', code },
          { code },
          seen,
        ),
      );
    const store = objectStore();
    if (store === null) {
      await commit(stopped(ctx, sourceId, 'no_store'));
      return;
    }
    if (await isStorageFull(ctx, 1)) {
      await commit(stopped(ctx, sourceId, STORAGE_FULL));
      return;
    }
    try {
      if (next.tries >= MAX_TRIES) {
        await refuse('cut_off', next);
        continue;
      }
      const tries = next.tries + 1;
      await commit(
        candidateChange(ctx, sourceId, next, 'knowledge.pictures.try', { tries }, { tries }, next),
      );
    } catch (error) {
      if (error instanceof Moved) continue;
      throw error;
    }

    const answer = await ask(next.src);
    const file = 'code' in answer ? answer : await fileOf(answer, next.role);
    if (!('code' in file)) {
      if (await isStorageFull(ctx, file.bytes.byteLength)) {
        await commit(stopped(ctx, sourceId, STORAGE_FULL));
        return;
      }
      try {
        await storePicture(ctx, store, sourceId, next, file);
      } catch (error) {
        // The next step sees it too, and ends the job.
        if (!(error instanceof Full)) throw error;
      }
    } else if (file.code === 'picture_busy') {
      const busy = next.busy + 1;
      const outcome = { tries: next.tries, busy };
      const detail = { code: file.code, busy };
      await commit(
        candidateChange(ctx, sourceId, next, 'knowledge.pictures.wait', outcome, detail),
      );
      return { again: { afterSeconds: BUSY_AGAIN_S } };
    } else if (file.code === 'picture_unavailable') {
      await commit(stopped(ctx, sourceId, file.code));
      return;
    } else {
      await refuse(file.code);
    }
  }
}

/**
 * The handler of `knowledge.pictures`: as many pictures as fit into a run, then `{ again: {} }` while
 * candidates remain. Ends without a request for a source that is gone, not confirmed or no website,
 * and with an audit row of the source without an object store (`no_store`), a picture maker
 * (`picture_unavailable`) or room for more stored bytes (`storage_full`).
 */
export async function runKnowledgePictures(ctx: JobContext): Promise<JobResult> {
  const started = performance.now();
  const sourceId = sourceIdOf(ctx.event?.payload);
  if (sourceId === null) return;
  const source = await readSourceRow(ctx.db, sourceId);
  if (source === null || source.kind !== 'website' || !source.confirmed) return;
  const site = siteOf(source.url);
  if (site === null) return;
  try {
    return await loadPictures(ctx, sourceId, site, started);
  } catch (error) {
    // The source was removed meanwhile: its pictures are nobody's any more.
    if (error instanceof KnowledgeNotFoundError) return;
    throw error;
  }
}

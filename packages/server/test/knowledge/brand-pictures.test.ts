// The pictures of the own website (TWS11S06; docs/design/part-45.md, Q45.1105): the job
// `knowledge.pictures` on candidates of a made-up site, served by a local HTTPS server through the
// real gate, made safe by the real picture maker and kept in the local object store. What is
// stored and what is not, hostile addresses and files, the logo, the limits and the times, runs that
// are cut off or meet, and what removing the website does.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FAIR_USE } from '@erp/config';
import type * as Db from '@erp/db';
import { type Change, commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createTestEgress } from '@erp/egress/testing';
import type { JobContext, JobResult } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import type * as Safe from '../../src/images/safe.ts';
import { onPageRead, type PictureCandidate } from '../../src/knowledge/brand.ts';
import { MAX_CANDIDATES, runKnowledgePictures } from '../../src/knowledge/brand-pictures.ts';
import { runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import {
  clearPictures,
  hidePicture,
  type ListedPicture,
  listPictures,
  MAX_WEBSITE_PICTURES,
  removePicture,
} from '../../src/knowledge/pictures.ts';
import { readProfile, saveProfile } from '../../src/knowledge/profile.ts';
import { readKnowledge } from '../../src/knowledge/read.ts';
import { websiteReader } from '../../src/knowledge/readers.ts';
import { addSource, readSource, removeSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { measureTenantUsage } from '../../src/usage-sweep.ts';
import {
  exif,
  gradient,
  jpegOf,
  pngBomb,
  pngChunk,
  pngOfRaster,
  quarters,
  readWebp,
  riff,
  vp8x,
  webpChunk,
  webpChunks,
  webpOf,
  withSegments,
} from '../images/files.ts';
import { grantFeatures } from '../inbox/support.ts';
import { OFF_SITE_HOST, SITE_HOST, SITE_URL, TWIN_HOST } from './site.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** Stands in for the picture maker, or comes behind a write of the store, while it is set. */
const instead = vi.hoisted(() => ({
  safePicture: null as typeof Safe.safePicture | null,
  afterWrite: null as (() => void) | null,
  keepObjects: false,
  /** Runs a change in place of `commitChange`; undefined leaves it to the real one. */
  commit: null as ((change: Change<unknown>) => Promise<unknown> | undefined) | null,
}));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof Db>();
  return {
    ...real,
    commitChange: (db: Db.TenantDb, change: Change<unknown>) =>
      instead.commit?.(change) ?? real.commitChange(db, change),
  };
});
vi.mock('../../src/images/safe.ts', async (original) => {
  const real = await original<typeof Safe>();
  return {
    ...real,
    safePicture: (...args: Parameters<typeof Safe.safePicture>) =>
      (instead.safePicture ?? real.safePicture)(...args),
  };
});
vi.mock('../../src/adapters/object-store.ts', async (original) => {
  const real = await original<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (store === null) return null;
      return {
        ...store,
        write: async (input: ObjectStoreModule.WriteInput) => {
          await store.write(input);
          instead.afterWrite?.();
        },
        remove: async (ref: ObjectStoreModule.ObjectRef) => {
          if (!instead.keepObjects) await store.remove(ref);
        },
      };
    },
  };
});

// No case measures the machine: the limits are far above what a slow one needs.
vi.setConfig({ testTimeout: 60_000 });

// ---------- a site ----------

const PLANTED = 'PLANTED-7c1e';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const at = (path: string, host = SITE_HOST) => `https://${host}${path}`;

interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Waits this long before the answer. */
  after?: number;
  /** Sends a byte every 50 ms and never ends. */
  endless?: boolean;
}
type Site = Record<string, Reply | Uint8Array>;

let site: Site = {};
/** The paths asked for, robots.txt left out, and the headers they came with. */
let asked: string[] = [];
let headers: Record<string, unknown>[] = [];
let robotsAsked = 0;
let elsewhere = 0;

const pem = (name: string) =>
  readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');
const listen = async (handler: https.RequestOptions | Parameters<typeof https.createServer>[1]) => {
  const server = https.createServer({ key: pem('key'), cert: pem('cert') }, handler as never);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
};
let servers: https.Server[] = [];
let objects = '';

beforeAll(async () => {
  const own = await listen(async (req: { url?: string; headers: object }, res: never) => {
    const out = res as import('node:http').ServerResponse;
    const path = req.url ?? '/';
    if (path !== '/robots.txt') {
      asked.push(path);
      headers.push(req.headers as Record<string, unknown>);
    } else robotsAsked += 1;
    const given = site[path] ?? { status: 404 };
    const reply: Reply = given instanceof Uint8Array ? { body: given } : given;
    if (reply.after !== undefined) await wait(reply.after);
    out.on('error', () => {});
    out.writeHead(reply.status ?? 200, reply.headers ?? {});
    if (reply.endless === true) {
      const timer = setInterval(() => out.write('x'), 50);
      out.on('close', () => clearInterval(timer));
      return;
    }
    out.end(reply.body ?? '');
  });
  const other = await listen((_req: unknown, res: never) => {
    (res as import('node:http').ServerResponse).end('other');
  });
  other.on('connection', () => {
    elsewhere += 1;
  });
  servers = [own, other];
  const local = (server: https.Server) => ({
    address: '127.0.0.1',
    port: (server.address() as AddressInfo).port,
  });
  setEgressForTests(
    createTestEgress({
      // The twin of the site leads into a private network.
      resolve: {
        [SITE_HOST]: ['127.0.0.1'],
        [TWIN_HOST]: ['10.0.0.5'],
        [OFF_SITE_HOST]: ['127.0.0.1'],
      },
      allowAddresses: ['127.0.0.1'],
      connect: {
        [SITE_HOST]: local(own),
        [TWIN_HOST]: local(other),
        [OFF_SITE_HOST]: local(other),
      },
    }),
  );
});
beforeEach(() => {
  objects = mkdtempSync(join(tmpdir(), 'knowledge-pictures-'));
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FILES_S3_BUCKET', '');
  site = {};
  asked = [];
  headers = [];
  robotsAsked = 0;
  elsewhere = 0;
});
afterEach(() => {
  instead.safePicture = null;
  instead.afterWrite = null;
  instead.keepObjects = false;
  instead.commit = null;
  vi.unstubAllEnvs();
  rmSync(objects, { recursive: true, force: true });
});
afterAll(async () => {
  setEgressForTests(null);
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

// ---------- a tenant and its candidates ----------

async function tenant() {
  const t = await knowledgeTenant('kpi');
  await grantFeatures(t.tenantId, ['knowledge.profile']);
  return t;
}

const candidate = (src: string, more: Partial<PictureCandidate> = {}): PictureCandidate => ({
  src,
  alt: null,
  role: 'photo',
  state: 'new',
  code: null,
  ...more,
});
const logo = (src: string, more: Partial<PictureCandidate> = {}) =>
  candidate(src, { role: 'logo', ...more });

interface Page {
  url: string;
  pictures: PictureCandidate[];
  /** Where it was read; left out: its own address. */
  foundAt?: string;
}
let hashes = 0;
/** Writes pages of a source as a reading leaves them. */
async function addPages(t: KnowledgeTenant, sourceId: string, pages: readonly Page[]) {
  for (const { url, pictures, foundAt = url } of pages) {
    hashes += 1;
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth,
           fetched_at, found, pictures)
         values ($1::uuid, $2::uuid, $3, $4, 'read', $5, now(), $6::jsonb, $7::jsonb)`,
        [
          tx.tenantId,
          sourceId,
          createHash('sha256').update(String(hashes)).digest('hex'),
          url,
          url === SITE_URL ? 0 : 1,
          JSON.stringify({ url: foundAt, from: 'website', fields: {}, outside: [] }),
          JSON.stringify(pictures),
        ],
      ),
    );
  }
}

/** A read website with these pages; confirmed and of kind `website` unless told otherwise. */
async function website(
  t: KnowledgeTenant,
  pages: readonly Page[] | readonly PictureCandidate[],
  { confirmed = true, kind = 'website' } = {},
): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, confirmed_at)
       values ($1::uuid, $2::uuid, $3, $4, $5, 'ready', case when $6::boolean then now() end)`,
      [tx.tenantId, id, kind, SITE_URL, SITE_HOST, confirmed],
    ),
  );
  const isPages = (all: typeof pages): all is readonly Page[] => 'pictures' in (all[0] ?? {});
  await addPages(t, id, isPages(pages) ? pages : [{ url: SITE_URL, pictures: [...pages] }]);
  return id;
}

function jobContext(t: KnowledgeTenant, sourceId: string, signal?: AbortSignal): JobContext {
  const id = newId();
  return {
    job: 'knowledge.pictures',
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: signal ?? new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:pictures-test-${id}` },
    event: { id, topic: 'job.knowledge.pictures', payload: { sourceId }, createdAt: new Date() },
    idempotencyKey: `knowledge.pictures:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** Runs the job until it ends; what each run answered and the milliseconds it took. */
async function load(t: KnowledgeTenant, sourceId: string) {
  const runs: { ms: number; result: JobResult }[] = [];
  for (let run = 0; run < 60; run += 1) {
    const started = performance.now();
    const result = await runKnowledgePictures(jobContext(t, sourceId));
    runs.push({ ms: performance.now() - started, result });
    if (result === undefined) return runs;
  }
  throw new Error('the job did not end in 60 runs');
}

/** The real picture maker without its 1 s wait: runs at once meet at it, however slow it is here. */
async function patientMaker() {
  const { safePicture } = await vi.importActual<typeof Safe>('../../src/images/safe.ts');
  instead.safePicture = (bytes, options) => safePicture(bytes, { ...options, waitMs: 30_000 });
}

// ---------- what it left ----------

type ImageRow = {
  id: string;
  source: string;
  page_url: string;
  object_key: string;
  sha256: string;
  width: number;
  height: number;
  role: string;
  alt: string | null;
  hidden: boolean;
};
const imagesOf = (t: KnowledgeTenant) =>
  rows<ImageRow>(
    t,
    `select id::text, source, page_url, object_key, sha256, width, height, role, alt, hidden
       from tenant.knowledge_images where tenant_id = $1::uuid order by created_at, id`,
  );
/** What became of each address, over all pages: `[state, code]`, one entry when they agree. */
async function statesOf(t: KnowledgeTenant): Promise<Record<string, unknown[][]>> {
  const pages = await rows<{ pictures: PictureCandidate[] }>(
    t,
    `select pictures from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and pictures is not null`,
  );
  const out: Record<string, unknown[][]> = {};
  for (const { src, state, code } of pages.flatMap((page) => page.pictures)) {
    const key = src.replace(`https://${SITE_HOST}`, '');
    const all = out[key] ?? [];
    if (!all.some(([s, c]) => s === state && c === code)) all.push([state, code]);
    out[key] = all;
  }
  return out;
}
/** The names of the tenant's stored objects. */
function objectsOf(t: KnowledgeTenant): string[] {
  try {
    return readdirSync(join(objects, 't', t.tenantId)).filter((name) =>
      /^[0-9a-f-]{36}$/.test(name),
    );
  } catch {
    return [];
  }
}
const bytesOf = (row: ImageRow) => readFileSync(join(objects, row.object_key));
const auditOf = (t: KnowledgeTenant, action = '%') =>
  asMigrator<{ action: string; detail: Record<string, unknown> }>(
    t,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and action like $2 and action like 'knowledge.%'
      order by at, id`,
    [action],
  );
const logoOf = async (t: KnowledgeTenant) => (await readProfile(t.db)).profile.logoId;
const queuedJobs = async (t: KnowledgeTenant) =>
  asMigrator<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'job.knowledge.pictures'`,
  );

/** Rows of pictures the tenant has from its website already; the pages of `source` name them. */
async function addImages(t: KnowledgeTenant, source: string, count: number) {
  const ids = await inChange(t.db, (tx) =>
    tx.query<{ id: string }>(
      `insert into tenant.knowledge_images (tenant_id, id, source, object_key, sha256, width, height, role)
       select $1::uuid, gen_random_uuid(), 'website', 'images/' || n, lpad(to_hex(n), 64, '0'), n, 1,
              'photo'
         from generate_series(1, $2::int) as n
       returning id::text`,
      [tx.tenantId, count],
    ),
  );
  const pictures = ids.map(({ id }, i) =>
    candidate(at(`/known${i}`), { state: 'stored', image: id }),
  );
  for (let i = 0; i < pictures.length; i += 20) {
    await addPages(t, source, [{ url: at(`/known-${i}`), pictures: pictures.slice(i, i + 20) }]);
  }
}
/** What became of these paths, over all pages. */
const outcomeOf = async (t: KnowledgeTenant, paths: readonly string[]) => {
  const states = await statesOf(t);
  return paths.map((path) => states[path]?.[0]?.[0]);
};

const photo = (seed = 0, width = 420, height = 400) => pngOfRaster(quarters(width + seed, height));

// ---------- the tests ----------

describe('a reading and its pictures', () => {
  it('stores JPEG, PNG and WebP as new WebP files with their row, and the logo', async () => {
    const t = await tenant();
    const note = pngChunk('tEXt', Buffer.from(`Comment\0${PLANTED}`));
    const webp = await webpOf(gradient(500, 900));
    site = {
      '/': {
        headers: { 'content-type': 'text/html' },
        body: `<html><head><title>Exempel</title></head><body>
          <header><a href="/"><img src="/logo.png" alt="Exempel Tak"></a></header>
          <img src="/tak.jpg" alt=" Ett   tak "><a href="/om">Om oss</a></body></html>`,
      },
      '/om': {
        headers: { 'content-type': 'text/html' },
        body: `<html><head><title>Om</title></head><body>
          <header><a href="/"><img src="/logo.png" alt="Exempel Tak"></a></header>
          <img src="/hus.png"><img src="/vägg.webp" alt="&lt;b onload=x&gt;Vägg&lt;/b&gt;">
          </body></html>`,
      },
      '/logo.png': pngOfRaster(quarters(96, 48), [note]),
      '/tak.jpg': withSegments(await jpegOf(gradient(2000, 1000)), exif(6, PLANTED)),
      '/hus.png': pngOfRaster(gradient(800, 600), [note]),
      '/v%C3%A4gg.webp': riff(
        vp8x(500, 900, 0x0c),
        webp.subarray(12),
        webpChunk('EXIF', Buffer.from(PLANTED)),
        webpChunk('XMP ', Buffer.from(PLANTED)),
      ),
    };
    const { id } = await addSource(t.db, t.actor(), {
      url: SITE_URL,
      own: true,
      mustConfirm: true,
    });
    while ((await runKnowledgeCrawl(jobContext(t, id))) !== undefined);
    expect((await readSource(t.db, id))?.status).toBe('ready');
    expect(await queuedJobs(t)).toEqual([{ payload: { sourceId: id } }]);
    asked = [];
    headers = [];
    await load(t, id);

    expect(asked).toEqual(['/logo.png', '/tak.jpg', '/hus.png', '/v%C3%A4gg.webp']);
    for (const sent of headers) {
      expect(sent).not.toHaveProperty('referer');
      expect(sent).not.toHaveProperty('cookie');
      expect(sent['user-agent']).toContain('VanyreBot');
    }
    const stored = await imagesOf(t);
    expect(
      stored.map((i) => [i.role, i.alt, i.page_url, i.width, i.height, i.source, i.hidden]),
    ).toEqual([
      ['logo', 'Exempel Tak', SITE_URL, 96, 48, 'website', false],
      // Turned by its EXIF: 1,000 wide and 2,000 high.
      ['photo', 'Ett tak', SITE_URL, 1000, 2000, 'website', false],
      ['photo', null, at('/om'), 800, 600, 'website', false],
      ['photo', '<b onload=x>Vägg</b>', at('/om'), 500, 900, 'website', false],
    ]);
    for (const row of stored) {
      const bytes = bytesOf(row);
      expect(row.object_key).toBe(`t/${t.tenantId}/${row.id}`);
      expect(row.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(
        webpChunks(bytes).filter((name) => !['VP8 ', 'VP8L', 'VP8X', 'ALPH'].includes(name)),
      ).toEqual([]);
      expect(bytes.includes(PLANTED)).toBe(false);
      const picture = await readWebp(bytes);
      expect([picture.width, picture.height]).toEqual([row.width, row.height]);
    }
    expect(objectsOf(t).sort()).toEqual(stored.map((i) => i.id).sort());
    const states = await statesOf(t);
    expect(Object.values(states)).toEqual(Array(4).fill([['stored', null]]));
    expect(await logoOf(t)).toMatchObject({ value: stored[0]?.id, from: 'website', url: SITE_URL });
    // Ids, hashes and codes only.
    const said = JSON.stringify(await auditOf(t, 'knowledge.pictures.%'));
    expect(said).not.toMatch(/logo\.png|tak\.jpg|Exempel|https:/);

    // Read again unchanged: nothing is new, so no job, and nothing is asked for twice.
    await requestCrawl(t.db, t.actor(), { id });
    while ((await runKnowledgeCrawl(jobContext(t, id))) !== undefined);
    expect(await queuedJobs(t)).toHaveLength(1);
    expect(await statesOf(t)).toEqual(states);
    // Each still names its picture; how often it was tried counted for the reading before.
    const pages = await rows<{ pictures: PictureCandidate[] }>(
      t,
      'select pictures from tenant.knowledge_crawl_pages where tenant_id = $1::uuid',
    );
    const known = pages.flatMap(({ pictures }) => pictures);
    expect(new Set(known.map(({ image }) => image))).toEqual(new Set(stored.map(({ id }) => id)));
    expect(known.filter((picture) => 'tries' in picture || 'busy' in picture)).toEqual([]);
    asked = [];
    await load(t, id);
    expect(asked).toEqual([]);
  });

  it('makes a wide one 1,600 and a logo 512 wide, the height in proportion', async () => {
    const t = await tenant();
    site = {
      '/logo.png': pngOfRaster(gradient(1024, 333)),
      '/wide.png': pngOfRaster(gradient(3001, 777)),
    };
    await load(t, await website(t, [logo(at('/logo.png')), candidate(at('/wide.png'))]));
    const stored = await imagesOf(t);
    expect(stored.map((i) => [i.width, i.height])).toEqual([
      [512, 167],
      [1600, 414],
    ]);
    for (const row of stored) {
      const picture = await readWebp(bytesOf(row));
      expect([picture.width, picture.height]).toEqual([row.width, row.height]);
    }
  });

  it('takes a file larger than a page may be, and gives the maker its widths and 1 s', async () => {
    const t = await tenant();
    const { safePicture } = await vi.importActual<typeof Safe>('../../src/images/safe.ts');
    const options: unknown[] = [];
    instead.safePicture = (bytes, given) => {
      options.push(given);
      return safePicture(bytes, given);
    };
    // 3 MB of comments between its chunks.
    const note = pngChunk('tEXt', Buffer.alloc(3_145_728, 'x'));
    site = { '/logo.png': photo(), '/large.png': pngOfRaster(quarters(500, 400), [note]) };
    await load(t, await website(t, [logo(at('/logo.png')), candidate(at('/large.png'))]));
    expect(Object.values(await statesOf(t))).toEqual(Array(2).fill([['stored', null]]));
    expect(options).toEqual([
      { widths: [512], waitMs: 1000 },
      { widths: [1600], waitMs: 1000 },
    ]);
  });

  it('tries a refused address again only when the content of its page changed', async () => {
    const t = await tenant();
    const page = (text: string) => ({
      headers: { 'content-type': 'text/html' },
      body: `<html><head><title>${text}</title></head><body><img src="/a.png"></body></html>`,
    });
    site = { '/': page('En'), '/a.png': { status: 503 } };
    const { id } = await addSource(t.db, t.actor(), {
      url: SITE_URL,
      own: true,
      mustConfirm: true,
    });
    const read = async () => {
      while ((await runKnowledgeCrawl(jobContext(t, id))) !== undefined);
      asked = [];
      await load(t, id);
      return [asked, (await statesOf(t))['/a.png'], (await queuedJobs(t)).length];
    };
    expect(await read()).toEqual([['/a.png'], [['refused', 'http_503']], 1]);
    site['/a.png'] = photo();
    await requestCrawl(t.db, t.actor(), { id });
    expect(await read()).toEqual([[], [['refused', 'http_503']], 1]);
    site['/'] = page('Två');
    await requestCrawl(t.db, t.actor(), { id });
    expect(await read()).toEqual([['/a.png'], [['stored', null]], 2]);
    // How often it was tried counts for one reading.
    site['/'] = page('Tre');
    await requestCrawl(t.db, t.actor(), { id });
    expect(await read()).toEqual([[], [['stored', null]], 2]);
    expect(await imagesOf(t)).toHaveLength(1);
  });

  it('takes the logos of all pages first, best first, then the photos page by page', async () => {
    const t = await tenant();
    const source = await website(t, [
      {
        url: SITE_URL,
        pictures: [logo(at('/l1')), logo(at('/l3')), candidate(at('/p1')), candidate(at('/p2'))],
      },
      {
        url: at('/b'),
        pictures: [logo(at('/l2')), logo(at('/l1')), candidate(at('/l3')), candidate(at('/p3'))],
      },
    ]);
    await load(t, source);
    expect(asked).toEqual(['/l1', '/l2', '/l3', '/p1', '/p2', '/p3']);
    expect(Object.values(await statesOf(t))).toEqual(Array(6).fill([['refused', 'http_404']]));
  });

  it('keeps the address the page was read at, and the first text alternative', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    await load(
      t,
      await website(t, [
        { url: SITE_URL, foundAt: at('/sv/'), pictures: [candidate(at('/a.png'))] },
        { url: at('/b'), pictures: [candidate(at('/a.png'), { alt: 'Ett hus' })] },
      ]),
    );
    expect(await imagesOf(t)).toMatchObject([{ page_url: at('/sv/'), alt: 'Ett hus' }]);
  });
});

describe('what is not stored', () => {
  it('a side of 399 pixels, or of 31 for a logo', async () => {
    const t = await tenant();
    site = {
      '/logo31.png': pngOfRaster(quarters(200, 31)),
      '/logo32.png': pngOfRaster(quarters(200, 32)),
      '/399.png': pngOfRaster(quarters(900, 399)),
      '/399h.png': pngOfRaster(quarters(399, 900)),
      '/400.png': pngOfRaster(quarters(400, 400)),
    };
    await load(
      t,
      await website(t, [
        logo(at('/logo31.png')),
        logo(at('/logo32.png')),
        ...['/399.png', '/399h.png', '/400.png'].map((path) => candidate(at(path))),
      ]),
    );
    expect(await statesOf(t)).toEqual({
      '/logo31.png': [['refused', 'too_small']],
      '/logo32.png': [['stored', null]],
      '/399.png': [['refused', 'too_small']],
      '/399h.png': [['refused', 'too_small']],
      '/400.png': [['stored', null]],
    });
    expect((await imagesOf(t)).map((i) => [i.role, i.height])).toEqual([
      ['logo', 32],
      ['photo', 400],
    ]);
    expect(objectsOf(t)).toHaveLength(2);
  });

  it('the same bytes twice', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(), '/c.png': photo(1) };
    await load(
      t,
      await website(
        t,
        ['/a.png', '/b.png', '/c.png'].map((p) => candidate(at(p))),
      ),
    );
    expect(await imagesOf(t)).toHaveLength(2);
    expect(objectsOf(t)).toHaveLength(2);
    expect(Object.values(await statesOf(t))).toEqual(Array(3).fill([['stored', null]]));
  });

  it('bytes the tenant has from a file, also when that row comes at the same moment', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const bytes = await Promise.all(
      [photo(), photo(1)].map(async (original) => {
        const made = await (
          await vi.importActual<typeof Safe>('../../src/images/safe.ts')
        ).safePicture(original, { widths: [1600], waitMs: 30_000 });
        if ('error' in made) throw new Error(made.error);
        return createHash('sha256')
          .update(made.files[0]?.bytes ?? '')
          .digest('hex');
      }),
    );
    const upload = (sha256: string | undefined) =>
      inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.knowledge_images (tenant_id, id, source, object_key, sha256, width,
             height, role, hidden) values ($1::uuid, $2::uuid, 'file', 'x', $3, 1, 1, 'photo', true)`,
          [tx.tenantId, newId(), sha256],
        ),
      );
    await upload(bytes[0]);
    instead.commit = (change) => {
      if (change.action !== 'knowledge.pictures.store') return undefined;
      if (asked.at(-1) !== '/b.png') return undefined;
      instead.commit = null;
      return commitChange(t.db, {
        ...change,
        validate: async (tx) => {
          await change.validate(tx);
          await upload(bytes[1]);
        },
      });
    };
    await load(t, await website(t, [candidate(at('/a.png')), candidate(at('/b.png'))]));
    // What a file gave stays as it is, hidden too; the website adds no row and leaves no object.
    const all = await imagesOf(t);
    expect(all.map((i) => [i.source, i.hidden, i.sha256])).toEqual(
      bytes.map((sha256) => ['file', true, sha256]),
    );
    expect(objectsOf(t)).toEqual([]);
    const [page] = await rows<{ pictures: PictureCandidate[] }>(
      t,
      'select pictures from tenant.knowledge_crawl_pages where tenant_id = $1::uuid',
    );
    expect(page?.pictures.map(({ state, image }) => [state, image])).toEqual(
      all.map(({ id }) => ['stored', id]),
    );
  });

  it('a 60th photo, also when two runs come to it at once, and a 61st picture', async () => {
    const t = await tenant();
    await patientMaker();
    const paths = ['/a.png', '/b.png', '/c.png'];
    paths.forEach((path, i) => {
      site[path] = photo(i);
    });
    const source = await website(
      t,
      paths.map((path) => candidate(at(path))),
    );
    await addImages(t, source, MAX_WEBSITE_PICTURES - 2);
    await Promise.all([load(t, source), load(t, source)]);
    const stored = await imagesOf(t);
    expect(stored).toHaveLength(MAX_WEBSITE_PICTURES - 1);
    expect(objectsOf(t)).toEqual([stored.at(-1)?.id]);
    expect((await outcomeOf(t, paths)).sort()).toEqual(['new', 'new', 'stored']);
    // At the limit a job asks for no photo.
    asked = [];
    await load(t, source);
    expect(asked).toEqual([]);

    // The last place is the one of a new logo, and only one gets it.
    ['/l1.png', '/l2.png', '/l3.png'].forEach((path, i) => {
      site[path] = photo(10 + i);
    });
    const logos = ['/l1.png', '/l2.png', '/l3.png'].map((path) => logo(at(path)));
    await addPages(t, source, [{ url: at('/ny'), pictures: logos }]);
    await Promise.all([load(t, source), load(t, source)]);
    const full = await imagesOf(t);
    expect(full).toHaveLength(MAX_WEBSITE_PICTURES);
    expect(full.at(-1)).toMatchObject({ role: 'logo' });
    expect((await logoOf(t))?.value).toBe(full.at(-1)?.id);
    expect(objectsOf(t)).toHaveLength(2);
    asked = [];
    await load(t, source);
    expect(asked).toEqual([]);
  });

  it('a logo that is not the best one, in the last place', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1), '/c.png': photo(2) };
    const source = await website(t, [logo(at('/a.png'))]);
    await load(t, source);
    await addImages(t, source, MAX_WEBSITE_PICTURES - 2);
    await addPages(t, source, [
      { url: at('/b'), pictures: [candidate(at('/x')), logo(at('/b.png'))] },
    ]);
    asked = [];
    await load(t, source);
    expect(asked).toEqual([]);
    expect(await imagesOf(t)).toHaveLength(MAX_WEBSITE_PICTURES - 1);
  });

  it('more than 120 candidates of one reading are not asked for', async () => {
    const t = await tenant();
    const pages = Array.from({ length: 7 }, (_, page) => ({
      url: page === 0 ? SITE_URL : at(`/p${page}`),
      pictures: Array.from({ length: 20 }, (_, i) => candidate(at(`/${page}-${i}.png`))),
    }));
    await load(t, await website(t, pages));
    expect(asked).toHaveLength(MAX_CANDIDATES);
    expect(new Set(asked).size).toBe(MAX_CANDIDATES);
    const states = Object.values(await statesOf(t)).map(([one]) => one?.[0]);
    expect(states.filter((state) => state === 'new')).toHaveLength(20);
  });
});

describe('hostile pictures', () => {
  it('leave the site by no way: each with its code, nothing asked for, nothing stored', async () => {
    const t = await tenant();
    const to = (location: string): Reply => ({ status: 302, headers: { location } });
    site = {
      '/robots.txt': { body: 'User-agent: *\nDisallow: /private/\n' },
      '/to-private': to('https://10.0.0.1/a.png'),
      '/to-metadata': to('http://169.254.169.254/latest/meta-data'),
      '/to-other': to(`https://${OFF_SITE_HOST}/a.png`),
      '/to-twin': to(at('/a.png', TWIN_HOST)),
      '/to-closed': to('/private/a.png'),
      '/to-port': to(at(':8443/a.png').replace('/:', ':')),
      '/to-nowhere': { status: 302 },
      '/to-file': to('file:///etc/passwd'),
      '/round': to('/round'),
      '/private/a.png': photo(),
    };
    const cases: Record<string, [string, string]> = {
      [at('/a.png', OFF_SITE_HOST)]: ['host_not_allowed', ''],
      'https://10.0.0.1/a.png': ['ip_literal', ''],
      'https://[::1]/a.png': ['ip_literal', ''],
      [`http://${SITE_HOST}/a.png`]: ['scheme', ''],
      [`https://u:p@${SITE_HOST}/a.png`]: ['credentials_in_url', ''],
      [`https://${SITE_HOST}:8443/a.png`]: ['port', ''],
      // The name is the site's own, its address is private.
      [at('/a.png', TWIN_HOST)]: ['address_not_public', ''],
      [at('/a.png?x={{secret:key}}')]: ['secret_unknown', ''],
      'no address': ['host_not_allowed', ''],
      [at('/private/a.png')]: ['disallowed', ''],
      [at('/to-private')]: ['ip_literal', '/to-private'],
      [at('/to-metadata')]: ['ip_literal', '/to-metadata'],
      [at('/to-other')]: ['host_not_allowed', '/to-other'],
      [at('/to-twin')]: ['address_not_public', '/to-twin'],
      [at('/to-closed')]: ['disallowed', '/to-closed'],
      [at('/to-port')]: ['port', '/to-port'],
      [at('/to-nowhere')]: ['http_302', '/to-nowhere'],
      [at('/to-file')]: ['scheme', '/to-file'],
      [at('/round')]: ['too_many_redirects', '/round'],
    };
    await load(
      t,
      await website(
        t,
        Object.keys(cases).map((src) => candidate(src)),
      ),
    );
    const states = await statesOf(t);
    expect(states).toEqual(
      Object.fromEntries(
        Object.entries(cases).map(([src, [code]]) => [
          src.replace(`https://${SITE_HOST}`, ''),
          [['refused', code]],
        ]),
      ),
    );
    const first = Object.values(cases).flatMap(([, path]) => (path === '' ? [] : [path]));
    expect(asked).toEqual([...first, '/round', '/round', '/round']);
    expect(elsewhere).toBe(0);
    expect(await imagesOf(t)).toEqual([]);
    expect(objectsOf(t)).toEqual([]);
  });

  it('are refused by their content, whatever they are called', async () => {
    const t = await tenant();
    const frame = webpChunk('ANMF', Buffer.alloc(16));
    site = {
      '/large.png': Buffer.concat([photo(), Buffer.alloc(11 * 1_048_576)]),
      '/bomb.png': pngBomb(64),
      '/page.png': { headers: { 'content-type': 'image/png' }, body: '<!doctype html><p>Hej</p>' },
      '/draw.png': {
        headers: { 'content-type': 'image/png' },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"/>',
      },
      '/moves.webp': riff(vp8x(500, 500, 0x02), webpChunk('ANIM', Buffer.alloc(6)), frame),
      '/empty.png': { body: '' },
      '/cut.png': photo().subarray(0, 300),
      '/gone.png': { status: 410 },
    };
    await load(
      t,
      await website(
        t,
        Object.keys(site).map((path) => candidate(at(path))),
      ),
    );
    const states = await statesOf(t);
    expect(states).toEqual({
      '/large.png': [['refused', 'response_too_large']],
      '/bomb.png': [['refused', expect.stringMatching(/^(picture_|too_small)/)]],
      '/page.png': [['refused', 'picture_kind']],
      '/draw.png': [['refused', 'picture_kind']],
      '/moves.webp': [['refused', 'picture_animated']],
      '/empty.png': [['refused', 'picture_empty']],
      '/cut.png': [['refused', 'picture_broken']],
      '/gone.png': [['refused', 'http_410']],
    });
    expect(await imagesOf(t)).toEqual([]);
    expect(objectsOf(t)).toEqual([]);
  });

  it('robots.txt that fails refuses the picture; one run asks for it once', async () => {
    const t = await tenant();
    site = { '/robots.txt': { status: 500 }, '/a.png': photo() };
    await load(t, await website(t, [candidate(at('/a.png'))]));
    expect(await statesOf(t)).toEqual({ '/a.png': [['refused', 'robots_unavailable']] });
    expect(asked).toEqual([]);
    const other = await tenant();
    site = {};
    robotsAsked = 0;
    const paths = ['/a', '/b', '/c', '/d'];
    const source = await website(
      other,
      paths.map((path) => candidate(at(path))),
    );
    const runs = await load(other, source);
    expect(asked).toEqual(paths);
    expect(robotsAsked).toBeLessThanOrEqual(runs.length);
  });

  it('an answer that never ends, and one that never comes, end after 5 s', async () => {
    const t = await tenant();
    site = { '/endless.png': { endless: true }, '/never.png': { after: 15_000 } };
    const runs = await load(
      t,
      await website(t, [candidate(at('/endless.png')), candidate(at('/never.png'))]),
    );
    expect(Object.values(await statesOf(t))).toEqual(Array(2).fill([['refused', 'timeout']]));
    // Each took a run of its own: 5 s, and what the machine needs for the rest.
    expect(runs.filter(({ ms }) => ms > 4900 && ms < 8000)).toHaveLength(2);
    expect(runs.slice(0, 2).every(({ ms }) => ms > 4900)).toBe(true);
  });

  it('slow robots.txt and slow redirects: each run ends in time, a good picture behind them is stored', async () => {
    const t = await tenant();
    const hop = (n: number, i: number): Reply => ({
      status: 302,
      headers: { location: `/slow${n}/${i + 1}` },
      after: 1900,
    });
    site = { '/robots.txt': { body: '', after: 1900 }, '/good.png': photo() };
    for (const n of [1, 2, 3]) for (const i of [0, 1, 2]) site[`/slow${n}/${i}`] = hop(n, i);
    const runs = await load(
      t,
      await website(
        t,
        ['/slow1/0', '/slow2/0', '/slow3/0', '/good.png'].map((path) => candidate(at(path))),
      ),
    );
    expect(Math.max(...runs.map(({ ms }) => ms))).toBeLessThan(20_000);
    // A run that was over its 2 s with one picture started no other.
    expect(Math.max(...runs.map(({ ms }) => ms))).toBeLessThan(8000);
    expect(await statesOf(t)).toEqual({
      '/slow1/0': [['refused', 'timeout']],
      '/slow2/0': [['refused', 'timeout']],
      '/slow3/0': [['refused', 'timeout']],
      '/good.png': [['stored', null]],
    });
  });
});

describe('whose pictures are asked for', () => {
  it.each([
    ['a website nobody confirmed', { confirmed: false }],
    ['a public page', { kind: 'public_page' }],
  ])('not those of %s', async (_name, options) => {
    const t = await tenant();
    site = { '/a.png': photo() };
    await load(t, await website(t, [candidate(at('/a.png'))], options));
    expect(asked).toEqual([]);
    expect(await statesOf(t)).toEqual({ '/a.png': [['new', null]] });
    expect(await auditOf(t, 'knowledge.pictures.%')).toEqual([]);
  });

  it('not those of another tenant, or of a source that is gone', async () => {
    const [a, b] = [await tenant(), await tenant()];
    site = { '/a.png': photo() };
    const source = await website(b, [candidate(at('/a.png'))]);
    await load(a, source);
    await load(a, newId());
    expect(asked).toEqual([]);
    expect(await statesOf(b)).toEqual({ '/a.png': [['new', null]] });
    expect(await runKnowledgePictures({ ...jobContext(a, source), event: undefined })).toBe(
      undefined,
    );
  });

  it('a public page queues no pictures', async () => {
    const t = await tenant();
    site = {
      '/': {
        headers: { 'content-type': 'text/html' },
        body: '<title>x</title><img src="/a.png">',
      },
    };
    const source = await website(t, [], { kind: 'public_page' });
    await requestCrawl(t.db, t.actor(), { id: source, kind: 'public_page' });
    // A page that names one all the same, as no reading of a public page leaves it.
    await addPages(t, source, [{ url: at('/b'), pictures: [candidate(at('/b.png'))] }]);
    while ((await runKnowledgeCrawl(jobContext(t, source))) !== undefined);
    expect((await readSource(t.db, source, { kind: 'public_page' }))?.status).toBe('ready');
    expect(await queuedJobs(t)).toEqual([]);
  });

  it('without an object store nothing is asked for, and the source says so', async () => {
    const t = await tenant();
    const source = await website(t, [candidate(at('/a.png'))]);
    vi.stubEnv('APP_ENV', 'production');
    await load(t, source);
    vi.stubEnv('APP_ENV', 'test');
    expect(asked).toEqual([]);
    expect(await auditOf(t, 'knowledge.pictures.%')).toEqual([
      { action: 'knowledge.pictures.stop', detail: { code: 'no_store' } },
    ]);
    expect(await statesOf(t)).toEqual({ '/a.png': [['new', null]] });
  });
});

describe('the logo', () => {
  it('is the best candidate that was stored', async () => {
    const t = await tenant();
    site = { '/b.png': photo(1), '/c.png': photo(2) };
    await load(
      t,
      await website(
        t,
        ['/a.png', '/b.png', '/c.png'].map((p) => logo(at(p))),
      ),
    );
    const [first] = await imagesOf(t);
    expect(await logoOf(t)).toMatchObject({ value: first?.id, from: 'website', url: SITE_URL });
  });

  it('stays when a person chose or cleared it', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const own = newId();
    await saveProfile(t.db, t.actor(), { logoId: { value: own, from: 'person' } });
    await load(t, await website(t, [logo(at('/a.png'))]));
    expect(await imagesOf(t)).toHaveLength(1);
    expect(await logoOf(t)).toMatchObject({ value: own, from: 'person' });
    const other = await tenant();
    await saveProfile(other.db, other.actor(), { logoId: { value: null, from: 'person' } });
    await load(other, await website(other, [logo(at('/a.png'))]));
    expect(await logoOf(other)).toBeUndefined();
  });

  it('is replaced by a later reading only when the best address is another one', async () => {
    const t = await tenant();
    site = { '/a.png': photo(1), '/b.png': photo(2), '/x.png': photo(3) };
    const source = await website(t, [logo(at('/a.png'))]);
    await load(t, source);
    const before = await logoOf(t);
    const reading = (pictures: PictureCandidate[]) =>
      inChange(t.db, (tx) =>
        tx.query(
          `update tenant.knowledge_crawl_pages set pictures = $2::jsonb || pictures
            where tenant_id = $1::uuid`,
          [tx.tenantId, JSON.stringify(pictures)],
        ),
      );
    // The same logo, a new photo.
    await reading([candidate(at('/x.png'))]);
    const { version } = await readProfile(t.db);
    await load(t, source);
    expect(await logoOf(t)).toEqual(before);
    expect((await readProfile(t.db)).version).toBe(version);
    // Another one in front of it.
    await reading([logo(at('/b.png'))]);
    await load(t, source);
    const after = await logoOf(t);
    expect(after?.value).not.toBe(before?.value);
    expect(after?.value).toBe((await imagesOf(t)).at(-1)?.id);
  });

  it('is not replaced while the website is read again and its pages are not all there', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const source = await website(t, [
      { url: SITE_URL, pictures: [] },
      { url: at('/a'), pictures: [logo(at('/a.png'))] },
      { url: at('/b'), pictures: [logo(at('/b.png'))] },
    ]);
    await load(t, source);
    const before = await logoOf(t);
    expect(before?.value).toBe((await imagesOf(t))[0]?.id);
    // A run of the job that is still going on when somebody asks for a new reading.
    await requestCrawl(t.db, t.actor(), { id: source });
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_crawl_pages set state = 'unchanged'
          where tenant_id = $1::uuid and url = $2`,
        [tx.tenantId, at('/b')],
      ),
    );
    await load(t, source);
    expect(await logoOf(t)).toEqual(before);
  });

  it('is set by the next run when one was cut off right behind its row', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const source = await website(t, [logo(at('/a.png'))]);
    await load(t, source);
    await inChange(t.db, (tx) =>
      tx.query('delete from tenant.knowledge_profile where tenant_id = $1::uuid', [tx.tenantId]),
    );
    await load(t, source);
    expect((await logoOf(t))?.value).toBe((await imagesOf(t))[0]?.id);
  });
});

describe('runs that are cut off, fail or meet', () => {
  it('killed between the file and the row and run again: one row, no lost candidate', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const source = await website(t, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    // A process that is gone removes no file either.
    instead.keepObjects = true;
    instead.afterWrite = () => {
      throw new Error('killed');
    };
    await expect(runKnowledgePictures(jobContext(t, source))).rejects.toThrow('killed');
    expect([await imagesOf(t), objectsOf(t).length]).toEqual([[], 1]);
    instead.keepObjects = false;
    instead.afterWrite = null;
    await load(t, source);
    // The untried one came first.
    expect(asked).toEqual(['/a.png', '/b.png', '/a.png']);
    expect(await imagesOf(t)).toHaveLength(2);
    expect(Object.values(await statesOf(t))).toEqual(Array(2).fill([['stored', null]]));
  });

  it('killed twice at the same picture: it is refused and the others are stored', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const source = await website(t, [
      { url: SITE_URL, pictures: [candidate(at('/a.png'), { tries: 1 })] },
      { url: at('/b'), pictures: [candidate(at('/a.png')), candidate(at('/b.png'))] },
    ]);
    const { safePicture } = await vi.importActual<typeof Safe>('../../src/images/safe.ts');
    instead.safePicture = async (bytes, options) => {
      if (Buffer.from(bytes).equals(photo())) throw new Error('killed');
      return safePicture(bytes, options);
    };
    await expect(load(t, source)).rejects.toThrow('killed');
    await load(t, source);
    expect(asked).toEqual(['/b.png', '/a.png']);
    expect(await statesOf(t)).toEqual({
      '/a.png': [['refused', 'cut_off']],
      '/b.png': [['stored', null]],
    });
  });

  it('a change that fails takes its file with it, one that is cut off writes no row', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const source = await website(t, [candidate(at('/a.png'))]);
    const cut = new AbortController();
    instead.afterWrite = () => cut.abort();
    await expect(runKnowledgePictures(jobContext(t, source, cut.signal))).rejects.toThrow(
      'cut off',
    );
    expect([await imagesOf(t), objectsOf(t)]).toEqual([[], []]);
    expect(await statesOf(t)).toEqual({ '/a.png': [['new', null]] });
  });

  it('two runs at once make no second row and leave no file without one', async () => {
    const t = await tenant();
    const paths = Array.from({ length: 6 }, (_, i) => `/${i}.png`);
    paths.forEach((path, i) => {
      site[path] = photo(i);
    });
    const source = await website(t, [
      { url: SITE_URL, pictures: paths.map((path) => candidate(at(path))) },
      { url: at('/b'), pictures: paths.map((path) => candidate(at(path))) },
    ]);
    await patientMaker();
    await Promise.all([load(t, source), load(t, source), load(t, source)]);
    const stored = await imagesOf(t);
    expect(stored).toHaveLength(6);
    expect(objectsOf(t).sort()).toEqual(stored.map((i) => i.id).sort());
    expect(Object.values(await statesOf(t))).toEqual(Array(6).fill([['stored', null]]));
  });

  it('a picture another run gave up on is stored all the same when it is there', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const source = await website(t, [candidate(at('/a.png'), { tries: 1 })]);
    const { safePicture } = await vi.importActual<typeof Safe>('../../src/images/safe.ts');
    instead.safePicture = async (bytes, options) => {
      await load(t, source);
      expect(await statesOf(t)).toEqual({ '/a.png': [['refused', 'cut_off']] });
      return safePicture(bytes, options);
    };
    await load(t, source);
    expect(asked).toEqual(['/a.png']);
    expect(await statesOf(t)).toEqual({ '/a.png': [['stored', null]] });
    expect(await imagesOf(t)).toHaveLength(1);
  });

  it('a candidate another run has just taken on is left to it', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const source = await website(t, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    await patientMaker();
    // Both runs read the candidates before either marks one.
    await Promise.all([
      runKnowledgePictures(jobContext(t, source)),
      runKnowledgePictures(jobContext(t, source)),
    ]);
    const tries = (await auditOf(t, 'knowledge.pictures.try')).map(({ detail }) => detail);
    const first = tries.filter((detail) => detail.tries === 1);
    expect(new Set(first.map((detail) => detail.picture)).size).toBe(first.length);
    expect(await imagesOf(t)).toHaveLength(2);
  });

  it('a run ends for a source that is removed while it asks', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const source = await website(t, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    let removal: Promise<unknown> | undefined;
    instead.safePicture = async () => {
      removal = removeSource(t.db, t.actor(), { id: source, expectedVersion: 1 });
      await removal;
      const bytes = await webpOf(quarters(400, 400));
      return { sha256: '', width: 400, height: 400, files: [{ width: 400, bytes }] };
    };
    expect(await runKnowledgePictures(jobContext(t, source))).toBeUndefined();
    expect([await imagesOf(t), objectsOf(t), asked]).toEqual([[], [], ['/a.png']]);
  });

  it('a run ends for a website that is no longer confirmed while it asks', async () => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const source = await website(t, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    instead.safePicture = async () => {
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.knowledge_sources set confirmed_at = null where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
      const bytes = await webpOf(quarters(400, 400));
      return { sha256: '', width: 400, height: 400, files: [{ width: 400, bytes }] };
    };
    expect(await runKnowledgePictures(jobContext(t, source))).toBeUndefined();
    expect([await imagesOf(t), objectsOf(t), asked]).toEqual([[], [], ['/a.png']]);
  });

  it.each([
    ['is lost', 0],
    ['is lost before the row is there', 300],
  ])('keeps the file of its row when the answer to the commit %s', async (_name, later) => {
    const t = await tenant();
    site = { '/a.png': photo() };
    const source = await website(t, [logo(at('/a.png'))]);
    let landed: Promise<unknown> = Promise.resolve();
    instead.commit = (change) => {
      if (change.action !== 'knowledge.pictures.store') return undefined;
      instead.commit = null;
      return new Promise((_resolve, reject) => {
        const lost = () => reject(new Error('connection lost'));
        landed = commitChange(t.db, {
          ...change,
          apply: async (tx) => {
            const result = await change.apply(tx);
            if (later > 0) {
              lost();
              await wait(later);
            }
            return result;
          },
        }).then(lost);
      });
    };
    await expect(runKnowledgePictures(jobContext(t, source))).rejects.toThrow('connection lost');
    await landed;
    const stored = await imagesOf(t);
    expect(stored).toHaveLength(1);
    expect(objectsOf(t)).toEqual([stored[0]?.id]);
    // The next run finds it stored and sets the logo.
    await load(t, source);
    expect(asked).toEqual(['/a.png']);
    expect((await logoOf(t))?.value).toBe(stored[0]?.id);
  });

  it('a busy picture maker is asked again after 60 s, three times', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const source = await website(t, [candidate(at('/a.png'))]);
    instead.safePicture = async () => ({ error: 'picture_busy' });
    const runs = await load(t, source);
    expect(runs.map(({ result }) => result)).toEqual([
      ...Array(3).fill({ again: { afterSeconds: 60 } }),
      undefined,
    ]);
    expect(asked).toEqual(['/a.png', '/a.png', '/a.png']);
    expect(await statesOf(t)).toEqual({ '/a.png': [['new', null]] });
    const other = await tenant();
    instead.safePicture = null;
    const fine = await website(other, [candidate(at('/a.png'), { busy: 2 })]);
    await load(other, fine);
    expect(await statesOf(other)).toEqual({ '/a.png': [['stored', null]] });
  });

  it('a server without the files of the picture maker ends the job, no picture is blamed', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1) };
    const source = await website(t, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    instead.safePicture = async () => ({ error: 'picture_unavailable' });
    expect(await load(t, source)).toHaveLength(1);
    expect(asked).toEqual(['/a.png']);
    expect(Object.values(await statesOf(t))).toEqual(Array(2).fill([['new', null]]));
    expect((await auditOf(t, 'knowledge.pictures.stop')).map(({ detail }) => detail)).toEqual([
      { code: 'picture_unavailable' },
    ]);
  });
});

/** What the tenant stores by the daily count of the usage sweep. */
const storedBytes = async (t: KnowledgeTenant) =>
  (await measureTenantUsage(t.tenantId, { seatsOf: async () => 0 })).storageBytes;
const sizeOf = (row: ImageRow | undefined) => bytesOf(row as ImageRow).byteLength;

/** The files the changes since `from` asked the clearing job to remove, one entry an event. */
const clearsOf = async (t: KnowledgeTenant) =>
  (
    await asMigrator<{ payload: { fileIds: string[] } }>(
      t,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.knowledge.pictures.clear' order by id`,
    )
  ).map(({ payload }) => payload.fileIds);
/** Runs the clearing job for every event that is written so far. */
async function clear(t: KnowledgeTenant) {
  for (const fileIds of await clearsOf(t)) {
    const ctx = jobContext(t, newId());
    const event = { ...(ctx.event as NonNullable<JobContext['event']>), payload: { fileIds } };
    expect(await clearPictures({ ...ctx, job: 'knowledge.pictures.clear', event })).toBe(undefined);
  }
}
/** Each picture's file row: its state and size. */
const filesOf = (t: KnowledgeTenant) =>
  rows<{ id: string; kind: string; name: string; status: string; size: number; gone: boolean }>(
    t,
    `select id::text, kind, name, status, size::int, deleted_at is not null as gone
       from tenant.file_objects where tenant_id = $1::uuid order by created_at, id`,
  );
/** Reads a page anew: it names these pictures, those it named before keep what became of them. */
const readAgain = (t: KnowledgeTenant, source: string, pictures: readonly PictureCandidate[]) =>
  inChange(t.db, async (tx) => {
    const [page] = await tx.query<{ pictures: PictureCandidate[] }>(
      `select pictures from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid and url = $3`,
      [tx.tenantId, source, SITE_URL],
    );
    const known = new Map(page?.pictures.map((one) => [one.src, one]));
    await tx.query(
      `update tenant.knowledge_crawl_pages set pictures = $4::jsonb
        where tenant_id = $1::uuid and source_id = $2::uuid and url = $3`,
      [
        tx.tenantId,
        source,
        SITE_URL,
        JSON.stringify(pictures.map((one) => known.get(one.src) ?? one)),
      ],
    );
  });

describe('the file of a picture', () => {
  it('has one row that counts as stored bytes, also when the picture comes twice or fails', async () => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(), '/c.png': photo(1), '/d.png': photo(2) };
    expect(await storedBytes(t)).toBe(0);
    const source = await website(t, [candidate(at('/a.png'))]);
    await load(t, source);
    const [first] = await imagesOf(t);
    const [file] = await filesOf(t);
    expect(file).toEqual({
      id: first?.id,
      kind: 'knowledge_image',
      name: 'picture.webp',
      status: 'clean',
      size: sizeOf(first),
      gone: false,
    });
    const one = await storedBytes(t);
    expect(one).toBe(sizeOf(first));
    // The same bytes at another address, and a picture whose change fails: nothing is added.
    await readAgain(t, source, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    await load(t, source);
    expect([await storedBytes(t), (await filesOf(t)).length]).toEqual([one, 1]);
    instead.commit = (change) =>
      change.action === 'knowledge.pictures.store' ? Promise.reject(new Error('no')) : undefined;
    await readAgain(t, source, [candidate(at('/a.png')), candidate(at('/c.png'))]);
    await expect(runKnowledgePictures(jobContext(t, source))).rejects.toThrow('no');
    instead.commit = null;
    expect([await storedBytes(t), objectsOf(t)]).toEqual([one, [first?.id]]);
    await load(t, source);
    const [, second] = await imagesOf(t);
    expect(await storedBytes(t)).toBe(one + sizeOf(second));
    // Hidden it still counts; removed it goes once the job has run.
    const [a, c] = (await listPictures(t.db)) as [ListedPicture, ListedPicture];
    await hidePicture(t.db, t.actor(), { id: a.id, expectedVersion: 1, hidden: true });
    expect(await storedBytes(t)).toBe(one + sizeOf(second));
    const size = sizeOf(second);
    await removePicture(t.db, t.actor(), { id: c.id, expectedVersion: 1 });
    expect(await storedBytes(t)).toBe(one + size);
    await clear(t);
    expect(await storedBytes(t)).toBe(one);
    expect(objectsOf(t)).toEqual([a.id]);
  });

  it.each([
    ['nothing more', 1],
    ['less than the next picture', 200],
  ])('is not made for a tenant with room for %s: the run says so and ends', async (_name, room) => {
    const t = await tenant();
    site = { '/a.png': photo(), '/b.png': photo(1), '/c.png': photo(2) };
    const source = await website(t, [candidate(at('/a.png'))]);
    await load(t, source);
    const used = await storedBytes(t);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set limits = limits || $2::jsonb where tenant_id = $1`,
        [
          t.tenantId,
          JSON.stringify({ 'storage.bytes': used + room - 1, [FAIR_USE.limitsEnforce.key]: 1 }),
        ],
      ),
    );
    await readAgain(t, source, [candidate(at('/a.png')), candidate(at('/b.png'))]);
    asked = [];
    expect(await load(t, source)).toHaveLength(1);
    // Without any room the site is not even asked.
    expect(asked).toEqual(room === 1 ? [] : ['/b.png']);
    expect(await imagesOf(t)).toHaveLength(1);
    expect(objectsOf(t)).toHaveLength(1);
    expect(await storedBytes(t)).toBe(used);
    expect((await auditOf(t, 'knowledge.pictures.stop')).map(({ detail }) => detail)).toEqual([
      { code: 'storage_full' },
    ]);
    expect(await outcomeOf(t, ['/b.png'])).toEqual(['new']);
  });
});

describe('the room for stored bytes', () => {
  /** What the tenant may store, in a workspace whose limits refuse. */
  const allow = (t: KnowledgeTenant, bytes: number) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set limits = limits || $2::jsonb where tenant_id = $1`,
        [t.tenantId, JSON.stringify({ 'storage.bytes': bytes, [FAIR_USE.limitsEnforce.key]: 1 })],
      ),
    );

  it('is for a picture of exactly what is left, not for one byte more, and 0 is none', async () => {
    site = { '/a.png': photo() };
    const free = await tenant();
    await load(free, await website(free, [candidate(at('/a.png'))]));
    const size = await storedBytes(free);
    expect(size).toBeGreaterThan(1);
    for (const [bytes, stored, requests] of [
      [size, 1, ['/a.png']],
      [size - 1, 0, ['/a.png']],
      [0, 0, []],
    ] as const) {
      const t = await tenant();
      await allow(t, bytes);
      const source = await website(t, [candidate(at('/a.png'))]);
      asked = [];
      await load(t, source);
      expect([(await imagesOf(t)).length, asked], `${bytes} of ${size}`).toEqual([
        stored,
        requests,
      ]);
      expect([await storedBytes(t), objectsOf(t).length]).toEqual([stored * size, stored]);
      expect((await auditOf(t, 'knowledge.pictures.stop')).length).toBe(1 - stored);
    }
  });
});

describe('what a person hid or removed', () => {
  const paths = ['/shown.png', '/hidden.png', '/removed.png'];

  /** A read website with one picture shown, one hidden and one removed by a person. */
  async function threeStates() {
    const t = await tenant();
    paths.forEach((path, i) => {
      site[path] = photo(i);
      // The same bytes at another address, for a later reading.
      site[`/other${path}`] = photo(i);
    });
    const all = paths.map((path) => candidate(at(path), { alt: `Bild ${path}` }));
    const source = await website(t, all);
    await load(t, source);
    const [shown, hidden, removed] = (await imagesOf(t)) as [ImageRow, ImageRow, ImageRow];
    await hidePicture(t.db, t.actor(), { id: hidden.id, expectedVersion: 1, hidden: true });
    await removePicture(t.db, t.actor(), { id: removed.id, expectedVersion: 1 });
    await clear(t);
    return { t, source, all, shown, hidden, removed };
  }
  const stateOf = async (t: KnowledgeTenant) => {
    const files = new Map((await filesOf(t)).map((file) => [file.id, file.gone]));
    return (await imagesOf(t)).map((i) => [i.sha256, i.hidden, files.get(i.id), i.alt, i.page_url]);
  };
  const others = paths.map((path) => candidate(at(`/other${path}`), { alt: 'Ny' }));

  it('stays so when the website is read again, also with the same bytes at another address', async () => {
    const { t, source, all, shown, hidden, removed } = await threeStates();
    const before = [
      [shown.sha256, false, false, 'Bild /shown.png', SITE_URL],
      [hidden.sha256, true, false, 'Bild /hidden.png', SITE_URL],
      [removed.sha256, true, true, null, null],
    ];
    expect(await stateOf(t)).toEqual(before);
    expect(objectsOf(t).sort()).toEqual([shown.id, hidden.id].sort());
    asked = [];
    await load(t, source);
    expect(asked).toEqual([]);
    await readAgain(t, source, [...all, ...others]);
    await load(t, source);
    expect(asked).toEqual(others.map(({ src }) => new URL(src).pathname));
    expect(await stateOf(t)).toEqual(before);
    expect(objectsOf(t).sort()).toEqual([shown.id, hidden.id].sort());
    expect((await readKnowledge(t.db, websiteReader, { images: true })).images).toHaveLength(1);
  });

  it.each([
    ['the same website', (all: PictureCandidate[]) => all],
    ['another one with the same bytes', () => others],
  ])('stays gone when the website is removed and %s is added', async (_name, next) => {
    const { t, source, all, shown, hidden, removed } = await threeStates();
    await removeSource(t.db, t.actor(), { id: source, expectedVersion: 1 });
    expect((await auditOf(t, 'knowledge.source.remove')).at(-1)?.detail).toEqual({
      archivedItems: 0,
      version: 1,
      clearedPictures: 1,
      removedPictures: 1,
    });
    await clear(t);
    // The shown one is cleared away; of those a person hid or removed only the hash stays.
    const gone = [
      [hidden.sha256, true, true, null, null],
      [removed.sha256, true, true, null, null],
    ];
    expect(await stateOf(t)).toEqual(gone);
    expect([objectsOf(t), await storedBytes(t)]).toEqual([[], 0]);
    await load(t, await website(t, next(all)));
    const after = await imagesOf(t);
    expect(after.filter((i) => !i.hidden).map((i) => i.sha256)).toEqual([shown.sha256]);
    expect(after.some((i) => i.id === shown.id)).toBe(false);
    expect(after).toHaveLength(3);
    expect(objectsOf(t)).toEqual(after.filter((i) => !i.hidden).map((i) => i.id));
  });

  it('removing the website keeps the logo a person chose; removing a public page changes nothing', async () => {
    const t = await tenant();
    site = { '/logo.png': photo(), '/a.png': photo(1) };
    const source = await website(t, [logo(at('/logo.png')), candidate(at('/a.png'))]);
    await load(t, source);
    const [mark, a] = (await imagesOf(t)) as [ImageRow, ImageRow];
    const other = await website(t, [], { kind: 'public_page' });
    await removeSource(t.db, t.actor(), { id: other, expectedVersion: 1, kind: 'public_page' });
    expect((await imagesOf(t)).map((i) => i.hidden)).toEqual([false, false]);
    expect(await clearsOf(t)).toEqual([]);
    await saveProfile(t.db, t.actor(), { logoId: { value: a.id, from: 'person' } });
    await removeSource(t.db, t.actor(), { id: source, expectedVersion: 1 });
    expect(await clearsOf(t)).toEqual([[mark.id]]);
    await clear(t);
    expect((await imagesOf(t)).map((i) => [i.id, i.hidden])).toEqual([[a.id, false]]);
    expect(objectsOf(t)).toEqual([a.id]);
    const { profile } = await readKnowledge(t.db, websiteReader, { profile: true });
    expect(profile?.logoId?.value).toBe(a.id);
  });

  it('a website read again right after it was removed gets its pictures, before the old files are gone', async () => {
    const t = await tenant();
    site = { '/logo.png': photo() };
    const pictures = [logo(at('/logo.png'))];
    const source = await website(t, pictures);
    await load(t, source);
    const [old] = (await imagesOf(t)) as [ImageRow];
    await removeSource(t.db, t.actor(), { id: source, expectedVersion: 1 });
    // The profile still names it, and no reader gets it.
    const given = () => readKnowledge(t.db, websiteReader, { profile: true, images: true });
    expect((await logoOf(t))?.value).toBe(old.id);
    expect(await given()).toMatchObject({ images: [] });
    expect((await given()).profile).not.toHaveProperty('logoId');
    await load(t, await website(t, pictures));
    const [now] = (await imagesOf(t)).filter((i) => !i.hidden);
    expect(now?.id).not.toBe(old.id);
    expect(now?.sha256).toBe(old.sha256);
    expect((await given()).profile?.logoId?.value).toBe(now?.id);
    await clear(t);
    expect((await imagesOf(t)).map((i) => i.id)).toEqual([now?.id]);
    expect(objectsOf(t)).toEqual([now?.id]);
  });
});

describe('the logo a person hid or removed', () => {
  it.each(['hide', 'remove'])(
    'gives its place to the best one that is shown (%s)',
    async (action) => {
      const t = await tenant();
      site = { '/a.png': photo(1), '/b.png': photo(2) };
      const source = await website(t, [logo(at('/a.png')), logo(at('/b.png'))]);
      await load(t, source);
      const [a, b] = (await imagesOf(t)) as [ImageRow, ImageRow];
      expect((await logoOf(t))?.value).toBe(a.id);
      const given = async () =>
        (await readKnowledge(t.db, websiteReader, { profile: true })).profile;
      if (action === 'hide') {
        await hidePicture(t.db, t.actor(), { id: a.id, expectedVersion: 1, hidden: true });
      } else await removePicture(t.db, t.actor(), { id: a.id, expectedVersion: 1 });
      // Until the next run readers get none.
      expect(await given()).not.toHaveProperty('logoId');
      await load(t, source);
      expect((await given())?.logoId?.value).toBe(b.id);
      // With none left the profile has none.
      await hidePicture(t.db, t.actor(), { id: b.id, expectedVersion: 1, hidden: true });
      await load(t, source);
      expect(await given()).not.toHaveProperty('logoId');
    },
  );

  it('stays none when a person had chosen it', async () => {
    const t = await tenant();
    site = { '/a.png': photo(1), '/b.png': photo(2) };
    const source = await website(t, [logo(at('/a.png')), logo(at('/b.png'))]);
    await load(t, source);
    const [a] = (await imagesOf(t)) as [ImageRow];
    await saveProfile(t.db, t.actor(), { logoId: { value: a.id, from: 'person' } });
    await hidePicture(t.db, t.actor(), { id: a.id, expectedVersion: 1, hidden: true });
    await load(t, source);
    expect(await logoOf(t)).toMatchObject({ value: a.id, from: 'person' });
    const { profile } = await readKnowledge(t.db, websiteReader, { profile: true });
    expect(profile).not.toHaveProperty('logoId');
  });
});

describe('room for a new picture', () => {
  /** A read website with every place taken: its logo and 59 photos, and a new photo on a page. */
  async function full() {
    const t = await tenant();
    site = { '/logo.png': photo(), '/new.png': photo(1), '/new2.png': photo(2) };
    const source = await website(t, [logo(at('/logo.png'))]);
    await load(t, source);
    await addImages(t, source, MAX_WEBSITE_PICTURES - 1);
    await addPages(t, source, [{ url: at('/ny'), pictures: [candidate(at('/new.png'))] }]);
    asked = [];
    return { t, source, before: await imagesOf(t) };
  }
  /** The page that named these pictures names them no longer. */
  const drop = (t: KnowledgeTenant, ids: readonly string[]) =>
    inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_crawl_pages
            set pictures = (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(pictures) e
                             where not coalesce(e->>'image' = any($2::text[]), false))
          where tenant_id = $1::uuid`,
        [tx.tenantId, [...ids]],
      ),
    );
  const setAt = (t: KnowledgeTenant, id: string, created: string) =>
    inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_images set created_at = $3::timestamptz
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, created],
      ),
    );
  const shownOf = async (t: KnowledgeTenant) =>
    (await imagesOf(t)).filter((i) => !i.hidden).map((i) => i.id);
  const newOnes = (all: readonly string[], before: readonly ImageRow[]) =>
    all.filter((id) => !before.some((row) => row.id === id));

  it('comes from the one that the site dropped, and from no other', async () => {
    const { t, source, before } = await full();
    const dropped = before[30]?.id as string;
    await drop(t, [dropped]);
    await load(t, source);
    expect(asked).toEqual(['/new.png']);
    const after = await shownOf(t);
    expect(after).toHaveLength(MAX_WEBSITE_PICTURES);
    expect(before.filter((row) => !after.includes(row.id)).map((row) => row.id)).toEqual([dropped]);
    expect(newOnes(after, before)).toHaveLength(1);
    expect((await auditOf(t, 'knowledge.pictures.store')).at(-1)?.detail).toMatchObject({
      image: newOnes(after, before)[0],
      cleared: dropped,
      added: true,
    });
    expect(await clearsOf(t)).toEqual([[dropped]]);
    await clear(t);
    expect((await imagesOf(t)).map((i) => i.id)).not.toContain(dropped);
    // A further one finds nothing dropped any more.
    await addPages(t, source, [{ url: at('/ny2'), pictures: [candidate(at('/new2.png'))] }]);
    asked = [];
    await load(t, source);
    expect(asked).toEqual([]);
    expect(await shownOf(t)).toEqual(after);
  });

  it('is not made while the site shows them all: nothing is asked for', async () => {
    const { t, source, before } = await full();
    await load(t, source);
    expect(asked).toEqual([]);
    expect(await imagesOf(t)).toEqual(before);
    expect(await outcomeOf(t, ['/new.png'])).toEqual(['new']);
  });

  it('is not made for a page that only failed, nor before the reading is whole', async () => {
    const { t, source, before } = await full();
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_crawl_pages set state = 'failed'
          where tenant_id = $1::uuid and url like '%/known-%'`,
        [tx.tenantId],
      ),
    );
    await load(t, source);
    expect([asked, await imagesOf(t)]).toEqual([[], before]);
    await drop(t, [before[5]?.id as string]);
    for (const status of ['queued', 'crawling', 'failed']) {
      await inChange(t.db, (tx) =>
        tx.query(`update tenant.knowledge_sources set status = $2 where tenant_id = $1::uuid`, [
          tx.tenantId,
          status,
        ]),
      );
      await load(t, source);
      expect([status, asked, await imagesOf(t)]).toEqual([status, [], before]);
    }
  });

  it('a reading that begins while the picture is on its way takes none of the old ones', async () => {
    const { t, source, before } = await full();
    await drop(t, [before[5]?.id as string]);
    const { safePicture } = await vi.importActual<typeof Safe>('../../src/images/safe.ts');
    instead.safePicture = async (bytes, options) => {
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.knowledge_sources set status = 'queued' where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
      return safePicture(bytes, options);
    };
    await load(t, source);
    expect(asked).toEqual(['/new.png']);
    expect(await imagesOf(t)).toEqual(before);
    expect(objectsOf(t)).toHaveLength(1);
  });

  it('photos go before logos, the longest there first; never the profile logo or a file', async () => {
    const { t, source, before } = await full();
    const [mark, ...photos] = before.map((row) => row.id) as [string, ...string[]];
    const [oldest, old, late, second, uploaded] = photos as [
      string,
      string,
      string,
      string,
      string,
    ];
    await setAt(t, oldest, '2020-01-01');
    await setAt(t, old, '2021-01-01');
    await setAt(t, second, '2019-01-01');
    await setAt(t, uploaded, '2018-01-01');
    await setAt(t, mark, '2017-01-01');
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_images
            set role = case when id = $2::uuid then 'logo' else role end,
                source = case when id = $3::uuid then 'file' else source end
          where tenant_id = $1::uuid`,
        [tx.tenantId, second, uploaded],
      ),
    );
    // Everything is dropped; the uploaded one leaves a place of its own.
    await drop(t, [mark, oldest, old, late, second, uploaded]);
    const next = Array.from({ length: 6 }, (_, i) => `/n${i}.png`);
    next.forEach((path, i) => {
      site[path] = photo(20 + i);
    });
    await addPages(t, source, [{ url: at('/n'), pictures: next.map((p) => candidate(at(p))) }]);
    await load(t, source);
    const cleared = (await auditOf(t, 'knowledge.pictures.store')).flatMap(({ detail }) =>
      detail.cleared === undefined ? [] : [detail.cleared],
    );
    // `late` and the rest of them have the same time as the others of `addImages`.
    expect(cleared).toEqual([oldest, old, late, second]);
    expect(await shownOf(t)).toEqual(expect.arrayContaining([mark, uploaded]));
    expect((await imagesOf(t)).filter((i) => !i.hidden && i.source === 'website')).toHaveLength(59);
  });

  it('a new logo takes the 60th place first, and a dropped one only when that is taken', async () => {
    const { t, source, before } = await full();
    const dropped = before[7]?.id as string;
    await hidePicture(t.db, t.actor(), {
      id: before[8]?.id as string,
      expectedVersion: 1,
      hidden: true,
    });
    await drop(t, [dropped, before[8]?.id as string]);
    site['/logo2.png'] = photo(5);
    site['/logo3.png'] = photo(6);
    await readAgain(t, source, [
      logo(at('/logo2.png')),
      logo(at('/logo3.png')),
      logo(at('/logo.png')),
    ]);
    await load(t, source);
    // The first logo has the free place; the second one that of the dropped photo; the new photo none.
    expect(asked).toEqual(['/logo2.png', '/logo3.png']);
    expect(await clearsOf(t)).toEqual([[dropped]]);
    expect(await shownOf(t)).toHaveLength(MAX_WEBSITE_PICTURES);
  });

  it('never more than 60 beside a person who shows a hidden one again', async () => {
    for (let round = 0; round < 3; round += 1) {
      const { t, source, before } = await full();
      const [hidden, dropped] = [before[8]?.id as string, before[9]?.id as string];
      await hidePicture(t.db, t.actor(), { id: hidden, expectedVersion: 1, hidden: true });
      await drop(t, [dropped]);
      const show = () =>
        hidePicture(t.db, t.actor(), { id: hidden, expectedVersion: 2, hidden: false });
      instead.afterWrite = () => {
        instead.afterWrite = null;
        shown = show().then(
          () => 'shown',
          (error: { issues?: unknown }) => error.issues,
        );
      };
      let shown: Promise<unknown> = Promise.resolve('never asked');
      await load(t, source);
      const became = await shown;
      const all = await shownOf(t);
      expect(all.length).toBeLessThanOrEqual(MAX_WEBSITE_PICTURES);
      expect(all.length).toBe(MAX_WEBSITE_PICTURES);
      // The place is one: whoever came first has it, and the other had the dropped one's or none.
      expect(['shown', [{ path: 'hidden', code: 'knowledge_picture_limit' }]]).toContainEqual(
        became,
      );
      expect(newOnes(all, before)).toHaveLength(1);
      expect(all.includes(hidden)).toBe(became === 'shown');
    }
  });
});

it.each([
  [1365, 20],
  // A little longer: without room kept free all 20 would be taken, and then not fit.
  [1385, 19],
])(
  'a page of addresses of %i characters has room for what becomes of its %i pictures',
  async (length, count) => {
    const t = await tenant();
    const body = Array.from(
      { length: 20 },
      (_, i) =>
        `<img src="/${String(i).padStart(2, '0')}${'p'.repeat(length)}.jpg" alt="${'å'.repeat(40)}">`,
    ).join('');
    const { pictures } = onPageRead(
      { url: SITE_URL, address: SITE_URL, html: body, structured: [], contacts: [], styles: [] },
      'website',
    );
    expect(pictures).toHaveLength(count);
    const source = await website(t, pictures);
    instead.safePicture = async () => {
      const bytes = new Uint8Array(Buffer.from(newId()));
      return { sha256: '', width: 400, height: 400, files: [{ width: 400, bytes }] };
    };
    for (const { src } of pictures) site[new URL(src).pathname] = { body: 'x' };
    await load(t, source);
    const [row] = await rows<{ size: number }>(
      t,
      `select octet_length(pictures::text) as size from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid`,
    );
    expect(await imagesOf(t)).toHaveLength(count);
    expect(Number(row?.size)).toBeGreaterThan(count === 20 ? 31_500 : 30_000);
    expect(Number(row?.size)).toBeLessThanOrEqual(32_768);
  },
);

// The isolation entries of the knowledge jobs (packages/server/test/isolation-jobs/README.md;
// design part 37 section 5; autobuild/SPEC.md Q37.9).
//
// `knowledge.crawl` runs on its queued topic `job.knowledge.crawl`, which names only a source id.
// It reads the source of that id in the run's tenant only (`ctx.db`), so A's event naming an id
// of A that is no source ends without a write, and the same event naming B's record id (with B's
// tenant id beside it) or C's tenant id finds nothing in A: nothing of B or C is read, requested
// or changed. With no source there is no call through the gate, and the job writes only tenant
// rows of A, so it has no `produced`.
//
// `knowledge.extract` takes `knowledge.page.changed`, whose payload names a source, a page and
// the page's text. A and B each hold a source and a page the events name (B's written before B's
// rows are read). A's event is the control: the job must ask the model about A's page and store
// its answer in the same run. The same event naming B's source and page (alone and with B's
// tenant id beside them, carrying B's mark in its text) and C's tenant id finds no source in A:
// no model call, no write. `produced` is what the model was asked and the usage written; it must
// hold nothing of B or C.
//
// `knowledge.pictures` runs on its queued topic `job.knowledge.pictures`, which names only a source
// id. A and B each hold a confirmed website whose page names a picture, both served by one local
// server. A's event is the control: its picture must be asked for and stored in A. The same event
// naming B's source (alone and with B's tenant id beside it) and C's tenant id finds no source in A.
// `produced` is what was asked for, with the rows of A and the names of all stored files.
//
// `knowledge.pictures.clear` (TWS11S06b) runs on `job.knowledge.pictures.clear { fileIds }` and once a
// day without an event. A and B each hold a picture a person removed and one that was cleared away,
// files and bytes still there. A's event is the control: both files must be gone in A. The same event
// naming B's files (alone and with B's tenant id beside them) and C's tenant id finds nothing in A, and
// B's bytes stay.
//
// `knowledge.refresh` (TWS11S09) runs every hour without an event and looks at the sources of the run's
// tenant only. A and B each hold a confirmed page whose reading is due. A's run is the control: its page
// must be asked for, once, and read by the job that follows. An event naming B's page and tenant changes
// nothing of that: `produced` is what was asked for at the server behind both hosts.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { extractHooks } from '../../src/knowledge/extract.ts';
import { pngOfRaster, quarters } from '../images/files.ts';
import type { JobCaseEvent, JobInputs } from './types.ts';

const CRAWL_TOPIC = 'job.knowledge.crawl';
const CHANGED_TOPIC = 'knowledge.page.changed';
const PICTURES_TOPIC = 'job.knowledge.pictures';
const CLEAR_TOPIC = 'job.knowledge.pictures.clear';
const REFRESH_TOPIC = 'job.knowledge.refresh';

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** One tenant's source and page as the crawl leaves them, and the event it wrote for the page. */
interface SeededPage {
  sourceId: string;
  host: string;
  url: string;
  urlHash: string;
  text: string;
  contentHash: string;
}

function pageFor(mark: string): SeededPage {
  const host = `${mark}.example.com`;
  const url = `https://${host}/services`;
  const text = `${mark} roofing repairs and replaces roofs in Lakewood. All replacements carry a 10-year workmanship warranty.`;
  return {
    sourceId: newId(),
    host,
    url,
    urlHash: sha256(url),
    text,
    contentHash: sha256(['Services', '', text].join('\n')),
  };
}

/** Writes a tenant's source and page row as the migrator (no audit row, no event). */
async function seed(tenantId: string, page: SeededPage): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
       values ($1::uuid, $2::uuid, $3, $4, 'ready') on conflict do nothing`,
      [tenantId, page.sourceId, `https://${page.host}/`, page.host],
    );
    await c.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
         fetched_at, content_hash)
       values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5) on conflict do nothing`,
      [tenantId, page.sourceId, page.urlHash, page.url, page.contentHash],
    );
    await c.query('commit');
  });
}

function changedEvent(page: SeededPage, extra: Record<string, string> = {}): JobCaseEvent {
  return {
    topic: CHANGED_TOPIC,
    payload: {
      sourceId: page.sourceId,
      urlHash: page.urlHash,
      contentHash: page.contentHash,
      url: page.url,
      title: 'Services',
      description: null,
      text: page.text,
      ...extra,
    },
  };
}

/** The pages of the extraction case, made in `setup`. */
let pages: { a: SeededPage; b: SeededPage } | null = null;
const asked: AskModelInput[] = [];
const usage: unknown[] = [];

const seeded = () => {
  if (pages === null) throw new Error('knowledge.extract: setup did not run');
  return pages;
};

/** The website of the pictures case, made in `setup`. */
let site: { server: TestServer; objects: string; filesDir: string | undefined } | null = null;
let shown: { a: SeededPage; b: SeededPage } | null = null;

/** Writes a tenant's confirmed website with a page that names one picture, as the migrator. */
async function seedPicture(tenantId: string, page: SeededPage): Promise<void> {
  await seed(tenantId, page);
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `update tenant.knowledge_sources set confirmed_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenantId, page.sourceId],
    );
    await c.query(
      `update tenant.knowledge_crawl_pages set pictures = $3::jsonb
        where tenant_id = $1::uuid and source_id = $2::uuid`,
      [
        tenantId,
        page.sourceId,
        JSON.stringify([
          {
            src: `https://${page.host}/roof.png`,
            alt: page.host,
            role: 'logo',
            state: 'new',
            code: null,
          },
        ]),
      ],
    );
    await c.query('commit');
  });
}

/** The public pages of the refresh case, made in `setup`; one server stands behind both hosts. */
let due: { a: SeededPage; b: SeededPage; server: TestServer } | null = null;

/** Writes a tenant's confirmed public page that was read 40 days ago, as the migrator. */
async function seedDue(tenantId: string, page: SeededPage): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.knowledge_sources
         (tenant_id, id, kind, url, host, status, confirmed_at, last_crawl_at)
       values ($1::uuid, $2::uuid, 'public_page', $3, $4, 'ready', now(), now() - interval '40 days')`,
      [tenantId, page.sourceId, page.url, page.host],
    );
    await c.query('commit');
  });
}

/** The pictures of the clearing case, made in `setup`: one removed, one cleared away. */
let leftOver: { a: [string, string]; b: [string, string] } | null = null;

const stored = async (tenantId: string, fileId: string): Promise<boolean> => {
  const stat = await objectStore()?.stat({ tenantId, fileId });
  return stat !== null && stat !== undefined;
};

/** Writes a tenant's two pictures that are gone, with their file rows and bytes. */
async function seedLeftOver(tenantId: string, ids: readonly [string, string]): Promise<void> {
  for (const fileId of ids) {
    await objectStore()?.write({
      tenantId,
      fileId,
      contentType: 'image/webp',
      bytes: new Uint8Array(Buffer.from(`picture ${fileId}`)),
    });
  }
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    for (const [i, id] of ids.entries()) {
      await c.query(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
         values ($1::uuid, $2::uuid, 'knowledge_image', 'picture.webp', 'image/webp', 44, 'clean')`,
        [tenantId, id],
      );
      await c.query(
        `insert into tenant.knowledge_images
           (tenant_id, id, source, object_key, sha256, width, height, role, hidden, version)
         values ($1::uuid, $2::uuid, 'file', $3, $4, 1, 1, 'photo', true, 2)`,
        [tenantId, id, i === 0 ? 'removed' : 'cleared', sha256(id)],
      );
    }
    await c.query('commit');
  });
}

export const jobs: JobInputs = {
  'knowledge.crawl': {
    events: ({ a, b, c }) => [
      { topic: CRAWL_TOPIC, payload: { sourceId: a.recordId } },
      { topic: CRAWL_TOPIC, payload: { sourceId: b.recordId } },
      { topic: CRAWL_TOPIC, payload: { sourceId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: CRAWL_TOPIC, payload: { sourceId: c.tenantId } },
    ],
  },
  'knowledge.extract': {
    setup: async ({ a, b }) => {
      pages = { a: pageFor(a.subdomain), b: pageFor(b.subdomain) };
      asked.splice(0);
      usage.splice(0);
      await seed(b.tenantId, pages.b);
      extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
        asked.push(input);
        return {
          text: '',
          toolCalls: [
            {
              id: 'call-1',
              name: 'record_facts',
              input: {
                facts: [
                  {
                    category: 'warranties',
                    title: 'Workmanship warranty',
                    content: 'Replacements carry a 10-year workmanship warranty.',
                    quote: 'All replacements carry a 10-year workmanship warranty.',
                  },
                ],
              },
            },
          ],
          tokens: 10,
        };
      };
      extractHooks.usage = async (batch) => {
        usage.push(batch);
      };
    },
    prepare: async ({ a }) => {
      await seed(a.tenantId, seeded().a);
    },
    events: ({ b, c }) => {
      const { a: pageA, b: pageB } = seeded();
      return [
        changedEvent(pageA),
        changedEvent(pageB),
        changedEvent(pageB, { tenantId: b.tenantId }),
        changedEvent({ ...pageB, sourceId: c.tenantId }, { tenantId: c.tenantId }),
      ];
    },
    produced: async ({ a }) => {
      extractHooks.ask = null;
      extractHooks.usage = null;
      const { a: pageA } = seeded();
      // The control: A's page was asked about once, and its fact stored in A.
      if (asked.length !== 1) {
        throw new Error(`knowledge.extract: ${asked.length} model calls, expected A's one`);
      }
      const stored = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        const rows = await c.query(
          `select count(*)::int as n from tenant.knowledge_items
            where source_id = $1::uuid and origin = 'website'`,
          [pageA.sourceId],
        );
        await c.query('commit');
        return Number(rows[0]?.n ?? 0);
      });
      if (stored !== 1) throw new Error(`knowledge.extract: ${stored} facts stored for A's page`);
      return { asked: asked.map((input) => input.messages), usage };
    },
  },
  'knowledge.pictures': {
    setup: async ({ a, b }) => {
      // Hosts of their own: the tenants have the websites of the case above already.
      shown = { a: pageFor(`p.${a.subdomain}`), b: pageFor(`p.${b.subdomain}`) };
      const picture = pngOfRaster(quarters(64, 48));
      const server = await startTestServer((req) =>
        req.path === '/robots.txt' ? { status: 404 } : { status: 200, body: picture },
      );
      const objects = mkdtempSync(join(tmpdir(), 'k1-knowledge-pictures-'));
      site = { server, objects, filesDir: process.env.FILES_DIR };
      process.env.FILES_DIR = objects;
      const hosts = [shown.a.host, shown.b.host];
      const local = { address: '127.0.0.1', port: server.port };
      setEgressForTests(
        createTestEgress({
          resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
          allowAddresses: ['127.0.0.1'],
          connect: Object.fromEntries(hosts.map((host) => [host, local])),
        }),
      );
      await seedPicture(b.tenantId, shown.b);
    },
    prepare: async ({ a }) => {
      if (shown !== null) await seedPicture(a.tenantId, shown.a);
    },
    events: ({ b, c }) => {
      if (shown === null) throw new Error('knowledge.pictures: setup did not run');
      return [
        { topic: PICTURES_TOPIC, payload: { sourceId: shown.a.sourceId } },
        { topic: PICTURES_TOPIC, payload: { sourceId: shown.b.sourceId } },
        { topic: PICTURES_TOPIC, payload: { sourceId: shown.b.sourceId, tenantId: b.tenantId } },
        { topic: PICTURES_TOPIC, payload: { sourceId: c.tenantId } },
      ];
    },
    // A run that is slow to begin leaves the rest to the next one.
    outcomes: ['done', 'again'],
    produced: async ({ a }) => {
      if (site === null) throw new Error('knowledge.pictures: setup did not run');
      const { server, objects, filesDir } = site;
      site = null;
      setEgressForTests(null);
      if (filesDir === undefined) delete process.env.FILES_DIR;
      else process.env.FILES_DIR = filesDir;
      const requests = server.requests.map((req) => `${req.headers.host}${req.path}`);
      await server.close();
      const files = readdirSync(objects, { recursive: true }).map(String);
      rmSync(objects, { recursive: true, force: true });
      const rows = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        const images = await c.query(
          `select id::text, page_url, object_key, alt from tenant.knowledge_images
            where tenant_id = $1::uuid and source = 'website'`,
          [a.tenantId],
        );
        await c.query('commit');
        return images;
      });
      // The control: A's picture was asked for once and stored in A.
      const asks = requests.filter((one) => one.endsWith('/roof.png'));
      if (asks.length !== 1 || rows.length !== 1) {
        throw new Error(`knowledge.pictures: ${asks.length} requests, ${rows.length} rows for A`);
      }
      return { requests, files, rows };
    },
  },
  'knowledge.refresh': {
    setup: async ({ a, b }) => {
      const server = await startTestServer((req) =>
        req.path === '/robots.txt'
          ? { status: 404 }
          : { status: 200, headers: { 'content-type': 'text/html' }, body: '<p>A page.</p>' },
      );
      due = { a: pageFor(`r.${a.subdomain}`), b: pageFor(`r.${b.subdomain}`), server };
      const hosts = [due.a.host, due.b.host];
      const local = { address: '127.0.0.1', port: server.port };
      setEgressForTests(
        createTestEgress({
          resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
          allowAddresses: ['127.0.0.1'],
          connect: Object.fromEntries(hosts.map((host) => [host, local])),
        }),
      );
      await seedDue(b.tenantId, due.b);
    },
    prepare: async ({ a }) => {
      if (due !== null) await seedDue(a.tenantId, due.a);
    },
    events: ({ b, c }) => {
      if (due === null) throw new Error('knowledge.refresh: setup did not run');
      return [
        { topic: REFRESH_TOPIC, payload: { sourceId: due.b.sourceId, tenantId: b.tenantId } },
        { topic: REFRESH_TOPIC, payload: { tenantId: c.tenantId } },
        { topic: REFRESH_TOPIC, payload: {} },
      ];
    },
    produced: async ({ a }) => {
      if (due === null) throw new Error('knowledge.refresh: setup did not run');
      const { server, a: own } = due;
      due = null;
      setEgressForTests(null);
      const requests = server.requests.map((req) => `${req.headers.host}${req.path}`);
      await server.close();
      const asked = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        const events = await c.query(
          `select payload from tenant.outbox
            where tenant_id = $1::uuid and topic = $2 and payload->>'sourceId' = $3`,
          [a.tenantId, CRAWL_TOPIC, own.sourceId],
        );
        await c.query('commit');
        return events.length;
      });
      // The control: A's page was asked for once.
      if (asked !== 1) throw new Error(`knowledge.refresh: A's page asked for ${asked} times`);
      return { requests };
    },
  },
  'knowledge.pictures.clear': {
    setup: async ({ b }) => {
      leftOver = { a: [newId(), newId()], b: [newId(), newId()] };
      await seedLeftOver(b.tenantId, leftOver.b);
    },
    prepare: async ({ a }) => {
      if (leftOver !== null) await seedLeftOver(a.tenantId, leftOver.a);
    },
    events: ({ b, c }) => {
      if (leftOver === null) throw new Error('knowledge.pictures.clear: setup did not run');
      return [
        { topic: CLEAR_TOPIC, payload: { fileIds: leftOver.b } },
        { topic: CLEAR_TOPIC, payload: { fileIds: leftOver.b, tenantId: b.tenantId } },
        { topic: CLEAR_TOPIC, payload: { fileIds: [c.tenantId], tenantId: c.tenantId } },
        { topic: CLEAR_TOPIC, payload: { fileIds: leftOver.a } },
      ];
    },
    produced: async ({ a, b }) => {
      if (leftOver === null) throw new Error('knowledge.pictures.clear: setup did not run');
      const rows = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        const left = await c.query(
          `select f.id::text, f.deleted_at is not null as gone, i.object_key
             from tenant.file_objects f
             left join tenant.knowledge_images i on i.tenant_id = f.tenant_id and i.id = f.id
            where f.tenant_id = $1::uuid and f.id = any($2::uuid[])`,
          [a.tenantId, leftOver?.a],
        );
        await c.query('commit');
        return left;
      });
      // The control: both files of A are gone, and so is the row that was cleared away.
      const kept = await Promise.all(leftOver.a.map((id) => stored(a.tenantId, id)));
      const states = rows.map((row) => row.object_key).sort();
      if (
        rows.some((row) => row.gone !== true) ||
        kept.includes(true) ||
        JSON.stringify(states) !== JSON.stringify([null, 'removed'].sort())
      ) {
        throw new Error(
          `knowledge.pictures.clear left A's files: ${JSON.stringify({ rows, kept })}`,
        );
      }
      for (const id of leftOver.b) {
        if (!(await stored(b.tenantId, id))) {
          throw new Error("knowledge.pictures.clear of A removed B's bytes");
        }
      }
      return { rows };
    },
  },
};

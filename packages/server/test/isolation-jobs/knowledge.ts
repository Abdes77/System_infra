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
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { extractHooks } from '../../src/knowledge/extract.ts';
import type { JobCaseEvent, JobInputs } from './types.ts';

const CRAWL_TOPIC = 'job.knowledge.crawl';
const CHANGED_TOPIC = 'knowledge.page.changed';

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
};

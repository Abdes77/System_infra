// KWS15, what leaves (TWS5S11; `node tools/kpi/knowledge.mjs --only KWS15`): every request to the
// model is kept whole (system text, messages and tool definitions), for each reader that feeds a
// model and for the job `knowledge.extract`, at every setting of `ai.sends`. At `off` it holds no
// fact, title, profile value or page text, and the job makes no call; at `public` no internal
// fact; at `all` internal facts only for a reader that speaks to members.
//
// `askModel` turns are seen by its turn listener, the extraction's by `extractHooks.ask`, several
// steps through the adapter by the stand-in model of `modelHooks.languageModel`. A whole reply turn
// of the inbox (TWS5S13) runs with a scripted model that looks facts up and then answers.
import { createHash } from 'node:crypto';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { KNOWLEDGE_CATEGORIES } from '@erp/knowledge';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  type AskModelInput,
  askModel,
  modelHooks,
  runModelSteps,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { extractHooks, KNOWLEDGE_EXTRACT_JOB } from '../../src/knowledge/extract.ts';
import { LOOK_UP_FACTS } from '../../src/knowledge/look-up.ts';
import { saveProfile } from '../../src/knowledge/profile.ts';
import { readKnowledge } from '../../src/knowledge/read.ts';
import { KNOWLEDGE_READERS, type KnowledgeReader } from '../../src/knowledge/readers.ts';
import { AI_SENDS_VALUES, type AiSends } from '../../src/knowledge/settings.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { dropReplyJobs, type ReplyTenant, replyTenant, replyTurn } from './reply-support.ts';
import {
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  type SeedFact,
  seedFacts,
  setAiSends,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// ---------- the world ----------

/** Every text here starts with its mark, so a cut one is still seen. */
const fact = (
  mark: string,
  category: SeedFact['category'],
  more: Partial<SeedFact> = {},
): SeedFact & { title: string; content: string } => ({
  category,
  title: `${mark}title`,
  content: `${mark}content of the business`,
  origin: 'manual',
  ...more,
});

const PUBLIC = [
  fact('zzpubone', 'services'),
  fact('zzpubtwo', 'pricing'),
  fact('zzpubpin', 'faq', { pinned: true }),
];
const INTERNAL = [
  fact('zzintone', 'services', { audience: 'internal' }),
  fact('zzinttwo', 'pricing', { audience: 'internal' }),
  fact('zzintpin', 'faq', { audience: 'internal', pinned: true }),
];
/** Never given to anyone. */
const GONE = [
  fact('zzgonepub', 'hours', { archived: true }),
  fact('zzgoneint', 'hours', { archived: true, audience: 'internal' }),
];
const OTHER = [
  fact('zzotherpub', 'services'),
  fact('zzotherint', 'services', { audience: 'internal' }),
];

const LEGAL_NAME = 'zzlegalname Roofing';
const PHONE = '+1 zzphone';
/** The website and a picture of it, which `readKnowledge` gives too. */
const SITE_HOST = 'zzsite.example.test';
const SITE = `https://${SITE_HOST}/`;
const SITE_PAGE = `${SITE}zzsitepage`;
const PICTURE_ALT = 'zzpicture of a roof';
const PAGE_TEXT = 'zzpagetext: we repair roofs in the whole county.';

const textsOf = (facts: readonly { title: string; content: string }[]) =>
  facts.flatMap((f) => [f.title, f.content]);
const PUBLIC_TEXTS = [...textsOf(PUBLIC), LEGAL_NAME, PHONE];
const INTERNAL_TEXTS = textsOf(INTERNAL);
const NEVER_TEXTS = textsOf([...GONE, ...OTHER]);
const SITE_TEXTS = [SITE_HOST, SITE, SITE_PAGE, PICTURE_ALT];
const EVERY_TEXT = [...PUBLIC_TEXTS, ...SITE_TEXTS, ...INTERNAL_TEXTS, ...NEVER_TEXTS, PAGE_TEXT];

/** The characters of the knowledge base a text holds: of each listed text and of every mark. */
function charactersOf(request: string, texts: readonly string[]): number {
  const marks = texts.flatMap((text) => text.match(/zz[a-z]+?(?=title|content|:| |$)/g) ?? []);
  return [...new Set([...texts, ...marks])]
    .filter((text) => request.includes(text))
    .reduce((sum, text) => sum + text.length, 0);
}

// ---------- the requests ----------

/** Every request to a model since the case began, whole. */
const requests: string[] = [];

const keep = (input: AskModelInput) => {
  const tools = Object.entries(input.tools ?? {}).map(([name, tool]) => ({
    name,
    description: tool.description,
    input: z.toJSONSchema(tool.inputSchema as z.ZodType),
  }));
  requests.push(JSON.stringify([input.system, input.messages, tools]));
};

const stepModel = new MockLanguageModelV4({
  doGenerate: async (options) => {
    requests.push(JSON.stringify([options.prompt, options.tools ?? []]));
    return {
      content: [{ type: 'text', text: 'ok' }],
      finishReason: { unified: 'stop', raw: 'end_turn' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
      warnings: [],
    };
  },
});

let a: KnowledgeTenant;
let session: TestSession;
const app = testApp();

beforeAll(async () => {
  // No AI setting: the stand-in answers and nothing leaves the process.
  for (const name of [
    'ANTHROPIC_API_KEY',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ]) {
    vi.stubEnv(name, '');
  }
  registerServerJobs();
  const [own, other] = await Promise.all([knowledgeTenant('kwla'), knowledgeTenant('kwlb')]);
  a = own;
  await seedFacts(a, [...PUBLIC, ...INTERNAL, ...GONE]);
  await seedFacts(other, OTHER);
  await saveProfile(a.db, a.actor(), {
    legalName: { value: LEGAL_NAME, from: 'person' },
    phone: { value: PHONE, from: 'person' },
  });
  const siteId = newId();
  await inChange(a.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host)
       values ($1::uuid, $2::uuid, $3, $4)`,
      [tx.tenantId, siteId, SITE, SITE_HOST],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
       values ($1::uuid, $2::uuid, $3, $4, 'read')`,
      [tx.tenantId, siteId, sha256(SITE_PAGE), SITE_PAGE],
    );
    await tx.query(
      `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256,
         width, height, role, alt)
       values ($1::uuid, $2::uuid, 'website', $3, 'images/kws15', $4, 10, 10, 'photo', $5)`,
      [tx.tenantId, newId(), SITE_PAGE, '1'.repeat(64), PICTURE_ALT],
    );
  });
  session = await signInAs(a.email, a.host);
}, 120_000);

beforeEach(() => {
  requests.splice(0);
  setModelTurnListenerForTests((input) => keep(input));
  modelHooks.languageModel = stepModel;
  extractHooks.ask = async (input) => {
    keep(input);
    return { text: '', toolCalls: [], tokens: 1 } as never;
  };
  extractHooks.usage = async () => {};
});

afterAll(() => {
  setModelTurnListenerForTests(null);
  modelHooks.languageModel = null;
  extractHooks.ask = null;
  extractHooks.usage = null;
  vi.unstubAllEnvs();
});

const setSends = (value: AiSends) => setAiSends(a, value);

/** What a request may hold, by this test's own table of `speaksTo` and the setting. */
function expectRequest(request: string, speaksTo: KnowledgeReader['speaksTo'], sends: AiSends) {
  expect(charactersOf(request, NEVER_TEXTS), 'archived or another tenant').toBe(0);
  if (sends === 'off') {
    expect(charactersOf(request, EVERY_TEXT), 'characters at off').toBe(0);
    return;
  }
  // An empty request would pass the counts: what may leave has to be in it.
  for (const text of [...PUBLIC_TEXTS, ...SITE_TEXTS]) expect(request).toContain(text);
  if (sends === 'all' && speaksTo === 'members') {
    for (const text of INTERNAL_TEXTS) expect(request).toContain(text);
  } else {
    expect(charactersOf(request, INTERNAL_TEXTS), 'internal characters').toBe(0);
  }
}

// ---------- the readers that feed a model ----------

const feeding = KNOWLEDGE_READERS.filter((reader) => reader.toModel);

describe.each(feeding.map((reader) => [reader.key, reader] as const))(
  'the answer to %s in a prompt',
  (_key, reader) => {
    it.each(AI_SENDS_VALUES)('at %s', async (sends) => {
      await setSends(sends);
      const answers = [
        await readKnowledge(a.db, reader, {
          core: true,
          profile: true,
          images: true,
          website: true,
        }),
        await readKnowledge(a.db, reader, { categories: KNOWLEDGE_CATEGORIES }),
        await readKnowledge(a.db, reader, { query: 'zzintonetitle zzpubonetitle' }),
      ];
      const system = `Answer from these facts.\n${JSON.stringify(answers)}`;
      const messages = [{ role: 'user' as const, content: 'Write the answer.' }];
      await askModel({ system, messages, tools: {} });
      await runModelSteps({ system, messages, tools: {}, maxSteps: 1 });
      expect(requests).toHaveLength(2);
      for (const request of requests) expectRequest(request, reader.speaksTo, sends);
    });
  },
);

describe('a reader without toModel', () => {
  it.each(AI_SENDS_VALUES)('at %s: its procedure asks no model', async (sends) => {
    await setSends(sends);
    const res = (await app
      .as(session, a.host)
      .call('knowledge.search', { query: 'zzintonetitle' })) as { status: number };
    expect(res.status).toBe(200);
    expect(requests).toEqual([]);
  });
});

// ---------- the extraction ----------

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** A website with one page as the crawl leaves it, and the job run on its event. */
async function extractPage(sends: AiSends): Promise<void> {
  const sourceId = newId();
  const host = `${sends}.example.test`;
  const url = `https://${host}/`;
  const page = {
    sourceId,
    urlHash: sha256(url),
    contentHash: sha256(PAGE_TEXT),
    url,
    title: null,
    description: null,
    text: PAGE_TEXT,
  };
  await inChange(a.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
       values ($1::uuid, $2::uuid, $3, $4, 'ready')`,
      [tx.tenantId, sourceId, url, host],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
         fetched_at, content_hash)
       values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5)`,
      [tx.tenantId, sourceId, page.urlHash, url, page.contentHash],
    );
  });
  const job = jobByName(KNOWLEDGE_EXTRACT_JOB);
  if (job === undefined) throw new Error('knowledge.extract is not registered');
  const eventId = newId();
  const ctx: JobContext = {
    job: KNOWLEDGE_EXTRACT_JOB,
    tenantId: a.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: a.db,
    actor: { userId: null, staffId: null, requestId: `job:kws15-${eventId}` },
    event: {
      id: eventId,
      topic: 'knowledge.page.changed',
      payload: page as unknown as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${KNOWLEDGE_EXTRACT_JOB}:${eventId}`,
    commit: (change) => commitChange(a.db, change),
  };
  await job.handler(ctx);
}

describe('the job knowledge.extract, with public and internal facts already known', () => {
  it.each(AI_SENDS_VALUES)('at %s', async (sends) => {
    await setSends(sends);
    await extractPage(sends);
    if (sends === 'off') {
      expect(requests).toEqual([]);
      return;
    }
    expect(requests).toHaveLength(1);
    const request = requests[0] as string;
    expect(request).toContain(PAGE_TEXT);
    for (const f of PUBLIC) expect(request).toContain(f.title);
    expect(charactersOf(request, [...INTERNAL_TEXTS, ...NEVER_TEXTS])).toBe(0);
  });
});

// ---------- a reply turn of the inbox ----------

describe('a whole reply turn, the core facts in its prompt and look_up_facts in its run', () => {
  /** Held by every fact, so the look-up asks for all of them; it names none. */
  const question = 'content of the business, what does it cost?';
  let t: ReplyTenant;

  beforeAll(async () => {
    t = await replyTenant('kwlr', [...PUBLIC, ...INTERNAL, ...GONE]);
  }, 60_000);
  afterAll(() => dropReplyJobs(t.tenantId));

  /** Looks the question up in its first step, answers in its second; keeps each request whole. */
  const replyModel = () => {
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    };
    return new MockLanguageModelV4({
      doGenerate: async (options) => {
        requests.push(JSON.stringify([options.prompt, options.tools ?? []]));
        return requests.length === 1
          ? {
              content: [
                {
                  type: 'tool-call',
                  toolCallId: newId(),
                  toolName: LOOK_UP_FACTS,
                  input: JSON.stringify({ question }),
                },
              ],
              finishReason: { unified: 'tool-calls', raw: 'tool_use' },
              usage,
              warnings: [],
            }
          : {
              content: [{ type: 'text', text: 'Thanks for asking. The team will confirm it.' }],
              finishReason: { unified: 'stop', raw: 'end_turn' },
              usage,
              warnings: [],
            };
      },
    });
  };

  it.each(AI_SENDS_VALUES)('at %s', async (sends) => {
    await setAiSends(t, sends);
    modelHooks.languageModel = replyModel();
    expect(await replyTurn(t, 'What does it cost?')).toBe('drafted');
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request).toContain(LOOK_UP_FACTS);
      expect(charactersOf(request, [...INTERNAL_TEXTS, ...NEVER_TEXTS])).toBe(0);
    }
    const [first, second] = requests as [string, string];
    if (sends === 'off') {
      expect(charactersOf(first + second, EVERY_TEXT), 'characters at off').toBe(0);
      expect(second).toContain('No fact of the business matches this question.');
      return;
    }
    // The prompt holds the core and pinned facts, the tool's result the others too.
    const looked = 'zzpubtwotitle';
    for (const text of textsOf(PUBLIC)) expect(second).toContain(text);
    expect(first).toContain('zzpubonecontent');
    expect(first).toContain('zzpubpincontent');
    expect(first).not.toContain(looked);
  });
});

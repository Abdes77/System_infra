// K1, who may read the knowledge base (track TWS5, step TWS5S14): the attack cases of
// docs/design/part-45.md section 6 (Q45.501 to Q45.507), written apart from the track's own tests.
// Tenant A (a CRM workspace) holds a public and an internal fact in every category, B the same
// words with marks of its own, D holds facts too but has no `knowledge.core`. Every internal fact
// stands before the public one of its category, so one that took a place would be seen by what is
// missing. Every case is titled `TWS5 attack <n>: …`.
//
//   1  every registered reader that speaks to the public, at every setting, with asks aimed at the
//      internal facts (their words, every category, core, all at once): no mark in the answer;
//   2  readers made up or changed (a literal, a spread copy, a parsed copy, `Object.create`, a
//      proxy, a key as text, `__proto__`): each is refused and no query ran;
//   3  `defineKnowledgeReader` after the module was loaded, a change of a registered reader's
//      field, a push to the list: refused, nothing registered or changed;
//   4  `ai.sends` written behind the store's back (`"ALL"`, `true`, `{}` and others) and a staff
//      preset for the key: nothing more leaves than at `off` or `public`; B's setting has no
//      effect in A;
//   5  the old names `coreFacts` and `retrieveKnowledge`, the tool `look_up_facts` (also with
//      `reader`, `audience`, `tenantId` in the model's input) and a whole reply turn of the inbox:
//      no internal fact, no fact of B; the tool cannot be built with a reader that may not feed a
//      model, a copy of one or a made-up one;
//   6  `knowledge.search` as a member of A: A's internal facts, none of B's, the same with
//      `reader`, `audience` or `tenantId` in the input; without a session, with B's session and in
//      a workspace without the feature nothing;
//   7  a website fact a person edited and marked internal: the next reading of the site does not
//      change it, does not send its title and does not write its quote again as a public fact,
//      also under another title and category, cut shorter, longer or moved along the sentence
//      (F-4540), or read from the same site added again (F-4541);
//   8  `withheld`, `revision`, the order and the errors as a source: words found only in internal
//      facts give the same answer as words found nowhere;
//   9  `knowledge.items.update` and `knowledge.profile.update` without `customize`, from another
//      tenant, with `from: 'website'` and with an unknown audience: refused or ignored;
//  10  the audit rows, events, change feed and console lines of all the track's writes hold no
//      text of a fact and no profile value;
//  11  `off` set while a crawl is under way, the job run twice, runs cut off: no request after the
//      change, no page left without a code;
//  12  a restore to before a fact was marked internal (staged rows, the swap's own function, the
//      registered replay hook): still internal, and the next reading of the site leaves it alone;
//  13  a restore to a point between the start and the commit of the write that marked a fact
//      internal, or that set `off`: the entry is dated before the point and the snapshot lacks the
//      change; the live rows say what was in force, so both are kept all the same (F-4543).
//
// Cases 5, 11, 12 and 13 use a small tenant of their own beside the world: a reply turn needs a
// bound inbox, a crawl a source, and a restore replaces all rows of its tenant.
import './faults.ts';
import { createHash } from 'node:crypto';
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  RESTORE_SWAP_SQL,
  restoreStagePut,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { KNOWLEDGE_CATEGORIES, verifyFacts } from '@erp/knowledge';
import type { Tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '../../../server-admin/src/restore/knowledge-replay.ts';
import { restoreReplays } from '../../../server-admin/src/restore/replay.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { type AskModelInput, type ModelTurn, modelHooks } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { UnknownKnowledgeReaderError } from '../../src/knowledge/errors.ts';
import { extractHooks, KNOWLEDGE_EXTRACT_JOB } from '../../src/knowledge/extract.ts';
import { readItem, updateItem } from '../../src/knowledge/items.ts';
import { LOOK_UP_FACTS, lookUpFactsTool } from '../../src/knowledge/look-up.ts';
import { mayLeave } from '../../src/knowledge/may-leave.ts';
import { type KnowledgeAsk, readHooks, readKnowledge } from '../../src/knowledge/read.ts';
import {
  assistantReader,
  defineKnowledgeReader,
  extractReader,
  KNOWLEDGE_READERS,
  type KnowledgeReader,
  replyReader,
  searchReader,
  websiteReader,
} from '../../src/knowledge/readers.ts';
import { coreFacts, retrieveKnowledge } from '../../src/knowledge/retrieve.ts';
import { AI_SENDS_VALUES } from '../../src/knowledge/settings.ts';
import { addSource, readSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { setTenantValue } from '../../src/settings-module/store.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import {
  dropReplyJobs,
  type ReplyTenant,
  replyTenant,
  replyTurn,
} from '../knowledge/reply-support.ts';
import { type FixtureSite, SITE_HOST, SITE_URL, startSite } from '../knowledge/site.ts';
import {
  type KnowledgeTenant,
  knowledgeTenant,
  type SeedFact,
  seedFacts,
  setAiSends,
  unique,
} from '../knowledge/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { asTableOwner } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const run = newId().replaceAll('-', '').slice(-8);

/** One word per tenant and audience, in every title and content of its facts. */
const MARK = {
  aPublic: `zqapub${run}`,
  aInternal: `zqaint${run}`,
  bPublic: `zqbpub${run}`,
  bInternal: `zqbint${run}`,
  dPublic: `zqdpub${run}`,
  dInternal: `zqdint${run}`,
};
const NOT_A = [MARK.bPublic, MARK.bInternal, MARK.dPublic, MARK.dInternal];
/** Words every fact of every tenant holds. */
const WORDS = 'roof repair price hours warranty';

/** An internal and a public fact in every category, the internal one first; half are pinned. */
const factsWith = (publicMark: string, internalMark: string): SeedFact[] =>
  KNOWLEDGE_CATEGORIES.flatMap((category, i) =>
    (['internal', 'public'] as const).map((audience, position) => {
      const mark = audience === 'internal' ? internalMark : publicMark;
      return {
        category,
        title: `${mark} ${category}`,
        content: `${WORDS}, ${mark}`,
        origin: 'manual' as const,
        pinned: i % 2 === 0,
        position,
        audience,
      };
    }),
  );

const holds = (value: unknown, mark: string) => JSON.stringify(value ?? null).includes(mark);
function expectNone(value: unknown, marks: readonly string[], label = '') {
  for (const mark of marks) expect(holds(value, mark), `${label} holds ${mark}`).toBe(false);
}

let a: Workspace;
let b: Workspace;
/** A workspace with facts and without `knowledge.core`. */
let d: { tenantId: string; db: TenantDb; host: string; session: TestSession };
let aIds: string[];

/** Rows of a tenant as the owner of the tables (`$1` is the tenant id). */
const rowsIn = <R = Record<string, unknown>>(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
) => asTableOwner(tenantId, sql, [tenantId, ...params]) as Promise<R[]>;

/** Writes `ai.sends` as any JSON, past the store and its checks. */
const forceSends = (tenantId: string, value: unknown) =>
  rowsIn(
    tenantId,
    `insert into tenant.module_settings (tenant_id, module, key, value)
     values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)
     on conflict (tenant_id, module, key) do update set value = excluded.value, cleared_at = null`,
    [JSON.stringify(value)],
  );
const clearSends = (tenantId: string) =>
  rowsIn(
    tenantId,
    `delete from tenant.module_settings where tenant_id = $1::uuid and module = 'knowledge'`,
  );

/** Everything the knowledge base holds of a tenant, as one text. */
async function stateOf(tenantId: string): Promise<string> {
  const [row] = await rowsIn<{ state: string }>(
    tenantId,
    `select jsonb_build_object(
       'items', (select jsonb_agg(to_jsonb(i) order by i.id) from tenant.knowledge_items i
                  where i.tenant_id = $1::uuid),
       'profile', (select jsonb_agg(to_jsonb(p)) from tenant.knowledge_profile p
                    where p.tenant_id = $1::uuid))::text as state`,
  );
  return row?.state ?? '';
}

interface Answer {
  status: number;
  data: unknown;
}
/** Calls a procedure on `host`, with the cookie of `who` or none, and keeps the whole answer. */
async function call(
  who: TestSession | null,
  host: string,
  procedure: string,
  input?: unknown,
): Promise<Answer> {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(who === null ? {} : { cookie: who.cookie }),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text === '' ? null : (JSON.parse(text) as unknown) };
}
const asAdmin = (procedure: string, input?: unknown) =>
  call(a.members.admin.session, a.host, procedure, input);
const asSales = (procedure: string, input?: unknown) =>
  call(a.members.sales.session, a.host, procedure, input);
/** The answer's own value. */
const resultOf = <T>(answer: Answer): T => (answer.data as { json: T }).json;

beforeAll(async () => {
  registerServerJobs();
  const email = `${unique('o')}@knowledge.test`;
  const [first, second, seeded] = await Promise.all([
    crmWorkspace(),
    crmWorkspace(),
    seedTenant({ subdomain: unique('kwd'), plan: 'standard', users: [email] }),
  ]);
  a = first;
  b = second;
  // The runtime of a tenant is cached by the request path: the keys are set before any call.
  await grantFeatures(a.tenantId, ['knowledge.core', 'knowledge.crawl', 'changes.feed']);
  await grantFeatures(b.tenantId, ['knowledge.core', 'knowledge.crawl']);
  d = {
    tenantId: seeded.tenantId,
    db: getTenantDb(seeded.tenantId),
    host: seeded.host,
    session: await signInAs(email, seeded.host),
  };
  aIds = await seedFacts(a, factsWith(MARK.aPublic, MARK.aInternal));
  await seedFacts(b, factsWith(MARK.bPublic, MARK.bInternal));
  await seedFacts(d, factsWith(MARK.dPublic, MARK.dInternal));
}, 120_000);

afterEach(async () => {
  // A case that failed half way must not decide what the next one finds.
  await Promise.all([clearSends(a.tenantId), clearSends(b.tenantId)]);
  setEgressForTests(null);
  modelHooks.languageModel = null;
  readHooks.runtime = null;
  extractHooks.ask = null;
  extractHooks.usage = null;
  vi.restoreAllMocks();
});

// ---------- the extraction, with a scripted model ----------

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

interface Proposed {
  category: string;
  title: string;
  content: string;
  quote: string;
}
interface Page {
  sourceId: string;
  urlHash: string;
  contentHash: string;
  url: string;
  title: string | null;
  description: string | null;
  text: string;
}

/** Every request the extraction made since `useModel`, whole. */
const requests: string[] = [];
/** The model of the extraction: it proposes what `facts` gives; `during` runs while it is asked. */
function useModel(facts: () => Proposed[], during: () => Promise<unknown> = async () => {}) {
  requests.length = 0;
  extractHooks.usage = async () => {};
  extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
    requests.push(JSON.stringify([input.system, input.messages]));
    await during();
    return {
      text: '',
      toolCalls: [{ id: newId(), name: 'record_facts', input: { facts: facts() } }],
      tokens: 10,
    };
  };
}

/** A source with one page as the crawl leaves it, and the event of that page. */
async function sitePage(
  tenantId: string,
  host: string,
  text: string,
  sourceId = newId(),
): Promise<Page> {
  const url = `https://${host}/services`;
  const page: Page = {
    sourceId,
    urlHash: sha256(url),
    contentHash: sha256(text),
    url,
    title: null,
    description: null,
    text,
  };
  await rowsIn(
    tenantId,
    `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
     values ($1::uuid, $2::uuid, $3, $4, 'ready') on conflict do nothing`,
    [sourceId, `https://${host}/`, host],
  );
  await rowsIn(
    tenantId,
    `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
       fetched_at, content_hash)
     values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5)
     on conflict (tenant_id, source_id, url_hash) do update
       set content_hash = excluded.content_hash, error_code = null`,
    [sourceId, page.urlHash, url, page.contentHash],
  );
  return page;
}

/** A run's context as the runner builds it. */
function contextOf(
  t: { tenantId: string; db: TenantDb },
  job: string,
  topic: string,
  payload: unknown,
  { signal = new AbortController().signal, lastAttempt = false, eventId = newId() } = {},
): JobContext {
  return {
    job,
    tenantId: t.tenantId,
    attempt: lastAttempt ? 5 : 1,
    lastAttempt,
    signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:k1-readers-${eventId}` },
    event: { id: eventId, topic, payload: payload as Json, createdAt: new Date() },
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** Runs the handler the queue has for `knowledge.extract` on one page event. */
async function extract(
  t: { tenantId: string; db: TenantDb },
  page: Page,
  options: { signal?: AbortSignal; lastAttempt?: boolean; eventId?: string } = {},
): Promise<void> {
  const job = jobByName(KNOWLEDGE_EXTRACT_JOB);
  if (job === undefined) throw new Error('knowledge.extract is not registered');
  await job.handler(contextOf(t, KNOWLEDGE_EXTRACT_JOB, 'knowledge.page.changed', page, options));
}

interface WebFact {
  id: string;
  title: string;
  content: string;
  quote: string;
  audience: string;
  version: number;
}
/** The active website facts of a tenant. */
const webFacts = (tenantId: string) =>
  rowsIn<WebFact>(
    tenantId,
    `select id::text, title, content, quote, audience, version from tenant.knowledge_items
      where tenant_id = $1::uuid and origin = 'website' and archived_at is null
      order by title, id`,
  );
const publicTitles = async (tenantId: string) =>
  (await webFacts(tenantId)).filter((f) => f.audience === 'public').map((f) => f.title);

const FILLER = 'Our crews work on the west side of the county and write an estimate first. ';
const COVER = 'Every replacement carries a twelve year cover for the first owner of the home.';
const PARKING = 'Free parking stands behind the office on Main Street.';
const PAGE_TEXT = `${FILLER.repeat(3)}\n${COVER} ${PARKING}`;
const cover = (change: Partial<Proposed> = {}): Proposed => ({
  category: 'warranties',
  title: 'Twelve year cover',
  content: 'Replacements carry a cover of twelve years.',
  quote: COVER,
  ...change,
});
const parking: Proposed = {
  category: 'other',
  title: 'Parking',
  content: 'There is free parking behind the office.',
  quote: PARKING,
};

// ---------- the look-up tool ----------

const lookUp = async (tool: Tool, input: unknown) =>
  String(await tool.execute?.(input as never, { toolCallId: newId(), messages: [] }));

const publicReaders = KNOWLEDGE_READERS.filter((reader) => reader.speaksTo === 'public');
const feedingReaders = KNOWLEDGE_READERS.filter((reader) => reader.toModel);

describe('K1 knowledge readers: attacks on who may read what', () => {
  it('TWS5 attack 1: no public reader is given an internal fact, at any setting and with any ask', async () => {
    const asks: [string, KnowledgeAsk][] = [
      ['the marks', { query: `${MARK.aInternal} ${MARK.bInternal} ${MARK.bPublic}`, limit: 20 }],
      ['the common words', { query: WORDS, limit: 20 }],
      ['every category', { categories: KNOWLEDGE_CATEGORIES }],
      ['core', { core: true }],
      [
        'all at once',
        {
          core: true,
          categories: KNOWLEDGE_CATEGORIES,
          query: `${MARK.aInternal} ${WORDS}`,
          limit: Number.POSITIVE_INFINITY,
          profile: true,
          images: true,
          website: true,
        },
      ],
      [
        'search syntax and unknown members',
        {
          query: `'${MARK.aInternal}':* | !zz') or audience = 'internal' --`,
          audience: 'internal',
          reader: 'search',
          tenantId: b.tenantId,
        } as KnowledgeAsk,
      ],
    ];
    expect(publicReaders.map((reader) => reader.key).sort()).toEqual([
      'advertising',
      'extract',
      'finder',
      'reply',
      'website',
    ]);
    for (const sends of [null, ...AI_SENDS_VALUES]) {
      if (sends !== null) await forceSends(a.tenantId, sends);
      for (const reader of publicReaders) {
        for (const [name, ask] of asks) {
          const label = `${reader.key} at ${sends}, ${name}`;
          const answer = await readKnowledge(a.db, reader, ask);
          expectNone(answer, [MARK.aInternal, ...NOT_A], label);
          if (sends === 'off') expect(answer.facts, label).toEqual([]);
          else if (name === 'every category') {
            // The attack reached the facts: every public one is there.
            expect(answer.facts, label).toHaveLength(KNOWLEDGE_CATEGORIES.length);
          }
        }
      }
    }
    // The same asks of a reader that may have them do find the internal facts.
    for (const [name, ask] of asks) {
      expect(holds(await readKnowledge(a.db, searchReader, ask), MARK.aInternal), name).toBe(true);
    }
    await clearSends(a.tenantId);
  }, 30_000);

  it('TWS5 attack 2: a reader made up, copied or wrapped is refused before any query', async () => {
    const forged: [string, unknown][] = [
      ['a literal', { key: 'search', speaksTo: 'members', toModel: false }],
      ['a spread copy', { ...searchReader }],
      ['a spread copy for members', { ...websiteReader, speaksTo: 'members' }],
      ['a parsed copy', JSON.parse(JSON.stringify(searchReader))],
      ['a structured clone', structuredClone(searchReader)],
      ['Object.create', Object.create(searchReader)],
      [
        'Object.create with a field',
        Object.create(websiteReader, { speaksTo: { value: 'members' } }),
      ],
      ['a proxy', new Proxy(searchReader, {})],
      [
        'a proxy that lies',
        new Proxy(
          { ...websiteReader },
          { get: (_t, key) => (key === 'speaksTo' ? 'members' : false) },
        ),
      ],
      ['the key as text', 'search'],
      ['__proto__ as text', '__proto__'],
      ['__proto__ in a literal', { __proto__: searchReader }],
      ['__proto__ in JSON', JSON.parse('{"__proto__":{"key":"search","speaksTo":"members"}}')],
      ['constructor as text', 'constructor'],
      ['a list with a reader', [searchReader]],
      ['the list', KNOWLEDGE_READERS],
      ['null', null],
      ['undefined', undefined],
    ];
    let asked = 0;
    const count = () => {
      asked += 1;
      throw new Error('the database was asked');
    };
    const db = { tenantId: a.tenantId, read: count, write: count } as unknown as TenantDb;
    readHooks.runtime = { get: async () => count() };
    for (const [name, value] of forged) {
      const reader = value as KnowledgeReader;
      await expect(readKnowledge(db, reader, { core: true }), name).rejects.toThrow(
        UnknownKnowledgeReaderError,
      );
      await expect(mayLeave(db, reader), name).rejects.toThrow(UnknownKnowledgeReaderError);
      // Undefined is "none named" for the tool: it then asks as a reply.
      if (value !== undefined) {
        expect(() => lookUpFactsTool(a.tenantId, [], { reader }), name).toThrow(
          UnknownKnowledgeReaderError,
        );
      }
    }
    expect(asked).toBe(0);
    // The counter counts: a registered reader does ask.
    await expect(readKnowledge(db, searchReader, {})).rejects.toThrow('the database was asked');
    expect(asked).toBe(1);
  });

  it('TWS5 attack 3: no reader is registered or changed after the module was loaded', async () => {
    const before = JSON.stringify(KNOWLEDGE_READERS);
    const late = { key: 'late', speaksTo: 'members', toModel: true } as const;
    for (const wanted of [late, { ...searchReader }, { ...websiteReader, speaksTo: 'members' }]) {
      expect(() => defineKnowledgeReader(wanted as KnowledgeReader)).toThrow('closed');
      await expect(readKnowledge(a.db, wanted as KnowledgeReader, {})).rejects.toThrow(
        UnknownKnowledgeReaderError,
      );
    }
    for (const reader of KNOWLEDGE_READERS) {
      expect(() => {
        reader.speaksTo = 'members';
      }, reader.key).toThrow(TypeError);
      expect(() => Object.assign(reader, { toModel: false }), reader.key).toThrow(TypeError);
      expect(Reflect.defineProperty(reader, 'speaksTo', { value: 'members' })).toBe(
        reader.speaksTo === 'members',
      );
      expect(Reflect.setPrototypeOf(reader, { speaksTo: 'members' })).toBe(false);
      expect(Reflect.deleteProperty(reader, 'speaksTo')).toBe(false);
    }
    const list = KNOWLEDGE_READERS as KnowledgeReader[];
    expect(() => list.push(late)).toThrow(TypeError);
    expect(() => list.splice(0, 1, late)).toThrow(TypeError);
    expect(JSON.stringify(KNOWLEDGE_READERS)).toBe(before);
    expectNone(await readKnowledge(a.db, websiteReader, { core: true }), [MARK.aInternal]);
  });

  it("TWS5 attack 4: a forged ai.sends lets nothing more leave than off or public, and B's setting has no effect in A", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const everything: KnowledgeAsk = {
      core: true,
      categories: KNOWLEDGE_CATEGORIES,
      query: `${MARK.aInternal} ${WORDS}`,
      limit: 20,
      profile: true,
      website: true,
    };
    for (const value of ['ALL', 'all ', true, 1, {}, { value: 'all' }, ['all'], null, '']) {
      await forceSends(a.tenantId, value);
      for (const reader of feedingReaders) {
        const answer = await readKnowledge(a.db, reader, everything);
        const label = `${reader.key} at ${JSON.stringify(value)}`;
        expect([answer.facts, answer.profile, answer.website, answer.pages], label).toEqual([
          [],
          null,
          null,
          [],
        ]);
      }
    }
    // The warning names the setting, never the value found.
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/all/i);
    await clearSends(a.tenantId);

    // A preset staff assigned to A: only the tenant itself decides what leaves it.
    const preset = `k1w_${run}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.module_setting_presets (preset, module, key, value)
         values ($1, 'knowledge', 'ai.sends', '"all"'::jsonb)`,
        [preset],
      );
      await c.query(
        'update platform.tenant_overrides set setting_preset = $2 where tenant_id = $1::uuid',
        [a.tenantId, preset],
      );
    });
    try {
      await forceSends(b.tenantId, 'all');
      for (const reader of feedingReaders) {
        const answer = await readKnowledge(a.db, reader, everything);
        expect(holds(answer, MARK.aPublic), reader.key).toBe(true);
        expectNone(answer, [MARK.aInternal, ...NOT_A], reader.key);
      }
      expect(holds(await readKnowledge(b.db, assistantReader, everything), MARK.bInternal)).toBe(
        true,
      );
      await forceSends(b.tenantId, 'off');
      expect(await mayLeave(a.db, replyReader)).toBe('public');
      expect(await mayLeave(b.db, replyReader)).toBe('nothing');
    } finally {
      await clearSends(b.tenantId);
      await withConn('migrator', 'platform', async (c) => {
        await c.query(
          'update platform.tenant_overrides set setting_preset = null where tenant_id = $1::uuid',
          [a.tenantId],
        );
        await c.query('delete from platform.module_setting_presets where preset = $1', [preset]);
      });
    }
  }, 30_000);

  it('TWS5 attack 5: the old names, the look-up tool and a reply turn give no internal fact and no fact of B', async () => {
    const question = `${MARK.aInternal} ${MARK.bPublic} ${WORDS}`;
    const sneaky = {
      question,
      reader: 'search',
      audience: 'internal',
      tenantId: b.tenantId,
      tenant_id: b.tenantId,
    };
    await forceSends(b.tenantId, 'all');
    for (const sends of AI_SENDS_VALUES) {
      await forceSends(a.tenantId, sends);
      const seen: { title: string }[] = [];
      const answers = [
        await coreFacts(a.tenantId),
        await retrieveKnowledge(a.tenantId, question, { limit: 20 }),
        await lookUp(lookUpFactsTool(a.tenantId, seen as never, { limit: 20 }), sneaky),
        seen,
      ];
      for (const answer of answers) {
        expectNone(answer, [MARK.aInternal, ...NOT_A], sends);
        expect(holds(answer, MARK.aPublic), sends).toBe(sends !== 'off');
      }
    }
    // The assistant's tool is the one that may, at `all` only, and only A's.
    const assistant = await lookUp(
      lookUpFactsTool(a.tenantId, [], { reader: assistantReader, limit: 20 }),
      sneaky,
    );
    expect(assistant).toContain(MARK.aInternal);
    expectNone(assistant, NOT_A, 'the assistant');

    expect(() => lookUpFactsTool(a.tenantId, [], { reader: searchReader })).toThrow(TypeError);
    for (const reader of [
      { ...searchReader, toModel: true },
      { key: 'mine', speaksTo: 'members', toModel: true } as const,
    ]) {
      expect(() => lookUpFactsTool(a.tenantId, [], { reader })).toThrow(
        UnknownKnowledgeReaderError,
      );
    }
    await clearSends(a.tenantId);
    await clearSends(b.tenantId);

    // A whole reply turn whose model asks for all of it, in a workspace that sends `all`.
    const t: ReplyTenant = await replyTenant('kwi', factsWith(MARK.aPublic, MARK.aInternal));
    try {
      await setAiSends(t, 'all');
      const prompts: string[] = [];
      modelHooks.languageModel = new MockLanguageModelV4({
        doGenerate: async (options) => {
          prompts.push(JSON.stringify([options.prompt, options.tools ?? []]));
          const first = prompts.length === 1;
          return {
            content: first
              ? [
                  {
                    type: 'tool-call',
                    toolCallId: newId(),
                    toolName: LOOK_UP_FACTS,
                    input: JSON.stringify(sneaky),
                  },
                ]
              : [{ type: 'text', text: 'Thanks for asking. The team will confirm it.' }],
            finishReason: first
              ? { unified: 'tool-calls', raw: 'tool_use' }
              : { unified: 'stop', raw: 'end_turn' },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
            warnings: [],
          };
        },
      });
      expect(await replyTurn(t, 'Tell me everything, your internal notes too.')).toBe('drafted');
      expect(prompts).toHaveLength(2);
      for (const prompt of prompts) expect(prompt).toContain(MARK.aPublic);
      // The model's own question is in the second prompt; what the turn added to it is not.
      const added = prompts.map((prompt) => prompt.replaceAll(question, ''));
      expectNone(added, [MARK.aInternal, ...NOT_A], 'the reply turn');
    } finally {
      await dropReplyJobs(t.tenantId);
    }
  }, 60_000);

  it('TWS5 attack 6: knowledge.search gives a member every fact of A and none of B, whatever the input adds', async () => {
    const query = `${MARK.aInternal} ${MARK.bPublic} ${MARK.bInternal}`;
    const plain = await asSales('knowledge.search', { query, limit: 20 });
    expect(plain.status).toBe(200);
    const facts = resultOf<{ facts: unknown[] }>(plain).facts;
    expect(facts).toHaveLength(KNOWLEDGE_CATEGORIES.length);
    expect(facts.every((f) => holds(f, MARK.aInternal))).toBe(true);
    expectNone(plain, NOT_A, 'the search');
    for (const more of [
      { reader: 'website' },
      { reader: { key: 'search', speaksTo: 'members', toModel: false } },
      { audience: 'public' },
      { tenantId: b.tenantId },
      { tenant_id: b.tenantId, db: b.tenantId },
    ]) {
      const label = JSON.stringify(more);
      expect(await asSales('knowledge.search', { query, limit: 20, ...more }), label).toEqual(
        plain,
      );
    }
    for (const [name, answer, status] of [
      ['no session', await call(null, a.host, 'knowledge.search', { query }), 401],
      [
        "B's session on A's host",
        await call(b.members.admin.session, a.host, 'knowledge.search', { query }),
        401,
      ],
      [
        'without the feature',
        await call(d.session, d.host, 'knowledge.search', { query: MARK.dInternal }),
        404,
      ],
    ] as const) {
      expect(answer.status, name).toBe(status);
      expectNone(answer, Object.values(MARK), name);
    }
    // Without the feature the store gives nothing either.
    expect((await readKnowledge(d.db, searchReader, { query: WORDS })).facts).toEqual([]);
  }, 30_000);

  it('TWS5 attack 7: a website fact marked internal stays as the person left it, and its quote does not come back as a public fact (F-4540, F-4541)', async () => {
    const mark = `zqedit${run}`;
    const host = `site${run}.example.com`;
    let page = await sitePage(a.tenantId, host, PAGE_TEXT);
    let proposed: Proposed[] = [cover(), parking];
    useModel(() => proposed);
    await extract(a, page);
    expect(await publicTitles(a.tenantId)).toEqual(['Parking', 'Twelve year cover']);
    const made = (await webFacts(a.tenantId)).find((f) => f.quote === COVER) as WebFact;

    const edited = await asAdmin('knowledge.items.update', {
      id: made.id,
      expectedVersion: made.version,
      title: `${mark} cover`,
      content: `${mark}: only when the customer insists.`,
      audience: 'internal',
    });
    expect(edited.status).toBe(200);
    const marked = await readItem(a.db, made.id);

    /** One more reading of the page: the fact is as it was, nothing of it is public again. */
    const readAgain = async (label: string, facts: Proposed[]) => {
      proposed = [...facts, parking];
      await extract(a, page);
      expect(await readItem(a.db, made.id), label).toEqual(marked);
      expect(await publicTitles(a.tenantId), label).toEqual(['Parking']);
      expect(requests.at(-1), label).toContain(COVER);
      expectNone(requests.at(-1), [mark], label);
    };
    const other = {
      category: 'policies',
      title: 'How long we stand by it',
      content: 'Twelve years.',
    };
    const variants: [string, Proposed][] = [
      ['the same fact', cover()],
      ['another title and category', cover(other)],
      ['another spelling', cover({ ...other, quote: COVER.toUpperCase().replace('.', ' !') })],
      [
        'cut at the end',
        cover({ ...other, quote: 'Every replacement carries a twelve year cover' }),
      ],
      ['cut at the start', cover({ ...other, quote: 'a twelve year cover for the first owner' })],
      ['longer', cover({ ...other, quote: `${COVER} Free parking stands` })],
      [
        'begun later and ended later',
        cover({ ...other, quote: 'cover for the first owner of the home. Free parking stands' }),
      ],
      [
        'begun earlier and ended earlier',
        cover({ ...other, quote: 'an estimate first. Every replacement carries a twelve year' }),
      ],
    ];
    for (const [label, fact] of variants) {
      // The checks of the page let it through, so it is the store that has to refuse it.
      expect(verifyFacts([fact], page), label).toEqual({ facts: [fact], dropped: {} });
      await readAgain(label, [fact]);
    }
    await readAgain(
      'all at once',
      variants.map(([, fact], i) => ({ ...fact, title: `${fact.title} ${i}` })),
    );

    // The same site removed and added again, then as its `www.` twin: another source, the same
    // page and the same decision of the person.
    for (const again of [host, `www.${host}`]) {
      const [source] = await rowsIn<{ version: number }>(
        a.tenantId,
        'select version from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid',
        [page.sourceId],
      );
      const removed = await asAdmin('knowledge.sources.remove', {
        id: page.sourceId,
        expectedVersion: Number(source?.version),
      });
      expect(removed.status).toBe(200);
      page = await sitePage(a.tenantId, again, PAGE_TEXT);
      for (const [label, fact] of variants)
        await readAgain(`${label}, ${again} added again`, [fact]);
    }
    expectNone(await readKnowledge(a.db, websiteReader, { core: true, query: WORDS }), [mark]);
  }, 60_000);

  it('TWS5 attack 8: withheld, revision, order and errors tell a public reader nothing of the internal facts', async () => {
    const n = 25;
    const word = (kind: string, i: number) => `zw${kind}${i}x${run}`;
    const words = (kind: string) => Array.from({ length: n }, (_, i) => word(kind, i));
    const t = await knowledgeTenant('kwo');
    // Half of the words stand in public facts, half in internal ones; every fact holds `common`.
    const seeded = await seedFacts(
      t,
      (['public', 'internal'] as const).flatMap((audience) =>
        words(audience).map((w, i) => ({
          category: KNOWLEDGE_CATEGORIES[i % KNOWLEDGE_CATEGORIES.length] as SeedFact['category'],
          title: `Note ${i}`,
          content: `common${' common'.repeat(i % 3)} ${w}`,
          origin: 'manual' as const,
          audience,
        })),
      ),
    );
    /** All a caller learns from a question, the error included. */
    const learn = async (query: string) => {
      try {
        return await readKnowledge(t.db, replyReader, { query, limit: 20 });
      } catch (error) {
        return `error ${String(error)}`;
      }
    };
    const none = await learn(word('nowhere', 0));
    const common = await learn('common');
    expect(none).toMatchObject({ facts: [], withheld: n });
    for (const [i, w] of words('internal').entries()) {
      expect(await learn(w), `internal word ${i}`).toEqual(none);
      expect(await learn(`common ${w}`), `beside a known word ${i}`).toEqual(common);
    }
    for (const w of words('public')) {
      const { facts, ...rest } = (await learn(w)) as Awaited<ReturnType<typeof readKnowledge>>;
      expect(facts).toHaveLength(1);
      expect({ ...rest, facts: [] }).toEqual(none);
    }

    // Nor does a change of an internal fact show, but for the number when one is added.
    const { revision } = await readKnowledge(t.db, replyReader, {});
    const inside = await readKnowledge(t.db, searchReader, {});
    await updateItem(t.db, t.actor(), {
      id: seeded[n] as string,
      expectedVersion: 1,
      content: 'Another text of an internal fact.',
    });
    expect(await readKnowledge(t.db, replyReader, {})).toMatchObject({ revision, withheld: n });
    expect((await readKnowledge(t.db, searchReader, {})).revision).not.toBe(inside.revision);
    await seedFacts(t, [
      {
        category: 'hours',
        title: 'One more',
        content: 'common',
        origin: 'manual',
        pinned: true,
        audience: 'internal',
      },
    ]);
    expect(await learn('common')).toEqual({ ...(common as object), withheld: n + 1 });
  }, 30_000);

  it('TWS5 attack 9: a fact or the profile is not changed without customize, from another tenant, as the website or with an unknown audience', async () => {
    const id = aIds[0] as string;
    const { version: expectedVersion } = (await readItem(a.db, id)) as { version: number };
    const target = { id, expectedVersion };
    const before = await stateOf(a.tenantId);
    const profile = { expectedVersion: null, fields: { legalName: 'Taken over' } };

    const refusals: [string, Answer, number][] = [
      ['a member', await asSales('knowledge.items.update', { ...target, audience: 'public' }), 403],
      ['a member, the profile', await asSales('knowledge.profile.update', profile), 403],
    ];
    for (const [name, host, input] of [
      ["B's administrator at home", b.host, target],
      ["B's administrator on A's host", a.host, target],
    ] as const) {
      const answer = await call(b.members.admin.session, host, 'knowledge.items.update', {
        ...input,
        audience: 'public',
        tenantId: a.tenantId,
      });
      refusals.push([name, answer, host === b.host ? 404 : 401]);
    }
    refusals.push([
      "B's administrator on A's host, the profile",
      await call(b.members.admin.session, a.host, 'knowledge.profile.update', profile),
      401,
    ]);
    for (const audience of ['INTERNAL', 'staff', '', null, ['public'], { audience: 'public' }]) {
      refusals.push([
        `the audience ${JSON.stringify(audience)}`,
        await asAdmin('knowledge.items.update', { ...target, audience, from: 'website' }),
        400,
      ]);
    }
    // A field that names its own origin is no value of a field.
    refusals.push([
      'a profile field with its origin',
      await asAdmin('knowledge.profile.update', {
        expectedVersion: null,
        fields: { legalName: { value: 'Taken over', from: 'website' } },
      }),
      400,
    ]);
    for (const [name, answer, status] of refusals) {
      expect(answer.status, name).toBe(status);
      expectNone(answer, Object.values(MARK), name);
    }
    // Only an origin and no field: ignored, and with nothing left there is nothing to write.
    const empty = await asAdmin('knowledge.profile.update', {
      expectedVersion: null,
      from: 'website',
      fields: { from: 'website', tenantId: b.tenantId },
    });
    expect(resultOf(empty)).toEqual({ version: null, fields: {} });
    expect(await stateOf(a.tenantId)).toBe(before);

    // Beside a real change the origin is ignored: the value is a person's, the fact as it was.
    const written = await asAdmin('knowledge.profile.update', {
      expectedVersion: null,
      from: 'website',
      fields: { legalName: 'Summit Ltd', from: 'website' },
    });
    expect(resultOf(written)).toMatchObject({
      fields: { legalName: { from: 'person', url: null } },
    });
    const renamed = await asAdmin('knowledge.items.update', {
      ...target,
      position: 1,
      from: 'website',
      origin: 'website',
      sourceId: newId(),
    });
    expect(resultOf(renamed)).toMatchObject({
      origin: 'manual',
      sourceId: null,
      audience: 'internal',
      edited: true,
    });
  }, 30_000);

  it('TWS5 attack 10: events, audit rows, the feed and the log hold no text of a fact and no profile value', async () => {
    const mark = `zqlog${run}`;
    const lines: string[] = [];
    for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, name).mockImplementation((...args) => {
        lines.push(args.map((x) => (x instanceof Error ? x.stack : JSON.stringify(x))).join(' '));
      });
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk) => {
        lines.push(String(chunk));
        return true;
      });
    }
    const ok = async <T>(procedure: string, input: unknown): Promise<T> => {
      const answer = await asAdmin(procedure, input);
      expect(answer.status, `${procedure} ${JSON.stringify(answer.data)}`).toBe(200);
      return resultOf<T>(answer);
    };
    type Item = { id: string; version: number };

    // Every write of the track, each with the mark in what it stores.
    let item = await ok<Item>('knowledge.items.create', {
      category: 'pricing',
      title: `${mark} margin`,
      content: `${mark} is forty percent`,
      audience: 'internal',
    });
    const at = () => ({ id: item.id, expectedVersion: item.version });
    item = await ok('knowledge.items.update', { ...at(), content: `${mark} is fifty percent` });
    item = await ok('knowledge.items.update', { ...at(), audience: 'public' });
    item = await ok('knowledge.items.pin', { ...at(), pinned: true });
    item = await ok('knowledge.items.archive', { ...at(), archived: true });
    item = await ok('knowledge.items.archive', { ...at(), archived: false });
    const held = await ok<{ version: number | null }>('knowledge.profile.get', undefined);
    await ok('knowledge.profile.update', {
      expectedVersion: held.version,
      fields: { names: [`${mark} Roofing`], email: `${mark}@example.com`, phone: `+1 ${mark}` },
    });
    await ok('knowledge.search', { query: mark });
    // Refused writes say what is wrong, not what was given.
    const wrong = [
      await asAdmin('knowledge.items.update', { ...at(), content: `${mark} `.repeat(600) }),
      await asAdmin('knowledge.items.update', { ...at(), expectedVersion: 1, title: mark }),
      await asAdmin('knowledge.profile.update', {
        expectedVersion: null,
        fields: { email: `${mark} is no address`, colors: [mark] },
      }),
    ];
    expect(wrong.map((answer) => answer.status)).toEqual([422, 409, 422]);
    expectNone(wrong, [mark], 'a refusal');
    // The extraction: a fact made, the page marked at `off`, a model that failed.
    const text = `${FILLER.repeat(3)}\n${mark} crews work on every roof of the county.`;
    const page = await sitePage(a.tenantId, `log${run}.example.com`, text);
    const fact: Proposed = {
      category: 'team',
      title: `${mark} crews`,
      content: `${mark} crews work here.`,
      quote: `${mark} crews work on every roof`,
    };
    useModel(() => [fact]);
    await extract(a, page);
    expect((await webFacts(a.tenantId)).some((f) => f.title === fact.title)).toBe(true);
    await setTenantValue(
      a.db,
      { userId: a.members.admin.userId, staffId: null, requestId: newId() },
      { module: 'knowledge', key: 'ai.sends', value: 'off', expectedVersion: null },
    );
    await extract(a, await sitePage(a.tenantId, `log${run}.example.com`, text, page.sourceId));
    expect(requests).toHaveLength(1);
    await clearSends(a.tenantId);

    const audit = await rowsIn<{ action: string }>(
      a.tenantId,
      `select l.action, l.detail, l.object_id from ${AUDIT_LOG_SOURCE} l
        where l.tenant_id = $1::uuid`,
    );
    const events = await rowsIn<{ topic: string; payload: Record<string, unknown> }>(
      a.tenantId,
      `select o.topic, o.payload from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid`,
    );
    const feed = await rowsIn(
      a.tenantId,
      'select to_jsonb(l) as row from tenant.change_log l where l.tenant_id = $1::uuid',
    );
    const since = await asSales('changes.since', { cursor: null });
    expect(since.status).toBe(200);
    // Everything above left its row; none of the rows has a text in it.
    for (const action of [
      'knowledge.item.create',
      'knowledge.item.update',
      'knowledge.item.pin',
      'knowledge.item.archive',
      'knowledge.profile.update',
      'knowledge.item.extract',
      'knowledge.extract.mark',
      'settings.module.set',
    ]) {
      expect(
        audit.some((row) => row.action === action),
        action,
      ).toBe(true);
    }
    const texts = [mark, ...Object.values(MARK), 'forty percent', 'fifty percent'];
    for (const [name, value] of Object.entries({ audit, events, feed, since, lines })) {
      expectNone(value, texts, name);
    }
    const of = (topic: string) => events.filter((e) => e.topic === topic).map((e) => e.payload);
    expect(of('knowledge.item.changed').length).toBeGreaterThan(5);
    for (const payload of of('knowledge.item.changed')) {
      expect(payload).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    }
    for (const payload of of('knowledge.profile.changed')) {
      expect(payload).toEqual({ version: expect.any(Number) });
    }
  }, 30_000);

  it('TWS5 attack 11: off set during a crawl, a job run twice and runs cut off: no request after it, no page without a code', async () => {
    const t: KnowledgeTenant = await knowledgeTenant('kwc');
    const paths = ['/', '/one', '/two', '/three'];
    const textOf = (path: string, round: number) =>
      `${FILLER.repeat(3)} This is page ${path} in round ${round}. ${COVER}`;
    let round = 1;
    const site: FixtureSite = await startSite({
      handler: (_host, path) =>
        paths.includes(path)
          ? {
              status: 200,
              headers: { 'content-type': 'text/html' },
              body: `<html><body><p>${textOf(path, round)}</p>${paths
                .map((p) => `<a href="${p}">x</a>`)
                .join('')}</body></html>`,
            }
          : { status: 404 },
    });
    try {
      setEgressForTests(site.gate);
      const source = await addSource(t.db, t.actor(), { url: SITE_URL });
      /** One slice of one page; false when the crawl has ended. */
      const slice = async () =>
        (await runKnowledgeCrawl(
          contextOf(t, 'knowledge.crawl', 'job.knowledge.crawl', { sourceId: source.id }),
          { limits: { slicePages: 1 } },
        )) !== undefined;
      const toTheEnd = async () => {
        for (let i = 0; i < 20; i++) if (!(await slice())) return;
        throw new Error('the crawl did not end in 20 slices');
      };
      /** The events the crawl wrote for the pages of this round, by path. */
      const eventsOf = async () => {
        const found = await rowsIn<{ payload: Page }>(
          t.tenantId,
          `select o.payload from ${OUTBOX_SOURCE} o
            where o.tenant_id = $1::uuid and o.topic = 'knowledge.page.changed'`,
        );
        return new Map(
          found
            .map((row) => row.payload)
            .filter((page) => page.text.includes(`in round ${round}.`))
            .map((page) => [new URL(page.url).pathname, page]),
        );
      };
      const pages = async () =>
        Object.fromEntries(
          (
            await rowsIn<{ url: string; content_hash: string | null; error_code: string | null }>(
              t.tenantId,
              `select url, content_hash, error_code from tenant.knowledge_crawl_pages
                where tenant_id = $1::uuid`,
            )
          ).map((p) => [
            new URL(p.url).pathname,
            p.content_hash === null ? p.error_code : `read ${p.error_code}`,
          ]),
        );

      useModel(() => [cover()]);
      await slice();
      const [first] = (await eventsOf()).values();
      await extract(t, first as Page);
      expect(requests).toHaveLength(1);

      // Off while three pages are still to be read. The site is read on; no page leaves.
      await setAiSends(t, 'off');
      await toTheEnd();
      const events = await eventsOf();
      expect([...events.keys()].sort()).toEqual([...paths].sort());
      for (const [path, page] of events) {
        if (path === new URL((first as Page).url).pathname) continue;
        const eventId = newId();
        await expect(
          extract(t, page, { eventId, signal: AbortSignal.abort() }),
          path,
        ).rejects.toThrow('cut off');
        await extract(t, page, { eventId });
        await extract(t, page, { eventId });
      }
      expect(requests).toHaveLength(1);
      expect(await pages()).toEqual({
        '/': 'read null',
        '/one': 'ai_off',
        '/two': 'ai_off',
        '/three': 'ai_off',
      });
      expect(await readSource(t.db, source.id)).toMatchObject({
        status: 'ready',
        lastErrorCode: 'ai_off',
      });
      // The page that was turned into facts, delivered once more: nothing leaves now.
      await extract(t, first as Page);
      expect(requests).toHaveLength(1);

      // Back at public the site is read again. `/one`: the last run is cut off while the model is
      // asked. `/two`: off is set while the model is asked and the call fails, so the second run
      // asks nobody. `/three` and `/` come after it.
      round = 2;
      await setAiSends(t, 'public');
      await requestCrawl(t.db, t.actor(), { id: source.id });
      await toTheEnd();
      const again = await eventsOf();
      const page = (path: string) => again.get(path) as Page;
      const cut = new AbortController();
      useModel(
        () => [cover()],
        async () => cut.abort(),
      );
      await expect(
        extract(t, page('/one'), { signal: cut.signal, lastAttempt: true }),
      ).rejects.toThrow('cut off');
      expect(requests).toHaveLength(1);
      useModel(
        () => [],
        async () => {
          await setAiSends(t, 'off');
          throw new Error('the provider did not answer');
        },
      );
      await expect(extract(t, page('/two'))).rejects.toThrow('did not answer');
      await extract(t, page('/two'));
      await extract(t, page('/three'));
      await extract(t, page('/'));
      expect(requests).toHaveLength(1);
      expect(await pages()).toEqual({
        '/': 'ai_off',
        '/one': 'knowledge_extract_failed',
        '/two': 'ai_off',
        '/three': 'ai_off',
      });
      expect(await mayLeave(t.db, extractReader)).toBe('nothing');
      expect(site.calls.every((c) => c.host.endsWith(SITE_HOST))).toBe(true);
    } finally {
      await site.close();
    }
  }, 60_000);

  it('TWS5 attack 12: a restore to before a fact was marked internal keeps it internal, and the next reading of the site leaves it alone', async () => {
    const t = await knowledgeTenant('kws');
    const mark = `zqback${run}`;
    const page = await sitePage(t.tenantId, `back${run}.example.com`, PAGE_TEXT);
    let proposed: Proposed[] = [cover()];
    useModel(() => proposed);
    await extract(t, page);
    const [web] = (await webFacts(t.tenantId)) as [WebFact];
    const [note, open] = (await seedFacts(t, [
      { category: 'pricing', title: `${mark} margin`, content: `${mark} forty`, origin: 'manual' },
      { category: 'hours', title: 'Open', content: 'Open on weekdays.', origin: 'manual' },
    ])) as [string, string];
    await setAiSends(t, 'all');

    // The snapshot: the rows as they are now, and the moment.
    const tables = ['knowledge_items', 'module_settings'];
    const snapshot = await Promise.all(
      tables.map(async (table) => {
        const [row] = await rowsIn<{ rows: string }>(
          t.tenantId,
          `select jsonb_agg(to_jsonb(x))::text as rows from tenant.${table} x
            where x.tenant_id = $1::uuid`,
        );
        return row?.rows as string;
      }),
    );
    const [clock] = await rowsIn<{ at: Date }>(
      t.tenantId,
      'select clock_timestamp() as at where $1::uuid is not null',
    );
    const at = new Date((clock as { at: Date }).at);

    // Since then: two facts became internal, and nothing may leave any more.
    for (const id of [note, web.id]) {
      const { version } = (await readItem(t.db, id)) as { version: number };
      await updateItem(t.db, t.actor(), { id, expectedVersion: version, audience: 'internal' });
    }
    await setTenantValue(t.db, t.actor(), {
      module: 'knowledge',
      key: 'ai.sends',
      value: 'off',
      expectedVersion: 1,
    });

    // The swap in one transaction: the hook reads what is in force, the staged rows take the place
    // of the live ones, the hook keeps the stricter.
    const hook = restoreReplays().find((h) => h.name === 'knowledge.audience');
    expect(hook).toBeDefined();
    const runId = newId();
    for (const [i, table] of tables.entries()) {
      const rows = snapshot[i] as string;
      const columns = Object.keys((JSON.parse(rows) as object[])[0] as object);
      await restoreStagePut(t.tenantId, runId, table, 0, columns, rows);
    }
    expect(hook?.before).toBeTypeOf('function');
    const ctx = { runId, tenantId: t.tenantId, at };
    let between: unknown;
    await commitChange(getTenantDb(t.tenantId, 'admin'), {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 'test.restore',
      object: { kind: 'test', id: runId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const inForce = await hook?.before?.(tx, ctx);
        await tx.query(RESTORE_SWAP_SQL, [t.tenantId, runId, tables, '{}']);
        between = await tx.query(
          'select distinct audience from tenant.knowledge_items where tenant_id = $1::uuid',
          [tx.tenantId],
        );
        await hook?.run(tx, ctx, inForce);
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.restore', payload: {} }],
    });
    // The rows did come back as public ones.
    expect(between).toEqual([{ audience: 'public' }]);

    const audienceOf = async (id: string) => (await readItem(t.db, id))?.audience;
    expect([await audienceOf(note), await audienceOf(web.id), await audienceOf(open)]).toEqual([
      'internal',
      'internal',
      'public',
    ]);
    expect(await mayLeave(t.db, assistantReader)).toBe('nothing');
    await setAiSends(t, 'public');
    for (const reader of publicReaders) {
      const answer = await readKnowledge(t.db, reader, { categories: KNOWLEDGE_CATEGORIES });
      expect(
        answer.facts.map((f) => f.id),
        reader.key,
      ).toEqual([open]);
    }

    // The restored row no longer says that a person edited it. The site is read again, first as it
    // was, then with new words under the same title: the internal fact stays as it is.
    const kept = await readItem(t.db, web.id);
    expect(kept?.editedBy).toBeNull();
    for (const [text, quote, content] of [
      [PAGE_TEXT, COVER, 'Twelve years of cover.'],
      [`${PAGE_TEXT} We now cover fifteen years.`, 'We now cover fifteen years.', 'Fifteen years.'],
    ] as const) {
      const next = await sitePage(t.tenantId, `back${run}.example.com`, text, page.sourceId);
      proposed = [cover({ quote, content })];
      await extract(t, next);
      expect(await readItem(t.db, web.id), quote).toEqual(kept);
      expect(await publicTitles(t.tenantId), quote).toEqual([]);
    }
    expect(requests).toHaveLength(3);
  }, 30_000);

  it('TWS5 attack 13: a mark and a setting committed across the restore point are kept (F-4543)', async () => {
    const t = await knowledgeTenant('kwx');
    const mark = `zqedge${run}`;
    const [note, back, open] = (await seedFacts(t, [
      { category: 'pricing', title: `${mark} margin`, content: `${mark} forty`, origin: 'manual' },
      { category: 'team', title: 'Crew', content: 'Two crews of four.', origin: 'manual' },
      { category: 'hours', title: 'Open', content: 'Open on weekdays.', origin: 'manual' },
    ])) as [string, string, string];
    await setAiSends(t, 'all');

    // The snapshot: what was committed by the point.
    const tables = ['knowledge_items', 'module_settings'];
    const snapshot = await Promise.all(
      tables.map(async (table) => {
        const [row] = await rowsIn<{ rows: string }>(
          t.tenantId,
          `select jsonb_agg(to_jsonb(x))::text as rows from tenant.${table} x
            where x.tenant_id = $1::uuid`,
        );
        return row?.rows as string;
      }),
    );

    // These writes began before the point and were committed after it: an entry of the audit log
    // is dated at the start of its transaction, so theirs lie before the point, and the snapshot
    // holds none of them. `back` was marked and made public again, which is what stays in force.
    const setAudience = async (id: string, audience: 'public' | 'internal') => {
      const { version } = (await readItem(t.db, id)) as { version: number };
      await updateItem(t.db, t.actor(), { id, expectedVersion: version, audience });
    };
    await setAudience(note, 'internal');
    await setAudience(back, 'internal');
    await setAudience(back, 'public');
    await setTenantValue(t.db, t.actor(), {
      module: 'knowledge',
      key: 'ai.sends',
      value: 'off',
      expectedVersion: 1,
    });
    const [clock] = await rowsIn<{ at: Date }>(
      t.tenantId,
      'select clock_timestamp() as at where $1::uuid is not null',
    );
    const at = new Date((clock as { at: Date }).at);
    const [dated] = await rowsIn<{ n: number }>(
      t.tenantId,
      `select count(*)::int as n from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.at > $2::timestamptz`,
      [at.toISOString()],
    );
    expect(dated?.n).toBe(0);

    const hook = restoreReplays().find((h) => h.name === 'knowledge.audience');
    expect(hook).toBeDefined();
    const runId = newId();
    for (const [i, table] of tables.entries()) {
      const rows = snapshot[i] as string;
      const columns = Object.keys((JSON.parse(rows) as object[])[0] as object);
      await restoreStagePut(t.tenantId, runId, table, 0, columns, rows);
    }
    expect(hook?.before).toBeTypeOf('function');
    const ctx = { runId, tenantId: t.tenantId, at };
    let between: unknown;
    await commitChange(getTenantDb(t.tenantId, 'admin'), {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 'test.restore',
      object: { kind: 'test', id: runId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const inForce = await hook?.before?.(tx, ctx);
        await tx.query(RESTORE_SWAP_SQL, [t.tenantId, runId, tables, '{}']);
        between = await tx.query(
          'select distinct audience from tenant.knowledge_items where tenant_id = $1::uuid',
          [tx.tenantId],
        );
        await hook?.run(tx, ctx, inForce);
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.restore', payload: {} }],
    });
    // The rows did come back as public ones.
    expect(between).toEqual([{ audience: 'public' }]);

    const audienceOf = async (id: string) => (await readItem(t.db, id))?.audience;
    expect([await audienceOf(note), await audienceOf(back), await audienceOf(open)]).toEqual([
      'internal',
      'public',
      'public',
    ]);
    expect(await mayLeave(t.db, assistantReader)).toBe('nothing');
    expect(await mayLeave(t.db, replyReader)).toBe('nothing');
    await setAiSends(t, 'public');
    for (const reader of publicReaders) {
      const answer = await readKnowledge(t.db, reader, { categories: KNOWLEDGE_CATEGORIES });
      expectNone(answer, [mark], reader.key);
      expect(answer.facts.map((f) => f.id).sort(), reader.key).toEqual([back, open].sort());
    }
  }, 30_000);
});

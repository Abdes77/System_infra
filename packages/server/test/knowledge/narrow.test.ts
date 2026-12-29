// A file made internal makes all its facts internal (TWS11S05d), through the registered handler of
// `knowledge.extract` with a scripted model: whatever version, page or source made a fact, whatever
// ends the run, a person's words kept; an event that names no audience; a public event that widens
// nothing; a public run that is at the model when the file becomes internal; a tenant restore to a
// point before it. No product code sends an event of a file yet (TWS16 will).
import { createHash } from 'node:crypto';
import { commitChange, type Json, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  type ChangedPage,
  changedPageOf,
  extractHooks,
  KNOWLEDGE_EXTRACT_JOB,
} from '../../src/knowledge/extract.ts';
import { archiveItem, createItem, lockActiveItems, updateItem } from '../../src/knowledge/items.ts';
import { narrowFileFacts } from '../../src/knowledge/narrow.ts';
import { keepStricterAfterRestore, knowledgeInForce } from '../../src/knowledge/restore.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  asMigrator,
  auditOf,
  eventsOf,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  rows,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FILLER = 'Summit Roofing has served the west side of Denver for decades. '.repeat(4);
const QUOTES = [
  'All replacements carry a 10-year workmanship warranty.',
  'Our workmanship is covered for ten years after the last nail.',
  'A repair is covered for two years from the day it is done.',
  'We answer the phone from eight to five.',
] as const;
const TEXT = `${FILLER}\n${QUOTES.join('\n')}`;

interface Proposed {
  category: string;
  title: string;
  content: string;
  quote: string;
}
/** A fact of its own for each number: another title, content and quote. */
const fact = (n: number, change: Partial<Proposed> = {}): Proposed => ({
  category: 'warranties',
  title: `Cover ${['one', 'two', 'three', 'four'][n]}`,
  content: `What the price list says of cover, sentence ${['one', 'two', 'three', 'four'][n]}.`,
  quote: QUOTES[n] as string,
  ...change,
});

let asked = 0;
/** The actions committed through `ctx.commit`, which records the event as done. */
let recorded: string[] = [];

const answer = (facts: Proposed[]): ModelTurn => ({
  text: '',
  toolCalls: [{ id: `call-${asked}`, name: 'record_facts', input: { facts } }],
  tokens: 50,
});

/** A model that proposes these facts for every page. */
function useModel(...facts: Proposed[]): void {
  extractHooks.ask = async (_input: AskModelInput): Promise<ModelTurn> => {
    asked += 1;
    return answer(facts);
  };
}

/** A model whose next call waits: `reached` when it is asked, answered by `release`. */
function heldModel(...facts: Proposed[]) {
  let release: () => void = () => {};
  let arrive: () => void = () => {};
  const reached = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const free = new Promise<void>((resolve) => {
    release = resolve;
  });
  extractHooks.ask = async () => {
    asked += 1;
    arrive();
    await free;
    return answer(facts);
  };
  return { reached, release: () => release() };
}

/** A change held open after its writes: `written` when they are done, committed by `commit`. */
function openChange(t: KnowledgeTenant, write: (tx: TenantWriteTx) => Promise<unknown>) {
  let commit: () => void = () => {};
  let arrive: () => void = () => {};
  const written = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const free = new Promise<void>((resolve) => {
    commit = resolve;
  });
  const done = inChange(t.db, async (tx) => {
    await write(tx);
    arrive();
    await free;
  });
  return { written: Promise.race([written, done]), done, commit: () => commit() };
}

/** Whether the work still waits after a while: it has met the lock of an open change. */
const stillWaits = (work: Promise<unknown>): Promise<boolean> =>
  Promise.race([
    work.then(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 300)),
  ]);

/** The tenant's state with another billing stage or daily limit; `first` runs before it is read. */
function useRuntime(
  change: { stage?: 'restricted'; aiRequests?: number },
  first: () => Promise<unknown> = async () => {},
): void {
  const real = runtimeReader();
  extractHooks.runtime = {
    async get(tenantId: string) {
      await first();
      const state = await real.get(tenantId);
      return (
        state && {
          ...state,
          billing: change.stage ? { ...state.billing, stage: change.stage } : state.billing,
          limits:
            change.aiRequests === undefined
              ? state.limits
              : { ...state.limits, aiRequests: change.aiRequests },
        }
      );
    },
  };
}

/** The setting as `settings.module.set` stores it. */
const setSends = (t: KnowledgeTenant, value: AiSends) =>
  inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.module_settings (tenant_id, module, key, value)
       values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)
       on conflict (tenant_id, module, key) do update set value = excluded.value, cleared_at = null`,
      [tx.tenantId, JSON.stringify(value)],
    ),
  );

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** The event of one page of a file and its row; the same source and path is the same page again. */
async function pageOf(
  t: KnowledgeTenant,
  over: Partial<ChangedPage> & Pick<ChangedPage, 'fileId'>,
  path = '/price-list',
): Promise<ChangedPage> {
  const sourceId = over.sourceId ?? newId();
  const url = `https://${sourceId}.example.com${path}`;
  const page: ChangedPage = {
    sourceId,
    urlHash: sha256(url),
    contentHash: sha256(TEXT),
    url,
    title: null,
    description: null,
    text: TEXT,
    origin: 'file',
    audience: 'public',
    page: null,
    ...over,
  };
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status)
       values ($1::uuid, $2::uuid, 'public_page', $3, $4, 'ready') on conflict do nothing`,
      [tx.tenantId, sourceId, url, new URL(url).host],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
         fetched_at, content_hash)
       values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5)
       on conflict (tenant_id, source_id, url_hash) do update
         set content_hash = excluded.content_hash, error_code = null`,
      [tx.tenantId, sourceId, page.urlHash, url, page.contentHash],
    );
  });
  return page;
}

/** Runs the job's registered handler for one page event. */
async function extract(
  t: KnowledgeTenant,
  payload: unknown,
  opts: { lastAttempt?: boolean; signal?: AbortSignal } = {},
): Promise<JobResult> {
  const job = jobByName(KNOWLEDGE_EXTRACT_JOB);
  if (job === undefined) throw new Error('knowledge.extract is not registered');
  const eventId = newId();
  const ctx: JobContext = {
    job: KNOWLEDGE_EXTRACT_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: opts.lastAttempt === true,
    signal: opts.signal ?? new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:narrow-test-${eventId}` },
    event: {
      id: eventId,
      topic: 'knowledge.page.changed',
      payload: payload as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${KNOWLEDGE_EXTRACT_JOB}:${eventId}`,
    commit: (change) => {
      recorded.push(change.action);
      return commitChange(t.db, change);
    },
  };
  return job.handler(ctx);
}

interface Fact {
  id: string;
  title: string;
  content: string;
  origin: string;
  audience: string;
  version: number;
  file_id: string | null;
  file_page: number | null;
  edited_by: string | null;
  archived_at: string | null;
  updated_at: string;
  [column: string]: unknown;
}
/** Every fact of the tenant, whole, by title. */
const factsOf = async (t: KnowledgeTenant): Promise<Fact[]> =>
  (
    await rows<{ fact: Fact }>(
      t,
      `select to_jsonb(i) - 'search' as fact from tenant.knowledge_items i
        where i.tenant_id = $1::uuid order by i.title, i.id`,
    )
  ).map((r) => r.fact);
const audiencesOf = async (t: KnowledgeTenant) =>
  Object.fromEntries((await factsOf(t)).map((f) => [f.title, f.audience]));
const publicTitles = async (t: KnowledgeTenant) =>
  (await factsOf(t)).filter((f) => f.audience === 'public').map((f) => f.title);
const factNamed = async (t: KnowledgeTenant, title: string): Promise<Fact> => {
  const found = (await factsOf(t)).filter((f) => f.title === title);
  expect(found).toHaveLength(1);
  return found[0] as Fact;
};

const pageRows = (t: KnowledgeTenant) =>
  rows<{ content_hash: string | null; error_code: string | null }>(
    t,
    `select content_hash, error_code from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`,
  );

/** How many audit rows and events the tenant has. */
async function written(t: KnowledgeTenant): Promise<{ audits: number; events: number }> {
  const [n] = await asMigrator<{ audits: number; events: number }>(
    t,
    `select (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audits,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as events`,
  );
  return n as { audits: number; events: number };
}

/** A fact as the only audit row and the only event of its narrowing say it. */
async function expectNarrowed(t: KnowledgeTenant, id: string, fileId: string): Promise<void> {
  expect((await auditOf(t, id)).filter((a) => a.action === 'knowledge.item.narrow')).toEqual([
    {
      action: 'knowledge.item.narrow',
      actor_user_id: null,
      detail: { audience: 'internal', fileId },
    },
  ]);
}

/** Three versions of a public file, each with its own title: two of one page, one of another source. */
async function threeVersions(t: KnowledgeTenant, fileId: string): Promise<ChangedPage> {
  const first = await pageOf(t, { fileId, page: 1, contentHash: sha256('version 1') });
  useModel(fact(0));
  await extract(t, first);
  useModel(fact(1));
  await extract(t, await pageOf(t, { ...first, contentHash: sha256('version 2') }));
  useModel(fact(2));
  await extract(t, await pageOf(t, { fileId, page: 2 }));
  expect(await publicTitles(t)).toEqual(['Cover one', 'Cover three', 'Cover two']);
  asked = 0;
  return first;
}

beforeAll(() => {
  registerServerJobs();
  // What a call costs is not this file's subject: nothing goes to the platform's tables.
  extractHooks.usage = async () => {};
});

afterEach(() => {
  extractHooks.ask = null;
  extractHooks.runtime = null;
  asked = 0;
  recorded = [];
});

afterAll(async () => {
  extractHooks.usage = null;
  await closeJobsHarness();
});

describe('a file made internal', () => {
  /** What the run meets; `asks` is how often the model is asked, `mark` what the page says after. */
  const ways: [
    string,
    { sends?: AiSends; before?: () => void; asks: number; mark: string | null; fails?: string },
  ][] = [
    ['at off', { sends: 'off', asks: 0, mark: 'ai_off' }],
    ['at public', { sends: 'public', asks: 0, mark: 'ai_off' }],
    ['at the default', { asks: 0, mark: 'ai_off' }],
    ['at all', { sends: 'all', asks: 1, mark: null }],
    [
      'with billing restricted',
      {
        sends: 'all',
        before: () => useRuntime({ stage: 'restricted' }),
        asks: 0,
        mark: 'knowledge_spend_paused',
      },
    ],
    [
      'at the daily limit',
      {
        sends: 'all',
        before: () => useRuntime({ aiRequests: 0 }),
        asks: 0,
        mark: 'knowledge_ai_limit',
      },
    ],
    [
      'with a model that fails',
      {
        sends: 'all',
        before: () => {
          extractHooks.ask = async () => {
            asked += 1;
            throw new Error('overloaded');
          };
        },
        asks: 1,
        mark: null,
        fails: 'overloaded',
      },
    ],
  ];

  it.each(ways)('makes the facts of three earlier versions internal %s', async (_name, way) => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const first = await threeVersions(t, fileId);
    const before = await factsOf(t);
    if (way.sends) await setSends(t, way.sends);
    const now = await pageOf(t, {
      ...first,
      contentHash: sha256('version 3'),
      audience: 'internal',
    });
    useModel(fact(3));
    way.before?.();
    const run = extract(t, now);
    if (way.fails) await expect(run).rejects.toThrow(way.fails);
    else await run;

    expect(asked).toBe(way.asks);
    expect(await publicTitles(t)).toEqual([]);
    const after = await factsOf(t);
    for (const was of before) {
      const is = after.find((f) => f.id === was.id) as Fact;
      expect(is).toEqual({
        ...was,
        audience: 'internal',
        version: was.version + 1,
        updated_at: is.updated_at,
      });
      await expectNarrowed(t, was.id, fileId);
      // One event for the fact as it was made, one for this.
      expect(await eventsOf(t, was.id)).toHaveLength(2);
    }
    expect(after).toHaveLength(way.sends === 'all' && way.asks === 1 && !way.fails ? 4 : 3);
    const [row] = await rows<{ error_code: string | null }>(
      t,
      `select error_code from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and url_hash = $2`,
      [now.urlHash],
    );
    expect(row?.error_code ?? null).toBe(way.mark);
  });

  it.each([
    ['was read again', { contentHash: sha256('an older version') }],
    ['is gone', { urlHash: sha256('no such page') }],
    ['is gone with its source', { sourceId: newId() }],
  ])('makes them internal when the page %s', async (_name, stale) => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const first = await threeVersions(t, fileId);
    await setSends(t, 'all');
    await extract(t, { ...first, audience: 'internal', ...stale });
    expect(asked).toBe(0);
    expect(await publicTitles(t)).toEqual([]);
    // The page itself is not touched.
    expect((await pageRows(t)).every((p) => p.content_hash !== null && !p.error_code)).toBe(true);
  });

  it.each([
    ['a better origin has its title', { title: 'Cover one', content: 'What the owner wrote.' }],
    ['another fact has its content', { title: 'A note', content: fact(0).content }],
  ])('makes a fact internal that the new reading keeps: %s', async (_name, better) => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const page = await pageOf(t, { fileId });
    useModel(fact(0));
    await extract(t, page);
    const { id } = (await factsOf(t))[0] as Fact;
    await createItem(t.db, t.actor(), { category: 'warranties', ...better });
    await setSends(t, 'all');
    await extract(t, { ...page, audience: 'internal' });
    const [audit] = await asMigrator<{ detail: Record<string, number> }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.item.extract'
        order by at desc, id desc limit 1`,
    );
    expect(audit?.detail).toMatchObject({ kept: 1, updated: 0, unchanged: 0, created: 0 });
    const after = await factsOf(t);
    expect(after.find((f) => f.id === id)?.audience).toBe('internal');
    // The person's own fact is not of the file.
    expect(after.find((f) => f.id !== id)).toMatchObject({ audience: 'public', version: 1 });
  });

  it('makes edited and archived facts internal and leaves the words of a person', async () => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const page = await threeVersions(t, fileId);
    const [one, three, two] = (await factsOf(t)) as [Fact, Fact, Fact];
    await updateItem(t.db, t.actor(), {
      id: one.id,
      expectedVersion: 1,
      content: 'What the owner wrote.',
    });
    await archiveItem(t.db, t.actor(), { id: two.id, expectedVersion: 1, archived: true });
    // Archived by the reading: nobody edited it.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_items set archived_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, three.id],
      ),
    );
    const before = await factsOf(t);
    await extract(t, { ...page, audience: 'internal' });
    const after = await factsOf(t);
    expect(after).toEqual(
      before.map((was, i) => ({
        ...was,
        audience: 'internal',
        version: was.version + 1,
        updated_at: after[i]?.updated_at,
      })),
    );
    expect(after[0]).toMatchObject({ content: 'What the owner wrote.', edited_by: t.userId });
    expect(after.map((f) => f.archived_at !== null)).toEqual([false, true, true]);
    for (const f of after) await expectNarrowed(t, f.id, fileId);
  });

  it('touches no fact of another file, another source or another tenant', async () => {
    const t = await knowledgeTenant('kf');
    const other = await knowledgeTenant('kf');
    const fileId = newId();
    const page = await pageOf(t, { fileId });
    useModel(fact(0));
    await extract(t, page);
    // Another file read through the same source, a website, and the same file id elsewhere.
    useModel(fact(1));
    await extract(t, await pageOf(t, { sourceId: page.sourceId, fileId: newId() }, '/other'));
    useModel(fact(2));
    await extract(t, await pageOf(t, { fileId: null, origin: 'website' }));
    useModel(fact(0));
    await extract(other, await pageOf(other, { fileId }));
    const [before, elsewhere] = [await factsOf(t), await factsOf(other)];
    const count = await written(other);

    await extract(t, { ...page, audience: 'internal' });
    expect(await audiencesOf(t)).toEqual({
      'Cover one': 'internal',
      'Cover two': 'public',
      'Cover three': 'public',
    });
    expect((await factsOf(t)).slice(1)).toEqual(before.slice(1));
    expect(await factsOf(other)).toEqual(elsewhere);
    expect(await written(other)).toEqual(count);
  });

  it('changes and writes nothing the second time', async () => {
    const t = await knowledgeTenant('kf');
    const page = await threeVersions(t, newId());
    const event = { ...page, contentHash: sha256('version 2'), audience: 'internal' };
    await extract(t, event);
    expect(await pageRows(t)).toContainEqual({ content_hash: null, error_code: 'ai_off' });
    const [facts, count] = [await factsOf(t), await written(t)];
    expect(facts.map((f) => f.version)).toEqual([2, 2, 2]);
    await extract(t, event);
    expect(await factsOf(t)).toEqual(facts);
    expect(await written(t)).toEqual(count);
  });

  it('writes ids and codes only, never the text of a fact', async () => {
    const t = await knowledgeTenant('kf');
    await extract(t, { ...(await threeVersions(t, newId())), audience: 'internal' });
    const log = await asMigrator<{ detail: unknown }>(
      t,
      `select detail from tenant.audit_log where tenant_id = $1::uuid and action like '%narrow'`,
    );
    // One for each fact and one for the change.
    expect(log).toHaveLength(4);
    expect(log).toContainEqual({ detail: { facts: 3 } });
    expect(JSON.stringify(log)).not.toMatch(/Cover|sentence|warranty/);
  });

  it('does not record the event as done before the page is read', async () => {
    const t = await knowledgeTenant('kf');
    const page = await threeVersions(t, newId());
    await setSends(t, 'all');
    extractHooks.ask = async () => {
      throw new Error('overloaded');
    };
    recorded = [];
    const event = { ...page, contentHash: sha256('version 2'), audience: 'internal' };
    // Recorded as done here, the event would not be tried again.
    await expect(extract(t, event)).rejects.toThrow('overloaded');
    expect(await publicTitles(t)).toEqual([]);
    expect(recorded).toEqual([]);
    useModel(fact(3));
    await extract(t, event);
    expect(recorded).toEqual(['knowledge.item.extract']);
    expect((await factNamed(t, 'Cover four')).audience).toBe('internal');
  });

  it('writes nothing in a run that was cut off', async () => {
    const t = await knowledgeTenant('kf');
    const page = await threeVersions(t, newId());
    const count = await written(t);
    await expect(
      extract(t, { ...page, audience: 'internal' }, { signal: AbortSignal.abort() }),
    ).rejects.toThrow('cut off');
    expect(await publicTitles(t)).toHaveLength(3);
    expect(await written(t)).toEqual(count);
  });

  it('goes on to the page after it, through the queue', async () => {
    const t = await knowledgeTenant('kf');
    const page = await threeVersions(t, newId());
    await commitChange(t.db, {
      actor: t.actor(),
      action: 'test.file',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [
        {
          topic: 'knowledge.page.changed',
          payload: { ...page, contentHash: sha256('version 2'), audience: 'internal' } as Json,
        },
      ],
    });
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === KNOWLEDGE_EXTRACT_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(await publicTitles(t)).toEqual([]);
    expect(await pageRows(t)).toContainEqual({ content_hash: null, error_code: 'ai_off' });
  }, 60_000);
});

describe('inside the change of another part', () => {
  /** A change that also narrows, as the one that makes a file internal will. */
  const change = (
    t: KnowledgeTenant,
    fileId: string,
    after: (tx: TenantWriteTx) => Promise<void>,
  ) =>
    commitChange(t.db, {
      actor: t.actor(),
      action: 'test.file.internal',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const ids = await narrowFileFacts(tx, t.actor(), fileId);
        await after(tx);
        return ids;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.file.internal', payload: {} }],
    });

  it('narrows with it, or not at all', async () => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    await threeVersions(t, fileId);
    const [facts, count] = [await factsOf(t), await written(t)];
    await expect(
      change(t, fileId, async () => {
        throw new Error('the other part failed');
      }),
    ).rejects.toThrow('the other part failed');
    expect(await factsOf(t)).toEqual(facts);
    expect(await written(t)).toEqual(count);

    const ids = await change(t, fileId, async () => {});
    expect([...ids].sort()).toEqual(facts.map((f) => f.id).sort());
    expect(await publicTitles(t)).toEqual([]);
    // Three rows and events of the facts, one of the change.
    const after = await written(t);
    expect(after).toEqual({ audits: count.audits + 4, events: count.events + 4 });
    for (const id of ids) expect(await eventsOf(t, id)).toHaveLength(2);

    // Again: the change's own row and event, nothing of a fact.
    expect(await change(t, fileId, async () => {})).toEqual([]);
    expect(await written(t)).toEqual({ audits: after.audits + 1, events: after.events + 1 });
  });

  it('waits for a store under way and makes what it wrote internal', async () => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const store = openChange(t, async (tx) => {
      await lockActiveItems(tx);
      await tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content, file_id)
         values ($1::uuid, $2::uuid, 'file', 'faq', 'Stored', 'Stored meanwhile.', $3::uuid)`,
        [tx.tenantId, newId(), fileId],
      );
    });
    await store.written;
    const narrowed = change(t, fileId, async () => {});
    expect(await stillWaits(narrowed)).toBe(true);
    store.commit();
    await store.done;
    expect(await narrowed).toHaveLength(1);
    expect(await audiencesOf(t)).toEqual({ Stored: 'internal' });
  });

  // What the change that makes a file internal has to do (finding TWS11-S05a-2, a): the event of
  // one page says nothing to a run at another page of the file, a new hash of every page row does.
  it('ends the public runs of every page when it gives the page rows another hash', async () => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const one = await pageOf(t, { fileId, page: 1 });
    const two = await pageOf(t, { fileId, page: 2, sourceId: one.sourceId }, '/page-2');
    useModel(fact(0));
    await extract(t, one);
    const model = heldModel(fact(1));
    const open = extract(t, two);
    await model.reached;
    await commitChange(t.db, {
      actor: t.actor(),
      action: 'test.file.internal',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `update tenant.knowledge_crawl_pages set content_hash = $3
            where tenant_id = $1::uuid and source_id = $2::uuid`,
          [tx.tenantId, one.sourceId, sha256('internal')],
        );
        await narrowFileFacts(tx, t.actor(), fileId);
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.file.internal', payload: {} }],
    });
    model.release();
    await open;
    // An event of before that was still in the queue.
    useModel(fact(2));
    await extract(t, one);
    expect(await audiencesOf(t)).toEqual({ 'Cover one': 'internal' });
  });

  it('takes a file of a thousand facts within one transaction, every one with row and event', async () => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const ids = Array.from({ length: 1000 }, () => newId());
    // Half of them archived: an active one more than 500 cannot be.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.knowledge_items
           (tenant_id, id, origin, category, title, content, file_id, archived_at)
         select $1::uuid, f.id, 'file', 'faq', 'Question ' || f.n, 'Answer ' || f.n, $3::uuid,
                case when f.n > 500 then now() end
           from unnest($2::uuid[]) with ordinality as f(id, n)`,
        [tx.tenantId, ids, fileId],
      ),
    );
    const before = await written(t);
    const page = await pageOf(t, { fileId, audience: 'internal' });
    const seeded = await written(t);
    await extract(t, { ...page, urlHash: sha256('no such page') });
    expect(before.audits).toBeLessThan(seeded.audits);
    expect(await publicTitles(t)).toEqual([]);
    expect(await written(t)).toEqual({
      audits: seeded.audits + 1001,
      events: seeded.events + 1000,
    });
    const [events] = await asMigrator<{ n: number }>(
      t,
      `select count(distinct payload->>'id')::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = 'knowledge.item.changed'`,
    );
    expect(events?.n).toBe(1000);
  }, 60_000);
});

describe('an event of a file that names no audience', () => {
  it('is internal; one of a website, a public page or without origin is public', () => {
    const event = {
      sourceId: newId(),
      urlHash: sha256('url'),
      contentHash: sha256('text'),
      url: 'https://example.com/',
      title: null,
      description: null,
      text: 'text',
    };
    const audience = (source: Json & object) => changedPageOf({ ...event, ...source })?.audience;
    expect(audience({ origin: 'file', fileId: newId() })).toBe('internal');
    expect(audience({ origin: 'file', fileId: newId(), audience: 'public' })).toBe('public');
    expect(audience({ origin: 'website' })).toBe('public');
    expect(audience({ origin: 'public' })).toBe('public');
    expect(audience({})).toBe('public');
  });

  it('makes the facts of the file internal and asks no model at the default', async () => {
    const t = await knowledgeTenant('kf');
    const { audience, ...event } = await threeVersions(t, newId());
    expect(audience).toBe('public');
    await extract(t, { ...event, contentHash: sha256('version 2') });
    expect(asked).toBe(0);
    expect(await publicTitles(t)).toEqual([]);
  });
});

describe('a public event of a file with internal facts', () => {
  it('leaves them internal: found again, in other words, revived, on another page', async () => {
    const t = await knowledgeTenant('kf');
    const fileId = newId();
    const page = await pageOf(t, { fileId, page: 1, audience: 'internal' });
    await setSends(t, 'all');
    useModel(fact(0), fact(1), fact(2));
    await extract(t, page);
    const gone = await factNamed(t, 'Cover three');
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_items set archived_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, gone.id],
      ),
    );
    // The first as it is, the second reworded, the third back; then all on another page. The new
    // quotes are none of an internal fact: with those the reading would leave the facts alone.
    const again = [
      fact(0, { quote: QUOTES[3] }),
      fact(1, { quote: 'We answer the phone', content: 'Other words for the second.' }),
      fact(2, { quote: 'the phone from eight to five' }),
    ];
    for (const at of [1, 2]) {
      // Quotes of the round before are quotes of internal facts now.
      if (at === 2) {
        await inChange(t.db, (tx) =>
          tx.query(
            `update tenant.knowledge_items set quote = 'an older quote ' || title
              where tenant_id = $1::uuid`,
            [tx.tenantId],
          ),
        );
      }
      useModel(...again);
      await extract(t, { ...page, audience: 'public', page: at });
      const facts = await factsOf(t);
      expect(facts).toHaveLength(3);
      for (const f of facts) {
        expect(f).toMatchObject({ audience: 'internal', archived_at: null, file_page: at });
      }
    }
    expect((await factNamed(t, 'Cover two')).content).toBe('Other words for the second.');
  });
});

describe('a public run at the model while the file becomes internal', () => {
  it.each([
    ['marks the page (the default)', undefined],
    ['reads the page to its end (all)', 'all'],
  ] as const)('stores nothing after an internal run that %s', async (_name, sends) => {
    const t = await knowledgeTenant('kf');
    if (sends) await setSends(t, sends);
    const page = await pageOf(t, { fileId: newId() });
    const model = heldModel(fact(0), fact(1));
    const open = extract(t, page);
    await model.reached;
    useModel(fact(2));
    await extract(t, { ...page, audience: 'internal' });
    const row = await pageRows(t);
    model.release();
    await open;
    expect(await audiencesOf(t)).toEqual(sends ? { 'Cover three': 'internal' } : {});
    // Nor does it touch what the internal run left on the page.
    expect(await pageRows(t)).toEqual(row);
  });

  it.each([undefined, 'all'] as const)(
    'stores nothing on its last attempt either, whose own mark the internal run finds (%s)',
    async (sends) => {
      const t = await knowledgeTenant('kf');
      if (sends) await setSends(t, sends);
      const page = await pageOf(t, { fileId: newId() });
      const model = heldModel(fact(0), fact(1));
      const open = extract(t, page, { lastAttempt: true });
      await model.reached;
      expect(await pageRows(t)).toEqual([
        { content_hash: null, error_code: 'knowledge_extract_failed' },
      ]);
      useModel(fact(2));
      // On its last attempt too, so that both marks are the same.
      await extract(t, { ...page, audience: 'internal' }, { lastAttempt: true });
      model.release();
      await open;
      expect(await audiencesOf(t)).toEqual(sends ? { 'Cover three': 'internal' } : {});
    },
  );

  it('stores nothing when it had to wait for the write of the page row', async () => {
    const t = await knowledgeTenant('kf');
    const page = await pageOf(t, { fileId: newId() });
    const model = heldModel(fact(0));
    const open = extract(t, page);
    await model.reached;
    // The same hash again, as an internal run that read the page to its end leaves it.
    const internal = openChange(t, (tx) =>
      tx.query(
        `update tenant.knowledge_crawl_pages set content_hash = $2, error_code = null
          where tenant_id = $1::uuid`,
        [tx.tenantId, page.contentHash],
      ),
    );
    await internal.written;
    model.release();
    expect(await stillWaits(open)).toBe(true);
    internal.commit();
    await internal.done;
    await open;
    expect(await factsOf(t)).toEqual([]);
  });

  it('does not take the mark of an internal run for its own on its last attempt', async () => {
    const t = await knowledgeTenant('kf');
    const page = await pageOf(t, { fileId: newId() });
    useModel(fact(0));
    let internal = false;
    // Between the reading of the page row and the mark of the last attempt.
    useRuntime({}, async () => {
      if (internal) return;
      internal = true;
      await extract(t, { ...page, audience: 'internal' });
    });
    await extract(t, page, { lastAttempt: true });
    expect(internal).toBe(true);
    expect(asked).toBe(0);
    expect(await factsOf(t)).toEqual([]);
    expect(await pageRows(t)).toEqual([{ content_hash: null, error_code: 'ai_off' }]);
  });

  it.each([
    ['answers', undefined],
    ['is at its last attempt', { lastAttempt: true }],
  ])('leaves no public fact when the internal run is at the model and %s', async (_name, opts) => {
    const t = await knowledgeTenant('kf');
    await setSends(t, 'all');
    const page = await pageOf(t, { fileId: newId() });
    const model = heldModel(fact(2));
    const open = extract(t, { ...page, audience: 'internal' }, opts);
    await model.reached;
    useModel(fact(0), fact(1));
    await extract(t, page);
    // The last attempt marked the page: a public run does not begin.
    expect(await publicTitles(t)).toEqual(opts ? [] : ['Cover one', 'Cover two']);
    model.release();
    await open;
    expect(await publicTitles(t)).toEqual([]);
    expect((await factNamed(t, 'Cover three')).audience).toBe('internal');
    expect(await pageRows(t)).toEqual([{ content_hash: page.contentHash, error_code: null }]);
  });

  it('leaves no public fact that was stored between the narrowing and the mark', async () => {
    const t = await knowledgeTenant('kf');
    await setSends(t, 'all');
    const page = await pageOf(t, { fileId: newId() });
    useModel(fact(0));
    let stored = false;
    useRuntime({ stage: 'restricted' }, async () => {
      if (stored) return;
      stored = true;
      extractHooks.runtime = null;
      await extract(t, page);
      expect(await publicTitles(t)).toEqual(['Cover one']);
    });
    await extract(t, { ...page, audience: 'internal' });
    expect(await audiencesOf(t)).toEqual({ 'Cover one': 'internal' });
    expect(await pageRows(t)).toEqual([
      { content_hash: null, error_code: 'knowledge_spend_paused' },
    ]);
  });
});

describe('the last attempt', () => {
  it.each(['public', 'internal'] as const)('stores the facts of a %s file', async (audience) => {
    const t = await knowledgeTenant('kf');
    await setSends(t, 'all');
    const page = await pageOf(t, { fileId: newId(), audience });
    const model = heldModel(fact(0));
    const open = extract(t, page, { lastAttempt: true });
    await model.reached;
    expect(await pageRows(t)).toEqual([
      { content_hash: null, error_code: 'knowledge_extract_failed' },
    ]);
    model.release();
    await open;
    expect(await audiencesOf(t)).toEqual({ 'Cover one': audience });
    expect(await pageRows(t)).toEqual([{ content_hash: page.contentHash, error_code: null }]);
  });

  it('leaves its mark on the page of a file when the model fails', async () => {
    const t = await knowledgeTenant('kf');
    const page = await pageOf(t, { fileId: newId() });
    extractHooks.ask = async () => {
      throw new Error('overloaded');
    };
    await expect(extract(t, page, { lastAttempt: true })).rejects.toThrow('overloaded');
    expect(await pageRows(t)).toEqual([
      { content_hash: null, error_code: 'knowledge_extract_failed' },
    ]);
  });

  it('that the allowance refuses leaves the limit on the page of a file, not the failure', async () => {
    const t = await knowledgeTenant('kf');
    const page = await pageOf(t, { fileId: newId() });
    useModel(fact(0));
    useRuntime({ aiRequests: 0 });
    await extract(t, page, { lastAttempt: true });
    expect(await pageRows(t)).toEqual([{ content_hash: null, error_code: 'knowledge_ai_limit' }]);
    expect(await publicTitles(t)).toEqual([]);
  });

  it.each(['website', 'public'] as const)(
    'a page of origin %s still takes an empty hash for its own',
    async (origin) => {
      const t = await knowledgeTenant('kf');
      const page = await pageOf(t, { origin, fileId: null });
      const model = heldModel(fact(0));
      const open = extract(t, page);
      await model.reached;
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.knowledge_crawl_pages set content_hash = null, error_code = 'ai_off'
            where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
      model.release();
      await open;
      expect(await publicTitles(t)).toEqual(['Cover one']);
    },
  );
});

describe('a tenant restore to a point before the file became internal', () => {
  /**
   * Reads what is in force, puts the facts back as the snapshot holds them and runs the repair of
   * the restore, twice.
   */
  async function restore(t: KnowledgeTenant, snapshot: Fact[]): Promise<void> {
    await inChange(t.db, async (tx) => {
      const inForce = await knowledgeInForce(tx);
      for (const f of snapshot) {
        await tx.query(
          `update tenant.knowledge_items set audience = $3, version = $4
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, f.id, f.audience, f.version],
        );
      }
      await keepStricterAfterRestore(tx, inForce);
      await keepStricterAfterRestore(tx, inForce);
    });
  }

  /** A restore as the swap does it: every fact is deleted and those of the snapshot are inserted. */
  async function replaceFacts(t: KnowledgeTenant, snapshot: Fact[]): Promise<void> {
    await inChange(t.db, async (tx) => {
      const inForce = await knowledgeInForce(tx);
      await tx.query('delete from tenant.knowledge_items where tenant_id = $1::uuid', [
        tx.tenantId,
      ]);
      for (const f of snapshot) {
        const columns = Object.keys(f).join(', ');
        await tx.query(
          `insert into tenant.knowledge_items (${columns})
           select ${columns} from jsonb_populate_record(null::tenant.knowledge_items, $1::jsonb)`,
          [JSON.stringify(f)],
        );
      }
      await keepStricterAfterRestore(tx, inForce);
    });
  }

  it('keeps the facts of the file internal', async () => {
    const t = await knowledgeTenant('kf');
    const page = await threeVersions(t, newId());
    useModel(fact(3));
    await extract(t, await pageOf(t, { fileId: newId() }));
    const snapshot = await factsOf(t);
    await extract(t, { ...page, audience: 'internal' });
    await restore(t, snapshot);
    expect(await audiencesOf(t)).toEqual({
      'Cover one': 'internal',
      'Cover two': 'internal',
      'Cover three': 'internal',
      // Of another file.
      'Cover four': 'public',
    });
  });

  it('keeps a fact internal that an update from an internal file took over', async () => {
    const t = await knowledgeTenant('kf');
    await setSends(t, 'all');
    // The same key of the same source, first stated by another file: not one of this file's facts.
    const first = await pageOf(t, { fileId: newId() });
    useModel(fact(0));
    await extract(t, first);
    const snapshot = await factsOf(t);
    const fileId = newId();
    await extract(t, { ...first, fileId, audience: 'internal' });
    const taken = await factNamed(t, 'Cover one');
    expect(taken).toMatchObject({ audience: 'internal', file_id: fileId, version: 2 });
    await expectNarrowed(t, taken.id, fileId);
    expect(await eventsOf(t, taken.id)).toHaveLength(2);
    // Read once more, it is internal already and gets no second row.
    await extract(t, { ...first, fileId, audience: 'internal', page: 2 });
    await expectNarrowed(t, taken.id, fileId);
    await restore(t, snapshot);
    expect((await factNamed(t, 'Cover one')).audience).toBe('internal');
  });

  it('keeps a fact internal that a file made internal, over three restores', async () => {
    const t = await knowledgeTenant('kf');
    await setSends(t, 'all');
    const fileId = newId();
    useModel(fact(0));
    await extract(t, await pageOf(t, { fileId, audience: 'internal' }));
    const internal = await factsOf(t);
    const { id, version } = await factNamed(t, 'Cover one');
    expect(internal[0]?.audience).toBe('internal');
    // It was never public, so nothing narrowed it: its own row says that it began internal.
    await expectNarrowed(t, id, fileId);
    await updateItem(t.db, t.actor(), { id, expectedVersion: version, audience: 'public' });
    const opened = await factsOf(t);
    expect(opened[0]?.audience).toBe('public');

    // To a point where it was internal, to one before it, and to the one where it was public.
    await replaceFacts(t, internal);
    expect(await audiencesOf(t)).toEqual({ 'Cover one': 'internal' });
    await replaceFacts(t, []);
    expect(await audiencesOf(t)).toEqual({});
    await replaceFacts(t, opened);
    expect(await audiencesOf(t)).toEqual({ 'Cover one': 'internal' });
  });
});

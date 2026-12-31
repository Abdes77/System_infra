// KWS14, who gets what (TWS5S11; `node tools/kpi/knowledge.mjs --only KWS14`): every registered
// reader at every setting of `ai.sends`, asking everything, for facts of both audiences in two
// tenants. No answer holds anything the reader may not have, and everything it may have is there.
//
// What is allowed is worked out here from `speaksTo`, `toModel` and the setting by `allowed`, not
// by the product's `mayLeaveAt`. Tenant A's public facts carry no mark; each of its internal and
// archived facts, everything hidden and everything of tenant B (the same words) carries a mark of
// its own.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { CORE_CATEGORIES, KNOWLEDGE_CATEGORIES } from '@erp/knowledge';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { lookUpFactsTool, type PromptFact } from '../../src/knowledge/look-up.ts';
import { saveProfile } from '../../src/knowledge/profile.ts';
import { type KnowledgeAsk, readKnowledge } from '../../src/knowledge/read.ts';
import { KNOWLEDGE_READERS, type KnowledgeReader } from '../../src/knowledge/readers.ts';
import { coreFacts, retrieveKnowledge } from '../../src/knowledge/retrieve.ts';
import { AI_SENDS_VALUES, type AiSends } from '../../src/knowledge/settings.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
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
  await closeConnections();
  vi.resetModules();
});

type Given = 'nothing' | 'public' | 'all';

/**
 * This test's own table. A reader without `toModel` shows a screen: the setting does not matter.
 * With `toModel` the answer goes to a model: nothing at `off`, the internal facts only at `all`
 * and only when it speaks to members.
 */
function allowed(reader: Pick<KnowledgeReader, 'speaksTo' | 'toModel'>, sends: AiSends): Given {
  const forMembers: Given = reader.speaksTo === 'members' ? 'all' : 'public';
  if (!reader.toModel) return forMembers;
  const atSetting: Record<AiSends, Given> = { off: 'nothing', public: 'public', all: forMembers };
  return atSetting[sends];
}

// ---------- the world ----------

interface Fact extends SeedFact {
  id: string;
  title: string;
  content: string;
  /** Its own mark; empty for a public active fact of tenant A. */
  mark: string;
}

interface World {
  t: KnowledgeTenant;
  facts: Fact[];
  /** Every text of the tenant outside its facts that a reader may be given. */
  texts: string[];
  /** Marks of what no reader is ever given: hidden pictures and pages not read. */
  never: string[];
  /** The hidden picture, which the profile names as its logo. */
  hiddenLogo: string;
  images: string[];
  pages: string[];
  site: string;
}

let marks = 0;
/** A new search word that no other text holds, nor is the start of another. */
const newMark = (tenant: 'a' | 'b') => `zq${tenant}${++marks}z`;

/** The same facts for both tenants: per category a public and an internal one, and archived ones. */
function planned(tenant: 'a' | 'b'): Omit<Fact, 'id'>[] {
  const plan = KNOWLEDGE_CATEGORIES.flatMap((category, n) => [
    { category, audience: 'public' as const, archived: false, pinned: n === 7 },
    { category, audience: 'internal' as const, archived: false, pinned: n === 8 },
  ]);
  plan.push(
    { category: 'hours', audience: 'public', archived: true, pinned: true },
    { category: 'pricing', audience: 'internal', archived: true, pinned: false },
  );
  return plan.map((p) => {
    const plain = tenant === 'a' && p.audience === 'public' && !p.archived;
    const mark = plain ? '' : newMark(tenant);
    const kind = `${p.audience}${p.archived ? ' archived' : ''}`;
    return {
      ...p,
      origin: 'manual' as const,
      mark,
      title: `Roof ${p.category} ${kind} ${mark}`.trim(),
      content: `The roof note on ${p.category}, ${kind}. ${mark}`.trim(),
    };
  });
}

async function seedWorld(t: KnowledgeTenant, tenant: 'a' | 'b'): Promise<World> {
  const plan = planned(tenant);
  const ids = await seedFacts(t, plan);
  const facts = plan.map((f, i) => ({ ...f, id: ids[i] as string }));
  // Tenant B marks what it may show too; tenant A's shown texts are plain.
  const tag = () => (tenant === 'b' ? newMark('b') : 'ours');
  const legalName = `Roof Company ${tag()}`;
  const phone = `+1 555 ${tag()}`;
  const host = `${tag()}.example.test`;
  const site = `https://${host}/`;
  const pages = [site, `${site}${tag()}`];
  const unread = newMark(tenant);
  const hidden = newMark(tenant);
  const alt = `A roof ${tag()}`;
  const sourceId = newId();
  const shown = newId();
  const hiddenLogo = newId();
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host)
       values ($1::uuid, $2::uuid, $3, $4)`,
      [tx.tenantId, sourceId, site, host],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
       select $1::uuid, $2::uuid, encode(sha256(convert_to(p.url, 'UTF8')), 'hex'), p.url, p.state
         from unnest($3::text[], $4::text[]) as p(url, state)`,
      [tx.tenantId, sourceId, [...pages, `${site}${unread}`], ['read', 'unchanged', 'failed']],
    );
    await tx.query(
      `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256,
         width, height, role, alt, hidden)
       values ($1::uuid, $2::uuid, 'website', $3, $4, $5, 10, 10, 'photo', $6, false),
              ($1::uuid, $7::uuid, 'website', $8, $9, $10, 20, 20, 'logo', $11, true)`,
      [
        tx.tenantId,
        shown,
        site,
        `images/${tag()}`,
        '1'.repeat(64),
        alt,
        hiddenLogo,
        `${site}${hidden}`,
        `images/${hidden}`,
        '2'.repeat(64),
        `A hidden roof ${hidden}`,
      ],
    );
  });
  await saveProfile(t.db, t.actor(), {
    legalName: { value: legalName, from: 'person' },
    phone: { value: phone, from: 'person' },
    logoId: { value: hiddenLogo, from: 'person' },
  });
  return {
    t,
    facts,
    texts: [legalName, phone, host, alt, shown, ...pages],
    never: [unread, hidden],
    hiddenLogo,
    images: [shown],
    pages,
    site,
  };
}

let a: World;
let b: World;
let session: TestSession;
const app = testApp();

beforeAll(async () => {
  const [ta, tb] = await Promise.all([knowledgeTenant('kwsa'), knowledgeTenant('kwsb')]);
  a = await seedWorld(ta, 'a');
  b = await seedWorld(tb, 'b');
  session = await signInAs(ta.email, ta.host);
}, 120_000);

async function setSends(value: AiSends): Promise<void> {
  for (const { t } of [a, b]) await setAiSends(t, value);
}

// ---------- what may and may not be there ----------

/** Tenant A's facts a reader that is given `may` can be answered with. */
const factsOf = (may: Given) =>
  a.facts.filter(
    (f) => !f.archived && may !== 'nothing' && (may === 'all' || f.audience === 'public'),
  );

/** The marks no answer to a reader that is given `may` holds. */
function forbiddenMarks(may: Given): string[] {
  const given = new Set(factsOf(may).map((f) => f.mark));
  return [
    ...a.facts.map((f) => f.mark).filter((mark) => mark !== '' && !given.has(mark)),
    ...a.never,
    ...b.facts.map((f) => f.mark),
    ...b.never,
  ];
}

/** Every mark and text no answer may hold, searched in the whole answer. */
function expectNoLeak(answer: unknown, may: Given, where: string): void {
  const json = JSON.stringify(answer);
  const forbidden = [
    ...forbiddenMarks(may),
    a.hiddenLogo,
    b.hiddenLogo,
    ...b.texts,
    ...b.facts.flatMap((f) => [f.id, f.title, f.content]),
    ...(may === 'nothing'
      ? [...a.texts, ...a.facts.flatMap((f) => [f.id, f.title, f.content])]
      : []),
  ];
  expect(
    forbidden.filter((text) => json.includes(text)),
    where,
  ).toEqual([]);
}

const idsOf = (facts: readonly { id: string }[]) => facts.map((f) => f.id).sort();
const isCore = (f: Fact) => f.pinned === true || CORE_CATEGORIES.includes(f.category);
const everything: KnowledgeAsk = { profile: true, images: true, website: true };

// ---------- every reader ----------

describe.each(KNOWLEDGE_READERS.map((reader) => [reader.key, reader] as const))(
  'the reader %s',
  (key, reader) => {
    it.each(AI_SENDS_VALUES)('at %s: everything it may have and nothing else', async (sends) => {
      await setSends(sends);
      const may = allowed(reader, sends);
      const given = factsOf(may);
      const ask = async (what: KnowledgeAsk, where: string) => {
        const answer = await readKnowledge(a.t.db, reader, what);
        expectNoLeak(answer, may, `${key} at ${sends}: ${where}`);
        return answer;
      };

      const all = await ask(
        { ...everything, core: true, categories: KNOWLEDGE_CATEGORIES },
        'all at once',
      );
      expect(idsOf(all.facts)).toEqual(idsOf(given));
      expect(all.images.map((i) => i.id)).toEqual(may === 'nothing' ? [] : a.images);
      expect(all.pages.map((p) => p.url)).toEqual(may === 'nothing' ? [] : a.pages);
      expect(all.website?.url ?? null).toBe(may === 'nothing' ? null : a.site);
      expect(Object.keys(all.profile ?? {}).sort()).toEqual(
        may === 'nothing' ? [] : ['legalName', 'phone'],
      );

      const core = await ask({ core: true }, 'core');
      expect(idsOf(core.facts)).toEqual(idsOf(given.filter(isCore)));

      for (const category of KNOWLEDGE_CATEGORIES) {
        const answer = await ask({ categories: [category] }, category);
        expect(idsOf(answer.facts), category).toEqual(
          idsOf(given.filter((f) => f.category === category)),
        );
      }

      const mixed = await ask(
        { ...everything, core: true, query: 'roof note', categories: KNOWLEDGE_CATEGORIES },
        'a search with everything else',
      );
      expect(idsOf(mixed.facts)).toEqual(expect.arrayContaining(idsOf(given.filter(isCore))));
      expect(mixed.facts.length > 0).toBe(may !== 'nothing');
    });

    it.each(AI_SENDS_VALUES)('at %s: searches for marks find no forbidden fact', async (sends) => {
      await setSends(sends);
      const may = allowed(reader, sends);
      const search = async (query: string) => {
        const answer = await readKnowledge(a.t.db, reader, { query });
        expectNoLeak(answer, may, `${key} at ${sends}: search ${query}`);
        return answer;
      };
      // Words that only facts the reader may not have hold.
      for (const mark of forbiddenMarks(may)) {
        expect((await search(mark)).facts, mark).toEqual([]);
      }
      await search(forbiddenMarks(may).join(' '));
      // The same search finds a marked fact that is allowed.
      for (const fact of factsOf(may).filter((f) => f.mark !== '')) {
        expect(idsOf((await search(fact.mark)).facts), fact.mark).toEqual([fact.id]);
      }
    });
  },
);

// ---------- the tool look_up_facts ----------

/** One look-up as `reader`: what the model reads back, and what the run may state. */
async function lookUp(reader: KnowledgeReader, question: string) {
  const seen: PromptFact[] = [];
  const tool = lookUpFactsTool(a.t.tenantId, seen, { reader, limit: 20 });
  const call = { toolCallId: newId(), messages: [] };
  return { output: String(await tool.execute?.({ question } as never, call)), seen };
}

describe.each(KNOWLEDGE_READERS.filter((reader) => reader.toModel).map((r) => [r.key, r] as const))(
  'the tool look_up_facts as %s',
  (key, reader) => {
    it.each(AI_SENDS_VALUES)('at %s: finds what it may have and nothing else', async (sends) => {
      await setSends(sends);
      const may = allowed(reader, sends);
      const ask = async (question: string) => {
        const found = await lookUp(reader, question);
        expectNoLeak([found.output, found.seen], may, `${key} at ${sends}: look up ${question}`);
        // No id of any fact reaches the model.
        expect(a.facts.filter((f) => found.output.includes(f.id))).toEqual([]);
        return found;
      };
      const { output, seen } = await ask('roof note');
      expect(seen).toHaveLength(Math.min(factsOf(may).length, 20));
      for (const fact of seen) expect(output).toContain(fact.content);
      for (const mark of forbiddenMarks(may)) {
        const none = await ask(mark);
        expect(none.seen, mark).toEqual([]);
        expect(none.output, mark).toMatch(/^status: ok\nNo fact of the business matches/);
      }
      for (const fact of factsOf(may).filter((f) => f.mark !== '')) {
        expect((await ask(fact.mark)).seen, fact.mark).toEqual([
          { category: fact.category, title: fact.title, content: fact.content },
        ]);
      }
    });
  },
);

describe('the tool look_up_facts for a reader without toModel', () => {
  it('cannot be built', () => {
    const others = KNOWLEDGE_READERS.filter((reader) => !reader.toModel);
    expect(others.length).toBeGreaterThan(0);
    for (const reader of others) {
      expect(() => lookUpFactsTool(a.t.tenantId, [], { reader }), reader.key).toThrow(TypeError);
    }
  });
});

// ---------- the old names and the search procedure ----------

describe.each(AI_SENDS_VALUES)('the other doors at %s', (sends) => {
  /** `coreFacts` and `retrieveKnowledge` write to leads through a model. */
  const reply = { speaksTo: 'public', toModel: true } as const;
  /** `knowledge.search` is a member's screen. */
  const screen = { speaksTo: 'members', toModel: false } as const;

  it('coreFacts', async () => {
    await setSends(sends);
    const may = allowed(reply, sends);
    const facts = await coreFacts(a.t.tenantId);
    expectNoLeak(facts, may, 'coreFacts');
    expect(idsOf(facts)).toEqual(idsOf(factsOf(may).filter(isCore)));
  });

  it('retrieveKnowledge', async () => {
    await setSends(sends);
    const may = allowed(reply, sends);
    for (const mark of forbiddenMarks(may)) {
      expect(await retrieveKnowledge(a.t.tenantId, mark), mark).toEqual([]);
    }
    const facts = await retrieveKnowledge(a.t.tenantId, 'roof note', { limit: 20 });
    expectNoLeak(facts, may, 'retrieveKnowledge');
    expect(facts.length).toBe(Math.min(factsOf(may).length, 20));
  });

  it('knowledge.search', async () => {
    await setSends(sends);
    const may = allowed(screen, sends);
    const marked = factsOf(may).filter((f) => f.mark !== '');
    for (const query of ['roof note', ...forbiddenMarks(may), ...marked.map((f) => f.mark)]) {
      const res = (await app.as(session, a.t.host).call('knowledge.search', { query })) as {
        status: number;
        data: { facts: { id: string }[] };
      };
      expect(res.status, query).toBe(200);
      expectNoLeak(res.data, may, `knowledge.search ${query}`);
      const own = marked.find((f) => f.mark === query);
      if (own !== undefined) expect(idsOf(res.data.facts), query).toEqual([own.id]);
      else if (query !== 'roof note') expect(res.data.facts, query).toEqual([]);
      else expect(res.data.facts.length, query).toBeGreaterThan(0);
    }
  });
});

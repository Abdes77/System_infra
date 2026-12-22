// KK3, the retrieval of the knowledge base (autobuild/SPEC.md Q37.7 and KK3; TKNWS08): on the
// source's retriever set (retrieval-set.ts), the expected fact is among the first five answers of
// `retrieveKnowledge` for at least 90 % of the questions (the share is printed and checked always);
// `coreFacts` is stable, capped and holds only pinned and core facts; `limit` is honoured and
// clamped; search syntax in a message neither throws nor widens the search; archived facts and
// another tenant's facts never come back. The timing case measures the p95 of `retrieveKnowledge`
// over 500 active facts and prints it always; the 30 ms target is checked only with
// `KNOWLEDGE_KPI=1` (as `INBOX_KPI` of inbox/kpi.test.ts: no timing target in `pnpm verify`).
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import { CORE_CATEGORIES, KNOWLEDGE_CATEGORIES } from '@erp/knowledge';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  coreFacts,
  DEFAULT_RETRIEVE_LIMIT,
  MAX_CORE_FACTS,
  MAX_RETRIEVE_LIMIT,
  retrieveKnowledge,
} from '../../src/knowledge/retrieve.ts';
import { FACTS, QUESTIONS, type SetFact } from './retrieval-set.ts';
import { inChange, type KnowledgeTenant, knowledgeTenant } from './support.ts';

const KPI = process.env.KNOWLEDGE_KPI === '1';
/** The p95 target of one `retrieveKnowledge` call over 500 facts, checked with `KNOWLEDGE_KPI=1`. */
const P95_TARGET_MS = 30;

/** Inserts facts as rows of the tenant (plain SQL in one change); returns their ids in order. */
async function seed(t: KnowledgeTenant, facts: readonly SetFact[]): Promise<string[]> {
  const ids = facts.map(() => newId());
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key, pinned, archived_at, position)
       select $1::uuid, f.id, case when f.origin = 'website' then f.id end, f.origin, f.category,
              f.title, f.content,
              case when f.origin = 'website' then 'a quote from the page' end,
              case when f.origin = 'website' then 'https://example.test/' end,
              case when f.origin = 'website' then 'key-' || f.id::text end,
              f.pinned, case when f.archived then now() end, f.position
         from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[],
                     $8::boolean[], $9::int[])
           as f(id, origin, category, title, content, pinned, archived, position)`,
      [
        tx.tenantId,
        ids,
        facts.map((f) => f.origin),
        facts.map((f) => f.category),
        facts.map((f) => f.title),
        facts.map((f) => f.content),
        facts.map((f) => f.pinned === true),
        facts.map((f) => f.archived === true),
        facts.map((f) => f.position ?? 0),
      ],
    ),
  );
  return ids;
}

const titles = (facts: readonly { title: string }[]) => facts.map((fact) => fact.title);

const percentile = (values: readonly number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
};

/** 500 active facts in every category, with the words of the set's questions spread among them. */
function manyFacts(): SetFact[] {
  const things = ['roof', 'gutter', 'skylight', 'shingle', 'siding', 'window', 'deck', 'fence'];
  const towns = ['Lakewood', 'Golden', 'Arvada', 'Denver', 'Boulder', 'Aurora', 'Littleton'];
  const work = ['repair', 'replacement', 'inspection', 'cleaning', 'installation', 'storm damage'];
  const origins = ['manual', 'import', 'website'] as const;
  return Array.from({ length: 500 }, (_, i) => {
    const thing = things[i % things.length];
    const town = towns[i % towns.length];
    const job = work[i % work.length];
    return {
      category: KNOWLEDGE_CATEGORIES[i % KNOWLEDGE_CATEGORIES.length] as SetFact['category'],
      title: `${thing} ${job} ${i}`,
      content:
        `We do ${thing} ${job} in ${town}; crews are licensed and insured, the work has a ` +
        `${(i % 10) + 1}-year warranty and payment plans start at $${100 + i} a month.`,
      origin: origins[i % origins.length] as SetFact['origin'],
      position: Math.floor(i / KNOWLEDGE_CATEGORIES.length),
    };
  });
}

let a: KnowledgeTenant;
let b: KnowledgeTenant;
let capped: KnowledgeTenant;
let big: KnowledgeTenant;
/** The ids of tenant A's facts by title. */
const idOf = new Map<string, string>();

beforeAll(async () => {
  [a, b, capped, big] = await Promise.all([
    knowledgeTenant('kra'),
    knowledgeTenant('krb'),
    knowledgeTenant('krc'),
    knowledgeTenant('krk'),
  ]);
  const ids = await seed(a, FACTS);
  for (const [i, fact] of FACTS.entries()) idOf.set(fact.title, ids[i] as string);
  // Tenant B holds facts with the same words as tenant A's.
  await seed(b, [
    {
      category: 'financing',
      title: 'Payment plans',
      content: 'SECRET financing of another business.',
      origin: 'manual',
    },
    {
      category: 'services',
      title: 'Metal roofs',
      content: 'SECRET metal roofs elsewhere.',
      origin: 'manual',
    },
    {
      category: 'faq',
      title: 'Gutters',
      content: 'SECRET we clean and replace gutters.',
      origin: 'manual',
      pinned: true,
    },
  ]);
  // More core facts than `coreFacts` returns: 35 manual and 35 website services facts, a pinned
  // fact of a category outside the core, one outside the core and not pinned, one archived.
  await seed(capped, [
    ...Array.from(
      { length: 35 },
      (_, i): SetFact => ({
        category: 'services',
        title: `Website service ${i}`,
        content: 'From the site.',
        origin: 'website',
        position: i,
      }),
    ),
    ...Array.from(
      { length: 35 },
      (_, i): SetFact => ({
        category: 'services',
        title: `Manual service ${i}`,
        content: 'Written by hand.',
        origin: i % 2 === 0 ? 'manual' : 'import',
        position: i,
      }),
    ),
    {
      category: 'faq',
      title: 'Pinned answer',
      content: 'Always there.',
      origin: 'manual',
      pinned: true,
    },
    { category: 'faq', title: 'Plain answer', content: 'Only on demand.', origin: 'manual' },
    {
      category: 'hours',
      title: 'Old hours',
      content: 'No longer true.',
      origin: 'manual',
      archived: true,
    },
  ]);
  await seed(big, manyFacts());
}, 60_000);

describe('retrieveKnowledge on the retrieval set (KK3)', () => {
  it('has the expected fact among the first five for at least 90 % of the questions', async () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(25);
    const misses: string[] = [];
    for (const { question, expected } of QUESTIONS) {
      expect(idOf.has(expected)).toBe(true);
      const found = await retrieveKnowledge(a.tenantId, question);
      if (!found.slice(0, 5).some((fact) => fact.id === idOf.get(expected))) {
        misses.push(`${question} -> ${titles(found).join(', ') || '(nothing)'}`);
      }
    }
    const share = (QUESTIONS.length - misses.length) / QUESTIONS.length;
    console.log(
      `KK3 retrieval: expected fact in the first 5 for ${QUESTIONS.length - misses.length} of ` +
        `${QUESTIONS.length} questions (${(share * 100).toFixed(1)} %)` +
        (misses.length > 0 ? `; missed: ${misses.join(' | ')}` : ''),
    );
    expect(share).toBeGreaterThanOrEqual(0.9);
  });

  it('returns id, category, title and content only, best match first', async () => {
    const found = await retrieveKnowledge(a.tenantId, 'Do you install metal roofs?');
    expect(found[0]?.title).toBe('Metal roofs');
    for (const fact of found) {
      expect(Object.keys(fact).sort()).toEqual(['category', 'content', 'id', 'title']);
    }
    // A fact with both signals leads.
    const both = await retrieveKnowledge(
      a.tenantId,
      'what warranty do you give on a metal roof replacement',
    );
    expect(both[0]?.title).toBe('Workmanship warranty');
    expect(titles(both)).toContain('Metal roofs');
    // By asked category alone: "pay monthly" shares no word with the financing fact.
    expect(titles(await retrieveKnowledge(a.tenantId, 'can I pay monthly?'))).toEqual([
      'Payment plans',
    ]);
    // Hand-written before website facts of equal relevance.
    const faq = titles(await retrieveKnowledge(a.tenantId, 'replace')).filter(
      (title) => title === 'Gutters' || title === 'Skylights',
    );
    expect(faq).toEqual(['Gutters', 'Skylights']);
  });

  it('returns nothing for a message with nothing to look up', async () => {
    expect(await retrieveKnowledge(a.tenantId, 'ok thanks!')).toEqual([]);
    expect(await retrieveKnowledge(a.tenantId, '?!')).toEqual([]);
    expect(await retrieveKnowledge(a.tenantId, '')).toEqual([]);
  });
});

describe('retrieveKnowledge limit', () => {
  it('honours the limit and clamps it to 1..20', async () => {
    const many = 'roof gutter skylight warranty licensed payment';
    expect(DEFAULT_RETRIEVE_LIMIT).toBe(8);
    expect(MAX_RETRIEVE_LIMIT).toBe(20);
    expect(await retrieveKnowledge(big.tenantId, many)).toHaveLength(8);
    expect(await retrieveKnowledge(big.tenantId, many, { limit: 3 })).toHaveLength(3);
    expect(await retrieveKnowledge(big.tenantId, many, { limit: 20 })).toHaveLength(20);
    expect(await retrieveKnowledge(big.tenantId, many, { limit: 100 })).toHaveLength(20);
    expect(await retrieveKnowledge(big.tenantId, many, { limit: 0 })).toHaveLength(1);
    expect(await retrieveKnowledge(big.tenantId, many, { limit: -5 })).toHaveLength(1);
    expect(await retrieveKnowledge(big.tenantId, many, { limit: 2.7 })).toHaveLength(2);
    expect(
      await retrieveKnowledge(a.tenantId, 'gutters skylights roofs warranty financing hours', {
        limit: 2,
      }),
    ).toHaveLength(2);
    // The first n of a larger limit are the answer of limit n.
    const twenty = await retrieveKnowledge(big.tenantId, many, { limit: 20 });
    expect(await retrieveKnowledge(big.tenantId, many, { limit: 5 })).toEqual(twenty.slice(0, 5));
  });
});

describe('retrieveKnowledge and search syntax', () => {
  it('neither throws nor widens the search', async () => {
    const same: [string, string][] = [
      ['metal & !roofs', 'metal roofs'],
      ['metal:* | roofs:*', 'metal roofs'],
      [`'metal' "roofs"`, 'metal roofs'],
      ['\\metal\\ roofs\\\\', 'metal roofs'],
      ['metal) | (roofs', 'metal roofs'],
      [
        "gutters'; drop table tenant.knowledge_items; --",
        'gutters drop table tenant knowledge items',
      ],
      ['skylight:*A & !(gutters <-> replace)', 'skylight gutters replace'],
    ];
    for (const [syntax, words] of same) {
      const found = await retrieveKnowledge(a.tenantId, syntax);
      expect(found).toEqual(await retrieveKnowledge(a.tenantId, words));
    }
    // Operators and one- or two-letter words alone leave nothing to search for.
    for (const text of ['a & b | !c:*', 'a:b <-> c', "'", '\\', ')', '"', '!:*&|()<->']) {
      expect(await retrieveKnowledge(a.tenantId, text)).toEqual([]);
    }
    // "roof" is a prefix (it finds "roofs" and "roofing"), never a pattern that matches all.
    const roof = titles(await retrieveKnowledge(a.tenantId, 'roof & | ! :* (((', { limit: 20 }));
    expect(roof.length).toBeGreaterThan(0);
    expect(roof.length).toBeLessThan(FACTS.length - 1);
    expect(roof).not.toContain('Office hours');
  });
});

describe('what retrieval never returns', () => {
  it('never returns an archived fact', async () => {
    const archived = idOf.get('Chimney sweeping');
    for (const text of ['Do you do chimney sweeping?', 'chimney', 'longer offered', 'services']) {
      const found = await retrieveKnowledge(a.tenantId, text, { limit: 20 });
      expect(found.map((fact) => fact.id)).not.toContain(archived);
    }
    expect(await retrieveKnowledge(a.tenantId, 'chimney')).toEqual([]);
    expect((await coreFacts(a.tenantId)).map((fact) => fact.id)).not.toContain(archived);
    expect(titles(await coreFacts(capped.tenantId))).not.toContain('Old hours');
  });

  it("never returns another tenant's facts with the same words", async () => {
    for (const text of ['metal roofs financing', 'Do you clean gutters?', 'SECRET', 'replace']) {
      const found = await retrieveKnowledge(a.tenantId, text, { limit: 20 });
      expect(JSON.stringify(found)).not.toContain('SECRET');
      for (const fact of found) expect([...idOf.values()]).toContain(fact.id);
    }
    expect(JSON.stringify(await coreFacts(a.tenantId))).not.toContain('SECRET');
    const elsewhere = await retrieveKnowledge(b.tenantId, 'metal roofs financing gutters');
    expect(titles(elsewhere).sort()).toEqual(['Gutters', 'Metal roofs', 'Payment plans']);
    expect(elsewhere.every((fact) => fact.content.startsWith('SECRET'))).toBe(true);
  });
});

describe('coreFacts', () => {
  it('returns the pinned and core facts in one stable display order', async () => {
    const first = await coreFacts(a.tenantId);
    expect(titles(first)).toEqual([
      'Services',
      'Metal roofs',
      'Service area',
      'Office hours',
      'License and insurance',
      'Workmanship warranty',
      'Payment plans',
      // Pinned, of a category outside the core.
      'Owner',
    ]);
    expect(first.find((fact) => fact.title === 'Owner')?.pinned).toBe(true);
    expect(first.find((fact) => fact.title === 'Services')?.pinned).toBe(false);
    expect(first.find((fact) => fact.title === 'Service area')?.origin).toBe('import');
    for (const fact of first) {
      expect(Object.keys(fact).sort()).toEqual([
        'category',
        'content',
        'id',
        'origin',
        'pinned',
        'title',
      ]);
      expect(fact.pinned || CORE_CATEGORIES.includes(fact.category)).toBe(true);
    }
    // Same rows, same list, same bytes.
    expect(JSON.stringify(await coreFacts(a.tenantId))).toBe(JSON.stringify(first));
  });

  it('returns at most 60, website after manual and import within a category, pinned kept', async () => {
    const first = await coreFacts(capped.tenantId);
    expect(MAX_CORE_FACTS).toBe(60);
    expect(first).toHaveLength(60);
    expect(JSON.stringify(await coreFacts(capped.tenantId))).toBe(JSON.stringify(first));
    // In display order: category, then manual and import before website.
    for (let i = 1; i < first.length; i++) {
      const [before, after] = [first[i - 1], first[i]];
      const rank = (c: string) => (KNOWLEDGE_CATEGORIES as readonly string[]).indexOf(c);
      expect(rank(before?.category ?? '')).toBeLessThanOrEqual(rank(after?.category ?? ''));
      if (before?.category === after?.category && before?.origin === 'website') {
        expect(after?.origin).toBe('website');
      }
    }
    const t = titles(first);
    // Every hand-written and imported services fact, then the website ones by position, cut at 60.
    expect(t.slice(0, 35)).toEqual(Array.from({ length: 35 }, (_, i) => `Manual service ${i}`));
    expect(t.slice(35, 59)).toEqual(Array.from({ length: 24 }, (_, i) => `Website service ${i}`));
    // The pinned fact of a category outside the core survives the cap; the plain one is left out.
    expect(t[59]).toBe('Pinned answer');
    expect(t).not.toContain('Plain answer');
    expect(first.every((fact) => fact.pinned || CORE_CATEGORIES.includes(fact.category))).toBe(
      true,
    );
  });
});

describe(`retrieveKnowledge timing over 500 facts (${KPI ? 'KK3 target' : 'measured only'})`, () => {
  it('measures the p95 of 50 questions after 5 warm-up calls', async () => {
    const [{ n }] = await big.db.read((tx) =>
      tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.knowledge_items
          where tenant_id = $1::uuid and archived_at is null`,
        [tx.tenantId],
      ),
    );
    expect(Number(n)).toBe(500);
    const questions = QUESTIONS.map((q) => q.question);
    // Warm-up: connections and plans; not measured.
    for (let i = 0; i < 5; i++) {
      await retrieveKnowledge(big.tenantId, questions[i % questions.length] as string);
    }
    const timings: number[] = [];
    let returned = 0;
    for (let i = 0; i < 50; i++) {
      // Every measured call asks a question the warm-up did not, in a different order each round.
      const question = `${questions[(i + 5) % questions.length]} ${i < questions.length ? '' : 'roof'}`;
      const started = performance.now();
      const found = await retrieveKnowledge(big.tenantId, question);
      timings.push(performance.now() - started);
      returned += found.length;
    }
    const p95 = percentile(timings, 95);
    console.log(
      `KK3 retrieval timing over ${n} facts: p95 ${p95.toFixed(1)} ms, median ` +
        `${percentile(timings, 50).toFixed(1)} ms, max ${Math.max(...timings).toFixed(1)} ms over ` +
        `${timings.length} questions (target ${P95_TARGET_MS} ms${KPI ? '' : ', checked with KNOWLEDGE_KPI=1'})`,
    );
    expect(timings).toHaveLength(50);
    expect(returned).toBeGreaterThan(0);
    if (KPI) expect(p95).toBeLessThanOrEqual(P95_TARGET_MS);
  }, 60_000);
});

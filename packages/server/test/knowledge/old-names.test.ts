// What `coreFacts`, `retrieveKnowledge` and `knowledge.search` answer, recorded from the code as it
// was before TWS5S06 gives them new bodies (step TWS5S01; Q45.506): while every fact is public the
// new bodies answer the same, byte for byte. Each case is `JSON.stringify` of an answer with every
// fact id replaced by `#<index of the fact>`, so order, key order and every value count.
// `KNOWLEDGE_RECORD=1 pnpm test <this file>` writes `old-names.recorded.json`; without it the test
// only compares, and fails when the file is missing or holds a case the test does not run.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitVersion } from '@erp/config/server';
import { closeConnections, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { coreFacts, retrieveKnowledge } from '../../src/knowledge/retrieve.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { FACTS, QUESTIONS, type SetFact } from './retrieval-set.ts';
import { inChange, type KnowledgeTenant, knowledgeTenant, seedFacts, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const RECORD = process.env.KNOWLEDGE_RECORD === '1';
const FILE = fileURLToPath(new URL('./old-names.recorded.json', import.meta.url));
const recorded: Record<string, string> =
  !RECORD && existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};

/**
 * 35 services facts whose positions fall while their ids rise, five to a position, so that both the
 * position and the id decide which of them a cut keeps.
 */
const services = (title: string, origin: (i: number) => SetFact['origin']) =>
  Array.from(
    { length: 35 },
    (_, i): SetFact => ({
      category: 'services',
      title: `${title} ${i}`,
      content: `${title} work, number ${i}.`,
      origin: origin(i),
      position: Math.floor((34 - i) / 5),
    }),
  );

/**
 * More core facts than `coreFacts` returns: website, manual and import facts, a pinned fact outside
 * the core, one not pinned, archived ones. Then more word matches than one look-up reads: 110 equal
 * matches of "zinc" whose best places in display order are the last ids, and after them (the last
 * id) a better match.
 */
const CAPPED: readonly SetFact[] = [
  ...services('Website service', () => 'website'),
  ...services('Manual service', (i) => (i % 2 === 0 ? 'manual' : 'import')),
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
  {
    category: 'services',
    title: 'Old service',
    content: 'Service work no longer offered.',
    origin: 'manual',
    pinned: true,
    archived: true,
  },
  ...Array.from(
    { length: 110 },
    (_, i): SetFact => ({
      category: 'faq',
      title: 'Zinc strips',
      content: 'Zinc strips against moss.',
      origin: i % 8 === 0 ? 'website' : 'manual',
      position: 109 - i,
    }),
  ),
  { category: 'faq', title: 'Zinc zinc', content: 'Zinc, zinc and more zinc.', origin: 'website' },
];
/**
 * The first id of a tied position at each cut (the 24th website service of `coreFacts`, the sixth
 * manual service of an asked category). `beforeAll` rewrites these rows, so that the order the
 * table hands rows out is not the order of the ids and only the id in the query decides.
 */
const REWRITTEN = [10, 35 + 25];

/**
 * Core facts of four categories, seeded in another order than the display order, of all three
 * origins: the cut of `coreFacts` falls inside `licenses`, among its manual and import facts, so
 * that the order of the categories and the equal standing of manual and import facts decide it.
 */
const MIXED: readonly SetFact[] = (
  [
    ['financing', 20],
    ['licenses', 20],
    ['hours', 30],
    ['service_area', 25],
  ] as const
).flatMap(([category, length]) =>
  Array.from(
    { length },
    (_, i): SetFact => ({
      category,
      title: `Fact ${i} of ${category}`,
      content: `Number ${i}.`,
      origin: (['website', 'manual', 'import'] as const)[i % 3] as SetFact['origin'],
    }),
  ),
);

const LIMITS = [1, 3, 20, 100, 0, -5, 2.7];
/** Six questions of the set, asked with every limit: by word, by asked category and by both. */
const LIMITED = [
  'Do you install metal roofs?',
  'can I pay monthly?',
  'what warranty do you give on a metal roof replacement',
  'replace',
  'Do you work in Arvada?',
  'Will you put in new skylights when you redo my roof?',
];
/**
 * A message longer than what is read: `gaf` ends at character 4,000, so one character less loses
 * the word and one more reads `gafx`. Words that must not be read follow.
 */
const LONG = [
  'Do you install metal roofs? '.padEnd(3996, 'the '),
  ' gafx gutters financing hours warranty reviews ',
]
  .join('')
  .padEnd(5000, 'and ');
const ODD: [string, string][] = [
  ['empty', ''],
  ['marks only', '?!'],
  ['nothing to look up', 'ok thanks!'],
  ['search syntax', 'roof & | ! :* ((('],
  ['5000 characters', LONG],
  ['archived fact', 'Do you do chimney sweeping?'],
  ['words of an archived fact', 'no longer offered'],
];
/** Asked of the capped tenant: many matches, many facts of one asked category, archived ones. */
const CAPPED_QUESTIONS = [
  'zinc',
  'What services do you have?',
  'What are your hours?',
  'Manual service work',
  'service',
  'do you offer anything no longer true',
];
const SEARCHED = [
  'Do you install metal roofs?',
  'can I pay monthly?',
  'what warranty do you give on a metal roof replacement',
  'replace',
  'What are your hours?',
];

const app = testApp();
/** Publishes the CRM template in the tenant and gives its owner and member their roles. */
async function withRoles(t: KnowledgeTenant): Promise<void> {
  const crm = readTemplate(join(templatesDir, 'crm')) as { id: string };
  const actor = { userId: null, staffId: null, requestId: 'old-names-seed' };
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  await commitVersion(t.db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: seeded.version }],
    doc: { schemaVersion: 1, objects: [] },
  });
  await setUserRoles(t.db, actor, t.userId, [ROLE_IDS.admin]);
  const member = await signInAs(t.memberEmails[0] as string, t.host);
  await setUserRoles(t.db, actor, member.userId, [ROLE_IDS.sales]);
  sessions.member = member;
}

let facts: KnowledgeTenant;
let capped: KnowledgeTenant;
let mixed: KnowledgeTenant;
let empty: KnowledgeTenant;
let factIds: string[];
let cappedIds: string[];
let mixedIds: string[];
const sessions = {} as Record<'administrator' | 'member', TestSession>;
let cappedOwner: TestSession;
/** A workspace without `knowledge.core`. */
let plain: { host: string; session: TestSession };

/** The answer as recorded: every id of a seeded fact replaced by its index. */
function shown(answer: unknown, ids: readonly string[]): string {
  let text = JSON.stringify(answer);
  for (const [i, id] of ids.entries()) text = text.replaceAll(id, `#${i}`);
  return text;
}

async function search(session: TestSession, host: string, input: unknown) {
  return (await app.as(session, host).call('knowledge.search', input)) as {
    status: number;
    data: { code?: string };
  };
}

async function answered(session: TestSession, host: string, input: unknown, ids: string[]) {
  const res = await search(session, host, input);
  if (res.status !== 200) throw new Error(`knowledge.search answered ${res.status}`);
  return shown(res.data, ids);
}

const cases = new Map<string, () => Promise<string>>();

for (const [name, tenant, ids] of [
  ['facts', () => facts, () => factIds],
  ['capped', () => capped, () => cappedIds],
  ['mixed', () => mixed, () => mixedIds],
  ['empty', () => empty, () => [] as string[]],
] as const) {
  cases.set(`coreFacts ${name}`, async () => shown(await coreFacts(tenant().tenantId), ids()));
}
const retrieval = (name: string, query: string, limit?: number) =>
  cases.set(name, async () =>
    shown(
      await retrieveKnowledge(facts.tenantId, query, limit === undefined ? {} : { limit }),
      factIds,
    ),
  );
const cappedRetrieval = (name: string, query: string, limit?: number) =>
  cases.set(name, async () =>
    shown(
      await retrieveKnowledge(capped.tenantId, query, limit === undefined ? {} : { limit }),
      cappedIds,
    ),
  );
for (const { question } of QUESTIONS) retrieval(`retrieve facts: ${question}`, question);
for (const question of LIMITED) {
  for (const limit of LIMITS) {
    retrieval(`retrieve facts: ${question} limit=${limit}`, question, limit);
  }
}
for (const [name, query] of ODD) retrieval(`retrieve facts, ${name}`, query);
for (const question of CAPPED_QUESTIONS) {
  cappedRetrieval(`retrieve capped: ${question}`, question);
  cappedRetrieval(`retrieve capped: ${question} limit=20`, question, 20);
}
// More than 20 facts match: a limit above the maximum is cut to it.
cappedRetrieval('retrieve capped: zinc limit=100', 'zinc', 100);
// No number of facts: the default limit, neither the least nor the most.
for (const limit of [Number.NaN, Number.POSITIVE_INFINITY]) {
  cappedRetrieval(`retrieve capped: zinc limit=${limit}`, 'zinc', limit);
}
// Several asked categories, each with more facts than one may add.
cases.set('retrieve mixed: hours, licenses and financing limit=20', async () =>
  shown(
    await retrieveKnowledge(
      mixed.tenantId,
      'When are you open, are you insured and can I pay monthly?',
      { limit: 20 },
    ),
    mixedIds,
  ),
);
cases.set('retrieve empty: What are your hours?', async () =>
  shown(await retrieveKnowledge(empty.tenantId, 'What are your hours?'), []),
);
for (const who of ['administrator', 'member'] as const) {
  for (const query of SEARCHED) {
    for (const limit of [undefined, 1]) {
      const input = limit === undefined ? { query } : { query, limit };
      cases.set(`search ${who}: ${query}${limit === undefined ? '' : ` limit=${limit}`}`, () =>
        answered(sessions[who], facts.host, input, factIds),
      );
    }
  }
}
for (const limit of [undefined, 20]) {
  cases.set(`search capped: zinc${limit === undefined ? '' : ` limit=${limit}`}`, () =>
    answered(cappedOwner, capped.host, { query: 'zinc', limit }, cappedIds),
  );
}
for (const query of [SEARCHED[0], SEARCHED[1]]) {
  cases.set(`search without knowledge.core: ${query}`, async () => {
    const res = await search(plain.session, plain.host, { query });
    return JSON.stringify({ status: res.status, code: res.data.code });
  });
}

beforeAll(async () => {
  [facts, capped, mixed, empty] = await Promise.all([
    knowledgeTenant('kof', 1),
    knowledgeTenant('koc'),
    knowledgeTenant('kom'),
    knowledgeTenant('koe'),
  ]);
  factIds = await seedFacts(facts, FACTS);
  cappedIds = await seedFacts(capped, CAPPED);
  mixedIds = await seedFacts(mixed, MIXED);
  // Ties fall by id: the ids rise in the order of the facts, in every run.
  for (const ids of [factIds, cappedIds, mixedIds]) expect([...ids].sort()).toEqual(ids);
  await inChange(capped.db, (tx) =>
    tx.query(
      `update tenant.knowledge_items set title = title
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, REWRITTEN.map((i) => cappedIds[i])],
    ),
  );
  await withRoles(facts);
  sessions.administrator = await signInAs(facts.email, facts.host);
  cappedOwner = await signInAs(capped.email, capped.host);
  const email = `${unique('p')}@knowledge.test`;
  const tenant = await seedTenant({ subdomain: unique('kop'), plan: 'standard', users: [email] });
  plain = { host: tenant.host, session: await signInAs(email, tenant.host) };
}, 120_000);

const answers: Record<string, string> = {};

afterAll(() => {
  if (!RECORD) return;
  const missing = [...cases.keys()].filter((name) => !(name in answers));
  if (missing.length > 0) throw new Error(`not recorded, ${missing.length} cases did not run`);
  const inOrder = Object.fromEntries([...cases.keys()].map((name) => [name, answers[name]]));
  writeFileSync(FILE, `${JSON.stringify(inOrder, null, 2)}\n`);
});

describe('the answers of the old names', () => {
  it.skipIf(RECORD)('the recording holds exactly the cases run here', () => {
    expect(existsSync(FILE), 'the recording is missing').toBe(true);
    expect(Object.keys(recorded)).toEqual([...cases.keys()]);
  });

  it('signs in an administrator and a plain member', async () => {
    const administrator = await app
      .as(sessions.administrator, facts.host)
      .call('knowledge.items.list', {});
    const member = await app.as(sessions.member, facts.host).call('knowledge.items.list', {});
    expect([administrator.status, member.status]).toEqual([200, 403]);
  });

  it.each([...cases.keys()])('%s', async (name) => {
    const answer = await (cases.get(name) as () => Promise<string>)();
    answers[name] = answer;
    if (!RECORD) expect(answer).toBe(recorded[name]);
  });
});

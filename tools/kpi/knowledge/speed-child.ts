// The child processes of TWS5-SPEED (tws5-speed.mjs), started as
// `node --import tsx tools/kpi/knowledge/speed-child.ts <mode> <tenants>` with every database URL
// pointed at the measurement's own database (any other is refused). Each prints `RESULT {json}`.
// Modes:
//
//   load     the tenants `kws-<n>`, all on a plan with `knowledge.core`: 500 active facts of the
//            shape of `manyFacts()` in packages/server/test/knowledge/retrieve.test.ts (100 of them
//            internal), 10 archived ones, a website of 5 pages, a profile; every third has a row
//            of `ai.sends` (`off`, `public`, `all` in turn); every tenth has 200 pages and 100
//            pictures, the most an answer holds.
//   measure  after 50 calls to warm up, 2,000 calls of `readKnowledge`, one after another, the five
//            asks in turn, each for a random tenant and a random reader; then the plans of the
//            statements of one tenant.
//
// The random numbers are repeatable, made in SQL as in tools/perf/seed.ts.
import { performance } from 'node:perf_hooks';
import { newId } from '../../../packages/db/src/id.ts';
import type { TenantDb } from '../../../packages/db/src/index.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import {
  KNOWLEDGE_CATEGORIES,
  PROFILE_FIELDS,
  type ProfileValues,
} from '../../../packages/knowledge/src/index.ts';
import {
  type KnowledgeAnswer,
  type KnowledgeAsk,
  MAX_CORE_FACTS,
  MAX_IMAGES_READ,
  MAX_PAGES_READ,
  MAX_SEARCH_LIMIT,
  readKnowledge,
} from '../../../packages/server/src/knowledge/read.ts';
import { KNOWLEDGE_READERS } from '../../../packages/server/src/knowledge/readers.ts';
import {
  AI_SENDS,
  AI_SENDS_VALUES,
  KNOWLEDGE_MODULE,
} from '../../../packages/server/src/knowledge/settings.ts';
import { RUNTIME_TTL_MS } from '../../../packages/server/src/middleware/tenant-state.ts';
import { ACTIVE_FACTS, ASKS, assertOwnDatabase, CALLS, SHARED_INDEX } from './tws5-speed.mjs';

const PLAN = 'kws-speed';
const WARM_UP = 50;
const ARCHIVED_FACTS = 10;
const CONNECTIONS = 4;
/** One tenant in this many has the most pages and pictures an answer holds. */
const LARGE_EVERY = 10;

const THINGS = ['roof', 'gutter', 'skylight', 'shingle', 'siding', 'window', 'deck', 'fence'];
const TOWNS = ['Lakewood', 'Golden', 'Arvada', 'Denver', 'Boulder', 'Aurora', 'Littleton'];
const WORK = ['repair', 'replacement', 'inspection', 'cleaning', 'installation', 'storm damage'];

const isLarge = (n: number) => n % LARGE_EVERY === 0;
/** The setting of every third tenant; null: no row. */
const sendsOf = (n: number) => (n % 3 === 0 ? AI_SENDS_VALUES[(n / 3) % 3] : null);

// ---------- load ----------

const texts = (list: readonly string[]) => `array[${list.map((t) => `'${t}'`).join(',')}]`;
const pick = (list: readonly string[]) => `(${texts(list)})[1 + g.i % ${list.length}]`;

/** `$1` the tenant, `$2` its website, `$3` the website's address. */
const FACTS_INSERT = `
  insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title, content,
         quote, page_url, key, taken_at, position, audience, archived_at)
  select $1::uuid, gen_random_uuid(), case when f.site then $2::uuid end, f.origin, f.category,
         f.thing || ' ' || f.job || ' ' || g.i,
         'We do ' || f.thing || ' ' || f.job || ' in ' || f.town || '; crews are licensed and ' ||
           'insured, the work has a ' || (g.i % 10 + 1) || '-year warranty and payment plans ' ||
           'start at $' || (100 + g.i) || ' a month.',
         case when f.site then 'We do ' || f.thing || ' ' || f.job || ' in ' || f.town end,
         case when f.site then $3::text || 'page-' || g.i % 5 end,
         case when f.site then 'key-' || g.i end,
         case when f.site then now() end,
         g.i / ${KNOWLEDGE_CATEGORIES.length},
         case when g.i < ${ACTIVE_FACTS} and g.i % 5 = 4 then 'internal' else 'public' end,
         case when g.i >= ${ACTIVE_FACTS} then now() end
    from generate_series(0, ${ACTIVE_FACTS + ARCHIVED_FACTS - 1}) as g(i)
   cross join lateral (
         select ${pick(THINGS)} as thing, ${pick(TOWNS)} as town, ${pick(WORK)} as job,
                ${pick(['manual', 'import', 'website'])} as origin, g.i % 3 = 2 as site,
                ${pick(KNOWLEDGE_CATEGORIES)} as category) as f`;

/** `$1` the tenant, `$2` its website, `$3` the address, `$4` how many. */
const PAGES_INSERT = `
  insert into tenant.knowledge_crawl_pages
         (tenant_id, source_id, url_hash, url, state, depth, fetched_at)
  select $1::uuid, $2::uuid, encode(sha256(convert_to(p.url, 'UTF8')), 'hex'), p.url,
         case when g.i % 2 = 0 then 'read' else 'unchanged' end, 1, now()
    from generate_series(0, $4::int - 1) as g(i)
   cross join lateral (select $3::text || 'page-' || g.i as url) as p`;

/** `$1` the tenant, `$2` the logo's id, `$3` the website's address. */
const PICTURES_INSERT = `
  insert into tenant.knowledge_images
         (tenant_id, id, source, page_url, object_key, sha256, width, height, role, alt)
  select $1::uuid, case when g.i = 0 then $2::uuid else gen_random_uuid() end, 'website',
         $3::text || 'page-' || g.i, 'knowledge/' || g.i || '.jpg',
         encode(sha256(convert_to($1::text || g.i, 'UTF8')), 'hex'), 400 + g.i, 300,
         case when g.i = 0 then 'logo' else 'photo' end, 'A finished roof, picture ' || g.i
    from generate_series(0, ${MAX_IMAGES_READ - 1}) as g(i)`;

const OPEN = [{ open: '08:00', close: '17:00' }];
const profileValues = (host: string, logoId: string): ProfileValues => ({
  names: ['Summit Roofing', 'Summit Roofing and Gutters'],
  legalName: 'Summit Roofing LLC',
  registerNumber: '20181234567',
  vatNumber: 'US123456789',
  address: {
    lines: ['12 Main Street'],
    postalCode: '80226',
    city: 'Lakewood',
    region: 'CO',
    country: 'US',
  },
  phone: '+1 303 555 0100',
  email: 'office@example.test',
  hours: {
    monday: OPEN,
    tuesday: OPEN,
    wednesday: OPEN,
    thursday: OPEN,
    friday: OPEN,
    saturday: [],
    sunday: [],
  },
  languages: ['en', 'es'],
  colors: ['#1f4e79', '#f2a900'],
  logoId,
  social: [`https://social.example.test/${host}`],
});

async function load(tenants: number) {
  const numbers = Array.from({ length: tenants }, (_, n) => n);
  const ids = numbers.map(() => newId());
  await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query(`insert into platform.plans (key, name) values ($1, $1)`, [PLAN]);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       values ($1, 'core'), ($1, 'knowledge.core')`,
      [PLAN],
    );
    await c.query(
      `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select t.id, 'Summit Roofing ' || t.n, 'kws-' || t.n, d.region, d.id, $2
         from unnest($1::uuid[]) with ordinality as t(id, n)
         join platform.databases as d on d.id = 'main'`,
      [ids, PLAN],
    );
    await c.query('commit');
  });

  const at = new Date().toISOString();
  const [index] = await withConn('migrator', 'tenant', (c) =>
    c.query<{ made: string }>(`select pg_get_indexdef('tenant.${SHARED_INDEX}'::regclass) as made`),
  );
  if (!index) throw new Error(`there is no index ${SHARED_INDEX}`);
  await withConn('migrator', 'tenant', (c) => c.query(`drop index tenant.${SHARED_INDEX}`));

  const open = numbers.values();
  const loadSome = () =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('set synchronous_commit = off');
      for (const n of open) {
        const [tenantId, sourceId, logoId] = [ids[n] as string, newId(), newId()];
        const host = `kws-${n}.example.test`;
        const url = `https://${host}/`;
        const sends = sendsOf(n);
        const values = profileValues(host, logoId);
        const fields = Object.entries(values).map(([k, value]) => [
          k,
          { value, from: 'website', url, at },
        ]);
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await c.query(
          `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
           values ($1::uuid, $2::uuid, $3, $4, 'ready')`,
          [tenantId, sourceId, url, host],
        );
        await c.query(FACTS_INSERT, [tenantId, sourceId, url]);
        const pages = isLarge(n) ? MAX_PAGES_READ : 5;
        await c.query(PAGES_INSERT, [tenantId, sourceId, url, pages]);
        if (isLarge(n)) await c.query(PICTURES_INSERT, [tenantId, logoId, url]);
        await c.query(
          `insert into tenant.knowledge_profile (tenant_id, fields) values ($1::uuid, $2::jsonb)`,
          [tenantId, JSON.stringify(Object.fromEntries(fields))],
        );
        if (sends) {
          await c.query(
            `insert into tenant.module_settings (tenant_id, module, key, value)
             values ($1::uuid, $2, $3, $4::jsonb)`,
            [tenantId, KNOWLEDGE_MODULE, AI_SENDS, JSON.stringify(sends)],
          );
        }
        await c.query('commit');
      }
    });
  await Promise.all(Array.from({ length: CONNECTIONS }, loadSome));

  await withConn('migrator', 'tenant', async (c) => {
    await c.query(`set maintenance_work_mem = '1GB'`);
    await c.query(index.made);
    // With `vacuum`, so that the server does not start one of its own during the calls.
    await c.query('vacuum (analyze)');
  });
  return { tenants };
}

// ---------- measure ----------

/** `askOf(name, k * QUESTION_STEP)` asks question k, of at most `QUESTIONS`. */
const QUESTION_STEP = 336;
const QUESTIONS = 4;

type AskName = 'empty' | 'core' | 'search' | 'categories' | 'everything';
type Statement = { text: string; params: readonly unknown[] };

/** The tenant's handle; every statement of a call is put into `seen`. */
function watched(db: TenantDb, seen: Statement[]): TenantDb {
  return {
    ...db,
    read: (fn) =>
      db.read((tx) =>
        fn({
          ...tx,
          query: (text, params = []) => {
            seen.push({ text, params });
            return tx.query(text, params);
          },
        }),
      ),
  };
}

function askOf(name: AskName, r: number): KnowledgeAsk {
  const of = <T>(list: readonly T[], salt: number) => list[Math.floor(r / salt) % list.length] as T;
  const work = `${of(THINGS, 1)} ${of(WORK, 8)}`;
  const questions = [
    `Do you offer ${work} in ${of(TOWNS, 48)}?`,
    `How much does a ${work} cost, and is there a warranty?`,
    `We need ${work} near ${of(TOWNS, 48)}, can we pay monthly?`,
  ];
  // Words no fact has and a number only one fact of a tenant has: for rare words an index of the
  // words alone looks cheapest to the planner. Not in the largest ask, which they make smaller.
  if (name === 'search') questions.push(`Do you have zebra quartz ${100 + 5 * (r % 80)}?`);
  const query = of(questions, QUESTION_STEP);
  if (name === 'empty') return {};
  if (name === 'core') return { core: true };
  if (name === 'search') return { query };
  if (name === 'categories') {
    const first = r % KNOWLEDGE_CATEGORIES.length;
    const second = (first + 1 + (Math.floor(r / 14) % 13)) % KNOWLEDGE_CATEGORIES.length;
    return { categories: [first, second].map((i) => KNOWLEDGE_CATEGORIES[i] as string) };
  }
  return {
    core: true,
    query,
    categories: KNOWLEDGE_CATEGORIES,
    limit: MAX_SEARCH_LIMIT,
    profile: true,
    images: true,
    website: true,
  };
}

/** Throws when an answer does not hold what the load wrote: its time would say nothing. */
function checkAnswer(name: AskName, answer: KnowledgeAnswer): void {
  const facts = answer.facts.length;
  const full =
    name === 'empty'
      ? facts === 0
      : name === 'core'
        ? facts === MAX_CORE_FACTS
        : name === 'everything'
          ? facts >= MAX_CORE_FACTS &&
            answer.images.length === MAX_IMAGES_READ &&
            answer.pages.length === MAX_PAGES_READ &&
            answer.website !== null &&
            Object.keys(answer.profile ?? {}).length === PROFILE_FIELDS.length
          : facts > 0;
  if (!full) throw new Error(`an answer to the ask ${name} is not whole (${facts} facts)`);
}

interface Plan {
  'Node Type': string;
  'Actual Loops': number;
  'Index Name'?: string;
  'Relation Name'?: string;
  Plans?: Plan[];
}
/**
 * The indexes a plan used; a table read whole is named too. What the server left out, as the search
 * of an ask without a question, is not named.
 */
const indexesOf = (plan: Plan): string[] =>
  plan['Actual Loops'] === 0
    ? []
    : [
        ...(plan['Index Name'] ? [plan['Index Name']] : []),
        ...(plan['Node Type'] === 'Seq Scan' ? [`all of ${plan['Relation Name']}`] : []),
        ...(plan.Plans ?? []).flatMap(indexesOf),
      ];

async function measure(tenants: number) {
  // r(salt, m): a repeatable pseudo-random integer in [0, m) for call i.
  const r = (salt: number, m: number) => `(abs(hashtextextended(g.i::text, ${salt})) % ${m})::int`;
  const { ids, calls } = await withConn('migrator', 'platform', async (c) => ({
    ids: (
      await c.query<{ id: string }>(
        `select id from platform.tenants where plan_key = $1
          order by substr(subdomain, 5)::int`,
        [PLAN],
      )
    ).map((row) => row.id),
    calls: await c.query<{ any: number; large: number; reader: number; ask: number }>(
      `select ${r(1, tenants)} as any, ${r(2, Math.ceil(tenants / LARGE_EVERY))} as large,
              ${r(3, KNOWLEDGE_READERS.length)} as reader, ${r(4, 1_000_000)} as ask
         from generate_series(1, ${WARM_UP + CALLS}) as g(i) order by g.i`,
    ),
  }));
  if (ids.length !== tenants) throw new Error(`there are ${ids.length} tenants`);

  const names = ASKS as AskName[];
  const ms = Object.fromEntries(names.map((name) => [name, [] as number[]]));
  /** Of them the calls whose tenant is no longer in the memory of the features. */
  const freshMs = Object.fromEntries(names.map((name) => [name, [] as number[]]));
  const lastRead = new Map<string, number>();
  const counts = { maxQueries: 0, nothing: 0 };
  for (const [i, call] of calls.entries()) {
    const name = names[i % names.length] as AskName;
    const n = name === 'everything' ? call.large * LARGE_EVERY : call.any;
    const tenantId = ids[n] as string;
    const reader = KNOWLEDGE_READERS[call.reader];
    if (!reader) throw new Error('there is no such reader');
    const ask = askOf(name, call.ask);
    const seen: Statement[] = [];
    const db = watched(getTenantDb(tenantId, 'client'), seen);
    const started = performance.now();
    const answer = await readKnowledge(db, reader, ask);
    const ended = performance.now();
    // `off` in the load's own words: a reader that sends to a model gets nothing.
    const nothing = sendsOf(n) === 'off' && reader.toModel;
    if (!nothing) checkAnswer(name, answer);
    const before = lastRead.get(tenantId);
    lastRead.set(tenantId, ended);
    if (i < WARM_UP) continue;
    ms[name]?.push(ended - started);
    counts.maxQueries = Math.max(counts.maxQueries, seen.length);
    if (nothing) counts.nothing += 1;
    if (before === undefined || started - before > RUNTIME_TTL_MS) {
      freshMs[name]?.push(ended - started);
    }
  }

  // The plans: tenant 10 is a large one with no row of the setting. The statements of a call
  // are always in this order.
  const statements = ['state', 'facts', 'pictures'];
  const used = statements.map(() => new Set<string>());
  const db = getTenantDb(ids[LARGE_EVERY] as string, 'client');
  const seen: Statement[] = [];
  for (const name of names) {
    for (const reader of KNOWLEDGE_READERS) {
      for (let k = 0; k < QUESTIONS; k++) {
        seen.length = 0;
        await readKnowledge(watched(db, seen), reader, askOf(name, k * QUESTION_STEP));
        for (const [i, { text, params }] of seen.entries()) {
          const [row] = await db.read((tx) =>
            tx.query<{ 'QUERY PLAN': { Plan: Plan }[] }>(
              `explain (analyze, buffers, format json) ${text}`,
              params,
            ),
          );
          const plan = row?.['QUERY PLAN'][0]?.Plan;
          if (!plan) throw new Error(`no plan of the statement ${statements[i]}`);
          for (const index of indexesOf(plan)) used[i]?.add(index);
        }
      }
    }
  }
  const indexes = Object.fromEntries(statements.map((s, i) => [s, [...(used[i] ?? [])].sort()]));
  return { ms, freshMs, ...counts, indexes };
}

const [mode, tenants] = [process.argv[2], Number(process.argv[3])];
try {
  assertOwnDatabase(process.env);
  if (!Number.isInteger(tenants) || tenants <= LARGE_EVERY) throw new Error('too few tenants');
  if (mode !== 'load' && mode !== 'measure') throw new Error(`unknown mode "${mode}"`);
  const result = mode === 'load' ? await load(tenants) : await measure(tenants);
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`, () => process.exit(0));
} catch (error) {
  console.error(`speed-child ${mode}: ${error instanceof Error ? error.stack : error}`);
  process.exit(1);
}

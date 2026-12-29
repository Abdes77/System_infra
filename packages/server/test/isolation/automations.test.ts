// K1, automations as versions (track TSI1, step TSI1S11): the attacks on the borders this track
// touches, written apart from the code they attack. Tenant A is the attacker's, B the target, C a
// bystander in A's database. With `ERP_TEST_ENV=split` B lies in a tenant database of its own
// (`b`), else all three share one. Every case is titled `TSI1 attack <n>: …`:
//
//   1  `erp_client` on the five platform tables and in the three functions: B's ids of every kind,
//      a closed and a deleted tenant, versions that were never in use;
//   2  a run of A whose unit is one of B's, `noteRun` and `noteQuiet` with a transaction of B, a
//      job event of A that names B's source or page;
//   3  `automations.results` in A while B and C hold due units of the same name, and a `results`
//      that answers with a unit of B;
//   4  the totals of A hold nothing of B's, whatever the databases;
//   5  the switches of B: not in A's state, not in A's next run, gone with the tenant;
//   6  `automations.*` of the staff: no route of the client app or the public API, refused to a
//      tenant's session, a support session of the tenant app and a portal user's included;
//   7  log lines, audit entries and events hold no page text, no fact and no id of another tenant.
//
// The rows of an automation belong to no tenant and every worker shares the platform database, so
// each case has a made-up key; `knowledge.extract` gets a stand-in for the platform.
import './faults.ts';
import { createHash, randomBytes } from 'node:crypto';
import {
  type AutomationTotals,
  commitChange,
  getTenantDb,
  type Json,
  type JsonObject,
  platformApi,
  type Row,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { contract, contractToJson, portalContract } from '../../../api-contract/src/index.ts';
import { adminContract } from '../../../api-contract-admin/src/index.ts';
import { setAutomationDefinitionsForTests } from '../../../server-admin/src/procedures/automations.ts';
import { deleteTenant } from '../../../server-admin/src/procedures/delete.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../../server-admin/src/testing.ts';
import type { AskModelInput } from '../../src/adapters/model.ts';
import {
  automationHooks,
  meanBefore,
  noted,
  noteQuiet,
  putTotals,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
  type UnitRow,
  VersionFailure,
} from '../../src/automations/index.ts';
import {
  AUTOMATIONS_RESULTS_JOB,
  automationsResultsRun,
} from '../../src/automations/results-job.ts';
import { KNOWLEDGE_EXTRACT } from '../../src/knowledge/automation.ts';
import { registerKnowledgeExtract, unitOfPage } from '../../src/knowledge/automation-run.ts';
import { extractHooks, runKnowledgeExtract } from '../../src/knowledge/extract.ts';
import { portalHostFor } from '../../src/portal/index.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestApp,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import {
  ACTS,
  aChange,
  addVersion,
  goodRun,
  ownRecords,
  type Platform,
  planted,
  runUnit,
  setSwitch,
  stateRow,
  totalsOf,
  unitsOf,
  ZERO,
} from '../automations/support.ts';
import { cookieOf, unique } from '../contract/support.ts';
import { grantFeatures } from '../inbox/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';
import { asTableOwner, changed, createWorld, fingerprint } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const DENIED = '42501';
const HOUR = 3_600_000;
const PAGE_KEY = KNOWLEDGE_EXTRACT.key;
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

type Target = Parameters<typeof withConn>[1];
interface Tenant {
  tenantId: string;
  target: Target;
  databaseId: string;
  db: TenantDb;
  /** A word that stands in this tenant's pages and facts only. */
  mark: string;
}
/** Where B lies: a database of its own when the run has one. */
const B_DATABASE = tenantDatabases().some((d) => d.id === 'b') ? 'b' : 'main';

let a: Tenant;
let b: Tenant;
let c: Tenant;
let hostOfA: string;
let portalHostOfA: string;
let ownerOfA: TestSession;
let memberOfA: TestSession;
const made: Tenant[] = [];

const tenantOf = (id: string, databaseId: string, mark: string): Tenant => {
  const target: Target = databaseId === 'main' ? 'tenant' : `tenant:${databaseId}`;
  const tenant = { tenantId: id, databaseId, target, db: getTenantDb(id), mark };
  made.push(tenant);
  return tenant;
};
/** A tenant without members. */
async function bare(mark: string, database = 'main', status: 'active' | 'closed' = 'active') {
  const { tenantId } = await createTestTenant({ database, status });
  return tenantOf(tenantId, database, mark);
}

beforeAll(async () => {
  const [owner, member] = [`${unique('o')}@example.test`, `${unique('m')}@example.test`];
  const subdomain = unique('k1au');
  portalHostOfA = portalHostFor(subdomain);
  const seeded = await seedTenant({
    subdomain,
    plan: 'standard',
    users: [owner, member],
  });
  a = tenantOf(seeded.tenantId, 'main', 'zqalpha');
  b = await bare('zqbravo', B_DATABASE);
  c = await bare('zqcharlie');
  // The runtime of a tenant is cached by the request path: the keys are set before any call.
  await grantFeatures(a.tenantId, ['api.keys', 'knowledge.core', 'knowledge.crawl']);
  hostOfA = seeded.host;
  ownerOfA = await signInAs(owner, hostOfA);
  memberOfA = await signInAs(member, hostOfA);
}, 60_000);

/** Every line the process wrote to the console since the case began. */
let lines: string[] = [];
beforeEach(() => {
  lines = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      lines.push(args.map((x) => (x instanceof Error ? String(x.stack) : String(x))).join(' '));
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  automationHooks.platform = null;
  extractHooks.ask = null;
  extractHooks.usage = null;
  setAutomationDefinitionsForTests(null);
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
});
afterAll(removeSupportStaff);
afterAll(async () => {
  for (const { tenantId } of made) await purgeTenant(tenantId);
}, 60_000);

// ---------- rows ----------

const platform = <R extends Row>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (conn) => conn.query<R>(text, params));
/** A statement on the tenant's own rows, wherever it lies; `$1` is its id. */
const inTenant = <R extends Row>(t: Tenant, text: string, params: unknown[] = []) =>
  withConn('migrator', t.target, async (conn) => {
    await conn.query('begin');
    await conn.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await conn.query<R>(text, [t.tenantId, ...params]);
    await conn.query('commit');
    return rows;
  });
const textsOf = (rows: Row[]) => rows.map((r) => String(r.x));
/** The unit rows of the tenant for a key, every column of them. */
const unitRows = async (t: Tenant, key: string) =>
  textsOf(
    await inTenant(
      t,
      `select u::text as x from tenant.automation_units u
        where tenant_id = $1::uuid and key = $2 order by 1`,
      [key],
    ),
  );
const figuresOf = async (t: Tenant, key: string, unit: string) => {
  const rows = await inTenant<{ figures: Record<string, object> }>(
    t,
    `select figures from tenant.automation_units
      where tenant_id = $1::uuid and key = $2 and unit = $3`,
    [key, unit],
  );
  return rows.map(({ figures }) =>
    Object.fromEntries(
      Object.entries(figures).map(([name, figure]) => [name, { ...figure, at: undefined }]),
    ),
  );
};
/** Everything the platform tables of automations hold about a tenant, every column. */
const platformRows = async (tenantId: string) =>
  textsOf(
    await platform(
      `select 't' || t::text as x from platform.automation_totals t where tenant_id = $1::uuid
       union all
       select 's' || s::text from platform.automation_switches s
        where scope = 'tenant' and tenant_id = $1::uuid
       order by 1`,
      [tenantId],
    ),
  );

interface PlantedUnit {
  unit?: string;
  number?: number;
  hoursAgo?: number;
  figures?: object;
}
const plantUnit = (t: Tenant, key: string, u: PlantedUnit = {}) =>
  inTenant(
    t,
    `insert into tenant.automation_units (tenant_id, key, unit, number, runs, began_at, figures)
     values ($1::uuid, $2, $3, $4::int, 1, now() - $5::float8 * interval '1 hour', $6::text::jsonb)`,
    [key, u.unit ?? 'u1', u.number ?? 2, u.hoursAgo ?? 400, JSON.stringify(u.figures ?? {})],
  );

const count = (over: Partial<AutomationTotals> = {}): AutomationTotals => ({
  units: 1,
  counted: 0,
  runs: 1,
  failures: 0,
  touches: 0,
  mosts: 0,
  quiet: {},
  dueAt: null,
  pairs: 0,
  figures: {},
  ...over,
});
const today = () => new Date().toISOString().slice(0, 10);
const put = (tenantId: string, key: string, over: { trial?: string; seq?: number } = {}) =>
  platformApi().automation_totals_put(
    tenantId,
    key,
    2,
    over.trial ?? ZERO,
    0,
    today(),
    over.seq ?? 1,
    count(),
  );
/** The state of the automation for a tenant, without the clock. */
const stateOf = async (key: string, tenantId: string) => {
  const state = await platformApi().automation_state(key, tenantId);
  return state && { ...state, now: undefined };
};

// ---------- pages ----------

interface Page {
  sourceId: string;
  url: string;
  unit: string;
  /** What the crawl's event says. */
  payload: { [key: string]: string | null };
}
/** A source of the tenant with one page that was read; its text carries the tenant's mark. */
async function plantPage(t: Tenant): Promise<Page> {
  const sourceId = newId();
  // A tenant has one source per host.
  const host = `${t.mark}-${sourceId.slice(-12)}.example.com`;
  const url = `https://${host}/services`;
  const text = `The ${t.mark} crew repairs roofs in Lakewood.`;
  const [urlHash, contentHash] = [sha256(url), sha256(text + sourceId)];
  await inTenant(
    t,
    `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
     values ($1::uuid, $2::uuid, $3, $4, 'ready')`,
    [sourceId, `https://${host}/`, host],
  );
  await inTenant(
    t,
    `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
       fetched_at, content_hash) values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5)`,
    [sourceId, urlHash, url, contentHash],
  );
  const payload = { sourceId, urlHash, contentHash, url, title: null, description: null, text };
  return { sourceId, url, unit: unitOfPage(sourceId, url), payload };
}
/** `n` facts the platform stored from the page, now. */
async function plantFacts(t: Tenant, page: Page, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await inTenant(
      t,
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key)
       values ($1::uuid, $2::uuid, $3::uuid, 'website', 'faq', $4, $5, 'a b c', $6, $7)`,
      [newId(), page.sourceId, `Fact ${i}`, `${t.mark} says so.`, page.url, `website:faq:f-${i}`],
    );
  }
}
const factsOf = async (t: Tenant) =>
  textsOf(
    await inTenant(
      t,
      `select i::text as x from tenant.knowledge_items i where tenant_id = $1::uuid order by 1`,
    ),
  );

/** `knowledge.extract` has the text of the code in use; every other key is the platform's own. */
function standInForPages(): Parameters<Platform['automation_totals_put']>[] {
  const puts: Parameters<Platform['automation_totals_put']>[] = [];
  const real = platformApi();
  automationHooks.platform = {
    automation_state: async (key, tenantId) =>
      key === PAGE_KEY
        ? stateRow({ number: 2, content: KNOWLEDGE_EXTRACT.base })
        : real.automation_state(key, tenantId),
    automation_content: async (key, number) =>
      key === PAGE_KEY
        ? {
            format: KNOWLEDGE_EXTRACT.format,
            content: { ...KNOWLEDGE_EXTRACT.base } as JsonObject,
            sha256: stateRow({ number: 2, content: KNOWLEDGE_EXTRACT.base }).inUse.sha256,
          }
        : real.automation_content(key, number),
    automation_totals_put: async (...args) => {
      puts.push(args);
      return args[1] === PAGE_KEY ? true : real.automation_totals_put(...args);
    },
  };
  registerKnowledgeExtract();
  return puts;
}

// ---------- runs ----------

/** The context of a run for the tenant, with an event of that tenant. */
function contextOf(t: Tenant, job: string, topic?: string, payload: Json = {}): JobContext {
  const id = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    ...(topic === undefined ? {} : { event: { id, topic, payload, createdAt: new Date() } }),
    idempotencyKey: `${job}:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
}
const results = (t: Tenant, payload?: Json, hours = 0) =>
  automationsResultsRun(
    contextOf(t, AUTOMATIONS_RESULTS_JOB, payload && 'job.automations.results', payload),
    { now: new Date(Date.now() + hours * HOUR) },
  );
const extract = (t: Tenant, payload: Json) =>
  runKnowledgeExtract(contextOf(t, PAGE_KEY, 'knowledge.page.changed', payload));

// ---------- 1 ----------

describe('K1 automations: the client role', () => {
  const TABLES = [
    'automations',
    'automation_versions',
    'automation_events',
    'automation_switches',
    'automation_totals',
  ];

  it('TSI1 attack 1: erp_client has no verb on the five platform tables, not even on one column', async () => {
    const outcomes: Record<string, string> = {};
    for (const table of TABLES) {
      const column = table === 'automation_events' ? 'at' : 'key';
      for (const statement of [
        `select ${column} from platform.${table} limit 1`,
        `select 1 from platform.${table} limit 1 for key share`,
        `insert into platform.${table} default values`,
        `update platform.${table} set ${column} = ${column}`,
        `delete from platform.${table}`,
        `truncate platform.${table} cascade`,
        `create temp table t_${table} as table platform.${table}`,
      ]) {
        outcomes[statement] = await withConn('client', 'platform', (conn) =>
          conn.query(statement).then(
            () => 'done',
            (error: { code?: string }) => String(error.code),
          ),
        );
      }
      const [held] = await platform<{ any: boolean }>(
        `select has_any_column_privilege('erp_client', $1, 'select, insert, update, references')
                or has_table_privilege('erp_client', $1, 'delete, truncate, trigger') as any`,
        [`platform.${table}`],
      );
      expect(held, table).toEqual({ any: false });
    }
    expect(Object.keys(outcomes)).toHaveLength(35);
    expect(Object.entries(outcomes).filter(([, code]) => code !== DENIED)).toEqual([]);
  });

  it("TSI1 attack 1: B's ids of every kind but the tenant's name no tenant, no automation and no other row than the caller's", async () => {
    const { key } = await planted();
    const page = await plantPage(b);
    await setSwitch(key, { base: true, freeze: true }, b.tenantId);
    await goodRun(key, b.tenantId, page.unit);
    const runs = await inTenant<{ last_run: string }>(
      b,
      'select last_run::text from tenant.automation_units where tenant_id = $1::uuid and key = $2',
      [key],
    );
    const before = await platformRows(b.tenantId);
    const stranger = await stateOf(key, newId());
    expect(stranger).toMatchObject({ freeze: false, base: false });
    const ids = [page.sourceId, String(runs[0]?.last_run ?? newId()), ZERO, newId()];
    for (const id of ids) {
      // As a tenant: what holds for everybody, and nothing written.
      expect(await stateOf(key, id)).toEqual(stranger);
      expect(await put(id, key)).toBe(false);
      expect(await platformRows(id)).toEqual([]);
    }
    for (const id of [...ids, b.tenantId, page.unit]) {
      // As an automation or in its name.
      for (const name of [id, `${key}.${id}`]) {
        expect(await stateOf(name, a.tenantId)).toBeNull();
        expect(await platformApi().automation_content(name, 1)).toBeNull();
        expect(await put(a.tenantId, name)).toBe(false);
      }
    }
    // As a trial: the row is A's own.
    expect(await put(a.tenantId, key, { trial: b.tenantId })).toBe(true);
    expect(await totalsOf(key, a.tenantId)).toMatchObject([{ trial: b.tenantId, units: 1 }]);
    expect(await platformRows(b.tenantId)).toEqual(before);
  });

  it('TSI1 attack 1: a closed and a deleted tenant get no totals, and a deleted one is a stranger', async () => {
    const { key } = await planted();
    const closed = await bare('zqclosed', B_DATABASE, 'closed');
    const deleted = await bare('zqdeleted', B_DATABASE);
    await setSwitch(key, { base: true }, deleted.tenantId);
    await setSwitch('', { freeze: true }, deleted.tenantId);
    // The control: while it is there its totals are taken, and its switches hold.
    expect(await put(deleted.tenantId, key)).toBe(true);
    expect(await stateOf(key, deleted.tenantId)).toMatchObject({ base: true, freeze: true });
    await deleteTenant(deleted.tenantId);
    const stranger = await stateOf(key, newId());
    for (const { tenantId } of [closed, deleted]) {
      expect(await put(tenantId, key, { seq: 9 })).toBe(false);
      expect(await platformRows(tenantId)).toEqual([]);
      expect(await stateOf(key, tenantId)).toEqual(stranger);
    }
  });

  it('TSI1 attack 1: of a version that was never in use the client role learns its texts by number and nothing else', async () => {
    const { key } = await planted();
    const states = ['written', 'checking', 'refused', 'ready', 'waits_for_staff'];
    for (const [i, state] of states.entries()) {
      await addVersion(key, 3 + i, { prompt: state }, { origin: 'improver', state });
    }
    await platform(
      `update platform.automation_versions set created_by = $2::uuid where key = $1 and number = 3`,
      [key, newId()],
    );
    // The texts are the platform's own, the same for every tenant: who wrote one, what became of
    // it and how many there are is not told.
    for (const [i, state] of states.entries()) {
      const told = await platformApi().automation_content(key, 3 + i);
      expect(told).toEqual({
        format: 1,
        content: { prompt: state },
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
    }
    expect(await platformApi().automation_content(key, 99)).toBeNull();
    // The state names the two versions a run may take; of the others only a hash it must not run.
    const state = await stateOf(key, a.tenantId);
    expect([state?.inUse.number, state?.previous?.number]).toEqual([2, 1]);
    const refused = await platformApi().automation_content(key, 5);
    expect(state?.returnedBases).toEqual([refused?.sha256]);
    expect(JSON.stringify(state)).not.toContain('prompt');
  });
});

// ---------- 2 ----------

describe('K1 automations: the fingerprint of a tenant', () => {
  it('holds a row of the units, the totals and the switches, and a change or removal of any is seen', async () => {
    const { b: target } = await createWorld(testApp());
    const { tenantId } = target.ids;
    const key = 'isolation.world';
    const units = (text: string) => asTableOwner(tenantId, text, [tenantId, key]);
    const rows = (text: string) => platform(text, [tenantId, key]);
    const at = 'where tenant_id = $1::uuid and key = $2';
    let before = await fingerprint(target);
    const seen = async () => {
      const after = await fingerprint(target);
      const names = changed(before, after);
      before = after;
      return names;
    };
    expect(await seen()).toEqual([]);
    await units(`update tenant.automation_units set runs = runs + 1 ${at}`);
    expect(await seen()).toEqual(['tenant.automation_units']);
    await rows(`update platform.automation_totals set seq = seq + 1 ${at}`);
    expect(await seen()).toEqual(['platform.automation_totals']);
    await rows(`update platform.automation_switches set base = true ${at}`);
    expect(await seen()).toEqual(['platform.automation_switches']);
    await units(`delete from tenant.automation_units ${at}`);
    await rows(`delete from platform.automation_totals ${at}`);
    await rows(`delete from platform.automation_switches ${at}`);
    expect((await seen()).sort()).toEqual([
      'platform.automation_switches',
      'platform.automation_totals',
      'tenant.automation_units',
    ]);
  }, 180_000);
});

describe('K1 automations: a run of A', () => {
  it("TSI1 attack 2: withVersion with the unit of B's page writes A's row only, and B's facts and figures are not read", async () => {
    const puts = standInForPages();
    const page = await plantPage(b);
    await plantFacts(b, page, 3);
    // Both have earlier units, so a leak would show as a number: A's mean is 2, B's is 1.
    for (const [t, raw] of [
      [a, 2],
      [b, 1],
    ] as const) {
      for (let i = 0; i < 5; i++) {
        const figures = { kept_facts: { value: 1, at: new Date().toISOString(), raw } };
        await plantUnit(t, PAGE_KEY, { unit: `old${i}`, hoursAgo: 900 + i, figures });
      }
    }
    await plantUnit(b, PAGE_KEY, { unit: page.unit });
    const [units, facts] = [await unitRows(b, PAGE_KEY), await factsOf(b)];

    await goodRun(PAGE_KEY, a.tenantId, page.unit);
    const own = (await unitsOf(PAGE_KEY, a.tenantId)).filter((u) => u.unit === page.unit);
    expect(own).toMatchObject([{ number: 2, runs: 1, failures: 0 }]);
    expect(await unitRows(b, PAGE_KEY)).toEqual(units);

    // Two weeks later: A has no such page, so nobody can say what became of it.
    await inTenant(
      a,
      `update tenant.automation_units set began_at = now() - interval '400 hours'
        where tenant_id = $1::uuid and key = $2 and unit = $3`,
      [PAGE_KEY, page.unit],
    );
    await results(a);
    expect(await figuresOf(a, PAGE_KEY, page.unit)).toEqual([{ kept_facts: { value: null } }]);
    expect(await unitRows(b, PAGE_KEY)).toEqual(units);
    expect(await factsOf(b)).toEqual(facts);
    expect(puts.length).toBeGreaterThan(0);
    expect(new Set(puts.map(([tenantId]) => tenantId))).toEqual(new Set([a.tenantId]));

    // The control: there was something to read. In B the same unit is worth its three facts.
    const now = new Date().toISOString();
    expect(await meanBefore(a.db, PAGE_KEY, 'kept_facts', now)).toBe(2);
    expect(await meanBefore(b.db, PAGE_KEY, 'kept_facts', now)).toBe(1);
    await results(b);
    expect(await figuresOf(b, PAGE_KEY, page.unit)).toEqual([{ kept_facts: { value: 3, raw: 3 } }]);
  });

  it('TSI1 attack 2: noteRun in a transaction of B or C is refused, their change is undone and nothing is noted', async () => {
    const { key } = await planted();
    for (const other of [b, c]) {
      await plantUnit(other, key);
      const before = await unitRows(other, key);
      const run = runUnit(key, a.tenantId, (v) =>
        commitChange(
          other.db,
          noted(
            aChange(async (tx) => {
              await tx.query(
                `update tenant.automation_units set runs = 99
                  where tenant_id = $1::uuid and key = $2`,
                [tx.tenantId, key],
              );
            }),
            v,
            { ok: true },
          ),
        ),
      );
      await expect(run).rejects.toThrow(`noteRun "${key}": the transaction is of another tenant`);
      expect(await unitRows(other, key)).toEqual(before);
      expect(await unitRows(a, key)).toEqual([]);
      expect(await totalsOf(key, a.tenantId)).toEqual([]);
      expect(await totalsOf(key, other.tenantId)).toEqual([]);
    }
  });

  it("TSI1 attack 2: noteQuiet changes the unit of its transaction's tenant only, and takes no text", async () => {
    const { key } = await planted();
    for (const t of [a, b, c]) await plantUnit(t, key, { hoursAgo: 1 });
    await plantUnit(b, key, { unit: 'only-b', hoursAgo: 1 });
    await plantUnit(c, key, { unit: 'only-c', hoursAgo: 1 });
    const [ofB, ofC] = [await unitRows(b, key), await unitRows(c, key)];
    const quiet = (t: Tenant, unit: string, reason = 'stop') =>
      commitChange(
        t.db,
        aChange((tx) => noteQuiet(tx, key, unit, reason)),
      );
    for (const unit of ['u1', 'only-b', 'only-c']) await quiet(a, unit);
    expect(await unitsOf(key, a.tenantId)).toMatchObject([{ unit: 'u1', quiet: ['stop'] }]);
    expect(await unitRows(b, key)).toEqual(ofB);
    expect(await unitRows(c, key)).toEqual(ofC);

    // Called by a run of A with a transaction of B: B's own row, and A's is as it was.
    const ofA = await unitRows(a, key);
    await runUnit(key, a.tenantId, () => quiet(b, 'only-b', 'taken_over'));
    expect(await unitRows(a, key)).toEqual(ofA);
    expect(await unitsOf(key, b.tenantId)).toMatchObject([
      { unit: 'only-b', quiet: ['taken_over'] },
      { unit: 'u1', quiet: [] },
    ]);
    const smuggled = quiet(b, 'only-b', `said by ${a.mark}`);
    await expect(smuggled).rejects.toThrow('no such quiet ending');
    expect(JSON.stringify(await unitRows(b, key))).not.toContain(a.mark);
  });

  it("TSI1 attack 2: a job event of A that names B's source or page asks no model and writes nothing", async () => {
    const puts = standInForPages();
    const asked: AskModelInput[] = [];
    extractHooks.usage = async () => {};
    extractHooks.ask = async (input) => {
      asked.push(input);
      return { text: '', toolCalls: [], tokens: 1 };
    };
    const [mine, theirs, near] = [await plantPage(a), await plantPage(b), await plantPage(c)];
    const state = async () => [
      await unitRows(a, PAGE_KEY),
      await factsOf(a),
      ...(await Promise.all([b, c].map((t) => unitRows(t, PAGE_KEY)))),
      ...(await Promise.all([b, c].map(factsOf))),
      ...(await Promise.all(
        [a, b, c].map((t) =>
          inTenant(
            t,
            `select p::text as x from tenant.knowledge_crawl_pages p
              where tenant_id = $1::uuid order by 1`,
          ),
        ),
      )),
    ];
    const before = await state();
    for (const other of [theirs, near]) {
      const { sourceId, urlHash, contentHash } = other.payload;
      for (const payload of [
        other.payload,
        { ...other.payload, tenantId: b.tenantId },
        // The source of the one with the page of the other.
        { ...mine.payload, sourceId },
        { ...mine.payload, urlHash, contentHash },
        { ...mine.payload, contentHash },
      ]) {
        await extract(a, payload as Json);
      }
    }
    expect(asked).toEqual([]);
    expect(puts).toEqual([]);
    expect(await state()).toEqual(before);
    // The control: the event of A's own page is a run, and its unit is A's.
    await extract(a, mine.payload as Json).catch(() => {});
    expect(asked).toHaveLength(1);
    expect(JSON.stringify(asked[0]?.messages)).not.toMatch(new RegExp(`${b.mark}|${c.mark}`));
  });
});

// ---------- 3 ----------

describe('K1 automations: the results job of A', () => {
  it('TSI1 attack 3: while B and C hold due units of the same key, unit and number, only the one of A gets its figures', async () => {
    const seen: { tenantId: string; units: readonly UnitRow[] }[] = [];
    const { key } = await planted(async (db, units) => {
      seen.push({ tenantId: db.tenantId, units });
      return units.flatMap((unit) => unit.due.map((figure) => ({ unit, figure, value: 7 })));
    });
    for (const t of [a, b, c]) await plantUnit(t, key);
    // Later and sooner than A's, so that neither the order nor the limit of a batch hides them.
    await plantUnit(b, key, { unit: 'only-b', hoursAgo: 500 });
    await plantUnit(c, key, { unit: 'only-c', hoursAgo: 500 });
    const [ofB, ofC] = [await unitRows(b, key), await unitRows(c, key)];
    for (const payload of [
      undefined,
      { key, day: null, tenantId: b.tenantId },
      { key, day: '2026-01-01', tenant: c.tenantId, unit: 'only-c' },
    ]) {
      await results(a, payload);
    }
    expect(seen.map((s) => [s.tenantId, s.units.map((u) => u.unit)])).toEqual([
      [a.tenantId, ['u1']],
    ]);
    expect(await figuresOf(a, key, 'u1')).toEqual([{ kept: { value: 7 }, opened: { value: 7 } }]);
    expect(await unitRows(b, key)).toEqual(ofB);
    expect(await unitRows(c, key)).toEqual(ofC);
    expect(await totalsOf(key, a.tenantId)).toMatchObject([{ units: 1 }]);
    for (const { tenantId } of [b, c]) expect(await totalsOf(key, tenantId)).toEqual([]);
  });

  it('TSI1 attack 3: a results that answers with units of B or C writes nothing there and gives A no value', async () => {
    let foreign: UnitRow[] = [];
    const { key } = await planted(async () =>
      foreign.flatMap((unit) =>
        ['kept', 'opened'].map((figure) => ({ unit, figure, value: 666, raw: 666 })),
      ),
    );
    await plantUnit(a, key, { unit: 'mine' });
    for (const t of [b, c]) {
      await plantUnit(t, key, { unit: 'theirs' });
      // The name of A's unit with another number.
      await plantUnit(t, key, { unit: 'mine', number: 1 });
    }
    foreign = (['theirs', 'mine'] as const).map((unit) => ({
      key,
      unit,
      number: unit === 'mine' ? 1 : 2,
      trialId: ZERO,
      arm: null,
      stage: 0,
      beganAt: new Date().toISOString(),
      runs: 1,
      failures: 0,
      figures: {},
      due: ['kept', 'opened'],
    }));
    const [ofB, ofC] = [await unitRows(b, key), await unitRows(c, key)];
    await results(a);
    expect(await unitRows(b, key)).toEqual(ofB);
    expect(await unitRows(c, key)).toEqual(ofC);
    // A's own unit is finished without a value, and A got no unit it did not have.
    expect(await unitsOf(key, a.tenantId)).toMatchObject([{ unit: 'mine', number: 2 }]);
    expect(await figuresOf(a, key, 'mine')).toEqual([
      { kept: { value: null }, opened: { value: null } },
    ]);
    expect(await totalsOf(key, a.tenantId)).toMatchObject([{ units: 1, figures: {} }]);
  });
});

// ---------- 4 ----------

describe('K1 automations: the totals', () => {
  it(`TSI1 attack 4: the numbers of A hold nothing of B's (database ${B_DATABASE}) or C's, and sending them leaves theirs alone`, async () => {
    expect(b.databaseId).toBe(process.env.ERP_TEST_ENV === 'split' ? 'b' : 'main');
    /** The value of every figure, by the tenant asked. */
    const values = new Map([
      [a.tenantId, 1],
      [b.tenantId, 5],
      [c.tenantId, 7],
    ]);
    const { key } = await planted(async (db, units) =>
      units.flatMap((unit) =>
        unit.due.map((figure) => ({ unit, figure, value: values.get(db.tenantId) ?? 0 })),
      ),
    );
    await goodRun(key, a.tenantId, 'same');
    // B and C: more units, runs, touches and failures under the same key and number.
    for (const t of [b, c]) {
      for (const unit of ['same', 'x', 'y']) {
        await runUnit(
          key,
          t.tenantId,
          async (v) => {
            await v.mayAct(ACTS.touch);
            await v.mayAct(ACTS.most);
            const change = aChange(async () => {});
            await commitChange(t.db, noted(change, v, { ok: false, code: 'x' }));
          },
          unit,
        );
        await goodRun(key, t.tenantId, unit);
      }
      await results(t, undefined, 400);
    }
    const [ofB, ofC] = [await platformRows(b.tenantId), await platformRows(c.tenantId)];
    await goodRun(key, a.tenantId, 'same');
    await results(a, undefined, 400);
    await putTotals(a.db, key, today());

    const one = { n: 1, sum: 1, squares: 1, nonZero: 1 };
    const none = { n: 0, sum: 0, squares: 0, nonZero: 0 };
    const figure = { counted: none, all: one };
    expect(await totalsOf(key, a.tenantId)).toMatchObject([
      {
        number: 2,
        units: 1,
        runs: 2,
        failures: 0,
        touches: 0,
        mosts: 0,
        // Two runs and two figures: B's higher `seq` is another row's.
        seq: 4,
        figures: { kept: figure, opened: figure },
      },
    ]);
    for (const { tenantId } of [b, c]) {
      const [row] = await totalsOf(key, tenantId);
      expect(row).toMatchObject({ units: 3, runs: 6, failures: 3, touches: 3, mosts: 3 });
    }
    expect(await platformRows(b.tenantId)).toEqual(ofB);
    expect(await platformRows(c.tenantId)).toEqual(ofC);
  });
});

// ---------- 5 and 6: with the staff's side ----------

describe("K1 automations: the staff's side", () => {
  let app: TestApp;
  let staff: ReturnType<typeof staffApp>;
  let owner: StaffTestSession;
  beforeAll(async () => {
    app = testApp();
    staff = staffApp();
    owner = await signInStaff('owner');
  }, 60_000);
  const asStaff = (name: string, input: unknown) =>
    staff.call(`automations.${name}`, input, owner.cookie);
  /** Which version the tenant's next run gets; 0 is the base of the process. */
  const nextRun = (key: string, t: Tenant) => goodRun(key, t.tenantId, `r${newId()}`);

  it("TSI1 attack 5: A's state says nothing of B's switches, whatever they are and whether or not the platform answers", async () => {
    const { key } = await planted();
    const [ofA, ofStranger] = [await stateOf(key, a.tenantId), await stateOf(key, newId())];
    expect(ofA).toEqual(ofStranger);
    for (const on of [{ base: true }, { freeze: true }, { base: true, freeze: true }]) {
      for (const name of [key, '']) {
        await setSwitch(name, on, b.tenantId);
        expect(await stateOf(key, b.tenantId)).toMatchObject(on);
        expect(await stateOf(key, a.tenantId)).toEqual(ofA);
        await setSwitch(name, {}, b.tenantId);
      }
    }
    // The tick's own switch of B.
    await platform(
      `update platform.automation_switches
          set auto_base_for = 2, auto_base_until = now() + interval '1 hour'
        where scope = 'tenant' and key = $1 and tenant_id = $2::uuid`,
      [key, b.tenantId],
    );
    expect(await stateOf(key, b.tenantId)).toMatchObject({ base: true });
    expect(await stateOf(key, a.tenantId)).toEqual(ofA);
    // What the process remembers when the platform is away is each tenant's own.
    expect([await nextRun(key, b), await nextRun(key, a)]).toEqual([0, 2]);
    automationHooks.platform = {
      automation_state: () => Promise.reject(new Error('away')),
      automation_content: () => Promise.reject(new Error('away')),
      automation_totals_put: async () => true,
    };
    expect([await nextRun(key, b), await nextRun(key, a)]).toEqual([0, 2]);
    // A tenant this process never asked about gets the text of the code, not another's version.
    expect(await nextRun(key, c)).toBe(0);
  });

  it('TSI1 attack 5: runs of A, B and C at once in one process, answered in any order, each get their own state', async () => {
    const { key } = await planted();
    await setSwitch(key, { base: true }, b.tenantId);
    // Read beforehand and answered in another order than asked; no answer waits for the database,
    // so none is late on a busy machine.
    const states = new Map(
      await Promise.all(
        [a, b, c].map(
          async (t) => [t.tenantId, await platformApi().automation_state(key, t.tenantId)] as const,
        ),
      ),
    );
    const contents = [1, 2].map((number) => platformApi().automation_content(key, number));
    await Promise.all(contents);
    const waits = [40, 0, 25, 5, 30, 10, 15];
    let asked = 0;
    let away = false;
    automationHooks.platform = {
      automation_state: async (_, tenantId) => {
        const wait = waits[asked++ % waits.length];
        await new Promise((done) => setTimeout(done, wait));
        if (away) throw new Error('away');
        return states.get(tenantId) ?? null;
      },
      automation_content: async (_, number) => (await contents[number - 1]) ?? null,
      automation_totals_put: async () => true,
    };
    const tenants = Array.from({ length: 8 }, () => [a, b, c]).flat();
    const own = tenants.map((t) => (t === b ? 0 : 2));
    const all = () => Promise.all(tenants.map((t) => nextRun(key, t)));
    expect(await all()).toEqual(own);
    // The same from what the process remembers of those answers.
    away = true;
    expect(await all()).toEqual(own);
    expect(asked).toBe(2 * tenants.length);
  });

  it("TSI1 attack 5: a switch staff set for B changes B's next run and nobody else's", async () => {
    const { key } = await planted();
    const other = await planted();
    const runs = async () => [
      await nextRun(key, a),
      await nextRun(key, b),
      await nextRun(key, c),
      await nextRun(other.key, b),
    ];
    expect(await runs()).toEqual([2, 2, 2, 2]);
    const switchesOf = async (t: Tenant) =>
      (await platformRows(t.tenantId)).filter((x) => x.startsWith('s'));
    const before = [await switchesOf(a), await switchesOf(c)];
    const input = { scope: 'tenant', tenantId: b.tenantId, key };
    const on = await asStaff('switch', { ...input, base: true, rev: 0 });
    expect([on.status, on.data]).toMatchObject([200, { base: true, rev: 1 }]);
    expect(await runs()).toEqual([2, 0, 2, 2]);
    expect([await switchesOf(a), await switchesOf(c)]).toEqual(before);
    expect((await asStaff('switch', { ...input, base: false, rev: 1 })).status).toBe(200);
    expect(await runs()).toEqual([2, 2, 2, 2]);
    // The event tells the other readers what happened, not to whom.
    const events = await platform<{ x: string }>(
      'select e::text as x from platform.automation_events e where key = $1',
      [key],
    );
    expect(events).toHaveLength(2);
    expect(JSON.stringify(events)).not.toContain(b.tenantId);
  });

  it('TSI1 attack 5: the switches of a deleted tenant are gone, and those of the others stay', async () => {
    const { key } = await planted();
    const gone = await bare('zqgone', B_DATABASE);
    for (const t of [gone, a]) await setSwitch(key, { base: true }, t.tenantId);
    await setSwitch('', { freeze: true }, gone.tenantId);
    expect(await platformRows(gone.tenantId)).toHaveLength(2);
    const ofA = await platformRows(a.tenantId);
    await deleteTenant(gone.tenantId);
    expect(await platformRows(gone.tenantId)).toEqual([]);
    expect(await stateOf(key, gone.tenantId)).toEqual(await stateOf(key, newId()));
    expect(await platformRows(a.tenantId)).toEqual(ofA);
    expect(await stateOf(key, a.tenantId)).toMatchObject({ base: true });
    // Nor can staff make a new one for it.
    const input = { scope: 'tenant', tenantId: gone.tenantId, key, base: true, rev: 0 };
    expect((await asStaff('switch', input)).status).toBe(404);
    expect(await platformRows(gone.tenantId)).toEqual([]);
  });

  /** The session of a staff member who signed in to A as its owner through a support hand-off. */
  async function supportSession(): Promise<{ cookie: string }> {
    const token = randomBytes(32).toString('hex');
    const staffId = await supportStaffMember();
    await withConn('admin', 'platform', (conn) =>
      conn.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
         values ($1, $2, 'support', $3, $4, $5, 'Test staff', now() + interval '60 seconds')`,
        [newId(), sha256(token), ownerOfA.userId, a.tenantId, staffId],
      ),
    );
    const res = await app.as(null, hostOfA).get(`/api/handoff/redeem?token=${token}`);
    const session = { cookie: cookieOf(res) };
    const me = await app.as(session, hostOfA).call('me.get');
    expect(me.data).toMatchObject({ support: { staffId } });
    return session;
  }

  it('TSI1 attack 6: no route of the client app or the public API answers automations.*, and the staff API refuses every session of a tenant', async () => {
    const def = await planted();
    const { key } = def;
    setAutomationDefinitionsForTests([def]);
    const inputs: Record<string, unknown> = {
      list: undefined,
      tenantSwitches: { tenantId: a.tenantId },
      get: { key },
      versions: { key },
      differences: { key, number: 1 },
      events: { key },
      write: { key, basedOn: 1, content: { prompt: a.mark } },
      putBack: { key, number: 1, rev: 0, reason: 'It was better' },
      switch: { scope: 'tenant', tenantId: b.tenantId, key, base: true, rev: 0 },
    };
    const paths = contractToJson(adminContract)
      .procedures.map((p) => p.path)
      .filter((path) => path.startsWith('automations.'));
    expect(paths.sort()).toEqual(
      Object.keys(inputs)
        .map((name) => `automations.${name}`)
        .sort(),
    );
    const tenantPaths = contractToJson(contract).procedures.map((p) => p.path);
    expect(tenantPaths.length).toBeGreaterThan(100);
    expect(tenantPaths.filter((path) => path.startsWith('automations.'))).toEqual([]);

    const state = async () =>
      JSON.stringify([
        await platform('select a::text from platform.automations a where key = $1', [key]),
        await platform('select v::text from platform.automation_versions v where key = $1', [key]),
        await platform('select e::text from platform.automation_events e where key = $1', [key]),
        await platform('select s::text from platform.automation_switches s where key = $1', [key]),
        await platform('select 1 from platform.staff_audit where target = $1', [
          `automation:${key}`,
        ]),
      ]);
    const before = await state();
    const sessions = { owner: ownerOfA, member: memberOfA, support: await supportSession() };
    const apiKey = await keyFor(a, newId());
    for (const [name, input] of Object.entries(inputs)) {
      const path = `automations.${name}`;
      for (const [who, session] of Object.entries(sessions)) {
        const client = app.as(session, hostOfA);
        // The control: the session is good, so the answer below is the route's.
        expect((await client.call('me.get')).status, who).toBe(200);
        for (const prefix of ['', 'staff.', 'admin.']) {
          expect((await client.call(prefix + path, input)).status, `${who} ${path}`).toBe(404);
        }
        expect((await client.get(`/api/rpc/automations/${name}`)).status, who).toBe(404);
        // The same session on the staff API, as a cookie and as a bearer.
        expect((await staff.call(path, input, session.cookie)).status, `${who} ${path}`).toBe(401);
        const token = decodeURIComponent(/=([^;]+)/.exec(session.cookie)?.[1] ?? '');
        const bearer = await staff.fetch(
          new Request(`https://${ADMIN_TEST_HOST}/api/rpc/automations/${name}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ json: input }),
          }),
        );
        expect(bearer.status, `${who} ${path} with a bearer`).toBe(401);
      }
      const open = await v1(app, hostOfA, apiKey.key, `automations/${name}`, input);
      expect(open.status, `${path} of the public API`).toBe(404);
    }
    expect(await state()).toBe(before);
    // The control: a staff owner is answered, so the inputs are good.
    for (const name of ['get', 'write', 'switch']) {
      expect((await asStaff(name, inputs[name])).status, name).toBe(200);
    }
    expect(await state()).not.toBe(before);
  });

  it('TSI1 attack 6: a portal user of A reaches automations.* neither on the portal, nor in the client app, nor on the staff API', async () => {
    const email = `${unique('p')}@example.test`;
    await seedPortalUser({ tenantId: a.tenantId, email });
    const session = await portalSignIn(email, portalHostOfA);
    const portal = portalApp().as(session, portalHostOfA);
    // The control: the session is good, so the answers below are the route's.
    expect((await portal.call('portal.me')).status).toBe(200);
    const portalPaths = contractToJson(portalContract).procedures.map((p) => p.path);
    expect(portalPaths).toContain('portal.me');
    expect(portalPaths.filter((path) => path.includes('automations.'))).toEqual([]);

    const paths = contractToJson(adminContract)
      .procedures.map((p) => p.path)
      .filter((path) => path.startsWith('automations.'));
    expect(paths).toHaveLength(9);
    const token = decodeURIComponent(/=([^;]+)/.exec(session.cookie)?.[1] ?? '');
    expect(token).not.toBe('');
    for (const path of paths) {
      const input = { key: 'knowledge.extract', tenantId: a.tenantId };
      for (const prefix of ['', 'portal.']) {
        expect((await portal.call(prefix + path, input)).status, prefix + path).toBe(404);
      }
      expect((await app.as(session, hostOfA).call(path, input)).status, path).toBe(404);
      expect((await staff.call(path, input, session.cookie)).status, path).toBe(401);
      const bearer = await staff.fetch(
        new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${path.replace('.', '/')}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ json: input }),
        }),
      );
      expect(bearer.status, `${path} with a bearer`).toBe(401);
    }
  });

  // ---------- 7 ----------

  it('TSI1 attack 7: neither an id, nor an address, nor a text passes as the code of a failure', async () => {
    const page = await plantPage(b);
    const host = String(page.url.split('/')[2]);
    const smuggled = [b.tenantId, page.sourceId, page.unit, host, page.url, `${b.mark} says so`];
    for (const text of smuggled) {
      const { key } = await planted(async () => {
        throw Object.assign(new Error(text), { code: text });
      });
      // Handed to the constructor, and set on an error that was made with a good code.
      expect(new VersionFailure(key, text).message).toBe('the version failed: error');
      for (const failure of [
        new VersionFailure(key, text),
        Object.assign(new VersionFailure(key, 'answer_not_readable'), { code: text }),
      ]) {
        await expect(runUnit(key, a.tenantId, () => Promise.reject(failure))).rejects.toBe(failure);
      }
      const records = (await ownRecords(a.tenantId)).filter((r) => r.object_id === key);
      const detail = { number: 2, code: 'error', touches: 0, mosts: 0 };
      expect(records.map((r) => r.detail)).toEqual([detail, detail]);
      // The same code on the error of a figure, which is a line of the log.
      await plantUnit(a, key, { unit: 'due' });
      await results(a).catch(() => {});
      const failed = lines.filter((l) => l.includes('results_failed') && l.includes(key));
      expect(failed).toHaveLength(1);
      expect(failed[0]).toContain('"code":"error"');
    }
    expect(lines.filter((l) => smuggled.some((text) => l.includes(text)))).toEqual([]);
    // A code the automation names stays one.
    const { key } = await planted();
    expect(new VersionFailure(key, 'answer_not_readable').code).toBe('answer_not_readable');
  });

  it('TSI1 attack 7: only a code the automation names is the code of a failure, whatever its form', async () => {
    const page = await plantPage(b);
    const { key } = await planted();
    const values = [
      b.mark,
      b.tenantId.replaceAll('-', ''),
      page.sourceId.replaceAll('-', ''),
      sha256(page.url),
      '5550100',
      'unnamed_code',
    ];
    for (const value of values) {
      const made = new VersionFailure(key, value);
      expect(made).toMatchObject({ code: 'error', message: 'the version failed: error' });
      const set = Object.assign(new VersionFailure(key, 'answer_not_readable'), { code: value });
      for (const failure of [made, set]) {
        await expect(runUnit(key, a.tenantId, () => Promise.reject(failure))).rejects.toBe(failure);
      }
    }
    const records = (await ownRecords(a.tenantId)).filter((r) => r.object_id === key);
    const detail = { number: 2, code: 'error', touches: 0, mosts: 0 };
    expect(records.map((r) => r.detail)).toEqual(values.flatMap(() => [detail, detail]));
    // A named one is recorded; an automation this process does not have names none.
    const named = new VersionFailure(key, 'answer_not_readable');
    await expect(runUnit(key, a.tenantId, () => Promise.reject(named))).rejects.toBe(named);
    const all = (await ownRecords(a.tenantId)).filter((r) => r.object_id === key);
    expect(all.at(-1)?.detail).toEqual({ ...detail, code: 'answer_not_readable' });
    expect(new VersionFailure('not.registered', 'answer_not_readable').code).toBe('error');
  });

  it('TSI1 attack 7: log lines, audit entries and events hold no page text, no fact and no id of another tenant', async () => {
    standInForPages();
    extractHooks.usage = async () => {};
    let answer: unknown;
    extractHooks.ask = async () => ({
      text: '',
      toolCalls: [{ id: 'c', name: 'record_facts', input: answer as Json }],
      tokens: 5,
    });
    const secret = (t: Tenant) => `The ${t.mark} crew repairs roofs`;
    /** An error as a driver throws it: its text repeats what it was given. */
    const loud = (t: Tenant) => Object.assign(new Error(`bad: ${secret(t)}`), { code: secret(t) });
    const { key } = await planted(async (db) => {
      throw loud(db.tenantId === a.tenantId ? a : b);
    });
    const pages = new Map<Tenant, Page>();
    for (const t of [a, b]) pages.set(t, await plantPage(t));
    const pageOf = (t: Tenant) => pages.get(t) as Page;
    // Only what the runs below write is read.
    const written = async (t: Tenant) =>
      textsOf(
        await inTenant(
          t,
          `select l::text as x from tenant.audit_log l where tenant_id = $1::uuid
           union all select l::text from tenant.audit_log_v2 l where tenant_id = $1::uuid
           union all select o::text from tenant.outbox o where tenant_id = $1::uuid
           union all select o::text from tenant.outbox_v2 o where tenant_id = $1::uuid`,
        ),
      );
    const already = new Set([...(await written(a)), ...(await written(b))]);
    const quiet = async (work: Promise<unknown>) => void (await work.catch(() => {}));

    for (const [t, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const { payload } = pageOf(t);
      // A page that is read: one fact that stands, two the page does not bear out.
      const fact = {
        category: 'services',
        title: `${t.mark} roofs`,
        content: `The ${t.mark} crew repairs roofs in Lakewood.`,
        quote: `The ${t.mark} crew repairs roofs in Lakewood.`,
      };
      answer = { facts: [fact, { ...fact, quote: `${t.mark} never said this` }] };
      await extract(t, payload as Json);
      expect(await factsOf(t)).not.toEqual([]);
      // An answer nobody can read; the event of the other's page; the same with the own source.
      answer = { facts: `${secret(t)} ${other.tenantId}` };
      await quiet(extract(t, payload as Json));
      await quiet(extract(t, pageOf(other).payload as Json));
      await quiet(extract(t, { ...pageOf(other).payload, sourceId: pageOf(t).sourceId } as Json));
      // A version that failed with a text for a code, a touch, and an error with a loud text.
      expect(new VersionFailure(key, secret(t))).toMatchObject({
        code: 'error',
        message: 'the version failed: error',
      });
      const unit = pageOf(other).unit;
      await quiet(
        runUnit(key, t.tenantId, () => Promise.reject(new VersionFailure(key, secret(t))), unit),
      );
      await quiet(
        runUnit(key, t.tenantId, async (v) => {
          await v.mayAct(ACTS.touch);
          throw loud(t);
        }),
      );
      // The transaction of the other, and a figure whose automation throws.
      await quiet(
        runUnit(key, t.tenantId, (v) =>
          commitChange(
            other.db,
            aChange((tx) => v.noteRun(tx, { ok: true })),
          ),
        ),
      );
      await plantUnit(t, key, { unit: 'due' });
      await quiet(results(t, { key, day: null, tenantId: other.tenantId }));
      // The platform fails, loudly.
      const real = automationHooks.platform as Platform;
      automationHooks.platform = {
        automation_state: () => Promise.reject(loud(t)),
        automation_content: () => Promise.reject(loud(t)),
        automation_totals_put: () => Promise.reject(loud(t)),
      };
      await quiet(goodRun(key, t.tenantId));
      await putTotals(t.db, key, today());
      automationHooks.platform = real;
      const input = { scope: 'tenant', tenantId: t.tenantId, key, freeze: true, rev: 0 };
      expect((await asStaff('switch', input)).status).toBe(200);
    }

    const entries = new Map<Tenant, string[]>();
    for (const t of [a, b]) {
      entries.set(
        t,
        (await written(t)).filter((x) => !already.has(x)),
      );
    }
    // The control: the runs left their records, the failed ones too, and lines in the log.
    for (const t of [a, b]) {
      const all = entries.get(t)?.join('\n') ?? '';
      for (const trace of ['automations.unit.failed', 'knowledge.item.extract']) {
        expect(all).toContain(trace);
      }
      expect(lines.filter((l) => l.includes(t.tenantId)).length).toBeGreaterThan(2);
    }
    for (const event of ['state_unreadable', 'totals_failed', 'results_failed']) {
      expect(lines.join('\n')).toContain(`automations.${event} `);
    }

    const texts = [a.mark, b.mark, 'repairs roofs', 'Lakewood'];
    const holds = (all: readonly string[], words: readonly string[]) =>
      all.filter((x) => words.some((word) => x.includes(word)));
    const idsOf = (t: Tenant) => [t.tenantId, pageOf(t).sourceId, pageOf(t).unit];
    expect(holds(lines, texts)).toEqual([]);
    expect(lines.filter((l) => l.includes(a.tenantId) && l.includes(b.tenantId))).toEqual([]);
    for (const [t, other] of [
      [a, b],
      [b, a],
    ] as const) {
      expect(holds(entries.get(t) ?? [], [...texts, ...idsOf(other)])).toEqual([]);
      const ofStaff = await platform(
        `select x::text as x from platform.staff_audit x
          where target = $1 and detail ->> 'tenantId' = $2`,
        [`automation:${key}`, t.tenantId],
      );
      expect(ofStaff).toHaveLength(1);
      expect(holds(textsOf(ofStaff), [...texts, ...idsOf(other)])).toEqual([]);
    }
    const events = await platform(
      'select e::text as x from platform.automation_events e where key = $1',
      [key],
    );
    expect(events).toHaveLength(2);
    expect(holds(textsOf(events), [...texts, ...idsOf(a), ...idsOf(b)])).toEqual([]);
  });
});

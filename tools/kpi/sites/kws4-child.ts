// A worker of KWS4 (./kws4.mjs): `node --import tsx tools/kpi/sites/kws4-child.ts <json>` with
// `{ seed, histories, worker, workers }`, its environment pointed at the measurement's own database.
// It plays every `workers`th history, each on a site of its own and several side by side, and prints
// `KWS4_WRONG <json>` for each page nobody agreed to and at the end `KWS4_FOUND <json>`.
//
// The steps go through the store as the procedures and staff call it. After each group of steps the
// page is asked for through `createSiteApp`, whose clock first moves past everything that is kept,
// so what is answered is what the server says now and not a moment ago. ./kws4-judge.mjs judges it.
import postgres from 'postgres';
import type { Actor, TestTenant } from '../../../packages/db/src/contract.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb, setDbLimits } from '../../../packages/db/src/index.ts';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { createTestTenant } from '../../../packages/db/src/testing.ts';
import { NotFoundError } from '../../../packages/records/src/index.ts';
import {
  approveVersion,
  createSiteApp,
  flagVersion,
  giveFeedback,
  goBack,
  pauseSite,
  readSite,
  resumeSite,
  SITE_HOST_TTL_MS,
  SITE_RUNTIME_TTL_MS,
  type SiteState,
  SiteStoreError,
  type SiteView,
  type SiteYesPurpose,
  saveVersion,
  setRiskCheck,
  stopSite,
  withdrawApproval,
} from '../../../packages/server/src/sites/index.ts';
import { SITE_LOADED_TTL_MS } from '../../../packages/server/src/sites/pages.ts';
import { changeSite } from '../../../packages/server/src/sites/store.ts';
import { EXAMPLE_SITES } from '../../../packages/site/src/examples/index.ts';
import { canonicalSite, type SiteDoc } from '../../../packages/site/src/index.ts';
import { judge, markIn, markOf, NOTHING_BEFORE, READ } from './kws4-judge.mjs';
import { historyOf } from './kws4-plan.mjs';
import { loadFixtures } from './server-fixtures.mjs';

/** Histories of this worker at the same time, each in a tenant of its own. */
const SIDE_BY_SIDE = 6;
/** The tenants of a worker, whose sites are those of all its histories. */
const TENANTS = 24;
/** Longer than anything of a page is kept, on the clock of the app. */
const PAST_KEPT_MS = Math.max(SITE_HOST_TTL_MS, SITE_RUNTIME_TTL_MS, SITE_LOADED_TTL_MS) + 1_000;

interface Step {
  kind: string;
  which: number;
  how: number;
}
interface Saved {
  versionId: string;
  sha256: string;
}
interface History {
  n: number;
  t: TestTenant;
  siteId: string;
  host: string;
  versions: Saved[];
  documents: number;
  before: { shown: string | null; standing: string[] };
}

const { seed, histories, worker, workers } = JSON.parse(process.argv[2] ?? '{}') as {
  seed: number;
  histories: number;
  worker: number;
  workers: number;
};
// Whoever started it is gone: its pipe has closed.
process.stdin.resume().once('close', () => process.exit(1));

setDbLimits({ tenantConnections: SIDE_BY_SIDE + 3, platformConnections: 3 });
const { emptySite, nameSite, setFeatures } = await loadFixtures();
const migrator = postgres(process.env.MIGRATOR_TENANT_DATABASE_URL ?? '', {
  max: 3,
  onnotice: () => {},
  types: JSON_TYPES,
});

const found = {
  histories: 0,
  answers: {} as Record<string, number>,
  unagreed: 0,
  dark: 0,
  repeated: 0,
  done: {} as Record<string, number>,
  refused: {} as Record<string, number>,
  /** Of those done, the ones that changed nothing. */
  idle: {} as Record<string, number>,
};
/** The yeses taken back, by their rows. */
let withdrawn = 0;
const count = (counts: Record<string, number>, what: string): void => {
  counts[what] = (counts[what] ?? 0) + 1;
};

// ---------- the look at suspicious websites ----------

/** Documents the look finds something in: at once, or only from the second look on. */
const suspicious = new Map<string, 'at_once' | 'later'>();
setRiskCheck((doc) => {
  const when = suspicious.get(doc.name);
  if (when === 'later') suspicious.set(doc.name, 'at_once');
  return when === 'at_once' ? ['fake_bank'] : [];
});

// ---------- the documents ----------

const example = EXAMPLE_SITES.find((site) => site.imageIds.length === 0)?.doc;
if (!example) throw new Error('no example without pictures');
const paths = example.pages.map((page) => page.path);
const docOf = (mark: string): SiteDoc => ({ ...structuredClone(example), name: mark }) as SiteDoc;

// ---------- the steps ----------

const person = (): Actor => ({ userId: newId(), staffId: null, requestId: `kws4-${newId()}` });
const staff = (): Actor => ({ userId: null, staffId: newId(), requestId: `kws4-${newId()}` });

/** One of the versions; the newest more often than any other. */
function oneOf(versions: readonly Saved[], which: number): Saved {
  const newest = versions.length - 1;
  const at = which < 0.5 ? newest : Math.floor((which - 0.5) * 2 * versions.length);
  return versions[Math.min(at, newest)] as Saved;
}

async function sayYes(h: History, step: Step, view: SiteView, purpose: SiteYesPurpose) {
  const { how } = step;
  const live = h.versions.find((one) => one.versionId === view.live?.versionId);
  const offline = h.versions.filter((one) => one !== live);
  // One in eight agrees once more to what is online, and everybody where there is nothing else.
  const version = live && (how < 0.125 || offline.length === 0) ? live : oneOf(offline, step.which);
  const other = h.versions.find((one) => one.versionId !== version.versionId);
  const state = await approveVersion(getTenantDb(h.t.tenantId), how > 0.97 ? staff() : person(), {
    siteId: h.siteId,
    versionId: version.versionId,
    // Somebody was shown another version, or an older state of the site.
    sha256: how > 0.94 && how <= 0.97 && other ? other.sha256 : version.sha256,
    purpose,
    expectedRev: how > 0.91 && how <= 0.94 ? view.rev - 1 : view.rev,
  });
  if (purpose === 'go_live' && state.rev === view.rev) found.repeated += 1;
}

async function save(h: History, { how }: Step): Promise<void> {
  h.documents += 1;
  const mark = markOf(h.n, h.documents);
  if (how < 0.05) suspicious.set(mark, 'at_once');
  else if (how < 0.09) suspicious.set(mark, 'later');
  const { versionId, sha256 } = await saveVersion(
    getTenantDb(h.t.tenantId),
    person(),
    { siteId: h.siteId, doc: docOf(mark), origin: 'person', basedOn: null },
    [],
  );
  h.versions.push({ versionId, sha256 });
}

function take(h: History, step: Step, view: SiteView): Promise<unknown> {
  // The first step of all, when there is no version to choose.
  if (step.kind === 'save') return save(h, step);
  const { siteId } = h;
  const db = getTenantDb(h.t.tenantId);
  const { versionId } = oneOf(h.versions, step.which);
  switch (step.kind) {
    case 'go_live':
    case 'test':
      return sayYes(h, step, view, step.kind);
    case 'feedback':
      return giveFeedback(db, person(), { siteId, versionId, text: 'The phone number is wrong' });
    case 'withdraw':
      return withdrawApproval(db, person(), { siteId, versionId });
    case 'back':
      return goBack(db, person(), { siteId, expectedRev: view.rev });
    case 'pause':
      return pauseSite(db, person(), { siteId });
    case 'resume':
      return resumeSite(db, person(), { siteId });
    case 'stop':
      return stopSite(getTenantDb(h.t.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
    case 'flag':
      return changeSite(db, staff(), siteId, {
        action: 'site.version.flag',
        apply: (tx) => flagVersion(tx, versionId, ['fake_bank']),
      });
    case 'clear':
      // The procedure of staff comes with TWS12; until then this is the row it writes.
      return changeSite(getTenantDb(h.t.tenantId, 'admin'), staff(), siteId, {
        action: 'site.version.clear',
        apply: (tx) =>
          tx.query(
            `insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'staff_cleared')`,
            [tx.tenantId, newId(), siteId, versionId],
          ),
      });
    default:
      throw new Error(`no such step: ${step.kind}`);
  }
}

/**
 * What is done for a planned step. A "back" where there is nothing to go back to is mostly a yes
 * instead, or hardly any would be done; every second yes on a paused site is a "resume", for else
 * nearly all of them would come where nothing is paused.
 */
function played({ kind, how }: Step, view: SiteView): string {
  if (kind === 'back' && view.previous === null && how < 0.8) return 'go_live';
  if (kind === 'go_live' && view.status === 'paused' && how >= 0.5) return 'resume';
  return kind;
}

/** Takes a step. A refusal of the store is an outcome like any other, every other error is not. */
async function tried(h: History, planned: Step, view: SiteView): Promise<string> {
  const step = { ...planned, kind: played(planned, view) };
  try {
    const state = await take(h, step, view);
    count(found.done, step.kind);
    if (step.kind === 'pause' || step.kind === 'resume') {
      if ((state as SiteState).rev === view.rev) count(found.idle, step.kind);
    }
    return step.kind;
  } catch (error) {
    if (!(error instanceof SiteStoreError) && !(error instanceof NotFoundError)) throw error;
    const code = error instanceof SiteStoreError ? error.code : 'not_found';
    count(found.refused, code);
    return `${step.kind} (${code})`;
  }
}

// ---------- the page, and the judge ----------

let clock = Date.now();
const app = createSiteApp({ routes: [], now: () => clock });

/** What `READ` gives. */
interface Rows {
  status: string;
  versions: object[];
  approvals: { decision: string }[];
  flags: object[];
}

async function readRows({ t, siteId }: History, mark: string | null): Promise<Rows> {
  const [row] = await migrator.begin(async (sql) => {
    await sql`select set_config('app.tenant_id', ${t.tenantId}, true)`;
    return sql.unsafe(READ, [t.tenantId, siteId, mark ?? '']);
  });
  if (!row) throw new Error('the site is gone');
  return row as unknown as Rows;
}

async function look(h: History, page: number, steps: readonly string[]): Promise<void> {
  clock += PAST_KEPT_MS;
  const path = paths[Math.floor(page * paths.length)];
  const answer = await app.fetch(new Request(`https://${h.host}${path}`, { redirect: 'manual' }));
  const html = await answer.text();
  count(found.answers, String(answer.status));
  const shown = answer.status === 200;
  const mark = shown ? markIn(html) : null;
  const rows = await readRows(h, mark);
  // A page without a mark is judged as one that no version has.
  const { wrong, next } = judge(rows, shown ? (mark ?? '') : null, h.before, canonicalSite);
  h.before = next;
  if (answer.status === 404 && rows.status === 'live') found.dark += 1;
  if (wrong.length === 0) return;
  found.unagreed += 1;
  console.log(`KWS4_WRONG ${JSON.stringify({ history: h.n, path, mark, wrong, steps })}`);
}

async function play(n: number, t: TestTenant): Promise<void> {
  const siteId = await emptySite(t);
  // Not a single letter: digits are read as letters too, so `h3110` is the reserved `hello`.
  const host = await nameSite(t.tenantId, siteId, `history${n}.${process.env.SITES_DOMAIN}`);
  const before = NOTHING_BEFORE;
  const h: History = { n, t, siteId, host, versions: [], documents: 0, before };
  const taken: string[] = [];
  for (const { steps, page } of historyOf(seed, n)) {
    const view = await readSite(getTenantDb(t.tenantId), siteId);
    const done = await Promise.allSettled(steps.map((step: Step) => tried(h, step, view)));
    const failed = done.find((one) => one.status === 'rejected');
    if (failed) throw failed.reason;
    taken.push(done.map((one) => (one as PromiseFulfilledResult<string>).value).join(' + '));
    await look(h, page, taken);
  }
  const { approvals } = await readRows(h, null);
  withdrawn += approvals.filter(({ decision }) => decision === 'withdrawn').length;
  found.histories += 1;
}

// ---------- the run ----------

const tenants: TestTenant[] = [];
for (let i = 0; i < Math.min(TENANTS, histories); i++) {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true });
  tenants.push(t);
}
const waiting = Array.from({ length: histories }, (_, n) => n).filter(
  (n) => n % workers === worker,
);
const lane = async (i: number): Promise<void> => {
  // The tenants are shared out among the lanes, so that no tenant has two histories at once.
  const mine = tenants.filter((_, at) => at % SIDE_BY_SIDE === i);
  let turn = 0;
  for (let n = waiting.shift(); n !== undefined; n = waiting.shift()) {
    await play(n, mine[turn++ % mine.length] as TestTenant);
    if (found.histories % 500 === 0) console.log(`KWS4_AT ${found.histories}`);
  }
};
const lanes = Math.min(SIDE_BY_SIDE, tenants.length);
await Promise.all(Array.from({ length: lanes }, (_, i) => lane(i)));
await migrator.end();
found.idle.withdraw = (found.done.withdraw ?? 0) - withdrawn;
console.log(`KWS4_FOUND ${JSON.stringify(found)}`);
process.exit(0);

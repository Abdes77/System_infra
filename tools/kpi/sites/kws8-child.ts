// A worker of KWS8 (./kws8.mjs): `node --import tsx tools/kpi/sites/kws8-child.ts <json>` with
// `{ seed, histories | history, worker, workers, lanes, bundles, entry }`, its environment pointed at
// the measurement's own database. `worker: null` only plants each fault once (./kws8-faults.ts) and
// prints `KWS8_SEEN <json>`; the others play every `workers`th history, several side by side, and
// print `KWS8_WRONG <json>` for each with a fault and at the end `KWS8_FOUND <json>`.
//
// Each lane has processes of its own, one of the websites and two of the jobs, which are killed and
// started again; the worker itself is the people who send, the staff and whoever looks at the clock.
// One history of a lane is over, with nothing left to do, before the next one starts.
import postgres from 'postgres';
import { commitVersion } from '../../../packages/config/src/server/index.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb, setDbLimits } from '../../../packages/db/src/index.ts';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { createTestTenant } from '../../../packages/db/src/testing.ts';
import { rebuildPointers } from '../../../packages/jobs/src/index.ts';
import { recordTablesOf } from '../../../packages/records/src/testing.ts';
import {
  acceptEntry,
  discardEntry,
  EntryKeptError,
} from '../../../packages/server/src/sites/entries/decide.ts';
import {
  closeEntry,
  eraseSitePerson,
  recordSiteOutcome,
  releaseEntry,
  storeEntry,
} from '../../../packages/server/src/sites/index.ts';
import {
  actor,
  bind,
  type LeadSide,
  leadIds,
  leadObjects,
  leadStore,
  staffLead,
} from '../../../packages/server/test/sites/entries/lead-support.ts';
import { inChange } from '../../../packages/server/test/sites/seams-support.ts';
import {
  example,
  type Online,
  onlineSite,
} from '../../../packages/server/test/sites/serve-support.ts';
import { platformSql, setFeatures } from '../../../packages/server/test/sites/support.ts';
import { setup } from './kws8-database.ts';
import { plantAll, proofHistory, type Query } from './kws8-faults.ts';
import {
  type EntryRow,
  type Facts,
  judge,
  type LeadRow,
  type Sent,
  type Words,
} from './kws8-judge.ts';
import { ask, send, type Website } from './kws8-people.ts';
import { type History, historyOf, type Moment } from './kws8-plan.ts';
import { killHeld, Process } from './kws8-process.ts';
import type { Arm } from './kws8-seams.ts';
import { takeBack, useVisitors } from './kws8-visitors.ts';

interface Options {
  seed: number;
  histories: number;
  /** This one alone. */
  history: number | null;
  /** Null: only the faults are planted. */
  worker: number | null;
  workers: number;
  lanes: number;
  /** The file that loads a bundle, and the two bundles. */
  entry: string;
  site: string;
  jobs: string;
}
const options = JSON.parse(process.argv[2] ?? '{}') as Options;
// Whoever started it is gone: its pipe has closed.
process.stdin.resume().once('close', () => process.exit(1));

setDbLimits({ tenantConnections: options.lanes * 2, platformConnections: 2 });
useVisitors();
const sql = postgres(process.env.MIGRATOR_TENANT_DATABASE_URL ?? '', {
  max: options.lanes * 2 + 1,
  onnotice: () => {},
  types: JSON_TYPES,
});

/** The page the form stands on, as somebody comes to it from an advertisement. */
const FROM = '/contact?utm_source=paper&utm_campaign=roof&gclid=Click987';
/** A queue gives up after so many passes in which the other one had the workspace's job. */
const PASSES = 5_000;
/** How long the last part of the job stays open once somebody waits for its locks. */
const OPEN_MS = 25;
/** How long somebody waits to see that two changes have met; the job may have been killed. */
const MEET_MS = 1_000;
/** A workspace's day takes 1,000 entries without a word; a lane begins another one before. */
const DAY = 600;

const found = {
  histories: 0,
  wrong: { lost: 0, twice: 0, doubled: 0, changed: 0, trace: 0 } as Record<string, number>,
  kills: {} as Record<string, number>,
  back: {} as Record<string, number>,
  acts: {} as Record<string, number>,
  said: {} as Record<string, number>,
  entries: {} as Record<string, number>,
  /** Times two queues were at a together, with two entries of one person or with the same one. */
  together: {} as Record<string, number>,
  starts: 0,
  /** Milliseconds of the lanes by what they were spent on. */
  spent: {} as Record<string, number>,
};
const count = (counts: Record<string, number>, what: string, by = 1): void => {
  counts[what] = (counts[what] ?? 0) + by;
};
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** The first thing that went wrong with the run itself; it ends the run. */
let broken: (error: Error) => void = () => {};
const broke = new Promise<never>((_, reject) => {
  broken = reject;
});
broke.catch(() => {});

// ---------- a lane ----------

/** The part of the job after which it is done; of the other moments none. */
const seamOfBack = (moment: Moment): string => (moment === 'open' ? 'c' : moment);

/** A place for one process, which is started again when it dies. */
class Place {
  #now: Promise<Process>;
  arms: Arm[] = [];
  onAsk: Process['onAsk'] = async () => false;
  constructor(
    readonly bundle: string,
    readonly killed: (seam: string) => void,
  ) {
    this.#now = this.#start();
  }
  async #start(): Promise<Process> {
    found.starts += 1;
    const one = await Process.start(options.entry, this.bundle, broken);
    one.onAsk = async (seam, of) => {
      const over = await this.onAsk(seam, of);
      if (over) this.arms = this.arms.filter((arm) => arm.seam !== seam || arm.how !== 'ask');
      return over;
    };
    one.arm(this.arms);
    void one.ended.then(() => {
      if (one.diedAt !== null) {
        this.arms = this.arms.filter((arm) => arm.how !== 'kill');
        this.killed(one.diedAt);
      }
      this.#now = this.#start();
      this.#now.catch(broken);
    });
    return one;
  }
  /** The process that is there, or the next one. */
  async process(): Promise<Process> {
    for (;;) {
      const one = await this.#now;
      if (!one.over) return one;
      await pause(0);
    }
  }
  async arm(arms: Arm[]): Promise<void> {
    this.arms = arms;
    (await this.process()).arm(arms);
  }
}

interface Workspace extends LeadSide {
  records: string;
}
async function newWorkspace(crowded: boolean): Promise<Workspace> {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { core: true, 'sites.core': true, 'sites.forms': true });
  // The day is over before it starts.
  if (crowded) {
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [t.tenantId, JSON.stringify({ 'sites.entries_day': 0 })],
    );
  }
  const db = getTenantDb(t.tenantId);
  const ids = leadIds();
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects: leadObjects(ids) },
  });
  const { records } = await recordTablesOf(db);
  const side = { t, db, ids, records, site: { siteId: '', versionId: '', approvalId: '' } };
  await bind(side, ids);
  return side;
}

/** Statements of the judge and of the run itself, as the migrator, in a workspace. */
async function asMigrator<T>(
  tenantId: string,
  work: (query: Query) => Promise<T>,
  { undo = false } = {},
): Promise<T> {
  const undone = new Error('undone');
  let value: T | undefined;
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const query: Query = async <R>(text: string, params: unknown[] = []) =>
        (await tx.unsafe(text, params as never[])) as unknown as R[];
      value = await work(query);
      if (undo) throw undone;
    });
  } catch (error) {
    if (error !== undone) throw error;
  }
  return value as T;
}

/** What is known of a history while it is played. */
class Play {
  readonly sent: Sent[] = [];
  readonly acts: Facts['acts'] = {
    accepted: [],
    discarded: [],
    closed: [],
    held: [],
    released: [],
    back: [],
    deleted: [],
    erased: [],
  };
  readonly visitors: (string | null)[];
  before: LeadRow[] = [];
  /** The log up to here is of other histories. */
  since = 0;
  /** What was started at a part that is still open. */
  readonly pending: Promise<unknown>[] = [];
  /** What is still to happen at a part of the job: each once, at the first entry it fits. */
  readonly left: { back: History['back']; lead: History['lead']; kill: History['kill'] };
  /** The sendings that reached the door, for its own count of an hour. */
  posts = 0;

  constructor(
    readonly h: History,
    readonly side: Workspace,
    readonly online: Online,
  ) {
    this.left = { back: h.back, lead: h.lead, kill: h.kill };
    this.visitors = h.people.map(({ visitor }) => (visitor ? newId() : null));
  }
  get siteId(): string {
    return this.online.siteId;
  }
  get tenantId(): string {
    return this.side.t.tenantId;
  }

  async facts(query: Query): Promise<Facts> {
    const { tenantId, siteId } = this;
    const raw = async <R>(text: string, params: unknown[]): Promise<R[]> =>
      (await query<{ row: R }>(text, params)).map(({ row }) => row);
    const log = await query<Facts['log'][number]>(
      `select seq::int as seq, what, op, id::text as id, old, new from kws8.log
        where tenant_id = $1::uuid and seq > $2 order by seq`,
      [tenantId, this.since],
    );
    const leads = log
      .filter(({ what, op }) => what === 'lead' && op === 'insert')
      .map(({ id }) => id);
    return {
      sent: this.sent,
      fields: this.side.ids,
      before: this.before,
      acts: this.acts,
      log,
      rows: {
        entries: await raw(
          `select to_jsonb(e) as row from tenant.site_entries e
            where e.tenant_id = $1::uuid and e.site_id = $2::uuid order by e.id`,
          [tenantId, siteId],
        ),
        outcomes: await raw(
          `select to_jsonb(o) as row from tenant.site_outcomes o
            where o.tenant_id = $1::uuid and o.site_id = $2::uuid order by o.id`,
          [tenantId, siteId],
        ),
        // Every lead of this history, and every other one somebody of it has made meanwhile.
        leads: await raw(
          `select to_jsonb(r) as row from ${this.side.records} r
            where r.tenant_id = $1::uuid and r.type_id = $2::uuid
              and (r.id = any($3::uuid[]) or r.data ->> $4 like $5) order by r.id`,
          [tenantId, this.side.ids.typeId, leads, this.side.ids.name, `Person ${this.h.n} %`],
        ),
      },
    };
  }

  // ---- what people and staff do ----

  async takeBack(
    visitorId: string,
    moment: Moment,
    hooks: Parameters<typeof takeBack>[2] & { met?: () => boolean } = {},
  ): Promise<void> {
    const all = this.h.back?.all ?? true;
    await takeBack(this.side.db, { siteId: this.siteId, visitorId, all }, hooks);
    this.acts.back.push({ visitorId, all });
    // `store` is counted when the entry shows it (`judged`).
    if (moment !== 'store' && (hooks.met?.() ?? true)) count(found.back, moment);
  }
  /** Whether connection `pid` waits for another one (`waits`), or another one for it, in time. */
  async meets(pid: number, waits: boolean): Promise<boolean> {
    for (const until = performance.now() + MEET_MS; performance.now() < until; await pause(4)) {
      const [row] = await sql`
        select case when ${waits} then cardinality(pg_blocking_pids(${pid})) > 0
          else exists (select 1 from pg_locks w
                        where not w.granted and ${pid}::int = any(pg_blocking_pids(w.pid))) end as met`;
      if (row?.met === true) return true;
    }
    return false;
  }

  async lead(act: 'delete' | 'erase', id: string): Promise<boolean> {
    const { side, tenantId } = this;
    const row = await this.#leadRow(id);
    if (row === undefined) return false;
    if (act === 'delete') {
      const store = await leadStore(side);
      await store.remove(side.ids.typeId, id, { expectedVersion: row.version });
      this.acts.deleted.push(id);
      count(found.acts, 'lead deleted');
      return true;
    }
    const erase = () =>
      inChange(side.t, async (tx) => {
        await tx.query(
          `select 1 from ${side.records} where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tx.tenantId, id],
        );
        await eraseSitePerson(tx, side.ids.typeId, id);
        await tx.query(
          `update ${side.records} set data = '{}'::jsonb
            where tenant_id = $1::uuid and id = $2::uuid and data <> '{}'::jsonb`,
          [tx.tenantId, id],
        );
      });
    const now = () =>
      asMigrator(tenantId, async (query) => {
        const [last] = await query<{ seq: number }>(
          'select coalesce(max(seq), 0)::int as seq from kws8.log where tenant_id = $1::uuid',
          [tenantId],
        );
        const there = await query<{ id: string }>(
          `select id::text as id from tenant.site_entries
            where tenant_id = $1::uuid and site_id = $2::uuid`,
          [tenantId, this.siteId],
        );
        return { seq: last?.seq ?? 0, there: there.map((one) => one.id) };
      });
    const { seq: from, there } = await now();
    // As the head of entries/erase.ts asks of its caller: again when the entries moved, and once
    // more when it is committed.
    for (let times = 0; times < 2; ) {
      try {
        await erase();
        times += 1;
      } catch (error) {
        if ((error as { code?: unknown }).code !== 'entries_moved') throw error;
        count(found.acts, 'erasure begun again');
      }
    }
    this.acts.erased.push({ id, from, until: (await now()).seq, there });
    count(found.acts, 'person erased');
    return true;
  }
  async #leadRow(id: string): Promise<LeadRow | undefined> {
    const { tenantId, side } = this;
    const [one] = await asMigrator(tenantId, (query) =>
      query<{ row: LeadRow }>(
        `select to_jsonb(r) as row from ${side.records} r
          where r.tenant_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null`,
        [tenantId, id],
      ),
    );
    return one?.row;
  }
  /** A lead there is, of somebody of this history. */
  async anyLead(): Promise<string | undefined> {
    const { tenantId, side, h } = this;
    const [one] = await asMigrator(tenantId, (query) =>
      query<{ id: string }>(
        `select r.id::text as id from ${side.records} r
          where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
            and r.data ->> $3 like $4 order by r.data ->> $3 limit 1`,
        [tenantId, side.ids.typeId, side.ids.name, `Person ${h.n} %`],
      ),
    );
    return one?.id;
  }
  async entry(id: string) {
    const { tenantId } = this;
    const [one] = await asMigrator(tenantId, (query) =>
      query<{ visitor: string | null; record: string | null; keys: string[] }>(
        `select visitor_id::text as visitor, record_id::text as record, person_keys as keys
           from tenant.site_entries where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, id],
      ),
    );
    return one;
  }
}

class Lane {
  readonly site: Place;
  readonly jobs: readonly [Place, Place];
  #workspaces: [Workspace, Workspace] | null = null;
  /** What was sent to them so far. */
  #sent = 0;
  #open = 0;
  /** What is played now. */
  #play: Play | null = null;
  constructor() {
    const killed = (seam: string) => {
      count(found.kills, seam);
      if (this.#play?.left.kill === seam) this.#play.left.kill = null;
    };
    this.site = new Place(options.site, killed);
    this.jobs = [new Place(options.jobs, killed), new Place(options.jobs, killed)];
  }

  async #workspace(crowded: boolean): Promise<Workspace> {
    if (this.#workspaces === null || this.#sent > DAY) {
      this.#workspaces = [await newWorkspace(false), await newWorkspace(true)];
      this.#sent = 0;
    }
    return this.#workspaces[crowded ? 1 : 0];
  }
  async #timed<T>(what: string, work: () => Promise<T>): Promise<T> {
    const from = performance.now();
    try {
      return await work();
    } finally {
      count(found.spent, what, performance.now() - from);
    }
  }

  async play(h: History): Promise<Play> {
    const side = await this.#workspace(h.crowded);
    const play = await this.#timed('made', () => this.#make(h, side));
    this.#play = play;
    await this.#timed('sent', () => this.#people(play));
    await this.#timed('worked', async () => {
      await this.#act(play, 'before');
      await this.#work(play, h.pair);
      await this.#decide(play);
      await this.#work(play);
      await this.#act(play, 'after');
      // Once more everything that is not recorded as done, as after the loss of a queue.
      await rebuildPointers({ tenantId: play.tenantId });
      await this.#work(play);
    });
    this.#sent += play.sent.length;
    return play;
  }

  async #make(h: History, side: Workspace): Promise<Play> {
    const online = await onlineSite(example('consultancy'), { t: side.t });
    const play = new Play(h, side, online);
    await asMigrator(play.tenantId, async (query) => {
      const [last] = await query<{ seq: number }>(
        'select coalesce(max(seq), 0)::int as seq from kws8.log where tenant_id = $1::uuid',
        [play.tenantId],
      );
      play.since = last?.seq ?? 0;
      for (const visitor of play.visitors) {
        if (visitor === null) continue;
        await query('insert into kws8.visitors values ($1::uuid, $2::uuid, $3::uuid, true)', [
          play.tenantId,
          play.siteId,
          visitor,
        ]);
      }
    });
    for (const { known } of h.people) {
      for (const { name, email, phone } of known) {
        await staffLead(side, { name, ...(email ? { email } : {}), ...(phone ? { phone } : {}) });
      }
    }
    play.before = (await asMigrator(play.tenantId, (query) => play.facts(query))).rows.leads;
    return play;
  }

  /** The site's own process, as the people reach it. */
  async #website(play: Play): Promise<Website> {
    const base = {
      host: play.online.host,
      port: async () => (await this.site.process()).port,
      busy: (sends: boolean) => {
        this.#open += 1;
        if (sends) play.posts += 1;
        return () => {
          this.#open -= 1;
        };
      },
    };
    const page = await ask(base, FROM);
    if (page.status !== 200) throw new Error(`the page was answered ${page.status}`);
    return { ...base, page: page.text, path: FROM };
  }

  async #people(play: Play): Promise<void> {
    const { h } = play;
    const website = await this.#website(play);
    play.posts = 0;
    let over = false;
    const arms: Arm[] = [];
    if (h.back?.moment === 'store') arms.push({ seam: 'read', how: 'ask' });
    const byItself = h.kill !== null && ['read', 'change', 'answer'].includes(h.kill);
    if (byItself) arms.push({ seam: h.kill as string, how: 'kill' });
    this.site.onAsk = async (_seam, visitorId) => {
      if (visitorId === null || !play.visitors.includes(visitorId)) return false;
      await play.takeBack(visitorId, 'store');
      return true;
    };
    await this.site.arm(arms);
    const killer = this.#killSite(play, () => over);

    const early = h.early
      ? (async () => {
          while (!over) {
            await this.#work(play);
            await pause(15);
          }
        })()
      : null;
    try {
      await Promise.all([
        ...h.people.map((person, p) => this.#person(play, website, person, p)),
        ...h.holds.map((_, at) => this.#hold(play, at)),
      ]);
    } finally {
      over = true;
      await Promise.all([killer, early]);
    }
    await this.site.arm([]);
  }

  async #killSite({ h, siteId }: Play, over: () => boolean): Promise<void> {
    if (h.kill === 'row' || h.kill === 'commit') {
      const site = await this.site.process();
      if (await killHeld(sql, siteId, h.kill, () => [site], over)) count(found.kills, h.kill);
    }
    if (h.kill !== 'site') return;
    await pause(h.killAfterMs);
    // A kill between two sendings is none.
    while (this.#open === 0 && !over()) await pause(1);
    if (over()) return;
    await (await this.site.process()).kill();
    count(found.kills, 'site');
  }

  async #person(
    play: Play,
    website: Website,
    { atOnce, sendings }: History['people'][number],
    p: number,
  ): Promise<void> {
    const { h } = play;
    const one = async (s: number): Promise<void> => {
      const planned = sendings[s] as (typeof sendings)[number];
      await pause(planned.waitMs);
      const message = `Message ${h.n} ${p} ${s}`;
      const { all, plain } = await send(website, planned, {
        visitor: play.visitors[p] ?? null,
        message,
      });
      // Over thirty an hour a site's door asks for a sum, which nobody without script solves.
      const mayBeSuspect = plain && (h.crowded || play.posts > 30);
      for (const told of all) {
        play.sent.push({
          ...told,
          kind: 'form',
          mayBeSuspect,
          visitorId: play.visitors[p] ?? null,
        });
        count(found.said, told.said);
      }
    };
    if (atOnce) await Promise.all(sendings.map((_, s) => one(s)));
    else for (const s of sendings.keys()) await one(s);
  }

  async #hold(play: Play, at: number): Promise<void> {
    const { h, side, online, siteId } = play;
    const { person, name, email, phone, kind, suspect, end } = h.holds[
      at
    ] as History['holds'][number];
    const words: Words = { name, email, phone, message: `Hold ${h.n} ${at}` };
    const visitorId = play.visitors[person] ?? null;
    const landingUrl = `https://${online.host}${FROM}`;
    const consent = visitorId === null ? 'unknown' : 'granted';
    const { entryId } = await inChange(side.t, (tx) =>
      storeEntry(tx, {
        site: { tenantId: play.tenantId, siteId, host: online.host },
        ticket: {
          command: newId(),
          versionId: online.versionId,
          pageKey: 'contact',
          sectionId: 'contact-form',
        },
        kind,
        reference: `kws8-${at}`,
        hold: true,
        person: { name, email, phone },
        answers: [{ label: 'message', kind: 'message', value: words.message }],
        suspect,
        visitorId,
        landingUrl,
        consent,
      }),
    );
    play.sent.push({ words, kind, said: 'sent', mayBeSuspect: false, visitorId });
    count(found.said, 'held');
    if (end === 'stay') {
      play.acts.held.push(entryId);
      return;
    }
    await pause(10);
    if (end === 'close') {
      await inChange(side.t, (tx) => closeEntry(tx, entryId, 'not_paid'));
      play.acts.closed.push(entryId);
      count(found.acts, 'closed');
      return;
    }
    const outcomeId = await inChange(side.t, async (tx) => {
      const order = kind === 'order';
      const { id } = await recordSiteOutcome(tx, {
        siteId,
        versionId: online.versionId,
        pageKey: 'contact',
        sectionId: 'contact-form',
        via: order ? 'shop' : 'booking',
        sourceId: newId(),
        kind: order ? 'sale' : 'booking',
        at: new Date().toISOString(),
        typeId: order ? null : newId(),
        recordId: newId(),
        amount: order ? { minor: 12_500, currency: 'SEK' } : null,
        visitorId,
        landingUrl,
        consent,
      });
      await releaseEntry(tx, entryId, id);
      return id;
    });
    play.acts.released.push({ id: entryId, outcomeId });
    count(found.acts, 'released');
  }

  /** What is planned for before all work or after it. */
  async #act(play: Play, moment: 'before' | 'after'): Promise<void> {
    const { h } = play;
    const visitor = play.visitors[0];
    if (h.back?.moment === moment && visitor) await play.takeBack(visitor, moment);
    if (h.lead?.moment === moment) {
      const id = await play.anyLead();
      if (id !== undefined) await play.lead(h.lead.act, id);
    }
  }

  async #decide(play: Play): Promise<void> {
    const { h, side, tenantId, siteId } = play;
    const suspects = await asMigrator(tenantId, (query) =>
      query<{ id: string }>(
        `select id::text as id from tenant.site_entries
          where tenant_id = $1::uuid and site_id = $2::uuid and state = 'received' and suspect
          order by id`,
        [tenantId, siteId],
      ),
    );
    for (const [i, { id }] of suspects.entries()) {
      const what = h.decide[i % h.decide.length] as number;
      if (what < 0.6) {
        if (await acceptEntry(side.db, actor, id)) play.acts.accepted.push(id);
        count(found.acts, 'accepted');
      } else if (what < 0.8) {
        try {
          await discardEntry(side.db, actor, id);
          play.acts.discarded.push(id);
          count(found.acts, 'discarded');
        } catch (error) {
          if (!(error instanceof EntryKeptError)) throw error;
        }
      }
    }
  }

  /** A withdrawal that has its locks when this is over, and commits when the last part is open. */
  async #backOpen(play: Play, visitorId: string): Promise<void> {
    await new Promise<void>((written) => {
      let met = false;
      const back = play.takeBack(visitorId, 'open', {
        beforeCommit: async (pid) => {
          written();
          met = await play.meets(pid, false);
        },
        met: () => met,
      });
      back.catch(broken);
      play.pending.push(back);
    });
  }
  /** A withdrawal that comes while the last part is open, and waits for it. */
  async #backWaits(play: Play, visitorId: string): Promise<void> {
    let met = false;
    const pid = await new Promise<number>((begun) => {
      const back = play.takeBack(visitorId, 'd', { begun, met: () => met });
      back.catch(broken);
      play.pending.push(back);
    });
    met = await play.meets(pid, true);
  }

  /**
   * Runs the jobs until there are none, with what is still to happen at their parts. `pair`: by two
   * queues, which are brought together at a.
   */
  async #work(play: Play, pair: History['pair'] = null): Promise<void> {
    const { tenantId, left } = play;
    const [first, second] = this.jobs;
    const places = pair === null ? [first] : this.jobs;
    /** Who waits at a for the other queue, and which entry or person it has there. */
    let waiting: { place: Place; of: string[]; go: () => void } | null = null;
    /** Of the first queue, told when it is at a for the first time. */
    let arrived: () => void = () => {};
    let alone = pair === null;
    const letGo = (): void => {
      waiting?.go();
      waiting = null;
    };
    const meet = async (place: Place, of: string[]): Promise<void> => {
      if (place === first) arrived();
      if (alone) return;
      const other = waiting;
      if (other !== null && other.place !== place && other.of.some((one) => of.includes(one))) {
        count(found.together, `one ${pair}`);
        letGo();
        return;
      }
      // The second queue has what the first one will come to; the first waits only for its start.
      if (other !== null && place === first) return;
      letGo();
      await new Promise<void>((go) => {
        waiting = { place, of, go };
      });
    };

    /** Whether something is still to happen at this part. */
    const asksAt = (seam: string): boolean =>
      (left.back !== null && seamOfBack(left.back.moment) === seam) ||
      left.lead?.moment === seam ||
      (pair !== null && seam === 'a');
    const askedAt = async (place: Place, seam: string, entryId: string): Promise<boolean> => {
      const entry = await play.entry(entryId);
      /** In the last part whoever comes waits for its locks; it ends when they do. */
      const act = async (work: Promise<unknown>): Promise<void> => {
        if (seam !== 'd') {
          await work;
          return;
        }
        play.pending.push(work);
        work.catch(broken);
        await pause(OPEN_MS);
      };
      if (left.back && seamOfBack(left.back.moment) === seam && entry?.visitor) {
        const { moment } = left.back;
        left.back = null;
        if (moment === 'open') await this.#backOpen(play, entry.visitor);
        else if (moment === 'd') await this.#backWaits(play, entry.visitor);
        else await play.takeBack(entry.visitor, moment);
      }
      if (left.lead?.moment === seam && entry?.record) {
        const { act: what } = left.lead;
        left.lead = null;
        await act(play.lead(what, entry.record));
      }
      if (pair !== null && seam === 'a' && entry) {
        await meet(place, pair === 'entry' ? [entryId] : entry.keys);
      }
      return !asksAt(seam);
    };
    const arm = async (place: Place): Promise<void> => {
      const asks = ['a', 'b', 'c', 'd'].filter(asksAt);
      place.onAsk = (seam, entryId) => askedAt(place, seam, entryId as string);
      await place.arm([
        ...asks.map((seam): Arm => ({ seam, how: 'ask' })),
        ...['a', 'b', 'c', 'd']
          .filter((seam) => left.kill === seam)
          .map((seam): Arm => ({ seam, how: 'kill' })),
      ]);
    };
    const run = async (place: Place) => {
      const ran = await (await place.process()).run(tenantId, PASSES);
      // The other one waits for nobody any more.
      alone = true;
      arrived();
      letGo();
      return ran;
    };

    let over = false;
    for (const place of places) await arm(place);
    const killer = this.#killJobs(play, places, () => over);
    killer.catch(broken);
    try {
      for (;;) {
        const deal = pair === null ? null : await this.#deal(play, pair);
        alone = deal === null;
        const atA = new Promise<void>((resolve) => {
          arrived = resolve;
        });
        const runs = await Promise.all([
          run(first),
          ...(deal === null
            ? []
            : [
                atA.then(async () => {
                  await deal();
                  return run(second);
                }),
              ]),
        ]);
        for (const { job, outcome } of runs.flatMap((ran) => ran ?? [])) {
          if (outcome !== 'done') count(found.acts, `${job} ${outcome}`);
        }
        // What the dead one had taken is queued again, as after the loss of any queue.
        if (!runs.includes(null)) break;
        await rebuildPointers({ tenantId });
      }
      await Promise.all(play.pending.splice(0));
    } finally {
      over = true;
      await killer;
    }
    for (const place of places) await place.arm([]);
  }

  /**
   * Keeps back from the first queue what the second one is to have, and gives the way to hand it
   * over: one entry of each person who has several, or each entry once more. Null: there is nothing
   * to do side by side.
   */
  async #deal({ tenantId, siteId }: Play, pair: 'person' | 'entry') {
    const waiting = await asMigrator(tenantId, (query) =>
      query<{ seq: string; of: string }>(
        `select d.seq::text as seq, e.person_keys[1] as of
           from jobs.due d
           join (select tenant_id, id, payload from tenant.outbox
                 union all select tenant_id, id, payload from tenant.outbox_v2) o
             on o.tenant_id = d.tenant_id and o.id = d.outbox_id
           join tenant.site_entries e
             on e.tenant_id = d.tenant_id and e.id::text = o.payload ->> 'entryId'
          where d.tenant_id = $1::uuid and e.site_id = $2::uuid and e.state = 'received'
            and not e.suspect and d.topic = 'job.sites.entry' and d.run_at <= now()
          order by d.seq`,
        [tenantId, siteId],
      ),
    );
    if (pair === 'entry') {
      if (waiting.length === 0) return null;
      // Read now: the first queue takes the pointers away.
      const seqs = waiting.map(({ seq }) => seq);
      const again = await asMigrator(tenantId, (query) =>
        query<{ outbox_id: string; topic: string }>(
          'select outbox_id::text as outbox_id, topic from jobs.due where seq = any($1::bigint[])',
          [seqs],
        ),
      );
      return () =>
        asMigrator(tenantId, (query) =>
          query(
            `insert into jobs.due (tenant_id, outbox_id, topic)
             select $1::uuid, a.outbox_id, a.topic
               from jsonb_to_recordset($2::jsonb) as a(outbox_id uuid, topic text)`,
            [tenantId, again],
          ),
        );
    }
    const second = waiting.filter(({ of }, i) => {
      const same = waiting.filter((other) => other.of === of);
      return same.length > 1 && same[1] === waiting[i];
    });
    if (second.length === 0) return null;
    const seqs = second.map(({ seq }) => seq);
    const moveTo = (when: string) =>
      asMigrator(tenantId, (query) =>
        query(`update jobs.due set run_at = ${when} where seq = any($1::bigint[])`, [seqs]),
      );
    await moveTo("now() + interval '1 hour'");
    return () => moveTo('now()');
  }

  async #killJobs(play: Play, places: readonly Place[], over: () => boolean): Promise<void> {
    const { h, siteId, left } = play;
    if (left.kill === 'done') {
      const both = await Promise.all(places.map((place) => place.process()));
      if (await killHeld(sql, siteId, 'done', () => both, over)) {
        left.kill = null;
        count(found.kills, 'done');
      }
    }
    if (left.kill !== 'jobs') return;
    const one = await (places[0] as Place).process();
    await pause(h.killAfterMs);
    if (over() || one.over || !one.running) return;
    left.kill = null;
    await one.kill();
    count(found.kills, 'jobs');
  }
}

// ---------- the run ----------

async function judged(play: Play): Promise<Facts> {
  const facts = await asMigrator(play.tenantId, (query) => play.facts(query));
  const faults = judge(facts);
  found.histories += 1;
  // A consent that was taken back while a sending was under way: its entry says so from its birth.
  if (play.h.back?.moment === 'store') {
    const took = new Set(play.acts.back.map(({ visitorId }) => visitorId));
    const sent = new Map(play.sent.map((one) => [one.words.message, one.visitorId]));
    const met = facts.log.some(({ what, op, new: row }) => {
      if (what !== 'entry' || op !== 'insert' || row?.consent !== 'denied') return false;
      const items = (row as unknown as EntryRow).answers?.items ?? [];
      return took.has(sent.get(String(items[0]?.value)) ?? '');
    });
    if (met) count(found.back, 'store');
  }
  for (const { state, kind, answers, error_code } of facts.rows.entries) {
    count(
      found.entries,
      `${kind} ${state}${answers === null ? ` ${error_code ?? 'emptied'}` : ''}`,
    );
  }
  for (const kind of new Set(faults.map((fault) => `${fault.kind} ${fault.of}`))) {
    count(found.wrong, kind.split(' ')[0] as string);
  }
  if (faults.length > 0 || options.history !== null) {
    const more = options.history === null ? {} : { plan: play.h, facts };
    console.log(
      `KWS8_WRONG ${JSON.stringify({ history: play.h.n, kill: play.h.kill, faults, ...more })}`,
    );
  }
  return facts;
}

async function main(): Promise<void> {
  if (options.worker === null) {
    // What the measurement adds to its database, once and before the first entry.
    const first = await createTestTenant();
    const { records } = await recordTablesOf(getTenantDb(first.tenantId));
    await sql.unsafe(setup(records));
    const lane = new Lane();
    const play = await lane.play(proofHistory());
    const seen = await plantAll(
      (work) => asMigrator(play.tenantId, work, { undo: true }),
      (query) => play.facts(query),
      play.side.records,
    );
    console.log(`KWS8_SEEN ${JSON.stringify(seen)}`);
    return;
  }
  const { seed, histories, history, worker, workers } = options;
  const waiting =
    history === null
      ? Array.from({ length: histories }, (_, n) => n).filter((n) => n % workers === worker)
      : [history];
  const lane = async (): Promise<void> => {
    const own = new Lane();
    for (let n = waiting.shift(); n !== undefined; n = waiting.shift()) {
      await judged(await own.play(historyOf(seed, n)));
      if (found.histories % 50 === 0) console.log(`KWS8_PLAYED ${found.histories}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.lanes, waiting.length) }, lane));
  console.log(`KWS8_FOUND ${JSON.stringify(found)}`);
}

try {
  await Promise.race([main(), broke]);
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}

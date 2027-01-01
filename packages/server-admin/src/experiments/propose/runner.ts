// The loop that asks (track TAB4): one loop of the staff worker, beside the fleet tick's. A question
// takes minutes, so it fits neither a job (cut at 20 s) nor the budget of that tick, which returns
// and watches versions meanwhile. A pass always goes the same way: it tidies up, goes on with what
// was answered, asks the model about one thing of the platform, and else gives the tenants their
// turn. The first two need no model, so they also run where none is and when nothing may be asked.
//
// Each tenant has a turn a day, in the same order, and at most one question a week. One tenant comes
// after the other and nothing about one outlives its turn. The pass goes on until one question was
// asked, because most tenants have nothing to ask about and one a pass would be too few a day.
//
// One bad row stops nothing: every row and every part is caught by itself and reported by a code. A
// question is asked once: whoever dies in it leaves a row that the next pass closes as lost. A log
// line holds codes and counts only.
import { isDeepStrictEqual } from 'node:util';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Scope } from '@erp/experiments';
import { type AiRoute, stepsModelReady } from '@erp/server/adapters';
import {
  type AskAnswer,
  type AskInput,
  askProposal,
  ExperimentError,
  proposalHash,
  type ShownForecast,
  type ShownLimit,
  type TestKind,
  testKind,
  testKinds,
} from '@erp/server/experiments';
import { startFleetTicks, type TickLoop } from '../../fleet/tick.ts';
import { tickTransaction } from '../store.ts';
import { answerOf, reportFailure } from '../walk.ts';
import {
  chooseSubjects,
  chooseToday,
  factsOf,
  fault,
  type Known,
  knownOf,
  mayAsk,
  proposes,
} from './choose.ts';
import {
  DAY_MS,
  type Held,
  PROPOSAL_LEASE_MS,
  type Proposal,
  type ProposalHome,
  type ProposalSubject,
  proposalClock,
  type Saved,
} from './home.ts';
import { roomFor } from './money.ts';
import { declineProposal } from './settle.ts';
import { platformHome } from './store.ts';
import { earlierOf } from './taught.ts';
import { tenantHome } from './tenant-store.ts';
import { nextTenant, routeNow, tenantNow } from './tenants.ts';
import { NEW_VERSION_SHARE, worthStarting } from './worth.ts';

const PROPOSAL_RUNNER_EVERY_MS = 30_000;
/** The longest one question may take, both requests together. */
const ASK_TIMEOUT_MS = 480_000;
/** The lease lasts at least this much longer than the question it covers. */
const LEASE_EXTRA_MS = 60_000;
/** The most rows a pass declines for their age, and enters. */
const EXPIRED_A_PASS = 20;
const ENTERED_A_PASS = 5;
/** Between two questions to one tenant. */
const TENANT_RESTS_MS = 7 * DAY_MS;
/** After this long a pass begins no other tenant's turn. */
const TENANTS_MS = 20_000;

/** What became of the one question of a pass. */
export interface Asked {
  scope: Scope;
  /** `lost`: the answer could not be saved; a later pass closes the row. */
  state: Proposal['state'] | 'lost';
  codes: readonly string[];
  /** That went out to the model. */
  requests: number;
}

/** What a pass did, in counts. */
interface Counts {
  /** Questions closed because their process died. */
  lost: number;
  /** Answered proposals that went on. */
  entered: number;
  chosen: number;
  /** Chosen and given up before a question. */
  dropped: number;
  /** Rows and parts that failed; each was reported. */
  failed: number;
}

export type ProposalTickResult =
  /** No kind the AI writes versions of, or the runner is stopping; nothing was read. */
  { readonly kind: 'idle' } | ({ readonly kind: 'pass'; readonly asked: Asked | null } & Counts);

type AfterWritten = (home: ProposalHome, id: string, now: Date) => Promise<void>;
type AskTenants = (pass: ProposalPass) => Promise<Asked | null>;

export interface ProposalTickOptions {
  /** Asked each time the time is read; default `proposalClock`. */
  clock?: () => Promise<Date>;
  /** Of the cursors; default `fleet`. */
  cursorPrefix?: string;
  /** Seam: only these tenants. */
  tenantIds?: readonly string[];
  askTimeoutMs?: number;
  /** Ends the running question; a pass that starts after it does nothing. */
  signal?: AbortSignal;
  /** Seam: in place of `afterWritten`. */
  afterWritten?: AfterWritten;
  /** Seam: in place of `askTenants`. */
  askTenants?: AskTenants;
}

/** What the parts of one pass share. */
export interface ProposalPass {
  /** The time at the start of the pass. */
  now: Date;
  clock: () => Promise<Date>;
  cursorPrefix: string;
  tenantIds?: readonly string[];
  askTimeoutMs: number;
  signal?: AbortSignal;
  afterWritten: AfterWritten;
  /** Whether an answer about the kind may be kept and go on now; asked anew before each step. */
  mayGoOn: (kind: string) => Promise<boolean>;
  counts: Counts;
}

/** What `work` answers; null when it threw, which is counted and reported by a code and `where`. */
async function caught<T>(
  pass: ProposalPass,
  step: string,
  where: string,
  work: () => Promise<T>,
): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    pass.counts.failed += 1;
    reportFailure(error, step, where);
    return null;
  }
}

// ---------- what later steps fill ----------
// TAB4S05c: a tenant's `declineExpired`. TAB4S04b: the rest of `afterWritten`, and `limitsOf`, which
// is asked before anything is reserved.

/**
 * Declines a proposal that nobody took up for 30 days, or notes that its test was started. One that
 * moved on since it was read is left as it is; a lock that somebody holds for long fails this one row.
 */
async function declineExpired(
  home: ProposalHome,
  { id, rev }: Pick<Proposal, 'id' | 'rev'>,
  now: Date,
): Promise<void> {
  if (home.scope !== 'platform') return;
  await tickTransaction((tx) => declineProposal(home, id, { origin: 'ai' }, now, { rev, tx }));
}

/**
 * The one place where a `written` proposal goes on: what a test could not teach in its longest time
 * becomes `too_few`. It is called again a pass later while the row is still `written` and due, and
 * the row keeps the forecast of the last call; it is not written again for its time alone.
 */
export async function afterWritten(home: ProposalHome, id: string, now: Date): Promise<void> {
  const row = await home.get(id);
  if (row?.state !== 'written') return;
  const kind = testKind(row.kind);
  if (!kind) throw new ExperimentError('unknown_kind');
  const worth = await worthStarting(home, kind, row.subject, NEW_VERSION_SHARE, now);
  const forecast = worth.forecast && { ...worth.forecast, basis: worth.basis };
  if (!worth.go) {
    await home.move(id, row.rev, { state: 'too_few', codes: worth.codes, forecast }, now);
    return;
  }
  const kept = { ...(row.forecast as object | null), at: null };
  if (isDeepStrictEqual(kept, { ...forecast, at: null })) return;
  await home.move(id, row.rev, { forecast }, now);
}

/** The limits of the kind with their values of now. */
async function limitsOf(_home: ProposalHome, _kind: TestKind): Promise<readonly ShownLimit[]> {
  return [];
}

/**
 * How long a test of the subject would take, for the model; null when nobody can say. Days made from
 * too few units start nothing, so they are not told either.
 */
async function forecastOf(
  home: ProposalHome,
  kind: TestKind,
  subject: string,
  now: Date,
): Promise<ShownForecast | null> {
  const { forecast } = await worthStarting(home, kind, subject, NEW_VERSION_SHARE, now);
  if (!forecast) return null;
  const { daysFor20, daysFor50, codes } = forecast;
  return codes.includes('little_history') ? null : { daysFor20, daysFor50 };
}

// ---------- 1 and 2: without a model ----------

async function tidy(home: ProposalHome, pass: ProposalPass): Promise<void> {
  const { now } = pass;
  pass.counts.lost += await home.closeLost(now);
  for (const row of await home.expired(now, EXPIRED_A_PASS)) {
    await caught(pass, 'tidy', ` for the proposal ${row.id}`, () => declineExpired(home, row, now));
  }
}

/** Goes on with one written proposal. One that fails waits a day, so that it holds up no other. */
async function goOn(
  home: ProposalHome,
  { id, kind }: Pick<Proposal, 'id' | 'kind'>,
  now: Date,
  pass: ProposalPass,
): Promise<void> {
  const where = ` for the proposal ${id}`;
  const done = await caught(pass, 'enter', where, async () => {
    if (!(await pass.mayGoOn(kind))) return 'not_now';
    await pass.afterWritten(home, id, now);
    return 'entered';
  });
  if (done === 'entered') pass.counts.entered += 1;
  if (done !== null) return;
  await caught(pass, 'enter', where, async () => {
    // Read again: it may have changed before it failed.
    const row = await home.get(id);
    if (row?.state !== 'written') return;
    await home.move(id, row.rev, { enterAfter: new Date(now.getTime() + DAY_MS) }, now);
  });
}

async function enter(home: ProposalHome, pass: ProposalPass): Promise<void> {
  for (const row of await home.toEnter(pass.now, ENTERED_A_PASS)) {
    if (pass.signal?.aborted) return;
    await goOn(home, row, pass.now, pass);
  }
}

// ---------- 3: the question ----------

type Question = Omit<AskInput, 'inUse' | 'route' | 'timeoutMs' | 'signal'> & {
  inUse: Known['inUse'];
};

/**
 * What the model is asked about the subject; null when it may not or cannot be asked now. `claimed`:
 * the id of its `due` row, when it has one.
 */
async function questionOf(
  home: ProposalHome,
  { kind: key, subject }: ProposalSubject,
  now: Date,
  claimed?: string,
): Promise<Question | null> {
  const kind = testKind(key);
  if (!kind || !proposes(home, kind)) return null;
  if (mayAsk(await factsOf(home, key, subject), now, claimed) !== null) return null;
  const known = await knownOf(home, kind, subject);
  if (known === null) throw fault('nothing_in_use');
  return {
    kind,
    subject,
    ...known,
    earlier: await earlierOf(home, kind, subject, now),
    limits: await limitsOf(home, kind),
    forecast: await forecastOf(home, kind, subject, now),
  };
}

const NOTHING_SPENT: AskAnswer['spent'] = {
  requests: 0,
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  model: null,
};

/** What is saved of an answer: a version that was tried before is refused, and so is every failure. */
async function savedOf(
  home: ProposalHome,
  { kind, subject, inUse }: Question,
  answer: AskAnswer,
): Promise<Saved> {
  const { spent } = answer;
  if (answer.kind === 'refused') return { state: 'refused', codes: answer.codes, spent };
  if (answer.kind === 'failed') {
    // Nothing went out, so it was no question and the subject does not rest.
    const code = spent.requests === 0 ? 'not_asked' : answer.code;
    return { state: 'refused', codes: [code], spent };
  }
  const { content, reason } = answer;
  const tried = await home.versionsTried(kind.key, subject, inUse.content);
  const isRepeat = tried.includes(proposalHash(content));
  return {
    state: isRepeat ? 'refused' : 'written',
    codes: isRepeat ? ['tried_before'] : [],
    content,
    reason,
    inUse,
    spent,
  };
}

/** Asks what was begun, and saves what came back whatever it is. */
async function askHeld(
  home: ProposalHome,
  held: Held,
  question: Question,
  route: AiRoute,
  pass: ProposalPass,
): Promise<Asked> {
  const { signal } = pass;
  const where = ` for the proposal ${held.proposal.id}`;
  // It throws only before its first request, for facts that cannot be written down.
  const answer: AskAnswer = (await caught(pass, 'ask', where, () =>
    askProposal({
      ...question,
      inUse: question.inUse.content,
      route,
      timeoutMs: pass.askTimeoutMs,
      ...(signal ? { signal } : {}),
    }),
  )) ?? { kind: 'failed', code: 'failed', spent: NOTHING_SPENT };
  const { spent } = answer;

  const save = async (saved: Saved) => {
    const now = await pass.clock();
    return { row: await home.finish(held, saved, now), now };
  };
  let isInvalid = false;
  const asItCame = () =>
    caught(pass, 'ask', where, async () => {
      try {
        // Only a version has words that must not stay; every other answer is a code already.
        const isDropped = answer.kind === 'written' && !(await pass.mayGoOn(question.kind.key));
        return await save(
          isDropped
            ? { state: 'refused', codes: ['off'], spent }
            : await savedOf(home, question, answer),
        );
      } catch (error) {
        isInvalid = error instanceof ExperimentError && error.code === 'invalid';
        throw error;
      }
    });
  // Once more, because it was paid for; what the database cannot store it refuses the next time too.
  let done = (await asItCame()) ?? (isInvalid ? null : await asItCame());
  if (!done && answer.kind === 'written') {
    // The version is given up: what it cost is known all the same.
    done = await caught(pass, 'ask', where, () =>
      save({ state: 'refused', codes: ['failed'], spent }),
    );
  }
  const row = done?.row;
  const { scope } = home;
  if (!done || !row) return { scope, state: 'lost', codes: [], requests: spent.requests };
  // A pass that is stopping begins nothing more: the next one goes on with it.
  if (row.state === 'written' && !signal?.aborted) await goOn(home, row, done.now, pass);
  return { scope, state: row.state, codes: row.codes, requests: spent.requests };
}

/**
 * Asks about the oldest `due` row of the home that can be asked about; null when nothing was begun.
 * A row that cannot is dropped, which loses nothing: its subject is chosen again another day.
 */
async function askNextDue(
  home: ProposalHome,
  route: AiRoute,
  pass: ProposalPass,
): Promise<Asked | null> {
  const isStopping = () => pass.signal?.aborted === true;
  while (!isStopping()) {
    const due = await home.nextDue();
    // What another process chose after this pass began is for the next one.
    if (!due || due.at > pass.now) return null;
    const where = ` for the kind ${due.kind}`;
    const question = await caught(pass, 'ask', where, () =>
      questionOf(home, due, pass.now, due.id),
    );
    if (isStopping()) return null;
    const held =
      question &&
      (await caught(pass, 'ask', where, async () => home.begin(due, newId(), await pass.clock())));
    // No room any more, or switched off: the row stays until it is a day old.
    if (held === 'amount_used' || held === 'off') return null;
    if (question && held && held !== 'taken') return askHeld(home, held, question, route, pass);
    // Of one that another process took by now it deletes nothing.
    if (await home.dropDue(due.id)) pass.counts.dropped += 1;
  }
  return null;
}

async function askPlatform(home: ProposalHome, pass: ProposalPass): Promise<Asked | null> {
  // A pass that is stopping takes no slot: a process killed in the choice costs that day's choice.
  if (pass.signal?.aborted || !stepsModelReady('default')) return null;
  if ((await roomFor(home.scope, pass.now)) !== 'ok') return null;
  pass.counts.chosen = await chooseToday(home, pass.now, { cursorPrefix: pass.cursorPrefix });
  return askNextDue(home, 'default', pass);
}

const wasAsked = (asked: Asked | null): boolean =>
  asked !== null && !asked.codes.includes('not_asked');

// ---------- 4: the tenants ----------

/** The turn of one tenant; null when nothing was asked. */
async function askTenant(tenantId: string, all: ProposalPass): Promise<Asked | null> {
  const { now, signal } = all;
  const where = ` for the tenant ${tenantId}`;
  const tenant = await tenantNow(tenantId);
  if (!tenant) return null;
  const pass: ProposalPass = {
    ...all,
    mayGoOn: async (kind) => (await routeNow(tenantId, kind)) !== null,
  };
  const home = tenantHome(getTenantDb(tenantId, 'admin'));
  // The first look at its database: one that does not answer ends the turn here.
  const lastAsked = await answerOf(home.lastAsked());
  await caught(pass, 'tidy', where, () => tidy(home, pass));
  // Tidying only ends things, so it goes on for whoever may be asked nothing.
  if (!tenant.hasTests || !tenant.isAccountOpen) return null;
  await caught(pass, 'enter', where, () => enter(home, pass));

  if (signal?.aborted || !stepsModelReady(tenant.route)) return null;
  if (lastAsked && now.getTime() - lastAsked.getTime() < TENANT_RESTS_MS) return null;
  if ((await roomFor(home.scope, now)) !== 'ok') return null;
  const [subject] = await chooseSubjects(home, testKinds(), now, 1);
  const question = subject && (await questionOf(home, subject, now));
  if (!question || signal?.aborted) return null;
  // Read again: finding the question took a while.
  const route = await routeNow(tenantId, subject.kind);
  if (route === null || !stepsModelReady(route)) return null;
  const held = await home.begin(subject, newId(), await pass.clock());
  return typeof held === 'string' ? null : askHeld(home, held, question, route, pass);
}

/** Gives the tenants whose turn it is their turns, until one question was asked or the time is over. */
async function askTenants(pass: ProposalPass): Promise<Asked | null> {
  const { now, cursorPrefix, tenantIds, signal } = pass;
  const next = () => nextTenant(now, { cursorPrefix, ...(tenantIds ? { tenantIds } : {}) });
  let asked: Asked | null = null;
  let end: number | null = null;
  while (!signal?.aborted) {
    const tenantId = await next();
    if (tenantId === null) break;
    end ??= (await pass.clock()).getTime() + TENANTS_MS;
    const where = ` for the tenant ${tenantId}`;
    asked = (await caught(pass, 'tenants', where, () => askTenant(tenantId, pass))) ?? asked;
    if (wasAsked(asked) || (await pass.clock()).getTime() >= end) break;
  }
  return asked;
}

// ---------- the pass and the loop ----------

function timeoutOf({ askTimeoutMs = ASK_TIMEOUT_MS }: ProposalTickOptions): number {
  if (!(askTimeoutMs + LEASE_EXTRA_MS <= PROPOSAL_LEASE_MS)) {
    throw new Error(
      `proposal runner: askTimeoutMs must be at most ${PROPOSAL_LEASE_MS - LEASE_EXTRA_MS}`,
    );
  }
  return askTimeoutMs;
}

function log({ counts }: ProposalPass, asked: Asked | null): void {
  const parts = Object.entries(counts).flatMap(([name, n]) => (n > 0 ? [`${name}=${n}`] : []));
  if (asked) {
    const codes = asked.codes.length > 0 ? ` codes=${asked.codes.join(',')}` : '';
    parts.push(`asked=${asked.scope} ${asked.state}${codes} requests=${asked.requests}`);
  }
  if (parts.length > 0) console.log(`experiment proposals: ${parts.join(' ')}`);
}

/** One pass; see the top of this file. */
export async function runProposalTick(
  options: ProposalTickOptions = {},
): Promise<ProposalTickResult> {
  const askTimeoutMs = timeoutOf(options);
  const { clock = () => proposalClock(), cursorPrefix = 'fleet', tenantIds, signal } = options;
  if (signal?.aborted || !testKinds().some((kind) => kind.propose)) return { kind: 'idle' };
  const pass: ProposalPass = {
    now: await clock(),
    clock,
    cursorPrefix,
    ...(tenantIds ? { tenantIds } : {}),
    askTimeoutMs,
    ...(signal ? { signal } : {}),
    afterWritten: options.afterWritten ?? afterWritten,
    // What stops the platform's own is asked where an answer becomes a test.
    mayGoOn: async () => true,
    counts: { lost: 0, entered: 0, chosen: 0, dropped: 0, failed: 0 },
  };
  const home = platformHome();
  await caught(pass, 'tidy', '', () => tidy(home, pass));
  await caught(pass, 'enter', '', () => enter(home, pass));
  let asked = await caught(pass, 'ask', '', () => askPlatform(home, pass));
  if (!wasAsked(asked) && !signal?.aborted) {
    const tenants = options.askTenants ?? askTenants;
    asked = (await caught(pass, 'tenants', '', () => tenants(pass))) ?? asked;
  }
  log(pass, asked);
  return { kind: 'pass', asked, ...pass.counts };
}

/**
 * Starts the runner: a pass every `everyMs`, never two at once in this process. `stop()` ends the
 * running question and answers when its row is saved.
 */
export function startProposalRunner(
  options: Omit<ProposalTickOptions, 'signal'> & { everyMs?: number } = {},
): TickLoop {
  const { everyMs = PROPOSAL_RUNNER_EVERY_MS, ...tick } = options;
  const budgetMs = timeoutOf(tick);
  const stopping = new AbortController();
  const loop = startFleetTicks({
    tick: () => runProposalTick({ ...tick, signal: stopping.signal }),
    everyMs,
    // What `startFleetTicks` hands a tick; a pass is bounded by the time limit of its question.
    budgetMs,
  });
  return {
    async stop() {
      stopping.abort();
      await loop.stop();
    },
  };
}

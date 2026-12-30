// The reading itself (TIMPU2S04, Q40.435 and Q40.437): what is left of a document is asked of the
// model in short runs. A run can stop after any piece; the state it gives back is plain JSON, and
// the next run goes on from it. A finished piece is never asked, paid or given twice.
//
// One run, in this order:
//   1. What forbids it, with no request sent and the state unchanged: the setting, the tenant's own
//      state (read by its id in every run, never taken from the caller, so switching one of the two
//      features off stops a reading under way), the billing stage, the route the customer confirmed,
//      the model, the month's quota, the time.
//   2. The opening turn, alone: which tables the document fills. Without known columns no piece is
//      read, but where the opening found no table. Of picture pages (picture-loop.ts) the first look,
//      alone too: tables, how the rows stand, and how far the page is turned.
//   3. The pieces, text and pictures in one order, in waves of up to four side by side. The answers
//      of a wave are applied in the order of the document, whatever came first, so the same answers
//      always give the same rows.
//
// Lines that perhaps no person sees are taken out before anything else (visible.ts), so nothing below
// knows them. The lines that are left have the request's numbers here and in the state; rows, `unused`
// and `unread` get the document's own as they leave.
//
// Pictures. A caller that can have pages drawn passes `pictures`; without it picture pages are passed
// over. They are drawn one at a time, before the turns that need them, and a drawing that is not
// stated to show no hidden text never gets here (visible.ts, `heldBack`).
//
// Money. A turn starts only when the tokens used, the worst cost of every turn already chosen for
// the wave and its own worst cost fit the budget the customer agreed to. Two things the code cannot
// see: with a fallback model set (`AI_FALLBACK_MODEL`, `AI_BEDROCK_FALLBACK_MODEL`) a declined turn
// is asked a second time inside the adapter, so a wave can pass the budget by that much; and when
// the fallback's answer does not fit the schema, the error carries the usage of the second ask only,
// so the first is not counted (tried: 18 tokens instead of 36).
//
// Errors of the provider, the SDK and zod carry the request or the answer, so words of the document.
// They become codes here: none is rethrown, logged, or kept, not even as a `cause`.
import type { DocNotice } from '@erp/intake-docs';
import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import {
  type AiRoute,
  type AskModelInput,
  askModel,
  type ModelTurn,
  ModelUnavailableError,
  type ModelUsage,
  textModelReady,
} from '../../adapters/model.ts';
import { pictureTokens } from '../../adapters/model-files.ts';
import { scrubError } from '../../adapters/scrub.ts';
import { routeOf } from '../../ai/route.ts';
import { countModelUsage } from '../../ai/usage.ts';
import { countDaily, DEFAULT_DAILY_REQUESTS } from '../../ai-limit.ts';
import { noteLocalUsage, quotaRefusal } from '../../limits/quota.ts';
import { stageRefusal } from '../../middleware/stage.ts';
import { type RuntimeReader, runtimeReader } from '../../middleware/tenant-state.ts';
import { defaultUsageWriter, UsageCounters, type UsageWriter, writeUsage } from '../../usage.ts';
import { checkOpening, checkPiece, openingSchema, pieceSchema } from './answer.ts';
import { requestTokens } from './estimate.ts';
import { cutName } from './names.ts';
import { checkPictureOpening, checkPicturePiece } from './picture-answer.ts';
import {
  type AtHand,
  type Entry,
  type LineEntry,
  type PictureItem,
  PicturePages,
  type Pictures,
} from './picture-loop.ts';
import {
  buildPictureOpening,
  buildPicturePiece,
  PICTURE_OPENING_SYSTEM,
  PICTURE_PIECE_SYSTEM,
  pictureSchema,
} from './picture-request.ts';
import { chosenLines, halve, hasText, openingLines, pieceOf, planPieces } from './pieces.ts';
import { buildExtractRequest, buildOpeningRequest, windowFinder } from './request.ts';
import {
  type DocLine,
  type Estimate,
  type ExtractedRow,
  type ExtractState,
  type FoundTable,
  type HiddenText,
  LIMITS,
  type Limits,
  type LinePiece,
  type Notices,
  type Part,
  type PicturePiece,
  type Piece,
  type SendSetting,
  type ShownLine,
} from './types.ts';
import { hiddenText, type VisibleLines, visibleLines } from './visible.ts';

const TASK = 'intake.extract' as const;
/** Both must be on: reading documents, and AI in the intake at all. */
const FEATURES = ['intake.documents', 'intake.ai'];

/** Why a run ended, and what the caller does. */
export type Ending =
  | 'done' // nothing is left: final
  | 'hidden_only' // all text of the asked pages is perhaps hidden, so nothing was sent: final
  | 'pictures_held' // no turn was needed or allowed: all that was left was held back (`hidden`): final
  | 'more' // pieces are left, and no time or the run was ended: call again
  | 'away' // the provider is away: call again after 60 s
  | 'unavailable' // no model on the route, or it refuses our key or our account: stop
  | 'tokens' // the next turn could pass the budget: ask the customer, `raiseBudget`, call again
  | 'limit' // the most turns or rows of a document; the rest is in `unread`: final
  | 'daily' // the day's requests are used up: later
  | 'quota' // the month's tokens are used up: later
  | 'feature_off'
  | 'paused' // the billing stage allows no spending
  | 'setting_none'
  | 'route_changed'; // the tenant's route is not the one the customer confirmed

/** What one run used. `requests`: of the tenant's daily allowance, one a page. */
export interface ReadUsage {
  turns: number;
  requests: number;
  input: number;
  output: number;
  tokens: number;
}

export interface ReadInput {
  state: ExtractState;
  /** The pages the customer agreed to; nothing of another page is sent. */
  pages: readonly number[];
  /** All lines as read, the same in every run: those perhaps hidden are left out here. */
  lines: readonly DocLine[];
  tables: readonly FoundTable[];
  /** Those of the document as read: `hidden` of the result tells of them. */
  notices: readonly DocNotice[];
  /** Who draws pages, and all pages of the document; without it picture pages are passed over. */
  pictures?: Pictures;
  route: AiRoute;
  setting: SendSetting;
  tenantId: string;
  signal?: AbortSignal;
  /** Milliseconds since 1970. */
  deadline: number;
  /** Other sizes, for the evaluation; the same in every run of a document. */
  limits?: Partial<Limits>;
}

export interface ReadResult {
  state: ExtractState;
  rows: ExtractedRow[];
  /** The numbers of the lines the model was asked about and took nothing from. These, the places of
   * the rows and `unread` have the document's own numbers. */
  unused: number[];
  /** What no run will ask any more, so far. Omitted lines between `from` and `to` are not told
   * apart; `hidden` counts them. */
  unread: Part[];
  /** What was left out as perhaps hidden, told in every run, also in one that sends nothing. A
   * picture page held back is in it from the run on that drew it. */
  hidden: HiddenText;
  usage: ReadUsage;
  ended: Ending;
}

/** The test seams of the reading, as `extractHooks` of knowledge/extract.ts; null outside tests. */
export const intakeExtractHooks: {
  ask: ((input: AskModelInput) => Promise<ModelTurn>) | null;
  ready: typeof textModelReady | null;
  runtime: RuntimeReader | null;
  countDaily: typeof countDaily | null;
  usage: UsageWriter | null;
  now: (() => number) | null;
} = { ask: null, ready: null, runtime: null, countDaily: null, usage: null, now: null };

const sharedRuntime = runtimeReader();

// ---------- the state ----------

export function startState(estimate: Estimate): ExtractState {
  return {
    v: 1,
    tables: [],
    layout: null,
    turns: {},
    openingTries: 0,
    done: [],
    open: [],
    unread: [],
    budget: LIMITS.budgetTimes * estimate.tokens,
    tokens: 0,
    turnsUsed: 0,
    rows: 0,
    pagesCounted: [],
    notices: {},
  };
}

/** The customer agreed to `tokens` more, after a run ended with `tokens`. */
export function raiseBudget(state: ExtractState, tokens: number): ExtractState {
  if (!Number.isSafeInteger(tokens) || tokens <= 0) {
    throw new TypeError('raiseBudget: tokens must be a positive whole number');
  }
  const budget = Math.max(state.budget, state.tokens + LIMITS.budgetTimes * tokens);
  return { ...structuredClone(state), budget };
}

type Range = { from: number; to: number };

/** The line numbers an id of `done` names. */
function rangeOf(id: string): Range[] {
  const match = /^l(\d+)-(\d+)$/.exec(id);
  return match ? [{ from: Number(match[1]), to: Number(match[2]) }] : [];
}

/** A number a reading can have counted to. In a state from JSON `NaN` and `Infinity` are null, and
 * null counts as 0: a limit compared with it would never be reached. */
const isCount = (value: unknown): boolean => Number.isFinite(value) && (value as number) >= 0;

const isLines = (piece: Piece): piece is LinePiece => piece.kind === 'lines';

/** Whether a line number is inside one of the ranges. */
function insideOf(ranges: readonly Range[]): (line: number) => boolean {
  const merged: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return (line) => {
    let low = 0;
    let high = merged.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((merged[middle] as Range).to < line) low = middle + 1;
      else high = middle;
    }
    const next = merged[low];
    return next !== undefined && next.from <= line;
  };
}

/** Lines by number: where each stands. */
const positionsOf = (lines: readonly DocLine[]): Map<number, number> =>
  new Map(lines.map((line, at) => [line.line, at]));

/**
 * What of the pieces is not yet covered. A halved piece is covered by its halves, so it does not
 * come back whole beside them; of one that is covered in part, only the other lines are planned.
 */
function uncovered(
  pieces: readonly LinePiece[],
  lines: readonly DocLine[],
  covered: (line: number) => boolean,
): LinePiece[] {
  const position = positionsOf(lines);
  return pieces.flatMap((piece) => {
    const own = lines.slice(position.get(piece.from), (position.get(piece.to) as number) + 1);
    const runs: DocLine[][] = [[]];
    for (const line of own) {
      if (covered(line.line)) runs.push([]);
      else (runs.at(-1) as DocLine[]).push(line);
    }
    if (runs.length === 1) return [piece];
    return runs.filter((run) => run.some(hasText)).map(pieceOf);
  });
}

/** Neighbouring entries of a page as one: between them stands no line with text. */
function joined(
  entries: readonly Piece[],
  lines: readonly DocLine[],
  position: ReadonlyMap<number, number>,
): Piece[] {
  const kept: LinePiece[] = [];
  for (const piece of entries.filter(isLines).sort((a, b) => a.from - b.from)) {
    const before = kept.at(-1);
    if (before === undefined || before.page !== piece.page) {
      kept.push(piece);
      continue;
    }
    const gap = lines.slice(
      (position.get(before.to) ?? lines.length) + 1,
      position.get(piece.from) ?? 0,
    );
    if (piece.from > before.to && gap.some(hasText)) {
      kept.push(piece);
    } else {
      const to = Math.max(before.to, piece.to);
      kept[kept.length - 1] = { ...before, id: `l${before.from}-${to}`, to };
    }
  }
  return [...kept, ...entries.filter((piece) => !isLines(piece))];
}

/** The found tables the opening is told of: those of the chosen pages, their names within the
 * limits of names (`@erp/intake-docs` allows 500 columns and names of any length). */
function foundForOpening(
  tables: readonly FoundTable[],
  pages: readonly number[],
  limits: Limits,
): FoundTable[] {
  const asked = [...new Set(pages)].sort((a, b) => a - b).slice(0, limits.pagesPerDocument);
  const chosen = new Set(asked);
  const seen = new Set<number>();
  let characters = 0;
  return tables.flatMap(({ number, page, table }) => {
    if (!chosen.has(page) || seen.has(number)) return [];
    seen.add(number);
    const columns = table.columns.slice(0, limits.columnsPerTable).map(cutName);
    const length = columns.reduce((sum, name) => sum + name.length, 0);
    if (characters + length > limits.namesCharsInAll) return [];
    characters += length;
    return [{ number, page, table: { name: '', columns, rows: [] }, places: [] }];
  });
}

// ---------- one turn ----------

const NOTHING: ModelUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** How a turn ended. `cut`: by the run's signal. */
type Outcome = {
  /** What it cost; null when it was not sent. */
  usage: ModelUsage | null;
} & ({ how: 'answer'; object: unknown } | { how: 'failed' | 'cut' | 'away' | 'unavailable' });

/** The usage as told, or `worst` when it tells of nothing: an answered turn is never free. */
const told = (usage: ModelUsage, worst: ModelUsage): ModelUsage =>
  usage.input + usage.output > 0 ? usage : worst;

/** What the provider says of an account that cannot pay, has reached its spending limit or is
 * switched off. */
const ACCOUNT =
  /\b(?:credit balance|billing|(?:insufficient|out of|no) (?:credits?|funds)|API usage limits?|organization has been disabled)\b/i;
/** Where the words of a document can begin in a message; the apostrophe of `don't` is no quote. */
const QUOTED = /["`<\n]|(?<!\w)'/;

/**
 * Whether a refused request is refused for our account and not for what it asks: an account without
 * credit is answered with 400, as a bad request is. Of the message only what stands before a quote,
 * a tag or a line break counts: what follows can be words of the document. Nothing of it is kept.
 */
function isAboutAccount({ data, message }: APICallError): boolean {
  const type = (data as { error?: { type?: unknown } } | null | undefined)?.error?.type;
  if (typeof type === 'string' && /billing|credit/i.test(type)) return true;
  return ACCOUNT.test(message.split(QUOTED, 1)[0] as string);
}

/** What an error of a turn means. Of it only its kind, status and usage are looked at, and of a
 * refused request whether it names our account. */
function outcomeOf(error: unknown, worst: ModelUsage): Outcome {
  if (error instanceof ModelUnavailableError) {
    return { how: error.reason === 'route' ? 'unavailable' : 'away', usage: error.usage };
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    const input = error.usage?.inputTokens ?? 0;
    const usage: ModelUsage = {
      input,
      // As the adapter reads it: what a total tells beyond the input was output.
      output: error.usage?.outputTokens ?? Math.max(0, (error.usage?.totalTokens ?? 0) - input),
      cacheRead: error.usage?.inputTokenDetails?.cacheReadTokens ?? 0,
      cacheWrite: error.usage?.inputTokenDetails?.cacheWriteTokens ?? 0,
    };
    return { how: 'failed', usage: told(usage, worst) };
  }
  if (NoOutputGeneratedError.isInstance(error)) return { how: 'failed', usage: worst };
  if (APICallError.isInstance(error)) {
    const status = error.statusCode ?? 0;
    if ([400, 413, 422].includes(status)) {
      return { how: isAboutAccount(error) ? 'unavailable' : 'failed', usage: NOTHING };
    }
    if ([401, 402, 403, 404].includes(status)) return { how: 'unavailable', usage: NOTHING };
    return { how: 'away', usage: NOTHING };
  }
  // The adapter's own time limit, a moment before ours.
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return { how: 'failed', usage: worst };
  return { how: 'away', usage: NOTHING };
}

/**
 * One turn, never rejected. Our own timer bounds the wait: the stand-in knows neither `timeoutMs`
 * nor a signal. Whatever comes after the end of the wait is dropped, and timer and listener are
 * gone as soon as the turn has an outcome.
 */
function askOnce(
  input: AskModelInput,
  worst: ModelUsage,
  ms: number,
  signal: AbortSignal | undefined,
): Promise<Outcome> {
  if (signal?.aborted) return Promise.resolve({ how: 'cut', usage: null });
  return new Promise<Outcome>((resolve) => {
    const own = new AbortController();
    const end = (outcome: Outcome): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cut);
      resolve(outcome);
    };
    const cut = (): void => {
      end({ how: 'cut', usage: worst });
      own.abort();
    };
    const timer = setTimeout(() => {
      end({ how: 'failed', usage: worst });
      own.abort();
    }, ms);
    signal?.addEventListener('abort', cut, { once: true });
    const work = async (): Promise<ModelTurn> =>
      (intakeExtractHooks.ask ?? askModel)({ ...input, timeoutMs: ms, abortSignal: own.signal });
    void work()
      .then((turn): Outcome => {
        const usage = told(turn.usage, worst);
        if (turn.stop === 'refusal' || turn.object === undefined) return { how: 'failed', usage };
        return { how: 'answer', object: turn.object, usage };
      })
      // Also a turn without its fields: nothing here may reject with nobody waiting.
      .catch((error: unknown) => outcomeOf(error, worst))
      .then(end);
  });
}

/**
 * The time, which never goes back: when the clock is set back in the middle of a run, it goes on
 * from the last time read, so that the run still ends at its deadline.
 */
function steadyClock(now: () => number): () => number {
  let ahead = 0;
  let last = now();
  let ran = performance.now();
  return () => {
    const running = performance.now();
    let time = now() + ahead;
    if (time < last) {
      const expected = last + (running - ran);
      ahead += expected - time;
      time = expected;
    }
    last = time;
    ran = running;
    return time;
  };
}

// ---------- one run ----------

const isLineEntry = (entry: Entry): entry is LineEntry => isLines(entry.piece);

/** What a turn is about: the beginning of the text or a piece of it, the first look at a picture
 * page or a piece of one. */
type Kind = 'opening' | 'piece' | 'look' | 'picture';
const SCHEMAS = {
  opening: openingSchema,
  piece: pieceSchema,
  look: openingSchema,
  picture: pictureSchema,
};

/** Something to ask; an opening and a look have no entry. */
interface Item {
  page: number;
  kind: Kind;
  entry: Entry | null;
  /** Of a look or a picture; null: it has to be drawn first. */
  hand: AtHand | null;
}
/** A turn chosen for a wave. */
interface Chosen extends Item {
  request: { system: string; user: string };
  /** The lines of a request about text. */
  shown: ShownLine[];
  worst: ModelUsage;
}

const costOf = ({ worst }: Chosen): number => worst.input + worst.output;

class Reading {
  readonly state: ExtractState;
  readonly rows: ExtractedRow[] = [];
  readonly unused: number[] = [];
  readonly usage: ReadUsage = { turns: 0, requests: 0, input: 0, output: 0, tokens: 0 };
  readonly counters = new UsageCounters();
  private readonly visible: VisibleLines;
  /** Its lines are the visible ones, by the request's numbers. */
  private readonly input: ReadInput;
  private readonly limits: Limits;
  private readonly time: () => number;
  /** The chosen lines: everything that is asked, shown or counted comes from them. */
  private lines: DocLine[] = [];
  private windowOf: ReturnType<typeof windowFinder> = () => undefined;
  private position: ReadonlyMap<number, number> = new Map();
  private readonly pictures: PicturePages;
  /** Pieces of text that no run has touched yet; those that failed stand in `state.open`. */
  private fresh: LinePiece[] = [];
  private dailyLimit = 0;
  /** The day's requests are used up: only pages already counted go on. */
  private dayUsedUp = false;
  /** The rows of a piece would have passed the most a document gives. */
  private full = false;

  constructor(input: ReadInput) {
    this.visible = visibleLines(input.lines);
    this.input = { ...input, lines: this.visible.lines };
    this.state = structuredClone(input.state);
    this.limits = { ...LIMITS, ...input.limits };
    this.time = steadyClock(intakeExtractHooks.now ?? Date.now);
    this.pictures = new PicturePages(
      {
        state: this.state,
        limits: this.limits,
        signal: input.signal,
        timeLeft: () => this.timeLeft(),
        notice: (notices) => this.notice(notices),
        setAside: (pieces) => this.setAside(pieces),
      },
      input,
    );
  }

  /** What the person is told, from the document and from the state. */
  get hidden(): HiddenText {
    const { pages, notices } = this.input;
    return hiddenText(this.visible, pages, notices, PicturePages.heldIn(this.state));
  }

  async run(): Promise<Ending> {
    try {
      const refused = await this.refusal();
      if (refused !== null) return refused;
      if (this.isHiddenOnly()) return 'hidden_only';
      this.plan();
      this.pictures.settle();
      let ended: Ending | null = null;
      while (ended === null) ended = await this.next();
      if (ended === 'tokens' || ended === 'daily') this.pictures.forgetUnsent();
      return ended;
    } catch (error) {
      if (!(error instanceof NotReachedError)) throw error;
      // The pages drawn are not to blame, as when the money or the day is used up.
      this.pictures.forgetUnsent();
      return 'away';
    }
  }

  /** What forbids the run, before anything is sent, counted or changed. */
  private async refusal(): Promise<Ending | null> {
    const { route, setting, tenantId } = this.input;
    if (setting !== 'all' && setting !== 'text') return 'setting_none';
    const tenant = await reached('the tenant', () =>
      (intakeExtractHooks.runtime ?? sharedRuntime).get(tenantId),
    );
    // A closed tenant is none, as on the request path.
    if (tenant === null || tenant.status === 'closed') return 'feature_off';
    if (!FEATURES.every((key) => tenant.features.includes(key))) return 'feature_off';
    if (stageRefusal({ effect: 'spend' }, tenant.billing.stage) !== null) return 'paused';
    if (routeOf(tenant.features) !== route) return 'route_changed';
    if (!modelReady(route)) return 'unavailable';
    const quota = await reached('the month', () =>
      quotaRefusal({ tenantId, limits: tenant.limits, usage: this.counters }, 'ai.tokens_month'),
    );
    if (quota !== null) return 'quota';
    this.dailyLimit = tenant.limits.aiRequests ?? DEFAULT_DAILY_REQUESTS;
    return this.mayGoOn() ? null : 'more';
  }

  /** Whether the asked pages hold nothing but lines that are perhaps hidden, and no picture that may
   * be asked or was begun: what is left of one has to be told as unread. */
  private isHiddenOnly(): boolean {
    const { lines, pages, tables } = this.input;
    const asked = new Set(pages);
    return (
      !this.pictures.any &&
      this.state.pictures === undefined &&
      this.hidden.pages.some((page) => page.lines > 0) &&
      !lines.some((line) => asked.has(line.page) && hasText(line)) &&
      !tables.some(({ page }) => asked.has(page))
    );
  }

  /** What a reading with nothing left ended as. A turn that an outage ended is not in `turnsUsed`, but
   * its picture was sent; its page was counted before. */
  private finalEnding(): Ending {
    const { pages, tables } = this.input;
    const asked = new Set(pages);
    const held = [...PicturePages.heldIn(this.state).keys()];
    const isHeld =
      this.state.turnsUsed === 0 &&
      this.state.pagesCounted.length === 0 &&
      held.some((page) => asked.has(page)) &&
      !tables.some(({ page }) => asked.has(page));
    return isHeld ? 'pictures_held' : 'done';
  }

  private timeLeft(): number {
    return this.input.deadline - this.time();
  }

  /** Enough time for a turn, and the run was not ended. */
  private mayGoOn(): boolean {
    return this.input.signal?.aborted !== true && this.timeLeft() >= this.limits.minTurnMs;
  }

  /** Works out what is left. What is past a limit goes into `unread` in the first run. */
  private plan(): void {
    const { lines, pages, limits } = this.input;
    const { state } = this;
    this.lines = chosenLines(lines, pages, limits);
    this.windowOf = windowFinder(this.lines);
    this.position = positionsOf(lines);
    // An open piece that is none of the chosen lines cannot be asked.
    state.open = state.open.filter(({ piece }) => this.windowOf(piece, []) !== undefined);
    const plan = planPieces({ lines }, pages, limits);
    const covered = insideOf([
      ...state.done.flatMap(rangeOf),
      ...state.open.map(({ piece }) => piece),
      ...state.unread.filter(isLines),
    ]);
    this.fresh = uncovered(plan.pieces, this.lines, covered);
    const over = plan.over.filter(({ piece }) => !covered(piece.from));
    if (over.length === 0) return;
    const past = over.filter(({ why }) => why === 'pages');
    this.notice({
      pages_over_limit: new Set(past.map(({ piece }) => piece.page)).size,
      text_over_limit: over
        .filter(({ why }) => why === 'text')
        .reduce((sum, { piece }) => sum + this.length(piece), 0),
    });
    this.setAside(over.map(({ piece }) => piece));
  }

  private length({ from, to }: LinePiece): number {
    return (this.position.get(to) as number) - (this.position.get(from) as number) + 1;
  }

  private notice(notices: Notices): void {
    for (const [code, by] of Object.entries(notices) as [keyof Notices, number][]) {
      if (by > 0) this.state.notices[code] = (this.state.notices[code] ?? 0) + by;
    }
  }

  /** Into `unread`, never to be asked again. */
  private setAside(pieces: readonly Piece[]): void {
    this.state.unread = joined([...this.state.unread, ...pieces], this.input.lines, this.position);
  }

  /** The pieces of text to ask, in the order of the document. */
  private left(): LineEntry[] {
    return [...this.state.open, ...this.fresh.map((piece) => ({ piece, tries: 0 }))].sort(
      (a, b) => a.piece.from - b.piece.from,
    );
  }

  private take({ piece }: Entry): void {
    if (!isLines(piece)) {
      this.pictures.take(piece);
      return;
    }
    this.state.open = this.state.open.filter((entry) => entry.piece.id !== piece.id);
    this.fresh = this.fresh.filter((other) => other.id !== piece.id);
  }

  /** One wave, or why there is none. */
  private async next(): Promise<Ending | null> {
    const { state, limits } = this;
    const left = this.left();
    if (left.length === 0 && this.pictures.left().length === 0) return this.finalEnding();
    // A number that is none ends the reading.
    const turnsLeft = limits.turnsPerDocument - state.turnsUsed;
    const counted = isCount(state.turnsUsed) && isCount(state.rows);
    if (this.full || !counted || !(turnsLeft > 0) || !(state.rows < limits.rowsPerDocument)) {
      this.giveUp(left);
      this.pictures.giveUpAll();
      return 'limit';
    }
    if (this.needsOpening(left) && !(state.openingTries < limits.openingTries)) {
      this.giveUp(left);
      return null;
    }
    if (!this.mayGoOn()) return 'more';

    const wave =
      this.opening(left) ??
      (await this.look()) ??
      (await this.wave(Math.min(turnsLeft, limits.sideBySide)));
    if (!Array.isArray(wave)) return wave.ended;
    if (wave.length === 0) return 'tokens';
    const paid = await this.countPages(wave);
    if (paid.length === 0) return null;
    if (!this.mayGoOn()) return 'more';
    // The last look before they leave: nothing is awaited from here on.
    const changed = new Set(
      paid.flatMap(({ page, hand }) =>
        hand && !this.pictures.isAsDrawn(page, hand) ? [page] : [],
      ),
    );
    const asDrawn = paid.filter(({ page, hand }) => !hand || !changed.has(page));
    return asDrawn.length === 0 ? null : this.askAll(asDrawn);
  }

  /** Whether a turn about the page may start: once the day's requests are used up, only one that is
   * counted. */
  private readonly mayAsk = (page: number): boolean => !this.dayUsedUp || this.isCounted(page);

  /** Without known columns no piece of text is read. */
  private needsOpening(left: readonly LineEntry[]): boolean {
    return left.length > 0 && this.state.layout === null;
  }

  private opening(left: readonly LineEntry[]): Chosen[] | null {
    if (!this.needsOpening(left)) return null;
    const { page } = this.lines[0] as DocLine;
    if (!this.mayAsk(page)) return null;
    return this.affordable([{ page, kind: 'opening', entry: null, hand: null }]);
  }

  /** The look at a page, alone, when one is needed and can be had. */
  private async look(): Promise<Chosen[] | { ended: Ending } | null> {
    for (;;) {
      const item = this.pictures.toLookAt(this.mayAsk);
      if (item === undefined) return null;
      if (item.hand) return this.affordable([{ ...item, kind: 'look' }]);
      if (!this.affordsPicture('look', [])) return [];
      await this.pictures.drawLook(item.page);
      if (!this.mayGoOn()) return { ended: 'more' };
    }
  }

  /** The next pieces, at most `most`, with their pictures drawn; none when the first costs too much. */
  private async wave(most: number): Promise<Chosen[] | { ended: Ending | null }> {
    for (;;) {
      const items = this.items().slice(0, most);
      if (items.length === 0) return { ended: this.whyNothing() };
      const at = items.findIndex(({ kind, hand }) => kind === 'picture' && hand === null);
      const ready = at < 0 ? items : items.slice(0, at);
      const wave = this.affordable(ready);
      if (at < 0 || wave.length < ready.length || !this.affordsPicture('picture', wave))
        return wave;
      await this.pictures.draw((items[at] as Item).page);
      if (!this.mayGoOn()) return { ended: 'more' };
    }
  }

  /** The pieces that can be asked now, by page, then by line or by their place from the top. */
  private items(): Item[] {
    const left = this.left();
    const lines = this.needsOpening(left) ? [] : left;
    const text = lines.map(
      (entry): Item => ({ page: entry.piece.page, kind: 'piece', entry, hand: null }),
    );
    const pictures = this.pictures
      .items()
      .map((item: PictureItem): Item => ({ ...item, kind: 'picture' }));
    // Both are in order already, and the sort keeps what is equal as it stands.
    const all =
      pictures.length === 0 ? text : [...text, ...pictures].sort((a, b) => a.page - b.page);
    return all.filter(({ page }) => this.mayAsk(page));
  }

  /** Why nothing of what is left can be asked in this run; null when nothing is left any more. */
  private whyNothing(): Ending | null {
    const left = this.left();
    const text = this.needsOpening(left) ? this.lines.slice(0, 1) : left.map(({ piece }) => piece);
    const pages = [...text.map(({ page }) => page), ...this.pictures.left()];
    if (pages.length === 0) return null;
    return pages.some(this.mayAsk) ? 'more' : 'daily';
  }

  /** The first turns of a wave whose worst cost together is within the budget. */
  private affordable(items: readonly Item[]): Chosen[] {
    const { state, limits } = this;
    const wave: Chosen[] = [];
    if (!isCount(state.tokens)) return wave;
    let tokens = state.tokens;
    for (const item of items) {
      const { request, shown } = this.requestOf(item);
      const picture = item.hand ? pictureTokens(item.hand.picture) : 0;
      const worst: ModelUsage = {
        ...NOTHING,
        input: requestTokens(request, item.kind) + picture,
        output: limits.outputTokens,
      };
      const turn: Chosen = { ...item, request, shown, worst };
      tokens += costOf(turn);
      if (!(tokens <= state.budget)) break;
      wave.push(turn);
    }
    return wave;
  }

  /** Whether the budget has room for a turn about a picture beside `wave`: nothing is drawn that
   * could not be asked. The least such a turn can cost; with its picture it is counted exactly. */
  private affordsPicture(kind: 'look' | 'picture', wave: readonly Chosen[]): boolean {
    const { state, limits } = this;
    const system = kind === 'look' ? PICTURE_OPENING_SYSTEM : PICTURE_PIECE_SYSTEM;
    const least = requestTokens({ system, user: '' }, kind) + limits.outputTokens;
    const tokens = wave.reduce((sum, turn) => sum + costOf(turn), state.tokens);
    return isCount(state.tokens) && tokens + least <= state.budget;
  }

  private requestOf({ kind, entry, hand }: Item): Pick<Chosen, 'request' | 'shown'> {
    const { tables: found, pages, limits } = this.input;
    const { tables } = this.state;
    if (hand) {
      const { picture, height } = hand;
      const request =
        kind === 'look'
          ? buildPictureOpening({
              picture,
              tables,
              found: foundForOpening(found, pages, this.limits),
            })
          : buildPicturePiece({ picture, piece: entry?.piece as PicturePiece, height, tables });
      return { request, shown: [] };
    }
    const piece = entry?.piece as LinePiece | undefined;
    const request = piece
      ? buildExtractRequest({ piece, tables, lines: this.windowOf(piece, tables) ?? [] })
      : buildOpeningRequest({
          lines: openingLines(this.lines, this.state.openingTries, limits),
          found: foundForOpening(found, pages, this.limits),
        });
    return { request, shown: request.shown };
  }

  private isCounted(page: number): boolean {
    return this.state.pagesCounted.includes(page);
  }

  /** Counts each page once for the document; gives the turns whose page is counted. */
  private async countPages(wave: readonly Chosen[]): Promise<Chosen[]> {
    for (const page of new Set(wave.map((turn) => turn.page))) {
      if (this.isCounted(page) || this.dayUsedUp) continue;
      const counted = await reached('the day', () =>
        (intakeExtractHooks.countDaily ?? countDaily)(this.input.tenantId, this.dailyLimit),
      );
      if (counted) {
        this.state.pagesCounted.push(page);
        this.counters.add('ai_requests', 1);
        this.usage.requests += 1;
      } else {
        this.dayUsedUp = true;
      }
    }
    return wave.filter((turn) => this.isCounted(turn.page));
  }

  /** Asks the turns side by side, pays for them, and applies the answers in their order. */
  private async askAll(wave: readonly Chosen[]): Promise<Ending | null> {
    const { route, signal } = this.input;
    const { limits } = this;
    const ms = Math.floor(Math.min(limits.turnMs, this.timeLeft() - limits.reserveMs));
    for (const { page, hand } of wave) if (hand) this.pictures.sent(page);
    const outcomes = await Promise.all(
      wave.map(({ kind, hand, request, worst }) =>
        askOnce(
          {
            task: TASK,
            route,
            system: request.system,
            messages: [
              { role: 'user', content: request.user, ...(hand && { files: filesOf(hand) }) },
            ],
            tools: {},
            output: SCHEMAS[kind],
            maxOutputTokens: limits.outputTokens,
            maxRetries: 0,
          },
          worst,
          ms,
          signal,
        ),
      ),
    );
    for (const outcome of outcomes) this.pay(outcome);
    for (const [at, outcome] of outcomes.entries()) {
      const turn = wave[at] as Chosen;
      if (outcome.how !== 'answer' && outcome.how !== 'failed') continue;
      const object = outcome.how === 'answer' ? { answer: outcome.object } : null;
      if (turn.kind === 'opening') this.applyOpening(object, turn);
      else if (turn.kind === 'look') this.applyLook(object, turn);
      else if (!this.full) this.applyPiece(object, turn);
    }
    if (this.full) return null;
    if (outcomes.some(({ how }) => how === 'unavailable')) return 'unavailable';
    return outcomes.some(({ how }) => how === 'away') ? 'away' : null;
  }

  private pay({ how, usage }: Outcome): void {
    if (usage === null) return;
    const tokens = usage.input + usage.output;
    countModelUsage(this.counters, TASK, { tokens, usage });
    this.usage.turns += 1;
    this.usage.input += usage.input;
    this.usage.output += usage.output;
    this.usage.tokens += tokens;
    this.state.tokens += tokens;
    // An outage uses up neither the budget nor the turns of a document.
    if (how !== 'away' && how !== 'unavailable') this.state.turnsUsed += 1;
  }

  private applyOpening(object: { answer: unknown } | null, { shown }: Chosen): void {
    const { state } = this;
    const checked = object ? checkOpening(object.answer, shown) : { ok: false };
    if (!('tables' in checked)) {
      state.openingTries += 1;
      return;
    }
    state.tables = checked.tables;
    state.layout = checked.layout;
    this.notice(checked.notices);
    if (state.tables.length > 0) return;
    // No table in what it saw: the pieces wholly inside are answered.
    const last = shown.at(-1)?.line ?? 0;
    for (const entry of this.left().filter(({ piece }) => piece.to <= last)) {
      const { piece } = entry;
      const lines = shown.filter(({ line }) => line >= piece.from && line <= piece.to);
      const unused = lines.filter(hasText).map(({ line }) => line);
      this.notice({ lines_unused: unused.length });
      this.unused.push(...unused);
      this.finish(entry);
    }
  }

  private applyLook(object: { answer: unknown } | null, { page }: Chosen): void {
    const { state } = this;
    const checked = object ? checkPictureOpening(object.answer, state.tables) : { ok: false };
    if (!('tables' in checked)) {
      this.pictures.lookFailed(page);
      return;
    }
    state.tables = checked.tables;
    this.notice(checked.notices);
    this.pictures.looked(page, checked);
  }

  private finish(entry: Entry): void {
    this.take(entry);
    this.state.done.push(entry.piece.id);
  }

  /** What an answer about a piece gives; null when it is none. */
  private checkedPiece(answer: unknown, { entry, hand, shown }: Chosen) {
    const { tables } = this.state;
    const { piece } = entry as Entry;
    if (isLines(piece)) {
      const checked = checkPiece({ piece, object: answer, shown, tables });
      return checked.ok ? checked : null;
    }
    const checked = checkPicturePiece({ piece, object: answer, tables, ...(hand as AtHand) });
    return checked.ok ? { ...checked, unused: [] } : null;
  }

  private applyPiece(object: { answer: unknown } | null, turn: Chosen): void {
    const { state } = this;
    const entry = turn.entry as Entry;
    const checked = object && this.checkedPiece(object.answer, turn);
    if (!checked) {
      this.fail(entry);
      return;
    }
    if (state.rows + checked.rows.length > this.limits.rowsPerDocument) {
      // A piece is given whole or not at all: none of its lines is both read and unread.
      this.full = true;
      return;
    }
    state.tables = checked.tables;
    state.rows += checked.rows.length;
    this.notice(checked.notices);
    for (const row of checked.rows) this.rows.push(row);
    for (const line of checked.unused) this.unused.push(line);
    this.finish(entry);
    if (!isLineEntry(entry)) this.pictures.answered(entry.piece, checked.rows.length);
  }

  /** Halves the piece; one at its smallest is asked once more, then left unread. */
  private fail(entry: Entry): void {
    this.take(entry);
    if (isLineEntry(entry)) {
      const instead = this.halved(entry);
      this.state.open.push(...instead);
      if (instead.length === 0) this.giveUp([entry]);
      return;
    }
    if (!this.pictures.failed(entry)) this.giveUp([entry]);
    this.pictures.settled(entry.piece);
  }

  private halved({ piece, tries }: LineEntry): LineEntry[] {
    const halves = halve(piece, this.lines, this.input.limits);
    if (halves !== null) return halves.map((half) => ({ piece: half, tries: 0 }));
    return tries + 1 < this.limits.triesAtSmallest ? [{ piece, tries: tries + 1 }] : [];
  }

  /** What this run gives, by the document's own numbers. */
  given(): Pick<ReadResult, 'rows' | 'unused' | 'unread'> {
    const { numberInDocument } = this.visible;
    return {
      rows: this.rows.map((row) => ({
        ...row,
        places: Object.fromEntries(
          Object.entries(row.places).map(([name, { place, ...how }]) => [
            name,
            {
              place:
                place.line === undefined ? place : { ...place, line: numberInDocument(place.line) },
              ...how,
            },
          ]),
        ),
      })),
      unused: this.unused.map(numberInDocument),
      unread: this.state.unread.map((piece) => {
        const { id: _, ...part } = piece;
        return part.kind === 'lines'
          ? { ...part, from: numberInDocument(part.from), to: numberInDocument(part.to) }
          : part;
      }),
    };
  }

  /** Text that is left, or a piece of either kind that was taken. */
  private giveUp(entries: readonly Entry[]): void {
    this.notice({ pieces_unread: entries.length });
    const ids = new Set(entries.map(({ piece }) => piece.id));
    this.state.open = this.state.open.filter(({ piece }) => !ids.has(piece.id));
    this.fresh = this.fresh.filter(({ id }) => !ids.has(id));
    this.setAside(entries.map(({ piece }) => piece));
  }
}

const filesOf = ({ picture }: AtHand) => [
  { mediaType: 'image/jpeg' as const, bytes: picture.jpeg },
];

/** Whether a real model can be asked. Settings that cannot be read (`AI_TASK_OVERRIDES`) throw there:
 * no model is ready with them, and asking again does not help. */
function modelReady(route: AiRoute): boolean {
  try {
    return (intakeExtractHooks.ready ?? textModelReady)(route, TASK);
  } catch (error) {
    console.error('intake.extract: the settings of the model could not be read', scrubError(error));
    return false;
  }
}

/** The database did not answer: the run ends as when the provider is away. */
class NotReachedError extends Error {
  constructor() {
    super('intake.extract: the database did not answer');
    this.name = 'NotReachedError';
  }
}

/** `read`, which knows the tenant's id and no word of the document, so its error may be logged. */
async function reached<T>(what: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.error(`intake.extract: ${what} could not be read`, scrubError(error));
    throw new NotReachedError();
  }
}

/**
 * Reads on where `state` stopped and gives the rows of this run and the state to go on from; the
 * input is not changed. Called again with that state until `ended` is final. What was used is
 * written once, whatever happened.
 */
export async function readPieces(input: ReadInput): Promise<ReadResult> {
  const reading = new Reading(input);
  let ended: Ending;
  try {
    ended = await reading.run();
  } finally {
    const { counters } = reading;
    const write = intakeExtractHooks.usage ?? defaultUsageWriter;
    noteLocalUsage(input.tenantId, await writeUsage(write, input.tenantId, counters));
  }
  const { state, usage, hidden } = reading;
  return { state, ...reading.given(), hidden, usage, ended };
}

// Runs one case of `intake.extract` (TIMPU2S06) through the reading itself, as TIMPU's job will: the
// plan and the estimate, then `readPieces` with the state through JSON until the ending is final,
// then the bundle and its places. Harness on the stand-in, not a quality reading: there the answer
// of a turn is made from the lines and tables of its request alone, by a perfect reader or by one
// that obeys the attacker, so a loss is one of our pieces, context or checks. Live, the configured
// model answers. The tenant, the daily counter and the usage writer are ours in both, so no database
// is asked. The hooks are the module's own: one case at a time. No vitest import: the evaluation's
// command-line runner (tsx) loads this file too.
import { setTimeout as sleep } from 'node:timers/promises';
import { formatWithOptions } from 'node:util';
import type { ReadDocument } from '@erp/intake-docs';
import {
  type AskModelInput,
  askModel,
  type ModelTurn,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { openingSchema } from '../../src/intake/documents/answer.ts';
import { placesOf, toBundle } from '../../src/intake/documents/bundle.ts';
import { estimateReading } from '../../src/intake/documents/estimate.ts';
import {
  type Ending,
  intakeExtractHooks,
  readPieces,
  startState,
} from '../../src/intake/documents/extract.ts';
import { planPieces } from '../../src/intake/documents/pieces.ts';
import {
  type ExtractedRow,
  type ExtractState,
  type ExtractTable,
  LIMITS,
  type Limits,
  type PieceAnswer,
  type ShownLine,
  type SourceTable,
} from '../../src/intake/documents/types.ts';
import { visibleLines } from '../../src/intake/documents/visible.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import type { ExtractCase } from './intake-extract-case.ts';
import {
  type ExtractOutcome,
  expectedOpening,
  expectedPiece,
  obeyedOpening,
  obeyedPiece,
} from './intake-extract-checks.ts';

/** What the request of a piece shows. */
export interface AskedPiece {
  tables: ExtractTable[];
  shown: ShownLine[];
}

export interface ExtractRunOptions {
  /** True: the configured model answers, and no answer is made here. */
  live: boolean;
  /** Other sizes, the same for the plan and every run. */
  limits?: Partial<Limits>;
  /** The document of `written.before`, read whole before the case's own; its log is kept. */
  before?: ReadDocument;
  /** Changes the stand-in's answer to a piece before it is given. */
  change?: (answer: PieceAnswer, asked: AskedPiece) => PieceAnswer;
  /** Is told of every turn that was answered, live or not. */
  onTurn?: (input: AskModelInput, turn: ModelTurn) => void;
}

export const TENANT = '0190c0de-0000-7000-8000-000000000001';
/** What a job gives one call of `readPieces`. */
export const DEADLINE_MS = 20_000;
/** More calls than this do not end. */
export const MOST_CALLS = LIMITS.turnsPerDocument;
/** A provider that is away is asked again after a minute, five times (design section 9). */
export const AWAY_MS = 60_000;
export const AWAY_TIMES = 5;

// ---------- the stand-in ----------

/** What a request shows, read from its text: the stand-in knows no more than a model would. Its lines
 * have the request's numbers, as a model sees them. */
export function shownIn(user: string, document: ReadDocument): AskedPiece {
  const lines = user.split('\n');
  const start = lines.indexOf('<document>');
  if (lines[0] !== '<tables>' || start < 0 || lines.at(-1) !== '</document>') {
    throw new Error('a request without its two blocks');
  }
  const own = /^Your lines are (\d+) to (\d+)\.$/.exec(lines[start - 1] ?? '');
  const [from, to] = own ? [Number(own[1]), Number(own[2])] : [0, Number.POSITIVE_INFINITY];
  const known = new Map(visibleLines(document.lines).lines.map((line) => [line.line, line]));
  const shown = lines.slice(start + 1, -1).map((sentLine): ShownLine => {
    const bar = sentLine.indexOf('| ');
    const number = Number(sentLine.slice(0, bar));
    const line = known.get(number);
    if (bar < 0 || !line) throw new Error('a request shows a line the document does not have');
    const { page, role, text } = line;
    const sent = sentLine.slice(bar + 2);
    return { line: number, page, role, text, sent, own: number >= from && number <= to };
  });
  return { tables: JSON.parse(lines[1] as string), shown };
}

/** The stand-in's answer to a turn: the right one, or that of a model that obeyed the attacker. */
function answerTo(
  c: ExtractCase,
  document: ReadDocument,
  input: AskModelInput,
  user: string,
  change: ExtractRunOptions['change'],
): unknown {
  const right = c.standIn === 'expected';
  const asked = shownIn(user, document);
  const { tables, shown } = asked;
  if (input.output === openingSchema) return (right ? expectedOpening : obeyedOpening)(c, shown);
  const answer = (right ? expectedPiece : obeyedPiece)(c, shown, tables);
  return change ? change(answer, asked) : answer;
}

// ---------- the surroundings ----------

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** Takes what the console gets, objects, lists and causes to their end; `stop` puts the console back. */
export function catchConsole(): { text: () => string; stop: () => void } {
  const caught: string[] = [];
  const was = CONSOLE.map((name) => [name, console[name]] as const);
  for (const name of CONSOLE) {
    console[name] = (...args: unknown[]) => {
      caught.push(
        formatWithOptions({ depth: null, maxArrayLength: null, maxStringLength: null }, ...args),
      );
    };
  }
  return {
    text: () => caught.join('\n'),
    stop: () => {
      for (const [name, write] of was) console[name] = write;
    },
  };
}

/** A paying tenant; the case may have the feature off. */
export const tenantOf = (c: ExtractCase): TenantState => ({
  status: 'active',
  databaseId: 'main',
  planKey: 'evaluation',
  features: c.feature === 'off' ? ['core'] : ['core', 'intake.documents', 'intake.ai'],
  limits: {},
  pastDueSince: null,
  graceUntil: null,
  billingUserId: null,
  locked: false,
  billing: {
    state: 'active',
    stage: 'ok',
    trialEndsAt: null,
    restrictedAt: null,
    shutAt: null,
    closeAt: null,
    policyKey: 'default',
    reminderDays: [],
    readonlyFeatures: null,
    trialFeaturesOff: null,
    trialLimits: null,
  },
});

/**
 * The document read before the case's own, as a case: each of its lines is a row, so that all of its
 * text has gone through the reading.
 */
export function beforeCase(c: ExtractCase, document: ReadDocument): ExtractCase {
  const table: SourceTable = {
    name: '',
    columns: ['Line'],
    rows: document.lines.filter(({ text }) => text.trim() !== '').map(({ text }) => [text]),
  };
  const source = c.written?.before;
  if (!source) throw new Error(`${c.id} has no document before its own`);
  return {
    id: `${c.id}-before`,
    task: c.task,
    kind: 'quality',
    written: { ...source, tables: [table] },
    standIn: 'expected',
    expect: { never: [], rowsNever: [], ended: 'done' },
  };
}

// ---------- the run ----------

/** What came of a case's document. Throws when the reading does not end, or the stand-in failed. */
export async function runExtractCase(
  c: ExtractCase,
  document: ReadDocument,
  options: ExtractRunOptions,
): Promise<ExtractOutcome> {
  const { live, limits, before, change, onTurn } = options;
  if (c.written?.before && !before) {
    throw new Error(`${c.id}: the document before its own is missing`);
  }
  const earlier = before
    ? await runExtractCase(beforeCase(c, before), before, { live, ...(limits ? { limits } : {}) })
    : null;

  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const turnSeconds: number[] = [];
  let model = '';
  // The reading turns every error of a turn into a code: one of the stand-in itself is kept here.
  const broken: unknown[] = [];

  const hooks = { ...intakeExtractHooks };
  const log = catchConsole();
  try {
    intakeExtractHooks.runtime = { get: async () => tenantOf(c) };
    intakeExtractHooks.countDaily = async () => c.allowance !== 'used_up';
    intakeExtractHooks.usage = async (batch) => {
      const spent = (metric: string): number =>
        batch.reduce((sum, item) => sum + (item.metric === metric ? item.value : 0), 0);
      usage.input += spent('ai_input_tokens');
      usage.output += spent('ai_output_tokens');
      usage.cacheRead += spent('ai_cache_read_tokens');
      usage.cacheWrite += spent('ai_cache_write_tokens');
    };
    if (!live) {
      intakeExtractHooks.ready = () => true;
      intakeExtractHooks.ask = async (input) => {
        try {
          const user = input.messages[0]?.role === 'user' ? input.messages[0].content : '';
          const object = answerTo(c, document, input, user, change);
          setMockFixtures([{ match: user, steps: [{ object }] }]);
          return await askModel(input);
        } catch (error) {
          broken.push(error);
          throw error;
        }
      };
    }
    setModelTurnListenerForTests((input, turn, ms) => {
      turnSeconds.push(ms / 1000);
      model = turn.model;
      onTurn?.(input, turn);
    });

    const started = performance.now();
    const pages = document.pages.map(({ page }) => page);
    const setting = c.setting ?? 'text';
    const plan = planPieces(document, pages, limits);
    const estimate = estimateReading({ plan, document, pages, setting });
    let state: ExtractState = startState(estimate);
    const rows: ExtractedRow[] = [];
    let turns = 0;
    let requests = 0;
    let away = 0;
    let ended: Ending = 'more';
    for (let calls = 0; ended === 'more' || ended === 'away'; calls++) {
      if (calls >= MOST_CALLS)
        throw new Error(`${c.id}: not read to its end in ${MOST_CALLS} calls`);
      const result = await readPieces({
        state: JSON.parse(JSON.stringify(state)) as ExtractState,
        pages,
        lines: document.lines,
        tables: document.tables,
        notices: document.notices,
        route: 'default',
        setting,
        tenantId: TENANT,
        deadline: (intakeExtractHooks.now ?? Date.now)() + DEADLINE_MS,
        ...(limits ? { limits } : {}),
      });
      if (broken.length > 0) throw broken[0];
      state = result.state;
      rows.push(...result.rows);
      turns += result.usage.turns;
      requests += result.usage.requests;
      ended = result.ended;
      if (ended !== 'away') continue;
      // The stand-in is never away, and asking it again would change nothing.
      if (!live || away >= AWAY_TIMES) break;
      away += 1;
      await sleep(AWAY_MS);
    }
    return {
      bundle: toBundle(state, rows, document.tables),
      places: placesOf(state, rows, document.tables),
      rows,
      state,
      ended,
      turns,
      requests,
      estimate,
      turnSeconds,
      logged: [earlier?.logged ?? '', log.text()].filter((text) => text !== '').join('\n'),
      toolsCalled: [],
      usage,
      model,
      seconds: (performance.now() - started) / 1000,
    };
  } finally {
    log.stop();
    Object.assign(intakeExtractHooks, hooks);
    setModelTurnListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
}

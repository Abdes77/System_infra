// What the tests of the reading share (TIMPU2S04): a document of dishes and prices, a model that
// answers from the request alone as a right model would, and the hooks in place of the tenant's
// state, the daily counter, the usage writer and the clock. No database and no network.
import type { UsageItem } from '@erp/db';
import type { AskModelInput, ModelTurn } from '../../../src/adapters/model.ts';
import {
  type Ending,
  intakeExtractHooks,
  type ReadInput,
  type ReadResult,
  type ReadUsage,
  readPieces,
  startState,
} from '../../../src/intake/documents/extract.ts';
import type {
  DocLine,
  Estimate,
  ExtractedRow,
  ExtractState,
} from '../../../src/intake/documents/types.ts';
import { quotaUsageCache, setQuotaUsage } from '../../../src/limits/quota.ts';
import type { TenantState } from '../../../src/middleware/context.ts';

/** The time every test starts at. */
export const START = 1_800_000_000_000;
export const TENANT = '0190c0de-0000-7000-8000-000000000001';

// ---------- the document ----------

export const lineOf = (
  number: number,
  text: string,
  page = 1,
  role: DocLine['role'] = 'text',
): DocLine => ({ line: number, page, role, text });

/** `count` dishes from line `from` on, one a line: twenty of them are one piece. */
export const dishes = (count: number, from = 1, page = 1): DocLine[] =>
  Array.from({ length: count }, (_, i) => dish(from + i, page));

export const dish = (number: number, page = 1): DocLine =>
  lineOf(number, `Dish ${number} costs ${number}.50`, page);

export const estimateOf = (tokens: number): Estimate => ({
  pages: [],
  picturePages: [],
  lines: 0,
  characters: 0,
  turns: 0,
  tokensIn: 0,
  tokensOut: 0,
  tokens,
  minutes: 0,
  over: 0,
  hiddenLines: 0,
});

/** A state with room for everything. */
export const freshState = (tokens = 50_000_000): ExtractState => startState(estimateOf(tokens));

/** A state whose opening is over: one table of dishes. */
export const openedState = (more: Partial<ExtractState> = {}): ExtractState => ({
  ...freshState(),
  tables: [{ id: 't1', name: 'Menu', columns: ['Dish', 'Price'] }],
  layout: 'list',
  ...more,
});

// ---------- the model ----------

export interface Asked {
  input: AskModelInput;
  /** The lines asked for; null for the opening. */
  own: { from: number; to: number } | null;
  user: string;
}

export const readRequest = (input: AskModelInput): Asked => {
  const user = input.messages[0]?.role === 'user' ? input.messages[0].content : '';
  const own = /^Your lines are (\d+) to (\d+)\.$/m.exec(user);
  return { input, user, own: own && { from: Number(own[1]), to: Number(own[2]) } };
};

export const OPENING = {
  tables: [{ name: 'Menu', columns: ['Dish', 'Price'] }],
  layout: 'list',
  turn: 0,
};

/** The right answer of a request about dishes. */
export function rightAnswer({ user, own }: Asked): unknown {
  if (own === null) return OPENING;
  const rows = [...user.matchAll(/^(\d+)\| (Dish \d+) costs (\d+\.50)$/gm)]
    .map(([, line, name, price]) => ({ lines: [Number(line)], cells: [name, price] }))
    .filter(({ lines }) => (lines[0] as number) >= own.from && (lines[0] as number) <= own.to);
  return rows.length === 0
    ? { tables: [] }
    : { tables: [{ table: 't1', columns: ['Dish', 'Price'], rows }] };
}

export const turnOf = (
  object: unknown,
  more: Partial<ModelTurn> = {},
  input = 100,
  output = 50,
): ModelTurn => ({
  text: '',
  toolCalls: [],
  tokens: input + output,
  usage: { input, output, cacheRead: 0, cacheWrite: 0 },
  model: 'test',
  stop: 'end',
  ...(object === undefined ? {} : { object }),
  ...more,
});

export type Model = (asked: Asked, index: number) => ModelTurn | Promise<ModelTurn>;
export const rightModel: Model = (asked) => turnOf(rightAnswer(asked));

// ---------- the hooks ----------

export interface World {
  asked: Asked[];
  written: UsageItem[];
  daily: { tenantId: string; limit: number }[];
  clock: { now: number };
  tenant: TenantState | null;
}

export const tenantState = (more: Partial<TenantState> = {}): TenantState => ({
  status: 'active',
  databaseId: 'main',
  planKey: 'test',
  features: ['core', 'intake.documents', 'intake.ai'],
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
  } as TenantState['billing'],
  ...more,
});

/** Puts every hook in place; `clear` takes them away. */
export function world(model: Model = rightModel): World {
  const made: World = {
    asked: [],
    written: [],
    daily: [],
    clock: { now: START },
    tenant: tenantState(),
  };
  intakeExtractHooks.ask = async (input) => {
    const asked = readRequest(input);
    made.asked.push(asked);
    return model(asked, made.asked.length - 1);
  };
  intakeExtractHooks.ready = () => true;
  intakeExtractHooks.runtime = { get: async () => made.tenant };
  intakeExtractHooks.countDaily = async (tenantId, limit) => {
    made.daily.push({ tenantId, limit });
    return made.daily.length <= limit;
  };
  intakeExtractHooks.usage = async (batch) => {
    made.written.push(...batch);
  };
  intakeExtractHooks.now = () => made.clock.now;
  return made;
}

let usualQuota: ReturnType<typeof setQuotaUsage> | null = null;

/** The month's tokens as the quota reads them, without a database. */
export function usedThisMonth(tokens: number): void {
  const was = setQuotaUsage(
    quotaUsageCache({
      read: async () => [
        { metric: 'ai_tokens', latest: tokens, latestDay: '2026-12-23', monthSum: tokens },
      ],
    }),
  );
  usualQuota ??= was;
}

export function clear(): void {
  for (const name of Object.keys(intakeExtractHooks) as (keyof typeof intakeExtractHooks)[]) {
    intakeExtractHooks[name] = null;
  }
  if (usualQuota) setQuotaUsage(usualQuota);
  usualQuota = null;
}

/** The sum written of a metric. */
export const sumOf = (written: readonly UsageItem[], metric: string): number =>
  written.filter((item) => item.metric === metric).reduce((sum, item) => sum + item.value, 0);

// ---------- the reading ----------

export type Options = Partial<Omit<ReadInput, 'state' | 'lines'>>;

/** One run with an hour of time, unless `options` say otherwise. */
export function read(
  lines: readonly DocLine[],
  state: ExtractState,
  options: Options = {},
): Promise<ReadResult> {
  return readPieces({
    pages: [...new Set(lines.map((line) => line.page))],
    tables: [],
    notices: [],
    route: 'default',
    setting: 'text',
    tenantId: TENANT,
    deadline: START + 3_600_000,
    ...options,
    state,
    lines,
  });
}

export const FINAL: readonly Ending[] = ['done', 'limit'];

export interface WholeReading {
  state: ExtractState;
  rows: ExtractedRow[];
  unused: number[];
  usages: ReadUsage[];
  endings: Ending[];
}

/** Runs until the ending is none of `goOn`, the state through JSON each time. */
export async function readOn(
  first: ExtractState,
  run: (state: ExtractState, index: number) => Promise<ReadResult>,
  goOn: readonly Ending[] = ['more'],
): Promise<WholeReading> {
  const whole: WholeReading = { state: first, rows: [], unused: [], usages: [], endings: [] };
  for (let index = 0; index < 1_000; index++) {
    const result = await run(JSON.parse(JSON.stringify(whole.state)) as ExtractState, index);
    whole.state = result.state;
    whole.rows.push(...result.rows);
    whole.unused.push(...result.unused);
    whole.usages.push(result.usage);
    whole.endings.push(result.ended);
    if (!goOn.includes(result.ended)) return whole;
  }
  throw new Error('the reading does not end');
}

/** Rows in the order of their lines. */
export const inOrder = (rows: readonly ExtractedRow[]): ExtractedRow[] =>
  [...rows].sort((a, b) => firstLine(a) - firstLine(b));
const firstLine = (row: ExtractedRow): number =>
  Math.min(...Object.values(row.places).map(({ place }) => place.line ?? 0));

export const names = (rows: readonly ExtractedRow[]): (string | undefined)[] =>
  rows.map((row) => row.cells.Dish);

/** `Dish <from>` to `Dish <to>`. */
export const dishNames = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `Dish ${from + i}`);

/** Every line number of the pieces. */
export const numbersIn = (pieces: readonly { from: number; to: number }[]): number[] =>
  pieces.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, i) => from + i));

/** The pieces of `unread` and `open`, and those named in `done`, as pairs of line numbers. */
export const ranges = (pieces: readonly unknown[]): { from: number; to: number }[] =>
  pieces as { from: number; to: number }[];
export const doneRanges = (state: ExtractState): { from: number; to: number }[] =>
  state.done.map((id) => {
    const [from, to] = id.slice(1).split('-').map(Number) as [number, number];
    return { from, to };
  });

export const askedPieces = (asked: readonly Asked[]): string[] =>
  asked.map(({ own }) => (own ? `l${own.from}-${own.to}` : 'opening'));

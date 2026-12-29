// What a process reads and remembers about the versions of automations (track TSI1,
// docs/design/part-44.md sections 5.6 to 5.8): the state per automation and tenant, the contents by
// key and number, and the tools the files beside it share. Nothing here may stop an automation: a
// read is bounded by a timer of the process, and a failure is a code for one log line.
import {
  type AutomationDef,
  type AutomationState,
  type Content,
  checkContent,
  type VersionRow,
} from '@erp/automations';
import {
  type AutomationStateRow,
  type AutomationVersionHead,
  type PlatformApi,
  platformApi,
} from '@erp/db';
import type { RuntimeReader } from '../middleware/runtime.ts';

/**
 * The named test seams, as `extractHooks` of ../knowledge/extract.ts: `platform` in place of
 * `platformApi()`, `runtime` in place of the shared reader of a tenant's features, `now` in place
 * of the clock that only moves forward (milliseconds). Null outside tests.
 */
export const automationHooks: {
  platform: Pick<
    PlatformApi,
    'automation_state' | 'automation_content' | 'automation_totals_put'
  > | null;
  runtime: RuntimeReader | null;
  now: (() => number) | null;
} = { platform: null, runtime: null, now: null };

export const automationPlatform = () => automationHooks.platform ?? platformApi();
const clock = (): number => (automationHooks.now ? automationHooks.now() : performance.now());

// ---------- tools ----------

/** Without `-` and `.`, so that neither an id nor the name of a website has the form of a code. */
const CODE = /^[A-Za-z0-9_]{1,64}$/;
/**
 * For a log line: `code` when it has the form of one, else 'error', because what is no code may be a
 * text of a tenant. The code of a `VersionFailure` has to be named by its automation instead.
 */
const safeCode = (code: unknown): string =>
  typeof code === 'string' && CODE.test(code) ? code : 'error';

/** A failure of this part by its code; it is logged, never thrown at an automation. */
export class AutomationFault extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`automations: ${code}`);
    this.name = 'AutomationFault';
    this.code = code;
  }
}

/** One log line: the event and ids and codes only, never the text of an error. */
export function logFault(
  event: string,
  at: { key: string; tenantId: string; number?: number },
  error: unknown,
): void {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  console.warn(`automations.${event} ${JSON.stringify({ ...at, code: safeCode(code) })}`);
}

export interface TimeLimit {
  /** `work`, or a rejection once the time is over or the signal aborted; the work may go on. */
  race<T>(work: Promise<T>): Promise<T>;
  /** Takes the timer and the listener away. */
  end(): void;
}

/** One time limit for several pieces of work, by a timer of this process. */
export function timeLimit(ms: number, signal?: AbortSignal): TimeLimit {
  let stop: (code: string) => void = () => {};
  const over = new Promise<never>((_, reject) => {
    stop = (code) => reject(new AutomationFault(code));
  });
  over.catch(() => {});
  const cut = () => stop('cut_off');
  const timer = setTimeout(() => stop('timeout'), ms);
  signal?.addEventListener('abort', cut, { once: true });
  return {
    race: (work) => Promise.race([work, over]),
    end() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cut);
    },
  };
}

/** A map that drops the entry used longest ago once it holds more than `max`. */
class Recent<V> {
  readonly #entries = new Map<string, V>();
  readonly #max: number;
  constructor(max: number) {
    this.#max = max;
  }
  get(name: string): V | undefined {
    const value = this.#entries.get(name);
    if (value !== undefined) this.set(name, value);
    return value;
  }
  set(name: string, value: V): void {
    // Taken out first: a `Map` keeps the place of a key it has, and the first is the oldest.
    this.#entries.delete(name);
    this.#entries.set(name, value);
    for (const oldest of this.#entries.keys()) {
      if (this.#entries.size <= this.#max) break;
      this.#entries.delete(oldest);
    }
  }
  clear(): void {
    this.#entries.clear();
  }
}

// ---------- the memory ----------

export const MOST_CONTENTS = 200;
export const MOST_STATES = 10_000;
/** How old a remembered state may be when it is used. */
export const REMEMBER_MS = 5 * 60_000;

interface KeptState {
  /** Null: the automation was not registered. */
  state: AutomationState | null;
  /** The clock when it was asked for, so that it is never taken for younger than it is. */
  askedAt: number;
  order: number;
}

const states = new Recent<KeptState>(MOST_STATES);
const contents = new Recent<{ sha256: string; content: Content }>(MOST_CONTENTS);
let asked = 0;

/** Forgets every state and content this process has read. */
export function resetAutomationMemoryForTests(): void {
  states.clear();
  contents.clear();
}

/** What stands for a content that could not be read: the kernel takes no version with it. */
const NO_CONTENT: Content = Object.freeze({});

const stateName = (key: string, tenantId: string) => `${key} ${tenantId.toLowerCase()}`;
const contentName = (key: string, number: number) => `${key} ${number}`;

/** `version` with its content as far as this process has it. */
function filled<V extends VersionRow | null>(key: string, version: V): V {
  if (version === null || version.content !== NO_CONTENT) return version;
  const kept = contents.get(contentName(key, version.number));
  // Another hash: the row was written anew (a platform restored from a copy).
  return kept?.sha256 === version.sha256 ? { ...version, content: kept.content } : version;
}

const withContents = (key: string, state: AutomationState): AutomationState => ({
  ...state,
  inUse: filled(key, state.inUse),
  previous: filled(key, state.previous),
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isHead = (value: unknown): value is AutomationVersionHead =>
  isObject(value) &&
  Number.isSafeInteger(value.number) &&
  (value.number as number) >= 1 &&
  typeof value.origin === 'string' &&
  typeof value.sha256 === 'string' &&
  typeof value.format === 'number' &&
  typeof value.state === 'string' &&
  typeof value.limitsRev === 'number';
/** Whether the kernel can work with the answer: a half state is an unreadable one. */
const isStateRow = (value: unknown): value is AutomationStateRow =>
  isObject(value) &&
  isHead(value.inUse) &&
  (value.previous === null || isHead(value.previous)) &&
  typeof value.freeze === 'boolean' &&
  typeof value.base === 'boolean' &&
  typeof value.now === 'string' &&
  Array.isArray(value.returnedBases) &&
  value.returnedBases.every((hash) => typeof hash === 'string');

const versionOf = (head: AutomationVersionHead): VersionRow => ({
  number: head.number,
  origin: head.origin,
  sha256: head.sha256,
  format: head.format,
  content: NO_CONTENT,
  state: head.state as VersionRow['state'],
  limitsRev: head.limitsRev,
});

/**
 * Asks the platform for the state, and remembers the answer before it is handed over, also one that
 * comes when the run no longer waits for it. Contents are filled in as far as this process has
 * them. Null: the automation is not registered. Rejects when there is no usable answer.
 */
export async function readState(key: string, tenantId: string): Promise<AutomationState | null> {
  asked += 1;
  const order = asked;
  const askedAt = clock();
  const row: unknown = await automationPlatform().automation_state(key, tenantId);
  let state: AutomationState | null = null;
  if (row !== null) {
    if (!isStateRow(row)) throw new AutomationFault('state_malformed');
    state = withContents(key, {
      inUse: versionOf(row.inUse),
      previous: row.previous && versionOf(row.previous),
      trial: null,
      freeze: row.freeze,
      base: row.base,
      returnedBases: row.returnedBases,
      now: row.now,
    });
  }
  // A slow answer does not replace the one of a question asked after it.
  const name = stateName(key, tenantId);
  if ((states.get(name)?.order ?? 0) < order) states.set(name, { state, askedAt, order });
  return state;
}

async function fetchContent(def: AutomationDef, version: VersionRow): Promise<void> {
  const { key } = def;
  const got = await automationPlatform().automation_content(key, version.number);
  if (!got || got.sha256 !== version.sha256 || got.format !== version.format) {
    throw new AutomationFault('content_missing');
  }
  // Judged once, here: the kernel knows the object `checkContent` made and does not judge it again.
  // A refused one is kept as it was read, so that the kernel refuses it in every run.
  const checked = checkContent(def, got.content);
  const content = checked.ok ? checked.content : (got.content as Content);
  contents.set(contentName(key, version.number), { sha256: got.sha256, content });
}

/**
 * The state with the contents it lacked, those that came within `limit`. One that did not come
 * stays empty (one log line), so that the kernel passes over that version; it never makes the state
 * unreadable.
 */
export async function readContents(
  def: AutomationDef,
  tenantId: string,
  state: AutomationState,
  limit: TimeLimit,
): Promise<AutomationState> {
  const { key } = def;
  const missing = [state.inUse, state.previous].filter(
    (version): version is VersionRow => version !== null && version.content === NO_CONTENT,
  );
  if (missing.length === 0) return state;
  await Promise.all(
    missing.map(async (version) => {
      try {
        await limit.race(fetchContent(def, version));
      } catch (error) {
        logFault('content_unreadable', { key, tenantId, number: version.number }, error);
      }
    }),
  );
  const full = withContents(key, state);
  // The remembered state holds its contents itself: the other memory may drop them before.
  const name = stateName(key, tenantId);
  const kept = states.get(name);
  if (kept?.state === state) states.set(name, { ...kept, state: full });
  return full;
}

/** The last state read for this automation and tenant when it is young enough, else null. */
export function rememberedState(key: string, tenantId: string): AutomationState | null {
  const kept = states.get(stateName(key, tenantId));
  if (!kept?.state || !(clock() - kept.askedAt <= REMEMBER_MS)) return null;
  return withContents(key, kept.state);
}

// The kinds of test (design part 43, 7.3): a sort of thing that can be tested, registered in code
// when its module loads. A faulty kind throws in a software test; anywhere else it is left out and
// reported, because nothing here may stop a hosted app from starting.
import type { PlatformApi, TenantDb } from '@erp/db';
import type { Facts, LimitSpec } from '@erp/experiment-rules';
import { checkTest, type DueUnit, type Goal, type Json, type Scope } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import type { ZodType } from 'zod';
import { reportError } from '../middleware/report.ts';
import { ExperimentError } from './errors.ts';
import type { PastFigures, PastWindow } from './propose/past.ts';

export type Family = 'plan' | 'price' | 'offer' | 'text' | 'site' | 'automation';

export type Reader =
  | { scope: 'platform'; platform: PlatformApi }
  | { scope: 'tenant'; tenantId: string; db: TenantDb };

/**
 * How the AI writes versions of a kind (track TAB4). Every member that reads gets the reader, as
 * `current` does: a kind takes its tenant from `read` alone and never from the state of its module,
 * because questions of several tenants are asked side by side in one process.
 */
export interface Proposer {
  /** What is tested and what a good version is, in a few plain sentences. The model reads it. */
  about: string;
  /** The subjects worth a question now, the most promising first. */
  subjects(read: Reader): Promise<string[]>;
  /** The figures the model sees of a subject. A platform kind names no tenant and no visitor. */
  facts(read: Reader, subject: string): Promise<Json>;
  /**
   * What a version has to look like. A member it does not know, or one it changes, is a fault: a
   * version is kept to the letter, so nothing may be dropped or filled in here.
   */
  shape: ZodType;
  /**
   * Makes what the version needs before it can be used (a price at Stripe, a row of the kind's own)
   * and answers the `ref` it is found behind. `id` is the proposal's: called twice with one `id`,
   * it makes one thing. It answers no content: the version keeps, to the letter, the content that
   * was checked, counted as tried and shown to staff.
   *
   * Before this call the kind's `facts` and `amounts` are asked with the ref `proposal:<id>`,
   * afterwards with the true one. How each of them answers is written in the brief TAB4S04b.
   */
  prepare(read: Reader, content: Json, id: string): Promise<{ ref: string }>;
  /** Family `plan`: whether staff made what the content names. Absent means no. */
  madeByStaff?(read: Reader, content: Json): Promise<boolean>;
  /**
   * What the subject itself did before any test, for the winner goal `goal`: with it the AI can start
   * the first test. Null: the kind has none. It is asked only while the ended tests have too few units,
   * never for revenue the platform measures itself, and counts for the forecast alone (propose/past.ts).
   *
   * What the kind promises, because the engine cannot check it: the figures are measured, never assumed
   * or bought in, and are the subject's own; they are sums only, no person, company or text; at most
   * `window.rows` rows are read, the newest first, and `from` is then the oldest one read; a tenant's
   * kind reads through `read.db` alone, a platform kind only platform tables, never a tenant's database;
   * and these figures never get into `goals`. The test of each kind shows it.
   */
  past?(read: Reader, subject: string, goal: Goal, window: PastWindow): Promise<PastFigures | null>;
}

export interface TestKind {
  /** `price`, `ads.text`, `automation:inbox.reply`; at most 80 characters. */
  key: string;
  family: Family;
  scope: Scope;
  delivery: 'drawn' | 'outside';
  /** `kind`: the kind moves its tests itself; the engine only stores, sums and answers. */
  watchedBy: 'engine' | 'kind';
  /** Uses the mode of another kind. */
  follows?: string;
  /** With limits missing a staff member confirms the `amounts` at the start. For the platform only. */
  confirmsMissing: boolean;
  acts: readonly string[];
  limits: readonly LimitSpec[];
  /** The KPIs, set beforehand. */
  goals(subject: string): readonly Goal[];
  /** A subject `goals` is asked for when the kind is defined; default `example`. */
  exampleSubject?: string;
  minDays: number;
  maxDays: number;
  /** What is in use now. */
  current(read: Reader, subject: string): Promise<{ ref: string; content: Json } | null>;
  facts(
    read: Reader,
    version: { ref: string; content: Json },
    act: string,
    input: Json,
  ): Promise<Facts>;
  /** What a company pays with a version, per seat and month: the lowest and the highest amount. */
  amounts?(
    read: Reader,
    version: { ref: string; content: Json },
  ): Promise<{ lowMinor: number; highMinor: number; currency: string }>;
  /**
   * The subjects whose version in use is looked at when staff save a list of limits. A kind of the
   * platform that leaves it out lets them save a list that stops what is in use without a test.
   */
  subjects?(read: Reader): Promise<readonly string[]>;
  /**
   * The currencies in use now, for the limits `per: 'currency'`: without this member, and while it
   * names none, a list with such a limit is not complete.
   */
  currencies?(read: Reader): Promise<readonly string[]>;
  /** A null result: not known yet. */
  measure?(
    read: Reader,
    goal: Goal,
    units: readonly DueUnit[],
  ): Promise<ReadonlyMap<string, number | null>>;
  propose?: Proposer;
}

type Fault = { path: string; code: string };

/** A key that says of itself that its kind is an automation, also of a kind nobody registered. */
export const isAutomationKey = (key: string): boolean => key.startsWith('automation:');

const KIND_KEY = /^[a-z][a-z0-9_.:]{0,79}$/;

/** The code of a touch holds 80 characters (`outcome_code`), and `:` with a currency adds four. */
const LIMIT_CODE_MOST = 76;

const kinds = new Map<string, TestKind>();

/** Whether this process runs a software test. Read at each call. */
export function inSoftwareTest(): boolean {
  return Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test';
}

/** Every entry of `list` that says what an earlier one said. */
function twice(list: readonly unknown[], path: (i: number) => string): Fault[] {
  const seen = new Set<unknown>();
  const found: Fault[] = [];
  list.forEach((value, i) => {
    if (seen.has(value)) found.push({ path: path(i), code: 'duplicate' });
    seen.add(value);
  });
  return found;
}

/** What the guard could not hold in a limit. The type of a limit is the compiler's work. */
function limitFaults({ code, value }: LimitSpec, scope: Scope, path: string): Fault[] {
  const found: Fault[] = [];
  if (code.length > LIMIT_CODE_MOST) found.push({ path: `${path}.code`, code: 'length' });
  // `<code>:<currency>` is the key of a value per currency.
  if (code.includes(':')) found.push({ path: `${path}.code`, code: 'format' });
  // Codes of the engine itself.
  if (code.startsWith('engine.')) found.push({ path: `${path}.code`, code: 'reserved' });
  // Nobody knows one tenant's currencies when the list is read for all: it would never be complete.
  if (scope === 'tenant' && 'staff' in value && value.per === 'currency') {
    found.push({ path: `${path}.value.per`, code: 'scope' });
  }
  return found;
}

/** Staff confirm amounts, so the kind can say them; only what the platform sells charges a company. */
function confirmFaults({ confirmsMissing, scope, amounts }: TestKind): Fault[] {
  if (!confirmsMissing) return [];
  return [
    ...(scope === 'platform' ? [] : [{ path: 'confirmsMissing', code: 'scope' }]),
    ...(typeof amounts === 'function' ? [] : [{ path: 'amounts', code: 'required' }]),
  ];
}

function faultsOf(kind: TestKind): Fault[] {
  const { key } = kind;
  if (typeof key !== 'string' || !KIND_KEY.test(key)) return [{ path: 'key', code: 'format' }];
  // `family:<family>` names the row that holds the mode of a family.
  if (key.startsWith('family:')) return [{ path: 'key', code: 'reserved' }];
  if (kinds.has(key)) return [{ path: 'key', code: 'duplicate' }];
  const subject = kind.exampleSubject ?? 'example';
  let goals: readonly Goal[];
  try {
    goals = kind.goals(subject);
    // An `async` goals is refused below (`goals: type`); its rejection would end a hosted process.
    void Promise.resolve(goals).catch(() => {});
  } catch {
    return [{ path: 'goals', code: 'throws' }];
  }
  // The rules for goals and days are those of a test: ask with a test of two plain versions.
  const found = checkTest({
    kind: key,
    subject,
    name: key,
    versions: [
      { ref: 'a', content: null },
      { ref: 'b', content: null },
    ],
    shares: { a: 5000, b: 5000 },
    goals,
    minDays: kind.minDays,
    maxDays: kind.maxDays,
    delivery: kind.delivery,
    watchedBy: kind.watchedBy,
  });
  // The mode is that of the family the key names, so another one would never be asked.
  const isMisnamed = isAutomationKey(key) && kind.family !== 'automation';
  return [
    ...found,
    ...(isMisnamed ? [{ path: 'family', code: 'format' }] : []),
    ...twice(kind.acts, (i) => `acts[${i}]`),
    ...twice(
      kind.limits.map((limit) => limit.code),
      (i) => `limits[${i}].code`,
    ),
    ...kind.limits.flatMap((limit, i) => limitFaults(limit, kind.scope, `limits[${i}]`)),
    ...confirmFaults(kind),
  ];
}

/** One report of a kind that was left out. It never throws. */
function reportLeftOut(kind: TestKind, faults: readonly Fault[]): void {
  try {
    let key = '(unreadable)';
    try {
      key = String(kind.key).slice(0, 80);
    } catch {
      // A key that cannot be read keeps the placeholder.
    }
    const why = faults.map((f) => `${f.path || 'kind'}: ${f.code}`).join(', ');
    const message = `experiments: the kind "${key}" is left out, invalid (${why})`;
    throttledReport(
      reportError,
      `experiments.kind:${key}:${why}`,
      reportableError(new Error(), message),
      { requestId: 'experiments.kinds' },
    );
  } catch {
    // Reporting must not stop the start either.
  }
}

/**
 * Registers a kind. A faulty one throws an `ExperimentError` (`invalid`) in a software test;
 * anywhere else it is not registered, reported once, and handed back.
 */
export function defineTestKind(kind: TestKind): TestKind {
  let faults: Fault[];
  try {
    faults = faultsOf(kind);
    if (faults.length === 0) {
      kinds.set(kind.key, Object.freeze(kind));
      return kind;
    }
  } catch {
    faults = [{ path: '', code: 'unreadable' }];
  }
  if (inSoftwareTest()) {
    throw new ExperimentError('invalid', {
      message: `defineTestKind: ${faults.map((f) => `${f.path}: ${f.code}`).join(', ')}`,
      issues: faults,
    });
  }
  reportLeftOut(kind, faults);
  return kind;
}

/** The kind of `key`, or undefined. */
export function testKind(key: string): TestKind | undefined {
  return kinds.get(key);
}

/** Every registered kind, in the order of definition. */
export function testKinds(): readonly TestKind[] {
  return [...kinds.values()];
}

/** Test seam: removes a kind; true when it was there. index.ts does not export it. */
export function removeTestKindForTests(key: string): boolean {
  return kinds.delete(key);
}

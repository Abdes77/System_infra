// The two gates of a test (design part 43, 5.5 and 7.4): may it start, may its shares change. They ask
// the rules of @erp/experiment-rules with what the home hands them, and hold no SQL: a home locks and
// reads in its own transaction (`GateRun`). A refusal is an answer, so the home writes nothing; what
// cannot be read is thrown, and nothing starts either. There is no way round a gate, also not in a
// software test.
import {
  checkFacts,
  ENGINE_LIMITS,
  engineLimitsHold,
  heldTo,
  missingCodes,
  withEngineValues,
} from '@erp/experiment-rules';
import type { Goal, Json, Scope, Stage, TestVersion, VersionKey } from '@erp/experiments';
import { canonicalJson } from '@erp/workflow';
import type { By } from './by.ts';
import { ExperimentError } from './errors.ts';
import { type Reader, type TestKind, testKind } from './kinds.ts';
import type { Policy } from './policy.ts';

type Shares = Stage['shares'];
type Limits = Policy['limits'];

export interface GateTest {
  id: string;
  scope: Scope;
  kind: string;
  subject: string;
  origin: 'ai' | 'staff' | 'kind';
  delivery: 'drawn' | 'outside';
  watchedBy: 'engine' | 'kind';
  versions: readonly TestVersion[];
  stages: readonly Stage[];
  goals: readonly Goal[];
  minDays: number;
  maxDays: number;
  rev: number;
}

/**
 * What the caller of a start saw: the draft's `rev`, the limit codes a staff member confirmed, and the
 * `amounts` of the refusal that named them. Whoever passes a staff member's word on sends all three:
 * two drafts may have one `rev` and the same codes, and only the amounts say which of them he saw.
 */
export interface Confirm {
  codes: readonly string[];
  rev: number;
  /**
   * Compared whenever they are there, also when no value is missing any more: a start with other
   * amounts than those of the draft now is refused.
   */
  amounts?: Json;
}

/** What a home gives a gate. Everything is read and locked in the transaction of the move. */
export interface GateRun {
  by: By;
  confirm?: Confirm;
  /** How a kind reads: over the transaction of the move, never on a second connection. */
  read: Reader;
  /** Whether testing is switched off for all, for the kind or for the tenant, read now. */
  off(): Promise<boolean>;
  /**
   * The mode and the limits as they are now. `update` lets one start of the AI after the other
   * through, so that `openTestsOfAi` counts right; a home that can also holds off a save of the list.
   */
  policy(lock: 'share' | 'update'): Promise<Pick<Policy, 'mode' | 'limits'>>;
  /** The open tests of the kind of origin `ai`, in this home and for this tenant. */
  openTestsOfAi(): Promise<number>;
}

/**
 * `limitsRev`: the revision of the list the versions were checked against. `waived`: the codes without
 * a value. `confirmedBy`: the staff member who confirmed exactly these; nobody when none is missing.
 */
export type GateAnswer =
  | { ok: true; limitsRev?: number; waived?: readonly string[]; confirmedBy?: string }
  | { ok: false; code: string; detail?: Json };
type Refused = Extract<GateAnswer, { ok: false }>;

/** The act every version does: it is given out. */
const USE = 'use';
const NO_LIST: Limits = { rev: 0, values: {}, complete: false };

/** A kind with an act that no limit names is not guarded: the act of its version in use is refused too. */
const isGuarded = ({ acts, limits }: TestKind): boolean =>
  [USE, ...acts].every((act) => {
    const answer = checkFacts(limits, NO_LIST, act, {}, 'skip');
    return answer.ok || answer.code !== 'unknown_act';
  });

/** Why no test of the kind passes a gate, or null. */
function kindRefusal(kind: TestKind | undefined): Refused | null {
  if (!kind) return { ok: false, code: 'unknown_kind' };
  return isGuarded(kind) ? null : { ok: false, code: 'no_guard' };
}

/** Whether the engine's own two limits hold for the test: the AI wrote it down, or moves it now. */
const isOfAi = ({ origin, watchedBy }: GateTest, by: By): boolean =>
  engineLimitsHold({ watchedBy, origin, by: by.origin });

/** What one of the engine's own two limits says. */
function engineRefusal(limits: Limits, act: string, facts: Record<string, number>): Refused | null {
  const answer = checkFacts(ENGINE_LIMITS, withEngineValues(limits), act, facts, { waived: [] });
  return answer.ok ? null : { ok: false, code: answer.code };
}

function shareRefusal(limits: Limits, shares: Shares): Refused | null {
  const { b = 0, c = 0, d = 0 } = shares;
  return engineRefusal(limits, 'test.stage', { challengersShare: b + c + d });
}

/** Whether version `a`, or `key`, is what is in use now, with the same content. */
export async function isInUse(
  kind: TestKind,
  { subject, versions }: Pick<GateTest, 'subject' | 'versions'>,
  read: Reader,
  key: VersionKey = 'a',
): Promise<boolean> {
  const now = await kind.current(read, subject);
  const version = versions.find((one) => one.key === key);
  return (
    now !== null &&
    now.ref === version?.ref &&
    canonicalJson(now.content) === canonicalJson(version.content)
  );
}

/** The kind's own limits without a value. */
const missingOf = async (kind: TestKind, { values }: Limits, read: Reader): Promise<string[]> =>
  missingCodes(kind.limits, values, (await kind.currencies?.(read)) ?? []);

/**
 * The code for which one version may not do the act `use`, or null. `missing`: what `heldTo` says of the
 * version. Facts that cannot be read refuse it.
 */
export async function useRefusal(
  kind: TestKind,
  { ref, content }: Pick<TestVersion, 'ref' | 'content'>,
  limits: Limits,
  missing: ReturnType<typeof heldTo>,
  read: Reader,
): Promise<string | null> {
  const facts = await (async () => kind.facts(read, { ref, content }, USE, null))().catch(
    () => null,
  );
  if (!facts) return 'fact_missing';
  const answer = checkFacts(kind.limits, limits, USE, facts, missing);
  return answer.ok ? null : answer.code;
}

/** The refusal of the first version that a limit stops in the act `use`, or null. */
async function versionRefusal(
  kind: TestKind,
  { versions }: GateTest,
  limits: Limits,
  waived: readonly string[],
  read: Reader,
): Promise<Refused | null> {
  for (const version of versions) {
    // The rules say which version is held to a limit without a value; the test runs once it starts.
    const missing = heldTo({ state: 'running', winner: null, waived }, version.key);
    const code = await useRefusal(kind, version, limits, missing, read);
    if (code !== null) return { ok: false, code, detail: { version: version.key } };
  }
  return null;
}

type ToConfirm = { codes: string[]; rev: number; amounts: Record<string, Json> };

/**
 * What a staff member confirms: the codes without a value, the draft's `rev`, the amounts by version.
 * Throws when the kind does not say them: nobody could see what he confirms.
 */
async function toConfirm(
  kind: TestKind,
  { versions, rev }: GateTest,
  codes: string[],
  read: Reader,
): Promise<ToConfirm> {
  const amounts: ToConfirm['amounts'] = {};
  for (const { key, ref, content } of versions) {
    // `defineTestKind` takes no kind that confirms and has no `amounts`.
    const { lowMinor, highMinor, currency } = (await kind.amounts?.(read, { ref, content })) ?? {};
    const isSaid = Number.isSafeInteger(lowMinor) && Number.isSafeInteger(highMinor) && currency;
    if (!isSaid) throw new Error(`the kind ${kind.key} does not say the amounts of version ${key}`);
    amounts[key] = { lowMinor, highMinor, currency } as Json;
  }
  return { codes, rev, amounts };
}

/** Whether no other amounts than these were sent. Whoever needs them to be there asks that first. */
export const isAsShown = (sent: Confirm, { amounts }: ToConfirm): boolean =>
  sent.amounts === undefined || canonicalJson(sent.amounts) === canonicalJson(amounts);

/** Whether exactly these codes were confirmed, in any order. */
export function areConfirmed(sent: Confirm, { codes }: ToConfirm): boolean {
  const set = new Set(sent.codes);
  return set.size === codes.length && codes.every((code) => set.has(code));
}

/**
 * What `limits_missing` would show staff of this draft now, also when no code is missing. A kind that
 * confirms nothing has no codes and no amounts, and is asked nothing: `run` may be left out for it.
 */
export async function whatToConfirm(test: GateTest, run?: GateRun): Promise<ToConfirm> {
  const kind = testKind(test.kind);
  if (!kind?.confirmsMissing) return { codes: [], rev: test.rev, amounts: {} };
  if (!run) throw new Error(`what to confirm of the kind ${kind.key} is read with a run`);
  const { limits } = await run.policy('share');
  return toConfirm(kind, test, await missingOf(kind, limits, run.read), run.read);
}

/**
 * May this draft start? The home asked `startQuestion` before and holds the locks of the subject and
 * of the row, so what is in use stays as it is until the transaction ends.
 */
export async function startGate(test: GateTest, run: GateRun): Promise<GateAnswer> {
  const kind = testKind(test.kind);
  const unfit = kindRefusal(kind);
  if (!kind || unfit) return unfit as Refused;
  if (await run.off()) return { ok: false, code: 'switched_off' };
  if (!(await isInUse(kind, test, run.read))) return { ok: false, code: 'changed_since' };

  const ofAi = isOfAi(test, run.by);
  const { limits } = await run.policy(ofAi ? 'update' : 'share');
  const codes = await missingOf(kind, limits, run.read);
  const refused = await versionRefusal(kind, test, limits, codes, run.read);
  if (refused) return refused;
  if (ofAi) {
    const tooMuch =
      shareRefusal(limits, test.stages.at(-1)?.shares ?? {}) ??
      engineRefusal(limits, 'test.start', { openTests: (await run.openTestsOfAi()) + 1 });
    if (tooMuch) return tooMuch;
  }

  const passed = { ok: true, limitsRev: limits.rev, waived: codes } as const;
  if (!kind.confirmsMissing) return passed;
  const { by } = run;
  // Nobody but staff confirms, so what anybody else sent is not looked at.
  const sent = by.origin === 'staff' ? run.confirm : undefined;
  if (codes.length === 0 && sent?.amounts === undefined) return passed;
  const detail = await toConfirm(kind, test, codes, run.read);
  const isSeen = sent !== undefined && isAsShown(sent, detail);
  // The versions were just held to every value, so codes that were confirmed before stop nothing.
  if (codes.length === 0) return isSeen ? passed : { ok: false, code: 'changed_since', detail };
  if (by.origin === 'staff' && isSeen && areConfirmed(sent, detail)) {
    return { ...passed, confirmedBy: by.staffId };
  }
  return { ok: false, code: 'limits_missing', detail };
}

/**
 * May the open test get these shares? The home asked `sharesQuestion` before. The stage of a winner
 * that was put into use does not come here: only the engine makes it.
 */
export async function stageGate(
  test: GateTest,
  shares: Shares,
  by: By,
  run: GateRun,
): Promise<GateAnswer> {
  const unfit = kindRefusal(testKind(test.kind));
  if (unfit) return unfit;
  if (!isOfAi(test, by)) return { ok: true };
  const { limits } = await run.policy('share');
  return shareRefusal(limits, shares) ?? { ok: true };
}

/**
 * What a start ends with that failed with `error` before the gate. A `changed_since` of a kind that
 * confirms gets what staff have to confirm of the draft as it is now.
 */
export async function withConfirmation(
  error: unknown,
  test: GateTest,
  run: GateRun,
): Promise<unknown> {
  const isOld = error instanceof ExperimentError && error.code === 'changed_since';
  if (!isOld || !testKind(test.kind)?.confirmsMissing) return error;
  return new ExperimentError('changed_since', { detail: await whatToConfirm(test, run) });
}

// The one way an automation runs through its versions (track TSI1, docs/design/part-44.md sections
// 5.2, 5.6 and 5.8): `withVersion` picks the version for a case unit, hands out the check before
// every act, and sees to it that what the run did is recorded. When this part is slow, broken or
// unreadable the automation runs all the same: with the last version in use this process knows,
// else with the text it was built with.
import {
  type Act,
  type ActAnswer,
  type AutomationDef,
  type AutomationState,
  type Choice,
  choose,
  mayAct,
} from '@erp/automations';
import { type Change, commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { hostingRefusal } from '../middleware/hosting.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import type { PickedVersion, UnitOutcome } from './contract.ts';
import { contentSha256 } from './hash.ts';
import {
  automationHooks,
  logFault,
  readContents,
  readState,
  rememberedState,
  timeLimit,
} from './memory.ts';
import { NO_TRIAL, orLogged, type UnitCounts, type UnitTarget, writeUnit } from './note.ts';
import { automationByKey } from './registry.ts';
import { putTotals } from './totals.ts';

export { automationHooks, resetAutomationMemoryForTests } from './memory.ts';

/** The state and the contents it lacks have this long together. */
const READ_MS = 1_000;
/** The longest a run waits for its record after its own work is done; the writing goes on. */
const SETTLE_MS = 4_000;
/** How often the record is written before it is given up; another run may hold the row. */
const STORE_TRIES = 3;
const TRIALS_FEATURE = 'automations.trials';

/** `code` when the automation `key` names it in its `failureCodes`, else 'error'. */
const failureCode = (key: string, code: string): string =>
  automationByKey(key)?.def.failureCodes?.includes(code) ? code : 'error';

/**
 * Thrown by an automation that wrote nothing because this version failed (`code`): `withVersion`
 * records the failed unit in a transaction of its own and throws it on. The code goes into the
 * audit entry and the message, so it is one of the `failureCodes` of the automation `key`; anything
 * else may be a value of the tenant and becomes 'error'.
 */
export class VersionFailure extends Error {
  readonly code: string;
  constructor(key: string, code: string) {
    const safe = failureCode(key, code);
    super(`the version failed: ${safe}`);
    this.name = 'VersionFailure';
    this.code = safe;
  }
}

const cutOff = (key: string) => new Error(`${key}: run cut off`);

let sharedRuntime: RuntimeReader | undefined;

/** Whether the tenant takes part in the open trial; asked only when there is one. */
export async function takesPart(state: AutomationState | null, tenantId: string): Promise<boolean> {
  if (!state?.trial) return false;
  try {
    sharedRuntime ??= runtimeReader();
    const runtime = await (automationHooks.runtime ?? sharedRuntime).get(tenantId);
    return runtime?.features.includes(TRIALS_FEATURE) ?? false;
  } catch {
    return false;
  }
}

/** The version for one run; `known`: the state was read, so what the run does may be recorded. */
async function pick(
  def: AutomationDef,
  tenantId: string,
  signal: AbortSignal,
): Promise<{ choice: Choice; known: boolean }> {
  const { key } = def;
  const limit = timeLimit(READ_MS, signal);
  let state: AutomationState | null = null;
  let known = false;
  let takes = false;
  try {
    state = await limit.race(readState(key, tenantId));
    known = true;
    // With the switch `base` no content is used.
    if (state && !state.base) state = await readContents(def, tenantId, state, limit);
    takes = await limit.race(takesPart(state, tenantId)).catch(() => false);
  } catch (error) {
    if (!signal.aborted) logFault('state_unreadable', { key, tenantId }, error);
  } finally {
    limit.end();
  }
  if (signal.aborted) throw cutOff(key);
  const choice = choose(def, state, {
    takesPart: takes,
    limitsRev: 0,
    baseSha256: contentSha256(def.base),
    arm: null,
    remembered: known ? null : rememberedState(key, tenantId),
  });
  return { choice, known };
}

const tokensOf = (outcome: UnitOutcome | null): number => {
  const tokens = outcome?.tokens;
  return Number.isSafeInteger(tokens) && (tokens as number) > 0 ? (tokens as number) : 0;
};

/** What one run did with its version, and what of it is stored. */
class UnitRun {
  readonly #id = newId();
  readonly #tenantId: string;
  readonly #target: UnitTarget;
  readonly #counted: boolean;
  #touches = 0;
  #mosts = 0;
  /** A missing fact or an unknown act. */
  #failed = false;
  /** Of the last touch, else of the last other refusal that is counted. */
  #code = '';
  #outcome: UnitOutcome | null = null;
  /** What the last `noteRun` that could write has written; its transaction may be undone since. */
  #noted: { counts: UnitCounts; day: string } | null = null;

  constructor(tenantId: string, target: UnitTarget, counted: boolean) {
    this.#tenantId = tenantId;
    this.#target = target;
    this.#counted = counted;
  }

  refused(answer: Exclude<ActAnswer, { ok: true }>): void {
    // The slip of an answer: the automation says whether the unit failed.
    if (answer.kind === 'output') return;
    if (answer.kind === 'never' || this.#touches === 0) this.#code = answer.code;
    if (answer.kind === 'never') this.#touches += 1;
    else if (answer.kind === 'most') this.#mosts += 1;
    else this.#failed = true;
  }

  #counts(failure: VersionFailure | null): UnitCounts {
    const outcome = this.#outcome;
    const touches = this.#touches;
    // A quiet run counts as a run and keeps its touches, nothing else (P10).
    if (failure === null && outcome !== null && 'quiet' in outcome) {
      return { failures: 0, touches, mosts: 0, tokens: 0 };
    }
    const failed =
      failure !== null || this.#failed || (outcome !== null && 'ok' in outcome && !outcome.ok);
    return { failures: failed ? 1 : 0, touches, mosts: this.#mosts, tokens: tokensOf(outcome) };
  }

  async note(tx: Parameters<PickedVersion['noteRun']>[0], outcome: UnitOutcome): Promise<void> {
    this.#outcome = outcome;
    const counts = this.#counts(null);
    const run = { id: this.#id, counted: this.#counted };
    const day = await orLogged(tx, this.#target.key, writeUnit(tx, this.#target, run, counts));
    if (day !== null) this.#noted = { counts, day };
  }

  /**
   * After the run: stores what is not stored yet, then sends the totals. `thrown` is the error the
   * run ended with. It never throws, and is waited for at most `SETTLE_MS`.
   */
  async settle(thrown: { error: unknown } | null): Promise<void> {
    const at = { key: this.#target.key, tenantId: this.#tenantId };
    const limit = timeLimit(SETTLE_MS);
    const work = this.#store(thrown).catch((error) => logFault('unit_not_stored', at, error));
    try {
      await limit.race(work);
    } catch (error) {
      logFault('unit_late', at, error);
    } finally {
      limit.end();
    }
  }

  async #store(thrown: { error: unknown } | null): Promise<void> {
    const db = getTenantDb(this.#tenantId);
    const { key, number } = this.#target;
    const failure = thrown?.error instanceof VersionFailure ? thrown.error : null;
    if (failure === null && this.#touches === 0 && this.#mosts === 0 && !this.#failed) {
      // Any other error is no fault of the version (P9), and nothing is written.
      if (thrown === null && this.#noted) await putTotals(db, key, this.#noted.day);
      return;
    }
    const counts = this.#counts(failure);
    if (this.#noted && (await this.#isLast().catch(() => false))) {
      // The row holds this run: only what came after `noteRun` is missing.
      const { counts: stored } = this.#noted;
      counts.failures = Math.max(0, counts.failures - stored.failures);
      counts.touches = Math.max(0, counts.touches - stored.touches);
      counts.mosts = Math.max(0, counts.mosts - stored.mosts);
      counts.tokens = 0;
    }
    const { failures, touches, mosts } = counts;
    if (failures === 0 && touches === 0 && mosts === 0) {
      if (this.#noted) await putTotals(db, key, this.#noted.day);
      return;
    }
    // Checked here too: the field of an error can be set after it was made.
    const code = failure === null ? this.#code : failureCode(key, failure.code);
    const change: Change<string> = {
      actor: { userId: null, staffId: null, requestId: `automation:${this.#id}` },
      action: 'automations.unit.failed',
      object: { kind: 'automation', id: key },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => writeUnit(tx, this.#target, { id: this.#id, counted: this.#counted }, counts),
      audit: () => ({ number, code, touches, mosts }),
      events: () => [{ topic: 'automations.unit.failed', payload: { key, number } }],
    };
    let tries = STORE_TRIES;
    let day: string | undefined;
    while (day === undefined) {
      tries -= 1;
      try {
        day = await commitChange(db, change);
      } catch (error) {
        // A move is not over in a moment, and nobody may wait for it here. The log line has its code.
        if (tries === 0 || hostingRefusal(error)) throw error;
      }
    }
    await putTotals(db, key, day);
  }

  /**
   * Whether this run wrote the row last, so its transaction was committed. In doubt no: a touch
   * counted twice does no harm, a lost one does (P20).
   */
  async #isLast(): Promise<boolean> {
    const { key, unit, number, trialId } = this.#target;
    const rows = await getTenantDb(this.#tenantId).read((tx) =>
      tx.query(
        `select 1 from tenant.automation_units
          where tenant_id = $1::uuid and key = $2 and unit = $3 and number = $4::int
            and trial_id = $5::uuid and last_run = $6::uuid`,
        [tx.tenantId, key, unit, number, trialId, this.#id],
      ),
    );
    return rows.length > 0;
  }
}

/**
 * Runs `run` with the version of the automation `key` for this case unit. An error of the run is
 * thrown on; a failure of this part never reaches it. The automation must be registered, and no
 * tenant transaction may be open.
 */
export async function withVersion<T>(
  input: { tenantId: string; key: string; unit: string; signal: AbortSignal },
  run: (v: PickedVersion) => Promise<T>,
): Promise<T> {
  const { tenantId, key, unit, signal } = input;
  const def = automationByKey(key)?.def;
  if (def === undefined) throw new Error(`withVersion "${key}": the automation is not registered`);
  if (signal.aborted) throw cutOff(key);
  const { choice, known } = await pick(def, tenantId, signal);
  const { number, content, counted } = choice;
  const target: UnitTarget = { key, unit, number, trialId: NO_TRIAL, arm: null, stage: 0 };
  // Nothing is recorded for the base of this process, nor when the state could not be read.
  const record = known && number > 0 ? new UnitRun(tenantId, target, counted) : null;
  const version: PickedVersion = {
    number,
    content,
    label: `${key}@${number}`,
    async mayAct(act: Act): Promise<ActAnswer> {
      const answer = mayAct(def, { rev: 0, values: {}, complete: false }, act);
      if (!answer.ok) record?.refused(answer);
      return answer;
    },
    async noteRun(tx, outcome) {
      if (tx.tenantId.toLowerCase() !== tenantId.toLowerCase()) {
        throw new TypeError(`noteRun "${key}": the transaction is of another tenant`);
      }
      await record?.note(tx, outcome);
    },
  };
  let result: T;
  try {
    result = await run(version);
  } catch (error) {
    await record?.settle({ error });
    throw error;
  }
  await record?.settle(null);
  return result;
}

// What the steps of a move share (move.ts, window.ts, switch.ts): the answer of a unit of work, how a
// step puts itself off, and what an error means. The types of the move itself are in move.ts.
import { setTimeout as delay } from 'node:timers/promises';
import type { MoveState } from '../contract.ts';
import { callHooks } from './hooks.ts';
import type { Move, MoveDeps, MoveRefusal, MoveStep } from './move.ts';
import { movePreflight } from './preflight.ts';
import { saveError } from './rows.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** When a turn that met a cause which may go away is worth another try. */
export const RETRY = MINUTE;

/** What a unit of work leaves to do, and from when on; `again`: this run may do it. */
export interface Turn {
  next: MoveStep | null;
  at?: number;
  again: boolean;
  refusals?: readonly MoveRefusal[];
}

export const go = (next: MoveStep, at?: number): Turn => ({ next, at, again: true });

const STEPS: Partial<Record<MoveState, MoveStep>> = {
  scheduled: 'start',
  copying: 'copy',
  ready: 'round',
  switched: 'finish',
};

/** The state stays and `error` says why; a later run or turn tries again. */
export async function later(
  move: Move,
  error: string,
  refusals: readonly MoveRefusal[] = [],
  { next = STEPS[move.row.state] ?? 'window', ms = RETRY }: { next?: MoveStep; ms?: number } = {},
): Promise<Turn> {
  await saveError(move.platform, move.id, error);
  move.log('db.move_waits', { error });
  return { next, at: move.now() + ms, again: false, refusals };
}

export const codesOf = (refusals: readonly MoveRefusal[]): string =>
  refusals.map((r) => r.code).join(', ');

/** The checks of the engine, then, when it refuses nothing, those of the hooks. */
export async function refusalsOf(
  move: Move,
  { resuming, replayed }: { resuming: boolean; replayed?: boolean },
): Promise<MoveRefusal[]> {
  const { platform, row, deps } = move;
  const { source, target } = await move.sides();
  const own = await movePreflight({
    platform,
    source,
    target,
    move: row,
    resuming,
    replayed,
    asleep: deps.databaseAsleep,
  });
  if (own.length > 0) return own;
  const refused = await callHooks(move, 'preflight');
  return refused ? [refused] : [];
}

/** Waits `ms`, or until the signal of the run. */
export async function pause({ sleep, signal }: MoveDeps, ms: number): Promise<void> {
  if (sleep) await sleep(ms);
  // An abort ends the wait; the caller looks at the signal.
  else await delay(ms, undefined, { signal }).catch(() => {});
}

export const codeOf = (error: unknown): string | undefined => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^\w{1,60}$/.test(code) ? code : undefined;
};

/** The connection is gone, or could not be opened; a new one may work. */
export const isLost = (error: unknown): boolean =>
  /^(08\w{3}|53300|57P0[123]|CONNECT\w*|ECONN\w+|EPIPE|ETIMEDOUT|EHOST\w+|ENET\w+|ENOTFOUND|EAI_AGAIN)$/.test(
    codeOf(error) ?? '',
  );

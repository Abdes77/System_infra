// The points of a tenant move where another part adds work of its own (docs/design/part-30.md 10.1,
// "Moves across regions"). The runner calls the hooks one after the other: `preflight` after every
// check of its own, `beforeSwitch` when both sides are equal and the tenant is still read-only,
// `afterSwitch` when it is served from the target. A throw of the first two refuses the move or
// gives up its window; one of the last is kept in `stats.hooks` and the hook is called again by the
// next run, never undone. A run can stop anywhere, so every hook may be called more than once.
import type { DatabaseEntry } from '../contract.ts';
import type { Move, MoveRefusal } from './move.ts';

/** The move a hook is called for. */
export interface HookedMove {
  id: string;
  tenantId: string;
  from: DatabaseEntry;
  to: DatabaseEntry;
}

export interface MoveHookContext {
  /** One line with the ids of the move; `detail` holds names, codes and counts only. */
  log: (event: string, detail?: object) => void;
  /** Aborted when the run is stopped, or has lost its hold of the move. */
  signal: AbortSignal;
}

type HookCall = (move: HookedMove, ctx: MoveHookContext) => Promise<void> | void;

export interface MoveHook {
  name: string;
  /** The hook takes care of what a move to another region leaves behind. */
  crossRegion?: boolean;
  preflight?: HookCall;
  beforeSwitch?: HookCall;
  afterSwitch?: HookCall;
}

export type HookPoint = 'preflight' | 'beforeSwitch' | 'afterSwitch';

/** The hooks of every move, in the order they are called. */
export const moveHooks = (): readonly MoveHook[] => [];

/** The code a hook gave its error, else `hook_failed`. */
const codeOfHook = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[a-z_]+$/.test(code) ? code : 'hook_failed';
};

async function hookedMove({ platform, row }: Move): Promise<HookedMove> {
  const { id, tenantId, fromDatabaseId, toDatabaseId } = row;
  const found = await platform.query<Record<keyof DatabaseEntry, unknown>>(
    `select id, kind, host, region, state, accepts_new as "acceptsNew", touched_at as "touchedAt"
       from platform.databases where id in ($1, $2)`,
    [fromDatabaseId, toDatabaseId],
  );
  const entry = (databaseId: string): DatabaseEntry => {
    const one = found.find((database) => database.id === databaseId);
    if (!one) throw new Error(`the database "${databaseId}" is not registered`);
    return one as unknown as DatabaseEntry;
  };
  return { id, tenantId, from: entry(fromDatabaseId), to: entry(toDatabaseId) };
}

/**
 * Calls one point of the hooks (those that have it, or the ones named in `only`), one after the
 * other, and answers the first that threw. A stop of the run is thrown on: it is no refusal.
 */
export async function callHooks(
  move: Move,
  point: HookPoint,
  only?: string,
): Promise<MoveRefusal | null> {
  const hooks = move.hooks.filter((hook) => hook[point] && (only ?? hook.name) === hook.name);
  if (hooks.length === 0) return null;
  const hooked = await hookedMove(move);
  for (const hook of hooks) {
    const log: MoveHookContext['log'] = (event, detail) =>
      move.log(event, { hook: hook.name, ...detail });
    try {
      await hook[point]?.(hooked, { log, signal: move.signal });
    } catch (error) {
      if (move.signal.aborted) throw move.signal.reason;
      const code = codeOfHook(error);
      return { code, message: `the hook "${hook.name}" refused (${point})`, detail: [hook.name] };
    }
  }
  return null;
}

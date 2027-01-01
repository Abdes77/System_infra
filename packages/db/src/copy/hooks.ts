// The points of a tenant move where another part adds work of its own (docs/design/part-30.md 10.1,
// "Moves across regions"). The runner calls the hooks one after the other: `preflight` after every
// check of its own, `beforeSwitch` when both sides are equal and the tenant is still read-only,
// `afterSwitch` when it is served from the target. A throw of the first two refuses the move or
// gives up its window; one of the last is kept in `stats.hooks` and the hook is called again by the
// next run, never undone. A run can stop anywhere, so every hook may be called more than once.
//
// Another part adds its work with `registerMoveHook`; before those stands the region rule (2.21,
// "Cross-region"), which keeps a tenant in the regions its deployment serves, and one with stored files
// in its region.
import type { DatabaseEntry } from '../contract.ts';
import { crossRegionRefusal, filesDecideMove, tenantHasFiles } from '../move-rules.ts';
import type { Move, MoveRefusal } from './move.ts';
import { readTenant } from './session.ts';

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
  /**
   * The hook takes care of what a move to another region leaves behind: the stored files and, where
   * another deployment serves that region, the workspace itself.
   */
  crossRegion?: boolean;
  preflight?: HookCall;
  /** Called again in the same window when a switch that was cut off is compared again. */
  beforeSwitch?: HookCall;
  afterSwitch?: HookCall;
}

export type HookPoint = 'preflight' | 'beforeSwitch' | 'afterSwitch';

/** What the region rule needs besides the context of every hook: a look at the move's source. */
interface RegionContext extends MoveHookContext {
  refusal(from: string, to: string): Promise<{ code: string; message: string } | null>;
}

/** Looked at again in the window, because a file may come during the copy. */
const keepRegion: HookCall = async ({ from, to }, ctx) => {
  const refused = await (ctx as RegionContext).refusal(from.region, to.region);
  if (refused) throw Object.assign(new Error(refused.message), { code: refused.code });
};

const REGION_RULE: MoveHook = { name: 'region', preflight: keepRegion, beforeSwitch: keepRegion };

const registered: MoveHook[] = [];

/**
 * Adds a hook to every move that starts its run from now on; the answer removes it again. A second
 * hook of the same name is a `TypeError`.
 */
export function registerMoveHook(hook: MoveHook): () => void {
  if ([REGION_RULE, ...registered].some(({ name }) => name === hook.name)) {
    throw new TypeError(`there is a move hook "${hook.name}" already`);
  }
  registered.push(hook);
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    registered.splice(registered.indexOf(hook), 1);
  };
}

/** The hooks of a run that was given these: the region rule is asked first whatever they are. */
export const hooksOf = (given: readonly MoveHook[]): readonly MoveHook[] => [
  REGION_RULE,
  ...given.filter((hook) => hook !== REGION_RULE),
];

/** The hooks of every move, in the order they are called. */
export const moveHooks = (): readonly MoveHook[] => hooksOf(registered);

/** The source is opened only where the tenant's files decide. */
const regionContext = (move: Move, ctx: MoveHookContext): RegionContext => ({
  ...ctx,
  async refusal(from, to) {
    const handled = move.hooks.some((hook) => hook.crossRegion === true);
    const { tenantId } = move.row;
    const hasFiles =
      !handled &&
      filesDecideMove(from, to) &&
      (await move.onSource((lane) => readTenant(lane, tenantId, tenantHasFiles)));
    return crossRegionRefusal({ from, to, hasFiles, handled });
  },
});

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
    const ctx: MoveHookContext = { log, signal: move.signal };
    try {
      await hook[point]?.(hooked, hook === REGION_RULE ? regionContext(move, ctx) : ctx);
    } catch (error) {
      if (move.signal.aborted) throw move.signal.reason;
      const code = codeOfHook(error);
      return { code, message: `the hook "${hook.name}" refused (${point})`, detail: [hook.name] };
    }
  }
  return null;
}

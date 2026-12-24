// What reacts to a saved record (docs/design/part-46.md D4): a workflow that starts on it, a sweep
// that reads it. The assistant saves without asking only when nothing does (`decide`, `reacts`),
// because what follows of the save, a mail or a cancelled booking, would be seen by nobody.
//
// Whatever acts on saved records registers itself here, at module level in the file that reads
// them, and `./index.ts` imports that file, so the registry is full in every process that asks. The
// check `assistant-actions` finds a reader of record events that does not; a job that polls saved
// records it cannot see (docs/HOWTO.md, "Tell the assistant that something reacts to a save").
// This file imports types only: the registering files are part of the server the assistant loads.
import type { TenantContext } from '../middleware/context.ts';

/** The save of a record, by what it made: a record or a new version. */
export type SaveEvent = 'created' | 'updated';
/** Whether something of the tenant of `ctx` reacts to that event of a record of the type. */
export type RecordReaction = (
  ctx: TenantContext,
  typeId: string,
  event: SaveEvent,
) => Promise<boolean>;

/** A registry of its own; the server has one, below (tests make others). */
export function reactionRegistry() {
  const entries = new Map<string, RecordReaction>();
  return {
    register(name: string, reacts: RecordReaction): void {
      const known = entries.get(name);
      if (known !== undefined && known !== reacts) {
        throw new Error(`record reaction "${name}" is already registered with another function`);
      }
      entries.set(name, reacts);
    },
    async reactsTo(ctx: TenantContext, typeId: string, event: SaveEvent): Promise<boolean> {
      // Nobody registered: the files that do were not loaded, so nothing is known.
      if (entries.size === 0) return true;
      for (const reacts of entries.values()) {
        try {
          if ((await reacts(ctx, typeId, event)) !== false) return true;
        } catch {
          return true;
        }
      }
      return false;
    },
    names: (): string[] => [...entries.keys()].sort(),
  };
}

const registry = reactionRegistry();

/**
 * Names something that acts on saved records. The same name with the same function again changes
 * nothing; with another function it throws.
 */
export const registerRecordReaction = registry.register;
/**
 * Whether anything reacts when a record of the type is created or updated. An entry that fails
 * counts as yes, and so does an empty registry.
 */
export const reactsTo = registry.reactsTo;
/** The names registered in this process, sorted. */
export const reactionNames = registry.names;

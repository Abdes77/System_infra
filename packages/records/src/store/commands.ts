// Repeat-safe writes (docs/contracts/records.md §6.14; design part 03, D6). A `create`, `update`
// or `remove` that carries a `commandId` claims it first thing in `authorize`, in the write's own
// transaction (`claimCommand` of `@erp/db`). A new id: the write goes on and `completeCommand`
// stores the identifiers of what it wrote at the end of `apply`, so the claim commits with the
// write or rolls back with it. The id seen before from the same user for the same action and
// object: the write stops (nothing is written) and the caller gets what the first call would
// answer now, read through the caller's rules. Any other use of the id: `key_reused`.
import {
  type Change,
  type CommandObject,
  type CommandResult,
  claimCommand,
  commitChange,
  completeCommand,
  type Json,
  ValidationError,
} from '@erp/db';
import type { StoreContext } from './get.ts';
import { UUID } from './get.ts';

/** Thrown inside the transaction when the command was seen before; never leaves this file. */
class CommandReplay extends Error {
  constructor(readonly stored: CommandResult | null) {
    super('the command was carried out before');
    this.name = 'CommandReplay';
  }
}

/** How a write of the store is answered, run or replayed. */
export interface CommandAnswer<T, R> {
  /** What the command id is claimed for: the record, or the type for a `create`. */
  object: CommandObject;
  /** The identifiers `completeCommand` stores for what the write wrote. */
  ids(written: T): CommandResult;
  /** The answer of a write that ran. */
  done(written: T): R;
  /** The answer of a replay, from the stored identifiers (null when none were stored). */
  again(stored: CommandResult | null): Promise<R>;
}

/** The stored identifiers as written by `completeCommand`, or null. */
function storedIds(result: Json | null): CommandResult | null {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return null;
  const { typeId, id, version } = result as Record<string, unknown>;
  if (typeof typeId !== 'string' || typeof id !== 'string' || typeof version !== 'number') {
    return null;
  }
  return { typeId, id, version };
}

/**
 * Commits `change` through `commitChange`; with `input.commandId`, as a repeat-safe command
 * (records.md §6.14). A `commandId` that is not a lower-case UUID is the `ValidationError`
 * `{ path: 'commandId', code: 'invalid_format' }`, raised at the validation step, so the order of
 * refusals (§6.11) stays: not found, forbidden, invalid, conflict. `ctx.beforeWrite` runs before all
 * of it.
 */
export async function withCommand<T, R>(
  ctx: StoreContext,
  input: { commandId?: string },
  write: Change<T>,
  answer: CommandAnswer<T, R>,
): Promise<R> {
  const { beforeWrite } = ctx;
  const change: Change<T> = beforeWrite
    ? {
        ...write,
        authorize: async (tx) => {
          await beforeWrite(tx);
          await write.authorize(tx);
        },
      }
    : write;
  const commandId = input.commandId;
  if (commandId === undefined) return answer.done(await commitChange(ctx.db, change));
  const valid = typeof commandId === 'string' && UUID.test(commandId);
  // An object without an id (a record id that is empty or no string) names no record: nothing is
  // claimed for it, and the write's own `authorize` refuses it as it does without a `commandId`.
  const named = typeof answer.object.id === 'string' && answer.object.id !== '';
  const wrapped: Change<T> = {
    ...change,
    authorize: async (tx) => {
      await beforeWrite?.(tx);
      if (valid && named) {
        const claim = await claimCommand(tx, {
          commandId,
          actor: ctx.actor,
          action: change.action,
          object: answer.object,
        });
        // Stops the write: the transaction rolls back, and nothing was written yet.
        if (claim.replay) throw new CommandReplay(storedIds(claim.result));
      }
      await write.authorize(tx);
    },
    validate: async (tx) => {
      if (valid) return change.validate(tx);
      const issue = { path: 'commandId', code: 'invalid_format' };
      try {
        await change.validate(tx);
      } catch (error) {
        if (error instanceof ValidationError) throw new ValidationError([issue, ...error.issues]);
        throw error;
      }
      throw new ValidationError([issue]);
    },
    apply: async (tx) => {
      // Never reached without a claim: a write on an object without an id is refused before.
      if (!named) throw new Error('withCommand: a write without an object id cannot be claimed');
      const written = await change.apply(tx);
      await completeCommand(tx, commandId, answer.ids(written));
      return written;
    },
  };
  let written: T;
  try {
    written = await commitChange(ctx.db, wrapped);
  } catch (error) {
    if (error instanceof CommandReplay) return answer.again(error.stored);
    throw error;
  }
  return answer.done(written);
}

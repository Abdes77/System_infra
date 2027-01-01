// The owner of a record handed to another person (docs/design/part-40-settings.md P13 and 4.2).
// `setRecordOwner` is no member of `RecordStore`: whatever holds a store cannot call it. It is one
// `Change` through `withCommand`, built of the parts of `update` in `write.ts` and in its order:
// find and lock, the rule on the stored row, the owner rule, validation, the version, the `save`
// fields and rules on the row with the new owner, the write, the rule on the new row.
import {
  type Change,
  ForbiddenError,
  type Json,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import {
  ConflictError,
  type FieldValue,
  type RecordRow,
  type RecordStoreDeps,
  type Values,
} from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import { holdsOn, type WriteAccess } from './access.ts';
import { afterSave, type WriteChanges } from './after-write.ts';
import { withCommand } from './commands.ts';
import {
  changedComputed,
  checkRules,
  computedSets,
  computeStored,
  hasRules,
  hasStored,
  txTime,
} from './computed.ts';
import { type StoreContext, toRow, typeOf, UUID } from './get.ts';
import { callerVersion } from './history.ts';
import { dropSystem, refuseSystemRows } from './system-fields.ts';
import { totalsKeyPrefix } from './totals.ts';
import { asJson, expectedVersionIssues, idsOf, locked, readAgain, storedOf } from './write.ts';

export interface SetOwnerInput {
  /** The stored version; any other is a conflict, never merged. */
  expectedVersion: number;
  /** The user id of the new owner. The caller has checked that it is a member. */
  ownerId: string;
  /** Makes the hand-over repeat-safe (records.md §6.14). */
  commandId?: string;
}

interface HandedOver {
  row: RecordRow;
  /** The computed values that changed with the owner; mostly none. */
  changes: WriteChanges;
  owner: [old: string | null, next: string];
}

/**
 * Gives record `id` the owner `input.ownerId`. Only the person who made the record and still owns
 * it may: `created_by` and `owner_id` of the locked row are both the actor's user, whatever the
 * policy allows; an actor without a user is always refused. Besides, the rights of `update` hold on
 * the stored row and on the row with the new owner. The refusals and their order are those of
 * `update` (records.md §6.11); the version must be the stored one, there is no merge.
 */
export async function setRecordOwner(
  deps: RecordStoreDeps,
  typeId: string,
  id: string,
  input: SetOwnerInput,
): Promise<RecordRow> {
  // The context of `createRecordStore`: the policy with the computed fields that read a hidden
  // field hidden too (permissions.md §3.10).
  const ctx: StoreContext = {
    db: deps.db,
    schema: deps.schema,
    policy: effectivePolicy(deps.policy, deps.schema),
    actor: deps.actor,
    now: deps.now ?? (() => new Date()),
    ...(deps.actorOrgUnitId !== undefined ? { actorOrgUnitId: deps.actorOrgUnitId } : {}),
    ...(deps.beforeWrite ? { beforeWrite: deps.beforeWrite } : {}),
  };
  const type = typeOf(ctx, typeId);
  refuseSystemRows(type);
  const step = locked(ctx, type, id, 'update');
  type Stored = NonNullable<typeof step.state.raw>;

  const change: Change<HandedOver> = {
    actor: ctx.actor,
    action: 'record.owner',
    object: { kind: 'record', id },
    authorize: async (tx) => {
      await step.authorize(tx);
      // The row as it was locked, so no other write can change it before this one. No user is not
      // a user: a row the system made has no maker and no owner.
      const { created_by: maker, owner_id: owner } = step.state.raw as Stored;
      const user = ctx.actor.userId;
      if (typeof user !== 'string' || maker !== user || owner !== user) throw new ForbiddenError();
    },
    validate: async (tx) => {
      // A document that is not a draft keeps its owner, and so does a line of one; said only of the
      // stored version, for with any other the version refuses, below.
      await step.refuseFixed(tx, 'id', input.expectedVersion);
      const issues: ValidationIssue[] = expectedVersionIssues(input.expectedVersion);
      if (typeof input.ownerId !== 'string' || !UUID.test(input.ownerId)) {
        issues.push({ path: 'ownerId', code: 'invalid_id' });
      }
      if (issues.length > 0) throw new ValidationError(issues);
    },
    apply: async (tx) => {
      const before = step.state.raw as Stored;
      const cur = Number(before.version);
      // Before the values and rules are looked at, as in `update`.
      if (cur !== input.expectedVersion) throw new ConflictError(step.row(before));
      const stored: Values = before.vals ?? {};
      let computed: Record<string, FieldValue | null> = {};
      const saves = hasStored(ctx.schema, type);
      const ruled = hasRules(ctx.schema, type);
      if (saves || ruled) {
        const at = await txTime(tx);
        const next = (): RecordRow => ({
          ...toRow(type, before, { values: (v) => v }),
          ownerId: input.ownerId,
          updatedAt: at,
          updatedBy: ctx.actor.userId,
          version: cur + 1,
          values: storedOf(stored, computed),
        });
        if (saves) {
          const all = changedComputed(stored, computeStored(ctx, type, next()));
          computed = dropSystem(type, all);
        }
        if (ruled) await checkRules(ctx, tx, type, next());
      }
      const params: unknown[] = [ctx.actor.userId, input.ownerId];
      const json: Record<string, unknown> = {};
      const sets = [
        'owner_id = $2::uuid',
        'updated_at = now()',
        'updated_by = $1::uuid',
        'version = r.version + 1',
        ...computedSets(type, computed, params, json),
      ];
      if (Object.keys(json).length > 0) {
        // As `update` writes a patch: a key whose value is null is removed.
        const column = type.storage === 'json' ? 'data' : 'extra';
        params.push(JSON.stringify(json));
        sets.push(`${column} = jsonb_strip_nulls(r.${column} || $${params.length}::jsonb)`);
      }
      const raw = await step.write(tx, cur, sets, params);
      const row = step.row(raw);
      const changes: WriteChanges = {};
      for (const [field, value] of Object.entries(computed)) {
        changes[field] = [stored[field] ?? null, value];
      }
      // The history row is written without changed values too: a later `update` from an older
      // version merges only over a complete history.
      const version = {
        ...callerVersion(ctx, type, id, row.version, 'update', changes),
        commandId: input.commandId ?? null,
      };
      const { condition } = step.state.access as WriteAccess;
      await afterSave(tx, type, id, raw, changes, version, async () => {
        if (!(await holdsOn(tx, type, id, condition))) throw new ForbiddenError();
      });
      return { row, changes, owner: [before.owner_id, input.ownerId] };
    },
    audit: (w): Json => ({
      typeId: type.id,
      version: w.row.version,
      changes: asJson(w.changes),
      owner: w.owner,
    }),
    events: (w) => [
      {
        topic: 'record.updated',
        payload: { typeId: type.id, id: w.row.id, version: w.row.version },
      },
    ],
  };
  const row = await withCommand(ctx, input, change, {
    object: { kind: 'record', id },
    ids: (w) => idsOf(type, w),
    done: (w) => w.row,
    again: () => readAgain(ctx, type, id),
  });
  // As the store does after each of its writes: the next total in this process shows it at once.
  deps.totals?.memory.forget(totalsKeyPrefix(ctx.db.tenantId));
  return row;
}

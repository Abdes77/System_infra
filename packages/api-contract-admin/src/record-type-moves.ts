// The staff contract of moving a large record type to its own table (docs/design/part-33.md,
// sections 3.1 and 4.2): the group `recordTypeMoves` of `adminContract`. The handlers are
// packages/server-admin/src/procedures/record-type-moves.ts.
import { z } from 'zod';
import { adminProcedure } from './meta.ts';

/** The states of a move, the same list and order as `RECORD_TYPE_MOVE_STATES` of `@erp/db`. */
export const recordTypeMoveStateSchema = z.enum([
  'requested',
  'flagged',
  'planned',
  'created',
  'copying',
  'ready',
  'switching',
  'moved',
  'failed',
  'cancelled',
  'reverting',
  'reverted',
]);
export type RecordTypeMoveStateValue = z.infer<typeof recordTypeMoveStateSchema>;

/** One move of one record type of one tenant: ids, counts and times, never a label or a value. */
export const recordTypeMoveItemSchema = z.object({
  tenantId: z.string(),
  tenantName: z.string(),
  typeId: z.string(),
  /** The type's short key, for staff; null when it is not known. */
  typeKey: z.string().nullable(),
  state: recordTypeMoveStateSchema,
  liveCount: z.number().nullable(),
  countedAt: z.string().nullable(),
  copied: z.number(),
  total: z.number(),
  ddlPending: z.boolean(),
  /** `code` is a plain string, because later jobs add codes. */
  lastError: z
    .object({
      code: z.string(),
      recordId: z.string().optional(),
      fieldId: z.string().optional(),
    })
    .nullable(),
  windowMs: z.number().nullable(),
  movedAt: z.string().nullable(),
  cleanedAt: z.string().nullable(),
  requestedAt: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  /** The last cancel and the last retry staff asked for in this round; the job answers them later. */
  cancelRequestedAt: z.string().nullable(),
  retryRequestedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type RecordTypeMoveItem = z.infer<typeof recordTypeMoveItemSchema>;

export const recordTypeMoveSettingsSchema = z.object({
  autoSwitch: z.boolean(),
  quietFrom: z.number(),
  quietTo: z.number(),
  maxTablesPerDatabase: z.number(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
export type RecordTypeMoveSettings = z.infer<typeof recordTypeMoveSettingsSchema>;

const hour = z.number().int().min(0).max(23);

/** The bounds of the settings table; `quietFrom` equal to `quietTo` is allowed, as there. */
export const recordTypeMoveSettingsInputSchema = z.object({
  autoSwitch: z.boolean(),
  quietFrom: hour,
  quietTo: hour,
  maxTablesPerDatabase: z.number().int().min(1).max(1000),
});
export type RecordTypeMoveSettingsInput = z.infer<typeof recordTypeMoveSettingsInputSchema>;

const moveId = z.object({ tenantId: z.string(), typeId: z.string() });
const change = () =>
  adminProcedure('recordTypeMoves.manage').input(moveId).output(recordTypeMoveItemSchema);

export const recordTypeMovesContract = {
  /** The moves, last changed first; `limit` default 50. */
  list: adminProcedure('recordTypeMoves.read')
    .input(
      z.object({
        states: z.array(recordTypeMoveStateSchema).min(1).max(12).optional(),
        tenantId: z.string().optional(),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      }),
    )
    .output(z.object({ items: z.array(recordTypeMoveItemSchema), next: z.string().nullable() })),
  settings: adminProcedure('recordTypeMoves.read').output(recordTypeMoveSettingsSchema),
  settingsSet: adminProcedure('recordTypeMoves.manage')
    .input(recordTypeMoveSettingsInputSchema)
    .output(recordTypeMoveSettingsSchema),
  /**
   * Asks for the move of one record type. This and the three below: `NOT_FOUND` for a tenant that is
   * not active, `VALIDATION` (`invalid_state`) in a state that does not allow it.
   */
  prepare: change(),
  /** Confirms the switch of a type that is ready. */
  confirm: change(),
  /** Cancels a move that has not switched. */
  cancel: change(),
  /** Retries a move that failed. */
  retry: change(),
};

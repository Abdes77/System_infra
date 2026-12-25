// `admin.advertising.changes.*` (Q41.1187): the journal of one tenant, read, decided and undone.
import { adminProcedure } from '../meta.ts';
import {
  advertisingChangesDecideErrorSchema,
  advertisingChangesDecideInputSchema,
  advertisingChangesDecideOutputSchema,
  advertisingChangesGetInputSchema,
  advertisingChangesGetOutputSchema,
  advertisingChangesListInputSchema,
  advertisingChangesListOutputSchema,
  advertisingChangesUndoErrorSchema,
  advertisingChangesUndoInputSchema,
  advertisingChangesUndoOutputSchema,
} from './schemas.ts';

export const advertisingChanges = {
  /** Newest first. */
  list: adminProcedure('advertising.read')
    .input(advertisingChangesListInputSchema)
    .output(advertisingChangesListOutputSchema),
  /** One row of `list`. */
  get: adminProcedure('advertising.read')
    .input(advertisingChangesGetInputSchema)
    .output(advertisingChangesGetOutputSchema),
  decide: adminProcedure('advertising.manage')
    .input(advertisingChangesDecideInputSchema)
    .output(advertisingChangesDecideOutputSchema),
  undo: adminProcedure('advertising.manage')
    .input(advertisingChangesUndoInputSchema)
    .output(advertisingChangesUndoOutputSchema),
};
/** The codes of a `VALIDATION` that are the procedure's own. */
export const advertisingChangesErrors = {
  decide: advertisingChangesDecideErrorSchema,
  undo: advertisingChangesUndoErrorSchema,
};

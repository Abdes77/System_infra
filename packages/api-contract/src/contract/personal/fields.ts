// `personal.fields` and `personal.values`: the fields one member adds for themselves and what they
// write in them (autobuild/SPEC.md Q47.204; docs/design/part-47.md section 4). Everything here is the
// signed-in member's own: no input names a user, and an id of a colleague's field, of another
// workspace's and one that nobody has are answered in the same way. The rules of a label, an option
// and a value are the server's (`personalLabel`, `normalizePersonalValue` of `@erp/records/model`).
// Never `publicApi`: an API key is no member and has nothing of its own.
import { PERSONAL_FIELD_TYPES } from '@erp/records/model';
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { personalOptionSchema } from '../../schemas/personal.ts';
import { valuesPatchSchema, valuesSchema } from '../../schemas/records.ts';

const meta = { feature: 'personal.fields', scope: 'tenant' } as const;

/** One own field as its owner is answered it. */
export const ownFieldSchema = z.object({
  id: z.string(),
  typeId: z.string(),
  /** The owner's own words, in no language. */
  label: z.string(),
  type: z.enum(PERSONAL_FIELD_TYPES),
  options: z.array(personalOptionSchema),
  /** The place among the owner's fields of the type, from 0. */
  position: z.number(),
  /**
   * Whether the owner can read the type now. False for a type that is gone or was taken from them:
   * nothing more is said of it, the field counts for the limits and can be removed.
   */
  usable: z.boolean(),
  /** When it was taken away (UTC); null for a field in use. */
  removedAt: z.string().nullable(),
});
export type OwnFieldOutput = z.output<typeof ownFieldSchema>;

const oneField = z.object({ field: ownFieldSchema });
const done = z.object({ ok: z.literal(true) });
const byId = z.object({ id: z.string() });

export const ownFieldProcedures = {
  /**
   * The caller's fields in use, of one type or of all, by type and place; with `removed` those taken
   * away instead, which can be taken back for 30 days.
   */
  list: procedure({ ...meta, effect: 'read' })
    .input(z.object({ typeId: z.string().optional(), removed: z.boolean().optional() }))
    .output(z.object({ fields: z.array(ownFieldSchema) })),

  /**
   * Adds a field to a type the caller can read, the last of the type. A `commandId` seen before from
   * the caller answers the field it made and writes nothing.
   */
  create: procedure({ ...meta, effect: 'change' })
    .input(
      z.object({
        typeId: z.string(),
        label: z.string(),
        type: z.enum(PERSONAL_FIELD_TYPES),
        /** For `choice` and `multiChoice` only, and needed there. */
        options: z.array(z.object({ label: z.string() })).optional(),
        commandId: z.string().uuid(),
      }),
    )
    .output(oneField),

  /**
   * Changes the label, the options or the place of a field in use; its type never changes. `options`
   * is the whole list: an option keeps its id, one without an id is new, and one that is left out is
   * taken away, so the values that name it are no longer shown.
   */
  update: procedure({ ...meta, effect: 'change' })
    .input(
      z.object({
        id: z.string(),
        label: z.string().optional(),
        options: z.array(z.object({ id: z.string().optional(), label: z.string() })).optional(),
        /** 0 is the first of the type; a place past the end is the last. */
        position: z.number().optional(),
      }),
    )
    .output(oneField),

  /** Takes a field away; it and its values are kept, unshown, for 30 days. */
  remove: procedure({ ...meta, effect: 'change' })
    .input(byId)
    .output(done),

  /** Takes a field back that was removed less than 30 days ago, as the last of its type. */
  restore: procedure({ ...meta, effect: 'change' })
    .input(byId)
    .output(oneField),
};

export const ownValueProcedures = {
  /**
   * The caller's own values on at most 200 records of a type, by record and by field. Only records
   * that have one are named: one without, one out of reach and one that never was look the same.
   */
  get: procedure({ ...meta, effect: 'read' })
    .input(z.object({ typeId: z.string(), recordIds: z.array(z.string()) }))
    .output(z.object({ values: z.record(z.string(), valuesSchema) })),

  /**
   * Writes 1 to 100 own values on a record the caller can read, by the id of the field; null removes
   * one, and those not named stay. `NOT_FOUND` for every record out of reach.
   */
  set: procedure({ ...meta, effect: 'change' })
    .input(z.object({ typeId: z.string(), recordId: z.string(), values: valuesPatchSchema }))
    .output(done),
};

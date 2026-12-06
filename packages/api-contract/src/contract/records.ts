// `records`: the record store of records.md §6 over the API; each procedure is one store method.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import {
  listQuerySchema,
  listResultSchema,
  recordRowSchema,
  totalsQuerySchema,
  totalsResultSchema,
  valuesPatchSchema,
} from '../schemas/records.ts';

const tenant = { feature: 'core', scope: 'tenant' } as const;

export const records = {
  list: procedure(tenant).input(listQuerySchema).output(listResultSchema),
  /** `null` when no readable record of the type has the id. */
  get: procedure(tenant)
    .input(z.object({ typeId: z.string(), id: z.string() }))
    .output(recordRowSchema.nullable()),
  totals: procedure(tenant).input(totalsQuerySchema).output(totalsResultSchema),
  /** Record id to label, for the ids of existing records. */
  labels: procedure(tenant)
    .input(z.object({ typeId: z.string(), ids: z.array(z.string()) }))
    .output(z.record(z.string(), z.string())),
  create: procedure(tenant)
    .input(z.object({ typeId: z.string(), id: z.string().optional(), values: valuesPatchSchema }))
    .output(recordRowSchema),
  update: procedure(tenant)
    .input(
      z.object({
        typeId: z.string(),
        id: z.string(),
        expectedVersion: z.number().int(),
        values: valuesPatchSchema,
      }),
    )
    .output(recordRowSchema),
  /** Soft delete. */
  remove: procedure(tenant)
    .input(z.object({ typeId: z.string(), id: z.string(), expectedVersion: z.number().int() }))
    .output(z.object({ id: z.string() })),
};

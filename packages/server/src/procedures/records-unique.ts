// `records.uniqueStatus` and `records.uniqueRecheck` (step T03S09; docs/design/part-03.md D10 and
// 4.4): a builder sees whether the `unique` mark of a field is enforced and asks for the check
// again. Both need the grant `customize` (checked by the request path from the procedure's meta).
// The status reads only the state rows of the caller's tenant; its `sample` holds record ids and
// is cut, through the record store, to the records the caller may read, so it never names a
// record the caller cannot open and never carries a value. The recheck writes through
// `commitChange`: the state row is reset and the build job queued in one transaction.
import { type Change, commitChange, ValidationError } from '@erp/db';
import { jobEvent } from '@erp/jobs';
import {
  type FieldDef,
  NotFoundError,
  type RecordTypeDef,
  UNIQUE_BUILD_JOB,
  UNIQUE_SAMPLE_MAX,
  wantsKeys,
} from '@erp/records';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

type Stored = { field_id: string; state: string; duplicates: number; sample: unknown };

export const uniqueProcedures = {
  uniqueStatus: impl.records.uniqueStatus.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, schema, store } = tenantContext(context);
      const type = schema.types.find((t) => t.id === input.typeId);
      if (!type) throw new NotFoundError('unknown record type');
      const fields = type.fields.filter(wantsKeys);
      if (fields.length === 0) return { fields: [] };
      const rows = await db.read((tx) =>
        tx.query<Stored>(
          `select field_id::text as field_id, state, duplicates, sample
           from tenant.record_unique_fields
           where tenant_id = $1::uuid and type_id = $2::uuid`,
          [tx.tenantId, type.id],
        ),
      );
      const byField = new Map(rows.map((r) => [r.field_id, r]));
      const out = [];
      for (const field of fields) {
        const row = byField.get(field.id);
        if (!row) {
          out.push({ fieldId: field.id, state: 'none' as const, duplicates: 0, sample: [] });
          continue;
        }
        const ids = (Array.isArray(row.sample) ? row.sample : [])
          .filter((id): id is string => typeof id === 'string')
          .slice(0, UNIQUE_SAMPLE_MAX);
        // Only records the caller may read: the store checks the ids and the read rule.
        const readable = ids.length > 0 ? await store.getMany(type.id, ids) : [];
        out.push({
          fieldId: field.id,
          state: row.state as 'building' | 'active' | 'failed',
          duplicates: Number(row.duplicates),
          sample: readable.map((r) => r.id),
        });
      }
      return { fields: out };
    }),
  ),
  uniqueRecheck: impl.records.uniqueRecheck.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, schema, actor } = tenantContext(context);
      let found: { type: RecordTypeDef; field: FieldDef } | undefined;
      for (const type of schema.types) {
        const field = type.fields.find((f) => f.id === input.fieldId);
        if (field && wantsKeys(field)) found = { type, field };
      }
      if (!found) throw new ValidationError([{ path: 'fieldId', code: 'not_unique_field' }]);
      const { type, field } = found;
      const change: Change<null> = {
        actor,
        action: 'records.unique.recheck',
        object: { kind: 'field', id: field.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          // The row is locked by the upsert, so a build page that runs now finishes first.
          await tx.query(
            `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state)
             values ($1::uuid, $2::uuid, $3::uuid, 'building')
             on conflict (tenant_id, field_id) do update
               set state = 'building', type_id = excluded.type_id, duplicates = 0,
                   sample = '[]'::jsonb, cursor = null, started_at = now(), finished_at = null`,
            [tx.tenantId, field.id, type.id],
          );
          return null;
        },
        audit: () => ({ fieldId: field.id, typeId: type.id }),
        events: () => [
          { topic: 'records.unique.recheck', payload: { fieldId: field.id } },
          jobEvent(UNIQUE_BUILD_JOB, { fieldId: field.id }),
        ],
      };
      await commitChange(db, change);
      return { state: 'building' as const };
    }),
  ),
};

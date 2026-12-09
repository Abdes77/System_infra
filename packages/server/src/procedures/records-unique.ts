// `records.uniqueStatus` and `records.uniqueRecheck` (step T03S09; docs/design/part-03.md D10 and
// 4.4): a builder sees whether the `unique` mark of a field is enforced and asks for the check
// again. Both need the grant `customize` (checked by the request path from the procedure's meta).
// Both judge a field by the published configuration, loaded here: the schema of the request is
// the open draft when the request previews it (`x-config-preview`), and a state row for a field
// only a draft marks would keep the reconcile of the later publish from starting its build.
// The status reads only the state rows of the caller's tenant; its `sample` holds record ids and
// is cut, through the record store, to the records the caller may read, so it never names a
// record the caller cannot open and never carries a value. The recheck writes through
// `commitChange`: the state row is reset and the build job queued in one transaction.
import { ConfigConflictError, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import { type Change, commitChange, ValidationError } from '@erp/db';
import { jobEvent } from '@erp/jobs';
import {
  type FieldDef,
  NotFoundError,
  type RecordTypeDef,
  type SchemaView,
  UNIQUE_BUILD_JOB,
  UNIQUE_SAMPLE_MAX,
  wantsKeys,
} from '@erp/records';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

/** The published schema of the tenant and its version; no type and version 0 without one. */
async function publishedSchema(tenantId: string): Promise<{ schema: SchemaView; version: number }> {
  try {
    const loaded = await loadConfigInput(tenantId);
    return { schema: toSchemaView(effectiveConfig(loaded)), version: loaded.version };
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') {
      return { schema: { types: [] }, version: 0 };
    }
    throw error;
  }
}

/** Thrown inside a recheck when a publish landed after its schema was read: it reads again. */
class Republished extends Error {}
/** How often a recheck reads the published schema again before it gives up. */
const RECHECK_TRIES = 3;

type Stored = { field_id: string; state: string; duplicates: number; sample: unknown };

export const uniqueProcedures = {
  uniqueStatus: impl.records.uniqueStatus.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { db, store } = ctx;
      const { schema } = await publishedSchema(ctx.tenant.id);
      const type = schema.types.find((t) => t.id === input.typeId);
      if (!type) throw new NotFoundError('unknown record type');
      // The store of a request that previews a draft may not know the type: then it opens none.
      const opens = ctx.schema.types.some((t) => t.id === type.id);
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
        const readable = opens && ids.length > 0 ? await store.getMany(type.id, ids) : [];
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
      const { db, tenant, actor } = tenantContext(context);
      for (let tries = 1; ; tries++) {
        const { schema, version } = await publishedSchema(tenant.id);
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
            // A publish holds the state row of the configuration from its start to its commit:
            // one under way ends first, and none starts before this commit. So the field is
            // unique in the configuration published at this commit, and the reconcile of every
            // later publish sees this row. Taken last, so it is held for a moment only.
            const [state] = await tx.query<{ version: number }>(
              `select published_version as version from tenant.config_state
               where tenant_id = $1::uuid for share`,
              [tx.tenantId],
            );
            if (Number(state?.version ?? 0) !== version) throw new Republished();
            return null;
          },
          audit: () => ({ fieldId: field.id, typeId: type.id }),
          events: () => [
            { topic: 'records.unique.recheck', payload: { fieldId: field.id } },
            jobEvent(UNIQUE_BUILD_JOB, { fieldId: field.id }),
          ],
        };
        try {
          await commitChange(db, change);
          return { state: 'building' as const };
        } catch (error) {
          if (!(error instanceof Republished) || tries >= RECHECK_TRIES) throw error;
        }
      }
    }),
  ),
};

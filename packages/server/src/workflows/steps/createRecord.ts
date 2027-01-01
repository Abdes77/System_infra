// The runner of `createRecord` (docs/design/part-08.md 2.30, 2.42, 4.5 "Step runners"): each
// value is evaluated as the principal (purpose `value`, the type of the field it fills) and turned
// into the field's stored form, then the record is created through the principal's store with
// the step run's `command_id`: a job repeated after a crash replays the same create and gets the
// same record, so the record exists once (T03, records.md §6.14). So does a step that a person
// retried (./tries.ts). A new record asks the quota
// `records.count` as `records.create` does (over: `limit_records`); a replay adds none and passes.
// `saveAs` keeps `{ id }` in the
// run's `vars` for later steps. Also the helpers `updateRecord.ts` shares: the values of a step
// and the failure a store error is (2.42).
import { ForbiddenError, ValidationError } from '@erp/db';
import type { FValue } from '@erp/formula';
import {
  ExprError,
  type FieldDef,
  type FieldValue,
  NotFoundError,
  type ValuesPatch,
} from '@erp/records';
import { fromFValue } from '@erp/records/formula';
import type { Formula, Step } from '@erp/workflow';
import { quotaRefusal } from '../../limits/quota.ts';
import { liveRecordsOf } from '../../limits/record-count.ts';
import { RunFailure } from '../errors.ts';
import { evaluatorOf } from '../plans.ts';
import type { StepContext, StepOutcome } from './index.ts';
import { defineStepRunner } from './registry.ts';
import { recordCommand, writtenBefore } from './tries.ts';

type CreateRecordStep = Extract<Step, { type: 'createRecord' }>;

/** The values of a step, by field id: `null` clears a field; or the fields whose value is refused. */
export type StepValues = { ok: true; values: ValuesPatch } | { ok: false; fields: string[] };

/** The stored form of formula value `value` for `field`; `undefined` when it has none. */
function storedOf(field: FieldDef, value: FValue | null): FieldValue | null | undefined {
  if (value === null || value === '' || (Array.isArray(value) && value.length === 0)) return null;
  return fromFValue(field, value);
}

/**
 * The values `values` gives a record of type `typeId`, each formula evaluated as the principal
 * against the current schema. A field or type gone since the run started is `definition_stale`;
 * a value with no stored form (money with more digits than its currency has, …) is refused.
 */
export async function valuesOf(
  ctx: StepContext,
  typeId: string,
  values: Record<string, Formula>,
): Promise<StepValues> {
  const { schema } = await evaluatorOf(ctx).published();
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) throw new RunFailure('definition_stale');
  const out: ValuesPatch = {};
  const refused: string[] = [];
  for (const [fieldId, f] of Object.entries(values)) {
    const field = type.fields.find((d) => d.id === fieldId);
    if (!field) throw new RunFailure('definition_stale');
    const value = await ctx.evaluate(f.formula, 'value', { field: fieldId, typeId });
    const stored = storedOf(field, value);
    if (stored === undefined) refused.push(fieldId);
    else out[fieldId] = stored;
  }
  return refused.length > 0 ? { ok: false, fields: refused } : { ok: true, values: out };
}

/** The failure of values that have no stored form; the detail names the fields by id only. */
export const refusedValues = (fields: string[]): StepOutcome => ({
  kind: 'fail',
  code: 'invalid_value',
  detail: fields.map((id) => `${id}:invalid_type`).join(','),
});

/**
 * The outcome of an error of the record store (2.42): forbidden, not found (also a record the
 * principal cannot read), a refused value and a formula error fail the step at once; anything
 * else (a stale version `CONFLICT`, a database error) is transient and thrown again, so the job is
 * retried. The detail of a refused value is its issues' paths and codes, never a value.
 */
export function storeFailure(error: unknown): StepOutcome {
  if (error instanceof ForbiddenError) return { kind: 'fail', code: 'forbidden' };
  if (error instanceof NotFoundError) return { kind: 'fail', code: 'not_found' };
  if (error instanceof ValidationError) {
    const detail = error.issues.map((i) => `${i.path}:${i.code}`).join(',');
    return detail === ''
      ? { kind: 'fail', code: 'invalid_value' }
      : { kind: 'fail', code: 'invalid_value', detail };
  }
  if (error instanceof ExprError) return { kind: 'fail', code: 'invalid_formula' };
  throw error;
}

/**
 * Whether the workspace's records are used up for this step (`quotaRefusal`: enforced, not only
 * observed). A step whose command committed before its job was cut off has its record already.
 */
async function recordsUsedUp(ctx: StepContext): Promise<boolean> {
  const { tenantId } = ctx.job;
  const quota = { tenantId, limits: ctx.limits, count: liveRecordsOf(tenantId) };
  if (!(await quotaRefusal(quota, 'records.count'))) return false;
  const before = await ctx.job.db.read((tx) =>
    tx.query(
      `select 1 from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid`,
      [tx.tenantId, recordCommand(ctx)],
    ),
  );
  return before.length === 0;
}

defineStepRunner('createRecord', async (ctx) => {
  const step = ctx.step as CreateRecordStep;
  const done = (id: string): StepOutcome => ({
    kind: 'done',
    output: { recordId: id },
    ...(step.saveAs === undefined ? {} : { vars: { [step.saveAs]: { id } } }),
  });
  try {
    const written = await writtenBefore(ctx);
    if (written !== null) return done(written);
    const computed = await valuesOf(ctx, step.typeId, step.values);
    if (!computed.ok) return refusedValues(computed.fields);
    const values: ValuesPatch = {};
    for (const [fieldId, value] of Object.entries(computed.values)) {
      if (value !== null) values[fieldId] = value;
    }
    if (await recordsUsedUp(ctx)) return { kind: 'fail', code: 'limit_records' };
    ctx.job.signal.throwIfAborted();
    const row = await ctx.principal.store.create(step.typeId, {
      values,
      commandId: recordCommand(ctx),
    });
    return done(row.id);
  } catch (error) {
    return storeFailure(error);
  }
});

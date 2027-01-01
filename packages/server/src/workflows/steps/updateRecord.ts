// The runner of `updateRecord` (docs/design/part-08.md 2.30, 2.36, 2.42, 4.5 "Step runners"):
// the target is resolved (`trigger`: the run's record; `var`: the id a `createRecord` above saved;
// `formula`: the record the formula gives, of its `typeId`) and read through the principal's
// store, so a record the principal cannot read is `not_found`. When every computed value already
// equals the stored one nothing is written (`skipped`); otherwise the fields that differ are
// written with the version read and the step run's `command_id`: a job repeated after the write
// replays it and writes no second version, and a write since the read is a `CONFLICT`, which is
// transient (the job is retried and reads again). A step that a person retried writes nothing when an
// earlier try of it did (./tries.ts).
import type { FieldValue, ValuesPatch } from '@erp/records';
import { type Step, scopeAt } from '@erp/workflow';
import { RunFailure } from '../errors.ts';
import { refusedValues, storeFailure, valuesOf } from './createRecord.ts';
import type { StepContext } from './index.ts';
import { defineStepRunner } from './registry.ts';
import { recordCommand, writtenBefore } from './tries.ts';

type UpdateRecordStep = Extract<Step, { type: 'updateRecord' }>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The record the step updates, or null when there is none to name. */
async function targetOf(
  ctx: StepContext,
  step: UpdateRecordStep,
): Promise<{ typeId: string; id: string } | null> {
  const target = step.target;
  switch (target.kind) {
    case 'trigger':
      if (ctx.run.typeId === null || ctx.run.recordId === null) return null;
      return { typeId: ctx.run.typeId, id: ctx.run.recordId };
    case 'var': {
      const entry = scopeAt(ctx.body, step.id).find(
        (e) => e.kind === 'record' && e.name === target.name && 'from' in e,
      );
      if (entry?.kind !== 'record') throw new RunFailure('definition_stale');
      const saved = ctx.run.vars[target.name];
      const id = isObject(saved) ? saved.id : undefined;
      return typeof id === 'string' ? { typeId: entry.typeId, id } : null;
    }
    case 'formula': {
      const id = await ctx.evaluate(target.id.formula, 'value', { record: target.typeId });
      return typeof id === 'string' && id !== '' ? { typeId: target.typeId, id } : null;
    }
  }
}

/** True when the stored value `stored` (absent: none) is `value`. */
function same(stored: FieldValue | undefined, value: FieldValue | null): boolean {
  if (stored === undefined || stored === null) return value === null;
  if (value === null) return false;
  if (Array.isArray(stored) || Array.isArray(value)) {
    return (
      Array.isArray(stored) &&
      Array.isArray(value) &&
      stored.length === value.length &&
      stored.every((v, i) => v === value[i])
    );
  }
  if (isObject(stored) || isObject(value)) {
    return (
      isObject(stored) &&
      isObject(value) &&
      stored.amount === value.amount &&
      stored.currency === value.currency
    );
  }
  return stored === value;
}

defineStepRunner('updateRecord', async (ctx) => {
  const step = ctx.step as UpdateRecordStep;
  try {
    const before = await writtenBefore(ctx);
    if (before !== null) return { kind: 'done', output: { recordId: before } };
    const target = await targetOf(ctx, step);
    if (!target) return { kind: 'fail', code: 'not_found' };
    const store = ctx.principal.store;
    const row = await store.get(target.typeId, target.id);
    if (!row) return { kind: 'fail', code: 'not_found' };
    const computed = await valuesOf(ctx, target.typeId, step.values);
    if (!computed.ok) return refusedValues(computed.fields);
    const patch: ValuesPatch = {};
    for (const [fieldId, value] of Object.entries(computed.values)) {
      if (!same(row.values[fieldId], value)) patch[fieldId] = value;
    }
    if (Object.keys(patch).length === 0) {
      return { kind: 'done', output: { recordId: row.id, skipped: true } };
    }
    ctx.job.signal.throwIfAborted();
    const written = await store.update(target.typeId, target.id, {
      expectedVersion: row.version,
      values: patch,
      commandId: recordCommand(ctx),
    });
    return { kind: 'done', output: { recordId: written.id } };
  } catch (error) {
    return storeFailure(error);
  }
});

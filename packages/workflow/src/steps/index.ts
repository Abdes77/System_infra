// The fixed list of step types (docs/design/part-08.md 2.18), in this order. A new step type adds
// its member to `Step` in `src/types.ts`, its schema and `defineStepType({ … })` in
// `src/steps/<type>.ts` and its entry in both lists here. Loading this module seals the registry.
import { sealStepTypes } from '../registry.ts';
import { aiSchema, aiStep } from './ai.ts';
import { approvalSchema, approvalStep } from './approval.ts';
import { callConnectorSchema, callConnectorStep } from './callConnector.ts';
import { conditionSchema, conditionStep } from './condition.ts';
import { createRecordSchema, createRecordStep } from './createRecord.ts';
import { emailSchema, emailStep } from './email.ts';
import { notifySchema, notifyStep } from './notify.ts';
import { updateRecordSchema, updateRecordStep } from './updateRecord.ts';
import { waitSchema, waitStep } from './wait.ts';

const definitions = sealStepTypes([
  conditionStep,
  createRecordStep,
  updateRecordStep,
  emailStep,
  notifyStep,
  approvalStep,
  waitStep,
  callConnectorStep,
  aiStep,
]);

/** The members of the body's step union: the schemas of the definitions, in the same order. */
export const stepSchemas = [
  conditionSchema,
  createRecordSchema,
  updateRecordSchema,
  emailSchema,
  notifySchema,
  approvalSchema,
  waitSchema,
  callConnectorSchema,
  aiSchema,
] as const;

if (
  stepSchemas.length !== definitions.length ||
  stepSchemas.some((schema, i) => definitions[i]?.schema !== schema)
) {
  throw new Error('The step schemas must be the schemas of the step definitions, in order.');
}

// The fixed list of step types (docs/design/part-08.md 2.18), in this order. A new step type adds
// its member to `Step` in `src/types.ts`, its schema in `src/steps/<type>.ts` and its entry here.
import { approvalSchema } from './approval.ts';
import { callConnectorSchema } from './callConnector.ts';
import { conditionSchema } from './condition.ts';
import { createRecordSchema } from './createRecord.ts';
import { emailSchema } from './email.ts';
import { notifySchema } from './notify.ts';
import { updateRecordSchema } from './updateRecord.ts';
import { waitSchema } from './wait.ts';

export const stepSchemas = [
  conditionSchema,
  createRecordSchema,
  updateRecordSchema,
  emailSchema,
  notifySchema,
  approvalSchema,
  waitSchema,
  callConnectorSchema,
] as const;

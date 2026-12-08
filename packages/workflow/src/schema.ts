// `workflowBodySchema`: the strict shape of a workflow body (docs/design/part-08.md 4.2a). Only
// the shape: id uniqueness, the tree, reserved names and the trigger's event combinations are
// checked by `treeIssues` on top of it.
import { z } from 'zod';
import {
  BUTTON_ROLES_MAX,
  DESCRIPTION_TEXT_MAX,
  TRIGGER_FIELDS_MAX,
  WORKFLOW_LIMITS,
} from './limits.ts';
import {
  formulaSchema,
  idSchema,
  localizedText,
  nameTextSchema,
  timeZoneSchema,
  uniqueList,
  valueTypeSchema,
  varNameSchema,
} from './shapes.ts';
import { stepSchemas } from './steps/index.ts';
import type { WorkflowBody } from './types.ts';

const recordTrigger = z.strictObject({
  kind: z.literal('record'),
  typeId: idSchema,
  on: z
    .array(z.enum(['created', 'updated', 'deleted']))
    .min(1)
    .refine((l) => new Set(l).size === l.length, { message: 'An event appears twice.' }),
  fields: uniqueList(idSchema, TRIGGER_FIELDS_MAX).optional(),
  when: formulaSchema.optional(),
});

export const scheduleTrigger = z
  .strictObject({
    kind: z.literal('schedule'),
    every: z.enum(['hour', 'day', 'week', 'month']),
    minute: z.number().int().min(0).max(59),
    hour: z.number().int().min(0).max(23).optional(),
    weekday: z.literal([1, 2, 3, 4, 5, 6, 7]).optional(),
    monthDay: z.number().int().min(1).max(28).optional(),
    timeZone: timeZoneSchema,
  })
  .superRefine((t, ctx) => {
    if (t.every === 'hour' && t.hour !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['hour'], message: 'No hour for an hourly schedule.' });
    }
    if (t.every !== 'hour' && t.hour === undefined) {
      ctx.addIssue({ code: 'custom', path: ['hour'], message: 'An hour is required.' });
    }
    if ((t.every === 'week') !== (t.weekday !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['weekday'],
        message: 'A weekday is given with a weekly schedule only, and always there.',
      });
    }
    if ((t.every === 'month') !== (t.monthDay !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['monthDay'],
        message: 'A day of the month is given with a monthly schedule only, and always there.',
      });
    }
  });

const buttonTrigger = z.strictObject({
  kind: z.literal('button'),
  typeId: idSchema.optional(),
  roles: uniqueList(idSchema, BUTTON_ROLES_MAX).optional(),
});

const webhookTrigger = z.strictObject({
  kind: z.literal('webhook'),
  inputs: z
    .array(z.strictObject({ name: varNameSchema, type: valueTypeSchema }))
    .max(WORKFLOW_LIMITS.webhookInputs)
    .refine((l) => new Set(l.map((i) => i.name)).size === l.length, {
      message: 'An input name appears twice.',
    }),
});

const triggerSchema = z.discriminatedUnion('kind', [
  recordTrigger,
  scheduleTrigger,
  buttonTrigger,
  webhookTrigger,
]);

const runAsSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('trigger') }),
  z.strictObject({ kind: z.literal('role'), roleId: idSchema }),
]);

export const workflowBodySchema: z.ZodType<WorkflowBody> = z.strictObject({
  name: nameTextSchema,
  description: localizedText(DESCRIPTION_TEXT_MAX).optional(),
  enabled: z.boolean(),
  trigger: triggerSchema,
  runAs: runAsSchema,
  start: idSchema.optional(),
  steps: z.array(z.discriminatedUnion('type', stepSchemas)).max(WORKFLOW_LIMITS.steps),
});

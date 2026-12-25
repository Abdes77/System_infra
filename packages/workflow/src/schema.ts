// `workflowBodySchema`: the strict shape of a workflow body (docs/design/part-08.md 4.2a). Only
// the shape: id uniqueness, the tree, reserved names and the trigger's event combinations are
// checked by `treeIssues` on top of it. `workflowInputSchema` is the same shape for a body that is
// being written: the topic of an event and the names of its `where` are those of `WORKFLOW_EVENTS`.
import { z } from 'zod';
import { WORKFLOW_EVENTS, type WorkflowEventDef } from './events.ts';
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
  TOO_LARGE,
  timeZoneSchema,
  uniqueList,
  valueTypeSchema,
  varNameSchema,
} from './shapes.ts';
import { stepSchemas } from './steps/index.ts';
import type { Trigger, WorkflowBody } from './types.ts';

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

type EventTrigger = Extract<Trigger, { kind: 'event' }>;

/** A value of `where`: compared with the input for equality, never code. */
const eventValue = z
  .string()
  .min(1)
  .refine((v) => [...v].length <= WORKFLOW_LIMITS.eventInputChars, {
    message: `At most ${WORKFLOW_LIMITS.eventInputChars} characters.`,
    params: TOO_LARGE,
  });
const eventValues = uniqueList(eventValue, WORKFLOW_LIMITS.eventWhereValues).min(1);

/**
 * The `where` of a topic: a strict object of the topic's names, so an unknown one is refused at
 * its own path (`__proto__` too, which a record would drop). The names are counted first: none, or
 * too many, is reported alone.
 */
const eventWhere = (event: WorkflowEventDef) =>
  z.preprocess(
    (where, ctx) => {
      if (typeof where !== 'object' || where === null || Array.isArray(where)) return where;
      const names = Object.values(where).filter((values) => values !== undefined).length;
      if (names === 0) ctx.addIssue({ code: 'custom', message: 'At least one name.' });
      if (names > WORKFLOW_LIMITS.eventWhereNames) {
        ctx.addIssue({
          code: 'custom',
          message: `At most ${WORKFLOW_LIMITS.eventWhereNames} names.`,
          params: TOO_LARGE,
        });
      }
      return where;
    },
    z.strictObject(Object.fromEntries(event.inputs.map((i) => [i.name, eventValues.optional()]))),
  );

/** One shape per topic, so an unknown topic is refused at `topic` and its names are not judged. */
const eventTopics = WORKFLOW_EVENTS.map(
  (event) =>
    z.strictObject({
      kind: z.literal('event'),
      topic: z.literal(event.topic),
      where: eventWhere(event).optional(),
    }) as unknown as z.ZodType<EventTrigger> & z.core.$ZodTypeDiscriminable,
);
const listedEvent = z.discriminatedUnion(
  'topic',
  eventTopics as [(typeof eventTopics)[number], ...typeof eventTopics],
);

/**
 * An event trigger as a published body may hold it: a later build adds topics and inputs, and a
 * build that does not know them yet must still read the tenant's configuration, which it reads as
 * a whole. Such a workflow waits for what this build never gives it, so it does not start.
 */
const storedEvent = z.strictObject({
  kind: z.literal('event'),
  topic: z.string().min(1).max(200),
  where: z.record(z.string(), eventValues).optional(),
});

const runAsSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('trigger') }),
  z.strictObject({ kind: z.literal('role'), roleId: idSchema }),
]);

const bodyWith = (event: typeof listedEvent | typeof storedEvent): z.ZodType<WorkflowBody> =>
  z.strictObject({
    name: nameTextSchema,
    description: localizedText(DESCRIPTION_TEXT_MAX).optional(),
    enabled: z.boolean(),
    trigger: z.discriminatedUnion('kind', [
      recordTrigger,
      scheduleTrigger,
      buttonTrigger,
      webhookTrigger,
      event,
    ]),
    runAs: runAsSchema,
    start: idSchema.optional(),
    steps: z.array(z.discriminatedUnion('type', stepSchemas)).max(WORKFLOW_LIMITS.steps),
  });

/** The shape of a body that is read: what a stored configuration may hold. */
export const workflowBodySchema = bodyWith(storedEvent);
/** The shape of a body that is written; `treeIssues` and `workflowIssues` judge by it. */
export const workflowInputSchema = bodyWith(listedEvent);

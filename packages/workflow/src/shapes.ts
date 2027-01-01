// The zod parts the workflow shape is built from (docs/design/part-08.md 4.2a). Browser-safe.
// The patterns are copies of `packages/config/src/contract.ts`; this package imports no
// workspace package.
import { z } from 'zod';
import {
  CONNECTOR_INPUT_KEYS_MAX,
  LANGUAGES_MAX,
  MESSAGE_TEXT_MAX,
  NAME_TEXT_MAX,
  TIME_ZONE_MAX,
  VALUES_MAX,
  WORKFLOW_LIMITS,
} from './limits.ts';
import type { Formula, LocalizedText, Recipients, Step } from './types.ts';

/** Ids of steps and of what a step names: a lower-case UUID. */
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** `saveAs`, input and output names, connector input keys and operations. */
export const VAR_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/**
 * A key of a `callConnector.input`: the connector's own name of the input (`recipientId`), which no
 * formula reads, so it may hold capitals.
 */
export const INPUT_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
/** Language tags of a `LocalizedText`. */
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** A JSON pointer (RFC 6901). */
export const POINTER_PATTERN = /^(\/([^~/]|~[01])*)*$/;
/** An IANA time-zone name; offsets such as `+01:00` are not names. */
export const TIME_ZONE_PATTERN = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/;

/**
 * The `params` of a refinement that checks a limit: `treeIssues` reports its issue as
 * `too_large` (zod's own `too_big` issues are mapped by their code).
 */
export const TOO_LARGE = { code: 'too_large' } as const;

/** Characters (code points) of a text. */
const chars = (s: string): number => [...s].length;
const unique = (l: readonly unknown[]): boolean => new Set(l).size === l.length;

/** The zod schema of a step type: typed against its member of `Step`. */
export type StepSchema<T extends Step['type']> = z.ZodType<Extract<Step, { type: T }>> &
  z.core.$ZodTypeDiscriminable;

export const idSchema = z.string().regex(ID_PATTERN);
export const varNameSchema = z.string().regex(VAR_NAME_PATTERN);
export const valueTypeSchema = z.enum(['text', 'number', 'boolean', 'date']);

/** An array of at most `max` items that holds no item twice (reported at the array). */
export const uniqueList = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).max(max).refine(unique, { message: 'An item appears twice.' });

/** Language to text: `en` always present, at most 20 languages, texts 1 to `max` characters. */
export const localizedText = (max: number): z.ZodType<LocalizedText> =>
  z
    .record(
      z.string().regex(LANGUAGE_PATTERN),
      z
        .string()
        .min(1)
        .refine((t) => chars(t) <= max, {
          message: `At most ${max} characters.`,
          params: TOO_LARGE,
        }),
    )
    .superRefine((t, ctx) => {
      if (!Object.hasOwn(t, 'en')) {
        ctx.addIssue({ code: 'custom', message: 'An English text is required.', input: t });
      }
      if (Object.keys(t).length > LANGUAGES_MAX) {
        ctx.addIssue({
          code: 'custom',
          message: `At most ${LANGUAGES_MAX} languages.`,
          input: t,
          params: TOO_LARGE,
        });
      }
    });

export const nameTextSchema = localizedText(NAME_TEXT_MAX);
/** A text with `{{ formula }}` placeholders; the placeholders are checked by later steps. */
export const templateSchema = localizedText(MESSAGE_TEXT_MAX);
/** A text with only `{record}`, `{actor}`, `{count}`. */
export const authorTextSchema = localizedText(MESSAGE_TEXT_MAX);

/** A formula text; an empty one passes the shape (the checker refuses it at publish). */
export const formulaSchema: z.ZodType<Formula> = z.strictObject({
  formula: z.string().refine((f) => chars(f) <= WORKFLOW_LIMITS.formulaChars, {
    message: `At most ${WORKFLOW_LIMITS.formulaChars} characters.`,
    params: TOO_LARGE,
  }),
});

/** Field id to formula: the fields a step sets. */
export const valuesSchema = z
  .record(idSchema, formulaSchema)
  .refine((v) => Object.keys(v).length <= VALUES_MAX, {
    message: `At most ${VALUES_MAX} fields.`,
    params: TOO_LARGE,
  });

/** Input key to formula or template: what a connector call sends. */
export const connectorInputSchema = z
  .record(z.string().regex(INPUT_KEY_PATTERN), z.union([formulaSchema, templateSchema]))
  .refine((v) => Object.keys(v).length <= CONNECTOR_INPUT_KEYS_MAX, {
    message: `At most ${CONNECTOR_INPUT_KEYS_MAX} keys.`,
    params: TOO_LARGE,
  });

/** Users, roles and user formulas; at most 200 entries together, reported at the object. */
export const recipientsSchema: z.ZodType<Recipients> = z
  .strictObject({
    users: z.array(idSchema).optional(),
    roles: z.array(idSchema).optional(),
    userFields: z.array(formulaSchema).optional(),
  })
  .refine(
    (r) =>
      (r.users?.length ?? 0) + (r.roles?.length ?? 0) + (r.userFields?.length ?? 0) <=
      WORKFLOW_LIMITS.recipients,
    { message: `At most ${WORKFLOW_LIMITS.recipients} recipients.`, params: TOO_LARGE },
  );

/** An IANA time-zone name that `Intl` knows. */
export const timeZoneSchema = z
  .string()
  .max(TIME_ZONE_MAX)
  .regex(TIME_ZONE_PATTERN)
  .refine(
    (timeZone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Unknown time zone.' },
  );

/** The members every step has; `condition` and `approval` leave out `next`. */
export const stepBase = {
  id: idSchema,
  name: nameTextSchema.optional(),
};
export const nextMember = { next: idSchema.optional() };

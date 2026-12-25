// The shape check of what a template says about its record types (docs/design/part-40-settings.md
// P9): which field holds the stage, the tags and the owner. The caller hands in the parsed data;
// nothing here knows where it is kept.
import { KEY_PATTERN } from '@erp/config';
import { z } from 'zod';
import type { TemplateHints } from './types.ts';

const TYPES_MAX = 200;
/** Longer than any id `newId` gives; a template chooses its own. */
const OPTION_ID_MAX = 100;

const key = z.string().regex(KEY_PATTERN, 'not a key');
const optionId = z.string().min(1).max(OPTION_ID_MAX);

const hintsSchema = z.strictObject({
  version: z.literal(1),
  types: z
    .record(
      key,
      z.strictObject({
        stage: z
          .strictObject({ field: key, won: optionId, lost: optionId })
          .refine((s) => s.won !== s.lost, 'won and lost are one option')
          .optional(),
        tags: key.optional(),
        owner: key.optional(),
      }),
    )
    .refine((types) => Object.keys(types).length <= TYPES_MAX, `more than ${TYPES_MAX} types`),
});

/** The hints of a template, or what is wrong with them. */
export function parseTemplateHints(
  data: unknown,
): { ok: true; hints: TemplateHints } | { ok: false; issues: string[] } {
  const parsed = hintsSchema.safeParse(data);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (i) => `${i.path.map(String).join('.') || '-'}: ${i.message}`,
      ),
    };
  }
  // The one key a record of zod passes over in silence.
  if (Object.hasOwn((data as { types: object }).types, '__proto__')) {
    return { ok: false, issues: ['types.__proto__: not a key'] };
  }
  return { ok: true, hints: { types: parsed.data.types } };
}

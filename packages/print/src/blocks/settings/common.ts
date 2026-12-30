// Pieces shared by the settings of the print blocks (design part 10, section 4.2). Each property
// of a settings schema carries the label of the generated settings form, as the screen blocks do
// (`packages/blocks/src/blocks/board/settings.ts`): `title` in English and `x-label` the catalog
// key `records:<block type>.settings.<key>`. Settings only: nothing here prints.
import { ID_PATTERN, LANGUAGE_PATTERN, TEXT_MAX } from '@erp/config';
import { z } from 'zod';

/** The form metadata of the settings of one block type. */
export function labeller(type: string) {
  return (key: string, title: string, extra: Record<string, unknown> = {}) => ({
    title,
    'x-label': `records:${type}.settings.${key}`,
    ...extra,
  });
}

/** A lower-case UUID. */
export const uuid = () => z.string().regex(ID_PATTERN);

/** Characters as a person counts them (code points). */
export const chars = (text: string): number => [...text].length;

/**
 * A language map: at least one language, each tag a language tag, each text 1 to `max`
 * characters (`TEXT_MAX`, 200, by default).
 */
export const localizedText = (max: number = TEXT_MAX) =>
  z
    .record(z.string().regex(LANGUAGE_PATTERN), z.string())
    .refine((t) => Object.keys(t).length > 0, 'no language')
    .refine(
      (t) => Object.values(t).every((text) => text.length > 0 && chars(text) <= max),
      `a text is empty or longer than ${max} characters`,
    );

/** The most characters of one formula of a print or report block. */
export const PRINT_FORMULA_MAX = 4000;

export const alignSchema = z.enum(['start', 'center', 'end']);

/** The version 1 `migrate` of a settings schema: the settings parsed. */
export const parseWith =
  <S>(schema: z.ZodType<S>) =>
  (settings: unknown): S =>
    schema.parse(settings);

/** A reference to a field of the printed record, or of a record reached through references. */
export const fieldPath = (label: ReturnType<typeof labeller>, prefix = '') =>
  ({
    fieldId: uuid().meta(label(`${prefix}fieldId`, 'Field', { 'x-widget': 'field' })),
    via: z
      .array(uuid())
      .max(2)
      .optional()
      .meta(label(`${prefix}via`, 'Through references (at most 2)', { 'x-widget': 'field' })),
  }) as const;

/** The settings half of a print block: what a screen definition may import, per design 9. */
export interface PrintSettingsDef<S> {
  type: string;
  version: number;
  feature: string;
  settings: z.ZodType<S>;
  migrate(settings: unknown, fromVersion: number): S;
  slots?: 'children' | readonly string[];
}

/** Version 1 of a settings half: its `migrate` is the parse. */
export const firstVersion = <const T extends string, const F extends string, S>(
  type: T,
  feature: F,
  settings: z.ZodType<S>,
) => ({ type, version: 1, feature, settings, migrate: parseWith(settings) });

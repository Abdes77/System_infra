// Settings of `print.text`: a language map of at most 4,000 characters, each language with at
// most 20 segments `{= <formula> }` (design part 10, section 4.2 and decision 2.16).
import { z } from 'zod';
import { labeller, localizedText, type PrintSettingsDef, parseWith } from './common.ts';
import { alignSchema } from './parts.ts';
import { TEXT_SEGMENTS_MAX, textFormulas } from './segments.ts';

const label = labeller('print.text');

export const PRINT_TEXT_MAX = 4000;

export const textSettings = z.object({
  text: localizedText(PRINT_TEXT_MAX)
    .refine(
      (t) => Object.values(t).every((text) => textFormulas(text).length <= TEXT_SEGMENTS_MAX),
      `a text holds more than ${TEXT_SEGMENTS_MAX} formulas`,
    )
    .meta(label('text', 'Text', { 'x-widget': 'printText' })),
  style: z
    .enum(['title', 'heading', 'body', 'muted', 'small'])
    .optional()
    .meta(label('style', 'Style')),
  align: alignSchema.optional().meta(label('align', 'Alignment')),
  bold: z.boolean().optional().meta(label('bold', 'Bold')),
});
export type TextSettings = z.output<typeof textSettings>;

export const textSettingsDef = {
  type: 'print.text',
  version: 1,
  feature: 'print.templates',
  settings: textSettings,
  migrate: parseWith(textSettings),
} satisfies PrintSettingsDef<TextSettings>;

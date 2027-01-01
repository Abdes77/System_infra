// Settings of `print.image`: the tenant's logo or an image of an attachment field of the printed
// record (design part 10, section 4.2 and decision 2.17). The bytes are loaded by the server.
import { z } from 'zod';
import { labeller, type PrintSettingsDef, parseWith, uuid } from './common.ts';
import { alignSchema } from './parts.ts';

const label = labeller('print.image');

export const PRINT_IMAGE_INDEX_MAX = 9;
export const PRINT_IMAGE_MM_MIN = 5;
export const PRINT_IMAGE_MM_MAX = 200;

const mm = (key: string, title: string) =>
  z.number().min(PRINT_IMAGE_MM_MIN).max(PRINT_IMAGE_MM_MAX).optional().meta(label(key, title));

export const imageSource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('logo').meta(label('source.kind', 'Image')) }),
  z.strictObject({
    kind: z.literal('field').meta(label('source.kind', 'Image')),
    fieldId: uuid().meta(label('source.fieldId', 'Attachment field', { 'x-widget': 'field' })),
    index: z
      .number()
      .int()
      .min(0)
      .max(PRINT_IMAGE_INDEX_MAX)
      .meta(label('source.index', 'Which file (0 is the first)')),
  }),
]);
export type ImageSource = z.output<typeof imageSource>;

export const imageSettings = z.object({
  source: imageSource.meta(label('source', 'Image')),
  widthMm: mm('widthMm', 'Width (mm)'),
  heightMm: mm('heightMm', 'Height (mm)'),
  align: alignSchema.optional().meta(label('align', 'Alignment')),
});
export type ImageSettings = z.output<typeof imageSettings>;

export const imageSettingsDef = {
  type: 'print.image',
  version: 1,
  feature: 'print.templates',
  settings: imageSettings,
  migrate: parseWith(imageSettings),
} satisfies PrintSettingsDef<ImageSettings>;

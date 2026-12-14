// Settings of `print.document`, the root of a print template (design part 10, section 4.2).
import { z } from 'zod';
import { labeller, localizedText, type PrintSettingsDef, parseWith, uuid } from './common.ts';

const label = labeller('print.document');

const margin = (key: string, title: string, fallback: number) =>
  z
    .number()
    .min(0)
    .max(50)
    .default(fallback)
    .meta(label(`marginsMm.${key}`, title));

export const DOCUMENT_MARGINS_MM = { top: 20, end: 15, bottom: 20, start: 15 } as const;

export const documentSettings = z.object({
  typeId: uuid().meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  paper: z.enum(['A4', 'A5', 'Letter', 'Legal']).default('A4').meta(label('paper', 'Paper size')),
  orientation: z
    .enum(['portrait', 'landscape'])
    .default('portrait')
    .meta(label('orientation', 'Orientation')),
  marginsMm: z
    .object({
      top: margin('top', 'Top margin (mm)', DOCUMENT_MARGINS_MM.top),
      end: margin('end', 'End margin (mm)', DOCUMENT_MARGINS_MM.end),
      bottom: margin('bottom', 'Bottom margin (mm)', DOCUMENT_MARGINS_MM.bottom),
      start: margin('start', 'Start margin (mm)', DOCUMENT_MARGINS_MM.start),
    })
    .default({ ...DOCUMENT_MARGINS_MM })
    .meta(label('marginsMm', 'Margins (mm)')),
  legal: z.boolean().optional().meta(label('legal', 'Legal document (no hidden fields)')),
  fileName: localizedText().optional().meta(label('fileName', 'File name')),
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .meta(label('accent', 'Accent colour', { 'x-widget': 'color' })),
});
export type DocumentSettings = z.output<typeof documentSettings>;

export const documentSettingsDef = {
  type: 'print.document',
  version: 1,
  feature: 'print.templates',
  settings: documentSettings,
  migrate: parseWith(documentSettings),
  slots: ['header', 'body', 'footer'] as const,
} satisfies PrintSettingsDef<DocumentSettings>;

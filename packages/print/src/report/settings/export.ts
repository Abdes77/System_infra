// Settings of `report.export` (design part 10, 4.3, feature `reports.export`): the formats the
// page offers and the paper of its PDF. The block prints nothing.
import { z } from 'zod';
import { firstVersion, labeller } from '../../blocks/settings/common.ts';

const label = labeller('report.export');

export const REPORT_EXPORT_FEATURE = 'reports.export';
export const REPORT_EXPORT_FORMATS = ['pdf', 'xlsx'] as const;
export const REPORT_EXPORT_PAPERS = ['A4', 'Letter'] as const;
export const REPORT_EXPORT_ORIENTATIONS = ['portrait', 'landscape'] as const;

export const exportSettings = z.object({
  formats: z
    .array(z.enum(REPORT_EXPORT_FORMATS))
    .min(1)
    .max(2)
    .refine((f) => new Set(f).size === f.length, { message: 'a format is listed twice' })
    .meta(label('formats', 'Formats')),
  paper: z.enum(REPORT_EXPORT_PAPERS).optional().meta(label('paper', 'Paper')),
  orientation: z
    .enum(REPORT_EXPORT_ORIENTATIONS)
    .optional()
    .meta(label('orientation', 'Orientation')),
});
export type ExportSettings = z.output<typeof exportSettings>;

export const exportSettingsDef = firstVersion(
  'report.export',
  REPORT_EXPORT_FEATURE,
  exportSettings,
);

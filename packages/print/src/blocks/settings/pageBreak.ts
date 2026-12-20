// Settings of `print.pageBreak`: none (design part 10, section 4.2).
import { z } from 'zod';
import { type PrintSettingsDef, parseWith } from './common.ts';

export const pageBreakSettings = z.object({});
export type PageBreakSettings = z.output<typeof pageBreakSettings>;

export const pageBreakSettingsDef = {
  type: 'print.pageBreak',
  version: 1,
  feature: 'print.templates',
  settings: pageBreakSettings,
  migrate: parseWith(pageBreakSettings),
} satisfies PrintSettingsDef<PageBreakSettings>;

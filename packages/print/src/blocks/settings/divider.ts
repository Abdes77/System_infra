// Settings of `print.divider`: none (design part 10, section 4.2).
import { z } from 'zod';
import { type PrintSettingsDef, parseWith } from './common.ts';

export const dividerSettings = z.object({});
export type DividerSettings = z.output<typeof dividerSettings>;

export const dividerSettingsDef = {
  type: 'print.divider',
  version: 1,
  feature: 'print.templates',
  settings: dividerSettings,
  migrate: parseWith(dividerSettings),
} satisfies PrintSettingsDef<DividerSettings>;

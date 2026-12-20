// Settings of `print.spacer`: an empty space of 1 to 100 mm (design part 10, section 4.2).
import { z } from 'zod';
import { labeller, type PrintSettingsDef, parseWith } from './common.ts';

const label = labeller('print.spacer');

export const spacerSettings = z.object({
  mm: z.number().min(1).max(100).meta(label('mm', 'Height (mm)')),
});
export type SpacerSettings = z.output<typeof spacerSettings>;

export const spacerSettingsDef = {
  type: 'print.spacer',
  version: 1,
  feature: 'print.templates',
  settings: spacerSettings,
  migrate: parseWith(spacerSettings),
} satisfies PrintSettingsDef<SpacerSettings>;

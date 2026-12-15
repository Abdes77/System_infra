// Settings of `print.pageNumber`: the text with `{page}` and `{pages}`; without it the catalog
// text `print:pageNumber` (design part 10, section 4.2 and decision 2.18).
import { z } from 'zod';
import { labeller, localizedText, type PrintSettingsDef, parseWith } from './common.ts';

const label = labeller('print.pageNumber');

export const pageNumberSettings = z.object({
  text: localizedText().optional().meta(label('text', 'Text ({page} and {pages})')),
});
export type PageNumberSettings = z.output<typeof pageNumberSettings>;

export const pageNumberSettingsDef = {
  type: 'print.pageNumber',
  version: 1,
  feature: 'print.templates',
  settings: pageNumberSettings,
  migrate: parseWith(pageNumberSettings),
} satisfies PrintSettingsDef<PageNumberSettings>;

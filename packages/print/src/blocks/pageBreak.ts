// `print.pageBreak`: the next block starts a new page (design part 10, section 4.2).
import { definePrint } from '../walk.ts';
import { type PageBreakSettings, pageBreakSettingsDef } from './settings/pageBreak.ts';

export const printPageBreak = definePrint<PageBreakSettings>({
  ...pageBreakSettingsDef,
  feature: 'print.templates',
  print: () => ({ kind: 'pageBreak' }),
});

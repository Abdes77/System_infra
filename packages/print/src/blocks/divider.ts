// `print.divider`: a line across the page (design part 10, section 4.2).
import { definePrint } from '../walk.ts';
import { type DividerSettings, dividerSettingsDef } from './settings/divider.ts';

export const printDivider = definePrint<DividerSettings>({
  ...dividerSettingsDef,
  feature: 'print.templates',
  print: () => ({ kind: 'divider' }),
});

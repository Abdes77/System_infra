// `print.spacer`: an empty space of 1 to 100 mm (design part 10, section 4.2).
import { definePrint } from '../walk.ts';
import { type SpacerSettings, spacerSettingsDef } from './settings/spacer.ts';

export const printSpacer = definePrint<SpacerSettings>({
  ...spacerSettingsDef,
  feature: 'print.templates',
  print: (settings) => ({ kind: 'spacer', mm: settings.mm }),
});

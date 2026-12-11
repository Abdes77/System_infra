// `print.pageNumber`: "Page {page} of {pages}", filled by the renderer; only in the header or
// footer (`documentParts` leaves it out of the body; design part 10, decision 2.18).
import { definePrint } from '../walk.ts';
import { pickText } from './common.ts';
import { type PageNumberSettings, pageNumberSettingsDef } from './settings/pageNumber.ts';

export const printPageNumber = definePrint<PageNumberSettings>({
  ...pageNumberSettingsDef,
  feature: 'print.templates',
  print: (settings, ctx) => ({
    kind: 'pageNumber',
    text: settings.text ? pickText(settings.text, ctx.lang) : ctx.t('print:pageNumber'),
  }),
});

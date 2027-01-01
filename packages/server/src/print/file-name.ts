// The name of a made file once it is attached to a record. Everybody who may see the field sees it,
// also who may not read the record's title or a field of it, so it says only which template made the
// file and on which day: nothing of a record (design part 10, 3).
import { dayIn } from '@erp/print/report/periods';
import { cleanFileName } from '../files/detect.ts';
import type { OutputRow } from './outputs.ts';
import { printText } from './text.ts';

/** The most characters of a title in a name: the day and the ending after it always stay. */
const TITLE_MAX = 200;
/** What Windows refuses in a name. A slash too: what stands before one is no folder here. */
const NO_NAME = /[\\/:*?"<>|]+/g;
/**
 * A text with a formula or an id. A title that names a field is given to nobody the field is hidden
 * from (configuration.md 5.9); a name cannot tell its readers apart, so it holds no such title.
 */
const NAMES_SOMETHING = /\{=|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** `<title> <YYYY-MM-DD>.<format>`: the day it was made in its time zone; without a title to show, "Document". */
export function attachedFileName(
  title: string,
  row: Pick<OutputRow, 'format' | 'lang' | 'timeZone' | 'finishedAt' | 'createdAt'>,
): string {
  const shown = NAMES_SOMETHING.test(title) ? '' : cleanFileName(title.replace(NO_NAME, '-'));
  const stem = Array.from(shown).slice(0, TITLE_MAX).join('').trim();
  const day = dayIn(row.finishedAt ?? row.createdAt, row.timeZone);
  return `${stem || printText('files:document', row.lang)} ${day}.${row.format}`;
}

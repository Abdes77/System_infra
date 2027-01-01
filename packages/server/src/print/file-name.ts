// The name of a made file once it is attached to a record. Everybody who may see the field sees it,
// also who may not read the record's title or a field of it, so it says only which template made the
// file and on which day: nothing of a record (design part 10, 3).
import type { ResolvedPage } from '@erp/config';
import { pickText } from '@erp/print/blocks';
import { dayIn } from '@erp/print/report/periods';
import { cleanFileName, UNSAFE_CHARS } from '../files/detect.ts';
import type { OutputRow } from './outputs.ts';
import { printText } from './text.ts';

/** The most of a name, counted as `contentDisposition` at most counts it: a download keeps all of it. */
const NAME_MAX = 200;
/** What Windows refuses in a name. A slash too: what stands before one is no folder here. */
const NO_NAME = /[\\/:*?"<>|]+/g;
/** A text with a formula or an id. */
const NAMES_SOMETHING = /\{=|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * The title, unless the title in any language, a parameter or a variable of the page may name a
 * field: such a page, its title with it, is given to nobody the field is hidden from
 * (configuration.md 5.9), and a name cannot tell its readers apart.
 */
function titleForAll(page: Pick<ResolvedPage, 'title' | 'params' | 'vars'>, lang: string): string {
  const head = JSON.stringify([page.title, page.params, page.vars], (_name, value) =>
    typeof value === 'string' ? value.replace(UNSAFE_CHARS, '') : value,
  );
  return NAMES_SOMETHING.test(head) ? '' : pickText(page.title, lang);
}

/**
 * `<title> <YYYY-MM-DD>.<format>`: the title of `page` as the person who attaches the file has it,
 * and the day it was made in its time zone. Without a title to show, "Document".
 */
export function attachedFileName(
  page: Pick<ResolvedPage, 'title' | 'params' | 'vars'> | undefined,
  row: Pick<OutputRow, 'format' | 'lang' | 'timeZone' | 'finishedAt' | 'createdAt'>,
): string {
  const end = ` ${dayIn(row.finishedAt ?? row.createdAt, row.timeZone)}.${row.format}`;
  const title = page ? titleForAll(page, row.lang) : '';
  let stem = '';
  for (const char of cleanFileName(title.replace(NO_NAME, '-'))) {
    if (stem.length + char.length + end.length > NAME_MAX) break;
    stem += char;
  }
  return `${stem.trim() || printText('files:document', row.lang)}${end}`;
}

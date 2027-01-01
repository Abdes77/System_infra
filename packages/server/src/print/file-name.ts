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
 * The title, unless it may name a field in any language: a page with such a title is given to
 * nobody the field is hidden from (configuration.md 5.9), and a name cannot tell its readers apart.
 */
function titleForAll(title: ResolvedPage['title'], lang: string): string {
  const named = Object.values(title).some((text) =>
    NAMES_SOMETHING.test(text.replace(UNSAFE_CHARS, '')),
  );
  return named ? '' : pickText(title, lang);
}

/**
 * `<title> <YYYY-MM-DD>.<format>`: the title of `page` as the person who attaches the file has it,
 * and the day it was made in its time zone. Without a title to show, "Document".
 */
export function attachedFileName(
  page: Pick<ResolvedPage, 'title'> | undefined,
  row: Pick<OutputRow, 'format' | 'lang' | 'timeZone' | 'finishedAt' | 'createdAt'>,
): string {
  const end = ` ${dayIn(row.finishedAt ?? row.createdAt, row.timeZone)}.${row.format}`;
  const title = page ? titleForAll(page.title, row.lang) : '';
  let stem = '';
  for (const char of cleanFileName(title.replace(NO_NAME, '-'))) {
    if (stem.length + char.length + end.length > NAME_MAX) break;
    stem += char;
  }
  return `${stem.trim() || printText('files:document', row.lang)}${end}`;
}

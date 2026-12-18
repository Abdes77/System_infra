// New in this package (the source's report files were written by its command): the two report
// files of a run, next to the JSON files of `writeRunFiles`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { hideSecrets } from '../redact.ts';
import { checkTask, runDay } from '../run/files.ts';
import { renderReport } from './html.ts';
import { type ReportInput, renderSummaryMarkdown } from './markdown.ts';

/**
 * Writes `<dir>/<YYYY-MM-DD>-<task>.md` and `.html` (the folder is created) and returns both
 * paths. `date` is `YYYY-MM-DD`, or a time whose UTC day is taken. As in `writeRunFiles`, the
 * secrets named in `redact` and every value shaped like a well-known key are replaced by
 * `[redacted]` before either file is rendered.
 */
export async function writeReports(
  dir: string,
  input: ReportInput,
  options: {
    readonly task: string;
    readonly date: string | Date;
    readonly redact?: readonly string[];
  },
): Promise<{ readonly markdownFile: string; readonly htmlFile: string }> {
  checkTask(options.task);
  const day = runDay(options.date);
  const base = join(dir, `${day}-${options.task}`);
  await mkdir(dir, { recursive: true });
  const markdownFile = `${base}.md`;
  const htmlFile = `${base}.html`;
  const safe = hideSecrets(input, options.redact);
  await writeFile(markdownFile, renderSummaryMarkdown(safe));
  await writeFile(htmlFile, renderReport(safe));
  return { markdownFile, htmlFile };
}

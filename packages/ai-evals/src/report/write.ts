// New in this package (the source's report files were written by its command): the two report
// files of a run, next to the JSON files of `writeRunFiles`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EvalConfigError } from '../errors.ts';
import { renderReport } from './html.ts';
import { type ReportInput, renderSummaryMarkdown } from './markdown.ts';

const TASK = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Writes `<dir>/<YYYY-MM-DD>-<task>.md` and `.html` (the folder is created) and returns both
 * paths. `date` is `YYYY-MM-DD`, or a time whose UTC day is taken.
 */
export async function writeReports(
  dir: string,
  input: ReportInput,
  options: { readonly task: string; readonly date: string | Date },
): Promise<{ readonly markdownFile: string; readonly htmlFile: string }> {
  if (!TASK.test(options.task)) {
    throw new EvalConfigError(
      `The task name "${options.task}" may hold only letters, digits, ".", "_" and "-".`,
    );
  }
  const day =
    typeof options.date === 'string'
      ? options.date
      : Number.isNaN(options.date.getTime())
        ? ''
        : options.date.toISOString().slice(0, 10);
  // A real calendar day: `Date.parse` alone takes "2026-02-30" and rolls it over.
  const parsed = Date.parse(`${day}T00:00:00Z`);
  if (
    !DAY.test(day) ||
    Number.isNaN(parsed) ||
    new Date(parsed).toISOString().slice(0, 10) !== day
  ) {
    throw new EvalConfigError(`The run's date must be YYYY-MM-DD; got "${String(options.date)}".`);
  }
  const base = join(dir, `${day}-${options.task}`);
  await mkdir(dir, { recursive: true });
  const markdownFile = `${base}.md`;
  const htmlFile = `${base}.html`;
  await writeFile(markdownFile, renderSummaryMarkdown(input));
  await writeFile(htmlFile, renderReport(input));
  return { markdownFile, htmlFile };
}

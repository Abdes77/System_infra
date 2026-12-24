// TikTok's file of leads: UTF-8 CSV with TikTok's own columns first, then one column per question
// (the fixture `listLeads/answer-csv.json` of the wire).
import type { WireLead } from '../../../../../ads-wire-tiktok/src/wire.ts';

export const OWN_COLUMNS = [
  'lead id',
  'created_time',
  'ad_id',
  'ad_name',
  'adgroup_id',
  'adgroup_name',
  'campaign_id',
  'campaign_name',
  'form_id',
  'form_name',
] as const;

const cell = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** `2020-06-24 12:18:11(UTC+00:00)`. */
const createdTime = (at: string) =>
  `${new Date(at).toISOString().slice(0, 19).replace('T', ' ')}(UTC+00:00)`;

/**
 * The answers of a lead by column. A form may ask two questions with one name: each has its own
 * column, so the column is told by the name and how often it stood before.
 */
function answersOf({ fields }: WireLead): Map<string, string> {
  const times = new Map<string, number>();
  return new Map(
    fields.map(({ name, value }) => {
      const before = times.get(name) ?? 0;
      times.set(name, before + 1);
      return [`${before} ${name}`, value];
    }),
  );
}

/**
 * The file of one region: `rows` are its leads, `form` all leads of the form, whose questions are
 * the columns also of a region without a lead. `creativeOf`: TikTok writes a creative's id as ad.
 */
export function leadFile(
  rows: readonly WireLead[],
  form: readonly WireLead[],
  creativeOf: (adId: string) => string,
): string {
  const columns = [...new Set(form.flatMap((lead) => [...answersOf(lead).keys()]))];
  const questions = columns.map((column) => column.slice(column.indexOf(' ') + 1));
  const lines = [[...OWN_COLUMNS, ...questions]];
  for (const lead of rows) {
    const answers = answersOf(lead);
    lines.push([
      lead.id,
      createdTime(lead.at),
      lead.adId === null ? '' : creativeOf(lead.adId),
      '',
      // TikTok writes 0 for an ad group it does not know.
      lead.adGroupId ?? '0',
      '',
      lead.campaignId ?? '',
      '',
      lead.formId,
      '',
      ...columns.map((column) => answers.get(column) ?? ''),
    ]);
  }
  return lines.map((line) => `${line.map(cell).join(',')}\n`).join('');
}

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
 * The file of one region: `rows` are its leads, `form` all leads of the form, whose questions are
 * the columns also of a region without a lead. `creativeOf`: TikTok writes a creative's id as ad.
 */
export function leadFile(
  rows: readonly WireLead[],
  form: readonly WireLead[],
  creativeOf: (adId: string) => string,
): string {
  const questions = [...new Set(form.flatMap((lead) => lead.fields.map((field) => field.name)))];
  const lines = [[...OWN_COLUMNS, ...questions]];
  for (const lead of rows) {
    const answer = new Map(lead.fields.map((field) => [field.name, field.value]));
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
      ...questions.map((question) => answer.get(question) ?? ''),
    ]);
  }
  return lines.map((line) => `${line.map(cell).join(',')}\n`).join('');
}

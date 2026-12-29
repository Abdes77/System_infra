// Daily figures come in three requests: ask for a report, ask whether it is ready, fetch the file.
import { faultOf, unreadable } from './errors.ts';
import { withCurrency } from './money.ts';
import type { WireNote } from './note.ts';
import { LEVEL_NAMES, type ReportInput, readReportFile, reportColumns } from './report-file.ts';
import {
  dayObject,
  downloadRequest,
  idText,
  isObject,
  readJson,
  refuse,
  reportingRequest,
} from './request.ts';
import { toVendorZone } from './time-zones.ts';
import { MAX_FILE_BYTES, storeError } from './unpack.ts';
import type { WireOperations } from './wire.ts';

const MAX_ID_LENGTH = 40;

/** Refuses a level or days that no report can have; gives the days as Microsoft wants them. */
function daysOf({ level, from, to }: ReportInput) {
  if (!Object.hasOwn(LEVEL_NAMES, level)) {
    refuse('not_supported', 'level', 'There is no report of this level.');
  }
  const start = dayObject(from, 'from');
  const end = dayObject(to, 'to');
  if (from > to) refuse('bad_day', 'to', 'The last day must not be before the first one.');
  return { start, end };
}

export const submitReport: NonNullable<WireOperations['submitReport']> = withCurrency({
  effect: 'read',
  build(ctx, input) {
    const { start, end } = daysOf(input);
    return reportingRequest(ctx, 'POST', 'GenerateReport/Submit', {
      ReportRequest: {
        Type: `${LEVEL_NAMES[input.level]}PerformanceReportRequest`,
        Format: 'Csv',
        FormatVersion: '2.0',
        ExcludeColumnHeaders: false,
        ExcludeReportHeader: true,
        ExcludeReportFooter: true,
        ReturnOnlyCompleteData: false,
        Aggregation: 'Daily',
        Columns: reportColumns(input.level),
        Scope: { AccountIds: [idText(ctx.accountId, 'accountId')] },
        Time: {
          CustomDateRangeStart: start,
          CustomDateRangeEnd: end,
          ReportTimeZone: toVendorZone(ctx.timeZone, 'report'),
        },
      },
    });
  },
  parse(_ctx, _input, response) {
    const fault = faultOf(response, null);
    if (fault !== null) return { ok: false, error: fault };
    const body = readJson(response);
    const id = isObject(body) ? body.ReportRequestId : undefined;
    return typeof id === 'string' && id !== '' && id.length <= MAX_ID_LENGTH
      ? { ok: true, value: { reportId: id } }
      : { ok: false, error: unreadable('ReportRequestId') };
  },
});

export const pollReport: NonNullable<WireOperations['pollReport']> = {
  effect: 'read',
  build(ctx, { reportId }) {
    if (typeof reportId !== 'string' || reportId === '') {
      refuse('missing_field', 'reportId', 'The id of the report is missing.');
    }
    if (reportId.length > MAX_ID_LENGTH) {
      refuse('too_long', 'reportId', 'The id of a report has at most 40 characters.');
    }
    return reportingRequest(ctx, 'POST', 'GenerateReport/Poll', { ReportRequestId: reportId });
  },
  parse(_ctx, _input, response) {
    const fault = faultOf(response, null);
    if (fault !== null) return { ok: false, error: fault };
    const body = readJson(response);
    const status = isObject(body) ? body.ReportRequestStatus : undefined;
    const { Status: word, ReportDownloadUrl: address } = isObject(status)
      ? status
      : ({} as Record<string, unknown>);
    if (word === 'Pending') return { ok: true, value: { state: 'running', downloadUrl: null } };
    if (word === 'Error') return { ok: true, value: { state: 'failed', downloadUrl: null } };
    const hasNone = address === undefined || address === null || address === '';
    if (word === 'Success' && (hasNone || typeof address === 'string')) {
      return { ok: true, value: { state: 'done', downloadUrl: hasNone ? null : address } };
    }
    return { ok: false, error: unreadable('ReportRequestStatus') };
  },
};

export const downloadReport: NonNullable<WireOperations['downloadReport']> = withCurrency({
  effect: 'read',
  build(_ctx, input) {
    daysOf(input);
    return downloadRequest(input.downloadUrl, MAX_FILE_BYTES);
  },
  parse(ctx, input, response) {
    const error = storeError(response.status);
    return error === null ? readReportFile(response.body, ctx, input) : { ok: false, error };
  },
});

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/reporting-service';

export const REPORT_NOTES: Record<string, WireNote> = {
  submitReport: {
    page: `${PAGES}/submitgeneratereport?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Asks for one row a day and object of the whole account; never narrowed to single campaigns. ' +
      'Whose day a row is stands open: the pages disagree whether it is a day in UTC or in the zone of ' +
      "the campaign. The account's time zone is sent, but it only settles what today is. The wire gives " +
      'the day as it stands and shifts nothing, so a daily limit must not be judged by one row alone ' +
      'near midnight, but by two days together. Leads are ConversionsQualified, which is not open to ' +
      'every account yet; what such an account gets, a refusal, an empty value or 0, is not confirmed. ' +
      'Conversions is never asked for: it has been 0 since 2022. Refused: an end before the start, a day ' +
      'that does not exist, a time zone Microsoft has no name for. Not refused here: an end after today, ' +
      'which Microsoft refuses. Figures are kept for 36 months, today is not complete, and figures still ' +
      'change for a week and more. A repeat makes a second report and changes nothing; Microsoft limits ' +
      'how many run at once (207, class rate). The id of the report is good for one day and one user.',
  },
  pollReport: {
    page: `${PAGES}/pollgeneratereport?view=bingads-13`,
    read: '2026-12-22',
    confirmed: true,
    note:
      'done with downloadUrl null means that there are no rows. failed is an answer, not an error: ' +
      'submit again. The address works for 5 minutes; afterwards ask again and a new one comes. After a ' +
      'day the report is gone (2101, class notFound). Microsoft advises to ask every 2 to 15 minutes and ' +
      'to give up after 60. Refused: an id that is empty or longer than 40 characters. A state that is ' +
      'not Pending, Success or Error is unreadable.',
  },
  downloadReport: {
    page: `${PAGES}/reportrequeststatus?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Fetched without any secret: the address itself is the key, so keep it out of logs. No page names ' +
      'its host; only *.blob.core.windows.net is taken, and another one shows as unexpected_host. ' +
      'link_expired (403, 404, 410): poll again for a new address. What the store answers is on no page. ' +
      'The file is taken whole or not at all: a packed file that is cut off or holds more than one file, ' +
      'a missing column, a foreign account, a day outside the range and a number that cannot be read are ' +
      'report_unreadable with the column in field; over 64 MiB it is report_too_large. An empty value or ' +
      '-- is 0, but in Spend it makes the file unreadable; which of the two Microsoft writes is not ' +
      'confirmed. Rows of one day and object are added up, and leads are rounded half up after that. No ' +
      'rows is an empty list. The days are as Microsoft wrote them, see submitReport: whether in UTC or ' +
      "in the campaign's zone is not confirmed, so judge a daily limit by two days together.",
  },
};

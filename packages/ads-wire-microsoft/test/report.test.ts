// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { downloadReport, pollReport, REPORT_NOTES, submitReport } from '../src/report.ts';
import type { FiguresInput } from '../src/wire.ts';
import { BASE_CONTEXT as CTX, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('submitReport', submitReport, accountOf);
runFixtures('pollReport', pollReport, accountOf);

const DAYS = { from: '2027-01-02', to: '2027-01-04' };
const LEVELS: FiguresInput['level'][] = ['account', 'campaign', 'ad_group', 'ad', 'keyword'];
const downloadUrl = 'https://example0001.blob.core.windows.net/reports/901.zip?sig=example';
const reply = (json: unknown) => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(json)),
});

describe('submitReport', () => {
  it.each(LEVELS)(
    'never asks for Conversions at the level %s, and for each column once',
    (level) => {
      const request = JSON.parse(String(submitReport.build(CTX, { level, ...DAYS }).body));
      const columns: string[] = request.ReportRequest.Columns;
      expect(columns).toContain('TimePeriod');
      expect(columns).toContain('ConversionsQualified');
      expect(columns).not.toContain('Conversions');
      expect(new Set(columns).size).toBe(columns.length);
    },
  );

  it.each(['search_term', 'constructor', ''])('refuses the level "%s"', (level) => {
    const input = { level: level as FiguresInput['level'], ...DAYS };
    const expected = { code: 'not_supported', field: 'level' };
    expect(refusalProblems(expected, () => submitReport.build(CTX, input))).toEqual([]);
  });

  it('takes no id that is a number', () => {
    const input = { level: 'campaign' as const, ...DAYS };
    expect(submitReport.parse(CTX, input, reply({ ReportRequestId: 901 }))).toMatchObject({
      ok: false,
      error: { class: 'unknown', field: 'ReportRequestId', outcome: 'unknown' },
    });
  });
});

describe('downloadReport', () => {
  it('refuses days that no report can have, like submitReport', () => {
    const run = () =>
      downloadReport.build(CTX, {
        level: 'campaign',
        from: '2027-01-04',
        to: '2027-01-03',
        downloadUrl,
      });
    expect(refusalProblems({ code: 'bad_day', field: 'to' }, run)).toEqual([]);
  });

  it.each([
    [301, 'unknown', 'http_301', 'unknown'],
    [401, 'unknown', 'http_401', 'unknown'],
    [403, 'notFound', 'link_expired', 'not_applied'],
    [404, 'notFound', 'link_expired', 'not_applied'],
    [408, 'transient', 'http_408', 'unknown'],
    [410, 'notFound', 'link_expired', 'not_applied'],
    [429, 'transient', 'http_429', 'unknown'],
    [500, 'transient', 'http_500', 'unknown'],
  ])('reads the status %i alone, whatever the body says', (status, errorClass, code, outcome) => {
    const body = { OperationErrors: [{ Code: 105, ErrorCode: 'InvalidCredentials' }] };
    const input = { level: 'campaign' as const, ...DAYS, downloadUrl };
    const answer = downloadReport.parse(CTX, input, { ...reply(body), status });
    expect(answer).toEqual({
      ok: false,
      error: {
        class: errorClass,
        code,
        message: expect.any(String),
        retryAfterMs: null,
        field: null,
        outcome,
      },
    });
  });
});

it('the notes say what a caller must know', () => {
  expect(Object.keys(REPORT_NOTES)).toEqual(['submitReport', 'pollReport', 'downloadReport']);
  for (const word of ['ConversionsQualified', 'UTC', 'two days together']) {
    expect(REPORT_NOTES.submitReport?.note).toContain(word);
  }
  expect(REPORT_NOTES.downloadReport?.note).toContain('unexpected_host');
});

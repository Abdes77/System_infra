// The codes of a refused call of the meetings: each has its own sentence in the catalog, and so has
// each thing the settings page can find wrong.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { meetingRefusalKey } from '../../../src/meetings/refusals.ts';

const { meetings } = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  meetings: Record<string, unknown>;
};

function text(key: string): string {
  let at: unknown = meetings;
  for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part];
  if (typeof at !== 'string') throw new Error(`no text meetings:${key}`);
  return at;
}

const OWN = [
  'schedule_not_bound',
  'schedule_binding_stale',
  'schedule_slot_unavailable',
  'schedule_day_full',
  'schedule_slot_taken',
  'invalid_format',
  'required',
  'too_long',
  'invalid_date',
  'version',
  'FORBIDDEN',
  'NOT_FOUND',
  'general',
  'no_answer',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'TENANT_READ_ONLY',
  'SIGNIN_REQUIRED',
  'TENANT_LOCKED',
  'NETWORK_NOT_ALLOWED',
  'REFRESH_REQUIRED',
  'rule_failed',
];

describe('meetingRefusalKey', () => {
  it('gives every code its own sentence', () => {
    const keys = [
      ...OWN.map((code) => [code, meetingRefusalKey(code)]),
      ...['TENANT_BUSY', 'SERVICE_UNAVAILABLE', 'TENANT_MOVING', 'QUERY_LIMIT'].flatMap((code) => [
        [`${code}.read`, meetingRefusalKey(code, { write: false })],
        [`${code}.write`, meetingRefusalKey(code)],
      ]),
      ['cancelForbidden', meetingRefusalKey('FORBIDDEN', { action: 'cancel' })],
    ];
    for (const [code, key] of keys) expect(key).toBe(`error.${code}`);
    const texts = keys.map(([, key]) => text(key as string));
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('gives an unknown code the general sentence, or says that nothing is known', () => {
    expect(meetingRefusalKey('brand_new_code')).toBe('error.general');
    // The booking was changed between its reading and the cancel.
    expect(meetingRefusalKey('CONFLICT', { action: 'cancel' })).toBe('error.version');
    expect(meetingRefusalKey({ code: 'INTERNAL', noAnswer: true })).toBe('error.no_answer');
    expect(meetingRefusalKey({ refusal: 'schedule_day_full' })).toBe('error.schedule_day_full');
  });
});

describe('the texts of the settings page', () => {
  it('cover what is missing, Calendly and each problem of the rules', () => {
    const keys = [
      'title',
      'conflict',
      'leave.title',
      ...['type_missing', 'field_missing', 'field_type'].map((c) => `notSetUp.schedule_${c}`),
      ...[
        'schedule_calendly_connected',
        'schedule_calendly_call_failed',
        'secrets_unavailable',
        'feature_off',
        'NOT_FOUND',
      ].map((c) => `calendly.error.${c}`),
      ...[
        'timeZone',
        'time',
        'closeBeforeOpen',
        'overlap',
        'tooManySpans',
        'step',
        'tooSmall',
        'tooBig',
        'whole',
        'required',
      ].map((c) => `problem.${c}`),
    ];
    for (const key of keys) expect(text(`settings.${key}`)).not.toBe('');
  });
});

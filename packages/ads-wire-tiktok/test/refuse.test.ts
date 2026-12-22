import { describe, expect, it } from 'vitest';
import { checkDay, checkId, REFUSALS, type Refusal, refuse } from '../src/refuse.ts';
import { expectRefusal } from './refusal.ts';

const CODES: Refusal[] = [
  // Q41.906
  'not_supported',
  'place_radius',
  'place_excluded',
  'place_missing',
  'age_range',
  'restricted_targeting',
  'political_not_allowed',
  'bid_not_supported',
  'text_not_supported',
  'emoji',
  'too_long',
  'lead_form_missing',
  'identity_missing',
  'identity_shape',
  'video_missing',
  'cover_missing',
  'amount_precision',
  'amount_zero',
  'range_too_long',
  'ad_group_count',
  'industry_needed',
  'too_many',
  'body_too_large',
  'cursor',
  // Added by this track
  'day_invalid',
  'amount_invalid',
  'id_invalid',
  'marker_missing',
];

describe('refuse', () => {
  it('has the 24 codes of the spec, the four added ones and no other', () => {
    expect(CODES).toHaveLength(28);
    expect([...REFUSALS]).toEqual(CODES);
  });

  it.each(CODES)('throws a complete refusal for %s', (code) => {
    expectRefusal(() => refuse(code, 'budget'), code, 'budget');
  });

  it('accepts no other code and does not repeat it', () => {
    for (const code of ['other', 'constructor', 'cursor ', '']) {
      let thrown: unknown;
      try {
        refuse(code as Refusal, 'budget');
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(TypeError);
      expect((thrown as Error).message).toBe('ads-wire-tiktok: unknown refusal code');
      expect((thrown as Error).cause).toBeUndefined();
    }
  });

  it('writes input for a field that is no name', () => {
    const texts = ['Berg, Eva', '{{secret:oauthAccessToken}}', '', '1', 'a\nb', 'x'.repeat(101)];
    for (const text of texts) expectRefusal(() => refuse('too_long', text), 'too_long', 'input');
    expectRefusal(() => refuse('too_long', 'ad_texts[0].text'), 'too_long', 'ad_texts[0].text');
  });
});

describe('checkId', () => {
  it('gives an id back unchanged', () => {
    expect(checkId('7000000000000000001', 'campaignId')).toBe('7000000000000000001');
    expect(checkId('5', 'campaignId')).toBe('5');
  });

  it.each(['', ' 1', '1\n', '-1', '1.0', '1e3', '0x1', '\u0661', 'abc', 7 as never, null as never])(
    'refuses %j',
    (id) => {
      expectRefusal(() => checkId(id, 'campaignId'), 'id_invalid', 'campaignId');
    },
  );
});

describe('checkDay', () => {
  it.each(['2026-12-22', '2028-02-29', '2000-02-29', '2026-01-31'])('accepts %s', (day) => {
    expect(checkDay(day, 'endDay')).toBe(day);
  });

  it.each([
    '2026-02-29',
    '2100-02-29',
    '2026-02-30',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '2026-01-32',
    '2026-1-1',
    '20260101',
    '2026-01-01T00:00:00Z',
    '2026-01-01\n',
    ' 2026-01-01',
    '',
    'tomorrow',
    null as never,
  ])('refuses %j', (day) => {
    expectRefusal(() => checkDay(day, 'endDay'), 'day_invalid', 'endDay');
  });
});

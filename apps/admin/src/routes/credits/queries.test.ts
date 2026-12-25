// The helpers of the service credit screens: the catalog key of a refused call and money in minor
// units written for its currency.
import { describe, expect, it } from 'vitest';
import { withOtherDigits } from '../../../../../packages/money/test/other-digits';
import { formatMinor, issueKey } from './queries';

describe('issueKey', () => {
  it('takes the first issue code of a VALIDATION answer', () => {
    const error = { code: 'VALIDATION', data: { issues: [{ path: 'month', code: 'month_held' }] } };
    expect(issueKey(error)).toBe('creditsPage.issue.month_held');
  });

  it('answers not_found for a NOT_FOUND answer, which has no issues', () => {
    expect(issueKey({ code: 'NOT_FOUND' })).toBe('creditsPage.issue.not_found');
  });

  it('answers unknown for anything else', () => {
    expect(issueKey({ code: 'INTERNAL_SERVER_ERROR' })).toBe('creditsPage.issue.unknown');
    expect(issueKey(new Error('network'))).toBe('creditsPage.issue.unknown');
    expect(issueKey(null)).toBe('creditsPage.issue.unknown');
  });
});

describe('formatMinor', () => {
  it('divides by the fraction digits of the currency', () => {
    expect(formatMinor(1_000, 'eur', 'en')).toBe('€10.00');
    expect(formatMinor(1_050, 'USD', 'en')).toBe('$10.50');
    expect(formatMinor(1_000, 'JPY', 'en')).toBe('¥1,000');
  });

  it('shows the plain number for an empty or unknown currency', () => {
    expect(formatMinor(1_000, '', 'en')).toBe('1000');
    expect(formatMinor(1_000, 'not a code', 'en')).toBe('1000 NOT A CODE');
  });
});

describe('formatMinor in a browser whose own currency digits differ', () => {
  it('reads an amount with the digits it was written with, and shows them all', () => {
    const shown = withOtherDigits(() =>
      (['RSD', 'KWD', 'JPY'] as const).map((c) => formatMinor(123_456, c, 'en')),
    );
    expect(shown.map((s) => s.replace(/\s/g, ' '))).toEqual([
      'RSD 1,234.56',
      'KWD 123.456',
      '¥123,456',
    ]);
  });
});

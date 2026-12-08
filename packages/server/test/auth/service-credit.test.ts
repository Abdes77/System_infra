// The text of a service credit comes from the email catalog.
import { describe, expect, it } from 'vitest';
import { serviceCreditText } from '../../src/emails/index.ts';

describe('serviceCreditText', () => {
  it('names the month', () => {
    expect(serviceCreditText('2026-11')).toBe('Service credit 2026-11');
  });

  it('falls back to English for a language without a catalog', () => {
    expect(serviceCreditText('2026-11', 'de-AT')).toBe('Service credit 2026-11');
  });
});

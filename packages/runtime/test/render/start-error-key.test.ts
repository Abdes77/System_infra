// The catalog key of what `workflows.start` refused with (`startErrorKey`), TS6AS07: a workspace
// that is being moved has its own text, and the key exists in every locale.
import { describe, expect, it } from 'vitest';
import arXB from '../../../i18n/locales/ar-XB.json';
import en from '../../../i18n/locales/en.json';
import { toDataError } from '../../src/data/errors.ts';
import { startErrorKey } from '../../src/render/OpenPageProvider.tsx';

describe('startErrorKey', () => {
  it('maps TENANT_MOVING to moving and keeps the other codes', () => {
    expect(startErrorKey({ code: 'TENANT_MOVING', status: 503 })).toBe('moving');
    expect(startErrorKey({ code: 'FORBIDDEN' })).toBe('forbidden');
    expect(startErrorKey({ code: 'NOT_FOUND' })).toBe('not_found');
    expect(startErrorKey({ code: 'CONFLICT' })).toBe('generic');
  });

  it('keeps the code of TENANT_MOVING in the data error', () => {
    const error = toDataError({
      code: 'TENANT_MOVING',
      message: 'The workspace is being moved',
      data: { retryAfterSeconds: 30 },
    });
    expect(error.code).toBe('TENANT_MOVING');
  });

  it('has the texts of TENANT_MOVING in every locale', () => {
    for (const [name, catalog] of [
      ['en', en],
      ['ar-XB', arXB],
    ] as const) {
      expect(catalog.workflows.startErrors.moving, name).toBeTruthy();
      expect(catalog.records.chat.error.moving, name).toBeTruthy();
    }
  });
});

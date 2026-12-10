import { describe, expect, it } from 'vitest';
import type { BlockDataError } from '../src';

describe('BlockDataError (design part 03 section 4.9)', () => {
  it('takes the clashing fields and the reason as optional members', () => {
    const plain: BlockDataError = { code: 'FORBIDDEN', message: 'Not allowed' };
    const conflict: BlockDataError = {
      code: 'CONFLICT',
      message: 'Changed by someone else',
      fields: ['title'],
      reason: 'stale_base',
    };
    expect(plain.fields).toBeUndefined();
    expect(plain.reason).toBeUndefined();
    expect(conflict.fields).toEqual(['title']);
    expect(conflict.reason).toBe('stale_base');
  });
});

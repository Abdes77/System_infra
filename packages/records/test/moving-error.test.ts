// The error of a write whose record type is being moved (docs/design/part-33.md, "Writes in the
// window"; TS10BS02): the form the API and the job runner read. Nothing throws it yet.
import { describe, expect, it } from 'vitest';
import { RecordTypeMovingError } from '../src/index.ts';

const TYPE = '0190a0b0-0000-7000-8000-000000000002';

describe('RecordTypeMovingError', () => {
  it('RECORD_TYPE_MOVING carries the type and the wait and nothing else', () => {
    const error = new RecordTypeMovingError(TYPE);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('RecordTypeMovingError');
    expect({ ...error, name: undefined }).toEqual({
      code: 'RECORD_TYPE_MOVING',
      typeId: TYPE,
      retryAfterSeconds: 5,
      name: undefined,
    });
    // One text for every type: no id, no key, no label and no count in it.
    expect(error.message).toBe(new RecordTypeMovingError('another').message);
    expect(error.message).not.toMatch(/[0-9]/);
  });
});

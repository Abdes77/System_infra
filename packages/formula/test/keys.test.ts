import { describe, expect, it } from 'vitest';
import { rollupKey } from '../src/index.ts';

describe('rollupKey', () => {
  const where = {
    k: 'bin',
    op: '=',
    l: { k: 'field', id: 'f1', at: [10, 16] },
    r: { k: 'text', v: 'Open', at: [19, 25] },
    at: [10, 25],
  };

  it('is the JSON of fn, type, field, measure and where', () => {
    expect(rollupKey({ fn: 'SUM', typeId: 't1', fieldId: 'f2', measure: 'f3' })).toBe(
      '["SUM","t1","f2","f3",null]',
    );
    expect(rollupKey({ fn: 'COUNT', typeId: 't1', fieldId: 'f2' })).toBe(
      '["COUNT","t1","f2",null,null]',
    );
  });

  it('ignores every `at`, at any depth of where', () => {
    const bare = JSON.parse(JSON.stringify(where), (k, v) => (k === 'at' ? undefined : v));
    const a = rollupKey({ fn: 'COUNT', typeId: 't1', fieldId: 'f2', where });
    const b = rollupKey({ fn: 'COUNT', typeId: 't1', fieldId: 'f2', where: bare });
    expect(a).toBe(b);
    expect(a).not.toContain('"at"');
  });

  it('differs when the condition differs', () => {
    const other = { ...where, r: { k: 'text', v: 'Closed', at: [19, 27] } };
    expect(rollupKey({ fn: 'COUNT', typeId: 't1', fieldId: 'f2', where })).not.toBe(
      rollupKey({ fn: 'COUNT', typeId: 't1', fieldId: 'f2', where: other }),
    );
  });

  it('does not change the node it is given', () => {
    const copy = JSON.stringify(where);
    rollupKey({ fn: 'COUNT', typeId: 't1', fieldId: 'f2', where });
    expect(JSON.stringify(where)).toBe(copy);
  });
});
